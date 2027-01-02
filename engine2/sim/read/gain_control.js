'use strict';
// Reader for the part gain_control (P25, 10 Dec): who gains control of what, and for how long (613.1b layer 2, 800.4a),
// read once when the card is loaded. effects.js OPS.gain_control and Game#controlAuras read e.rd only:
//
//   form   'target'   "gain control of [up to N] target <permanent> [whose / qualifiers]" (targets chosen on the stack)
//          'all'      "gain control of all <permanents> [target opponent / your opponents controls]" (no target)
//          'it'       "gain control of it / that creature / that permanent": what an earlier effect acted on (ctx.last) or
//                     the trigger's object (of: 'evt', Willbreaker; never a new choice)
//          'aura'     the Aura's static "You control enchanted <permanent>" (Control Magic): for as long as it is attached
//          'give'     this permanent (or "it") goes to another player: to 'chosen_opp' (an opponent), 'target_opp'
//                     (target opponent), 'aimer' (the controller of the spell or ability that targeted it: Fractured
//                     Loyalty)
//          'exchange' "exchange control of target A and target B" (two targets, a key object each); self: "this
//                     artifact and target …"
//          'random'   "choose a creature at random. you gain control of that creature" (any controller's; no target)
//          'swap_all' "you and target opponent each gain control of all creatures the other controls" (Twist Allegiance)
//          'turn'     "you control target player during that player's next turn" (CR 722: Mindslaver; who 'target_player' |
//                     'target_opponent'): a player, not a permanent (Table#controlNextTurn)
//   dur    'eot' (until end of turn) | 'source' (for as long as you control ~) | 'src_tapped' (for as long as ~ remains
//          tapped) | 'enchanted' (form aura) | 'perm'
//   whose  'any' | 'opp' (an opponent controls / you don't control) | 'target_opp' ("target opponent controls")
//   untap, haste   the ability also untaps it / gives it haste (often filed as separate effects too: harmless)
//   n, upTo        how many targets
//   unread the words, when not understood (the handler records a gap and does nothing)

const { lc, num, assign, sentences } = require('./clauses');

const VERB = /\bgains? control\b|\bexchange control\b|\byou control enchanted\b|\bcontrol of\b/;
// P25b: the source named by its kind or its name ("this Saga", "this Vehicle", "~", "Hivis")
const SRC = "(?:~|this (?:creature|artifact|enchantment|permanent|saga|vehicle|aura|equipment|land))";
const DUR = [
  [/ until end of turn$/, 'eot'], [/ until the end of your next turn$/, 'your_next'], [/^until end of turn, /, 'eot'],
  // "for as long as you control Rubinia Soulsinger and Rubinia Soulsinger remains tapped" (both: P33b's control_src + src_tapped)
  [new RegExp(' for as long as you control (' + SRC + '|[a-z][a-z\' -]*?) and (?:\\1|' + SRC + ') remains tapped$'), 'ctl_tapped'],
  [new RegExp(' for as long as you control ' + SRC + '$'), 'source'],
  [new RegExp(' for as long as ' + SRC + ' remains tapped$'), 'src_tapped'],
  // e3e415 (Old Man of the Sea): "for as long as this creature remains tapped and that creature's power remains less than or equal to
  // this creature's power": the source tapped and the taken creature's power no greater than the source's (effects.js whileOf)
  [/ for as long as (?:~|this creature) remains tapped and that creature's power remains less than or equal to (?:~|this creature)'s power$/, 'src_tapped_pow'],
  [new RegExp('^for as long as ' + SRC + ' remains tapped, '), 'src_tapped'],
  [new RegExp(' for as long as ' + SRC + ' remains on the battlefield$'), 'source_bf'],
  // a condition on the permanent taken: "for as long as that creature is enchanted" (Rootwater Matriarch)
  [/ for as long as that creature is enchanted$/, 'tgt_enchanted'],
  // T320: "for as long as it has a shield counter on it" (Shield Broker): while the permanent taken has a counter of that kind
  [/ for as long as (?:it|that creature|that permanent) has an? ([a-z][a-z0-9+/-]*) counter on it$/, 'tgt_counter'],
  // T326 (Eriette, the Beguiler): "for as long as that Aura is attached to it": the becomes_attached trigger's Aura (evt.att)
  [/ for as long as that aura is attached to it$/, 'att_attached'],
  // T326 (Garland, Royal Kidnapper): "for as long as they're the monarch" after "whenever an opponent becomes the monarch": that player
  [/ for as long as they'?re the monarch$/, 'that_monarch'],
];
const PERM = '(?:creature|artifact|enchantment|land|planeswalker|permanent|nonland permanent|artifact or creature|noncreature artifact|creature or planeswalker|creature or vehicle|artifact, creature, or land)';

function durOf(s) {
  for (const [re, d] of DUR) { const m = re.exec(s); if (m) return Object.assign({ s: s.replace(re, '').replace(/^(?=target|up to|x |any number)/, 'gain control of '), dur: d }, d === 'tgt_counter' ? { ctr: m[1] } : {}); }
  if (/\b(?:for as long as|until|during)\b/.test(s)) return null;
  return { s, dur: 'perm' };
}

function readWords(s0, at, def) {
  const rd = readWords0(s0, at, def);
  if (rd && rd.dur === 'tgt_counter' && !rd.ctr) { const m = / for as long as (?:it|that creature|that permanent) has an? ([a-z][a-z0-9+/-]*) counter on it\.?$/.exec(lc(s0)); if (m) rd.ctr = m[1]; else return null; }
  return rd;
}
const CX = /^choose any number of creatures target player controls\. choose the same number of creatures another target player controls\. those players exchange control of those creatures\.?$/;
const FUMBLE = /^return target creature to its owner'?s hand\. gain control of all auras and equipment that were attached to it, then attach them to another creature\.?$/;
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
function readWords0(s0, at, def) {
  let m;
  // c5 (Tolarian Entrancer): "Whenever this creature becomes blocked by a creature, gain control of that creature at end of combat.": the
  // blocker (block-events.js evt.other), later at end of combat (603.7), for good (effects.js gain_control 'blocker_eoc')
  if (/^gain control of that creature at end of combat\.?$/.test(lc(String(s0 || '')).trim()) && /^whenever (?:this creature|~) becomes blocked by a creature, gain control of that creature at end of combat\.?$/.test(lc(String(at || '')).trim())) return { form: 'blocker_eoc' };
  // c5 (Evangelize): "Gain control of target creature of an opponent's choice they control.": an opponent you choose picks one of their
  // own creatures as the target as the spell goes on the stack; yours for good (effects.js gain_control 'opp_choice_own')
  if (/^gain control of target creature of an opponent'?s choice they control\.?$/.test(lc(String(s0 || '')).trim())) return { form: 'opp_choice_own', targets: true };
  // T326 (Debt of Loyalty): "You gain control of that creature if it regenerates this way.": the regeneration shield's (read/regenerate.js
  // thenControl; Game#regenerate gives it as the shield is used)
  if (/^you gain control of that creature if it regenerates this way\.?$/.test(lc(String(s0 || '')).trim()) && /^regenerate target creature\. you gain control of that creature if it regenerates this way\.?$/.test(lc(String(at || '')).trim())) return { form: 'by', by: 'regenerate', condRead: true };
  // T326 (Zuko, Conflicted): "… then return him to the battlefield under an opponent's control" after "Exile <this>": the exile's (read/exile.js self_to_opp)
  if (/^return (?:him|her|it|them) to the battlefield under an opponent'?s control\.?$/.test(lc(String(s0 || '')).trim()) && new RegExp("\\bexile [^.,]+, then return (?:him|her|it|them) to the battlefield under an opponent'?s control\\b").test(lc(String(at || '')))) return { form: 'by', by: 'exile' };
  // c5c34c (Scrambleverse): "For each nonland permanent, choose a player at random. Then each player gains control of each permanent
  // for which they were chosen. Untap those permanents.": every nonland permanent to a random player (effects.js gain_control
  // scramble; the untap after it is of those, ctx.last)
  // tw (Dack Fayden, Helping Hand): "For each of those permanents, choose a different opponent. Each opponent gains control of the
  // permanent for which they were chosen.": what the step before put onto the battlefield (ctx.last), one to each opponent (effects.js deal_opps)
  if (/^for each of those permanents, choose a different opponent\. each opponent gains control of the permanent for which they were chosen\.?$/.test(lc(String(s0 || '')).trim())) return { form: 'deal_opps' };
  if (/^for each nonland permanent, choose a player at random\. then each player gains control of each permanent for which they were chosen\.?$/.test(lc(String(s0 || '')).trim())) return { form: 'scramble' };
  // c5c34c (Fumble): "Return target creature to its owner's hand. Gain control of all Auras and Equipment that were attached to it,
  // then attach them to another creature.": the Auras and Equipment the returned creature wore (lastHost), now yours, each onto
  // one other creature (effects.js gain_control fumble; the attach after it is this one's)
  if (/^gain control of all auras and equipment that were attached to it,?(?: then attach them to another creature)?\.?$/.test(lc(String(s0 || '')).trim()) && FUMBLE.test(lc(String(at || '')).trim())) return { form: 'fumble' };
  // e2 (Crafty Cutpurse): "each token that would be created under an opponent's control this turn is created under your control
  // instead": a replacement for the rest of the turn (Table#tokenThief; Game#createToken makes it on this player's battlefield)
  if (/^each token that would be created under an opponent'?s control this turn is created under your control instead\.?$/.test(lc(String(s0 || '')).trim())) return { form: 'token_thief' };
  let s = s0.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().replace(/[.;]$/, '').trim();
  s = s.replace(/^(?:\{[^}]+\})+: /, '');                 // an activated ability's mana cost, filed in the clause
  s = s.replace(/^(?:\{[^}]+\}, )+(?:discard|sacrifice|exile|pay) [a-z0-9 ]+: /, '');   // (T326, Chamber of Manipulation: "{T}, Discard a card: …")
  s = s.replace(/^\+ (?:\{[^}]+\})+ [—-] /, '');            // T201: a spree mode's own cost line ("+ {2} — Exchange control of …", Shifting Grift)
  s = s.replace(/^(?:then|and) /, '').replace(/^if you do, /, '');
  // T326 (Captivating Glance: "clash with an opponent. If you win, gain control of enchanted creature. Otherwise, that player gains
  // control of enchanted creature."): the branch before it gates the win; "that player" is the clashed opponent (Game#clash ctx.clash)
  if (/\bclash with an opponent\b/.test(lc(at))) {
    s = s.replace(/^if you win(?: the clash)?, /, '');
    if (/^otherwise, that player gains control of enchanted (?:creature|permanent)$/.test(s)) return { form: 'give', to: 'clash_opp', of: 'enchanted', dur: 'perm' };
  }
  // T326 (Yasova Dragonclaw): "… until end of turn, untap that creature, and it gains haste until end of turn" in one sentence: the
  // untap and the haste are the ability's (untap / haste below, its untap and grant_keyword by this reading)
  s = s.replace(/^(gain control of target creature [a-z' ,~-]+) until end of turn, untap that creature,? and it gains haste until end of turn$/, '$1 until end of turn');   // (not "that creature … untap it": Jet's Brainwashing, its own form below)
  // T326 (Skyfire Kirin): "you may gain control of target creature with that spell's mana value until end of turn": the cast
  // trigger's spell (filter.js 'with that spell's mana value')
  if (/^you may gain control of target creature with that spell'?s mana value until end of turn$/.test(s)) return { form: 'target', dur: 'eot', whose: 'any', n: 1, upTo: false, untap: false, haste: false, may: true, noun: 'creature', other: false, spellMv: true };
  // T180: "that player draws three cards and gains control of this artifact" (Coveted Jewel): the draw is its own effect
  s = s.replace(/^(that player|they|that opponent) draws? (?:a|an|one|two|three|four|five|\d+) cards? and (?=gains? control of )/, '$1 ');
  // a trigger's own words filed in the clause ("whenever this creature blocks …, "), a reflexive "when you do, "
  s = s.replace(/^(?:whenever|when|at) [^,]+, (?=(?:[a-z ]+ gains? control|gain control|until end of turn, gain|you may gain|exchange|you control target (?:player|opponent) during ))/, '');
  // T326 (Sorin, Vampire Lord; Chamber of Manipulation): the quoted ability a grant gives ("each Vampire you control gains \"{T}:
  // Gain control of target creature.\"", "enchanted land has \"…\""): the granted ability's own effect does it (read/grant_ability.js)
  { const gq = /^(?:until end of turn, )?(?:each [a-z]+ you control gains?|enchanted (?:land|creature|permanent) has) "([^"]+)"$/.exec(s);
    if (gq) { const inner = gq[1].replace(/\.$/, '').replace(/^[^:]+: /, ''); const r = /^gain control of |^at the beginning of your upkeep, target opponent gains control of /.test(inner) ? readWords(inner, at, def) : null; return r && !r.unread ? { form: 'by', by: 'grant_ability' } : null; } }
  // T326 (Admiral Beckett Brass): "gain control of target nonland permanent controlled by a player who was dealt combat damage by
  // three or more pirates this turn": the qualifier is filter.js's (rd.ftext, checked on the permanent)
  if ((m = /^gain control of target (nonland permanent|creature|permanent) (controlled by a player who was dealt combat damage by (?:two|three|four|five|\d+) or more [a-z]+s this turn)$/.exec(s))) return { form: 'target', dur: 'perm', whose: 'opp', n: 1, upTo: false, untap: false, haste: false, may: false, noun: m[1], ftext: m[2], other: false };
  // e3 (Welcome to the Fold): "Gain control of target creature if its toughness is 2 or less. If this spell's madness cost was paid,
  // instead gain control of that creature if its toughness is X or less.": the data's two branches (toughness, then madness paid);
  // the first takes it only when the spell was not cast for madness (rd.notMadness), the second its target when its toughness is at
  // most X (rd.tghX; effects.js gain_control)
  if ((m = /^gain control of target creature if its toughness is (\d+) or less$/.exec(s)) && /\. if this spell'?s madness cost was paid, instead gain control of that creature if its toughness is x or less\b/.test(lc(at))) return { form: 'target', dur: 'perm', whose: 'any', n: 1, upTo: false, untap: false, haste: false, may: false, noun: 'creature', types: ['creature'], other: false, notMadness: true, tghLe: +m[1] };
  if (/^(?:if this spell'?s madness cost was paid, )?instead gain control of that creature if its toughness is x or less$/.test(s)) return { form: 'it', of: 'that', dur: 'perm', untap: false, haste: false, may: false, tghX: true };
  // T326 (Jet's Brainwashing): the kicked branch's clause (read/branch.js paid), its untap and haste the control change's
  if (/^(?:if this spell was kicked, )?gain control of that creature until end of turn, untap it, and it gains haste until end of turn$/.test(s)) return { form: 'it', of: 'that', dur: 'eot', untap: true, haste: true, may: false };
  // T326 (Preacher): "for as long as this creature remains tapped, gain control of target creature of an opponent's choice they control"
  // (effects.js gain_control 'opp_choice': an opponent you choose picks it among their creatures)
  if (new RegExp('^for as long as ' + SRC + " remains tapped, gain control of target creature of an opponent's choice they control$").test(s)) return { form: 'opp_choice', dur: 'src_tapped', whose: 'opp', n: 1, upTo: false };
  // T326 (Crown of Empires): "gain control of that creature instead if you control …": the branch's condition (read/branch.js), filed in the clause
  s = s.replace(/^(gain control of that creature) instead if you control [^.]+$/, '$1');
  // e3 (Evil's Thrall): "If you control a Villain …, gain control of that creature until the end of your next turn instead.": the
  // branch's replacement of the one-turn gain before it (read/branch.js insteadOf)
  if (/^gain control of that creature until the end of your next turn instead$/.test(s)) return { form: 'it', of: 'that', dur: 'your_next', untap: true, haste: true, may: false, insteadOfTarget: true };
  const may = /^you may /.test(s); s = s.replace(/^you may /, '');
  // P25b: "for each opponent, gain control of up to one target creature that player controls": a target per opponent
  const perOpp = /^for each opponent, (?=gain control of (?:up to one )?target [a-z ,-]+ that player controls\b)/.test(s); s = s.replace(/^for each opponent, (?=gain control)/, '');
  // T344: "For each player who chose fame, gain control of a creature that player controls until end of turn" (Seize the
  // Spotlight): inside a choice round's branch (read/vote.js chose_each) "that player" is the player the loop is at (g.thatOpp)
  const chose = /^for each (?:player|opponent) who chose [a-z' -]+, (?=gain control of an? (?:creature|permanent) that player controls\b)/.test(s); s = s.replace(/^for each (?:player|opponent) who chose [a-z' -]+, (?=gain control of an? )/, '');
  // e2 (Aminatou, the Fateshifter −6): "Choose left or right. Each player gains control of all nonland permanents other than ~
  // controlled by the next player in the chosen direction": every seat at once, each list fixed before any changes hands
  if (/^choose left or right\. each player gains control of all nonland permanents other than (?:~|this planeswalker) controlled by the next player in the chosen direction$/.test(s)) return { form: 'rotate', dur: 'perm' };
  // T326 (Fateful Handoff): "Draw cards equal to the mana value of target artifact or creature you control. An opponent gains control
  // of that permanent.": the spell's target, to an opponent chosen as it resolves (not a target)
  if (/^an opponent gains control of that permanent$/.test(s) && /^draw cards equal to the mana value of target [a-z ]+ you control\. an opponent gains control of that permanent\.?$/.test(lc(at).trim())) return { form: 'give', to: 'chosen_opp', of: 'picked', dur: 'perm', ownQual: true };
  // T326 (Prince of Thralls): "Whenever a permanent an opponent controls is put into a graveyard, put that card onto the battlefield
  // under your control unless that opponent pays 3 life": the event's card, from that graveyard (effects.js 'gy_evt_put'; that
  // opponent may pay the life instead: the AI while it keeps 10 or more, a person is asked)
  { const pm = /^put that card onto the battlefield under your control unless that opponent pays (\w+) life$/.exec(s);
    const n = NUMW[pm && pm[1]] || +(pm && pm[1]); if (pm && n > 0 && /^whenever a permanent an opponent controls is put into a graveyard, /.test(lc(at).trim())) return { form: 'gy_evt_put', unlessLife: n, condRead: true }; }
  // T326 (Desertion): "If an artifact or creature spell is countered this way, put that card onto the battlefield under your control
  // instead of into its owner's graveyard": the counter's destination (read/counter_spell.js dest 'bf_you', Table#counter)
  if (/^put that card onto the battlefield under your control instead of into its owner'?s graveyard$/.test(s) && /\bspell is countered this way, put that card onto the battlefield under your control instead\b/.test(lc(at))) return { form: 'by', by: 'counter_spell' };
  // T326: one permanent each, passed around the table: "each player gains control of a nonland permanent of your choice controlled by
  // the player to their right" (Inniaz, the Gale Force: you choose them all), "Choose left or right. Starting with you and proceeding in
  // the chosen direction, each player chooses a creature controlled by the next player in that direction. Each player gains control of
  // the creature they chose." (Order of Succession: each chooses their own); every choice made before any changes hands (effects.js rotate one)
  if (/^each player gains control of a nonland permanent of your choice controlled by the player to their right$/.test(s)) return { form: 'rotate', dur: 'perm', one: 'nonland', dir: 'right', chooser: 'you', ownQual: true };
  if (/^choose left or right\. starting with you and proceeding in the chosen direction, each player chooses a creature controlled by the next player in that direction\. each player gains control of the creature they chose$/.test(s)) return { form: 'rotate', dur: 'perm', one: 'creature', dir: 'choose', chooser: 'each', ownQual: true };
  // T344 (Opposition Agent): the rule of the whole card (searchAgent; effects.js search_library)
  if (/^you control your opponents while they'?re searching their libraries$/.test(s) && searchAgent(def)) return { form: 'by', by: 'search_agent' };
  // T344 (Tevesh Szat, Doom of Fools −10): "Gain control of all commanders": every commander on the battlefield (903.3), for good
  if (/^gain control of all commanders$/.test(s)) return { form: 'all_commanders', dur: 'perm', untap: false, haste: false };
  // T326 day B (Geyadrone Dihada's −7): "Gain control of each permanent with a corruption counter on it": every such permanent
  // another player controls (effects.js 'all_ctr')
  { const mc = /^gain control of each permanent with an? ([a-z+\/0-9-]+) counter on it\.?$/.exec(s); if (mc) return { form: 'all_ctr', counter: mc[1], dur: 'perm', untap: false, haste: false }; }
  // T344 (Expropriate): "For each money vote, choose a permanent owned by the voter and gain control of it": the vote's voter
  // (read/vote.js vote_each, ctx.voter), the permanent chosen as it resolves by this ability's controller; for good
  { const V = /^for each [a-z][a-z' -]* vote, choose an? (?:creature|permanent) owned by the voter and gain control of it$/.test(s) && at ? require('./vote').of(at) : null;
    const vm = V && !V.unread && !V.round && /^for each ([a-z][a-z' -]*?) vote, choose an? (creature|permanent) owned by the voter and gain control of it$/.exec(s);
    if (vm && V.opts && V.opts.includes(vm[1])) return { form: 'pick_voter', noun: vm[2], dur: 'perm', untap: false, haste: false }; }
  // (a spell's whole text: the data may file its sentences as separate abilities)
  const spell = def && def.types && (def.types.has('instant') || def.types.has('sorcery'));
  const ab = ' ' + lc(at) + ' ' + (spell ? lc(def.text) : '') + ' ';
  const untap = /\buntap (?:that creature|that permanent|it|those creatures|them|target creature)\b/.test(ab) || /^untap target [a-z ]+ and gain control/.test(s);
  const haste = /\b(?:it|that creature|they|those creatures|the creature) gains? haste\b|\band it gains haste\b|gain haste\b/.test(ab);
  // e2 (Illicit Auction): the auction's high bidder (read/lose_life.js 'bid_any' open 0: effects.js ctx.bidWinner) gains control of
  // the spell's target creature (chosen as it is cast: anyone's), for good
  if (/^(?:the high bidder loses life equal to the high bid )?and gains control of the creature\.?$/.test(s) && /^each player may bid life for control of target creature\. /.test(lc(at).trim())) return { form: 'give', to: 'bidder', of: 'picked', pickAny: true, dur: 'perm' };
  // T326 (Cruel Entertainment): "Choose target player and another target player. The first player controls the second player during
  // the second player's next turn, and the second player controls the first player during the first player's next turn." (CR 722):
  // two player targets (effects.js gain_control 'turn_swap': the second leaves out the first), each controls the other's next turn
  if ([at, def && def.text].some(t => /^choose target player and another target player\. /.test(lc(t).trim())) && (m = /^(?:and )?the (first|second) player controls the (?:first|second) player during the (?:first|second) player's next turn$/.exec(s)) && !/the (first|second) player controls the \1 player/.test(s)) return { form: 'turn_swap', first: m[1] === 'first', dur: 'turn', condRead: true };
  // T42, CR 722: "you control target player during that player's next turn" (Mindslaver, Sorin Markov), "you gain control of
  // target opponent during that player's next turn" (Emrakul, the Promised End), "you control target opponent during their
  // next turn" (The Dominion Bracelet's granted ability): that player's next turn is made by your decisions (Table#controlNextTurn)
  if ((m = /^(?:you )?(?:gain )?control (?:of )?(target player|target opponent) during (?:that player's|their) next turn$/.exec(s))) return { form: 'turn', who: m[1] === 'target player' ? 'target_player' : 'target_opponent', dur: 'turn' };
  // T326 (Secret of Bloodbending): "You control target opponent during their next combat phase": that player's next combat phase
  // only (Game#combatPhase: combatCtl); "If this spell's additional cost was paid, you control that player during their next turn
  // instead.": the paid branch's own effect (filed with no words of its own) is the same player's next turn (effects.js 'that')
  if ((m = /^you control (target player|target opponent) during their next combat phase$/.exec(s))) return { form: 'turn', who: m[1] === 'target player' ? 'target_player' : 'target_opponent', dur: 'turn', combat: true };
  if (/\byou control target (?:player|opponent) during their next combat phase\. if this spell's additional cost was paid, you control that player during their next turn instead\b/.test(s)) return { form: 'turn', who: 'that', dur: 'turn' };
  // T344: the one creature of that player's the controller chooses as it resolves (no target)
  // T326 (Midnight Crusader Shuttle): "you gain control of a creature of your choice that player controls until end of turn" in a
  // villainous choice: the creature of that player's (g.thatOpp, the one facing it) you choose as it resolves
  if ((m = /^(?:you )?gain control of an? (creature|permanent) of your choice that player controls( until end of turn)?$/.exec(s)) && /\bfaces a villainous choice\b/.test(lc(at))) return { form: 'pick_that', noun: m[1], dur: m[2] ? 'eot' : 'perm', untap, haste };
  if (chose && (m = /^gain control of an? (creature|permanent) that player controls( until end of turn)?$/.exec(s))) return { form: 'pick_that', noun: m[1], dur: m[2] ? 'eot' : 'perm', untap, haste };
  // "Choose a creature at random. You gain control of that creature until end of turn." (The Nipton Lottery): no target
  if ((m = /^choose a (creature|permanent) at random\. you gain control of that (?:creature|permanent)( until end of turn)?$/.exec(s))) return { form: 'random', noun: m[1], dur: m[2] ? 'eot' : 'perm', untap, haste };
  // T26: "then put a creature card from among them onto the battlefield under your control" (Lord of the Void), "then you may
  // put any number of land cards that player owns from exile onto the battlefield under your control" (Oblivion Sower): of the
  // cards the exile before it exiled (ctx.last), not a target
  if ((m = /^put (a|an|any number of) (creature|land|artifact|enchantment|permanent) cards? (?:from among them|that player owns from exile) onto the battlefield under your control$/.exec(s))) return { form: 'put_exiled', n: m[1] === 'any number of' ? 'any' : 1, kind: m[2], may, dur: 'perm' };
  // T326 (Fishing Gear): "exile the top card of that player's library. if it's a permanent card, you may put it onto the battlefield
  // under your control": the card the exile before it exiled (ctx.last), the branch's condition its kind
  if (/^put it onto the battlefield under your control$/.test(s) && /\bexile the top card of that player'?s library\. if it'?s a permanent card, you may put it onto the battlefield under your control\b/.test(at)) return { form: 'put_exiled', n: 1, kind: 'permanent', may, dur: 'perm' };
  // T326: "Target opponent reveals their hand. You may put a creature card from it onto the battlefield under your control"
  // (Treacherous Urge), "Target opponent mills eight cards. You may put an artifact card from that player's graveyard onto the
  // battlefield under your control" (Grasping Tentacles): a card of that player's (the player an earlier step targeted), from that zone
  { const pz = /^put (?:a|an) (creature|land|artifact|enchantment|permanent) card from (it|that player's graveyard) onto the battlefield under your control$/.exec(s);
    const zone = pz && (pz[2] === 'it' ? (/\btarget opponent reveals their hand\. you may put an? [a-z]+ card from it onto the battlefield under your control\b/.test(ab) ? 'hand' : null) : /\btarget (?:opponent|player) mills [a-z0-9]+ cards?\. you may put an? [a-z]+ card from that player's graveyard\b/.test(ab) ? 'graveyard' : null);
    if (zone) return { form: 'put_zone', zone, kind: pz[1], may, dur: 'perm' }; }
  // T326: "Search target opponent's library for an artifact, creature, enchantment, or land card. Put that card onto the battlefield
  // under your control. Then that player shuffles." (Eternal Dominion): the card that search found (ctx.last), still in their library
  if (/^put that card onto the battlefield under your control\. then that player shuffles$/.test(s) && /\bsearch target opponent's library for an? [a-z, ]+ card\. put that card onto the battlefield under your control\b/.test(ab)) return { form: 'put_found', may, dur: 'perm' };
  // T72: a spell on the stack changes controller (Commandeer, Aethersnatch; Invert Polarity's "that spell" is the target its
  // flip's other branch counters): effects.js stealSpell; "you may choose new targets for it" (the sentence after, or the
  // data's own choose effect: read/choose.js 'by') is the new controller's choice (707.10c's way, copyTargets)
  // T326 (Chef's Kiss): "gain control of target spell that targets only a single permanent or player" (rd.single: effects.js targetCount)
  if (/^gain control of target spell that targets only a single permanent or player$/.test(s)) return { form: 'spell', kind: null, single: true, newTargets: 'keep', dur: 'perm' };
  if ((m = /^(?:if you win the flip, )?gain control of (target|that) (noncreature |instant or sorcery )?spell(?:(?:\.| and) you may choose new targets for it)?$/.exec(s))) {
    if (m[1] === 'that' && !/^choose target spell\b/.test(lc(def && def.text))) return null;
    return { form: 'spell', kind: (m[2] || '').trim() || null, newTargets: /\byou may choose new targets for it\b/.test(s + ab) ? 'may' : 'keep', dur: 'perm' };
  }
  // T326: "You choose how each player votes this turn." (Illusion of Choice, 701.38): every vote this turn is this player's choice
  // (effects.js runVote: table.voteBoss)
  if (/^you choose how each player votes this turn\.?$/.test(s)) return { form: 'vote_boss', dur: 'eot' };
  // the Aura's own static
  // (c5c34c Carry Away: equipment; its period)
  if ((m = /^you control enchanted (creature|permanent|land|artifact|planeswalker|enchantment|artifact creature|equipment)\.?$/.exec(s))) return { form: 'aura', dur: 'enchanted', kind: m[1] };
  // T326: "The monarch controls enchanted creature." (Fealty to the Realm): whoever is the monarch now (Game#controlEnds rdSteal.who)
  if ((m = /^the monarch controls enchanted (creature|permanent)\.?$/.exec(s))) return { form: 'aura', dur: 'enchanted', kind: m[1], who: 'monarch', ownQual: true };
  // T326: "Target opponent chooses a creature they control. You gain control of it." (Sakashima's Will): that opponent chooses
  // (an edict, no target creature), you gain control of it for good
  if ((m = /^target opponent chooses (?:a|an) (creature|artifact|enchantment|nonland permanent|permanent) they control\. you gain control of it$/.exec(s))) return { form: 'opp_chooses', noun: m[1], dur: 'perm' };
  // T326 (Riches): "each opponent chooses a creature they control. you gain control of those creatures": every opponent's choice (no target)
  if ((m = /^each opponent chooses (?:a|an) (creature|artifact|enchantment|nonland permanent|permanent) they control\. you gain control of those (?:creatures|artifacts|enchantments|permanents)$/.exec(s))) return { form: 'opp_chooses', noun: m[1], each: true, dur: 'perm' };
  // Twist Allegiance
  if (/^you and (?:target|that) opponent each gain control of all creatures the other controls until end of turn$/.test(s)) return { form: 'swap_all', dur: 'eot', untap, haste };
  // giving this permanent away
  // T326 (Custody Battle's granted trigger): "target opponent gains control of this creature unless you sacrifice a land": the
  // "unless" is the effect's condition (paid by the generic unless-cost step)
  if (/^target opponent gains control of this creature unless you sacrifice a land$/.test(s)) return { form: 'give', to: 'target_opp', dur: 'perm' };
  // c5c34c (Sky Swallower): "When this creature enters, target opponent gains control of all other permanents you control." (effects.js give all_other)
  if (/^target opponent gains control of all other permanents you control$/.test(s)) return { form: 'give', to: 'target_opp', of: 'all_other', dur: 'perm' };
  // (T326 Vislor Turlough: "you may have an opponent gain control of it": the same, "you may" read above)
  if ((m = /^(?:have (?=an opponent gain ))?(an opponent|target opponent|an opponent of your choice) gains? control of (?:it|this (?:creature|permanent|artifact|enchantment|equipment|land)|~)$/.exec(s))) return { form: 'give', to: m[1] === 'target opponent' ? 'target_opp' : 'chosen_opp', dur: 'perm' };
  // T326 (Oft-Nabbed Goat: "{1}: Draw a card. Gain control of this creature and put a -1/-1 counter on it. Only your opponents may
  // activate this ability …"): the opponent who activated it takes it (the counter is its own put_counter effect)
  if (/^gain control of (?:this creature|~)(?: and put an? [a-z0-9+\/-]+ counter on it)?$/.test(s) && /\bonly your opponents may activate this ability\b/.test(String(at || ''))) return { form: 'give', to: 'you', of: 'self', dur: 'perm' };
  // T326 (Goblin Festival: "If you lose the flip, choose one of your opponents. That player gains control of this enchantment."):
  // the opponent chosen as it resolves (read/choose.js player; effects.js chooseOppNow)
  if (/^that player gains control of (?:this (?:creature|permanent|artifact|enchantment)|~)$/.test(s) && /\bchoose one of your opponents\. that player gains control of\b/.test(String(at || ''))) return { form: 'give', to: 'chosen_opp', of: 'self', dur: 'perm' };
  // P25b: "that player gains control of this creature" (Drooling Ogre), "they gain control of this artifact" (Pumpkin Bombs),
  // "you may have that player gain control of ~ / equipped creature until end of turn" (Slicer, Assault Suit), "that player
  // untaps ~ and gains control of it" (Karona): to the player the ability names (its trigger's player, else the one chosen)
  if ((m = /^(?:that player|they|that opponent) (untaps ~ and )?gains? control of (it|this (?:creature|permanent|artifact|enchantment|land)|~)$/.exec(s))) return { form: 'give', to: 'that', of: m[2] === 'it' && !m[1] ? 'last' : 'self', dur: 'perm', untap: !!m[1] };
  if ((m = /^have (that player|that opponent) gain control of (~|this (?:creature|permanent|artifact)|equipped creature) (until end of turn)$/.exec(s))) return { form: 'give', to: 'that', of: m[2] === 'equipped creature' ? 'equipped' : 'self', dur: 'eot' };   // ("you may": read/optional.js)
  // P25c: a player picked by a rule gains control of this permanent: "the player with the most life" (Wild Dogs; a tie: no
  // such player, nothing happens), "the player with the lowest life total … if two or more players are tied …, you choose one
  // of them" (Loxodon Peacekeeper), "the player who controls the most creatures / Wizards" (Wild Mammoth, Thoughtbound
  // Primoc), "the player to your right" (Bucknard's Everfull Purse: turn order passes left, 101.4 / 801.6, so the seat before
  // yours), "the player to your left" (Elusen, the Giving: the seat after yours); "that creature's / that source's controller" (Contested War Zone, Crag Saurian: the trigger event's)
  { const SELF = "(?:this (?:creature|artifact|permanent|land|enchantment)|~)";
    if ((m = new RegExp('^the player (with the most life|with the lowest life total|who controls the most ([a-z]+)|to your right|to your left) gains control of ' + SELF + '(\\. if two or more players are tied for lowest life total, you choose one of them, and that player gains control of ' + SELF + ')?$').exec(s))) {
      if (m[2] && m[2] !== 'creatures' && !require('./filter').isSub(m[2].replace(/s$/, ''))) return null;
      const to = /most life/.test(m[1]) ? 'most_life' : /lowest life/.test(m[1]) ? 'least_life' : /right/.test(m[1]) ? 'right' : /left/.test(m[1]) ? 'left' : 'most_count';
      if (to === 'least_life' && !m[3]) return null;   // (a tie must say what happens)
      return Object.assign({ form: 'give', to, of: 'self', dur: 'perm', tie: m[3] ? 'choose' : 'none' }, m[2] ? { count: m[2] === 'creatures' ? { type: 'creature' } : { sub: m[2].replace(/s$/, '') } } : {});
    }
    /* c5c34c (Sokenzan Renegade): "At the beginning of your upkeep, if a player has more cards in hand than each other player, the player
       who has the most cards in hand gains control of this creature.": the one player with the most (a tie: nobody, as the condition says) */
    if (new RegExp('^the player who has the most cards in hand gains control of ' + SELF + '$').test(s) && /\bif a player has more cards in hand than each other player\b/.test(lc(at))) return { form: 'give', to: 'most_hand', of: 'self', dur: 'perm', tie: 'none' };
    // T326 (Contested Game Ball): "Whenever you're dealt combat damage, the attacking player gains control of this artifact [and
    // untaps it]": the player whose combat it is (the untap is its own effect)
    if (new RegExp('^the attacking player gains control of ' + SELF + '(?: and untaps it)?\\.?$').test(s)) return { form: 'give', to: 'attacking', of: 'self', dur: 'perm' };
    if ((m = new RegExp("^that (creature|source)'s controller gains control of " + SELF + '$').exec(s))) return { form: 'give', to: m[1] === 'source' ? 'evt_src_ctl' : 'evt_obj_ctl', of: 'self', dur: 'perm' };
  }
  // T320: "target opponent chosen at random gains control of this enchantment" (Witch Hunt): one living opponent picked by the
  // game's rng as it resolves; "If you do, its controller gains control of this enchantment" after "exile target …" (Act of
  // Authority): the exiled permanent's controller as it was exiled (ctx.removedCtls)
  { const SELF = "(?:this (?:creature|artifact|permanent|land|enchantment)|~)";
    if (new RegExp('^target opponent chosen at random gains control of ' + SELF + '$').test(s)) return { form: 'give', to: 'random_opp', of: 'self', dur: 'perm' };
    if (new RegExp('^its controller gains control of ' + SELF + '$').test(s) && /\bexile target [^.]*\. if you do, its controller gains control of /.test(lc(at))) return { form: 'give', to: 'removed_ctl', of: 'self', dur: 'perm' };
    // T326: "Destroy target artifact or creature. That permanent's controller gains control of Starke." (Starke of Rath): the
    // target's controller as it was destroyed (ctx.removedCtls; an indestructible one's too: the sentence does not depend on it)
    if (new RegExp("^that permanent'?s controller gains control of " + SELF + '$').test(s) && /\bdestroy target [^.]*\. that permanent'?s controller gains control of /.test(lc(at))) return { form: 'give', to: 'removed_ctl', of: 'self', dur: 'perm' };
  }
  // P25b: "target opponent gains control of target creature" (Wrong Turn: anyone's creature)
  // T217: "Target player other than this artifact's owner gains control of it" (Crown of Doom): any player but its owner (you
  // too, when you control it and don't own it), chosen as it goes on the stack
  if (/^target player other than (?:this (?:artifact|creature|permanent)'s|~'s|its) owner gains control of (?:it|~|this (?:artifact|creature|permanent))$/.test(s)) return { form: 'give', to: 'target_nonowner', of: 'self', dur: 'perm' };
  // e2 (Coveted Falcon): "target opponent gains control of any number of target permanents you control" (then "Draw a card for each
  // one they gained control of this way": ctx.givenWay)
  // T326 (Jon Irenicus, Shattered One): "target opponent gains control of up to one target creature you control" (for good): the AI hands
  // over its least valuable creature (effects.js give 'targets' with noun creature)
  if (/^target opponent gains control of up to one target creature you control$/.test(s)) return { form: 'give', to: 'target_opp', of: 'targets', n: 1, upTo: true, noun: 'creature', mine: true, ownQual: true, dur: 'perm' };
  if (/^target opponent gains control of any number of target permanents you control$/.test(s)) return { form: 'give', to: 'target_opp', of: 'targets', n: Infinity, upTo: true, noun: 'permanent', mine: true, ownQual: true, dur: 'perm' };
  // T326: "Target player gains control of up to three target nonattacking creatures until end of turn" (Domineering Will): any
  // player (you too) and up to N creatures, both chosen as it goes on the stack (effects.js gain_control give 'targets')
  if ((m = /^target player gains control of up to (one|two|three|four|five) target (nonattacking )?creatures? until end of turn$/.exec(s))) return { form: 'give', to: 'target_player', of: 'targets', n: num(m[1]), upTo: true, noun: 'creature', nonAttacking: !!m[2], ownQual: true, dur: 'eot' };   // (ownQual: the handler reads "nonattacking" itself)
  if ((m = /^target opponent gains control of target (creature|permanent|artifact)$/.exec(s))) return { form: 'give', to: 'target_opp', of: 'target', any: true, noun: m[1], dur: 'perm' };
  if (/^that (?:spell or ability's|spell's|ability's) controller gains control of that creature$/.test(s)) return { form: 'give', to: 'aimer', of: 'evt', dur: 'perm' };
  // Confiscation Coup: the spell's target, paid for in energy equal to its mana value
  if (/^pay an amount of \{e\} equal to that permanent's mana value\. if you do, gain control of it$/.test(s)) return { form: 'target', dur: 'perm', whose: 'any', n: 1, upTo: false, untap, haste, may: true, noun: 'artifact or creature', other: false, pay: 'energy_mv' };
  // T326 (Stardew Valley): "choose target permanent you control, then another player of your choice may gain control of that
  // permanent": the player is chosen as it resolves (the AI's: the opponent it would target; a gift, accepted)
  if (/^choose target permanent you control, then another player of your choice may gain control of that permanent$/.test(s)) return { form: 'give', to: 'target_opp', of: 'target', noun: 'permanent', dur: 'perm' };
  // T326 (Discerning Financier): "choose another player. that player gains control of target treasure you control": the player is
  // chosen as it resolves (not targeted); the AI's choice is the opponent it would target
  if ((m = /^choose another player\. that player gains control of target (treasure|food|clue|blood) you control$/.exec(s))) return { form: 'give', to: 'target_opp', of: 'target', noun: m[1], dur: 'perm' };
  // "target opponent gains control of target permanent you control" (Zedruu)
  if ((m = /^target opponent gains control of target (permanent|creature|artifact|enchantment) you control$/.exec(s))) return { form: 'give', to: 'target_opp', of: 'target', noun: m[1], dur: 'perm' };
  // e3 (Bill Ferny, Bree Swindler): "target opponent gains control of target Horse you control": a subtype (effects.js nounOk)
  if ((m = /^target opponent gains control of target ([a-z]+) you control$/.exec(s)) && !['land', 'token', 'spell', 'card', 'player'].includes(m[1])) return { form: 'give', to: 'target_opp', of: 'target', noun: m[1], dur: 'perm' };
  // Donate / Harmless Offering / Rules of Acquisition / Blim: "target player" is the AI's opponent to give to (it is never
  // worth giving to yourself); "that player" the player the ability already names (g.thatOpp)
  if ((m = /^(?:have )?(target player|that player|target opponent) gains? control of (?:another )?target (permanent|nonland permanent|creature|artifact|enchantment|land|artifact, creature, or land) you control$/.exec(s))) return { form: 'give', to: 'target_opp', of: 'target', noun: m[2].replace(/,? or |, /g, ' or '), dur: 'perm' };   // ("you may": read/optional.js gates it)
  // "each player gains control of all creatures they own" (Homeward Path), "gain control of all permanents you own" (Brand):
  // the permanents another player controls go back to their owners (each owner's own, or only yours)
  if ((m = /^(each player gains|gain|you gain) control of all (nontoken )?(creatures|permanents|nonland permanents) (they|you) own$/.exec(s)) && (m[4] === 'they') === /^each/.test(m[1]))
    return { form: 'home', who: m[4] === 'they' ? 'each' : 'you', noun: m[3].replace(/s$/, ''), nontoken: !!m[2], dur: 'perm' };
  // e2 (Herald of Leshrac): "each player gains control of each land they own that you control": only the ones this ability's
  // controller controls go back to their owners (form 'home' fromMe)
  if (/^each player gains control of each land they own that you control$/.test(s)) return { form: 'home', who: 'each', noun: 'land', nontoken: false, fromMe: true, dur: 'perm' };
  // trip3 (Confusion in the Ranks): "Whenever an artifact, creature, or enchantment enters, its controller chooses target permanent another
  // player controls that shares a card type with it. Exchange control of those permanents.": the entering permanent (the event's) and
  // the one its controller picks (effects.js gain_control 'exchange' evtPair)
  if (/^its controller chooses target permanent another player controls that shares a card type with it\. exchange control of those permanents$/.test(s)) return { form: 'exchange', evtPair: true, dur: 'perm', ownQual: true };
  // exchanges
  // T326: "… and target permanent an opponent controls that shares a card type with it" (Daring Thief), "… and another target
  // permanent that shares one of those types with it" (Legerdemain: artifact or creature): rd.pairShare, checked as a pair (601.2c)
  if ((m = new RegExp('^exchange control of (target ' + PERM + '(?: you control)?) and (?:another )?(target ' + PERM + '(?: an opponent controls| you don\'t control)?) that shares (a card type|one of those types) with it$').exec(s)))
    return { form: 'exchange', self: false, a: m[1], b: m[2], pairShare: /^a card/.test(m[3]) ? 'card' : 'named', dur: 'perm', ownQual: true };
  // T326: "… and target permanent you neither own nor control" (Conjured Currency): of another player, not yours by ownership either
  // trip3 (Spawnbroker): "exchange control of target creature you control and target creature with power less than or equal to that
  // creature's power an opponent controls": the second's power at most the first's (effects.js rd.powLe, as rd.mvLe)
  if (/^exchange control of target creature you control and target creature with power less than or equal to that creature'?s power an opponent controls$/.test(s)) return { form: 'exchange', self: false, a: 'target creature you control', b: 'target creature an opponent controls', powLe: true, dur: 'perm' };
  if ((m = new RegExp('^exchange control of (this ' + PERM + '|~|target ' + PERM + '(?: you control)?) and (target ' + PERM + '(?: an opponent controls| you don\'t control| you neither own nor control)?(?: with power 3 or less| with equal or lesser mana value)?)$').exec(s))) {
    // (T226: "… and target nonland permanent an opponent controls with equal or lesser mana value" (Puca's Mischief): rd.mvLe)
    if (/ with equal or lesser mana value$/.test(m[2])) return { form: 'exchange', self: !/^target/.test(m[1]), a: m[1], b: m[2].replace(/ with equal or lesser mana value$/, ''), mvLe: true, dur: 'perm' };
    return { form: 'exchange', self: !/^target/.test(m[1]), a: m[1], b: m[2], dur: 'perm' };
  }
  // P25b: "exchange control of this creature and up to one target creature an opponent controls" (Gilded Drake)
  if ((m = new RegExp('^exchange control of (this ' + PERM + '|~) and up to one (target ' + PERM + '(?: an opponent controls| you don\'t control)?)$').exec(s))) return { form: 'exchange', self: true, a: m[1], b: m[2], upTo: true, dur: 'perm' };
  // T326 (Tahngarth, First Mate): "Whenever an opponent attacks with one or more creatures, if ~ is tapped, you may have that opponent
  // gain control of ~ until end of combat. If you do, choose a player or planeswalker that opponent is attacking. ~ is attacking that
  // player or planeswalker.": lent to the attacking player until end of combat, attacking one of its defenders (effects.js 'lend_attack')
  if (/^have that opponent gain control of (?:~|this creature) until end of combat$/.test(s) && /\bhave that opponent gain control of ([^.]+?) until end of combat\. if you do, choose a player or planeswalker that opponent is attacking\. \1 is attacking that player or planeswalker\b/.test(lc(String(at || '')))) return { form: 'lend_attack', dur: 'eoc' };
  // T326 (Perplexing Chimera): "Whenever an opponent casts a spell, you may exchange control of this creature and that spell. If you
  // do, you may choose new targets for the spell.": the cast spell (the event's) for this permanent (effects.js 'swap_spell')
  if (new RegExp('^exchange control of (?:this ' + PERM + '|~) and that spell$').test(s) && /^whenever an opponent casts a spell, /.test(lc(String(at || '')).trim())) return { form: 'swap_spell', newTargets: /\bif you do, you may choose new targets for (?:the|that) spell\b/.test(lc(String(at || ''))) ? 'may' : 'keep', dur: 'perm' };
  // "exchange control of two target permanents that share a card type" (Shifting Loyalties, Role Reversal), "… two target
  // creatures you don't control" (Visions of Duplicity), "… two target nonlegendary creatures" (Djinn of Infinite Deceits)
  // (T326: "two target nonbasic, noncreature permanents that share a card type" (The Trickster-God's Heist): rd.nonbasic, rd.noncreature)
  if ((m = /^exchange control of two target (nonlegendary |nonbasic, noncreature |nonland )?(creatures|permanents|artifacts|lands|enchantments)( you don't control)?( that share a (?:card|permanent) type)?$/.exec(s)) && (m[2] !== 'creatures' || m[1] || m[3] || m[4]))
    return { form: 'exchange', two: true, noun2: m[2].replace(/s$/, ''), nonleg: m[1] === 'nonlegendary ', nonbasic: m[1] === 'nonbasic, noncreature ' || undefined, noncreature: m[1] === 'nonbasic, noncreature ' || undefined, nonland: m[1] === 'nonland ' || undefined, notYours: !!m[3], share: m[4] ? (/permanent type/.test(m[4]) ? 'permanent' : 'card') : null, dur: 'perm', ownQual: true };
  if (/^exchange control of two (?:other )?target (?:creatures|permanents|artifacts)(?: controlled by different players)?$/.test(s)) return { form: 'exchange', two: true, dur: 'perm', other: /two other/.test(s) };
  // "until end of turn, gain control of …"
  const d = durOf(s); if (!d) return null;
  s = d.s;
  // T320: "you gain control of target creature" (Grab the Reins, Shield Broker): the same as "gain control of"; "… and it gains
  // haste" is rd.haste (read from the ability above)
  s = s.replace(/^you gain control of (?=target |that |it$)/, 'gain control of ');
  if (haste) s = s.replace(/,? and (?:it|that creature) gains haste$/, '');
  // untap target creature and gain control of it
  s = s.replace(/^untap target ([a-z ]+?) and gain control of it$/, 'gain control of target $1');
  s = s.replace(/^gain control of target ([a-z ]+?)(?:,| and) untap (?:it|that creature)(?:, and it gains haste| and it gains haste)?$/, 'gain control of target $1');
  // "untap all creatures and gain control of them" (Insurrection)
  // t326 (The Wretched): "At end of combat, gain control of all creatures blocking this creature for as long as you control this creature.": the
  // creatures that blocked it this combat (effects.js gain_control 'blockers'; dur 'source')
  if (/^gain control of all creatures blocking (?:this creature|~)$/.test(s)) return { form: 'blockers', dur: d.dur, untap, haste };
  if (/^untap all creatures and gain control of them$/.test(s)) return { form: 'all', dur: d.dur, whose: 'any', untap: true, haste };
  // T326 (Charisma): "whenever enchanted creature deals damage to a creature, gain control of the other creature …": the creature
  // the damage event was dealt to (evt.to)
  if (/^gain control of the other creature$/.test(s) && /\bdeals damage to a creature, gain control of the other creature\b/.test(lc(at))) return { form: 'it', of: 'evt_to', dur: d.dur, untap, haste, may };
  // c5c34c (Wellspring: "At the beginning of your upkeep, untap enchanted land. You gain control of that land until end of turn."):
  // "that land" is the enchanted land the sentence before untapped (effects.js gain_control of 'enchanted')
  if (/^gain control of that land$/.test(s) && /\buntap enchanted land\. you gain control of that land until end of turn\b/.test(lc(at))) return { form: 'it', of: 'enchanted', dur: d.dur, untap, haste, may };
  if ((m = /^gain control of (it|that creature|that permanent|that artifact|those creatures|them|the token|equipped creature|enchanted (?:permanent|creature|land|artifact))$/.exec(s))) {
    if (m[1] === 'equipped creature') return null;
    if (/^enchanted /.test(m[1])) return { form: 'it', of: 'enchanted', dur: d.dur, untap, haste, may };   // P25b: what this Aura enchants (Frenzied Fugue)
    return { form: 'it', of: m[1] === 'that creature' || m[1] === 'that permanent' || m[1] === 'that artifact' ? 'that' : 'last', dur: d.dur, untap, haste, may };
  }
  // e3 (Seasinger): "target creature whose controller controls an Island": the controller has a permanent of that land subtype
  // (effects.js nounOk ctlControls)
  let ctlControls = null;
  s = s.replace(/^(gain control of target [a-z]+) whose controller controls an? (plains|island|swamp|mountain|forest)(?= for as long as | until |$)/, (w, h0, sub) => { ctlControls = sub; return h0; });
  // "with power 2 or less", "with mana value 3 or less": a fixed number (filter.js reads it on the data's filter)
  let qual = null; const sQ = s;
  s = s.replace(/ with (power|toughness|mana value) (\d+) or (less|greater)(?= |$)/, (w, a, b, c) => { qual = { stat: a === 'mana value' ? 'mv' : a, n: +b, cmp: c }; return ''; });
  // T326 (The Super Hero Civil War): "up to two target creatures with total mana value 6 or less": the targets' sum (effects.js)
  let totalMv = null;
  if (/^gain control of up to (?:two|three) target /.test(s)) s = s.replace(/ with total mana value (\d+) or less$/, (w, n) => { totalMv = +n; return ''; });
  if ((m = /^gain control of (?:(up to) )?(one|two|three|x|\d+ )?\s*(?:another )?target ([a-z ]+?)(?: (an opponent controls|you don't control|target opponent controls|that player controls|defending player controls|you own but don't control))?$/.exec(s))) {
    const noun = m[3].replace(/s$/, '');
    // e2 (Coveted Falcon): "target permanent you own but don't control": one taken from you (effects.js ownNot, Game#ownerSeat)
    if (m[4] === "you own but don't control") return { form: 'target', dur: d.dur, whose: 'opp', n: 1, upTo: false, untap, haste, may, noun, other: false, ownNot: true };
    const whose = !m[4] ? 'any' : m[4] === 'target opponent controls' ? 'target_opp' : m[4] === 'defending player controls' ? 'defending' : m[4] === 'that player controls' ? null : 'opp';
    if (whose && !(m[2] && m[2].trim() === 'x') && new RegExp('^(?:non(?:land|creature|token) |tapped |untapped |legendary |nonlegendary )*' + PERM + '$').test(noun))
      return Object.assign({ form: 'target', dur: d.dur, whose, n: m[2] ? num(m[2].trim()) : 1, upTo: !!m[1], untap, haste, may, noun, other: /another target/.test(s) }, qual ? { qual } : {}, totalMv != null ? { totalMv } : {}, ctlControls ? { ctlControls } : {});
  }
  { const t = readTarget(sQ, d.dur, perOpp); if (t) return Object.assign(t, { untap, haste, may }); }
  s = s.replace(/^you gain control of all /, 'gain control of all ').replace(/^gain control of each (noncommander [a-z]+)$/, 'gain control of all $1s').replace(/ target player controls$/, ' target opponent controls');   // T217: "each noncommander creature with mana value 3 or less" (Subjugate the Hobbits; the mana value is the data's mv_cmp)
  // T326 (Peer Pressure): "if you control more creatures of that type than each other player, you gain control of all creatures
  // of that type": the condition is the branch's (read/branch.js most_of_type); the creatures are the chosen type's (the
  // object's own words, filter.js "of the chosen type")
  if (/^if you control more creatures of (?:that|the chosen) type than each other player, (?:you )?gain control of all creatures of (?:that|the chosen) type$/.test(s)) return { form: 'all', dur: d.dur, whose: 'any', untap, haste, ofChosen: true };
  // T326 (Hot Pursuit): "gain control of all goaded and/or suspected creatures": every creature that is goaded or suspected (effects.js 'all' goadSus)
  if (/^gain control of all goaded and\/or suspected creatures$/.test(s)) return { form: 'all', dur: d.dur, whose: 'any', untap, haste, goadSus: true };
  if ((m = /^gain control of all ([a-z ]+?)(?: (target opponent controls|your opponents control|an opponent controls|you don't control|that player controls))?$/.exec(s))) {
    const noun = m[1].replace(/s$/, '').replace(/ tokens?$/, ' token');
    // T326 (Tezzeret, Master of Metal): "all artifacts and creatures …": either type (the data's filter has both)
    if (/^(?:artifacts|creatures|enchantments|lands|planeswalkers) and (?:artifacts|creatures|enchantments|lands|planeswalkers)$/.test(m[1])) return { form: 'all', dur: d.dur, whose: m[2] === 'target opponent controls' ? 'target_opp' : m[2] === 'that player controls' ? 'that' : m[2] ? 'opp' : 'any', untap, haste, twoTypes: m[1].split(' and ').map(x => x.replace(/s$/, '')) };
    if (!new RegExp('^(?:non(?:land|creature|token|commander) |tapped |untapped |legendary |nonlegendary )*(?:' + PERM.slice(3, -1) + '|creature token|[a-z]+ token)s?$').test(noun) && !(/^[a-z]+$/.test(noun) && require('./filter').isSub(noun))) return null;   // (P25b: or a subtype: "all Dragons")
    return { form: 'all', dur: d.dur, whose: m[2] === 'target opponent controls' ? 'target_opp' : m[2] === 'that player controls' ? 'that' : m[2] ? 'opp' : 'any', untap, haste };
  }
  return null;
}

// P25b: the general target: "gain control of [up to N | X | any number of] target <noun phrase> [whose]" where every word of
// the phrase is a type, a subtype or a qualifier read/filter.js reads (filter.js checks it on the permanent: "with power less
// than or equal to the number of Islands you control", "with mana value X or less", "nonartifact, nonblack", "Dragon"). The
// card types it names are rd.types (any of them; none: any permanent of the subtype); the phrase is rd.ftext.
const CTL = / (an opponent controls|you don't control|that player controls|target opponent controls|defending player controls)(?= |$)/;
function readTarget(s, dur, perOpp) {
  const m = /^gain control of (?:(up to (?:one|two|three|four|five|\d+)|any number of|x|two|three|\d+) )?(another )?target (.+)$/.exec(s);
  if (!m) return null;
  let phrase = m[3], whose = 'any';
  const w = CTL.exec(phrase);
  if (w) { whose = { 'an opponent controls': 'opp', "you don't control": 'opp', 'that player controls': 'that', 'target opponent controls': 'target_opp', 'defending player controls': 'defending' }[w[1]]; phrase = phrase.replace(CTL, ''); }
  if (perOpp !== (whose === 'that' && perOpp)) return null;
  phrase = phrase.replace(/\band\/or\b/g, 'or').replace(/~'s power/g, "this creature's power").trim();
  if (/\b(?:that player|whose|of an opponent's choice|you own|total|for as long|until|during|if|then|and it|untap|spells?|cards?|players?)\b|[.;]/.test(phrase)) return null;
  const types = [];
  for (const t of phrase.replace(/\b(?:non-?)[a-z]+\b/g, ' ').match(/\b(creature|artifact|enchantment|land|planeswalker|permanent|battle)s?\b/g) || []) { const b = t.replace(/s$/, ''); if (!types.includes(b)) types.push(b); }
  const F = require('../filter'), RF = require('./filter');
  if (RF.qualifierUnread({ text: phrase })) return null;
  const left = F.interpretText(phrase).words.filter(x => x);
  if (!types.length && !left.length) return null;                    // nothing that says what kind of permanent
  const cnt = m[1] || '';
  const n = cnt === 'x' ? 'x' : cnt === 'any number of' ? Infinity : cnt ? num(cnt.replace(/^up to /, '')) : 1;
  if (n == null) return null;
  return { form: 'target', dur, whose: perOpp ? 'each_opp' : whose, eachOpp: perOpp || undefined, n, upTo: /^up to|^any/.test(cnt), noun: types.length ? types.join(' or ') : 'permanent', types, ftext: phrase, other: !!m[2] };
}

const LOSE_TAP = /\bwhen you lose control of (?:the|that) (?:creature|artifact), tap it\b/;   // (T326 Magus of the Unseen: the artifact)
const LOSE_UNATTACH = /\bwhen you lose control of that (?:equipment|aura)(?: this turn, if it'?s attached to a creature you control)?, unattach it\.?$/;   // (e3e415 Ogre Geargrabber: the plain "When you lose control of that Equipment, unattach it.")
const SUBST = /^exchange control of target noncreature spell and target creature\. then the spell'?s controller may choose new targets for it\.?$/;
function read(e, a, def, clause) {
  if (!e || e.op !== 'gain_control') return null;
  if (e.rdBy === 'repeat_for_each') return (e.rd = { form: 'by', by: e.rdBy });   // trip3 (Thieves' Auction): the repeat's own put (read/repeat_for_each.js auction)
  const nm = lc(def && def.name), short = nm.split(/,| \/\/ /)[0].trim();
  let s = lc(clause != null ? clause : e.text);
  if (!s && a && (a.kind === 'static' || VERB.test(lc(a.text)))) s = lc(a.text).replace(/^[+\u2212\u2013-]?(?:\d+|x): /, '');   // an effect filed without words: its ability's (t326 Ashiok, Sculptor of Fears: less a loyalty cost)
  // (a1095 g46: Jinxed Idol's "Sacrifice a creature: Target opponent gains control of this artifact." filed without words: a gap) an
  // activated ability's words are read past its cost
  { const cm = !e.text && a && a.kind !== 'static' && /^([^:"]+): /.exec(s); if (cm && /\bsacrifice\b|\{|\bpay\b|\bdiscard\b|\bremove\b|\bexile\b/.test(cm[1]) && !VERB.test(cm[1])) s = s.slice(cm[0].length); }
  const at = lc(a && a.text);
  /* c5c34c (Jabari's Influence): "Gain control of target … creature that attacked you this turn and put a -1/-0 counter on it.": the counter
     is the put_counter after it (on the same creature) */
  if (/ and put an? [+-]?\d+\/[+-]?\d+ counter on it\.?$/.test(s) && a && Array.isArray(a.effects) && (n => n && n.op === 'put_counter')(a.effects[a.effects.indexOf(e) + 1])) s = s.replace(/ and put an? [+-]?\d+\/[+-]?\d+ counter on it\.?$/, '');
  /* c5c34c (Scarwood Bandits): "{2}{G}, {T}: Unless an opponent pays {2}, gain control of target artifact for as long as this creature
     remains on the battlefield.": the tax is the condition's (effects.js runList oppTax: each opponent may pay); the rest is read here */
  if (/^(?:\{[^:]*: )?unless an opponent pays \{\d+\}, gain control of target artifact for as long as this creature remains on the battlefield\.?$/.test(s.trim()) && e.condition && /^unless an opponent pays \{\d+\}; for as long as this creature remains on the battlefield$/i.test(String(e.condition.text || '').trim())) { s = s.replace(/^(?:\{[^:]*: )?unless an opponent pays \{\d+\}, /, ''); }
  // c5c34c (Shrewd Negotiation): the data's two "Exchange control: …" records of one "Exchange control of target artifact you control and
  // target artifact or creature you don't control.": the first reads the sentence (form 'exchange', both targets), the second is its
  if (/^exchange control: /.test(s.trim()) && a && Array.isArray(a.effects) && /^exchange control of target [a-z ]+ you control and target [a-z ]+ you don'?t control\.?$/.test(at.trim())) {
    const L = a.effects.filter(x => x && x.op === 'gain_control');
    if (L.length === 2 && L.every(x => /^exchange control: /i.test(String(x.text || '').trim()))) {
      if (L[1] === e) { const r = { form: 'by', by: 'gain_control', key: 'exch2|' + at.length }; Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; }
      s = at.trim().replace(/\.$/, ''); } }
  // c5c34c (Juxtapose): "You and target player exchange control of the creature you each control with the greatest mana value. Then
  // exchange control of artifacts the same way. …": each kind in turn, the greatest of each side (a tie: its controller chooses);
  // the first record does both (effects.js gain_control 'juxtapose'), the second is its
  { const et = lc(e.text).trim();
    const one = /^you and target player exchange control of the creature you each control with the greatest mana value\.?$/.test(et), two = /^then exchange control of artifacts the same way\. if two or more permanents a player controls are tied for greatest, their controller chooses one of them\.?$/.test(et);
    if ((one || two) && e.target && /^target_(?:player|opponent)$/.test(e.target.who || '')) {   // (target_opponent: the seat-table copy)
      const r = one ? { form: 'juxtapose', kinds: ['creature', 'artifact'], key: 'jux|1' } : { form: 'by', by: 'gain_control', key: 'jux|2' };
      Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r;
    } }

  // T326 (Sudden Substitution): "Exchange control of target noncreature spell and target creature. Then the spell's controller may choose
  // new targets for it.": the data's two records, one per target (the spell: 'exch_spell'; the creature: 'exch_creature', which makes the
  // exchange as it resolves, 701.12b: none when one player controls both); the new targets are the steal's (effects.js stealSpell 'may')
  if (SUBST.test(at.replace(/\s*\([^)]*\)/g, '').trim()) && e.target && e.target.object) {
    const isSpell = (e.target.object.types || []).includes('spell') || e.target.object.zone === 'stack';
    const r = { form: isSpell ? 'exch_spell' : 'exch_creature', key: 'subst|' + (isSpell ? 1 : 2) };
    Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r;
  }
  // T326 (Murderous Spoils): "Destroy target nonblack creature. … You gain control of all Equipment that were attached to it.": the
  // Equipment the destroyed creature wore (lastHost), now yours (effects.js gain_control worn_equipment)
  if (/^destroy target [a-z ]*creature\.[^.]*\. you gain control of all equipment that were attached to it\.?$/.test(at.replace(/\s*\([^)]*\)/g, '').trim()) && e.target && e.target.object && /^all equipment that were attached to it$/i.test(String(e.target.object.text || ''))) {
    const r = { form: 'worn_equipment', key: 'worn_eq', ownQual: true }; Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; }
  // T326 (Elrond of the White Council): "… For each fellowship vote, the voter chooses a creature they control. You gain control of each
  // creature chosen this way, and they gain "This creature can't attack its owner."": each such voter's creature, chosen as it resolves
  // (read/vote.js; effects.js gain_control vote_chosen); the quoted rule is this effect's (the grant_ability record claimed: o.noAtkOwner,
  // Game#cardAttackWhy)
  { const vm = /\bfor each ([a-z][a-z' -]*?) vote, the voter chooses a creature they control\. you gain control of each creature chosen this way, and they gain "this creature can'?t attack its owner\."/.exec(at);
    if (vm && /^you gain control of each creature chosen this way, and they gain "this creature can'?t attack its owner\."/.test(s.trim())) {
      const V = require('./vote').of(a && a.text);
      if (V && !V.unread && (V.opts || []).includes(vm[1])) {
        for (const x of (a && a.effects) || []) if (x && x.op === 'grant_ability' && /^this creature can'?t attack its owner\.?$/i.test(String(x.text || '').trim())) { x.rdBy = 'gain_control'; for (const y of x.sub || []) if (y && y.op === 'restriction' && /^this creature can'?t attack its owner\.?$/i.test(String(y.text || '').trim())) y.rdBy = 'gain_control'; }
        const r = { form: 'vote_chosen', opt: vm[1], noAtkOwner: true, key: 'vote_chosen|' + vm[1] };
        Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r;
      } } }
  // c5c34c (Cultural Exchange): "Choose any number of creatures target player controls. Choose the same number of creatures another
  // target player controls. Those players exchange control of those creatures.": the two players chosen as it is cast (the first
  // effect, effects.js gain_control cx), the creatures and the exchange as it resolves (the last)
  if ([at, lc(def && def.text)].some(t => CX.test(t.replace(/\s*\([^)]*\)/g, '').trim()))) {   // (its reminder "(This effect lasts indefinitely.)" aside; the card's text when run with one sentence of it)
    const role = [/^choose any number of creatures target player controls\.?$/, /^choose the same number of creatures another target player controls\.?$/, /^those players exchange control of those creatures\.?$/].findIndex(re => re.test(lc(e.text).trim())); if (role >= 0) return { form: 'cx', role, dur: 'perm' }; }
  // T326 (Infernal Denizen): "At the beginning of your upkeep, sacrifice two Swamps. If you can't, tap this creature, and an opponent may
  // gain control of a creature you control of their choice for as long as this creature remains on the battlefield.": an opponent takes
  // one of this player's creatures, that opponent's pick (effects.js gain_control 'give' of 'opp_choice_mine'; the condition the branch's)
  if (s.trim().replace(/\.$/, '').replace(/^if you can.?t, tap this creature, and /, '') === 'an opponent may gain control of a creature you control of their choice for as long as this creature remains on the battlefield' && /\bsacrifice two swamps\. if you can.?t, tap this creature, and an opponent may gain control of a creature you control of their choice\b/.test(at)) return { form: 'give', to: 'chosen_opp', of: 'opp_choice_mine', dur: 'source_bf' };
  // c5c34c (Risky Move): "When you gain control of this enchantment from another player, choose a creature you control and an opponent.
  // Flip a coin. If you lose the flip, that opponent gains control of that creature.": the creature and the opponent chosen as it
  // resolves (not targets, 115.1), given on a lost flip (the branch's own flip; effects.js gain_control 'give' of 'chosen_mine')
  if ((/^(?:if you lose the flip, )?that opponent gains control of that creature\.?$/.test(s.trim()) || s.trim() === at.trim()) && /\bchoose a creature you control and an opponent\. flip a coin\. if you lose the flip, that opponent gains control of that creature\.?$/.test(at.trim())) return { form: 'give', to: 'chosen_opp', of: 'chosen_mine', dur: 'perm' };
  // e3 (Turf War): "Whenever a creature deals combat damage to a player, if that player controls one or more lands with contested
  // counters on them, that creature's controller gains control of one of those lands of their choice and untaps it.": one of the
  // damaged player's lands with that counter, to the creature's controller, untapped (effects.js gain_control dmg_pl_land_ctr)
  { const cm = /^whenever a creature deals combat damage to a player, if that player controls one or more lands with ([a-z]+) counters on them, that creature'?s controller gains control of one of those lands of their choice and untaps it\.?$/.exec(at.trim());
    if (cm && /^that creature'?s controller gains control of one of those lands of their choice(?: and untaps it)?\.?$/.test(s.trim())) {
      const r = { form: 'dmg_pl_land_ctr', kind: cm[1], untap: true, key: 'dmg_pl_land_ctr|' + cm[1] };
      Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; } }
  // e3 (The Best of Both Worlds): "Assimilate target nonartifact creature an opponent controls." filed as the reminder's "Assimilate: gain
  // control of it; it's a Borg artifact creature and loses all other creature types": gain control of that target, for good, and it is
  // a Borg artifact creature (effects.js gain_control rd.borg); its +1/+1 counter is the put_counter after it
  { const am = /^(?:[ivx]+ \u2014 )?assimilate (target [a-z ]+?)\.?$/.exec(at.replace(/\s*\([^)]*\)/g, '').trim());
    if (am && /^assimilate: gain control of it; it'?s a borg artifact creature and loses all other creature types\.?$/.test(s.trim()) && e.target && e.target.object) {
      const r0 = readWords('gain control of ' + am[1], at, def);
      if (r0 && !r0.unread && r0.form === 'target') { const r = Object.assign({}, r0, { borg: true, key: 'assim|' + am[1] }); Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; } } }
  // (T326: "<Name> of <Place>" calls itself by its first name: "Starke" for Starke of Rath)
  const first = (/^([a-z'-]{4,}) of [a-z]/.exec(short) || [])[1];
  // (r2 replay of a308 game 61: Necrotic Ooze with Yes Man's "{T}: Target opponent gains control of Yes Man …": the inherited words
  // name the card they come from, def.copyName, Game#activatedRecs rec.from)
  const cn = lc(def && def.copyName), cshort = cn.split(/,| \/\/ /)[0].trim();
  const sub = t => { if (nm) t = t.split(nm).join('~'); if (short && short.length > 3) t = t.split(short).join('~'); if (first) t = t.replace(new RegExp('\\b' + first + '\\b', 'g'), '~');
    if (cn) t = t.split(cn).join('~'); if (cshort && cshort.length > 3) t = t.split(cshort).join('~'); return t; };
  s = sub(s);
  // c5c34c (Opportunistic Dragon): "For as long as this creature remains on the battlefield, gain control of that permanent, it loses all
  // abilities, and it can't attack or block.": the control part (the rest is read/change_type.js OPP_TAKE's, scope 'it')
  if (/^for as long as (?:this creature|~) remains on the battlefield, gain control of that permanent(?:, it loses all abilities, and it can'?t attack or block)?\.?$/.test(s.trim())) s = 'gain control of target human or artifact an opponent controls for as long as this creature remains on the battlefield';   // (the target is "choose target Human or artifact an opponent controls" before it: the data files it on this effect)
  const key = s + '|' + ((def && def.name) || '') + '|' + at.length;
  if (e.rd && e.rd.key === key) return e.rd;
  // T326 (Gather Specimens): the spell's replacement, filed as a control change: read/replacement.js enterGatherTurn plays it
  if (a && a.kind === 'replacement' && require('./replacement').GATHER.test(at.trim().replace(/\s+/g, ' '))) { const r = { form: 'by', by: 'replacement', key }; Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; }
  // T326 (Stolen Uniform): "Choose target creature you control and target Equipment. Gain control of that Equipment until end of turn.": the
  // Equipment is this effect's target; the creature is the attach's after it (read/attach.js "attach it to the chosen creature")
  s = s.replace(/^choose target creature you control and target (equipment|aura)\. gain control of that \1 until end of turn\.?$/, 'gain control of target $1 until end of turn');
  // c5 (Exert Influence): "… if its power is less than or equal to the number of colors of mana spent to cast this spell": the data's
  // condition (read/branch.js spent_cmp), checked by runList's condition gate
  { const ct = String((e.condition && e.condition.text) || '').toLowerCase().trim().replace(/\.$/, ''); if (/^if its (?:power|mana value) is less than or equal to the number of colou?rs of mana spent to cast this spell$/.test(ct) && s.replace(/\.$/, '').endsWith(' ' + ct)) { s = s.replace(/\.$/, ''); s = s.slice(0, s.length - ct.length - 1).replace(/^converge — /, ''); } }
  // c5c34c (Rohgahh of Kher Keep): "… If you don't, tap Rohgahh and all creatures named Kobolds of Kher Keep, then an opponent gains
  // control of them.": the tap and the control change (effects.js give 'named_tapped'); the tap beside it is its words
  { const rm = /^if you don'?t, tap ~ and all creatures named ([a-z' ,-]+?), then an opponent gains control of them\.?$/.exec(s || '');
    if (rm && a) { for (const b of a.effects || []) for (const x of [b].concat((b && b.sub) || [])) if (x && x !== e && x.op === 'tap') try { Object.defineProperty(x, 'rdBy', { value: 'gain_control', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ }
      // (the branch's "you may pay {R}{R}{R}. If you don't": asked here, first: paid, nothing happens)
      const pb = (a.effects || []).find(b => b && b.op === 'branch' && (b.sub || []).includes(e)), pm = pb && pb.condition && /^you may pay ((?:\{[^}]+\})+)\. if you don'?t$/i.exec(String(pb.condition.text || '').trim());
      const r = { form: 'give', to: 'chosen_opp', of: 'named_tapped', named: rm[1], dur: 'perm', ownQual: true, key, payFirst: pm ? pm[1].toUpperCase() : null }; Object.defineProperty(e, 'rd', { value: r, enumerable: false, writable: true, configurable: true }); return r; } }
  // the data's own text can be shorter than the clause: prefer whichever reads
  let rd = s ? readWords(s, sub(at), def) : null;
  if (rd && !rd.unread && /^gain control of target human or artifact an opponent controls for as long as this creature remains on the battlefield$/.test(s)) Object.assign(rd, { noun: 'human or artifact', types: ['artifact'], ftext: null });   // c5c34c (Opportunistic Dragon): a Human (a subtype: nounOk hasSub) or an artifact
  // e3 (Gauntlets of Chaos): the data's second half of an exchange ("exchange: the opponent gains control of your target …"): the
  // exchange sentence's reading (one exchange: effects.js gain_control runs it once, ctx.exchangedPair)
  if (!rd && /^exchange: the opponent gains control of your target /.test(s)) { const xm = /\bexchange control of [^.]+/.exec(sub(at)); if (xm) { const r0 = readWords(xm[0], sub(at), def); if (r0 && r0.form === 'exchange') rd = Object.assign({}, r0, { second: true }); } }
  if (!rd && e.text && clause != null) { const own = sub(lc(e.text)); if (own !== s) rd = readWords(own, sub(at), def); }
  // T326 (Temporary Insanity): "Untap target creature with power less than the number of cards in your graveyard and gain control of it
  // until end of turn." with the target filed on the untap before it: "it" is that creature (the untap's target)
  if ((!rd || rd.unread) && /^untap target creature with power less than the number of cards in your graveyard and gain control of it until end of turn\.?$/.test(lc(String(e.text || s || '')).trim() || s) && e.target && e.target.object && /^that creature$/i.test(String(e.target.object.text || '')) && a && Array.isArray(a.effects) && (a.effects[a.effects.indexOf(e) - 1] || {}).op === 'untap') rd = { form: 'it', of: 'that', dur: 'eot', untap: true, haste: false, may: false };
  // "Untap target creature and gain control of it" (Threaten): the data files the target on the gain_control itself
  if (rd && rd.form === 'it' && e.target && e.target.n_targets && /\buntap target ([a-z ]+?) and gain control of it\b/.test(at)) {
    let nn = /\buntap target ([a-z ]+?) and gain control of it\b/.exec(at)[1], whose = 'any';
    // (T326: "untap target creature an opponent controls and gain control of it" (Ray of Command): whose, not part of the noun)
    const wm = / (an opponent controls|you don'?t control)$/.exec(nn); if (wm) { nn = nn.slice(0, wm.index); whose = 'opp'; }
    rd = Object.assign({}, rd, { form: 'target', whose, n: 1, upTo: false, noun: nn, other: false });
  }
  // the duration the data copied into the effect's condition ("for as long as this creature remains on the battlefield"):
  // read here, so the generic condition gate leaves it alone
  if (rd && rd.dur && rd.dur !== 'perm' && e.condition && /^(?:for as long as|until end of turn)\b/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
  // T41: "Exile another target permanent you own, then return it to the battlefield under your control" (Aminatou): the data
  // files the return as gain_control; it is a blink's second half (effects.js hands it to reanimate's 'blink'), read only right
  // after an exile of a card you own (so "under your control" is its owner's)
  if (!rd && /^(?:then )?return (?:it|that card|them|those cards) to the battlefield under your control\.?$/.test(s) && a && Array.isArray(a.effects)) {
    const i = a.effects.indexOf(e), pv = i > 0 ? a.effects[i - 1] : null;
    if (pv && pv.op === 'exile' && /\byou own\b/.test(lc(pv.text))) rd = { form: 'blink' };
  }
  // tw a34 (Jhoira, Weatherlight Corsair): "You put that card onto the battlefield under your control" right after a target opponent's
  // reveal-until (read/reveal.js 'until', rest 'bottom_random'): the card it found (effects.js hands it to reanimate's 'reveal_hit')
  if ((!rd || rd.unread) && /^you put that card onto the battlefield under your control\.?$/.test(s) && !(a && Array.isArray(a.effects)) && /\btarget opponent reveals cards from the top of their library until they reveal an? [a-z ]+ card\. you put that card onto the battlefield under your control\b[^.]*\. that player puts the rest of the revealed cards on the bottom of their library in a random order\b/.test(at)) rd = { form: 'reveal_hit' };   // (run with the ability's words only)
  if ((!rd || rd.unread) && /^you put that card onto the battlefield under your control\.?$/.test(s) && a && Array.isArray(a.effects)) {
    const i0 = a.effects.indexOf(e), i = i0 >= 0 ? i0 : a.effects.findIndex(x => x && x.op === 'gain_control' && x.text === e.text), pv = i > 0 ? a.effects[i - 1] : null;   // (a trigger's copy of the effect)
    if (pv && pv.op === 'reveal') { let r = null; try { r = require('./reveal').read(pv, a, def); } catch (_) {} if (r && r.form === 'until' && r.whose === 'aim' && r.rest === 'bottom_random') rd = { form: 'reveal_hit' }; }
  }
  // T244: an emblem's (Dack Fayden) "Whenever you cast a spell that targets one or more permanents, gain control of those
  // permanents": the permanents the cast spell targets, for good (effects.js 'spell_targets'); only that whole trigger
  if (!rd && /(?:^|")whenever you cast a spell that targets one or more permanents, gain control of those permanents\.?"?$/.test(at || s)) rd = { form: 'spell_targets', dur: 'perm' };
  // T326: "… gain control of it until end of turn … When you lose control of the creature, tap it." (Ray of Command): a delayed
  // trigger of the control effect (Game#takeControl tapOnLose)
  if (rd && !rd.unread && rd.dur === 'eot' && LOSE_TAP.test(sub(at))) rd = Object.assign({}, rd, { tapOnLose: true });
  // T326 (Stolen Uniform): "When you lose control of that Equipment this turn, if it's attached to a creature you control, unattach it."
  // (Game#takeControl unattachOnLose; read/attach.js reads that sentence as this one's)
  if (rd && !rd.unread && rd.dur === 'eot' && LOSE_UNATTACH.test(at)) rd = Object.assign({}, rd, { unattachOnLose: true });
  rd = rd || { unread: s || at || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function readAbility(a, def) {
  if (!a) return;
  const m = assign(a, 'gain_control', VERB);
  const list = require('./clauses').listOf(a.effects, []);
  for (const e of list) if (e.op === 'gain_control') {
    const c = m.get(e), rd = read(e, a, def, c ? (c.clause || c.own) : null);
    // P25b: "… with power less than or equal to the amassed Army's power" (Grishnákh): the amass before it in the same ability
    // (rd.army: how many counters it puts); the Army's power is the bound (effects.js; foreseen as the target is chosen)
    if (rd && rd.ftext && / with power less than or equal to the amassed army's power$/.test(rd.ftext)) {
      const am = list.find(x => x && x.op === 'put_counter' && /^amass\b/i.test(String(x.text || '')) && x.n && x.n.kind === 'fixed');
      if (am) { rd.ftext = rd.ftext.replace(/ with power less than or equal to the amassed army's power$/, ''); rd.army = am.n.value; }
      else { rd.unread = rd.ftext; }
    }
  }
}

function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) readAbility(rec && (rec.a || rec), def);
  // an Aura that steals what it enchants (Game#controlAuras)
  def.rdSteal = null;
  for (const rec of def.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (e && e.op === 'gain_control' && e.rd && e.rd.form === 'aura') def.rdSteal = e.rd;
  return def;
}

function of(e, ctx) {
  // (T326: an effect shared by a grant and the ability it grants, Sorin, Vampire Lord: read again in the granted ability's own words)
  const gt = e.rd && e.rd.by === 'grant_ability' && ctx ? ((ctx.rec && ctx.rec.a && ctx.rec.a.text) || ctx.abilityText || '') : '';
  if (gt && !/\b(?:gains?|has)\s+"/i.test(gt)) return read(e, { text: gt }, ctx.src && ctx.src.def, gt) || { unread: '(no reading)' };
  if (e.rd && e.rd.key != null) return e.rd;
  // a spell's effect with no words of its own, run without its ability's text (Call for Aid): its ability on the card, found by
  // the effect's place in it (the object's def is a copy of the card's: the reading made as it loaded is not on this effect)
  let a = ctx && ctx.rec && ctx.rec.a ? ctx.rec.a : ctx && ctx.abilityText ? { text: ctx.abilityText } : null;
  let orig = null;
  if (!a && !e.text && ctx && ctx.spell && ctx.src && ctx.src.def) for (const rec of ctx.src.def.statics || []) { const effs = require('./clauses').listOf((rec.a && rec.a.effects) || [], []);   // (a branch's own effect too: Secret of Bloodbending)
    orig = effs.includes(e) ? e : effs.find(x => x && x.op === 'gain_control' && !x.text && JSON.stringify(x) === JSON.stringify(e)) || null; if (orig) { a = rec.a; break; } }
  if (a && orig) { const c = assign(a, 'gain_control', VERB).get(orig); if (c) return read(e, a, ctx.src.def, c.clause || c.own) || { unread: '(no reading)' }; }
  let d = ctx && ctx.src && ctx.src.def;
  if (d && ctx.abilityFrom && lc(ctx.abilityFrom) !== lc(d.name)) d = Object.assign(Object.create(d), { copyName: ctx.abilityFrom });   // (an inherited ability: the card it comes from, Game#activate)
  return read(e, a, d, null) || { unread: '(no reading)' };
}

/**
 * T344 (Opposition Agent): "You control your opponents while they're searching their libraries. While an opponent is searching their
 * library, they exile each card they find. You may play those cards for as long as they remain exiled, and you may spend mana as
 * though it were mana of any color to cast them." Read as one rule: effects.js search_library has this permanent's controller make
 * an opponent's choices while that opponent searches their own library (722.1), the cards found exiled to them, playable with mana
 * of any colour (Game#borrow, grant). Its three lines are this rule's (read here, read/exile.js, read/play_from_zone.js).
 */
const AGENT = /\byou control your opponents while they'?re searching their libraries\.\s*while an opponent is searching their library, they exile each card they find\. you may play those cards for as long as they remain exiled, and you may spend mana as though it were mana of any colou?r to cast them\b/;
function searchAgent(def) { if (!def) return false; if (def._searchAgent === undefined) { const t = lc(def.text || '').replace(/\s+/g, ' '); try { Object.defineProperty(def, '_searchAgent', { value: AGENT.test(t), enumerable: false, configurable: true, writable: true }); } catch (_) { return AGENT.test(t); } } return def._searchAgent; }
module.exports = { SUBST, FUMBLE, LOSE_UNATTACH, read, parse, readWords, readAbility, of, searchAgent };
