'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the parts reveal and look_at (P45, 10 Dec): every wording decision about a "reveal" or "look at" effect is made
// here, once, when the card is loaded (read/look_at.js reads look_at effects with the same code). The handler (effects.js
// OPS.reveal / OPS.look_at -> peek) reads only the fields written under `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   pub      true: revealed (701.20a: every player sees it); false: looked at (only the looker sees it)
//   form 'top'     the top N cards of a library: `whose`, `n` (a number; null = the effect's own amount e.n), `back`
//                  ('any': "then put them back in any order", the looker chooses the order), `mayShuffle` ("You may
//                  shuffle"), `toHand` ("reveal the top card and put it into your hand" in one effect), `may`
//        'until'   "reveal cards from the top of your library until you reveal <n> <kind> card(s)": `find` (as
//                  read/search_library.js descOf / fits), `want` (a number, or 'x' / 'qty': the effect's amount),
//                  `whose` ('you' only; another player's is unread)
//        'hand'    a player's whole hand: `whose`
//        'hand_random' "reveals a card at random from their hand": `whose` (the card is ctx.last for what follows)
//        'gy_random' T103: "choose a card at random in your graveyard": `whose`; the card is ctx.chosen and ctx.last for what follows
//        'from_hand' "(you may) reveal a <kind> card from your hand" as a condition ("If you do") or with "any number of":
//                  `find`, `n` (number or 'any'), `may`
//        'shown'   "reveal it / them / that card / those cards": what the effect before found or drew (ctx.last)
//        'pick'    a pick from among the cards just looked at, filed as reveal / look_at: the fields of
//                  read/search_library.js pickWords (form 'among' / 'that' / 'rest' as `pick`, `find`, `n`, `to`, `rest`, ...)
//        'static'  information only, nothing to do when it resolves: `what` 'top_any_time' ("you may look at the top card of
//                  your library any time"), 'top_revealed' ("play with the top card of your library revealed"),
//                  'hands_revealed', 'exiled' ("you may look at cards exiled with ~ / for as long as it remains exiled"), 'face_down_any_time'
//        'by'      read and done elsewhere: `by` 'search' (the search reveals what it finds, read/search_library.js rd.reveal),
//                  'explore' (OPS.explore), 'cost' (an additional cost / "As this enters, you may reveal ..." enters-tapped
//                  condition: game.js reads read/restriction.js / read/cost.js)
//        'shuffle' "then shuffle" / "that player shuffles" filed as reveal: `whose`
//        'unread'  not understood: the handler records a gap and does nothing
//   whose    'you' | 'aim' (target player / opponent: chosen as it goes on the stack) | 'that' (that player) | 'each'
//            (each player) | 'opps' (each opponent) | 'owner' (its owner / controller: runList's thatOwner)
//   unread   the words, when not understood

const { lc, num, assign, listOf } = require('./clauses');
const RB0 = () => require('./branch');
const RSL = require('./search_library');
const VERB = { reveal: /\breveals?\b|\brevealed\b/, look_at: /\blooks? at\b/ };

const WHOSE = {
  your: 'you', 'target player\'s': 'aim', 'target opponent\'s': 'aim', 'that player\'s': 'that', 'each player\'s': 'each',
  'each opponent\'s': 'opps', 'that opponent\'s': 'that', 'an opponent\'s': 'opp', 'defending player\'s': 'defending', 'its owner\'s': 'owner', 'its controller\'s': 'owner',
};
const SUBJ = { 'the first player': 'that', 'target player': 'aim', 'target opponent': 'aim', 'that player': 'that', 'each player': 'each', 'each opponent': 'opps', they: 'that', 'its controller': 'owner', 'its owner': 'owner', "that creature's controller": 'owner', 'an opponent': 'opp', 'defending player': 'defending' };
// T237: a triggered ability whose head names one player the event is about ("… deals combat damage to a player", "an opponent
// casts …"): a bare "their" in its body is that player (the engine's 'that': the event's player)
function evtPlayerHead(a) {
  if (!a || a.kind !== 'triggered') return false;
  const t = String(a.text || '').toLowerCase().replace(/^[^—]*—\s*(?=when|whenever)/, ''), h = /^(?:when|whenever)\b([^,]*),/.exec(t);
  return !!h && /\b(?:to a player|to an opponent|an opponent|a player)\b/.test(h[1]) && !/\b(?:each|one or more|target)\b/.test(h[1]);
}
const SUBJ_RE = '(the first player|target player|target opponent|that player|each player|each opponent|they|its controller|its owner|that creature\'s controller|an opponent|defending player)';
// P45b: the effects that do the rest of "reveals their hand and you choose … / and discards …" (their own readers read it)
const HAND_RIDER_OPS = new Set(['discard', 'exile', 'search_library', 'damage', 'tuck']);
// P45b: the words of a clash (701.30), as one effect or split over several
const CLASH = /^(?:(?:you may )?clash with an opponent(?:[:.] .*)?|each clashing player reveals the top card of their library(?:,? then puts? (?:it|that card) on (?:top or bottom|their choice of the top or bottom)(?: of their library)?)?|each clashing player puts (?:it|that card) on (?:top or bottom|their choice of the top or bottom)(?: of their library)?)$/;

function read(e, a, def, cl) {
  if (!e || (e.op !== 'reveal' && e.op !== 'look_at')) return null;
  { const ga = require('./clauses').grantedAbility(e, a); if (ga) { a = ga; cl = undefined; } }
  // e3e415 (Cogwork Spy, Whispergear Sneak, Spire Phantasm, Smuggler Captain, Volatile Chimera, …): a draft paragraph (read/draft.js;
  // CR 905): nothing in a game (a static, never run)
  // T326 (Friendly Fire): the target creature's controller reveals a card at random; the spell deals damage equal to its mana value to that
  // creature and that player (effects.js reveal 'ff'; the two damage steps are this one's, read/damage.js)
  if (a && /^target creature'?s controller reveals a card at random from their hand\. (?:friendly fire|~|this spell) deals damage to that creature and that player equal to the revealed card'?s mana value\.?$/.test(lc(a.text || '').trim()) && /^target creature'?s controller reveals a card at random from their hand\.?$/.test(lc(e.text || '').trim() || "target creature's controller reveals a card at random from their hand")) { e.rd = { key: 'ff|' + lc(a.text).length, form: 'ff' }; return e.rd; }
  if (require('./draft').isRule(a)) { e.rd = { key: 'by:draft', form: 'by', by: 'draft' }; return e.rd; }   // T326 (Duelist's Flame): a granted quoted ability's own
  if (e.rdBy && e.rdBy !== 'reveal' && e.rd && e.rd.form === 'by') return e.rd;
  if (e.rdBy === 'reveal' && e.rd && e.rd.key === 'by:reveal') return e.rd;   // trip3 (Hostile Negotiations): a reveal step another reveal's reading claimed (claim below)   // T222: another reader's effect does this clause (read/repeat_for_each.js removed_ctl_reveal)
  // T326 (Aladdin's Lamp: read/branch.js next_draw_dig): the look is Game#draw's, in the replaced draw
  if (e.op === 'look_at' && a && lc(a.text).includes(require('./branch').DIG_WORDS) && (!lc(e.text).trim() || /^the next time you would draw a card this turn, instead look at the top x cards\b/.test(lc(e.text)))) return { form: 'by', by: 'next_draw' };
  const own = lc(e.text).replace(/\.$/, '').replace(a && a.trigger && /^at the beginning of your upkeep, (?=you may look at the top card of your library$)/.test(lc(e.text).replace(/\.$/, '')) ? /^at the beginning of your upkeep, / : /^\b$/, '');   // (t326 Winnower Patrol: the trigger head filed in the look's words)
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + (e.zone_to || '');
  // c5 (Corpse Appraiser): the look of that sentence, filed with no words of its own under the branch "If a card is put into exile
  // this way": the top N of your library (the put after it is read/reanimate.js 'looked_hand_gy')
  { const dm = e.op === 'look_at' && !own && new RegExp("\\bif a card is put into exile this way, look at the top (two|three|four) cards of your library, then put one of those cards into your hand and the rest into your graveyard\\b").exec(lc((a && a.text) || ''));
    if (dm) { e.rd = { key, own, words: dm[0], form: 'top', pub: false, may: false, whose: 'you', n: { two: 2, three: 3, four: 4 }[dm[1]] }; return e.rd; } }
  // c5c34c (Deal Broker): "Immediately after the draft, you may reveal a card in your card pool. …": a draft rule (CR 905), as
  // read/restriction.js DRAFT_EFF: nothing in a game (a static, never run)
  // e3 (Illusionary Informant: "During the draft, you may turn this card face down. If you do, look at the next card drafted by a
  // player of your choice."; Lurking Automaton: "Reveal this card as you draft it and note how many cards you've drafted this draft
  // round, including this card."): draft rules (CR 905), nothing in a game (a static, never run)
  if (a && a.kind === 'static' && (/^during the draft, you may turn this card face down\. if you do, look at the next card drafted by a player of your choice\.?$/.test(lc(a.text || '').trim())
    || /^reveal this card as you draft it and note how many cards you'?ve drafted this draft round, including this card$/.test(own))) { e.rd = { key, form: 'by', by: 'draft' }; return e.rd; }
  if (/^immediately after the draft, you may reveal a card in your card pool\. each other player may offer you one card in their card pool in exchange\. you may accept any one offer$/.test(own) && a && a.kind === 'static') { e.rd = { key, form: 'by', by: 'draft' }; return e.rd; }
  // trip3 (Line Cutter, Command Performance): "roll to visit your Attractions" (701.52a): a six-sided die is rolled; no player has
  // an Attraction, so none is visited (read/attraction.js; effects.js reveal 'visit')
  if (require('./attraction').isVisit(own)) { e.rd = { key, form: 'visit' }; return e.rd; }
  // trip3 (Xanathar, Guild Kingpin): "you may look at the top card of their library any time" with the play of that card: what the play
  // permission offers (read/play_from_zone.js opp_top: the card is shown when it can be played)
  if (e.op === 'look_at' && /^you may look at the top card of their library any time$/.test(own) && /^at the beginning of your upkeep, choose target opponent\. until end of turn, that player can't cast spells, you may look at the top card of their library any time, you may play the top card of their library, and you may spend mana as though it were mana of any color to cast spells this way\.?$/.test(lc(a && a.text).trim())) { e.rd = { key, form: 'by', by: 'play_from_zone' }; return e.rd; }
  // trip3 (Karn, Living Legacy): "Pay any amount of mana. Look at that many cards from the top of your library": X chosen and paid as it
  // resolves, then the look of the top X (effects.js peek 'pay_look'; the pick and the bottom after it read the looked-at cards)
  if (e.op === 'look_at' && /^pay any amount of mana\. look at that many cards from the top of your library$/.test(own)) { e.rd = { key, own, words: own, form: 'pay_look', pub: false, may: false, whose: 'you', n: null }; return e.rd; }
  // c5c34c (Eye of Yawgmoth): "Reveal a number of cards from the top of your library equal to the sacrificed creature's power. Put one into
  // your hand and exile the rest.": all of it (effects.js reveal 'reveal_one_exile'; the amount read/amount.js's); the pick and the exile are its words
  if (e.op === 'reveal' && /^reveal a number of cards from the top of your library equal to the sacrificed creature'?s power$/.test(lc(a && a.text || '').replace(/^[^:]+: /, '').split('. ')[0]) && /\. put one into your hand and exile the rest\.?$/.test(lc(a && a.text).trim())) {
    const effs = (a && a.effects) || [], i = effs.indexOf(e), rest = effs.slice(i + 1);
    if (rest.length === 2 && rest[0] && rest[0].op === 'look_at' && rest[1] && rest[1].op === 'exile') { for (const x of rest) claim(x); e.rd = { key, own, words: own, form: 'reveal_one_exile', pub: true }; return e.rd; } }
  // c5c34c (Vexing Arcanix): "Target player chooses a card name, then reveals the top card of their library. If that card has the chosen
  // name, that player puts it into their hand. Otherwise, they put it into their graveyard and this artifact deals 2 damage to them.":
  // all of it (effects.js reveal 'name_guess'); the two branches and the steps under them are its words
  { const vm = own === 'target player chooses a card name, then reveals the top card of their library' && /\. if that card has the chosen name, that player puts it into their hand\. otherwise, they put it into their graveyard and (?:this artifact|~) deals (\d+) damage to them\.?$/.exec(lc(a && a.text).trim());
    if (vm) { const effs = (a && a.effects) || [], i = effs.indexOf(e), rest = effs.slice(i + 1);
      if (rest.length === 2 && rest.every(x => x && x.op === 'branch')) { for (const b of rest) { claim(b); for (const x of b.sub || []) claim(x); }
        e.rd = { key, own, words: own, form: 'name_guess', pub: true, dmg: +vm[1] }; return e.rd; } } }
  // c5c34c (Psychic Battle): "each player reveals the top card of their library. The player who reveals the card with the greatest
  // mana value may change the target or targets. If two or more cards are tied for greatest, the target or targets remain unchanged.
  // …": the reveal, the greatest and the change (effects.js reveal 'psy_battle'); the branch and the choice under it are its words
  if (own === 'each player reveals the top card of their library' && /\. the player who reveals the card with the greatest mana value may change the target or targets\. if two or more cards are tied for greatest, the target or targets remain unchanged\./.test(lc(a && a.text))) {
    const effs = (a && a.effects) || [], nx = effs[effs.indexOf(e) + 1];
    if (nx && nx.op === 'branch') { claim(nx); for (const x of nx.sub || []) claim(x); e.rd = { key, own, words: own, form: 'psy_battle' }; return e.rd; } }
  // T326 (Mr. House, President and CEO): "Roll a six-sided die plus an additional six-sided die for each mana from Treasures spent to
  // activate this ability" filed as a reveal: 1 + that mana d6s (ctx.treasureMana, Game#activate; effects.js reveal 'roll_treasure')
  if (/^roll a six-sided die plus an additional six-sided die for each mana from treasures spent to activate this ability$/.test(own) && a && a.kind === 'activated') { e.rd = { key, form: 'roll_treasure', sides: 6 }; return e.rd; }
  // T326 (Metamorphic Alteration): "As this Aura enters, choose a creature." filed as a reveal: read/choose.js any_creature's choice
  if (/^choose a creature$/.test(own) && a && a.kind === 'replacement' && /^as (?:this aura|~) enters, choose a creature\.?$/.test(lc(a.text).split(lc(def && def.name || '\u0000')).join('~').trim()) && require('./choose').enterChoices(def).some(c => c && c.kind === 'any_creature')) return (e.rd = { key, form: 'by', by: 'choose' });
  // T326 (Alhammarret, High Arbiter): "As ~ enters, each opponent reveals their hand. You choose the name …": the enters choice's (Game#_entered revealOpps)
  if ((!own || /^as [a-z0-9 ,'~-]+? enters, each opponent reveals their hand$/.test(own)) && a && a.kind === 'replacement' && /^as [a-z0-9 ,'-]+? enters, each opponent reveals their hand\. you choose the name of a nonland card revealed this way\.?$/.test(lc(a.text).trim()) && require('./choose').enterChoices(def).some(c => c && c.revealOpps)) return (e.rd = { key, form: 'by', by: 'choose' });
  // e2 (Vendilion Clique): "that player reveals the chosen card, puts it on the bottom of their library": read/tuck.js hand_pick shows it
  if (/^that player reveals the chosen card$/.test(own) && /\byou may choose a nonland card from it\. if you do, that player reveals the chosen card, puts it on the bottom of their library\b/.test(lc((a && a.text) || '') + ' ' + lc((def && def.text) || '').replace(/\s+/g, ' '))) { const r = { key, own, form: 'by', by: 'tuck' }; Object.defineProperty(e, 'rd', { value: r, enumerable: false, configurable: true, writable: true }); return r; }
  // e2 (Vault 21: House Gambit): "Reveal up to five nonland cards from your hand. For each of those cards that has the same mana value
  // c5c34c (Rosheen, Roaring Prophet): 'Reveal any number of cards with {X} in their mana cost in your hand' in a mana ability whose mana is
  // one {C}{C} per card revealed: read/add_mana.js revealHand (Game#sources reveals them as the mana is made)
  if ((!own || /^reveal any number of cards with \{x\} in their mana costs? in your hand$/.test(own)) && a && a.kind === 'mana' && /^\{t\}: reveal any number of cards with \{x\} in their mana costs? in your hand\. /i.test(String(a.text || '').trim()) && (() => { try { return !!(require('./add_mana').ability(a) || {}).revealHand; } catch (_) { return false; } })()) { e.rd = { key, own, words: own, form: 'by', by: 'add_mana' }; return e.rd; }
  // as another card revealed this way, …": the reveal is the count's own (read/repeat_for_each.js 'reveal_same_mv')
  if (/^reveal up to \w+ nonland cards from your hand$/.test(own) && /\breveal up to \w+ nonland cards from your hand\. for each of those cards that has the same mana value as another card revealed this way\b/.test(lc(a && a.text))) { e.rd = { key, own, words: own, form: 'by', by: 'repeat_for_each' }; return e.rd; }
  // e2 (Pyxis of Pandemonium): "Each player turns face up all cards they own exiled with this artifact, then puts all permanent cards
  // among them onto the battlefield.": the turning face up is the put's own (read/play_from_zone.js 'exiled_with_perms')
  if (/^each player turns face up all cards they own exiled with this (?:artifact|enchantment|creature|permanent),?$/.test(own) && /\beach player turns face up all cards they own exiled with this (?:artifact|enchantment|creature|permanent), then puts all permanent cards among them onto the battlefield\b/.test(lc(a && a.text))) { e.rd = { key, own, words: own, form: 'by', by: 'play_from_zone' }; return e.rd; }
  if (e.op === 'reveal' && own === "that spell's controller reveals their hand" && /^counter target spell\. that spell's controller reveals their hand, then discards each card with the same name as a card spliced onto that spell\.?$/.test(lc(a && a.text).trim())) { e.rd = { key, own, words: own, form: 'by', by: 'discard', pub: true }; return e.rd; }   // e3e415 (Minamo's Meddling): the discard reads the reveal
  if (e.rd && e.rd.key === key) return e.rd;
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  const at = clean(a && a.text, def);
  let words = clean(VERB[e.op].test(own) || !cl || (own && /\bthe rest\b/.test(own)) ? own : cl, def).replace(/\.$/, '');
  // T326 day D (Alrund, God of the Cosmos: "choose a card type, then reveal the top two cards of your library"): the choice is the
  // data's choose effect before this one (read/choose.js card_type), the reveal its own words
  if (e.op === 'reveal' && /^choose a card type, then reveal the top /.test(words) && a && (a.effects || []).some(x => x && x.op === 'choose' && x.choice === 'card_type')) words = words.replace(/^choose a card type, then /, '');
  // trip3 (Vivien's Talent): 'Enchanted planeswalker has "[+1]: Look at the top four cards …"': the granted loyalty ability's own words
  // (read/grant_ability.js grants it; this is the step inside it)
  words = words.replace(/^(?:enchanted|equipped) (?:planeswalker|creature|permanent) (?:has|gains) "\[[+\u2212-]?\d+\]: (?=look at the top )/, '');
  // mix12 (V'Ger, the Intruder's mode "Look at target opponent's hand, then draw a card."): the draw is the data's next step of the mode
  if (e.op === 'look_at' && a && /^look at (?:target (?:player|opponent)|that player)'s hand, then draw (?:a|one|two|three) cards?$/.test(words) && JSON.stringify(a.effects || []).includes('"op":"draw"')) words = words.replace(/, then draw (?:a|one|two|three) cards?$/, '');
  // e2 (Unexpected Results): "Shuffle your library, then reveal the top card." the reveal after the shuffle (rd.shuffleFirst, effects.js)
  let shuffleFirst = false;
  if (e.op === 'reveal' && /^shuffle your library, then reveal the top card$/.test(words)) { words = 'reveal the top card of your library'; shuffleFirst = true; }
  const rd = { key, own, words, form: null, pub: e.op === 'reveal' };
  if (shuffleFirst) rd.shuffleFirst = true;
  if (a && a.kind === 'replacement' && require('./discard').NEPH.test(lc(a.text).trim())) { rd.form = 'by'; rd.by = 'replacement'; return (e.rd = rd); }   
  if (a && a.kind === 'replacement' && require('./replacement').LOOK_DRAW.test(lc(a.text).trim())) { rd.form = 'by'; rd.by = 'replacement'; return (e.rd = rd); }   // T326 (Tomorrow, Azami's Familiar)
  if (a && a.kind === 'replacement' && require('./replacement').REVEAL_DRAW.test(lc(a.text).trim().replace(/\s+/g, ' '))) { rd.form = 'by'; rd.by = 'replacement'; return (e.rd = rd); }   // T326 (Enduring Renewal): Game#drawReplaced 'reveal_gy'
  if (a && a.kind === 'replacement' && require('./replacement').PAY_MILL_DRAW.test(lc(a.text).trim().replace(/\s+/g, ' '))) { rd.form = 'by'; rd.by = 'replacement'; return (e.rd = rd); }   // T326 (Zur's Weirding): Game#drawReplaced 'pay_mill': Game#drawReplaced 'look_pick'   // e2 (Nephalia Academy): Game#discard (nephOf)
  e.rd = rd;
  // T326 (Vault 11: Voter's Dilemma): "Each player secretly votes for …, then those votes are revealed." filed as a reveal: the vote
  // itself (read/vote.js; effects.js voteAt casts and reveals it as the ability starts to resolve)
  // e2 (Demonlord Belzenlok; cards.js files the procedure as one step): exile from the top until a nonland card, that card to hand; again
  // while its mana value is N or more; 1 damage to you per card put into your hand (effects.js reveal 'exile_until_repeat')
  { const bz = e.op === 'reveal' && /^exile cards from the top of your library until you exile a nonland card, then put that card into your hand\. if the card'?s mana value is (\d+) or greater, repeat this process\. [^.]+ deals 1 damage to you for each card put into your hand this way\.?$/.exec(words); if (bz) { rd.form = 'exile_until_repeat'; rd.mv = +bz[1]; return (e.rd = rd); } }
  if (e.op === 'reveal' && /\bsecretly votes for\b.*\bthen those votes are revealed$/.test(words)) { const V = require('./vote').of(a && a.text); if (V && !V.unread && V.secret) { rd.form = 'vote'; return rd; } }
  // T344 (Sauron's Ransom): "Choose an opponent. They look at the top four cards of your library and separate them into a
  // face-down pile and a face-up pile. Put one pile into your hand and the other into your graveyard.": that opponent (chosen as
  // it resolves, no target) separates them; you choose a pile not seeing the face-down one's cards (effects.js downPiles). The
  // data's branch for the hand / graveyard sentence is this one's (rdBy).
  // trip3 (Hostile Negotiations): "Exile the top three cards of your library in a face-down pile, then exile the top three cards of your
  // library in another face-down pile. Look at the cards in each pile, then turn a pile of your choice face up. An opponent chooses one
  // of those piles. Put that pile into your hand and the other into your graveyard.": the two piles exiled, one turned face up, an
  // opponent you choose gives you one (effects.js downPiles 'two_exiled'); the exile, reveal, hand and graveyard steps are its words
  { const hm = e.op === 'look_at' && words === 'look at the cards in each pile' && /\bexile the top (one|two|three|four|five|\d+) cards of your library in a face-down pile, then exile the top \1 cards of your library in another face-down pile\. look at the cards in each pile, then turn a pile of your choice face up\. an opponent chooses one of those piles\. put that pile into your hand and the other into your graveyard\b/.exec(lc(a && a.text));
    if (hm) { const effs = (a && a.effects) || [], i = effs.indexOf(e);
      const before = effs.slice(Math.max(0, i - 2), i), after = effs.slice(i + 1, i + 4);
      if (before.length === 2 && before.every(x => x && x.op === 'exile') && after.length === 3 && after[0] && after[0].op === 'reveal' && after[1] && after[1].op === 'bounce' && after[2] && after[2].op === 'mill') {
        for (const x of before.concat(after)) claim(x);
        rd.form = 'piles_down'; rd.who = 'two_exiled'; rd.n = ({ one: 1, two: 2, three: 3, four: 4, five: 5 })[hm[1]] || +hm[1]; return rd; } } }
  { const pm = e.op === 'look_at' && /^they look at the top (one|two|three|four|five|six|seven|\d+) cards? of your library and separate them into a face-down pile and a face-up pile$/.exec(words);
    if (pm && /\bchoose an opponent\. they look at\b/.test(lc(a && a.text))) {
      const effs = (a && a.effects) || [], nx = effs[effs.indexOf(e) + 1];
      if (nx && nx.op === 'branch' && /^put one pile into your hand and the other into your graveyard\.?$/i.test(String((nx.condition && nx.condition.text) || '').trim())) {
        try { Object.defineProperty(nx, 'rdBy', { value: 'look_at', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ }
        rd.form = 'piles_down'; rd.who = 'chosen_opp'; rd.n = ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 })[pm[1]] || +pm[1]; return rd; } } }
  // trip3 (The Celestial Toymaker): "look at the top three cards of your library. Exile any number of them in a face-down pile and the rest
  // in a face-up pile. Defending player chooses one of those piles. Put that pile into your hand.": the piles exiled, the defending player
  // picks the pile for your hand (effects.js downPiles 'def_picks'); the exile and the choice after it are its words (claimed)
  { const tm = e.op === 'look_at' && /^look at the top (one|two|three|four|five|\d+) cards? of your library$/.exec(words);
    if (tm && /\blook at the top \w+ cards? of your library\. exile any number of them in a face-down pile and the rest in a face-up pile\. defending player chooses one of those piles\. put that pile into your hand\.?$/.test(lc(a && a.text))) {
      const effs = (a && a.effects) || [], i = effs.indexOf(e), rest = effs.slice(i + 1);
      if (rest.length && rest.every(x => x && (x.op === 'exile' || x.op === 'reveal'))) { for (const x of rest) claim(x);
        rd.form = 'piles_down'; rd.who = 'def_picks'; rd.n = ({ one: 1, two: 2, three: 3, four: 4, five: 5 })[tm[1]] || +tm[1]; return rd; } } }
  // T326 (Riddles in the Dark): "Look at the top four cards of your library and separate them into a face-down pile and a face-up
  // pile. An opponent chooses one of the piles. Put that pile into your hand and the other into your graveyard.": you separate them,
  // an opponent you choose picks the pile for your hand not seeing the face-down one's cards (effects.js downPiles 'opp_picks'); the
  // hand and graveyard steps after it are its words (claimed)
  { const pm = e.op === 'look_at' && /^look at the top (one|two|three|four|five|six|seven|\d+) cards? of your library and separate them into a face-down pile and a face-up pile$/.exec(words);
    if (pm && /\bseparate them into a face-down pile and a face-up pile\. an opponent chooses one of (?:the|those) piles\. put that pile into your hand and the other into your graveyard\.?$/.test(lc(a && a.text) + ' ' + lc(def && def.text).replace(/\s+/g, ' '))) {
      const effs = (a && a.effects) || [], i = effs.indexOf(e), rest = effs.slice(i + 1);
      if (rest.length && rest.every(x => x && (x.op === 'draw' || x.op === 'mill'))) { for (const x of rest) claim(x);
        rd.form = 'piles_down'; rd.who = 'opp_picks'; rd.n = ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 })[pm[1]] || +pm[1]; return rd; } } }
  // e3 (Phyrexian Portal): "If your library has ten or more cards in it, target opponent looks at the top ten cards of your library and
  // separates them into two face-down piles. Exile one of those piles. Search the other pile for a card, put it into your hand, then
  // shuffle the rest of that pile into your library.": all of it (effects.js look_at 'portal'; the library-size condition is checked
  // there); the exile and the search are its words
  if (e.op === 'look_at' && /^target opponent looks at the top ten cards of your library and separates them into two face-down piles$/.test(words) && /^(?:\{[^}]+\}: )?if your library has ten or more cards in it, target opponent looks at the top ten cards of your library and separates them into two face-down piles\. exile one of those piles\. search the other pile for a card, put it into your hand, then shuffle the rest of that pile into your library\.?$/.test(lc((a && a.text) || '').trim()) && e.target && e.target.who === 'target_opponent') {
    const L = listOf(a && a.effects, []), i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1)) if (x && (x.op === 'exile' || x.op === 'search_library')) claim(x);
    rd.form = 'portal'; rd.pub = false; rd.n = 10; rd.condRead = true; return rd;
  }
  // c5c34c (Ashnod's Cylix): "Target player looks at the top three cards of their library, puts one of them back on top of their library,
  // then exiles the rest.": all of it (effects.js look_at 'keep_one_exile'); the tuck and the exile after it are its words
  { const cm = e.op === 'look_at' && /^target player looks at the top (two|three|four|five) cards of their library, puts one of them back on top of their library, then exiles the rest$/.exec(words);
    if (cm) { const effs = (a && a.effects) || [], i = effs.indexOf(e), rest = effs.slice(i + 1);
      if (rest.length === 2 && rest[0] && rest[0].op === 'tuck' && rest[1] && rest[1].op === 'exile') { for (const x of rest) claim(x);
        rd.form = 'keep_one_exile'; rd.pub = false; rd.n = ({ two: 2, three: 3, four: 4, five: 5 })[cm[1]]; return rd; } } }
  // T326 (Fortune's Favor): "Target opponent looks at the top four cards of your library and separates them into a face-down pile and a
  // face-up pile. Put one pile into your hand and the other into your graveyard.": Sauron's Ransom's piles with a target opponent
  // (effects.js downPiles 'target_opponent', chosenPlayer); the hand and graveyard steps after it are its words (claimed)
  { const pm = e.op === 'look_at' && /^target opponent looks at the top (one|two|three|four|five|six|seven|\d+) cards? of your library and separates them into a face-down pile and a face-up pile$/.exec(words);
    if (pm && /\bseparates them into a face-down pile and a face-up pile\. put one pile into your hand and the other into your graveyard\.?$/.test(lc(a && a.text) + ' ' + lc(def && def.text).replace(/\s+/g, ' '))) {
      const effs = (a && a.effects) || [], i = effs.indexOf(e), rest = effs.slice(i + 1);
      if (rest.length && rest.every(x => x && (x.op === 'draw' || x.op === 'mill'))) { for (const x of rest) claim(x);
        rd.form = 'piles_down'; rd.who = 'target_opponent'; rd.n = ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 })[pm[1]] || +pm[1]; return rd; } } }
  // T344 (Wheel of Misfortune): a secret bid, each player a number 0 or more, revealed together (effects.js bidOp: ctx.bids)
  if (e.op === 'reveal' && /^each player secretly chooses a number (?:0|zero) or greater, then all players reveal those numbers simultaneously and determine the highest and lowest numbers revealed this way$/.test(words)) { rd.form = 'bid'; return rd; }
  // T20: "Destroy target creature. Its controller manifests dread." (Unwanted Remake), "counter target spell. Its controller
  // manifests dread." (Fear of Impostors): the data's look_at holds the keyword action (701.62); the controller of the object
  // the step before removed (ctx.thatController) manifests dread
  // T20 (Arvinox): "For as long as those cards remain exiled, you may look at them, you may cast …": looking at one's own
  // permission's cards is information (the cast permission is the play_from_zone after it, read/play_from_zone.js)
  if (e.op === 'look_at' && !own && /\bfor as long as those cards remain exiled, you may look at them, you may cast permanent spells from among them\b/.test(at)) { rd.form = 'static'; rd.what = 'exiled_look'; return rd; }
  if (e.op === 'look_at' && /^its controller manifests dread\b/.test(own) && /\b(?:destroy|counter|exile) target [a-z ]+\. its controller manifests dread\b/.test(at)) { rd.form = 'manifest_ctl'; return rd; }
  classify(e, rd, words, at, a, def);
  return rd;
}

function clean(t, def) {
  let s = String(t || '');
  if (def && def.name) for (const nm of [def.name].concat(def.name.includes(' // ') ? def.name.split(' // ') : [], def.name.includes(',') ? [def.name.split(',')[0]] : []).filter(Boolean).sort((x, y) => y.length - x.length)) s = s.split(nm).join('~');
  return lc(s.replace(/\([^)]*\)/g, ' '));
}

const VASTLANDS = /\beach player looks at the top five cards of their library and may reveal a land card and\/or an instant or sorcery card from among them\. each player puts the cards they revealed this way into their hand and the rest on the bottom of their library in a random order\b/;
const SA_PILES = /\breveal the top (?:[a-z]+|\d+|x plus one) cards of your library and separate them into two piles\. an opponent chooses one of those piles\. put (?:that pile into your hand and the other into your graveyard|a card from the chosen pile into your hand, then put all other cards revealed this way on the bottom of your library in any order)\b/;   // (e2 Truth or Tale: one card of the chosen pile, the rest to the bottom: read/draw.js 'opp_picks_one')
function classify(e, rd, w0, at, a, def) {
  let w = w0, m0;
  // trip3 (Shadow Prophecy): a spell's ability word before the words ("Domain — Look at the top X cards …"): a label (207.2c)
  { const aw = /^([a-z ]+?) \u2014 /.exec(w || ''); if (aw && require('./ability_word').WORDS.includes(aw[1])) w = w.slice(aw[0].length); }
  // T326 (The Raven's Warning II): the data's "delayed trigger this turn: " before the effect of a "whenever … this turn" delayed
  // trigger (read/branch.js turn_when): the words after it ("that player" is the event's)
  if (/^delayed trigger this turn: /.test(w || '') && e.condition && (() => { try { return require('./branch').read(e.condition).k === 'turn_when'; } catch (_) { return false; } })()) w = w.replace(/^delayed trigger this turn: /, '');
  // (T326, Tezzeret, Master of Metal: the data's condition "until you reveal an artifact card" only restates the reveal's own words)
  const untilOwn = e.condition && /^until (?:you reveal an? [a-z ]+? card|(?:x|two|three|four|five) land cards are revealed)$/i.test(String(e.condition.text || '').trim().replace(/\.$/, '')) && lc(e.text || w0 || "").includes(lc(e.condition.text).trim().replace(/\.$/, ""));
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); if ((form === 'until' || (form === 'by' && rd.by === 'mill')) && untilOwn) rd.condRead = true; return rd; };
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  if (/^(?:you may )?have defending player play with their hand revealed for as long as this creature remains on the battlefield$/.test(w)) return set('static', { what: 'hands_revealed', pub: true });   // e3e415 (Stromgald Spy)
  // c5 (Noxious Vapors): "Each player reveals their hand, chooses one card of each color from it, then discards all other nonland
  // cards.": each player keeps one card per colour (a card may be the one for several) and its lands; effects.js reveal 'vapors'
  // does the discard too (the discard sentence is this one's: read/discard.js 'by')
  if (/^each player reveals their hand, chooses one card of each colou?r from it$/.test(w) && /\beach player reveals their hand, chooses one card of each colou?r from it, then discards all other nonland cards\b/.test(lc((a && a.text) || ''))) return set('vapors');
  // T326 (Mirror-Mad Phantasm): "… shuffles it into their library. If that player does, they reveal cards from the top of that library
  // until a card named <this card> is revealed. The player puts that card onto the battlefield and all other cards revealed this way into
  // their graveyard.": the owner reveals until a card with this card's name, puts it onto the battlefield (effects.js peek
  // 'until_named_self'); the rest are the mill's ('looked'), the put the play_from_zone's words for this one
  { const nm = /\bshuffles it into their library\. if that player does, they reveal cards from the top of that library until a card named ([a-z0-9' ,-]+|~) is revealed\. the player puts that card onto the battlefield and all other cards revealed this way into their graveyard\b/.exec(lc(at || ''));
    if (nm && def && (lc(String(def.name)) === nm[1] || nm[1] === '~') && /^if that player does, they reveal cards from the top of that library until a card named (?:[a-z0-9' ,-]+|~) is revealed$/.test(lc(w0 || '').replace(/\.$/, '').trim())) return set('until_named_self'); }
  // T326 (Thunderous Debut): "Look at the top twenty cards … You may reveal up to two creature cards from among them. If this spell was
  // bargained, put the revealed cards onto the battlefield. Otherwise, put the revealed cards into your hand. Then shuffle.": the
  // picks kept for the put after it (effects.js peek 'pick_reveal', ctx.revealPicks; read/search_library.js revealed_to)
  { const dm = /\blook at the top (\w+) cards of your library\. you may reveal up to (one|two|three) (creature|artifact|land) cards from among them\. if this spell was bargained, put the revealed cards onto the battlefield\. otherwise, put the revealed cards into your hand\. then shuffle\b/.exec(lc(at || ''));
    const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, twenty: 20 };
    if (dm && N[dm[1]] && /^(?:you may )?reveal up to (?:one|two|three) [a-z]+ cards from among them$/.test(lc(w0 || '').replace(/\.$/, '').trim())) return set('pick_reveal', { n: N[dm[1]], k: N[dm[2]], type: dm[3] }); }
  // T326 (Knight-Errant of Eos): "You may reveal up to two creature cards with mana value X or less from among them, where X is the
  // number of creatures that convoked this creature. Put the revealed cards into your hand, then shuffle." after "look at the top N":
  // the picks to hand, the library shuffled (effects.js peek 'convoke_pick'; obj.convokedWith from Game#cast)
  { const cm = /^(?:you may )?reveal up to (one|two|three) (creature|artifact|land) cards? with mana value x or less from among them, where x is the number of creatures that convoked this creature\. put the revealed cards? into your hand, then shuffle$/.exec(lc(w0 || '').replace(/\.$/, '').trim());
    const tm = cm && /\blook at the top (\w+) cards of your library\./.exec(lc(at || ''));
    const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
    if (cm && tm && N[tm[1]]) return set('convoke_pick', { n: N[tm[1]], k: N[cm[1]], type: cm[2] }); }
  // T326 (Munda, Ambush Leader): "you may look at the top four cards of your library. If you do, reveal any number of Ally cards from
  // among them, then put those cards on top of your library in any order and the rest on the bottom in any order.": one step,
  // the reveal's (effects.js peek 'keep_top': the look asked, the cards of the kind kept on top, the rest to the bottom); its other parts by it
  { const km = /\byou may look at the top (\w+) cards of your library\. if you do, reveal any number of ([a-z]+) cards from among them, then put those cards on top of your library in any order and the rest on the bottom in any order\b/.exec(lc(at || ''));
    const nn = km && ({ two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 })[km[1]];
    if (nn) {
      const ww = lc(w0 || '').replace(/\.$/, '').trim();
      if (e.op === 'reveal' && new RegExp('^reveal any number of ' + km[2] + ' cards from among them$').test(ww)) return set('keep_top', { n: nn, sub: km[2], may: true });
      if (e.op === 'look_at' && /^(?:you may look at the top \w+ cards of your library|put those cards on top of your library in any order|(?:and )?the rest on the bottom in any order)$/.test(ww)) return set('by', { by: 'reveal' });
    } }
  // T225: the transmute ability's own reveal step, filed with no words beside its search (Perplex): the search reveals what it
  // finds (read/search_library.js reads the keyword's reminder)
  if (!w && /^transmute\b/.test(lc(at)) && listOf(a && a.effects, []).some(x => x !== e && x.op === 'search_library')) { const k = require('./keyword').kw(def, 'transmute'); if (k && !k.unread) return set('by', { by: 'search' }); }
  // e3 (Howltooth Hollow): the hideaway trigger filed as "Hideaway 4" with no reminder: its look is the keyword's ("look at the top four
  // cards of your library", 702.75a)
  { const hm = !w && e.op === 'look_at' && def && def.keywords && def.keywords.has && def.keywords.has('hideaway') ? /^hideaway (\d+)$/.exec(lc(at || '').trim()) : null;
    if (hm) w = 'look at the top ' + (['zero', 'one', 'two', 'three', 'four', 'five', 'six'][+hm[1]] || hm[1]) + ' cards of your library'; }
  if (!w) return unread('(no words)');
  w = w.replace(/^(?:then|and|if you do),? /, '').replace(/^then /, '').replace(/^you (?=look at the top )/, '');
  // T326 (Farsight Ritual: "If this spell was bargained, look at the top eight cards of your library instead."): the one step of an
  // "instead" branch, its words with the branch's own condition: the look itself (effects.js runList: the look before it is replaced)
  if (e.op === 'look_at' && !e.text && a && Array.isArray(a.effects)) {
    const par = a.effects.find(x => x && x.op === 'branch' && Array.isArray(x.sub) && x.sub.length === 1 && x.sub[0] === e && x.condition && x.condition.text);
    const ct = par && lc(par.condition.text).trim().replace(/[.,]$/, '');
    if (ct && w.startsWith(ct + ', ') && /\binstead$/.test(w) && require('./branch').isRead(par.condition)) w = w.slice(ct.length + 2).replace(/\s+instead$/, '');
  }
  // T326 (Mesmeric Sliver): "fateseal N" (701.29a: look at the top N cards of an opponent's library, any number to the bottom, the rest on
  // top): the look at the target opponent's library the data files (read/tuck.js "put that card on the bottom of that library")
  // c5 (Spin into Myth): "fateseal 2" with no look of its own words: the target opponent's top N, any number to the bottom, the rest on
  // top in any order (effects.js reveal 'fateseal')
  { const fm = e.op === 'look_at' && e.target && e.target.who === 'target_opponent' && /^fateseal (\d+|two|three|four)$/.exec(w); if (fm) return set('fateseal', { n: /^\d+$/.test(fm[1]) ? +fm[1] : { two: 2, three: 3, four: 4 }[fm[1]], pub: false }); }
  if (e.op === 'look_at' && e.target && e.target.who === 'target_opponent') w = w.replace(/^fateseal (?:1|one): look at the top card of an opponent's library$/, "look at the top card of target opponent's library");   // (T326: "You look at the top four cards …", Witness the Future)
  // T326 (Omnath, Locus of All): "If you don't reveal it, put it into your hand." filed as "put it into your hand, whether or not you
  // reveal it": the looked-at card (ctx.last) to its owner's hand (effects.js reveal 'last_to_hand')
  // T326 (Chancellor of the Spires): "You may reveal this card from your opening hand. If you do, at the beginning of the first
  // upkeep, …": the reveal is made before the game (game.js openingHandActions, read/trigger_phase.js rd.opening), not by the trigger
  if (e.op === 'reveal' && /^(?:you may )?reveal this card from your opening hand$/.test(w) && /^you may reveal this card from your opening hand\. if you do, at the beginning of the first upkeep, /.test(lc(at || ''))) return set('by', { by: 'opening', pub: true });
  if (e.op === 'reveal' && /^its controller reveals cards from the top of their library until they reveal a card that shares a card type with it$/.test(w) && lc(at || '').includes('for each permanent exiled this way, its controller reveals cards from the top of their library until they reveal a card that shares a card type with it, puts that card onto the battlefield, then shuffles')) return set('by', { by: 'repeat_for_each', pub: true });   // c5c34c (Chaotic Transformation: repeat_for_each 'polymorph_each')
  if (e.op === 'reveal' && /^put it into your hand, whether or not you reveal it$/.test(w)) return set('last_to_hand', { pub: false });
  // e2 (Devourer of Destiny): "Look at the top four cards of your library. You may put one of those cards back on top of your library.
  // Exile the rest.": one of the looked-at cards kept on top (effects.js 'keep_one_top'); the rest are read/exile.js 'looked_rest'
  if (e.op === 'look_at' && /^you may put one of those cards back on top of your library\.?$/.test(lc(e.text || '').trim()) && /\blook at the top \w+ cards of your library\. you may put one of those cards back on top of your library\. exile the rest\b/.test(lc(at || ''))) return set('keep_one_top', { pub: false, may: false });   // (its "you may" is the handler's: a person may keep none)
  // T326 (Sigarda's Splendor): "note your life total": the life total kept on this permanent (effects.js look_at 'note_life';
  // Game#enter notes it as the permanent enters; filter.js 'noted_life')
  if (e.op === 'look_at' && /^note your life total$/.test(w)) return set('note_life', { pub: false });
  // T326 (Apple of Eden, Isu Relic): "Look at target opponent's hand and exile those cards face down. You may play those cards this
  // turn, and mana of any type can be spent to cast them. Until end of turn, whenever you play a land or cast a spell this way, its
  // owner draws a card. At the beginning of the next end step, return the exiled cards to their owner's hand.": all of it
  // (effects.js look_at 'apple'); the steps after it are its words (claimed)
  if (e.op === 'look_at' && /^look at target opponent'?s hand$/.test(w) && /\blook at target opponent'?s hand and exile those cards face down\. you may play those cards this turn, and mana of any type can be spent to cast them\. until end of turn, whenever you play a land or cast a spell this way, its owner draws a card\. at the beginning of the next end step, return the exiled cards to their owner'?s hand\b/.test(at || '')) {
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1)) claim(x);
    return set('apple', { pub: false });
  }
  // T326 (Guided Passage): "Reveal the cards in your library. An opponent chooses from among them a creature card, a land card, and a
  // noncreature, nonland card. You put the chosen cards into your hand. Then shuffle.": all of it (effects.js reveal 'opp_kinds');
  // the steps after it are its words (claimed)
  if (e.op === 'reveal' && /^reveal the cards in your library$/.test(w) && /\breveal the cards in your library\. an opponent chooses from among them a creature card, a land card, and a noncreature, nonland card\. you put the chosen cards into your hand\. then shuffle\b/.test(lc(at || '').replace(/\s+/g, ' '))) {
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1)) claim(x);
    return set('opp_kinds', { pub: true });
  }
  // T326 (Zimone's Experiment): "Look at the top five cards of your library. You may reveal up to two creature and/or land cards from
  // among them, then put the rest on the bottom of your library in a random order. Put all land cards revealed this way onto the
  // battlefield tapped and put all creature cards revealed this way into your hand.": all of it (effects.js look_at 'top_split');
  // the steps after the look are its words (claimed)
  { const zm = TOP_SPLIT.exec(lc(at || '').replace(/\s+/g, ' '));
    if (zm && e.op === 'look_at' && /^look at the top \w+ cards of your library$/.test(w)) {
      const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }, L = (a && a.effects) || [], i = L.indexOf(e);
      if (N[zm[1]] && N[zm[2]] && [zm[3], zm[4]].includes(zm[5]) && [zm[3], zm[4]].includes(zm[6]) && zm[5] !== zm[6]) {
        if (i >= 0) for (const x of L.slice(i + 1)) claim(x);
        return set('top_split', { pub: false, n: N[zm[1]], k: N[zm[2]], kinds: [zm[3], zm[4]], bf: zm[5], hand: zm[6] });
      }
    }
    if (zm && e.op === 'reveal' && e.rdBy === 'reveal') return set('by', { by: 'reveal' });
  }
  // T326 (Guild Feud): "target opponent reveals the top three cards of their library, may put a creature card from among them onto the
  // battlefield, then puts the rest into their graveyard. You do the same with the top three cards of your library. If two creatures
  // are put onto the battlefield this way, those creatures fight each other.": all of it (effects.js reveal 'feud'); the steps after
  // this one are its words (claimed)
  // e2 (Extract Brain): "Target opponent chooses X cards from their hand. Look at those cards. You may cast a spell from among them
  // without paying its mana cost.": all of it (effects.js reveal 'opp_choose_x'); the steps after this one are its words (claimed)
  if (e.op === 'reveal' && /^target opponent chooses x cards from their hand\. look at those cards$/.test(w) && /^target opponent chooses x cards from their hand\. look at those cards\. you may cast a spell from among them without paying its mana cost\.?$/.test(lc(at || '').trim())) {
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1)) claim(x);
    return set('opp_choose_x', { pub: false });
  }
  // e2 (Clone Shell, Summoner's Egg): "turn the exiled card face up" (an imprint's card, exiled face down with this object:
  // obj.exiledWith; 607.2a): it is shown, and "it" for the rest of the ability (effects.js reveal 'face_up')
  if (/^turn the exiled card face up$/.test(w)) return set('face_up', { pub: true });
  // c5c34c (Grimoire Thief): "Turn all cards exiled with this creature face up": every card its exile marked (effects.js reveal 'face_up')
  if (/^turn all cards exiled with this (?:creature|artifact|enchantment|permanent) face up$/.test(w)) return set('face_up', { pub: true, all: true });
  if (/^target opponent reveals the top (two|three|four|five|\d+) cards of their library$/.test(w) && /\btarget opponent reveals the top \w+ cards of their library, may put a creature card from among them onto the battlefield, then puts the rest into their graveyard\. you do the same with the top \w+ cards of your library\. if two creatures are put onto the battlefield this way, those creatures fight each other\.?$/.test(at || '')) {
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1)) claim(x);
    return set('feud', { pub: true, n: ({ two: 2, three: 3, four: 4, five: 5 })[/top (\w+)/.exec(w)[1]] || +/top (\d+)/.exec(w)[1] || 3 });
  }
  // T326: "Reveal the top five cards of your library and separate them into two piles. An opponent chooses one of those piles. Put
  // that pile into your hand and the other into your graveyard." (Steam Augury): the separation is the draw's (read/draw.js shape
  // 'opp_picks', effects.js drawPiles); this reveals
  if (SA_PILES.test(lc(at)) && / and separate them into two piles$/.test(w)) w = w.replace(/ and separate them into two piles$/, '');
  // T326 batch E (Epiphany at the Drownyard): "the top X plus one cards": the effect's own amount ("X plus one", read/amount.js)
  if ((SA_PILES.test(lc(at)) || /\breveal the top x plus one cards of your library\. choose an? [a-z]+ card and\/or an? [a-z]+ card from among them\./.test(lc(at))) && /^reveal the top x plus one cards of your library$/.test(w) && e.n && /^x plus one$/i.test(String(e.n.formula || '').trim())) w = 'reveal the top x cards of your library';
  // T326: cascade's reminder (702.85a) filed as a reveal (Ardent Plea): Game#cascade plays it as the spell is cast, as for the
  // exile filing (read/exile.js 'by' cascade)
  if (/^exile cards from the top of your library until you exile a nonland card that costs less$/.test(w) && /^cascade\b/.test(lc(at))) return set('by', { by: 'cascade' });
  // T175: "Each player looks at the top five cards of their library and may reveal a land card and/or an instant or sorcery card
  // from among them. Each player puts the cards they revealed this way into their hand and the rest on the bottom of their
  // library in a random order." (Explore the Vastlands): the reveal does all of it for each player (effects.js peek
  // 'each_top_pick'); the look, the "puts … into their hand" and the "rest on the bottom" are its (by)
  if (VASTLANDS.test(lc(at).replace(/\s+/g, ' '))) {
    if (/^(?:may )?reveal a land card and\/or an instant or sorcery card from among them$/.test(w)) return set('each_top_pick', { n: 5, kinds: [['land'], ['instant', 'sorcery']], covers: ((a && a.effects) || []).filter(x => x && x !== e && (x.op === 'draw' || x.op === 'tuck')) });   // (T284: the pieces it does, credited to coverage)
    if (/^each player looks at the top five cards of their library$/.test(w)) return set('by', { by: 'reveal' });
  }
  // T326 batch E (Over the Top): "Each player reveals a number of cards from the top of their library equal to the number of nonland
  // permanents they control, puts all permanent cards they revealed this way onto the battlefield, and puts the rest into their
  // graveyard.": all of it here, for each player (effects.js reveal 'each_top_perms'); the put and the rest are this one's (rdBy)
  if (e.op === 'reveal' && /^each player reveals a number of cards from the top of their library equal to the number of nonland permanents they control$/.test(w) && /^each player reveals a number of cards from the top of their library equal to the number of nonland permanents they control, puts all permanent cards they revealed this way onto the battlefield, and puts the rest into their graveyard\.?$/.test(lc(at).trim())) {
    for (const x of listOf(a && a.effects, [])) if (x && x !== e && (x.op === 'reanimate' || x.op === 'mill')) Object.defineProperty(x, 'rdBy', { value: 'reveal', configurable: true, writable: true, enumerable: false });
    return set('each_top_perms', { pub: true });
  }
  // T326 (Stronghold Gambit): "Each player chooses a card in their hand. Then each player reveals their chosen card. The owner of each
  // creature card revealed this way with the lowest mana value puts it onto the battlefield.": all of it here (effects.js reveal
  // 'each_hand_lowest'); the put is this one's (rdBy)
  if (e.op === 'reveal' && /^each player chooses a card in their hand\. then each player reveals their chosen card$/.test(w) && /^each player chooses a card in their hand\. then each player reveals their chosen card\. the owner of each creature card revealed this way with the lowest mana value puts it onto the battlefield\.?$/.test(lc(at).trim())) {
    for (const x of listOf(a && a.effects, [])) if (x && x !== e && x.op === 'play_from_zone') Object.defineProperty(x, 'rdBy', { value: 'reveal', configurable: true, writable: true, enumerable: false });
    return set('each_hand_lowest', { pub: true });
  }
  // T175: "Discover 10" filed as a reveal (Hit the Mother Lode): the discover (701.57) effects.js runList plays (rd.form 'discover')
  if ((m0 = /^discover (\d+)$/.exec(w)) && e.op === 'reveal') return set('discover', { n: +m0[1], by: 'discover' });
  // the search reveals what it finds (701.23a; read/search_library.js rd.reveal); explore reveals its own card (701.44a)
  if (/\bsearch(?:es)? (?:your|their|its owner's|target player's|that player's) library\b/.test(w) || (/^reveal (?:it|them|that card|those cards)\b/.test(w) && /\bsearch (?:your|their) library\b/.test(at) && !/\btop\b/.test(w))) return set('by', { by: 'search' });
  if (/\bexplores?\b/.test(w)) return set('by', { by: 'explore' });
  // e2 (Point the Way): "Search your library for up to X basic land cards … Put those cards onto the battlefield tapped, then
  // shuffle." the second sentence filed as a reveal of its own: the search before it read it (its rd.to / rd.tapped)
  { const pm = e.op === 'reveal' && /^put (?:those cards|them|that card|it) onto the battlefield( tapped)?,? then shuffle$/.exec(w);
    const sx = pm && listOf(a && a.effects, []).find(x => x !== e && x.op === 'search_library');
    const sr = sx && RSL.read(sx, a, def);
    if (sr && !sr.unread && sr.form === 'search' && sr.to === 'battlefield' && !!sr.tapped === !!pm[1]) return set('by', { by: 'search' }); }
  // T326 day D (Boldwyr Heavyweights: "each opponent may search their library for a creature card and put it onto the battlefield.
  // Then each player who searched their library this way shuffles."): the search's own shuffle (read/search_library.js shuffle,
  // each searcher's library), filed again as this effect
  if (/^(?:then )?each player who searched their library this way shuffles$/.test(w) && listOf(a && a.effects, []).some(x => { if (!x || x.op !== 'search_library') return false; let r = null; try { r = require('./search_library').read(x, a, def); } catch (_) { return false; } return !!r && !r.unread && r.shuffle === true && r.may === true; })) return set('by', { by: 'search' });
  // T183: "Exile the top card of your library face down and look at it" (Ugin, the Ineffable): the exile beside it does the move
  // face down (read/exile.js faceDown); its controller looking at the card it exiled is information, nothing of its own
  if (e.op === 'look_at' && /^exile the top (?:card|\w+ cards) of your library face down and look at (?:it|them)$/.test(w) && listOf(a && a.effects, []).some(x => x !== e && x.op === 'exile' && /\bface down\b/i.test(String(x.text || '')))) return set('by', { by: 'exile' });
  // T69: "Then look at the exiled cards and put them on top of your library in any order" (Scroll Rack): the cards its own exile
  // took from the hand face down; the one who orders them (read/tuck.js 'exiled', order 'any') sees them: nothing of its own
  if (/^look at the exiled cards$/.test(w) && /\bexile any number of cards from your hand face down\b[^]*\bthen look at the exiled cards and put them on top of your library in any order\b/.test(lc(at))) return set('by', { by: 'tuck' });
  // P45b: clash (701.30): "clash with an opponent" (with or without its reminder) / "each clashing player reveals the top card
  // of their library, then puts it on top or bottom": Game#clash; the clash's other sentences filed as their own effects
  // (choose "Clash with an opponent.", tuck "each clashing player puts that card on …") are this one's (claimed)
  // T326 (Marvo, Deep Operative): "Whenever Marvo attacks, clash with defending player": the player it attacks (Game#clash ctx.clashWith)
  if (/^clash with defending player$/.test(w) && a && a.trigger && a.trigger.event === 'attack') return set('clash', { pub: true, defending: true });
  if (CLASH.test(w)) {
    for (const x of listOf(a && a.effects, [])) if (x !== e && x.op !== 'branch' && x.op !== 'modal' && CLASH.test(clean(x.text, def).replace(/\.$/, '').replace(/^(?:then|and),? /, ''))) claim(x);
    return set('clash', { pub: true, may: /^you may clash\b/.test(w) });   // (e3e415 Sentry Oak: "you may clash": effects.js asks a person; the AI clashes)
  }
  // T326 (Keranos, God of Storms): "Reveal the first card you draw on each of your turns": Game#draw reveals it and runs the
  // card's "whenever you reveal a … card this way" (read/trigger_draw.js revealWay)
  // T326 (Booby Trap): "The chosen player reveals each card they draw.": information only, the cards public as they are drawn; the card's
  // draw trigger (read/trigger_draw.js whose 'chosen', chosenName) sees each one's name (Game#draw's evt.obj)
  if (/^the chosen player reveals each card they draw$/.test(w) && a && !a.trigger && def && (def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'draw' && /^when the chosen player draws a card with the chosen name\b/i.test(String(r.a.text || '')))) return set('by', { by: 'trigger_draw' });
  if (/^reveal the first card you draw on each of your turns$/.test(w) && a && !a.trigger) return set('static', { what: 'first_draw', yourTurn: true, pub: true });
  if (/^reveal the first card you draw each turn$/.test(w) && a && !a.trigger) return set('static', { what: 'first_draw', pub: true });   // e3 (Rowen: every turn, not optional)
  if (/^you may reveal the first card you draw each turn as you draw it$/.test(w) && a && !a.trigger) return set('static', { what: 'first_draw', pub: true });   // (T326: God-Eternal Kefnet, any turn, optional)
  // information only
  if (/^(?:you may )?look at the top card of your library (?:at )?any time$/.test(w)) return set('static', { what: 'top_any_time', pub: false });
  // T326 (Lens of Clarity): "… and at face-down creatures you don't control any time": information only (the pilot never reasons
  // about another player's face-down identities, so nothing in play changes)
  // (T326, Found Footage: "… face-down creatures your opponents control any time")
  // c5 (Revealing Wind): "You may look at each face-down creature that's attacking or blocking.": information only, as it resolves
  if (/^(?:you may )?look at each face-down creature that'?s attacking or blocking$/.test(w)) return set('static', { what: 'face_down_combat', pub: false });
  // (c5c34c Lumbering Laundry: "Until end of turn, you may look at …": the same information, for the turn)
  if (/^(?:until end of turn, )?(?:you may )?look at face-down creatures (?:you don'?t control|your opponents control) (?:at )?any time$/.test(w)) return set('static', { what: 'face_down_any_time', pub: false });
  if (/^(?:you |players )?play with the top card of (?:your|their) librar(?:y|ies) revealed$/.test(w)) return set('static', { what: 'top_revealed', pub: true });
  // trip3 (Sen Triplets): "… that player … plays with their hand revealed" this turn: information only, as below
  // trip3 (Shared Fate): "Each player may look at cards they exiled with this enchantment": its face-down cards (read/replacement.js
  // SHARED_DRAW), information only
  if (w === 'each player may look at cards they exiled with this enchantment' && require('./replacement').SHARED_DRAW.test(String((def && def.text) || '').toLowerCase())) return set('static', { what: 'exiled', pub: false });
  if (w === 'plays with their hand revealed' && /^at the beginning of your upkeep, choose target opponent\. this turn, that player can'?t cast spells or activate abilities and plays with their hand revealed\. you may play lands and cast spells from that player'?s hand this turn\.?$/.test(String((a && a.text) || '').toLowerCase().trim())) return set('static', { what: 'hands_revealed', pub: true });
  // c5c34c (Firestorm Phoenix): "Until that player's next turn, that player plays with that card revealed in their hand and can't play
  // it.": information only (the ban: read/restriction.js cast_ban)
  if (w === 'that player plays with that card revealed in their hand' && /\buntil that player'?s next turn, that player plays with that card revealed in their hand and can'?t play it\.?$/.test(String((a && a.text) || '').toLowerCase())) return set('static', { what: 'card_revealed', pub: true });
  if (/^(?:players|your opponents|each player|each opponent) plays? with (?:their|his or her) hands? revealed$/.test(w)) return set('static', { what: 'hands_revealed', pub: true });
  // e3e415 (Stromgald Spy): "you may have defending player play with their hand revealed for as long as this creature remains on the
  // battlefield": public information, nothing the engine plays differently (as above)
  // (see the classify head: the line runs before any "defending player" reading)
  if (/^(?:you may )?look at (?:the )?cards? exiled with (?:this [a-z]+|~)$|^you may look at (?:it|that card|those cards|them) for as long as (?:it|they) remains? exiled$/.test(w)) return set('static', { what: 'exiled', pub: false });
  // an "if it's a <kind> card, ..." the data holds as the effect's condition (the branch reader, P33, reads it)
  if ((e.condition || !rd.own) && /^if [^,]+, (?=(?:you may )?reveal\b)/.test(w)) w = w.replace(/^if [^,]+, /, '');
  // "Then shuffle." / "that player shuffles" filed as reveal (Transmute Artifact)
  if (/^(?:then )?shuffle$/.test(w)) return set('shuffle', { whose: 'you' });
  if (/^(?:then )?that player shuffles$/.test(w)) return set('shuffle', { whose: 'that' });
  // "each opponent reveals cards … until they reveal a land card, then puts those cards into their graveyard": the mill
  // filed beside it does it (effects.js mill, Consuming Aberration)
  // (T138: the data's clause may end at the comma before ", then puts those cards into their graveyard": Destroy the Evidence)
  /* c5c34c (Thought Dissector): "Target opponent reveals cards from the top of their library until an artifact card or X cards are revealed,
     whichever comes first. If an artifact card is revealed this way, put it onto the battlefield under your control and sacrifice this
     artifact. Put the rest of the revealed cards into that player's graveyard.": the whole procedure (effects.js reveal 'dissector'); the
     put, the sacrifice and the rest's mill are its words (rdBy) */
  if (e.op === 'reveal' && /^target opponent reveals cards from the top of their library until an artifact card or x cards are revealed, whichever comes first$/.test(w)
    && /\btarget opponent reveals cards from the top of their library until an artifact card or x cards are revealed, whichever comes first\. if an artifact card is revealed this way, put it onto the battlefield under your control and sacrifice (?:this artifact|~)\. put the rest of the revealed cards into that player'?s graveyard\.?$/.test(lc(at || '').trim())) {
    const L = listOf(a && a.effects, []), by = x => { try { Object.defineProperty(x, 'rdBy', { value: 'reveal', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
    for (const x of L) if (x && x !== e && (x.op === 'gain_control' || x.op === 'sacrifice_forced' || x.op === 'mill')) by(x);
    return set('dissector', { kind: 'artifact' });
  }
  if (e.op === 'reveal' && /^[a-z ]+ reveals cards from the top of their library until they reveal [a-z ]+,$/.test(w)) w = w.replace(/,$/, '');
  if (/^(?:each opponent|target player|target opponent|its controller) reveals cards from the top of their library until they reveal a land card(?:, then puts those cards into their graveyard)?$/.test(w) && listOf(a && a.effects, []).some(x => x.op === 'mill')) return set('by', { by: 'mill' });
  // T50: "… until they reveal X / four land cards" and "that player reveals …" (Mind Grind, Mirko Vosk): only when the mill
  // beside it reads the same until (read/mill.js lands)
  if (/^(?:each opponent|target player|target opponent|its controller|that player) reveals cards from the top of their library until (?:they reveal (?:a land card|(?:x|two|three|four|five) land cards)|(?:x|two|three|four|five) land cards are revealed)$/.test(w)) {
    const ml = listOf(a && a.effects, []).find(x => x.op === 'mill'); let mr = null; try { mr = ml ? require('./mill').read(ml, a, def) : null; } catch (_) { mr = null; }
    if (mr && mr.form === 'until') return set('by', { by: 'mill' });
  }
  // "As this land enters, you may reveal an Elemental card from your hand. If you don't, it enters tapped": the enters-tapped
  // condition game.js reads (read/restriction.js entersTapped 'reveal')
  if (a && a.kind === 'replacement' && /^if you would draw a card, instead reveal the top (two|three|four|five|\d+) cards of your library\. put all creature cards revealed this way into your hand and the rest on the bottom of your library in any order\.?$/.test(lc(at || '').trim())) return set('by', { by: 'replacement' });   // c5c34c (Sages of the Anima): Game#draw (read/replacement.js draw_sages)
  if (/^as (?:this [a-z]+|~) enters(?: the battlefield)?, (?:you may )?reveal\b/.test(w)) return set('by', { by: 'cost' });
  // t326 (Theorist's Sanctum): "you may behold a Jace" of "As this land enters, you may behold a Jace. If you don't, this land enters
  // tapped.": the same enters-tapped condition (read/restriction.js entersTapped 'behold')
  if (/^you may behold an? [a-z]+$/.test(w) && /^as (?:this land|~) enters(?: the battlefield)?, you may behold an? [a-z]+\. if you don'?t, (?:this land|it) enters tapped\b/.test(lc(at || ''))) return set('by', { by: 'cost' });
  // no subject in the words: the data's player ("… then reveals the top card of their library", Chaos Warp)
  // trip3 (Covenant of Minds): "Reveal the top three cards of your library. Target opponent may choose to put those cards into your
  // hand. If they don't, put those cards into your graveyard and draw five cards.": the reveal does it all (effects.js reveal
  // 'opp_hand_or_draw'; the branches and their steps are its)
  { const N = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }, cm = /^reveal the top (\w+) cards of your library\. target opponent may choose to put those cards into your hand\. if they don'?t, put those cards into your graveyard and draw (\w+) cards\.?$/.exec(lc(at || ''));
    if (e.op === 'reveal' && cm && N[cm[1]] && N[cm[2]] && new RegExp('^reveal the top ' + cm[1] + ' cards of your library$').test(w)) {
      const walkC = xs => { for (const x of xs || []) if (x && x !== e) { claim(x); walkC(x.sub); } }; walkC(a && a.effects);
      return set('opp_hand_or_draw', { n: N[cm[1]], draw: N[cm[2]], pub: true }); } }
  // e3 (Clear the Land): "Each player reveals the top five cards of their library, puts all land cards revealed this way onto the
  // battlefield tapped, and exiles the rest": each player with their own cards (effects.js reveal 'each_lands_exile'); the put and the
  // exile filed after it are its words (claimed)
  { const cm = /^each player reveals the top (\w+) cards of their library, puts all land cards revealed this way onto the battlefield tapped, and exiles the rest$/.exec(w);
    if (cm && num(cm[1]) > 0) { const L = (a && a.effects) || [], i = L.indexOf(e);
      if (i >= 0) for (const x of L.slice(i + 1, i + 3)) if (x && (x.op === 'reanimate' || x.op === 'exile')) claim(x);
      return set('each_lands_exile', { pub: true, n: num(cm[1]) }); } }
  // e2 (Duskmantle Seer): "each player reveals the top card of their library, loses life equal to that card's mana value, then
  // puts it into their hand": each player in turn, with their own card (effects.js reveal 'top_each_lose_hand'); the lose_life and
  // the "puts it into their hand" filed after it are its words (claimed)
  if (/^each player reveals the top card of their library$/.test(w) && /\beach player reveals the top card of their library, loses life equal to that card'?s mana value, then puts it into their hand\.?$/.test(at || '')) {
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1, i + 3)) if (x && (x.op === 'lose_life' || x.op === 'draw')) claim(x);
    return set('top_each_lose_hand', { pub: true });
  }
  // c5 (Wood Sage): "reveal the top four cards of your library and put all of them with that name into your hand": the put is the
  // effect filed after it (read/reanimate.js revealed_named)
  if (/^reveal the top (\w+) cards of your library and put all of them with that name into your hand$/.test(w)) { const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1]; if (nx && nx.op === 'return_from_gy' && /^put all of them with that name into your hand\.?$/i.test(String(nx.text || '').trim())) w = w.replace(/ and put all of them with that name into your hand$/, ''); }
  // c5 (Ambassador K'Ehleyr): "each player reveals the top card of their library, then draws a card" (parley): the draw is the draw filed
  // after it (each player); this is the reveal
  if (/^each player reveals the top card of their library, then draws a card$/.test(w)) { const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1]; if (nx && nx.op === 'draw' && nx.target && nx.target.who === 'each_player') w = 'each player reveals the top card of their library'; }
  if (/^reveals\b/.test(w)) { const who = e.target && e.target.who; const sj = { owner: 'its owner', controller: 'its controller', target_player: 'target player', target_opponent: 'target opponent', each_player: 'each player', each_opponent: 'each opponent' }[who]; if (!sj) return unread(w); w = sj + ' ' + w; }
  rd.may = /^you may\b/.test(w);
  w = w.replace(/^you may /, '');
  let m;
  // "reveal it" / "reveal that card" / "reveal those cards": what the effect before found or drew
  // T226: "you may look at the top four cards of your library. If you do, reveal up to one land card from among them, then put
  // that card on top of your library and the rest on the bottom in a random order" (Planar Atlas): one of the cards looked at,
  // chosen (none is a choice) and shown; it stays in the library for the tuck after it (read/tuck.js 'pick_top')
  if ((m = /^reveal up to one (land|creature|artifact|enchantment|instant|sorcery|planeswalker) card from among them$/.exec(w)) && /\blook at the top (?:two|three|four|five|six|seven) cards of your library\b/.test(at)) return set('pick_show', { kind: m[1] });
  // trip3 (Break Out): "You may reveal a creature card from among them. If that card has mana value 2 or less, …" (the next
  // sibling a branch on the revealed card): the same up-to-one pick
  if ((m = /^(?:you may )?reveal an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker) card from among them$/.exec(w)) && /\blook at the top (?:two|three|four|five|six|seven) cards of your library\b/.test(at) && (() => { const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1]; return !!(nx && nx.op === 'branch' && /^if (?:that|the revealed) card\b/i.test(String((nx.condition && nx.condition.text) || ''))); })()) return set('pick_show', { kind: m[1] });
  // T322: the same with any kind read/search_library.js descOf reads ("reveal up to one basic land card from among them", Fertile
  // Thicket): rd.find
  if ((m = /^reveal up to one ([a-z ]+?) card from among them$/.exec(w)) && /\blook at the top (?:two|three|four|five|six|seven) cards of your library\b/.test(at)) {
    const d = RSL.descOf(m[1]); if (d && !d.any && !/ and |,/.test(m[1])) return set('pick_show', { find: { alts: d.alts } }); }
  // trip3 (Silhana Wayfinder): "You may reveal a creature or land card from among them and put it on top of your library" before "put the
  // rest on the bottom …": up to one shown; it stays in the library, out of the rest (ctx.revealed), so it ends on top
  if ((m = /^(?:you may )?reveal an? ([a-z ]+?) card from among them and put it on top of your library$/.exec(w)) && /\blook at the top (?:two|three|four|five|six|seven) cards of your library\b/.test(at) && /\bput the rest on the bottom of your library\b/.test(at)) {
    const d = RSL.descOf(m[1]); if (d && !d.any) return set('pick_show', { find: { alts: d.alts } }); }
  // e2 (Whiskervale Forerunner): "you may reveal a creature card with mana value 3 or less from among them" (the may is up to one)
  if ((m = /^(?:you may )?reveal an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker) card with mana value (\d+) or less from among them$/.exec(w)) && /\blook at the top (?:two|three|four|five|six|seven) cards of your library\b/.test(at)) return set('pick_show', { kind: m[1], mvMax: +m[2] });
  // T226: "Look at the top card of your library. You may reveal it if it's a land card. Create … if you revealed it this way."
  // (Fisher's Talent): the card looked at, shown only when it is of that type (read/branch.js 'revealed_you')
  if ((m = /^reveal it if it'?s an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker) card$/.exec(w)) && /\blook at the top card of your library\b/.test(at)) return set('shown', { plural: false, ifKind: m[1] });
  // T326: "Reveal target face-down permanent. If it's a creature card, you may turn it face up." (Hauntwoods Shrieker): its card is
  // shown (701.20a); "it" after it is that permanent, its card's characteristics (effects.js peek face_down_target)
  if (/^reveal target face-down permanent$/.test(w)) return set('face_down_target', { targets: true });
  if ((m = /^reveal (it|them|that card|those cards|the card|the cards)( and put (?:it|that card|them) into your hand)?$/.exec(w))) { const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1];
    // T326: the same words filed again as the next effect ("you may reveal it and put it into your hand", Cabaretti Ascendancy):
    // the copy is this one's (it would put the card into the hand a second time)
    if (m[2] && nx && nx.op !== 'branch' && nx.op !== 'modal' && nx.op !== 'draw' && /^(?:you may )?reveal (?:it|that card) and put (?:it|that card) into your hand$/.test(clean(nx.text, def).replace(/\.$/, ''))) claim(nx);
    return set('shown', { plural: /them|those|cards/.test(m[1]), toHand: !!m[2] && !(nx && nx.op === 'draw') }); }   // a draw filed after it puts the card (Sarinth Steelseeker)
  // T103: "choose a card at random in your graveyard" (Deadbridge Chant): one card of that graveyard, at random (not a target);
  // it is the card the rest of the ability names ("if it's a creature card, put it onto the battlefield": ctx.chosen / ctx.last)
  if ((m = /^choose a card at random (?:in|from) (your|target player's|target opponent's|that player's) graveyard$/.exec(w))) return set('gy_random', { whose: WHOSE[m[1]], pub: true });
  // P45b: "Look at a card at random in target player's hand" (Urza's Bauble): only the looker sees it
  if ((m = /^look at a card at random in (target player's|target opponent's|that player's) hand$/.exec(w))) return set('hand_random', { whose: WHOSE[m[1]], pub: false });
  // T326 (Rise // Fall's Fall): "Target player reveals two cards at random from their hand, then discards each nonland card revealed this way.":
  // two at random (effects.js hand_random nFixed); the discard after it takes the nonland ones (read/discard.js nonland_revealed)
  if (/^(?:target player )?reveals two cards at random from their hand$/.test(w) && e.target && e.target.who === 'target_player' && /^target player reveals two cards at random from their hand, then discards each nonland card revealed this way\.?$/.test(lc(a && a.text || '').trim())) return set('hand_random', { whose: 'aim', nFixed: 2, pub: true });
  // c5 (Nebuchadnezzar): "target opponent reveals X cards at random from their hand": X of them at random (effects.js hand_random n)
  if ((m = new RegExp('^(?:' + SUBJ_RE + ' )?reveals? x cards at random from (?:their|your) hand$').exec(w))) {
    const whose = m[1] ? SUBJ[m[1]] : 'you';
    if (!whose || whose === 'defending' || whose === 'opp' || !e.n) return unread(w);
    return set('hand_random', { whose, nX: true });
  }
  // "target opponent reveals a card at random from their hand"
  if ((m = new RegExp('^(?:' + SUBJ_RE + ' )?reveals? a card at random from (?:their|your) hand$').exec(w))) {
    const whose = m[1] ? SUBJ[m[1]] : 'you';
    if (!whose || whose === 'defending' || whose === 'opp') return unread(w);
    return set('hand_random', { whose });
  }
  // P45b: "target player reveals three cards from their hand and you choose one of them" / "reveals X cards …, where X is …" /
  // "a number of cards … equal to …": the discard after it reveals them and has the choice made (read/discard.js rd.revealN)
  if ((m = new RegExp('^(?:' + SUBJ_RE + ' )?reveals? (a|an|one|two|three|four|five|x|a number of|that many) cards? from (?:their|your) hand\\b(?! at random)').exec(w))) {   // (c5 Vizkopa Confessor: 'that many', the exile after it)
    const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1];
    // c5 (Vizkopa Confessor): the exile after it reveals that many (read/exile.js revealN; read by words here: the exile's reading may
    // be the one in progress)
    if (m[2] === 'that many' && nx && nx.op === 'exile' && /\bpay any amount of life\. target opponent reveals that many cards from their hand\. you choose one of them and exile it\b/.test(lc(at || ''))) return set('by', { by: 'exile' });
    let dr = null; try { dr = nx && nx.op === 'discard' ? require('./discard').read(nx, a, def) : null; } catch (_) { dr = null; }
    if (dr && !dr.unread && dr.revealN !== undefined) return set('by', { by: 'discard' });
    let xr = null; try { xr = nx && nx.op === 'exile' ? require('./exile').read(nx, a, def) : null; } catch (_) { xr = null; }
    if (xr && !xr.unread && xr.form === 'hand' && xr.revealN !== undefined) return set('by', { by: 'exile' });
    // T326 (Infernal Tutor): "Reveal a card from your hand. Search your library for a card with the same name as that card": the
    // search picks and reveals it (read/search_library.js sameRef 'ownReveal')
    if (/^reveal (?:a card from|a creature card in) your hand$/.test(w) && nx && nx.op === 'search_library' && /\bwith the same name as that card\b/i.test(String(nx.text || ''))) return set('by', { by: 'search_library' });
    return unread(w);
  }
  // T326 (Darigaaz, the Igniter): "… choose a color, then that player reveals their hand and ~ deals damage to the player equal to the
  // number of cards of that color revealed this way": the hand of the player the trigger is about; the choice and the damage are the
  // effects beside it (read/amount.js revealedColour)
  if (/^(?:if you do, )?choose a colou?r, then that player reveals their hand and (?:~|it|this creature|[a-z]+) deals damage to the player equal to the number of cards of that colou?r revealed this way$/.test(w) && evtPlayerHead(a)) return set('hand', { whose: 'that', pub: true });
  // T326 (Psychotic Episode): "Target player reveals their hand and the top card of their library. You choose a card revealed
  // this way. That player puts the chosen card on the bottom of their library.": the tuck after it does all of it (read/tuck.js hand_top)
  if (/^target player reveals their hand and the top card of their library$/.test(w) && /\. you choose a card revealed this way\. that player puts the chosen card on the bottom of their library\b/.test(lc(at))) return set('by', { by: 'tuck' });
  // P45b: a whole hand revealed, then a rider the effect after it does ("and you choose a nonland card from it. Exile that
  // card", "and discards all nonland cards", "then you choose a card other than a basic land card from it"): the hand is
  // revealed here, the choice and what happens to it are that effect's (exile / discard / search_library / damage)
  // (e3, Devour Intellect: "If mana from a Treasure was spent to cast this spell, instead that player reveals their hand, you choose a
  // nonland card from it, then that player discards that card": the branch's own words lead it; its condition is the branch's)
  { const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1];
    const iw = e.condition ? null : /^if [^,]+, instead (?=that player reveals their hand, you choose\b)/.exec(w), w0 = w; if (iw && L.some(b => b && b.op === 'branch' && (b.sub || []).includes(e) && b.condition && RB0().isRead(b.condition) && lc(w).startsWith(lc(b.condition.text) + ', instead '))) w = w.slice(iw[0].length);
    // t326 (Gruesome Discovery: "Morbid — If a creature died this turn, instead that player reveals their hand, you choose two cards from
    // it, then that player discards those cards."): the branch's words without its condition (the data filed that apart, read)
    if (!iw && !e.condition && /^instead that player reveals their hand, you choose\b/.test(w) && L.some(b => b && b.op === 'branch' && (b.sub || []).includes(e) && b.condition && RB0().isRead(b.condition))) w = w.slice('instead '.length);
    // e3e415 (River's Grasp: "If {B} was spent to cast this spell, target player reveals their hand, you choose …"): the branch's read
    // condition leads the words; its condition is the branch's
    { const bl = !iw && !e.condition && L.find(b => b && b.op === 'branch' && (b.sub || []).includes(e) && b.condition && RB0().isRead(b.condition) && lc(w).startsWith(lc(b.condition.text).replace(/[.,]$/, '') + ', '));
      if (bl) w = w.slice(lc(bl.condition.text).replace(/[.,]$/, '').length + 2).replace(/, then that player discards that card$/, ''); }
    const mh = new RegExp('^(?:have )?(?:' + SUBJ_RE + ' )?reveals? (?:their|his or her|your) hand(?:,? and |,? then |\\. |, (?=you choose\\b))(?:you choose\\b.* from it|discards? .+)$').exec(iw ? w.replace(/, then that player discards that card$/, '') : w);
    if (mh && nx && HAND_RIDER_OPS.has(nx.op)) {
      const whose = mh[1] ? SUBJ[mh[1]] : 'you';
      if (!whose || whose === 'defending') return unread(w);
      return set('hand', { whose: whose === 'opp' ? 'aim' : whose, pub: true, rider: nx.op });
    }
    w = w0;
    // "Look at target player's hand and choose a card from it. That player discards that card." (Thrull Surgeon, Mind Warp):
    // the hand is looked at here; the choosing caster's discard / exile does the rest (its reader reads who chooses)
    const ml = /^look at (target player's|target opponent's|that player's|each opponent's) hand and choose (?:a|one|two|three|x|up to (?:one|two|three|x)) cards?(?: [a-z ,]+?)? from it(?:, where x is [^.]+)?$/.exec(w);   // (e3e415 Discordant Dirge: ", where x is the number of verse counters on this enchantment": the discard's own X)
    if (ml && nx && (nx.op === 'discard' || nx.op === 'exile' || nx.op === 'tuck')) {
      let dr = null; try { dr = nx.op === 'discard' ? require('./discard').read(nx, a, def) : null; } catch (_) { dr = null; }
      if (nx.op === 'discard' && !(dr && !dr.unread && dr.caster)) return unread(w);
      if (nx.op === 'exile' && !(nx.rd && nx.rd.form === 'hand' && nx.rd.chooser === 'you')) return unread(w);
      if (nx.op === 'tuck') { let tr = null; try { tr = nx.rd || require('./tuck').read(nx, a, def); } catch (_) { tr = null; } if (!(tr && tr.form === 'hand_choose')) return unread(w); }   // (T326 Agonizing Memories: read/tuck.js hand_choose)
      return set('hand', { whose: WHOSE[ml[1]], pub: false, rider: nx.op });
    } }
  // T326 (Vivien, Arkbow Ranger: "You may reveal a creature card you own from outside the game and put it into your hand"): a
  // Commander game has no cards outside the game (as read/search_library.js 'outside', Mastermind's Acquisition): never one
  if (/^reveal an? (?:[a-z]+ (?:or [a-z]+ )?)?card you own from outside the game and put it into your hand$/.test(w)) return set('outside', {});
  // e3e415 (Coax from the Blind Eternities): "You may reveal an Eldrazi card you own from outside the game or choose a face-up Eldrazi card you
  // own in exile. Put that card into your hand.": no card outside a Commander game; a face-up card of that subtype in your exile, into
  // your hand (effects.js reveal 'exile_own_pick'; the put into hand is this reading's)
  { const om = /^(?:you may )?reveal an? ([a-z]+) card you own from outside the game or choose a face-up \1 card you own in exile$/.exec(w);
    const L0 = (a && a.effects) || [], nx0 = L0[L0.indexOf(e) + 1];
    if (om && nx0 && nx0.op === 'bounce' && /^put that card into your hand\.?$/i.test(String(nx0.text || '').trim())) { claim(nx0); return set('exile_own_pick', { sub: om[1], may: /^you may /.test(w) }); } }   // (e3 Golden Wish: "an artifact or enchantment card")
  // e3e415 (Vulcan Mind-Meld): "Target opponent looks at the top card of your library, then exiles it face down. You look at the top two
  // cards of their library, then exile them face down. For each card exiled this way, the player who exiled it may play it for as long
  // as it remains exiled. Mana of any type can be spent to cast spells this way.": one reading (effects.js reveal 'mind_meld'); the two
  // exiles, the second look and the permission are this reading's
  if (e.op === 'look_at' && /^target opponent looks at the top card of your library$/.test(w)) {
    const L1 = (a && a.effects) || [], i1 = L1.indexOf(e), nx = L1.slice(i1 + 1, i1 + 5);
    const at1 = String((a && a.text) || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (nx.length === 4 && nx[0].op === 'exile' && nx[1].op === 'look_at' && nx[2].op === 'exile' && nx[3].op === 'play_from_zone'
      && /^target opponent looks at the top card of your library, then exiles it face down\. you look at the top two cards of their library, then exile them face down\. for each card exiled this way, the player who exiled it may play it for as long as it remains exiled\. mana of any type can be spent to cast spells this way\.?$/.test(at1)) {
      nx.forEach(claim); return set('mind_meld', { whose: 'aim', mine: 1, theirs: 2 });
    } }
  // c5c34c (Legion Angel): "reveal a card you own named Legion Angel from outside the game …": the same, none outside the game
  if (/^reveal a card you own named [a-z0-9 ,'-]+ from outside the game and put it into your hand$/.test(w)) return set('outside', {});   // (e3 Golden Wish: "an artifact or enchantment card")
  // e3 (Aven Soulgazer, Smoke Teller): "Look at target face-down creature": information only, nothing moves (708.6: its controller may always look)
  if (e.op === 'look_at' && /^look at target face-down creature$/.test(w)) return set('static', { what: 'face_down_look' });
  // T326 (Spy Network): "Look at target player's hand, the top card of that player's library, and any face-down creatures they control":
  // the hand look (the rest is information only, as the hand is: nothing moves)
  // t326 (Kuroki, Thief of Talents): "If they do, look at that player's hand and you may cast a spell from their hand …": the target opponent's
  // hand, seen by you (the play_from_zone beside it is read/play_from_zone.js 'opp_hand_free')
  if (e.op === 'look_at' && /\btarget opponent may draw [a-z]+ cards?\. if they do, look at that player'?s hand and you may cast a spell from their hand without paying its mana cost\b/.test(lc(at || ''))) return set('hand', { whose: 'aim', pub: false });
  if (/^look at target player's hand, the top card of that player's library, and any face-down creatures they control$/.test(w)) return set('hand', { whose: WHOSE["target player's"], pub: false, more: true });
  // trip3 (Thought Hemorrhage): "Choose a nonland card name. Target player reveals their hand.": the name chosen first (effects.js
  // reveal 'hand' chooseName), the damage and the search after it count and find that name
  if ((m = /^choose (an? [a-z, ]*?card name)\. target player reveals their hand$/.exec(w))) { const ph = require('./choose').phrase(m[1]); if (ph && ph.kind === 'card_name') return set('hand', { whose: SUBJ['target player'] === 'opp' ? 'aim' : SUBJ['target player'], pub: true, chooseName: ph }); }
  // a whole hand
  if ((m = new RegExp('^(?:have )?(?:' + SUBJ_RE + ' )?(reveals?|looks? at) (?:their|his or her|your) hand$').exec(w)) || (m = /^(?:()(look at) )(target player's|target opponent's|that player's|an opponent's|each opponent's|its controller's|defending player's) hand$/.exec(w))) {
    const whose = m[3] ? WHOSE[m[3]] : m[1] ? SUBJ[m[1]] : 'you';
    // T326: "Whenever Zara attacks, look at defending player's hand" (Zara, Renegade Recruiter): the attack's player (effects.js
    // drawSeats 'that': ctx.evt.opp); outside an attack trigger there is no defending player to name
    if (whose === 'defending' && a && a.trigger && a.trigger.event === 'attack') return set('hand', { whose, pub: /reveal/.test(m[2]) });
    // e3 (Port Inspector): "Whenever this creature becomes blocked, you may look at defending player's hand": the player it attacked (information only)
    if (whose === 'defending' && a && a.trigger && a.trigger.event === 'becomes_blocked') return set('hand', { whose, pub: false });
    if (!whose || whose === 'defending') return unread(w);
    return set('hand', { whose: whose === 'opp' ? 'aim' : whose, pub: /reveal/.test(m[2]) });
  }
  // T322: "you may reveal X black cards in your hand. If you do, target creature gets -X/-X" (Nightshade Assassin): any number,
  // chosen; X is how many were revealed (ctx.x, rd.setX)
  if ((m = /^reveal x ([a-z ,]+?) cards? (?:from|in) your hand$/.exec(w)) && !(e.n && e.n.kind === 'fixed')) {
    const d = RSL.descOf(m[1]);
    if (!d || d.any || (a && a.kind !== 'triggered')) return unread(w);
    return set('from_hand', { find: { alts: d.alts }, n: 'any', setX: true });
  }
  // T326 (Retraced Image): "Reveal a card in your hand, then put that card onto the battlefield if it has the same name as a
  // permanent": any card (the pick prefers one with a permanent's name: effects.js from_hand sameName)
  if (/^reveal a card (?:from|in) your hand$/.test(w)) return set('from_hand', { find: { any: true }, n: 1, sameName: /\bif it has the same name as a permanent\b/.test(lc(at)) });
  // T326 (Kamahl's Summons): "Each player may reveal any number of creature cards from their hand": every player shows what they
  // choose from their own hand (whose 'each'; effects.js from_hand keeps each player's cards, ctx.revealedEach)
  if ((m = /^each player (?:may )?reveals? any number of ([a-z ,]+?) cards? from their hand$/.exec(w))) {
    const d = RSL.descOf(m[1]);
    if (!d || d.any) return unread(w);
    return set('from_hand', { find: { alts: d.alts }, n: 'any', whose: 'each' });
  }
  // e3e415 (Phosphorescent Feast, chroma): "Reveal any number of cards in your hand. You gain 2 life for each green mana symbol in those
  // cards' mana costs.": any cards, the AI's pick (pilot.chooseSearch); the count is filter.js wayPips
  if (/^reveal any number of cards in your hand$/.test(w) && /^chroma — reveal any number of cards in your hand\. you gain \d+ life for each (?:white|blue|black|red|green) mana symbol in those cards' mana costs\.?$/.test(lc(at).trim())) return set('from_hand', { find: { any: true }, n: 'any' });
  // "you may reveal a Dinosaur card from your hand" / "reveal any number of blue cards in your hand"
  if ((m = /^reveal (a|an|one|two|three|any number of) ([a-z ,]+?) cards? (?:from|in) your hand$/.exec(w))) {
    const d = RSL.descOf(m[2]);
    if (!d || d.any) return unread(w);
    if (a && a.kind === 'replacement') return set('by', { by: 'cost' });
    return set('from_hand', { find: { alts: d.alts }, n: m[1] === 'any number of' ? 'any' : num(m[1]) });
  }
  // T326 (Psychic Surgery: "Whenever an opponent shuffles their library, you may look at the top two cards of that library."): that
  // library is the shuffling player's (the event's player: 'that')
  if (/^(?:you may )?look at the top (?:card|\w+ cards) of that library$/.test(w) && a && a.trigger && /^whenever an opponent shuffles their library\b/.test(lc(a.text))) w = w.replace(/of that library$/, "of that player's library");
  // trip3 (Warp World): "Each player shuffles all permanents they own into their library, then reveals that many cards from the top of
  // their library. Each player puts all artifact, creature, and land cards revealed this way onto the battlefield, then does the same for
  // enchantment cards, then puts all cards revealed this way that weren't put onto the battlefield on the bottom of their library.": the
  // whole ability (effects.js reveal 'warp'), its other effects claimed
  if (/^(?:then )?(?:each player )?reveals? that many cards from the top of their library$/.test(w) && a && /^each player shuffles all permanents they own into their library, then reveals that many cards from the top of their library\. each player puts all artifact, creature, and land cards revealed this way onto the battlefield, then does the same for enchantment cards, then puts all cards revealed this way that weren'?t put onto the battlefield on the bottom of their library\.?$/.test(lc(a.text).trim())) {
    for (const x of (a.effects || [])) if (x && x !== e && (x.op === 'tuck' || x.op === 'reanimate')) claim(x);
    return set('warp', { pub: true });
  }
  // trip3 (Tamiyo, Collector of Tales): "Choose a nonland card name, then reveal the top four cards of your library": the name is the
  // choose effect's before it (read/choose.js card_name); this is the reveal
  { const cm = /^choose an? (?:nonland )?card name, then ((?:reveal|look at) the top .+)$/.exec(w), L = (a && a.effects) || [], i = L.indexOf(e);
    if (cm && i > 0 && L[i - 1] && L[i - 1].op === 'choose' && L[i - 1].choice === 'card_name') w = cm[1]; }
  // T326 (Wood Sage): "… reveal the top four cards of your library and put all of them with that name into your hand": the reveal; the
  // put is the return after it (read/reanimate.js among_lib)
  { const L = (a && a.effects) || [], i = L.indexOf(e), nm = /^(reveal the top \w+ cards of your library) and put all of them with that name into your hand$/.exec(w);
    if (nm && L.slice(0, i).some(x => x && x.op === 'choose' && x.choice === 'card_name') && L.slice(i + 1).some(x => x && (x.op === 'return_from_gy' || x.op === 'search_library') && /^put all of them with that name into your hand\.?$/i.test(String(x.text || '').trim()))) w = nm[1]; }   // (e3e415 Desperate Research: filed as a search)
  /* c5c34c (Tahngarth's Glare): "Look at the top three cards of target opponent's library, then put them back in any order. That
     player looks at the top three cards of your library, then puts them back in any order.": your top three, ordered by the player
     whose library you looked at (effects.js top orderBy 'that': ctx.topSeat) */
  if ((m = /^that player looks at the top (two|three|four|five) cards of your library, then puts them back in any order$/.exec(w)) && /^look at the top (\w+) cards of target opponent's library, then put them back in any order\. that player looks at the top \1 cards of your library, then puts them back in any order\.?$/.test(lc((a && a.text) || '').trim())) return set('top', { whose: 'you', n: num(m[1]), back: 'any', orderBy: 'that' });
  // the top N of a library
  { const re = new RegExp('^(?:' + SUBJ_RE + ' )?(?:(?:shuffles? (?:your|their) library, then )?)(reveals?|looks? at) the top (card|(\\w+) cards) of (your|their|target player\'s|target opponent\'s|that player\'s|that opponent\'s|each player\'s|each opponent\'s|an opponent\'s|defending player\'s|its owner\'s) library(.*)$');
    if ((m = re.exec(w))) {
      let whose = WHOSE[m[5]];
      if (m[5] === 'their') whose = m[1] ? SUBJ[m[1]] : evtPlayerHead(a) ? 'that' : null;   // T237: "deals combat damage to a player, look at the top card of their library" (Dream-Thief's Bandana): the event's player
      else if (m[1] && m[5] === 'your') return unread(w);           // another player looks at your library (piles)
      // T326 (Goblin Guide: "Whenever this creature attacks, defending player reveals the top card of their library"): the attack's
      // player (effects.js drawSeats thatIs 'defending'), as Zara's hand above; outside an attack trigger there is none to name
      if (!whose || whose === 'opp' || (whose === 'defending' && !(a && a.trigger && /^(?:attack|unblocked)$/.test(a.trigger.event)))) return unread(w);   // (T326 Coral Fighters: "attacks and isn't blocked")
      if (/^shuffle/.test(w.replace(SUBJ_RE, '').trim()) || /\bshuffles? (?:your|their) library, then\b/.test(w)) rd.shuffleFirst = true;
      let n = m[4] ? (m[4] === 'x' ? null : num(m[4])) : 1;
      if (m[4] && n == null && m[4] !== 'x') return unread(w);
      let tail = m[6].trim().replace(/^,\s*/, '');
      if (/^where x is\b/.test(tail)) { if (!e.n) return unread(w); tail = ''; }
      if (n == null && !e.n) return unread(w);
      const extra = {};
      if ((m = /^(?:,? ?then )?(?:put them back in any order|put them back on top of your library in any order)(?:\. you may shuffle(?: your library)?)?$/.exec(tail))) { extra.back = 'any'; extra.mayShuffle = /shuffle/.test(tail); tail = ''; }
      // P45b: "… then put them back in any order. You may have that player shuffle." (Portent): you decide, that player shuffles
      else if (whose !== 'you' && /^(?:,? ?then )?put them back in any order\. you may have that player shuffle(?: their library)?$/.test(tail)) { extra.back = 'any'; extra.mayShuffle = 'that'; tail = ''; }
      else if (/^and put (?:it|that card) into your hand$/.test(tail)) { extra.toHand = true; tail = ''; }
      /* c5c34c (Reviving Vapors): "Reveal the top three cards of your library and put one of them into your hand.": the pick is the
         ability's own bounce effect (read/search_library.js pickWords 'pick' from the revealed cards) */
      else if (whose === 'you' && /^and put one of them into your hand$/.test(tail) && listOf(a && a.effects, []).some(x => x !== e && x.op === 'bounce' && /^put one of them into your hand$/i.test(String(x.text || '').trim()))) { tail = ''; }
      // e3e415 (Stomping Slabs): "…, then put those cards on the bottom of your library in any order" (effects.js top: back 'bottom')
      else if (whose === 'you' && /^(?:,? ?then )?put (?:them|those cards) on the bottom of your library in any order$/.test(tail)) { extra.back = 'bottom'; tail = '';
        // (the data's own copy of that sentence, a tuck after it: this reveal plays it)
        for (const x of (a && a.effects) || []) if (x && x !== e && x.op === 'tuck' && /^(?:then )?put (?:them|those cards) on the bottom of your library in any order\.?$/i.test(String(x.text || '').trim())) Object.defineProperty(x, 'rdBy', { value: 'reveal', configurable: true, writable: true, enumerable: false }); }
      // P45b: the pick in the same effect: "…, then put one of them into your hand and the rest into your graveyard" (Organ
      // Hoarder), ". Put up to two of them into your hand and the rest on the bottom of your library in a random order" (The
      // Mana Rig): read/search_library.js pickWords, run after the look (rd.then)
      else if (whose === 'you' && /^(?:,? ?then |\. )put\b/.test(tail)) {
        const t2 = tail.replace(/^(?:,? ?then |\. )/, ''), upTo = /^put up to \w+ of (?:them|those cards)\b/.test(t2);
        let p = null; try { p = RSL.pickWords(t2.replace(/^put up to (\w+) of\b/, 'put $1 of'), {}); } catch (_) { p = null; }
        if (p && upTo) p.upTo = true;
        if (p && !p.unread && p.form === 'among' && p.to && p.find) { extra.then = { form: 'among', find: p.find, n: p.n, to: p.to, rest: p.rest || null, tapped: !!p.tapped, upTo: !!p.upTo, may: !!p.may, reveal: false }; tail = ''; }
      }
      if (tail) return unread(w);
      /* c5c34c (Natural Selection): "… then put them back in any order. You may have that player shuffle." with the second sentence filed
         as its own choose effect: Portent's mayShuffle 'that' (that choose is this reading's, read/choose.js rdBy 'reveal') */
      if (extra.back === 'any' && !extra.mayShuffle && (whose === 'aim' || whose === 'target_player' || whose === 'that')) { const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1];
        if (nx && nx.op === 'choose' && /^you may have that player shuffle(?: their library)?\.?$/i.test(String(nx.text || '').trim())) { extra.mayShuffle = 'that'; nx.rdBy = 'reveal'; } }
      if (whose !== 'you' && whose !== 'each' && extra.toHand) return unread(w);
      return set('top', Object.assign({ whose, n }, extra));
    } }
  // T20: "Look at twice X cards from the top of your library" (Stargaze): the effect's own amount (e.n 'twice X', filter.js quantity)
  if (/^(?:reveal|look at) twice x cards from the top of your library$/.test(w) && e.n && /^twice x$/i.test(String(e.n.formula || '').trim())) return set('top', { whose: 'you', n: null });
  // (a1, Glimpse of Tomorrow: "Shuffle all permanents you own into your library, then reveal that many cards …"): thatMany, so the step
  // before (effects.js thatManyNext) hands its count on as "that many"
  if ((m = /^(reveal|look at) that many cards from the top of your library$/.exec(w))) { if (!e.n) return unread(w); return set('top', { whose: 'you', n: null, thatMany: true }); }
  // P45b: another player reveals until (Polymorph, Proteus Staff, Transmogrify, Shape Anew): whose library, and what the
  // effects after it do with the card found ("The player puts that card onto the battlefield") and with the rest ("then
  // shuffles all other cards revealed this way into their library" / "and the rest on the bottom of their library in any
  // order"): read here, those effects are this one's (claimed)
  // ("… that shares a card type with that permanent / with it": the permanent the effect before removed, as it last existed)
  // T177: "Its controller mills that many cards, then exiles cards from the top of their library until they exile a nonland
  // card with a different name than that spell. They may cast that card without paying its mana cost. Then they put the
  // exiled cards on the bottom of their library in a random order." (Tibalt's Trickery): the player is the one the clause
  // before named (the controller of the spell this countered); the free cast is THEIRS and the rest goes to the bottom of
  // THEIR library: one process, read here (form 'exile_until'); the cast and the bottom sentences are claimed
  { const xm = /^exiles cards from the top of their library until they exile a nonland card( with a different name than that spell)?$/.exec(w);
    if (xm) {
      const L = listOf(a && a.effects, []), i = L.indexOf(e);
      const wd = k => (L[k] && L[k].op !== 'branch' && L[k].op !== 'modal' ? clean(L[k].text, def).replace(/\.$/, '') : null);
      const subjOk = i > 0 && /(?:^|\. )its controller mills [a-z ]+$/.test(wd(i - 1) || '') && listOf(a.effects, []).some(x => x.op === 'counter_spell');
      const cast = /^(?:they|that player) may cast (?:that card|it) without paying its mana cost$/.test(wd(i + 1) || '');
      const bottom = /^(?:then )?they put the exiled cards on the bottom of their library in a random order$/.test(wd(i + 2) || '');
      if (!subjOk || !cast || !bottom) return unread(w);
      claim(L[i + 1]); claim(L[i + 2]);
      return set('exile_until', { whose: 'countered_ctl', diffName: !!xm[1], rest: 'bottom_random', pub: true });
    } }
  // e3e415 (Mindblaze): "Target player reveals their library. If that library contains exactly the chosen number of cards with the
  // chosen name, …. Then that player shuffles.": the whole library shown (ctx.revealedLib for the branch, filter.js lib_named_n),
  // then that player's shuffle (effects.js reveal 'library_all' / 'shuffle_that')
  if (/\btarget player reveals their library\. if that library contains exactly the chosen number of cards with the chosen name, [^.]+\. then that player shuffles\.?$/.test(lc(a && a.text).trim())) {
    if (/^then that player shuffles\.?$/.test(lc(e.text).trim())) return set('shuffle_that', { whose: 'that', pub: true });
    if (w === 'target player reveals their library') return set('library_all', { whose: 'aim', pub: true }); }
  // e3e415 (Spellshift): "Its controller reveals cards from the top of their library until they reveal an instant or sorcery card. That
  // player may cast that card without paying its mana cost. Then the player shuffles.": the countered spell's controller, the cards
  // revealed in place, the free cast theirs, then their library shuffled (effects.js exileUntilTheirs rd.reveal); the cast sentence claimed
  if (w === 'its controller reveals cards from the top of their library until they reveal an instant or sorcery card') {
    const L = listOf(a && a.effects, []), i = L.indexOf(e), nx = L[i + 1];
    if (nx && nx.op === 'play_from_zone' && /^that player may cast that card without paying its mana cost\. then the player shuffles\.?$/i.test(String(nx.text || '').trim()) && L.some(x => x.op === 'counter_spell')) {
      claim(nx); return set('exile_until', { whose: 'countered_ctl', reveal: true, stopTypes: ['instant', 'sorcery'], rest: 'shuffle', pub: true });
    } }
  // T217: "you and target opponent each reveal the top card of your library. You each lose life equal to the mana value of
  // the card revealed by the other player. You each put the card you revealed into your hand." (Keen Duelist), "two target
  // players each reveal the top card of their library. They each lose life … Then they each put the card they revealed into
  // their hand." (Parker Luck): one process for the two players (form 'duel'); the two sentences after it are claimed
  { const dm = DUEL_W.exec(w);
    if (dm) {
      const L = listOf(a && a.effects, []), i = L.indexOf(e);
      const wd = k => (L[k] ? clean(L[k].text, def).replace(/\.$/, '') : '');
      if (i >= 0 && L[i + 1] && L[i + 1].op === 'lose_life' && /^(?:you|they) each lose life equal to the mana value of the card revealed by the other player$/.test(wd(i + 1))
          && L[i + 2] && /^(?:then )?(?:you|they) each put the card (?:you|they) revealed into (?:your|their) hands?$/.test(wd(i + 2))) {
        claim(L[i + 1]); claim(L[i + 2]);
        return set('duel', { two: dm[1] === 'two target players' });
      }
      return unread(w);
    } }
  // T3 (Reweave: "Target permanent's controller sacrifices it. If the player does, they reveal cards from the top of their library
  // until they reveal a permanent card that shares a card type with the sacrificed permanent, put that card onto the battlefield, then
  // shuffle."): the sacrificing player's library (whose 'owner': the sacrificed permanent's controller); the move and the shuffle
  // after it (filed as a search) are this effect's (claimed)
  { const L = listOf(a && a.effects, []), i = L.indexOf(e), n1 = L[i + 1] && clean(L[i + 1].text || '', def).replace(/\.$/, '');
    if (/^they reveal cards from the top of their library until they reveal a permanent card that shares a card type with the sacrificed permanent$/.test(w) && i >= 0 && n1 === 'put that card onto the battlefield, then shuffle') {
      claim(L[i + 1]);
      return set('until', { whose: 'owner', find: { alts: RSL.descOf('permanent').alts }, want: 1, pub: true, hitTo: 'battlefield', hitCtl: 'owner', rest: 'shuffle', shareType: 'removed' });
    } }
  // T326 (Synthesis Pod): "Target opponent reveals cards from the top of their library until they reveal a card with mana value equal to
  // <amount>. Exile that card, then that player shuffles.": that player's library; the card found is exiled (ctx.last: the cast after it)
  // and the library shuffled (effects.js peekUntilOther, the amount counted as it resolves); the exile step's words are this effect's (claimed)
  { const mm = new RegExp('^' + SUBJ_RE + ' reveals cards from the top of their library until they reveal a card with mana value equal to (.+)$').exec(w);
    if (mm) { const whose = SUBJ[mm[1]], q = { kind: 'variable', formula: mm[2] }, A = require('./amount').read(q);
      const L = listOf(a && a.effects, []), i = L.indexOf(e), n1 = L[i + 1] && clean(L[i + 1].text || '', def).replace(/\.$/, '');
      if (!['aim', 'that', 'owner'].includes(whose) || !A || A.unread || i < 0 || n1 !== 'exile that card, then that player shuffles') return unread(w);
      claim(L[i + 1]);
      return set('until', { whose, find: { alts: RSL.descOf('card').alts, mv: { op: '=', amt: q } }, want: 1, pub: true, hitTo: 'exile', rest: 'shuffle' }); } }
  // e3 (Gift of Perfection): "Each opponent reveals cards from the top of their library until they reveal a creature card. Assimilate
  // one of the creature cards revealed this way. Then each opponent puts the other cards they revealed this way on the bottom of their
  // library in a random order.": all of it (effects.js reveal 'opp_until_assim'); the assimilate, its counter and the tuck are its words
  if (/^each opponent reveals cards from the top of their library until they reveal a creature card$/.test(w) && /^each opponent reveals cards from the top of their library until they reveal a creature card\. assimilate one of the creature cards revealed this way\. then each opponent puts the other cards they revealed this way on the bottom of their library in a random order\.?(?: \(|$)/.test(lc((a && a.text) || '').trim())) {
    const L = listOf(a && a.effects, []), i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1)) if (x && (x.op === 'gain_control' || x.op === 'put_counter' || x.op === 'tuck')) claim(x);
    return set('opp_until_assim', { pub: true });
  }
  // T326 (Shape Anew): "The controller of target artifact sacrifices it, then reveals cards … until they reveal an artifact card": the
  // subject is the sacrifice's ("its controller": the target's)
  if (/^reveals cards from the top of their library until they reveal an? [a-z]+ card$/.test(w)) { const L = listOf(a && a.effects, []), i = L.indexOf(e), pv = i > 0 ? L[i - 1] : null;
    if (pv && pv.op === 'sacrifice_forced' && /^the controller of target [a-z]+ sacrifices it\b/.test(lc(pv.text || a.text || '').trim())) w = 'its controller ' + w; }
  const shareRemoved = / card that shares a card type with (?:that permanent|it|the destroyed permanent|the exiled permanent)$/.test(w);
  if ((m = new RegExp('^' + SUBJ_RE + ' reveals cards from the top of their library until (?:they reveal (a|an) ([a-z ,]+?) card|(a|an) ([a-z ,]+?) card is revealed)$').exec(w.replace(/ card that shares a card type with (?:that permanent|it|the destroyed permanent|the exiled permanent)$/, ' card')))) {
    const whose = SUBJ[m[1]];
    const d = RSL.descOf(m[3] || m[5]);
    if (!whose || whose === 'opp' || !d || d.any || / and |,/.test(m[3] || m[5])) return unread(w);
    const L = listOf(a && a.effects, []), i = L.indexOf(e), took = [];
    // T219: the cards stay revealed for the sentences after it, which say what happens to them: "Put that card onto the
    // battlefield under your control. That player puts the rest of the revealed cards into their graveyard." (Curse of
    // Unbinding), "The creature gets +1/+0 until end of turn for each card revealed this way. That player puts the revealed
    // cards into their graveyard." (Trepanation Blade): read only when the LAST of them puts every revealed card left into
    // their graveyard (read/mill.js 'looked' 'rest') and the one between is that card's move or a count of the revealed cards
    { const wd = k => (L[k] ? clean(L[k].text || '', def).replace(/\.$/, '') : '');
      const toGy = k => L[k] && L[k].op === 'mill' && /^that player puts the (?:rest of the )?revealed cards into their graveyard$/.test(wd(k));
      const mid = k => L[k] && ((L[k].op === 'reanimate' && /^put that card onto the battlefield under your control$/.test(wd(k)))
        || (L[k].op === 'pump' && /^the creature gets \+\d+\/\+\d+ until end of turn for each card revealed this way$/.test(wd(k))));
      if (!shareRemoved && i >= 0 && (whose === 'that' || whose === 'defending') && mid(i + 1) && toGy(i + 2)) return set('until', { whose, find: { alts: d.alts }, want: 1, pub: true });
      // T326 (Telemin Performance: "Target opponent reveals cards … until they reveal a creature card. That player puts all noncreature
      // cards revealed this way into their graveyard, then you put the creature card onto the battlefield under your control."): the
      // other order, the graveyard step naming every card but the found one (read/mill.js 'rest_but_hit'; read/reanimate.js 'reveal_hit')
      const kw = lc(m[3] || m[5]).trim();
      const toGyNon = k => L[k] && L[k].op === 'mill' && wd(k) === 'that player puts all non' + kw + ' cards revealed this way into their graveyard';
      const midThen = k => L[k] && L[k].op === 'reanimate' && wd(k) === 'then you put the ' + kw + ' card onto the battlefield under your control';
      if (!shareRemoved && i >= 0 && (whose === 'aim' || whose === 'that') && /^[a-z]+$/.test(kw) && toGyNon(i + 1) && midThen(i + 2)) return set('until', { whose, find: { alts: d.alts }, want: 1, pub: true });
      // T326 (Nascent Metamorph: "… target opponent reveals cards … until they reveal a creature card. This creature becomes a copy of that
      // card until end of turn. Then that player puts all cards revealed this way on the bottom of their library in a random order."): the
      // found card is the copy's (read/copy_permanent.js of 'revealHit'); every revealed card goes to the bottom (read/tuck.js)
      const cloneHit = k => L[k] && L[k].op === 'clone' && wd(k) === 'this creature becomes a copy of that card until end of turn';
      const allBottom = k => L[k] && L[k].op === 'tuck' && /^(?:then )?(?:that player )?puts all cards revealed this way on the bottom of their library in a random order$/.test(wd(k));
      if (!shareRemoved && i >= 0 && (whose === 'aim' || whose === 'that') && kw === 'creature' && cloneHit(i + 1) && allBottom(i + 2)) return set('until', { whose, find: { alts: d.alts }, want: 1, pub: true }); }
    // tw a34 (Jhoira, Weatherlight Corsair: "target opponent reveals cards … until they reveal a historic permanent card. You put that
    // card onto the battlefield under your control and lose life equal to that permanent's mana value. That player puts the rest of
    // the revealed cards on the bottom of their library in a random order."): the found card is read/gain_control.js 'reveal_hit''s;
    // the rest go to the bottom here (rd.rest), the tuck sentence claimed (the data drops it from the attack trigger's copy)
    { const nx = L[i + 1], wd1 = nx ? clean(nx.text || '', def).replace(/\.$/, '') : '';
      const restS = "that player puts the rest of the revealed cards on the bottom of their library in a random order";
      if (!shareRemoved && i >= 0 && whose === 'aim' && nx && nx.op === 'gain_control' && /^you put that card onto the battlefield under your control$/.test(wd1)
          && lc(String((def && (def.oracle || def.text || def.oracle_text)) || at || '')).includes(restS)) {
        for (const x of L.slice(i + 2)) if (x && x.op === 'tuck' && clean(x.text || '', def).replace(/\.$/, '') === restS) claim(x);
        return set('until', { whose, find: { alts: d.alts }, want: 1, pub: true, rest: 'bottom_random' }); } }
    if (whose === 'defending') return unread(w);
    const restOf = s => (/^(?:then )?shuffles? (?:all other cards revealed this way|the rest|all the other revealed cards) into (?:their|its owner's) library$/.test(s) ? 'shuffle'
      : /^(?:then |and )?(?:puts? )?the rest on the bottom of their library in any order$/.test(s) ? 'bottom_any'
      : /^(?:then |and )?(?:puts? )?the rest on the bottom of their library in a random order$/.test(s) ? 'bottom_random' : null);
    const n1 = L[i + 1] && clean(L[i + 1].text, def).replace(/\.$/, '');
    const hm = n1 && /^(?:the player|that player|they|its controller) puts? that card onto the battlefield(?:(?:,? and|,) (.+))?$/.exec(n1);
    if (!hm) return unread(w);
    took.push(L[i + 1]);
    let rest = hm[1] ? restOf(hm[1]) : null;
    if (hm[1] && !rest) return unread(w + '. ' + n1);
    if (!rest) { const n2 = L[i + 2] && clean(L[i + 2].text, def).replace(/\.$/, ''); rest = n2 ? restOf(n2) : null; if (rest) took.push(L[i + 2]); }
    if (!rest) return unread(w + '. ' + n1);
    for (const x of took) claim(x);
    return set('until', { whose, find: { alts: d.alts }, want: 1, pub: true, hitTo: 'battlefield', hitCtl: 'owner', rest, shareType: shareRemoved ? 'removed' : null });
  }
  // T326 (Expert-Level Safe): "You and target opponent each secretly choose 1, 2, or 3. Then those choices are revealed.": the target
  // chosen as it is activated, the numbers as it resolves (effects.js reveal 'secret_num': ctx.secretMatch; read/branch.js 'secret_match')
  if (/^you and target opponent each secretly choose 1, 2, or 3\. then those choices are revealed$/.test(w)) return set('secret_num', { pub: true });
  // T326 (Tunnel Vision): "Choose a card name. Target player reveals cards from the top of their library until a card with that name
  // is revealed. If it is, that player puts the rest of the revealed cards into their graveyard and puts the card with the chosen
  // name on top of their library. Otherwise, the player shuffles.": all of it (effects.js reveal 'name_until'; the branch after it
  // is its words, claimed)
  if (/^target player reveals cards from the top of their library until a card with that name is revealed$/.test(w) && /^choose a card name\. target player reveals cards from the top of their library until a card with that name is revealed\. if it is, that player puts the rest of the revealed cards into their graveyard and puts the card with the chosen name on top of their library\. otherwise, the player shuffles\.?$/.test(at || '')) {
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1)) if (x && x.op === 'branch') claim(x);
    return set('name_until', { pub: true });
  }
  // T326 (Conundrum Sphinx): "each player chooses a card name. Then each player reveals the top card of their library. If the card a
  // player revealed has the name they chose, that player puts it into their hand. If it doesn't, that player puts it on the bottom of
  // their library.": all of it (effects.js reveal 'name_top_each'); the two branches after it are its words (claimed)
  if (/^each player chooses a card name\. then each player reveals the top card of their library$/.test(w) && /\. if the card a player revealed has the name they chose, that player puts it into their hand\. if it doesn'?t, that player puts it on the bottom of their library\.?$/.test(at || '')) {
    const L = (a && a.effects) || [], i = L.indexOf(e);
    if (i >= 0) for (const x of L.slice(i + 1, i + 3)) if (x && x.op === 'branch') claim(x);
    return set('name_top_each', { pub: true });
  }
  // T326 (Auratouched Mage): "Otherwise, reveal the Aura card and put it into your hand": the card the search found (ctx.last), from the library
  if (/^reveal the aura card and put it into your hand$/.test(w) && /\bsearch your library for an aura card\b/.test(at || '')) return set('found_to_hand', { pub: true });
  // T326 (Monoxa, Midway Manager): "{6}: Roll a six-sided die." filed as a reveal: the roll is effects.js runList's (DICE, rollDice)
  if (/^roll an? (?:four|six|eight|ten|twelve|twenty|\d+)-sided die$/.test(w)) return set('roll', { pub: false });
  // T326 (Sphinx Ambassador): "search that player's library for a card, then that player chooses a card name. If you searched for a
  // creature card that doesn't have that name, …": the searched player names a card (effects.js reveal 'tp_names': ctx.tpName)
  if (/^(?:then )?that player chooses a card name$/.test(w) && /\bsearch that player'?s library for a card, then that player chooses a card name\b/.test(at || '')) return set('tp_names', { pub: true });
  // T326 (Oath of Druids): "The first player may reveal cards from the top of their library until they reveal a creature card. If
  // the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their
  // graveyard.": the upkeep's player (whose 'that', read/branch.js oath) decides (mayThat); the branch after it moves the cards
  { const om = /^the first player may reveal cards from the top of their library until they reveal an? ([a-z]+) card$/.exec(w), d = om && RSL.descOf(om[1]);
    if (d && !d.any) return set('until', { whose: 'that', find: { alts: d.alts }, want: 1, pub: true, mayThat: true }); }
  // "reveal cards from the top of your library until you reveal a creature card"
  const hitTo = /(?:\.|, then) put that card into your hand$/.test(w) ? 'hand' : null;     // "… Put that card into your hand" in the same effect
  w = w.replace(/(?:\.|, then) put that card [^.]*$/, '');
  // T245: "Choose land or nonland. Reveal cards from the top of your library until you reveal a card of the chosen kind."
  // (Abundant Harvest): the kind is chosen as it resolves (pilot chooseLandOrNonland); the sentence after it moves the card
  if (/^choose land or nonland\. reveal cards from the top of your library until you reveal a card of the chosen kind$/.test(w))
    return set('until', { whose: 'you', find: null, landChoice: true, want: 1, pub: true, hitTo });
  // P45b: "Choose a card name. … reveal cards from the top of your library until you reveal a card with the chosen name / that
  // name" (Demonic Consultation, Spoils of the Vault): the name the choose effect before it chose (ctx.chosenName)
  if (/^reveal cards from the top of your library until you reveal a card with (?:the chosen name|that name)$/.test(w)) {
    const L = listOf(a && a.effects, []), i = L.indexOf(e);
    // (T326, Divining Witch: "{1}{B}, {T}, Discard a card: Choose a card name. Exile the top six cards of your library, then reveal
    // …": no choose effect filed: the name is chosen first as the ability resolves, effects.js nameNow, before the exile)
    const nameNow = !L.slice(0, i).some(x => x.op === 'choose') && /^(?:[^.:]*: )?choose a card name\. /.test(lc(a && a.text).trim());
    if (!nameNow && !L.slice(0, i).some(x => x.op === 'choose' && x.rd && x.rd.kind === 'card_name' && !x.rd.unread) && !L.slice(0, i).some(x => x.op === 'choose' && /^choose a card name$/.test(clean(x.text || a.text, def).replace(/\..*$/, '')))) return unread(w);
    // the card found and the rest, filed as the effects after it: "Put that card into your hand and exile all other cards
    // revealed this way" (read here: the exile part's reading took only one card)
    let j = i + 1, to = hitTo, restTo = null;
    const wd = k => (L[k] && L[k].op !== 'branch' && L[k].op !== 'modal' ? clean(L[k].text, def).replace(/\.$/, '') : null);
    if (wd(j) != null && /^(?:then )?put that card into your hand$/.test(wd(j))) { claim(L[j]); to = 'hand'; j++; }
    if (wd(j) != null && /^(?:and |then )?exile all other cards revealed this way$/.test(wd(j))) { claim(L[j]); restTo = 'exile'; }
    else if (L[j] && L[j].op === 'exile' && !L[j].text && /\bexile all other cards revealed this way\b/.test(at)) { claim(L[j]); restTo = 'exile'; }
    return set('until', Object.assign({ whose: 'you', find: null, nameChosen: true, want: 1, pub: true, hitTo: to, restTo }, nameNow ? { nameNow: true } : {}));
  }
  // T219: "Put target permanent you own on the bottom of your library. Reveal cards from the top of your library until you
  // reveal a card that shares a card type with that permanent." (Reality Scramble): the permanent the tuck before it targeted,
  // as it last existed (effects.js shareType 'removed'); the card found and the rest are the sentences after it (play_from_zone
  // 'that', tuck 'rest')
  if (/^reveal cards from the top of your library until you reveal a card that shares a card type with that permanent$/.test(w)) {
    const L = listOf(a && a.effects, []), i = L.indexOf(e);
    if (i > 0 && L[i - 1].op === 'tuck' && /^put target permanent you own on the bottom of your library$/.test(clean(L[i - 1].text || '', def).replace(/\.$/, '')))
      return set('until', { whose: 'you', find: null, want: 1, pub: true, shareType: 'removed' });
    return unread(w);
  }
  let share = null;
  if (/ cards? that shares a creature type with it$/.test(w)) { share = 'evt'; w = w.replace(/ that shares a creature type with it$/, ''); }
  // T217: "until you reveal X land cards, where X is the number of legendary creatures you control" (The Ring Goes South, Aurora
  // Awakener): X is the data's amount (e.n), counted as it resolves; the words go when the amount reads them
  { const xw = /^(reveal cards from the top of your library until you reveal x [a-z ]+? cards?), where x is (.+)$/.exec(w);
    if (xw && e.n && e.n.kind !== 'fixed') { let AM = null; try { AM = require('./amount').read(e.n.kind === 'count' ? e.n : { kind: 'variable', formula: xw[2] }); } catch (_) { AM = null; } if (AM && !AM.unread) w = xw[1]; } }
  // T322: "... until you reveal a nonland card with mana value 3 or greater" (Sibylline Soothsayer, Treasure Keeper): a fixed
  // mana-value bound on the card found (find.mv, a number: fits() compares it)
  let mvTail = null; const wMv = w;
  { const mt = / card with mana value (\d+) or (greater|less)$/.exec(w); if (mt) { mvTail = { op: mt[2] === 'less' ? '<=' : '>=', n: +mt[1] }; w = w.slice(0, mt.index) + ' card'; } }
  // trip3 (Lukka, Coppercoat Outcast): "Exile target creature you control, then reveal cards from the top of your library until you
  // reveal a creature card with greater mana value": greater than the creature the exile before it took (effects.js ref 'exiled')
  { const mt = / card with greater mana value$/.exec(w), L = mt ? listOf(a && a.effects, []) : [];
    if (mt && L.slice(0, Math.max(0, L.indexOf(e))).some(x => x.op === 'exile')) { mvTail = { op: '>', ref: 'exiled' }; w = w.slice(0, mt.index) + ' card'; } }
  // T322: "... until you reveal a creature card with mana value equal to the result" after "Roll a d8." (Bag of Tricks): the die
  // just rolled (ctx.dieResult; ref 'die', the handler compares it)
  { const mt = / card with mana value equal to the result$/.exec(w), L = mt ? listOf(a && a.effects, []) : [];
    if (mt && L.slice(0, Math.max(0, L.indexOf(e))).some(x => x.op === 'roll_die')) { mvTail = { op: '=', ref: 'die' }; w = w.slice(0, mt.index) + ' card'; } }
  // T322: "... until you reveal a Doctor card, a card with doctor's companion, or a Vehicle card" (An Unearthly Child): a list of
  // kinds where one item is a keyword the card has (find.orKw: read/search_library.js fits)
  let kwAlt = null;
  { const mk = /^(reveal cards from the top of your library until you reveal )an? ([a-z]+) card, a card with ([a-z' ]+?), or an? ([a-z]+) card$/.exec(w);
    if (mk) { kwAlt = [mk[3]]; w = mk[1] + 'a ' + mk[2] + ' or ' + mk[4] + ' card'; } }
  // c5c34c (Plargg, Dean of Chaos): "a nonlegendary, nonland card": both qualifiers on the one card (descOf reads them as one)
  w = w.replace(/ until you reveal a nonlegendary, nonland card$/, ' until you reveal a nonlegendary nonland card');
  if ((m = /^(?:shuffle your library, then )?reveal cards from the top of (?:your library|it) until you reveal (a|an|one|two|three|four|five|x) ([a-z ,]+?) cards?$/.exec(w))) {
    const d = RSL.descOf(m[2]);
    if (!d || d.any || / and |,/.test(m[2])) return unread(w);
    const want = m[1] === 'x' ? 'x' : num(m[1]);
    if (want === 'x' && !e.n) return unread(w);
    if ((mvTail || kwAlt) && want !== 1) return unread(w);
    // e2 (Sanar, Innovative First-Year): the data's amount is the whole "until you reveal X …, where X is <amount>": X is that amount
    { const wx = want === 'x' && /^until you reveal x [^,]+, where x is (.+)$/i.exec(String(e.n && e.n.formula || '').trim());
      if (wx) { const q = require('./amount').read({ kind: 'variable', formula: wx[1] }); if (!q || q.unread) return unread(w);
        return set('until', { whose: 'you', find: Object.assign({ alts: d.alts }, mvTail ? { mv: mvTail } : {}, kwAlt ? { orKw: kwAlt } : {}), want: 'words', wantWords: wx[1], pub: true, shuffleFirst: /^shuffle/.test(w), share, hitTo }); } }
    return set('until', { whose: 'you', find: Object.assign({ alts: d.alts }, mvTail ? { mv: mvTail } : {}, kwAlt ? { orKw: kwAlt } : {}), want, pub: true, shuffleFirst: /^shuffle/.test(w), share, hitTo });
  }
  if (mvTail || kwAlt) return unread(wMv);
  // T326 (Riptide Shapeshifter): "Choose a creature type. Reveal cards from the top of your library until you reveal a creature card of
  // that type.": the type the choose before it chose (ctx.chosenType), one card (Kindred Summons' chosenType)
  if (/^reveal cards from the top of your library until you reveal a creature card of that type$/.test(w) && /\bchoose a creature type\. reveal cards from the top of your library until you reveal a creature card of that type\b/.test(lc(at))) {
    const d = RSL.descOf('creature'); if (d && !d.any) return set('until', { whose: 'you', find: { alts: d.alts }, want: 1, chosenType: true, pub: true }); }
  // T97: "until you reveal X creature cards of the chosen type, where X is the number of creatures you control of that type"
  // (Kindred Summons): the type the choose before it chose (ctx.chosenType); X the amount's words (filter.js quantity)
  if ((m = /^reveal cards from the top of your library until you reveal x ([a-z ]+?) cards? of the chosen type, where x is (.+)$/.exec(w))) {
    const d = RSL.descOf(m[1]); const L = listOf(a && a.effects, []), i = L.indexOf(e);
    if (!d || d.any || / and |,/.test(m[1]) || !L.slice(0, i).some(x => x.op === 'choose' && x.rd && x.rd.kind === 'creature_type' && !x.rd.unread)) return unread(w);
    return set('until', { whose: 'you', find: { alts: d.alts }, want: 'words', wantWords: m[2], chosenType: true, pub: true });
  }
  // "Council's dilemma — … each player votes for wild or free. Reveal cards … until you reveal a creature card for each wild vote"
  // (Selvala's Stampede): the vote is the ability's (read/vote.js; effects.js runVote ctx.votes), the count its tally
  if ((m = MN.head(/starting with you, each player votes for [a-z' -]+ or [a-z' -]+\. reveal cards from the top of your library until you reveal an? ([a-z ]+?) card for each ([a-z][a-z' -]*? vote)$/).exec(w)) && require('./vote').of(a && a.text)) {
    const d = RSL.descOf(m[1]);
    if (!d || d.any || / and |,/.test(m[1])) return unread(w);
    return set('until', { whose: 'you', find: { alts: d.alts }, want: 'words', wantWords: 'for each ' + m[2], pub: true });
  }
  // T326 (Mass Polymorph): "… until you reveal that many creature cards" after "exile all creatures you
  // control": that many is the count the exile before it took (ctx.amount)
  // (T326, Synthetic Destiny: "Exile all creatures you control. At the beginning of the next end step, reveal …": the rest of the
  // spell is a delayed trigger, effects.js runList 'next end step', with this resolution's count)
  if ((m = /^(?:then |at the beginning of the next end step, )?reveal cards from the top of your library until you reveal that many (creature) cards$/.exec(w)) && /\bexile all creatures you control\b/.test(lc(at)) && (!/^at the beginning of the next end step, /.test(w) || /\bexile all creatures you control\. at the beginning of the next end step, reveal\b/.test(lc(at)))) {
    const d = RSL.descOf(m[1]);
    if (!d || d.any) return unread(w);
    return set('until', { whose: 'you', find: { alts: d.alts }, want: 'words', wantWords: 'that many', pub: true });
  }
  // "until you reveal a number of Zombie creature cards equal to the number of Zombies sacrificed this way" (Empty the
  // Laboratory): the number is the amount's words (`wantWords`, worked out by filter.js quantity)
  if ((m = /^reveal cards from the top of your library until you reveal a number of ([a-z ]+?) cards? equal to (.+)$/.exec(w))) {
    const d = RSL.descOf(m[1]);
    if (!d || d.any || / and |,/.test(m[1])) return unread(w);
    return set('until', { whose: 'you', find: { alts: d.alts }, want: 'words', wantWords: m[2], pub: true });
  }
  // a pick from among the cards just looked at (the destinations read/search_library.js reads)
  if (/^(?:and )?(?:put )?the rest on the bottom of your library in (?:a random|any) order$/.test(w)) { const p = RSL.pickWords(w, {}); if (p.form === 'rest' && !p.unread) return set('pick', { pick: 'rest', rest: p.rest, pub: false }); }
  // P45b: "You may reveal a permanent card from among them" with "and put it into your hand" filed as the next effect (draw /
  // bounce / search_library): one pick, read here; the next effect is this one's (rdBy, runList passes over it)
  let claimNx = null;
  if (/^reveal (?:a|an|one|up to one|up to two|up to three|two|three|any number of) .+? cards? from among them$/.test(w)) {
    const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1];
    const nw = nx && nx.op !== 'branch' && nx.op !== 'modal' ? clean(nx.text, def).replace(/\.$/, '') : '';
    const dm = /^(?:and |then )?put (?:it|that card|them|those cards|the revealed cards?) (into your hand|onto the battlefield(?: tapped)?|into your graveyard)$/.exec(nw);
    if (!dm) return unread(w);
    w = w + ' and put ' + (/^reveal (?:any number|up to (?:two|three)|two|three)\b/.test(w) ? 'them' : 'it') + ' ' + dm[1];
    claimNx = nx;
  }
  if (/\bfrom among them\b|\bof them\b|\bof those cards\b|\brevealed this way\b|^put that card\b/.test(w) && !/\bopponent\b|\bpiles?\b|\bthat player\b/.test(w)) {
    const chosen = / cards? of the chosen type\b/.test(w);
    // T245: "a card that shares a creature type with that creature from among them" (Conjurer's Mantle): with the trigger's
    // creature (ctx.evt.obj), effects.js shareEvt
    // (T326: "… with it" in an enters trigger, Tajuru Paragon: the creature that entered, the event's too)
    const shareEvt = / cards? that shares a creature type with (?:that creature|it)\b/.test(w) && !!(a && a.kind === 'triggered');
    if (shareEvt) w = w.replace(/ (cards?) that shares a creature type with (?:that creature|it)\b/, ' $1');
    const w2 = w.replace(/ (cards?) of the chosen type\b/, ' $1').replace(/ and put the revealed cards into your hand$/, ' and put them into your hand');
    let p; try { p = RSL.pickWords((rd.may ? 'you may ' : '') + w2, {}); } catch (_) { p = { unread: w }; }
    if (chosen && p && !p.unread) { p.chosenType = true; if (p.find && p.find.any) p.find = { alts: [{ types: [], notTypes: [], subs: [], supers: [], notSupers: [], colours: [] }] }; }
    // "put all land cards revealed this way into your hand" (Mulch); T130: "all creature and land cards" = every card that is either (Lair Delve)
    if ((m = /^put all ([a-z ]+?) cards? revealed this way (into your hand|onto the battlefield|into your graveyard)$/.exec(w))) { const d = RSL.descOf(m[1].replace(/ and (?=[a-z]+$)/, ' or ')); if (d && !d.any) p = { form: 'among', n: 'all', find: { alts: d.alts }, to: /hand/.test(m[2]) ? 'hand' : /graveyard/.test(m[2]) ? 'graveyard' : 'battlefield' }; }
    if (p.unread || !p.form) { const f = e.target && e.target.object; const q = f && f.text ? require('./filter').qualifierUnread(f) : null; return unread(q ? 'qualifier: ' + q : w); }
    // "a noncreature, nonland card": every one of the non- words (descOf reads a comma list as alternatives)
    if ((m = /\b(non[a-z]+(?:, non[a-z]+)+) cards?\b/.exec(w)) && !/ or /.test(m[1]) && p.find && p.find.alts) p.find = { alts: [Object.assign({}, p.find.alts[0], { notTypes: [...new Set(p.find.alts.flatMap(x => x.notTypes))] })] };
    if (rd.may) p.may = true;
    if (p.form === 'among' && !p.to) return unread(w);
    // T111: the destination is in this effect's own words AND filed again as the next effect ("You may reveal a creature, land,
    // or planeswalker card from among them and put it into your hand." + draw "put it into your hand": Oath of Nissa put a
    // second card into the hand): the copy is this one's
    if (!claimNx) {
      const L = listOf(a && a.effects, []), nx = L[L.indexOf(e) + 1];
      const nw = nx && nx.op !== 'branch' && nx.op !== 'modal' ? clean(nx.text, def).replace(/\.$/, '') : '';
      const dm = /^(?:and |then )?put (it|that card|them|those cards) (into your hand|onto the battlefield(?: tapped)?|into your graveyard)$/.exec(nw);
      if (dm && new RegExp(' and put (?:it|that card|them|those cards) ' + dm[2] + '$').test(w)) claimNx = nx;
    }
    if (claimNx) claim(claimNx);
    // T211: the data files the pick's own noun phrase as the effect's condition ("a colorless card" / "a noncreature, nonland
    // card" + " from among them"): rd.find reads it, so the handler owns that condition (rdCond)
    if (e.condition && e.condition.text && p.find && !p.find.any) { const ct = lc(e.condition.text).replace(/[.\s]+$/, ''); if (ct && /^an? /.test(ct) && w.includes(ct + (/ from among them$/.test(ct) ? '' : ' from among them'))) { try { Object.defineProperty(e, 'rdCond', { value: 'pick', enumerable: false, configurable: true, writable: true }); } catch (_) {} } }
    return set('pick', Object.assign({ pick: p.form, find: p.find, n: p.n, to: p.to, rest: p.rest || null, tapped: !!p.tapped, upTo: !!p.upTo, reveal: !!p.reveal || e.op === 'reveal', pickMay: !!p.may, chosenType: !!p.chosenType, shareEvt }, p.ownQual ? { ownQual: true } : {}));
  }
  return unread(w);
}

// P45b: an effect whose words this reader read as part of the reveal (its destination, the rest of the revealed cards, the
// clash's other sentences): marked `rdBy = 'reveal'` (runList passes over it) and given a 'by' reading (the lock reads it)
// T217: the duel's first sentence (read/draw.js asks it too: the 'put into hand' after it is this reveal's)
// T326 (Zimone's Experiment): look_at 'top_split'
const TOP_SPLIT = /\blook at the top (\w+) cards of your library\. you may reveal up to (\w+) (creature|land|artifact) and\/or (creature|land|artifact) cards from among them, then put the rest on the bottom of your library in a random order\. put all (creature|land|artifact) cards revealed this way onto the battlefield tapped and put all (creature|land|artifact) cards revealed this way into your hand\b/;
const DUEL_W = /^(you and target opponent|two target players) each reveal the top card of (?:your|their) library$/;
const DUEL = /\b(?:you and target opponent|two target players) each reveal the top card of (?:your|their) library\. (?:you|they) each lose life equal to the mana value of the card revealed by the other player\b/;
function claim(x) {
  if (!x) return;
  x.rdBy = 'reveal';
  try { Object.defineProperty(x, 'rd', { value: { key: 'by:reveal', form: 'by', by: 'reveal' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* a fixed reading stays */ }
}

function walkAbility(a, def) {
  for (const op of ['reveal', 'look_at']) {
    const map = assign(a, op, VERB[op]);
    for (const [e, { clause }] of map) read(e, a, def, clause || '');
  }
}

// The destination of the looked-at set filed as another op: "You may put a creature or enchantment card from among them into
// your hand" filed as draw / bounce (Commune with the Gods). Those readers take any card; a pick of a kind is read here with
// read/search_library.js pickWords and kept on e.rdLook (the handler wrapper in effects.js runs pickLooked with it).
const LOOK_DEST_OPS = new Set(['draw', 'bounce']);
function destinations(a, def) {
  const list = listOf(a.effects, []);
  if (!list.some(e => e.op === 'reveal' || e.op === 'look_at')) return;
  for (const e of list) {
    if (!LOOK_DEST_OPS.has(e.op) || !e.text) continue;
    const w = clean(e.text, def).replace(/\.$/, '');
    if (!/\bfrom among them\b/.test(w)) continue;
    let p; try { p = RSL.pickWords(w, {}); } catch (_) { p = null; }
    if (!p || p.unread || p.form !== 'among' || !p.find || p.find.any || p.to !== (e.op === 'draw' || e.op === 'bounce' ? 'hand' : p.to)) continue;
    e.rdLook = Object.assign({}, p);
  }
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) { walkAbility(a, def); destinations(a, def); } }
}

/** For the handler: does card definition d fit an rd.find? (read/search_library.js's matching, so both parts agree) */
// (T322: a fixed mana-value bound, find.mv { op, n: number }, is compared here; a bound that refers to something else needs the
// handler's own env and still fails closed)
const fits = (find, d, env) => RSL.fits(find, d, env || { mv: find && find.mv && typeof find.mv.n === 'number' && !find.mv.ref && !find.mv.amt ? find.mv.n : null });

module.exports = { parse, read, fits, VERB, VASTLANDS, DUEL };
