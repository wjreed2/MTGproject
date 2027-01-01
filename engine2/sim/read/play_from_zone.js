'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part play_from_zone and the cast permissions that go with it (P15, 9 Dec): every wording decision about
// what may be played or cast, from where, by whom, for how long and at what cost is made here, once, when the card is
// loaded. The handler (effects.js OPS.play_from_zone and the play_from_zone cases of runList), the standing permissions
// (rules.js classifyStatic -> Game#castFromOptions) and the play options (pilot, legal.js) read only the fields written
// under `e.rd`:
//
//   key      the words it was read from (an effect copied with other words is read again)
//   words    the clause it was read from (its own text, or the ability's text when the data gave it none)
//   form     what the effect does:
//     'permit'        a permission on the cards an earlier effect named (ctx.last: "you may play that card this turn",
//                     "until the end of your next turn, you may play those cards", "for as long as it remains exiled"),
//                     played later through Game#exilePlayable
//     'permit_one'    one of those cards only ("play one of those cards", "choose one of them"), or for life (Nashi)
//     'exiled_with'   the cards exiled with the source ("a creature spell from among cards exiled with this artifact")
//     'gy_target'     "you may cast target <kind> card from your graveyard this turn" (Zul Ashur, Emry): that card, later
//     'gy_one_turn'   "you may cast a <kind> spell from your graveyard this turn" (Chainer): one card, later, this turn
//     'gy_choose_cast' "Choose target … card in your graveyard. [If …,] you may cast that card" (Conduit): cast now, paid
//     'cast_now'      cast during resolution (608.2g), `free` or for its cost: `pool` says which cards
//                     ('last' the cards just exiled / revealed, 'hand', 'seen' (looked at), 'gy' your graveyard, 'discarded' the card this ability discarded,
//                     'opp_hand' that player's hand, 'opp_gy' an opponent's graveyard)
//     'put'           put onto the battlefield (`pool` 'hand' | 'revealed' | 'land_hand_gy' | 'exiled_way'), `tapped`,
//                     `k` / `upTo` / `anyNum`
//     'return'        the second half of a blink ("then return it to the battlefield"): the reanimate op does it
//     'extra_land'    "you may play an additional land this turn" (`n`)
//     'manifest'      manifest / cloak / manifest dread (`dread`, `cloak`, `fromHand`, `n`), or `ctrl` "its
//                     controller manifests the top card of their library" (Reality Shift)
//     'self_command'  "put this card onto the battlefield from the command zone" (Derevi)
//     'commander'     your commander from the command zone (`put` onto the battlefield or cast `free`)
//     'owner_put'     "they / its owner put it onto the battlefield" after their reveal (Chaos Warp: runList)
//     'each_put_hand' "that player may put a … card from their hand onto the battlefield" (Braids, Conjurer Adept: runList)
//     'static'        a standing permission (`st`, read by rules.js classifyStatic)
//     'by'            another part's or keyword's code does this clause (`by`: discover, cascade, hideaway, leyline,
//                     cast_self (def.castSelfFrom), ninjutsu, copy (copy_spell cast the copy), extra_land_each)
//     'none'          words with nothing to do here (a rider read by the effect before it)
//     'unread'        not understood: the handler records a gap and does nothing
//   verb     'play' (lands too) | 'cast'
//   dur      'turn' | 'next_turn' | 'exiled' (for as long as it remains exiled) | 'next_end_step' | 'next_upkeep'
//   whileSrc the permission lasts only while the source stays on the battlefield ("for as long as you control ~")
//   free     without paying its mana cost (X is 0, 107.3b; additional costs are still due, 601.2f)
//   anyMana  mana of any type / as though it were mana of any color can be spent to cast it
//   exileAfter "If that card would be put into your graveyard, exile it instead" (the cast spell is exiled afterwards)
//   max      how many may be cast (1 for "a spell"; Infinity for "any number")
//   nc       noncreature spells only; `pwCap` mana value at most the source's power; `mvMax` a fixed cap
//   oppChooses "an opponent chooses a nonland card exiled this way" (that card is taken away first)
//   types    only cards of these card types may be cast (`oneOf`: only one of them)
//   owner    the permission is the exiled card's owner's ("its owner may play it"); costMore {N} more (costMoreOpp: only
//            when an opponent of the source's controller casts it)
//   ifDid    the permission followed "If you do" (the exile before it found the card)
//   ifDidnt  "If you don't, you may play that card" (T326 Spark of Creativity): only when the step before was declined
//   many / kinds (gy_one_turn) any number this turn, of these types or subtypes; colors (permit) only spells of these colours
//   lifeCost "pay life equal to its mana value rather than paying its mana cost"
//   unread   the words when they are not understood

const lc = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (w == null ? null : /^\d+$/.test(w) ? +w : NUM[w] != null ? NUM[w] : null);

// "Choose target … card in your graveyard. [If …,] you may cast that card" (Conduit of Worlds), on the ability's text
const CHOOSE_GY_CAST = /(?:^|:\s*)choose target [a-z ]*card in your graveyard\.\s*(?:if [^.]*,\s*)?you may cast that card\b(?![^.]*without paying)(?! this turn)/i;
const CONTROLLER_MANIFESTS = /(?:^|\.\s+)its controller manifests the top card of their library(?:\.|$)/im;
const OPP_ZONE = /(that player|an opponent|target opponent|target player|each opponent)'?s? (graveyard|library)/;
const FREE = /without paying (?:its|their) mana costs?/;
const ANY_MANA = /mana of any type|as though it were mana of any colou?r|as though it were mana of any type/;

// How long a permission lasts, from its words.
function durOf(w, at, e) {
  const t = w + ' ' + at;
  // T326 (Brazen Cannonade: "Until end of combat on your next turn, you may play that card."): through your next turn's combat
  // (effects.js grant: playableUntil your next turn, playCombatEnd; Game#exilePlayable)
  if (/until end of combat on your next turn/.test(w)) return 'next_combat';
  if (/until end of combat on your next turn/.test(t)) return null;
  if (/for as long as (?:it|they|that card|those cards|each one|the exiled cards?) remains? exiled|while (?:it'?s|they'?re|each one is) exiled|for as long as that card remains exiled/.test(w)) return 'exiled';
  if (/until the end of your next turn|until end of your next turn/.test(w)) return 'next_turn';
  if (/until your next end step/.test(w)) return 'next_end_step';
  if (/until the beginning of your next upkeep/.test(w)) return 'next_upkeep';
  if (/\bthis turn\b|until end of turn|until the end of (?:this|the) turn/.test(w)) return 'turn';
  if (/for as long as you control (?:this|~|it\b)|for as long as [^.,]*? remains on the battlefield/.test(w)) return 'exiled';
  if (/for as long as (?:it|they|that card|those cards) remains? exiled/.test(t)) return 'exiled';
  if (e && e.duration === 'until_your_next_turn') return 'next_turn';
  if (e && e.duration === 'eot') return 'turn';
  if (/until the end of your next turn/.test(at)) return 'next_turn';
  if (/\bthis turn\b|until end of turn/.test(at)) return 'turn';
  return null;
}

const ANY_GY_EXILE = /\bif a spell cast this way would be put into a graveyard, exile it instead\b/;
function listOf(effs, out) {
  for (const e of effs || []) { if (!e || typeof e !== 'object') continue; out.push(e); listOf(e.sub, out); listOf([].concat(e.then || []), out); listOf([].concat(e.else || []), out); if (e.modes && e.modes.options) for (const o of e.modes.options) listOf([].concat(o), out); }
  return out;
}

// T257: the cards a play permission means when no earlier effect of its ability named any (T252's lastPoolGaps class), each a
// general rule (607.2a linked abilities: "exiled with <this>" is what this object's own exiles put there):
//  (a) "[Until end of turn, ]you may play cards you own / a card exiled with <this>", "… cast a <type> spell from among cards
//      exiled with <this> …" with a duration (Kayla's Music Box, Raphael, Lobelia, Idol of Endurance): form 'exiled_with', a
//      permission on those cards for the turn (`oneOf` for "a card" / "a spell", `ownOnly` for "cards you own", lands for "play")
//  (a') "Choose a card exiled with <this>. You may play / cast that card this turn [free]." (Muse Vessel): the same, one card
//      chosen as it resolves (`chooseOne`). (Quintorius's "Choose target card …" with its put-on-the-bottom rider is not read.)
//  (a'') "you may cast a card exiled with <this> without paying its mana cost" (Krang & Shredder): cast now, free, one
//  (b) "you may cast a [<type>] spell from among cards [you own] in exile with <kind> counters on them without paying its mana
//      cost" (Goliath Daydreamer, Tasha, The Dragon-Kami Reborn): cast now, free, one, pool 'counter_exile'
//  (c) "the exiled card" / "one of them" / "choose one of them at random" in an ability whose own effects named nothing before it,
//      on a card whose exiles are linked to it (Smirking Spelljacker, Smuggler's Buggy's hideaway, Evercoat Ursine, River Song's
//      Diary): the cards exiled with the source, cast now, free, one (`random`)
//  (d) "choose an exiled card used to craft this artifact at random. you may cast that card …" (Cosmium Catalyst): pool 'crafted'
//  (e) "you may cast up to N spells from among face-up cards your opponents own from exile …" (Ashiok, Nightmare Muse): pool 'opp_exile'
const NAMES_NOTHING = new Set(['sacrifice_forced', 'pump', 'grant_keyword', 'gain_life', 'lose_life', 'damage', 'tap', 'untap', 'add_mana', 'scry']);
function nothingNamedBefore(a, e) { const l = (a && a.effects) || []; const i = l.indexOf(e); return i >= 0 && l.slice(0, i).every(x => x && NAMES_NOTHING.has(x.op)); }
function linkedExiles(def) {
  if (!def) return false;
  if (def.keywords && def.keywords.has && def.keywords.has('hideaway')) return true;
  try { return !!require('./exile').cardFacts(def).marks; } catch (_) { return false; }
}
function exiledWithRead(e, w, at, def, a, from, rd) {
  if (from !== 'exile') return false;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const sn = lc((def && def.name) || '').split(' // ')[0];
  const REF = '(?:this (?:artifact|creature|enchantment|permanent|saga|vehicle)|~' + (sn ? '|' + esc(sn) + (sn.includes(',') ? '|' + esc(sn.split(',')[0]) : '') : '') + ')';
  const TY = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'];
  const tysOf = s => { if (!s) return null; const t = s.split(/,? (?:or|and\/or) |, /); return t.every(x => TY.includes(x)) ? t : undefined; };
  const W = w.replace(/\.$/, ''), A = lc(at);
  // (a)
  { const m = new RegExp('^(until end of turn, )?you may (play|cast) (cards you own|a card|an? (?:([a-z]+(?:, [a-z]+)*,? (?:or|and/or) [a-z]+|[a-z]+) )?spell from among cards) exiled with ' + REF + '( this turn)?( without paying its mana cost)?$').exec(W);
    const tys = m ? tysOf(m[4]) : null;
    if (m && tys !== undefined && (m[1] || m[5] || e.duration === 'eot') && !/\bfor as long as\b/.test(A)) {
      Object.assign(rd, { form: 'exiled_with', dur: 'turn', verb: m[2], free: !!m[6], oneOf: m[3] !== 'cards you own', ownOnly: m[3] === 'cards you own', types: tys });
      if (m[2] === 'play') rd.lands = true;
      return true; } }
  // (a')
  { const m = new RegExp('(?:^|: )choose a card exiled with ' + REF + '\\. you may (play|cast) that card this turn( without paying its mana cost)?\\.?$').exec(A);
    if (m) { Object.assign(rd, { form: 'exiled_with', dur: 'turn', verb: m[1], free: !!m[2], oneOf: false, chooseOne: true, targeted: false });
      if (m[1] === 'play') rd.lands = true;
      return true; } }
  // (a'')
  if (new RegExp('^you may cast a card exiled with ' + REF + ' without paying its mana cost$').test(W)) { Object.assign(rd, { form: 'cast_now', pool: 'exiled_with', free: true, max: 1, types: null }); return true; }
  // T301: "Cast any number of cards exiled with this creature without paying their mana costs." (Izzet Chemister): every card
  // linked to the source, now, free, the caster picks which (none is allowed)
  if (new RegExp('(?:^|: )(?:you may )?cast any number of cards exiled with ' + REF + ' without paying their mana costs$').test(W || A.replace(/\.$/, '')))  { Object.assign(rd, { form: 'cast_now', pool: 'exiled_with', free: true, max: Infinity, types: null }); return true; }
  // (b)
  { const m = /^you may cast an? (?:([a-z]+(?:, [a-z]+)*,? (?:or|and\/or) [a-z]+|[a-z]+) )?spell from among cards (you own )?in exile with ([a-z]+) counters on them without paying its mana cost$/.exec(W);
    const tys = m ? tysOf(m[1]) : null;
    if (m && tys !== undefined && !e.duration) { Object.assign(rd, { form: 'cast_now', pool: 'counter_exile', free: true, max: 1, types: tys, counter: m[3], ownOnly: !!m[2] }); return true; } }
  // (d)
  if (/^choose an exiled card used to craft (?:this artifact|~) at random\. you may cast that card without paying its mana cost$/.test(W) && !e.duration) { Object.assign(rd, { form: 'cast_now', pool: 'crafted', free: true, max: 1, random: true }); return true; }
  // (e)
  { const m = /\byou may cast up to (one|two|three|four|five) spells from among face-up cards your opponents own from exile without paying their mana costs\.?$/.exec(A);
    if (m && /^(?:you may )?cast up to [a-z]+ spells without paying their mana costs$/.test(W)) { Object.assign(rd, { form: 'cast_now', pool: 'opp_exile', free: true, max: { one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]], faceUp: true }); return true; } }
  // c5c34c (Living Lore): "Whenever this creature deals combat damage, you may sacrifice it. If you do, you may cast the exiled card without
  // paying its mana cost.": the card its "As this creature enters, exile …" replacement exiled with it (read/exile.js marks), from wherever it is now
  if (/^you may cast the exiled card without paying its mana cost$/.test(W) && /^whenever (?:this creature|~) deals combat damage, you may sacrifice it\. if you do, you may cast the exiled card without paying its mana cost\.?$/.test(A) && !e.duration
    && def && (def.replacements || []).some(r => r && r.a && r.a.replaces && r.a.replaces.event === 'etb' && (r.a.effects || []).some(x => x && x.op === 'exile' && x.zone_from === 'graveyard'))) { Object.assign(rd, { form: 'cast_now', pool: 'exiled_with', free: true, max: 1, types: null }); return true; }
  // (c): only with nothing named before it in its own ability, and only on a card whose exiles are linked to it
  if (!nothingNamedBefore(a, e) || !linkedExiles(def) || e.duration) return false;
  const cond = new RegExp('\\bif (?:there are (?:([a-z]+|\\d+) or more )?cards|a card is) exiled with (?:it|' + REF + '),').test(A);
  if (/^you may cast the exiled card without paying its mana cost$/.test(W)) { Object.assign(rd, { form: 'cast_now', pool: 'exiled_with', free: true, max: 1, types: null }); return true; }
  if (cond && /^you may (?:play|cast) one of them without paying its mana cost$/.test(W)) { Object.assign(rd, { form: 'cast_now', pool: 'exiled_with', free: true, max: 1, types: null, verb: /\bplay\b/.test(W) ? 'play' : 'cast' }); if (rd.verb === 'play') rd.lands = true; return true; }
  if (cond && /^choose one of them at random\. you may cast it without paying its mana cost$/.test(W)) { Object.assign(rd, { form: 'cast_now', pool: 'exiled_with', free: true, max: 1, types: null, random: true }); return true; }
  return false;
}
function classify(e, rd, w, at, def, a) {
  const from = e.zone_from || null, to = e.zone_to || null;
  // (a880 game 9, Anzrag's Rampage: "… exile the top X cards of your library, …. You may put a creature card exiled this way onto the
  // battlefield. It gains haste. Return it to your hand at the beginning of the next end step." filed as a play_from_zone with no words
  // of its own under that "You may put" branch, read as a permission to cast them this turn): one card of that kind the exile beside it
  // moved, put now (effects.js put 'exiled_way'; the haste and the return after it name it)
  { const pm = !lc(e.text || '').trim() && from === 'exile' && to === 'battlefield' && /\bexile the top [a-z0-9]+ cards of your library\b[^.]*\. you may put an? (land|creature|artifact|enchantment|permanent) card exiled this way onto the battlefield\./.exec(lc(at || ''));
    if (pm) { rd.form = 'put'; rd.pool = 'exiled_way'; rd.one = pm[1]; rd.may = false; rd.tapped = false; return; } }
  // e3 (Distant Memories): "Any opponent may have you put that card into your hand." filed as a play_from_zone exile>hand: the card the
  // search exiled, into your hand (effects.js play_from_zone 'exiled_to_hand'; the branch asks the opponents)
  if (from === 'exile' && to === 'hand' && /\bsearch your library for a card, exile it, then shuffle\. any opponent may have you put that card into your hand\./.test(lc(at || ''))) { rd.form = 'exiled_to_hand'; rd.from = from; rd.to = to; return; }
  // T326 (Mirror-Mad Phantasm): "The player puts that card onto the battlefield" after its reveal until a card named it: the reveal's (read/reveal.js until_named_self)
  if (/^the player puts that card onto the battlefield$/.test(lc(w || '').trim()) && /\bshuffles it into their library\. if that player does, they reveal cards from the top of that library until a card named ([a-z0-9' ,-]+|~) is revealed\. the player puts that card onto the battlefield and all other cards revealed this way into their graveyard\b/.test(lc(at || ''))) { rd.form = 'by'; rd.by = 'reveal'; return; }
  // T326 (Memory Theft): "You may put a card that has an Adventure that player owns from exile into that player's graveyard": one of
  // that player's cards on an adventure, into their graveyard (effects.js play_from_zone 'adv_to_gy'; the AI does when there is one)
  if (/^you may put a card that has an adventure that player owns from exile into that player'?s graveyard$/.test(lc(w || '').trim())) { rd.form = 'adv_to_gy'; return; }
  const who = (e.target && e.target.who) || null;
  const f = (e.target && e.target.object) || {};
  rd.from = from; rd.to = to;
  // (T37: a later "If <condition>, you may play cards this way without paying their mana costs" is a conditional rider, read by
  // read/cost.js by play_free (Ignite the Future): not this permission's own words, so not free here)
  // (T200: the same for "If you're the monarch, until end of turn, you may cast a spell from among cards exiled with this
  // enchantment without paying its mana cost": a later conditional sentence of its own, filed as its own branch (Court of
  // Locthwain); before, the plain "You may play that card for as long as it remains exiled" was read free)
  const atFree = String(at).replace(/(?:^|\.\s+)if [^.]*, you may (?:play|cast) [^.]*\bthis way without paying [^.]*\.?/g, '.').replace(/(?:^|\.\s+)if [^.,]*, until end of turn, you may cast [^.]*\bwithout paying [^.]*\.?/g, '.');
  rd.free = FREE.test(w) || (FREE.test(atFree) && /\b(?:cast|play)\b/.test(w) && !/\bmay cast\b[^.]*\bfor\b/.test(w));
  // T202: "If you've completed a dungeon, you may play that card this turn without paying its mana cost. Otherwise, you may play
  // that card this turn." (Caves of Chaos Adventurer): the "Otherwise" permission has words of its own that do not say free; the
  // free sentence is the condition's branch, so this one is paid
  if (rd.free && e.text && !FREE.test(w) && /(?:^|\.\s+)otherwise, you may (?:play|cast) /.test(lc(at)) && /(?:^|\.\s+)if (?!you do\b|you cast\b)[^.]*, you may (?:play|cast) [^.]*\bwithout paying\b/.test(lc(at))) rd.free = false;
  rd.anyMana = ANY_MANA.test(at);
  // T326 (Durnan of the Yawning Portal): "… you may cast it. That spell has undaunted." the permission's rider: the spell cast
  // this way costs {1} less for each opponent (702.125a; effects.js grant o.playUndaunted, Game#spellCost)
  if (/\byou may cast (?:it|that card)\b[^.]*\.\s*that spell has undaunted\b/.test(lc(at))) rd.undaunted = true;
  { const af = /\byou may cast an? ([a-z]+) spell from among them this turn\. if you do, it has affinity for \1s\b/.exec(lc(at)); if (af) rd.affinity = af[1]; }   // T326 day A (Chiss-Goria: Game#spellCost o.playAffinity)
  rd.verb = /\bplay\b/.test(w) ? 'play' : 'cast';
  rd.targeted = /\btarget\b/.test(w);                         // "cast target instant card from your graveyard": chosen as it goes on the stack
  const nm = def && def.name ? lc(def.name).split(' // ')[0] : null;
  // a rider that only says how to pay for the cards the clause before it allowed (Breeches, Arvinox, Rogue Class)
  if (/^(?:and )?(?:you may )?spend mana as though it were mana of any colou?r to cast (?:those|that|them|it|these)\b/.test(w)
    || /^if you cast a spell this way, you may spend mana as though it were mana of any colou?r/.test(w)) {
    // the data kept only the rider: when no other play_from_zone of the ability holds the permission, read it from the
    // ability's own sentence ("You may play those cards this turn, and you may spend mana …": Breeches, Brazen Plunderer)
    const sib = a && listOf(a.effects, []).some(x => x !== e && x.op === 'play_from_zone' && !/spend mana as though/.test(lc(x.text)));
    const sent = !sib && /\byou may (?:play|cast) (?:those cards|that card|them|it|the exiled cards?)\b[^.]*/.exec(at);
    if (!sent) return (rd.form = 'none');
    w = sent[0].replace(/,? and you may spend mana as though[^.]*$/, '').trim(); rd.words = w; rd.anyMana = true;
  }
  if (e.rdBy) { rd.form = 'by'; rd.by = e.rdBy; return; }       // another reader's effect does this clause (read/draw.js, read/exile.js)
  // T326 (Spawnsire of Ulamog: "Cast any number of Eldrazi spells from among cards you own outside the game without paying their
  // mana costs"): a Commander game has no cards outside the game (as read/reveal.js 'outside', Vivien, Arkbow Ranger): none to cast
  if (/^(?:you may )?cast (?:any number of |up to \w+ )?(?:[a-z]+ )?spells? from among cards you own outside the game\b/.test(w)) { rd.form = 'outside'; return; }
  // T326 (Wish): "You may play a card you own from outside the game this turn.": a Commander game has no cards outside the game
  if (/^a card you own from outside the game$/.test(w) && /^you may play a card you own from outside the game this turn\.?$/.test(lc(at).trim())) { rd.form = 'outside'; return; }
  if (require('./cost').energyAlt(at)) { rd.form = 'by'; rd.by = 'granted_cost'; return; }
  if (/^you may cast the card without paying its mana cost$/.test(lc(e.text || '')) && /\bthat player guesses whether the card'?s mana value is greater than \d+\. if the player guessed wrong, you may cast the card\b/.test(at)) { rd.form = 'by'; rd.by = 'mv_guess'; return; }   // T326 (Master of Predicaments: effects.js runList)   // T326 (Nissa, Worldsoul Speaker): an alternative cost of energy, Game#grantedAlts
  // T301: "When this creature dies, put each permanent card exiled with it onto the battlefield under the control of that card's
  // owner." (Trove Warden): every linked card of that kind, each under its owner's control (rd.each, rd.ownerCtl)
  { const m = /^(?:then )?(?:return|put) (?:each|all) (permanent|creature|artifact|enchantment|land) cards? exiled with (?:it|this (?:artifact|creature|enchantment|permanent)|~) (?:on)?to the battlefield under (?:the control of that card'?s owner|its owner'?s control|their owners'? control)$/.exec(w);
    if (m && from === 'exile' && linkedExiles(def)) { rd.form = 'put'; rd.pool = 'exiled_with'; rd.types = [m[1]]; rd.each = true; rd.ownerCtl = true; rd.who = 'owner'; return; } }
  // e2 (Parallax Wave): "When this enchantment leaves the battlefield, each player returns to the battlefield all cards they own
  // exiled with it": Trove Warden's put, every card linked to the source (607.2a), each under its owner's control
  if (from === 'exile' && to === 'battlefield' && (who === 'each_player' || !who) && /^each player returns to the battlefield all cards they own exiled with (?:it|this (?:artifact|creature|enchantment|permanent)|~)$/.test(w) && linkedExiles(def)) { rd.form = 'put'; rd.pool = 'exiled_with'; rd.types = null; rd.each = true; rd.ownerCtl = true; rd.who = 'owner'; return; }
  // T301: "Choose a nonland card exiled this way. You may cast that card for as long as it remains exiled, and you may spend mana
  // as though it were mana of any type to cast that spell." (Author of Shadows): one card of those just exiled, chosen now
  // (rd.chooseOne, rd.nonland), a permission for as long as it stays exiled
  if (from === 'exile' && /^choose an? (nonland )?card exiled this way\. you may cast that card for as long as it remains exiled(?:, and you may spend mana as though it were mana of any (?:type|colou?r) to cast that spell)?$/.test(w)) {
    rd.form = 'permit'; rd.verb = 'cast'; rd.dur = 'exiled'; rd.chooseOne = true; rd.nonland = /^choose an? nonland/.test(w); rd.anyMana = /spend mana as though/.test(w); return; }
  // e3 (Ensign Pavel Chekov): "… each opponent exiles the top X cards of their library …. For each opponent, choose a land card that
  // player owns exiled this way. You may play the chosen cards for as long as they remain exiled.": the data's object words are the
  // choice (one land card of each opponent's, chosen as it resolves: effects.js permit rd.perOwner), not a qualifier
  { const f = e.target && e.target.object, ft = f && lc(f.text || '').trim();
    if (from === 'exile' && /^you may play the chosen cards for as long as they remain exiled$/.test(w) && /^for each opponent, choose an? (land) card that player owns exiled this way$/.test(ft || '') && /\beach opponent exiles the top [a-z0-9]+ cards of their library\b/.test(at)) {
      rd.form = 'permit'; rd.verb = 'play'; rd.dur = 'exiled'; rd.perOwner = 'land'; f.text = null; return; } }
  // T301: "exile the top eight cards of your library. You may cast an Aura spell from among them without paying its mana cost"
  // (Herald of Amity; the data names no zone): the cards just exiled, one, of the kind the target filter holds
  if ((!from || from === 'exile') && rd.free && /^you may cast an? [a-z]+ spell from among them without paying its mana cost$/.test(w) && /(?:^|[.:,] )exile the top [a-z]+ cards of your library\. you may cast an? [a-z]+ spell from among them without paying its mana cost\b/.test(at)) {
    rd.form = 'cast_now'; rd.pool = 'seen'; rd.max = 1; return; }
  // P15c: riders read here, then the permission itself: "If you cast a spell this way, mana of any type can be spent to cast
  // it" / "… you may spend mana as though it were mana of any color to cast it" (Bloodsoaked Insight, Elder Brain): anyMana;
  // a leading "If you do, " (Moonstone: the exile before it found the card, so ctx.last is in exile or the pool is empty);
  // "play lands and cast spells from among the exiled cards" is "play those cards" (Elder Brain)
  { const rider = /\.\s*if you cast a spell this way, (?:mana of any type can be spent|you may spend mana as though it were mana of any (?:colou?r|type)) to cast (?:it|that spell)$/;
    if (rider.test(w)) { w = w.replace(rider, ''); rd.words = w; rd.anyMana = true; } }
  if (/^if you do, (?:until [^,]+, )?you may (?:play|cast) (?:that card|it|those cards|them)\b/.test(w)) { w = w.replace(/^if you do, /, ''); rd.words = w; rd.ifDid = true; }
  // T326: "You may have ~ deal damage to that creature …. If you don't, you may play that card until end of turn." (Spark of
  // Creativity): the permission only when the step before was declined (effects.js ctx.prevDid)
  if (/^if you don'?t, (?:until [^,]+, )?you may (?:play|cast) (?:that card|it|those cards|them)\b/.test(w)) { w = w.replace(/^if you don'?t, /, ''); rd.words = w; rd.ifDidnt = true; }
  w = w.replace(/^(you may )play lands and cast spells from among (?:the exiled cards|them|those (?:exiled )?cards)\b/, '$1play those cards');
  // trip3 (Aisha of Sparks and Smoke): the data split "without paying its mana cost" off into a cost_reduction of its own (read/cost.js
  // 'play_from_zone' reads it as this permission's): the words with it, when the ability's sentence has them together
  if (/^you may cast an? [a-z ]*?spell from your hand\b/.test(w) && !/without paying/.test(w) && lc(at).includes(w + ' without paying its mana cost')
    && ((a && a.effects) || []).some(x => x && x.op === 'cost_reduction' && /^without paying its mana cost\.?$/i.test(String(x.text || '').trim()))) { w = w + ' without paying its mana cost'; rd.words = w; }
  // the second half of a blink: "[then] return it to the battlefield [tapped] under its owner's control [at the beginning of
  // the next end step]" (the reanimate op does it, from the cards the exile before it took)
  // c5 (Sentinel of the Pearl Trident): "you may exile target historic permanent you control. If you do, return that card to the
  // battlefield under its owner's control at the beginning of the next end step": the delayed half of the blink, done as the
  // reanimate op's 'blink' delay 'end' (effects.js play_from_zone 'delayed_blink'; nothing exiled: nothing comes back)
  { const i = listOf((a && a.effects) || [], []).indexOf(e), pv = i > 0 ? listOf(a.effects, [])[i - 1] : null;
    if (from === 'exile' && to === 'battlefield' && pv && pv.op === 'exile' && /^if you do, (?:return (?:that card|it) to the battlefield under its owner'?s control|put (?:that card|it) onto the battlefield tapped) at the beginning of the next end step$/.test(w)) { rd.form = 'delayed_blink'; return; } }   // (b94 Goramou the Coral-Taken: "put that card onto the battlefield tapped")
  if (from === 'exile' && to === 'battlefield' && /^(?:then )?return (?:it|that card|them|those cards|the exiled cards?|each card exiled this way)\b[^.]*\bto the battlefield\b/.test(w)) { rd.form = 'return'; rd.ifExiled = !/^then\b/.test(w); return; }
  // ── keywords and other parts ──
  // a keyword's reminder or cost line filed as a play permission (flashback, retrace, escape …): the keyword's own part
  { const kw = /^(flashback|retrace|mayhem|escape|jump-start|disturb|harmonize|embalm|eternalize|unearth|encore|plot|foretell|madness|warp|sneak|blitz|aftermath|freerunning)\b/.exec(w);
    if (kw) { rd.form = 'by'; rd.by = 'keyword:' + kw[1]; return; }
    // e3e415 (Temporal Tribulation): under the keyword's own line ("Flashback {5}{U}"), the data's "cast from graveyard for flashback
    // cost, then exile it" is that keyword's reminder
    const kl = /^(flashback|retrace|escape|jump-start|disturb|harmonize|unearth|mayhem) (?:\{[^}]+\})+$/.exec(lc(String(at || '')).trim()), km = /^cast from (?:your )?graveyard for ([a-z-]+) cost, then exile it$/.exec(w);
    if (kl && km && kl[1] === km[1]) { rd.form = 'by'; rd.by = 'keyword:' + kl[1]; return; } }
  // e2 (Pigment Wrangler, Adventurous Eater): the data's restatement of "This creature enters prepared" (722.3): cards.js
  // def.entersPrepared / def.prepDef; Game#castPrepared casts the copy (pilot.js, live/legal.js offer it)
  if (def && def.prepDef && def.entersPrepared && /^this creature enters prepared\.?$/.test(String(at).trim()) && /^enters prepared(?:;|:) (?:while prepared, )?you may cast a copy of its (?:prepare )?spell\b/.test(w.replace(/^enters prepared(;|:) while it'?s prepared, /, 'enters prepared$1 '))) { rd.form = 'by'; rd.by = 'prepared'; return; }   // (T326 Strife Scholar: "while it's prepared, ")
  // e2 (Federation Resupply): the data's spelled-out beam me up reminder under the keyword's own line ("Beam me up {3}{W}"):
  // read/keyword.js 'beam me up' (Game#castable RETURN_ALT) casts it from the graveyard (e3e415, Adversary by Algorithm: the data's
  // "cast from your graveyard by also returning a creature ..., then exile this spell" is the same keyword)
  if (/^beam me up (?:\{[^}]+\})+$/.test(String(at).trim()) && /^(?:cast from graveyard for (?:\{[^}]+\})+ if you also return a creature you control to its owner'?s hand|cast from your graveyard by also returning a creature you control to its owner'?s hand, then exile this spell)$/.test(w)) { const k = def && require('./keyword').kw(def, 'beam me up'); if (k && !k.unread && !k.notPrinted) { rd.form = 'by'; rd.by = 'keyword:beam me up'; return; } }
  // e2 (Splicer's Skill): the data's spelled-out splice reminder under the keyword's own line ("Splice onto instant or sorcery
  // {3}{W}"): read/keyword.js 'splice' (cards.js def.splice; Game#cast splicedDef)
  if (/^splice onto (?:arcane|instant or sorcery) (?:\{[^}]+\})+$/.test(String(at).trim()) && /^as you cast an? (?:arcane|instant or sorcery) spell, you may reveal this card from your hand and pay its splice cost\. if you do, add this card'?s effects to that spell$/.test(w)) { const k = def && require('./keyword').kw(def, 'splice'); if (k && !k.unread && !k.notPrinted && def.splice) { rd.form = 'by'; rd.by = 'keyword:splice'; return; } }
  if (/\bdiscover (\d+|x)\b/.test(w)) { const m = /\bdiscover (\d+|x)\b/.exec(w); rd.form = 'by'; rd.by = 'discover'; rd.n = m[1] === 'x' ? 'x' : +m[1]; if (rd.n === 'x' && /^x,? where x is the greatest power among them$/i.test(String((e.n && e.n.formula) || '').trim()) && a && a.trigger && a.trigger.event === 'attack') rd.nOf = 'atk_power';   /* T326 (Aloy, Savior of Meridian: "whenever one or more artifact creatures you control attack, discover X, where X is the greatest power among them") */ if (rd.n === 'x' && /^(?:x,? where x is )?(?:that creature|it)'?s toughness$/i.test(String((e.n && e.n.formula) || '').trim())) rd.nOf = 'evt_toughness'; return; }   // K4: the entering / dying creature's toughness (Pantlaza, Dinosaur Egg)
  if (/exile cards from the top of your library until you exile a nonland card that costs less/.test(w)) { rd.form = 'by'; rd.by = 'cascade'; return; }
  // T326 batch 12: a granted '"{8}, {T}: Discover 10."' whose effect the data spells out as discover's reminder (Swashbuckler's Whip;
  // 701.57a): discover N, as effects.js runs it
  { const dk = /"?\{[^"]*?: discover (\d+)\.?"?/.exec(lc(at)), rm = /^exile cards from the top of your library until you exile a nonland card with mana value (\d+) or less\. cast it without paying its mana cost or put it into your hand\.(?: put the rest on the bottom (?:of your library )?in a random order\.?)?$/.exec(w.trim());
    if (dk && rm && dk[1] === rm[1]) { rd.form = 'by'; rd.by = 'discover'; rd.n = +dk[1]; return; } }
  // e2 (Averna, the Chaos Bloom): "As you cascade, you may put a land card from among the exiled cards onto the battlefield tapped":
  // Game#cascade does it (asks the may)
  if (/^as you cascade, you may put a land card from among the exiled cards onto the battlefield tapped$/.test(w)) { rd.form = 'by'; rd.by = 'cascade'; return; }
  // T244: "Exchange your hand and library, then shuffle." (Mordenkainen; 701.12a-like exchange of two zones' cards): every card in
  // your hand goes to your library and every card in your library to your hand, then the library is shuffled (effects.js)
  if (/^exchange your hand and library, then shuffle\.?$/.test(w)) { rd.form = 'exchange_hl'; return; }
  // T326: "{3}{U}{U}: Put this card from your graveyard onto the battlefield transformed. Activate only as a sorcery." (Startled
  // Awake): the graveyard ability's own card, played as reanimate's "return this card from your graveyard to the battlefield"
  { const sp = a && a.kind === 'activated' && /^put this card from your graveyard onto the battlefield( transformed)?\.?$/.exec(w); if (sp) { rd.form = 'gy_self_put'; rd.transformed = !!sp[1] || undefined; return; } }
  if (/\bopen an attraction\b/.test(w)) { rd.form = 'unread'; rd.unread = 'attraction (more than the open): ' + w; return; }
  // (e2: "with him", Quicksilver, Brash Blur)
  if (/begin the game with (?:it|this card|him|her|them) on the battlefield/.test(w + ' ' + at)) { rd.form = 'by'; rd.by = 'leyline'; return; }
  if (/put this card onto the battlefield from your hand(?: or the command zone)? tapped and attacking/.test(w)) { rd.form = 'by'; rd.by = 'ninjutsu'; return; }   // (T177: commander ninjutsu's "or the command zone": Game#ninjutsuOptions offers the commander)
  // c5c34c (Shaman's Trance): "Other players can't play lands or cast spells from their graveyards this turn. You may play lands and cast
  // spells from other players' graveyards this turn as though those cards were in your graveyard.": the ban and the permission, this
  // turn (effects.js gy_others_turn; Game#gyLands, Game#castFromOptions: the other players' graveyards, borrowed as Coram's anyGy)
  if (from === 'graveyard' && /^other players can't play lands or cast spells from their graveyards this turn\. you may play lands and cast spells from other players' graveyards this turn as though those cards were in your graveyard\.?$/.test(lc(at).trim())) { rd.form = 'gy_others_turn'; rd.dur = 'turn'; return; }
  // c5c34c (Illusionary Mask): a creature card in hand whose mana cost the mana spent on {X} could pay (some or all of it: ctx.actUnits),
  // cast face down as a 2/2 for nothing (effects.js mask_fd; Game#putFaceDown 'mask': turned face up as it would deal or be dealt
  // damage or become tapped, Game#maskUp)
  if (/^\{x\}: you may choose a creature card in your hand whose mana cost could be paid by some amount of, or all of, the mana you spent on \{x\}\. if you do, you may cast that card face down as a 2\/2 creature spell without paying its mana cost\.?$/.test(lc(at).trim())) { rd.form = 'mask_fd'; return; }
  // P15e: "Until end of turn, you may play lands and cast spells from your graveyard" (Yawgmoth's Will, Magus of the Will, Gaea's
  // Will): every card there this turn, lands with the land play, spells for their costs as their types allow (gy_turn_all)
  if (from === 'graveyard' && /^until end of turn, you may play lands and cast spells from your graveyard\.?$/.test(w)) { rd.form = 'gy_turn_all'; rd.dur = 'turn'; return; }
  // c5c34c (Bösium Strip): "Until end of turn, you may cast instant and sorcery spells from the top of your graveyard. If a spell cast this
  // way would be put into a graveyard, exile it instead.": the top card only (the last put there), if an instant or sorcery, for its cost,
  // exiled after (Game#castFromOptions gyTopTurn; the replacement sibling is this reading's: read/replacement.js 'gy_top_exile')
  if (from === 'graveyard' && !rd.free && /^until end of turn, you may cast instant and sorcery spells from the top of your graveyard\.?$/.test(w) && def && (def.replacements || []).some(r => r && r.a && /^if a spell cast this way would be put into a graveyard, exile it instead\.?$/i.test(String(r.a.text || '').trim()))) { rd.form = 'gy_turn_all'; rd.dur = 'turn'; rd.spellsOnly = true; rd.gyTop = true; return; }
  if (from === 'graveyard' && !rd.free && /^you may cast spells from your graveyard this turn\.?$/.test(w)) { rd.form = 'gy_turn_all'; rd.dur = 'turn'; rd.spellsOnly = true; return; }   // trip3 (Forgotten Cellar): spells only (Game#castFromOptions gyAllTurn; no land play, Game#gyLands gyAllLands)
  // T178: "Whenever ~ attacks, until end of turn, you may look at the top card of your library any time and you may play cards from
  // the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost."
  // (Gwenom, Remorseless): a permission for the rest of the turn (form 'top_turn', Game#rules castFrom via g.topTurn; `life`:
  // spells cast this way are paid with life, 119.4; the "pay life" sibling is this one's: read/cost.js 'by')
  // e2 (The Belligerent: "Until end of turn, you may look at the top card of your library any time, and you may play lands and cast
  // spells from the top of your library"; the data kept no words of its own): the same permission for the rest of the turn, paid
  if (from === 'library' && !w && e.duration === 'eot' && /(?:^|\.\s)until end of turn, you may look at the top card of your library any time, and you may play lands and cast spells from the top of your library\.?$/.test(at)) {
    rd.form = 'top_turn'; rd.dur = 'turn'; rd.lands = true; rd.life = false; return; }
  // T326 (Temporal Aperture): "{5}, {T}: Shuffle your library, then reveal the top card. Until end of turn, for as long as that card remains
  // on top of your library, play with the top card of your library revealed and you may play that card without paying its mana cost.":
  // that one card, free, while it is still on top this turn (form 'top_turn' card: effects.js g.topTurn.card, Game#rules castFrom)
  if (/^for as long as that card remains on top of your library, play with the top card of your library revealed and you may play that card without paying its mana cost$/.test(w) && /\bshuffle your library, then reveal the top card\. until end of turn, for as long as that card remains on top of your library\b/.test(at)) {
    rd.form = 'top_turn'; rd.dur = 'turn'; rd.lands = true; rd.life = false; rd.free = true; rd.thatCard = true; return; }
  if (from === 'library' && /^you may play cards from the top of your library$/.test(w) && /\buntil end of turn, you may look at the top card of your library any time and you may play cards from the top of your library\b/.test(at)) {
    rd.form = 'top_turn'; rd.dur = 'turn'; rd.lands = true; rd.life = /\bif you cast a spell this way, pay life equal to its mana value rather than pay its mana cost\b/.test(at); return; }
  // P15e: "You may cast it without paying its mana cost if it's an instant or sorcery spell" (Galvanoth): the top card of your
  // library looked at, now (608.2g), free, of those types only
  { const tc = /(?:^|\. )you may cast it without paying its mana cost if it'?s an? ([a-z]+(?: or [a-z]+)?) spell\.?$/.exec(at);
    const TY = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'];
    if (tc && from === 'library' && /^you may cast it without paying its mana cost$/.test(w) && /\b(?:look at|reveal) the top card of your library\b/.test(at) && tc[1].split(' or ').every(x => TY.includes(x))) { rd.form = 'cast_now'; rd.pool = 'top'; rd.max = 1; rd.free = true; rd.types = tc[1].split(' or '); if (e.condition) rd.condRead = true; return; } }
  // T174: the same free cast of the top card revealed / looked at, gated by the branch it sits in ("If it's a creature card that
  // shares a creature type with a creature you control, you may cast it without paying its mana cost": Descendants' Path)
  if (from === 'library' && /^you may cast it without paying its mana cost$/.test(w) && /^(?:at the beginning of [^,]+, )?(?:shuffle your library, then reveal the top card|(?:reveal|look at) the top card of your library)\. if it'?s [^.,]+, you may cast it without paying its mana cost\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'top'; rd.max = 1; rd.free = true; rd.types = null; return; }
  // T326: "Reveal the top card of your library. You may cast it without paying its mana cost if its mana value is odd." (Yennett):
  // the same free cast of the top card, gated by the branch it sits in (read/branch.js reads "if its mana value is odd / even")
  if (from === 'library' && /^you may cast it without paying its mana cost$/.test(w) && /(?:^|[.,] )(?:reveal|look at) the top card of your library\. you may cast it without paying its mana cost if its mana value is (?:odd|even)\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'top'; rd.max = 1; rd.free = true; rd.types = null; return; }
  // T326 (Rashmi, Eternities Crafter): "… reveal the top card of your library. You may cast it without paying its mana cost if it's a
  // spell with lesser mana value." the same, gated by the branch it sits in (read/branch.js 'top_lesser_mv')
  if (from === 'library' && /^you may cast it without paying its mana cost$/.test(w) && /(?:^|[.,] )reveal the top card of your library\. you may cast it without paying its mana cost if it'?s a spell with lesser mana value\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'top'; rd.max = 1; rd.free = true; rd.types = null; return; }
  // T326 (Commander Spock): "Reveal the top card of your library. You may cast that card without paying its mana cost if that
  // spell's mana value is equal to or less than <amount>.": the top card, free, its mana value within the amount as it resolves
  // (effects.js castNow 'top' mvCap 'amt'); the data's condition restates the cap
  { const SC = from === 'library' && /^you may cast (?:that card|it) without paying its mana cost$/.test(w) && /(?:^|[.,] )(?:reveal|look at) the top card of your library\. you may cast (?:that card|it) without paying its mana cost if that spell'?s mana value is (?:equal to or less than|less than or equal to) ([^.]+)\./; const sc = SC ? SC.exec(at) || (a && a.kind === 'triggered' && /\bor attacks\b/.test(at) ? SC.exec(lc(def && def.text)) : null) : null;   // (the attack half of "enters or attacks" keeps the head only)
    const am = sc && mvAmt(sc, def);
    if (am && (!e.condition || lc(e.condition.text).trim().replace(/\.$/, '') === "if that spell's mana value is " + /mana value is ((?:equal to or less than|less than or equal to) [^.]+)\./.exec(sc[0])[1])) { rd.form = 'cast_now'; rd.pool = 'top'; rd.max = 1; rd.free = true; rd.types = null; rd.mvCap = 'amt'; rd.mvAmt = am; if (e.condition) rd.condRead = true; return; } }
  // T214: "Whenever you scry or surveil, look at the top card of your library. You may cast that card without paying its mana cost.
  // Do this only once each turn." (Planetarium of Wan Shi Tong): the top card, free, cast at most once a turn per source (rd.onceTurn)
  if (from === 'library' && /^you may cast (?:that card|it) without paying its mana cost\. do this only once each turn$/.test(w) && /\blook at the top card of your library\. you may cast that card without paying its mana cost\. do this only once each turn\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'top'; rd.max = 1; rd.free = true; rd.types = null; rd.onceTurn = true; return; }
  // T301: "Reveal the top card of your library. You may play that card without paying its mana cost. If you don't, exile it."
  // (Djinn of Wishes): that card, now: a spell cast free, a land played with a land play left on your own turn (305.1)
  if (from === 'library' && /^you may play (?:that card|it) without paying its mana cost$/.test(w) && /(?:^|[.:] )reveal the top card of your library\. you may play (?:that card|it) without paying its mana cost\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'top_play'; rd.max = 1; rd.free = true; return; }
  // T326: kinship (Leaf-Crowned Elder: "you may look at the top card of your library. If it shares a creature type with this
  // creature, you may reveal it. If you do, you may play that card without paying its mana cost"): the same top card, now (the
  // branch's shares_ctype condition and the reveal's "if you do" gate it)
  if (from === 'library' && /^you may play (?:that card|it) without paying its mana cost$/.test(w) && /\blook at the top card of your library\. if it shares a creature type with (?:this creature|~), you may reveal it\. if you do, you may play (?:that card|it) without paying its mana cost\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'top_play'; rd.max = 1; rd.free = true; rd.ifDid = true; return; }   // (ifDid: only if it was revealed, ctx.prevDid)
  // P15e: "When this creature dies, you may cast it from your graveyard as an Adventure until the end of your next turn"
  // (Mosswood Dreadknight, Hildibrand Manderville): the card itself, its Adventure half only, until then (Game#castFromOptions)
  if (from === 'graveyard' && def && def.layout === 'adventure' && a && a.kind === 'triggered' && /^you may cast it from your graveyard as an adventure until the end of your next turn$/.test(w)) { rd.form = 'gy_self_adventure'; rd.dur = 'next_turn'; return; }
  // e2 (Me, the Immortal): the data kept only the tail "by discarding two cards in addition to paying its other costs" of "You
  // may cast this card from your graveyard by …": the card's own graveyard cast, read whole by read/cost.js castSelf (def.castSelfExtra)
  // T326 batch 12 (Risen Executioner): "You may cast this creature from your graveyard if you pay {1} more …": castSelf's line
  if (def && /^you may cast this creature from your graveyard$/.test(w)) { const cs = require('./cost').castSelf(def); if (cs && cs.more) { rd.form = 'by'; rd.by = 'cast_self'; return; } }
  // e3 (Worldheart Phoenix: "You may cast this card from your graveyard by paying {W}{U}{B}{R}{G} rather than paying its mana cost.",
  // the data's words only the cost): castSelf's alternative cost (def.castSelfMana; Game#castable)
  if (def && /^by paying ((?:\{[wubrgc0-9]\})+) rather than paying its mana cost$/.test(w) && /(?:^|\.\s)you may cast this card from your graveyard by paying (?:\{[wubrgc0-9]\})+ rather than paying its mana cost\b/.test(at)) { const cs = require('./cost').castSelf(def); if (cs && cs.instead && lc(cs.instead) === /^by paying ((?:\{[wubrgc0-9]\})+)/.exec(w)[1]) { rd.form = 'by'; rd.by = 'cast_self'; return; } }
  if (def && /^by .+ in addition to paying its other costs$/.test(w) && /(?:^|\.\s)you may cast this card from your graveyard by .+ in addition to paying its other costs\b/.test(at)) { const cs = require('./cost').castSelf(def); if (cs && !cs.unread && cs.extra) { rd.form = 'by'; rd.by = 'cast_self'; return; } }
  if (/\b(?:you may )?cast this card from (?:your graveyard|exile)\b/.test(w) || (!w && e.target == null && /^(graveyard|exile)$/.test(from || '') && /\bthis card\b/.test(at))) { rd.form = 'by'; rd.by = 'cast_self'; return; }
  if (def && def.keywords && def.keywords.has && def.keywords.has('hideaway') && /play the exiled card/.test(w)) { rd.form = 'by'; rd.by = 'hideaway'; rd.free = true; rd.may = /\byou may play\b/.test(at); return; }
  if (/\beach player may play an additional land (?:on|during) each of their turns\b/.test(w + ' ' + at)) { rd.form = 'by'; rd.by = 'land_plays'; return; }   // Game#landPlays (Ghirapur Orrery)
  if (/play (?:an?|one|two|three|four) additional lands? on each of your turns/.test(w)) { rd.form = 'static'; const m = /play (an?|one|two|three|four) additional lands?/.exec(w); rd.st = { kind: 'extra_land', n: num(m && m[1]) || 1 }; return; }
  if (CONTROLLER_MANIFESTS.test(w)) { rd.form = 'manifest'; rd.ctrl = true; return; }
  // T180: "up to two target players each manifest two cards from their hands" (Kozilek, the Broken Reality): the players chosen
  // as it goes on the stack (effects.js announceTargetPlayers), each puts that many cards of their own choice from their hand
  // face down (701.40); ctx.manifestedWay counts them for "for each card manifested this way"
  { const tm = /^(up to )?(one|two|three|four) target players each manifest (a|one|two|three) cards? from their hands?$/.exec(w);
    if (tm) { rd.form = 'manifest'; rd.fromHand = true; rd.tpEach = true; rd.each = num(tm[3]) || 1; rd.who = 'target_players'; rd.count = { n: num(tm[2]), upTo: !!tm[1] }; return; } }
  // ── another player acts ──
  if ((who === 'owner' || who === 'controller' || who === 'target_player' || who === 'target_opponent') && /^(?:they|that player|its owner) puts? (?:it|that card) onto the battlefield\b/.test(w) && from === 'library') { rd.form = 'owner_put'; return; }
  if (/^that player may put an? .* card from their hand onto the battlefield$/.test(w.replace(/\.$/, ''))) { rd.form = 'each_put_hand'; return; }
  // e3e415 (Wumpus Aberration): "target opponent may put a creature card from their hand onto the battlefield": the opponent chosen as it
  // goes on the stack (effects.js runList each_put_hand rd.tpOpp)
  if (who === 'target_opponent' && /^target opponent may put an? [a-z]+ card from their hand onto the battlefield$/.test(w.replace(/\.$/, ''))) { rd.form = 'each_put_hand'; rd.tpOpp = true; return; }
  // c5 (Metamorphose): "Put target permanent an opponent controls on top of its owner's library. That opponent may put an artifact,
  // creature, enchantment, or land card from their hand onto the battlefield.": the opponent who controlled the tucked permanent
  // (effects.js runList each_put_hand rd.tucked: Game#move leftCtl)
  if (/^that opponent may put an? .* card from their hand onto the battlefield$/.test(w.replace(/\.$/, '')) && /^put target permanent an opponent controls on top of its owner'?s library\. that opponent may put /.test(at)) { rd.form = 'each_put_hand'; rd.tucked = true; return; }
  if (/\bmanifest the top card of (?:that player'?s|target player'?s|target opponent'?s|their) library\b/.test(w) && !/^(?:they|that player|its controller)\b/.test(w)) { rd.form = 'manifest'; rd.oppLib = true; return; }
  // P15c: "For as long as that card remains exiled, its owner may play it" (Aerial Extortionist, Prowl, Elite Spellbinder),
  // "For each of those cards, its owner may play it until the end of their next turn" (Suspend Aggression), "… without paying
  // its mana cost" (Release to the Wind): a permission on the exiled card for its OWNER (rd.owner; the handler grants it in
  // the owner's game). "A spell cast [by an opponent] this way costs {2} more to cast": costMore (costMoreOpp). The airbend
  // reminder ("its owner may cast it for {2} rather than its mana cost") is the airbend code's.
  { const ow = /^(?:(for as long as that card remains exiled|for each of those cards), )?its owner may (play|cast) (?:it|that card)( without paying its mana cost)?( for as long as it remains exiled| until the end of their next turn)?$/.exec(w);
    if (/^(?:(?:for as long as that card remains exiled|while (?:it'?s|each one is) exiled), )?its owner may cast it for \{2\} rather than its mana cost$/.test(w) && /\bairbend/.test(at + ' ' + lc(e.keyword))) { rd.form = 'by'; rd.by = 'airbend'; return; }
    if (ow && from === 'exile' && (who === 'owner' || !who || who === 'you')) {
      rd.form = 'permit'; rd.owner = true; rd.verb = ow[2]; rd.free = !!ow[3];
      if (ow[1] === 'for each of those cards') rd.eachThose = true;   // (Suspend Aggression: the target and the library's top card, both exiled by the steps before)
      rd.dur = ow[1] === 'for as long as that card remains exiled' || ow[4] === ' for as long as it remains exiled' ? 'exiled' : ow[4] ? 'next_turn' : durOf(w, at, null);
      const cm = /\ba spell cast (by an opponent )?this way costs \{(\d+)\} more to cast\b/.exec(at);
      if (cm) { rd.costMore = +cm[2]; rd.costMoreOpp = !!cm[1];
        // the data's cost_increase for that sentence is this permission's rider: done here (runList passes over rdBy)
        for (const x of listOf(a && a.effects, [])) if (x.op === 'cost_increase' && /\bthis way costs \{\d+\} more\b/.test(lc(x.text))) x.rdBy = 'play_from_zone'; }
      if (e.condition && /^for as long as that card remains exiled$/.test(lc(e.condition.text))) rd.condRead = true;
      if (!rd.dur) { rd.form = 'unread'; rd.unread = 'the owner may play it, no duration: ' + w; }
      else if (/\bcosts? \{[^}]*\} (?:more|less)\b|\brather than\b/.test(at) && !cm) { rd.form = 'unread'; rd.unread = 'the owner may play it, another cost: ' + at.slice(0, 140); }
      return;
    } }
  // e2 (Lightstall Inquisitor): "each opponent exiles a card from their hand and may play that card for as long as it remains exiled.
  // Each spell cast this way costs {1} more to cast. Each land played this way enters tapped.": the owner's permission (rd.owner) on
  // the card each exiled, its riders costMore and landTapped (the data's cost_increase and enters_tapped restriction: rdBy)
  if (from === 'exile' && who === 'each_opponent' && /^may play that card for as long as it remains exiled$/.test(w)) {
    const lm = /\beach opponent exiles a card from their hand and may play that card for as long as it remains exiled\. each spell cast this way costs \{(\d+)\} more to cast\. each land played this way enters tapped\.?$/.exec(at.trim());
    if (lm) {
      rd.form = 'permit'; rd.owner = true; rd.verb = 'play'; rd.free = false; rd.dur = 'exiled'; rd.costMore = +lm[1]; rd.landTapped = true;
      for (const x of listOf(a && a.effects, [])) if ((x.op === 'cost_increase' && /^each spell cast this way costs \{\d+\} more to cast\.?$/.test(lc(x.text))) || (x.op === 'restriction' && /^each land played this way enters tapped\.?$/.test(lc(x.text)))) { try { Object.defineProperty(x, 'rdBy', { value: 'play_from_zone', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ } }
      return;
    } }
  // "Whenever a creature is dealt damage, its controller may exile that many cards from the top of their library. They may play
  // those cards until the end of their next turn." (Expedited Inheritance): the cards that player exiled from their OWN library,
  // so the owner's permission (rd.owner), for that long
  { const tp = /^(?:they|that player) may (play|cast) (?:those cards|them|that card|it)( this turn| until the end of their next turn)$/.exec(w);
    if (tp && from === 'exile' && ['controller', 'target_player', 'target_opponent', 'owner'].includes(who)
      && /\b(?:they|that player|its controller|its owner) (?:may )?exiles? (?:the top|that many|an?|one|two|three|x) (?:cards? )?(?:cards? )?from the top of their library\b|\bexiles? the top (?:card|\w+ cards) of their library\b/.test(at)) {
      rd.form = 'permit'; rd.owner = true; rd.verb = tp[1]; rd.free = false; rd.dur = tp[2] === ' this turn' ? 'turn' : 'next_turn'; return; } }
  // a3602 game 99 (Elkin Lair: "At the beginning of each player's upkeep, that player exiles a card at random from their hand. The
  // player may play that card this turn."): that player's own card, theirs to play (rd.owner); the Lair's controller played it before
  if (/^the player may play that card this turn$/.test(w) && /\bthat player exiles a card at random from their hand\. the player may play that card this turn\b/.test(at)) {
    rd.form = 'permit'; rd.owner = true; rd.verb = 'play'; rd.free = false; rd.dur = 'turn'; return; }
  // P15d: "Each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield" (Show and
  // Tell): each player chooses one (in turn order from the active player), then all enter at once
  // T48: the same for "each other player" / "each opponent" (Hunted Wumpus, Charmed Griffin, Iwamori: `others`, the source's
  // controller does not put), "any number of … cards" (Tempting Wurm: `anyNum`), "legendary creature card" (`legendary`), and
  // the word order "onto the battlefield from their hand"
  { const ep = /^(each player|each other player|each opponent) may put (an?|any number of) (legendary )?([a-z]+(?:(?:,| or|, or|, and\/or| and\/or) [a-z]+)*) (cards?) (?:from their hand onto the battlefield|onto the battlefield from their hand)$/.exec(w);
    const TY = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent'];
    const tys = ep && ep[4].split(/,? or |,? and\/or |, /);
    if (ep && from === 'hand' && to === 'battlefield' && tys.every(x => TY.includes(x)) && (ep[2] === 'any number of') === (ep[5] === 'cards')) {
      rd.form = 'put'; rd.pool = 'each_hand'; rd.types = tys; rd.others = ep[1] !== 'each player'; rd.anyNum = ep[2] === 'any number of'; rd.legendary = !!ep[3]; return; } }
  // P15d: "When this creature leaves the battlefield, the exiled card's owner may cast that card without paying its mana cost"
  // (Spell Queller): no duration, so now, during resolution (608.2g), by its OWNER, from the cards exiled with the source
  if (from === 'exile' && (who === 'owner' || !who) && /^the exiled card'?s owner may cast (?:that card|it)( without paying its mana cost)?$/.test(w)) {
    rd.form = 'cast_now'; rd.pool = 'owner_exiled_with'; rd.max = 1; rd.free = FREE.test(w); return; }
  // T326 (Rona, Tolarian Obliterator): "… that source's controller exiles a card from their hand at random. If it's a land card, you may put
  // it onto the battlefield under your control.": that exiled card (ctx.last), this player its controller (effects.js 'put_last'); the
  // branch's condition reads the kind
  if (from === 'exile' && to === 'battlefield' && /^you may put it onto the battlefield under your control$/.test(w) && /\bexiles? a card from their hand at random\. if it'?s a land card, you may put it onto the battlefield under your control\b/.test(at)) {
    rd.form = 'put_last'; rd.may = true; rd.land = true; return; }
  // e2 (lock hole, Omen Machine: "At the beginning of each player's draw step, that player exiles the top card of their library. If
  // it's a land card, the player puts it onto the battlefield. Otherwise, the player casts it without paying its mana cost if able":
  // the Machine's controller cast the opponent's card): on a trigger of each player's own step, "the player" is the player whose
  // step it is (effects.js 'evt_player': ctx.evt), acting on their own card the step before named; Gate to the Aether ("the player
  // may put it onto the battlefield"), Wild Evocation (a card at random from their hand; the data kept no words for the put)
  if (a && a.kind === 'triggered' && /^at the beginning of each player'?s (?:upkeep|draw step), that player (?:reveals|exiles) (?:the top card of their library|a card at random from their hand)\. /.test(at)) {
    const pw = w || (to === 'battlefield' && /\. if it'?s a land card, the player puts it onto the battlefield\./.test(at) ? 'the player puts it onto the battlefield' : '');
    const m = /^(?:the player )?(may put|puts|casts) it (?:onto the battlefield|without paying its mana cost if able)$/.exec(pw);
    if (m && (m[1] === 'casts' ? /without paying/.test(pw) && rd.free : /onto the battlefield$/.test(pw) && to === 'battlefield')) { rd.form = 'evt_player'; rd.act = m[1] === 'casts' ? 'cast' : 'put'; rd.may = m[1] === 'may put'; rd.free = rd.act === 'cast'; rd.words = pw; return; }
  }
  // e2 (From Father to Son: "Search your library for a Vehicle card, reveal it, and put it into your hand. If this spell was cast from a
  // graveyard, put that card onto the battlefield instead."): the branch's lone step is the search before it with its card onto the
  // battlefield (read/search_library.js does the same for its own op, Embermouth Sentinel; effects.js runList skips the search when
  // the "instead" branch's condition holds and this runs in its place: 'search_instead')
  { const sm = a && /^put that card onto the battlefield( tapped)? instead$/.exec(w);
    if (sm) { let br = null; const fb = xs => { for (const x of xs || []) if (x && !br) { if (x.op === 'branch' && (x.sub || []).length === 1 && x.sub[0] === e) br = x; else fb(x.sub); } }; fb(a.effects);
      const p0 = br && (a.effects || []).find(x => x && x.op === 'search_library' && x.text);
      const r0 = p0 && require('./search_library').read(p0, a, def);
      if (r0 && !r0.unread && r0.form === 'search' && r0.n === 1 && r0.to === 'hand' && br.condition && require('./branch').isRead(br.condition)) {
        rd.form = 'search_instead'; rd.tapped = !!sm[1]; Object.defineProperty(rd, 'searchEff', { value: p0, enumerable: false, configurable: true, writable: true }); return; } } }
  // e2 (Karn, the Great Creator −2: "You may reveal an artifact card you own from outside the game or choose a face-up artifact card you
  // own in exile. Put that card into your hand."): a Commander game has no cards outside the game (read/reveal.js 'outside'), so one
  // face-up card of that type you own in your exile, chosen (may), into your hand ('own_exile_hand'); the reveal before it is this
  { const om = /(?:^|[.:] )you may reveal an? ([a-z]+) card you own from outside the game or choose a face-up ([a-z]+) card you own in exile\. put that card into your hand\.?$/.exec(at);
    if (om && om[1] === om[2] && /^put that card into your hand$/.test(w) && ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'land'].includes(om[1])) {
      for (const x of listOf(a && a.effects, [])) if (x !== e && x.op === 'reveal' && /\bfrom outside the game or choose a face-up\b/i.test(String(x.text || ''))) try { Object.defineProperty(x, 'rdBy', { value: 'play_from_zone', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ }
      rd.form = 'own_exile_hand'; rd.types = [om[1]]; rd.may = true; return; } }
  // e2 (Eureka): "Starting with you, each player may put a permanent card from their hand onto the battlefield. Repeat this process
  // until no one puts a card onto the battlefield": Show and Tell's put (pool 'each_hand'), one card each in turn order from you,
  // each entering as it is put, round after round until a whole round puts none (rd.repeat)
  if (from === 'hand' && to === 'battlefield' && /^starting with you, each player may put a permanent card from their hand onto the battlefield\. repeat this process until no one puts a card onto the battlefield$/.test(w)) { rd.form = 'put'; rd.pool = 'each_hand'; rd.types = ['permanent']; rd.others = false; rd.anyNum = false; rd.legendary = false; rd.repeat = true; return; }
  // T326 (Hypergenesis): the same with a list of card types, the data filing the "Repeat this process …" sentence as a repeat around it
  // (read/repeat_for_each.js sub_repeats runs this once; the rounds are this put's, rd.repeat)
  { const hm = /^starting with you, each player may put an? ((?:[a-z]+, )+(?:or )?[a-z]+|[a-z]+) card from their hand onto the battlefield$/.exec(w);
    const ts = hm ? hm[1].replace(/,? or /, ', ').split(', ').map(x => x.trim()) : null;
    if (from === 'hand' && to === 'battlefield' && ts && ts.every(x => ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'].includes(x)) && lc(at).replace(/\.$/, '').trim() === w + '. repeat this process until no one puts a card onto the battlefield') {
      rd.form = 'put'; rd.pool = 'each_hand'; rd.types = ts; rd.others = false; rd.anyNum = false; rd.legendary = false; rd.repeat = true; return; } }
  // e2 (Rocco, Street Chef): "each player exiles the top card of their library. Until your next end step, each player may play the
  // card they exiled this way": each card's permission is its owner's (rd.owner: effects.js grants it in the owner's game)
  if (from === 'exile' && who === 'each_player' && /^until your next end step, each player may play the card they exiled this way$/.test(w) && /\beach player exiles the top card of their library\. until your next end step, each player may play the card they exiled this way\b/.test(at)) { rd.form = 'permit'; rd.owner = true; rd.verb = 'play'; rd.dur = 'next_end_step'; return; }
  // T326 (Memory Vessel): "Each player exiles the top seven cards of their library. Until your next turn, players may play cards they
  // exiled this way, and they can't play cards from their hand.": each card's owner may play it until the next turn of this
  // ability's controller (effects.js owner permit, o.playUntilOf); the hand ban is the restriction's (read/restriction.js cast_ban hand)
  if (from === 'exile' && who === 'each_player' && !w.trim() && /\beach player exiles the top seven cards of their library\. until your next turn, players may play cards they exiled this way, and they can'?t play cards from their hand\b/.test(lc(at))) { rd.form = 'permit'; rd.owner = true; rd.verb = 'play'; rd.dur = 'until_next_turn'; rd.yours = true; return; }
  // e2 (Curse of Hospitality): "Whenever a creature deals combat damage to enchanted player, that player exiles the top card of
  // their library. Until end of turn, that creature's controller may play that card and they may spend mana as though it were
  // mana of any color to cast that spell": the permission is the damaging creature's controller's (rd.holder 'evt_ctl':
  // effects.js gives it in that player's game, through a stand-in when the card is another player's)
  if (from === 'exile' && a && a.trigger && a.trigger.event === 'deal_combat_damage' && /^until end of turn, that creature's controller may play that card(?: and they may spend mana as though it were mana of any colou?r to cast that spell)?$/.test(w)) {
    rd.form = 'permit'; rd.verb = 'play'; rd.dur = 'turn'; rd.free = false; rd.anyMana = /\bspend mana as though\b/.test(w); rd.holder = 'evt_ctl'; return; }
  // e2 (Zoyowa's Justice): "The owner of target … shuffles it into their library. Then that player discovers X, where X is its mana
  // value": the owner discovers (effects.js runList discover in that player's game), X the shuffled card's mana value
  if (/^then that player discovers x, where x is its mana value$/.test(w) && a && (a.effects || []).some(x => x && x.op === 'tuck' && /^the owner of target [^.]+ shuffles it into their library$/i.test(String(x.text || '').trim().replace(/\.$/, '')))) { rd.form = 'by'; rd.by = 'discover'; rd.n = 'x'; rd.nOf = 'tucked_mv'; rd.who = 'tucked_owner'; return; }
  // c5c34c (Swindler's Scheme): "… counter that spell and that opponent may cast the revealed card without paying its mana cost": the
  // card revealed from your library, cast free now by the opponent whose spell set it off (effects.js 'scheme_cast', a stand-in)
  if (/^that opponent may cast the revealed card without paying its mana cost$/.test(w) && a && /^whenever an opponent casts a spell from their hand, you may reveal the top card of your library\. if it shares a card type with that spell, counter that spell and that opponent may cast the revealed card without paying its mana cost\.?$/.test(String(a.text || '').toLowerCase().replace(/\s+/g, ' ').trim())) { rd.form = 'scheme_cast'; rd.free = true; return; }
  if (/^that opponent may cast the exiled card without paying its mana cost$/.test(w) && a && require('./exile').ALLURE.test(String(a.text || '').toLowerCase().replace(/\s+/g, ' ').trim())) { rd.form = 'allure_cast'; rd.free = true; return; }   // T326 (Allure of the Unknown: read/exile.js 'allure')
  // T326 (Invasion of Alara): "exile cards … until you exile two nonland cards with mana value 4 or less. You may cast one of those two
  // cards without paying its mana cost.": one of the two the exile stopped on (rd.fromHits: effects.js castNow, ctx.untilHits)
  if (from === 'exile' && /^you may cast one of those two cards without paying its mana cost$/.test(w) && /\bexile cards from the top of your library until you exile two [^.]*cards\b/.test(lc(at))) {
    rd.form = 'cast_now'; rd.pool = 'last'; rd.free = true; rd.verb = 'cast'; rd.max = 1; rd.fromHits = true; return; }
  // c5c34c (Audacious Swap): "The owner of target nonenchantment permanent shuffles it into their library, then exiles the top card of
  // their library. If it's a land card, they put it onto the battlefield. Otherwise, they may cast it without paying its mana cost.": the
  // owner casts the card their exile took (effects.js castNow byOwner, as Transforming Flourish)
  if (who === 'owner' && from === 'exile' && /^they may cast it without paying its mana cost$/.test(w) && SWAP_TOP.test(lc((a && a.text) || (def && def.text) || '')))
    { rd.form = 'cast_now'; rd.pool = 'last'; rd.free = true; rd.verb = 'cast'; rd.one = true; rd.byOwner = true; return; }
  // T326 (Transforming Flourish): "… its controller exiles cards from the top of their library until they exile a nonland card, then they
  // may cast that card without paying its mana cost": the player who exiled it casts it (rd.byOwner: effects.js castNow, the card's owner)
  if (who === 'controller' && from === 'exile' && /^then they may cast that card without paying its mana cost$/.test(w) && /\bits controller exiles cards from the top of their library until they exile a nonland card, then they may cast that card without paying its mana cost\b/.test(lc(at))) {
    rd.form = 'cast_now'; rd.pool = 'last'; rd.free = true; rd.verb = 'cast'; rd.one = true; rd.byOwner = true; return; }
  // trip3 (Knowledge Pool): "Whenever a player casts a spell from their hand, that player exiles it. If the player does, they may cast a
  // spell from among other cards exiled with this artifact without paying its mana cost.": that player (effects.js castNow pool 'xw_evt':
  // ctx.evtCaster), one of the cards exiled with it from any player's exile but the one just exiled, free
  if (/^they may cast a spell from among other cards exiled with (?:this artifact|~) without paying its mana cost$/.test(w) && /^whenever a player casts a spell from their hand, that player exiles it\. if the player does, they may cast\b/.test(lc(at)))
    { rd.form = 'cast_now'; rd.pool = 'xw_evt'; rd.free = true; rd.verb = 'cast'; rd.max = 1; rd.who = 'you'; return; }
  // T326 (Urabrask, Heretic Praetor): "…, the next time they would draw a card this turn, instead they exile the top card of their library.
  // They may play it this turn.": the drawing player's own permission, run in their seat as "you" (effects.js next_draw_they)
  if (from === 'exile' && /^they may play it this turn$/.test(w) && /\bthe next time they would draw a card this turn, instead they exile the top card of their library\. they may play it this turn\b/.test(lc(at))) { rd.form = 'by'; rd.by = 'next_draw_they'; return; }
  // trip3 (Word of Command): the whole ability but its look (cards.js wordCmdRefile): the caster chooses a card from the looked-at hand;
  // the player plays it if able, with their lands' mana only, the caster making their choices while it is cast and while it resolves
  // (effects.js word_cmd, Game#wordCommand)
  if (from === 'hand' && /^the player plays that card if able$/.test(w) && WORD_CMD.test(lc(at).trim())) { rd.form = 'word_cmd'; rd.verb = 'play'; return; }
  // T326 (Cmdr. Troi, Outgoing Empath): "Target opponent whose turn it is may cast a spell from their hand without paying its mana cost. If
  // they do, you copy that spell. You may choose new targets for the copy.": the active opponent (Game#activatable: only on an opponent's
  // turn) casts one if they choose; you copy it (effects.js 'opp_turn_free': the data has no effect of its own for the copy)
  if (from === 'hand' && /^target opponent whose turn it is may cast a spell from their hand without paying its mana cost$/.test(w) && /\. if they do, you copy that spell\. you may choose new targets for the copy\b/.test(lc(at))) { rd.form = 'opp_turn_free'; rd.copy = true; return; }
  // t326 (Kuroki, Thief of Talents): "target opponent may draw four cards. If they do, look at that player's hand and you may cast a spell from
  // their hand without paying its mana cost.": one spell of the target opponent's hand, cast by you free (effects.js 'opp_hand_free': the
  // card through a stand-in, Game#borrow)
  if (from === 'hand' && /^you may cast a spell from their hand without paying its mana cost$/.test(w) && /\btarget opponent may draw [a-z]+ cards?\. if they do, look at that player'?s hand and you may cast a spell from their hand without paying its mana cost\b/.test(lc(at))) { rd.form = 'opp_hand_free'; return; }
  // c5c34c (Fold into Aether): "Counter target spell. If that spell is countered this way, its controller may put a creature card from
  // their hand onto the battlefield.": the countered spell's controller (effects.js runList each_put_hand, ctx.countered.g)
  if (from === 'hand' && to === 'battlefield' && /^its controller may put an? [a-z]+ card from their hand onto the battlefield$/.test(w) && /^counter target spell\. if that spell is countered this way, its controller may put an? [a-z]+ card from their hand onto the battlefield\.?$/.test(lc(at).trim())) { rd.form = 'each_put_hand'; rd.countered = true; return; }
  // c5c34c (Dubious Challenge): "… exile up to two creature cards from among them, then shuffle. Target opponent may choose one of the
  // exiled cards and put it onto the battlefield under their control. Put the rest onto the battlefield under your control.": the target
  // opponent's pick (effects.js 'opp_pick_exiled'), then the rest under yours ('rest_exiled_bf')
  if (from === 'exile' && to === 'battlefield' && /\bexile up to two creature cards from among them, then shuffle\. target opponent may choose one of the exiled cards and put it onto the battlefield under their control\. put the rest onto the battlefield under your control\.?$/.test(lc(at).trim())) {
    if (/^target opponent may choose one of the exiled cards and put it onto the battlefield under their control$/.test(w) && who === 'target_opponent') { rd.form = 'opp_pick_exiled'; return; }
    if (/^put the rest onto the battlefield under your control$/.test(w)) { rd.form = 'rest_exiled_bf'; return; } }
  // c5c34c (Game Preserve): "each player reveals the top card of their library. If all cards revealed this way are creature cards, put
  // those cards onto the battlefield under their owners' control.": the top cards just shown, all or none (effects.js 'all_top_creatures';
  // the condition is its own)
  if (from === 'library' && to === 'battlefield' && who === 'each_player' && /^put those cards onto the battlefield under their owners'? control$/.test(w) && e.condition && /^if all cards revealed this way are creature cards$/i.test(String(e.condition.text || '').trim()) && /\beach player reveals the top card of their library\. if all cards revealed this way are creature cards, put those cards onto the battlefield under their owners'? control\.?$/.test(lc(at).trim())) { rd.form = 'all_top_creatures'; rd.condRead = true; return; }
  // mix25 (Mohiam, Imperial Truthsayer): "exile the top card of two target players' libraries. For each nonland card exiled this way, its
  // owner loses life … and it becomes plotted": each nonland card just exiled is plotted for its owner (Game#plot, 702.170; effects.js
  // play_from_zone 'plotted')
  if (from === 'exile' && who === 'owner' && /^it becomes plotted(?:; its owner may cast it as a sorcery on a later turn without paying its mana cost)?$/.test(lc(w || '').trim()) && /^nonland cards? exiled this way$/.test(lc(f.text || ''))) { rd.form = 'plotted'; return; }
  if (who && !['you', 'any'].includes(who) && !(who === 'target_player' && /^you\b/.test(w))) { rd.form = 'unread'; rd.unread = 'another player plays: ' + w; return; }
  // ── the command zone ──
  if (from === 'command' && f.or_self) { rd.form = 'self_command'; return; }
  // T178: "if this card is exiled, put it onto the battlefield [tapped and] attacking" (Senu): the trigger's own card, from exile
  // T3 (Torrent Elemental): "{3}{B/G}{B/G}: Put this card from exile onto the battlefield tapped.": an ability that works from exile
  // (read/activated.js zone 'exile'), its own card
  // trip3 (Rona, Tolarian Obliterator): "… exiles a card from their hand at random. If it's a land card, you may put it onto the
  // battlefield under your control.": that card (effects.js put pool 'last_exiled'; the branch's condition is its own)
  if (from === 'exile' && to === 'battlefield' && /^you may put it onto the battlefield under your control$/.test(w) && /\bexiles a card from their hand at random\. if it'?s a land card, you may put it onto the battlefield under your control\b/.test(at)) { rd.form = 'put'; rd.pool = 'last_exiled'; rd.may = true; return; }
  if (from === 'exile' && (!a || a.kind === 'activated')) { const m = /^put this card from exile onto the battlefield( tapped)?$/.exec(w); if (m) { rd.form = 'put'; rd.pool = 'self_exile'; rd.tapped = !!m[1]; return; } }
  if (from === 'exile' && f.or_self && a && a.kind === 'triggered' && /^put (?:it|this card) onto the battlefield( tapped)?(?: and)?( attacking)?$/.test(w) && /\bif this card is (?:exiled|in exile)\b/.test(at)) { const m = /^put (?:it|this card) onto the battlefield( tapped)?(?: and)?( attacking)?$/.exec(w); rd.form = 'put'; rd.pool = 'self_exile'; rd.tapped = !!m[1]; if (m[2]) rd.attacking = 'src'; return; }
  if (/\bcommander\b/.test(w) && /from the command zone/.test(w)) { rd.form = 'commander'; rd.put = /onto the battlefield/.test(w); rd.haste = /\bhaste\b/.test(at); rd.backEnd = /return it to the command zone/.test(at); return; }
  // ── cast now, paid, chosen as the ability goes on the stack (Conduit of Worlds) ──
  if (from === 'graveyard' && CHOOSE_GY_CAST.test(at)) { rd.form = 'gy_choose_cast'; rd.permOnly = /\bnonland permanent card\b/.test(at); return; }
  if (/^you may play (?:an?|one|two|three|\d+) additional lands? this turn\.?$/.test(w)) { rd.form = 'extra_land'; const m = /play (an?|one|two|three|\d+) additional/.exec(w); rd.n = num(m[1]) || 1; return; }
  if (/^you may play x additional lands this turn\.?$/.test(w)) { rd.form = 'extra_land'; rd.n = 'x'; return; }   // T36 (Nahiri's Lithoforming): the spell's X
  // ── manifest / cloak ──
  // P47: the data's spelled-out manifest / cloak reminder (Soul Summons, Whisperwood Elemental): "put the top card of your
  // library onto the battlefield face down as a 2/2 creature [with ward {2}]. Turn it face up any time for its mana cost …"
  { const sp = /^put the top (card|two cards) of your library onto the battlefield face down as a 2\/2 creature( with ward \{2\})?(?:\.|$)/.exec(w);
    if (sp && (!to || to === 'battlefield')) { rd.form = 'manifest'; rd.cloak = !!sp[2]; rd.dread = false; rd.fromHand = false; rd.two = sp[1] === 'two cards'; return; } }
  { const mt = /\b(manifest dread|manifests?|cloaks?)\b/.exec(lc(e.keyword) + ' ' + w);
    if (mt && (!to || to === 'battlefield')) { rd.form = 'manifest'; rd.cloak = /^cloak/.test(mt[1]); rd.dread = /dread/.test(mt[1]); rd.fromHand = from === 'hand'; rd.two = /\btop two\b/.test(w);
      // T326 day B (Etrata, Deadly Fugitive): "… deals combat damage to an opponent, cloak the top card of that player's library": the
      // damaged player's card (manifestOf rd.oppLib), cloaked under your control
      if (rd.cloak && /\bcloak the top card of that player'?s library\b/.test(at)) rd.oppLib = true;
      // D4f (Stay Hidden, Stay Silent: the data files "then manifest dread" three times, once from its reminder): a manifest dread
      // effect past the number of times the ability's own words say it is the same one (effects.js manifestOf rd.dup)
      if (rd.dread && a && Array.isArray(a.effects)) { const isDr = x => x && x.op === 'play_from_zone' && /\bmanifest dread\b/.test(lc(x.keyword || '') + ' ' + lc(x.text || ''));
        const plain = lc(a.text || '').replace(/\([^)]*\)/g, ''), said = (plain.match(/\bmanifests? dread\b/g) || []).length + (plain.match(/\bmanifests? dread twice\b/g) || []).length + 2 * (plain.match(/\bmanifests? dread three times\b/g) || []).length,   // ("manifest dread twice": They Came from the Pipes)
        idx = a.effects.filter(isDr).indexOf(e);
        if (said > 0 && idx >= said) rd.dup = true; }
      // e2 (Ghastly Conscription): "Exile all creature cards from target player's graveyard in a face-down pile, shuffle that pile,
      // then manifest those cards.": the cards the exile before it moved (effects.js manifestOf rd.those)
      if (/^manifest those cards$/.test(w) && /\bexile all [a-z ]*cards from (?:target player'?s|your) graveyard in a face-down pile, shuffle that pile, then manifest those cards\b/.test(lc(at))) rd.those = true;
      return; } }
  // ── puts ──
  { const lm = /\b(?:you may )?put a land card from your (hand or graveyard|graveyard or hand|hand|graveyard) onto the battlefield( tapped)?\b/.exec(w);
    if (lm && (!from || from === 'hand' || from === 'graveyard') && (!to || to === 'battlefield')) { rd.form = 'put'; rd.pool = 'land_hand_gy'; rd.zones = /hand/.test(lm[1]) && /graveyard/.test(lm[1]) ? ['graveyard', 'hand'] : [lm[1]]; rd.tapped = !!lm[2]; rd.may = /\bmay\b/.test(w); return; } }
  // T301: "You may put an Aura or Equipment card from your hand or graveyard onto the battlefield" (Vault 101: Birthday Party): one
  // card of those kinds (types / subtypes) from either zone (an Aura enters attached as 303.4f says: Game#_entered)
  { const lm = /^(?:then )?(?:you may )?put an? ((?:[a-z]+)(?: or [a-z]+)*) card from your (hand or graveyard|graveyard or hand) onto the battlefield( tapped)?$/.exec(w);
    const KIND = ['artifact', 'creature', 'enchantment', 'planeswalker', 'aura', 'equipment', 'vehicle', 'battle'];
    const ks = lm ? lm[1].split(' or ') : null;
    if (lm && ks.every(k => KIND.includes(k)) && !(ks.length === 1 && ks[0] === 'land') && (!from || from === 'hand' || from === 'graveyard') && (!to || to === 'battlefield')) { rd.form = 'put'; rd.pool = 'land_hand_gy'; rd.kinds = ks; rd.zones = ['graveyard', 'hand']; rd.tapped = !!lm[3]; rd.may = /\bmay\b/.test(w); return; } }
  // T3: "Put up to X land cards from your hand and/or graveyard onto the battlefield tapped" (Worldsoul's Rage): up to that many,
  // from either zone or both, at once (rd.n a number or 'x', the X paid)
  { const lm = /^(?:then )?(?:you may )?put up to (x|two|three|four|five) land cards from your (hand and\/or graveyard|graveyard and\/or hand) onto the battlefield( tapped)?$/.exec(w);
    if (lm && (!from || from === 'hand' || from === 'graveyard') && (!to || to === 'battlefield')) { rd.form = 'put'; rd.pool = 'land_hand_gy'; rd.zones = ['graveyard', 'hand']; rd.tapped = !!lm[3]; rd.upTo = true; rd.n = lm[1] === 'x' ? 'x' : num(lm[1]); return; } }
  if (from === 'exile' && to === 'battlefield' && /^then return (?:that card|it|them|those cards) to the battlefield\b/.test(w)) { rd.form = 'return'; return; }
  // e2 (Cryptic Gateway): "Tap two untapped creatures you control: You may put a creature card from your hand that shares a creature
  // type with each creature tapped this way onto the battlefield": the hand put, of a card sharing a type with each one the cost tapped
  if (from === 'hand' && to === 'battlefield' && a && a.kind === 'activated' && /^tap (?:two|three|\w+) untapped creatures you control:/.test(at)
    && /^you may put a creature card from your hand that shares a creature type with each creature tapped this way onto the battlefield$/.test(w)) {
    rd.form = 'put'; rd.pool = 'hand'; rd.k = 1; rd.upTo = true; rd.sharesTapped = true; rd.condRead = true; return; }
  // T326: "Whenever Zara attacks, look at defending player's hand. You may put a creature card from it onto the battlefield under
  // your control tapped and attacking that player or a planeswalker they control." (Zara, Renegade Recruiter): from THAT
  // player's hand (effects.js pool 'defending_hand': ctx.evt.opp), not yours
  if (from === 'hand' && to === 'battlefield' && a && a.trigger && a.trigger.event === 'attack' && /\blook at defending player's hand\b/.test(at)
    && /^(?:you may )?put a creature card from it onto the battlefield under your control tapped and attacking that player(?: or a planeswalker they control)?$/.test(w)) {
    rd.form = 'put'; rd.pool = 'defending_hand'; rd.tapped = true; rd.attacking = 'src'; rd.k = 1; rd.upTo = true; return;
  }
  if (from === 'hand' && to === 'battlefield') {
    const upTo = /\bup to (two|three|four|five|seven|\d+)\b/.exec(w);
    rd.form = 'put'; rd.pool = 'hand'; rd.anyNum = /\bany number of\b/.test(w); rd.k = upTo ? (num(upTo[1]) || ({ seven: 7 })[upTo[1]]) : 1; rd.upTo = !!upTo;
    // v302 game 4 (Yuna's Decision: "you may put a creature card and/or a land card from your hand onto the battlefield", only the land
    // put): up to one card of each kind (rd.slots, as Eivor's from among them)
    { const so = /^(?:you may )?put an? ([a-z]+) card and\/or an? ([a-z]+) card from your hand onto the battlefield( tapped)?$/.exec(w); if (so && so[1] !== so[2]) { rd.slots = [so[1], so[2]]; rd.k = 2; rd.upTo = true; } }
    // T326: "put that card onto the battlefield instead of putting it into your hand" (Celestial Reunion): the card the search before
    // it put into the hand (ctx.last), not one chosen from the hand (effects.js play_from_zone thatCard)
    if (/^put that card onto the battlefield instead of putting it into your hand$/.test(w)) rd.thatCard = true;
    rd.tapped = /\btapped\b/.test(w) || /onto the battlefield tapped/.test(at);
    // "You may put a permanent card from your hand onto the battlefield for each free vote" (Selvala's Stampede): one per such vote
    // (read/amount.js 'votes'; effects.js runVote ctx.votes), each one a may
    { const fv = !upTo && /^(?:you may )?put an? [a-z ]+? card from your hand onto the battlefield (?:tapped )?(for each [a-z][a-z' -]*? votes?)$/.exec(w); if (fv) { rd.kWords = fv[1]; rd.upTo = true; } }
    // T165: "... onto the battlefield tapped and attacking [that opponent]" (Kaalia of the Vast): it joins the combat (508.4)
    if (/\bonto the battlefield tapped and attacking\b/.test(w)) rd.attacking = 'src';
    // picard (Nick Fury, Spymaster): "… from your hand onto the battlefield. It enters tapped and attacking": the same (508.4)
    else if (/\bfrom your hand onto the battlefield\. it enters tapped and attacking\b/.test(w)) { rd.attacking = 'src'; rd.tapped = true; }
    // T326: "… put a creature card from your hand onto the battlefield. If that card is an enchantment card, it enters tapped and
    // attacking." (Summoner's Grimoire): only a card of that type joins the combat (the restriction's words are this put's)
    { const ai = !rd.attacking && /\bif that card is an? (artifact|creature|enchantment|land|legendary) card, it enters tapped and attacking\b/.exec(at); if (ai) rd.attackIf = ai[1]; }
    // P15d: "{4}: Put this card from your hand onto the battlefield" (Talon Gates of Madara): the source itself (pool self_hand)
    if (/^(?:\{[^}]*\}: )?put this card from your hand onto the battlefield\.?$/.test(w || at) && f.or_self && a && a.kind === 'activated') { rd.pool = 'self_hand'; return; }
    if (/\b(?:each player|each opponent|who received)\b/.test(w)) { rd.form = 'unread'; rd.unread = 'each player puts: ' + w; }
    else if (/\bthis card\b/.test(w + ' ' + at) && !/\bcard from your hand\b/.test(w)) { rd.form = 'unread'; rd.unread = 'this card from hand: ' + (w || at); }
    return;
  }
  // T20: "If you don't put the card onto the battlefield, put it into your hand" (Scholar of New Horizons): the searched /
  // revealed card still in the library goes to its owner's hand (the branch's "if you don't" is the step before's: ctx.prevDid)
  // (T225: the data may keep the words "put it into your hand" on it: Parcelbeast)
  if (from === 'library' && to === 'hand' && (!w || /^put (?:it|that card) into your hand$/.test(w)) && /\bif you don'?t put (?:the|that) card onto the battlefield, put it into your hand\b/.test(at)) { rd.form = 'put'; rd.pool = 'revealed_hand'; return; }
  // T326: "If a planeswalker card is revealed this way, put it into your hand" (Urza Assembles the Titans), "… If its mana value is
  // …, put it onto the battlefield. Otherwise, put it into your hand." after a reveal-until (Part in Friendship): the one card the
  // reveal showed / found, still in the library (the branch's condition is its own)
  if (from === 'library' && to === 'hand' && /^put it into your hand$/.test(w) && a && (a.effects || []).some(x => x && x.op === 'reveal')
    && /\b(?:if an? [a-z ]+ card is revealed this way|otherwise|if it'?s an? [a-z ]+ card), put it into your hand\b/.test(at)) { rd.form = 'put'; rd.pool = 'revealed_it_hand'; return; }   // (T326 Garruk, Savage Herald: "If it's a creature card, put it into your hand")
  if (from === 'library' && to === 'battlefield') {
    rd.form = 'put'; rd.pool = 'revealed'; rd.tapped = /\bonto the battlefield tapped\b/.test(w);
    // e2 (Elspeth Resplendent: "… from among them onto the battlefield with a shield counter on it"): it enters with it (122.6); the
    // data's put_counter under this put is this put's (rdBy)
    { const wc = /\bonto the battlefield(?: tapped)? with (an?|one|two|three|\d+) (\+1\/\+1|[a-z]+) counters? on it$/.exec(w);
      if (wc && num(wc[1])) { rd.withCounters = { [wc[2]]: num(wc[1]) }; for (const x of listOf(e.sub, [])) if (x && x.op === 'put_counter') x.rdBy = 'play_from_zone'; } }
    // T326 (Isolated Watchtower: "If a basic land card is revealed this way, put it onto the battlefield tapped", the data's words
    // being only its object, "basic land card, put onto the battlefield tapped"): the kind is the object's words before the comma
    { const ft = /^((?:basic |nonbasic )?(?:land|creature|artifact|enchantment|permanent) card), put onto the battlefield( tapped)?$/.exec(lc(f.text || '').trim());
      if (!w && ft && new RegExp('\\bput it onto the battlefield' + (ft[2] ? ' tapped' : '') + '\\b').test(at)) { rd.fText = ft[1]; rd.tapped = !!ft[2]; } }
    // T326: "Put up to two noncreature artifact cards with total mana value less than or equal to the sacrificed artifact's mana value
    // from among them onto the battlefield" (Smelting Vat): up to N of the kind, their mana values summed within the sacrificed
    // permanent's (the activation's cost: ctx.sacrificed / src.sacrificedFor); the cap is the data's condition (read here)
    { const tm = /^put up to (one|two|three) ((?:non[a-z]+ )?(?:artifact|creature|enchantment|land|permanent)) cards with total mana value less than or equal to the sacrificed (?:artifact|creature|permanent)'?s mana value from among them onto the battlefield( tapped)?$/.exec(w);
      if (tm) { rd.fText = tm[2] + ' card'; rd.upToN = { one: 1, two: 2, three: 3 }[tm[1]]; rd.totalMvCap = 'sacrificed'; rd.tapped = !!tm[3]; rd.condRead = true; return; } }
    rd.hits = /^put (?:those (?:creature |land |artifact |permanent )?cards|them) onto the battlefield\b/.test(w);   // (tw: "those creature cards", Dack Fayden, Helping Hand)
    if (/^(?:then )?put any number of (?:those|them|the revealed)\b/.test(w)) rd.anyNum = true;   // T217: "Put any number of those permanent cards onto the battlefield" (Aurora Awakener): chosen, not all
    rd.shuffleRest = rd.hits && /, then shuffle(?: the rest of the revealed cards into your library)?$/.test(w) || undefined;   // T97 (Kindred Summons)   // (tw, Dack Fayden, Helping Hand: ", then shuffle")
    rd.that = /^(?:you may )?put that card onto the battlefield\b/.test(w);   // T20: the one card a reveal-until found (Songbirds' Blessing)
    // T326 (lock hole, Part in Friendship: "reveal cards … until you reveal a creature card. If its mana value is …, put it onto the
    // battlefield"): "put it" after a reveal-until is that one card too (before: every revealed permanent, lands and all)
    if (!rd.that && /^(?:you may )?put it onto the battlefield\b/.test(w) && /\buntil you reveal an? [a-z ,-]+ card\b/.test(at)) rd.that = true;
    rd.oneAmong = /\b(?:you may (?:reveal|put) )?(?:a|an|one|up to one) [a-z\-, ]*?card\b[^.]*\bfrom among them\b/.test(w);
    // T326 (Commander Spock: "If it's a land card, you may put it onto the battlefield tapped", the data's words without the "you may"):
    // the put is asked (effects.js rd.mayPut)
    if (/^put it onto the battlefield(?: tapped)?$/.test(w) && (re => re.test(at) || (a && a.kind === 'triggered' && /\bor attacks\b/.test(at) && re.test(lc(def && def.text))))(new RegExp("\\bif it'?s a land card, you may " + w + '\\b'))) rd.mayPut = true;
    return;
  }
  // T214: "you may cast a legendary spell from your hand, from your graveyard, or from among cards you own in exile without paying
  // its mana cost" (Kaya the Inexorable's emblem): one card of that kind from those zones, now, free (effects.js pool 'zones_free')
  { const kz = /^you may cast an? (legendary|[a-z]+) spell from your hand, from your graveyard, or from among cards you own in exile without paying its mana cost$/.exec(w);
    if (kz && (kz[1] === 'legendary' || ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker'].includes(kz[1]))) { rd.form = 'cast_now'; rd.pool = 'zones_free'; rd.zones = ['hand', 'graveyard', 'exile']; rd.kind = kz[1]; rd.max = 1; rd.free = true; return; } }
  // T203: "you may cast an artifact spell from your hand or graveyard by paying life equal to its mana value rather than paying
  // its mana cost" (Anrakyr the Traveller): one card of that type from those zones, now (608.2g), paid with life (119.4)
  { const lp = /^you may cast an? ([a-z]+(?: or [a-z]+)?) spell from your (hand or graveyard|graveyard or hand|hand|graveyard) by paying life equal to its mana value rather than paying its mana cost$/.exec(w);
    const TY = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'];
    if (lp && (from === 'hand' || from === 'graveyard') && lp[1].split(' or ').every(x => TY.includes(x))) {
      rd.form = 'cast_now'; rd.pool = 'zones'; rd.zones = lp[2].split(' or '); rd.types = lp[1].split(' or '); rd.max = 1; rd.free = true; rd.altPay = 'life'; return; } }
  // ── cast now from hand / from the cards looked at ──
  // P15d: "You may cast any number of spells from your hand without paying their mana costs" (Aetherflux Conduit)
  // T99: the data's own words without the "you may" the ability's sentence has (The Great Synthesis III): the same permission
  if (from === 'hand' && (to === 'stack' || !to) && (/^you may cast any number of spells from your hand without paying their mana costs$/.test(w) || (/^cast any number of spells from your hand without paying their mana costs$/.test(w) && /(?:^|[.—]\s*)you may cast any number of spells from your hand without paying their mana costs\./.test(at)))) { rd.form = 'cast_now'; rd.pool = 'hand'; rd.free = true; rd.max = Infinity; return; }
  // T301: a trigger the card hears from the graveyard, "... you may cast this creature from your graveyard" (Sproutback Trudge):
  // the card itself, now (608.2g), paying its cost, only while it is still in the graveyard
  if (from === 'graveyard' && !rd.free && a && a.kind === 'triggered' && /^you may cast this (?:creature|card) from your graveyard$/.test(w)) { rd.form = 'cast_now'; rd.pool = 'self_gy'; rd.max = 1; return; }
  // P15d: "Whenever you discard a nonland card, you may cast it from your graveyard" (Oskar): that card, now, for its cost
  if (from === 'graveyard' && /^you may cast it from your graveyard$/.test(w) && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'discard') { rd.form = 'cast_now'; rd.pool = 'evt_gy'; rd.max = 1; rd.free = false; return; }
  // T326 (The Face of Boe): "{T}: You may cast a spell with suspend from your hand. If you do, pay its suspend cost rather than its mana
  // cost.": a card of your hand that has suspend, now, for the mana of its suspend line (effects.js castNow 'hand_suspend', altPayCast)
  if (from === 'hand' && a && a.kind === 'activated' && /^you may cast a spell with suspend from your hand$/.test(w) && /\. if you do, pay its suspend cost rather than its mana cost\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'hand_suspend'; rd.free = true; rd.max = 1; rd.altPay = 'mana'; return; }
  if (from === 'hand' && (to === 'stack' || !to) && /from your hand(?: with mana value [a-z0-9 ]+?)? without paying its mana cost/.test(w || at)) {
    rd.form = 'cast_now'; rd.pool = 'hand'; rd.free = true; rd.max = 1; rd.nc = /\bnoncreature spell\b/.test(w || at);
    const mv = /with mana value (\d+) or less/.exec(w); if (mv) rd.mvMax = +mv[1];
    // P15b: "with mana value X or less" (X of this spell: Electrodominance), "less than or equal to that damage" (the damage
    // the trigger's event dealt: Buster Sword, Glamdring); any other amount is unread
    if (/^(?:then )?you may cast an? [a-z ]*?spell (?:from your hand )?with mana value x or less (?:from your hand )?without paying its mana cost$/.test(w)) rd.mvCap = 'x';
    else if (/^(?:then )?you may cast an? [a-z ]*?spell (?:from your hand )?with mana value less than or equal to that damage (?:from your hand )?without paying its mana cost$/.test(w)) rd.mvCap = 'damage';
    // the data's condition that only restates the cap ("a spell with mana value X or less") is read here
    if (rd.mvCap && e.condition && /^an? [a-z ]*?spell with mana value (?:x or less|less than or equal to that damage)$/.test(lc(e.condition.text))) rd.condRead = true;
    if (!rd.mvCap) { const am = mvAmt(/^(?:then )?you may cast an? [a-z ]*?spell (?:from your hand )?with mana value less than or equal to (.+?) (?:from your hand )?without paying its mana cost$/.exec(w), def); if (am) { rd.mvCap = 'amt'; rd.mvAmt = am; } }   // T214 (Lady Octopus)
    // e2 (Arcane Endeavor: "Roll two d8 and choose one result. Draw cards equal to that result. Then you may cast an instant or
    // sorcery spell with mana value less than or equal to the other result …"): the cap is the roll not chosen (filter.js endeavor)
    { const ed = /^roll two d(\d+) and choose one result\. /.exec(lc((a && a.text) || ''));
      if (!rd.mvCap && ed && /^(?:then )?you may cast an? [a-z ]*?spell (?:from your hand )?with mana value less than or equal to the other result (?:from your hand )?without paying its mana cost$/.test(w)) {
        rd.mvCap = 'endeavor'; rd.mvSides = +ed[1];
        if (e.condition && /^an? [a-z ]*?spell with mana value less than or equal to the other result$/.test(lc(e.condition.text))) rd.condRead = true; } }
    // T326: "then you may cast an instant or sorcery spell with mana value equal to the number of charge counters on this
    // artifact from your hand without paying its mana cost" (Brain in a Jar): exactly that amount (`mvEq`); the data's
    // condition only restates it
    if (!rd.mvCap) { const am = mvAmt(/^(?:then )?you may cast an? [a-z ]*?spell with mana value equal to (.+?) from your hand without paying its mana cost$/.exec(w), def); if (am) { rd.mvCap = 'amt'; rd.mvAmt = am; rd.mvEq = true; const ct = e.condition ? lc(e.condition.text).trim() : ''; if (/^mana value equal to /.test(ct) && w.includes(ct)) rd.condRead = true; } }
    // T301: "... with mana value X or less from your hand without paying its mana cost, where X is <amount>" (Epistolary Librarian)
    if (!rd.mvCap) { const am = mvAmt(/^(?:then )?you may cast an? [a-z ]*?spell (?:from your hand )?with mana value x or less (?:from your hand )?without paying its mana cost, where x is (.+)$/.exec(w), def); if (am) { rd.mvCap = 'amt'; rd.mvAmt = am; } }
    // T326: the same with "where X is …" left in the ability's sentence and "you may" in the branch above it (Gandalf, Party
    // Guest: "… where X is twice the number of legendary Wizards you control")
    if (!rd.mvCap && /^(?:then )?(?:you may )?cast an? [a-z ]*?spell (?:from your hand )?with mana value x or less (?:from your hand )?without paying its mana cost$/.test(w) && at.includes(w)) {
      const am = mvAmt(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ', where x is ([^.]+)\\.?$').exec(at.replace(/\.$/, '')), def); if (am) { rd.mvCap = 'amt'; rd.mvAmt = am; } }
    // T249 (Press the Enemy: "Return target spell or nonland permanent … to its owner's hand. You may cast an instant or sorcery
    // spell with equal or lesser mana value from your hand without paying its mana cost"): capped at the mana value of what the
    // step before returned (ctx.last); the data's condition restates the cap
    if (!rd.mvCap && /^(?:then )?you may cast an? [a-z ]*?spell with equal or lesser mana value from your hand without paying its mana cost$/.test(w)) {
      rd.mvCap = 'last_mv'; if (e.condition && /^with equal or lesser mana value$/.test(lc(e.condition.text).trim())) rd.condRead = true; }
    // T288: "Whenever you cast your first instant or sorcery spell each turn, you may cast a spell with lesser mana value that
    // shares a card type with it from your hand without paying its mana cost" (Baral and Kari Zev): below the cast spell's mana
    // value, sharing one of its card types (the data's mv_cmp "< 0" is a placeholder; before, nothing ever fit)
    if (!rd.mvCap && /^(?:then )?you may cast an? spell with lesser mana value that shares a card type with it from your hand without paying its mana cost$/.test(w) && a && a.trigger && a.trigger.event === 'cast_spell') { rd.mvCap = 'evt_lt'; rd.shareEvt = true; }
    if (!rd.mvCap && /mana value (?:x|less than or equal to)/.test(w)) { rd.form = 'unread'; rd.unread = 'cast from hand, mana value cap: ' + w; }
    return;
  }
  // P15d: "reveal the top X cards …, where X is that spell's mana value. You may cast a spell with mana value X or less from
  // among cards revealed this way without paying its mana cost" (Sunbird's Invocation): pool seen, capped at the cast spell's
  if (from === 'library' && rd.free && /^you may cast an? spell with mana value x or less from among cards revealed this way without paying its mana cost$/.test(w) && /where x is that spell'?s mana value/.test(at)) {
    rd.form = 'cast_now'; rd.pool = 'seen'; rd.max = 1; rd.mvCap = 'evt_mv'; return; }
  // T174: "Whenever an opponent casts a spell, you may reveal the top card of your library. If you do, you may cast that card
  // without paying its mana cost if the two spells have the same mana value" (Powerbalance): the card revealed, only at exactly
  // the cast spell's mana value (rd.mvEq; the data's condition restates it)
  if (from === 'library' && rd.free && /^you may cast (?:that card|it) without paying its mana cost if the two spells have the same mana value$/.test(w) && /\breveal the top card of your library\b/.test(at) && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'cast_spell') {
    rd.form = 'cast_now'; rd.pool = 'seen'; rd.max = 1; rd.mvCap = 'evt_mv'; rd.mvEq = true; if (e.condition && /^if the two spells have the same mana value$/.test(lc(e.condition.text))) rd.condRead = true; return; }
  // T326 (Talent of the Telepath's spell mastery: "If there are two or more instant and/or sorcery cards in your graveyard, you may
  // cast up to two instant and/or sorcery spells from among the revealed cards instead of one"): read with the cast it widens
  // (rd.moreIf / moreN on that one); this sentence and its branch are claimed (rdBy: the "instead" is not a replacement of the
  // step just before it)
  if (from === 'library' && rd.free && /^you may cast up to two instant and\/or sorcery spells from among the revealed cards instead of one$/.test(w) && a) {
    const br = (a.effects || []).find(x => x && x.op === 'branch' && (x.sub || []).includes(e));
    if (br && br.condition && /^if there are two or more instant and\/or sorcery cards in your graveyard$/i.test(String(br.condition.text || '').trim())) {
      try { Object.defineProperty(br, 'rdBy', { value: 'play_from_zone', enumerable: false, configurable: true, writable: true }); } catch (_) {}
      rd.form = 'by'; return; } }
  // e2 (Sanwell, Avenger Ace): "Exile the top six cards of your library. You may cast a Vehicle or artifact creature spell from among
  // them. Then put the rest on the bottom …": one of those cards now, paying its costs (rd.paid; rd.paidKinds, each kind's words all hold)
  { const pm = !rd.free && (from === 'exile' || from === 'library') && /^you may cast an? ([a-z]+(?: [a-z]+)?)(?: or ([a-z]+(?: [a-z]+)?))? spell from among them$/.exec(w);
    const l = pm && a ? listOf(a.effects, []) : [], i = l.indexOf(e);
    const kinds = pm ? [pm[1], pm[2]].filter(Boolean).map(k => k.split(' ')) : null, TY = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'];
    if (pm && i > 0 && l.slice(0, i).some(x => x && x.op === 'exile') && /\bexile the top \w+ cards of your library\. you may cast an? [a-z ]+ spell from among them\./.test(at) && kinds.every(ws => ws.every(x => TY.includes(x) || require('../subtypes.json').some(y => String(y).toLowerCase() === x)))) {
      rd.form = 'cast_now'; rd.pool = 'seen'; rd.max = 1; rd.paid = true; rd.paidKinds = kinds; return; } }
  // c5c34c (Captain Benjamin Sisko): "Exile the top five cards of your library. You may cast any number of spells with mana value less
  // than or equal to <amount> from among those cards without paying their mana costs.": the exiled cards now, free, each under the cap
  { const sk = from === 'exile' && rd.free && /^you may cast any number of spells with mana value less than or equal to (.+?) from among those cards without paying their mana costs$/.exec(w);
    const am = sk && /\bexile the top \w+ cards of your library\. you may cast any number of spells\b/.test(at) ? mvAmt(sk, def) : null;
    if (am) { rd.form = 'cast_now'; rd.pool = 'seen'; rd.max = Infinity; rd.mvCap = 'amt'; rd.mvAmt = am; rd.types = null; return; } }
  if (from === 'library' && rd.free && /from among them/.test(w)) {
    rd.form = 'cast_now'; rd.pool = 'seen'; rd.max = /\bany number of\b/.test(w) ? Infinity : 1;
    if (/^you may cast an instant or sorcery spell from among them without paying its mana cost$/.test(w) && /\bspell mastery — if there are two or more instant and\/or sorcery cards in your graveyard, you may cast up to two instant and\/or sorcery spells from among the revealed cards instead of one\b/.test(lc(def && def.text || ''))) { rd.moreIf = 'if there are two or more instant and/or sorcery cards in your graveyard'; rd.moreN = 2; }
    rd.pwCap = /mana value less than or equal to [^.]*?'s power/.test(at);
    if (!rd.pwCap) { const am = mvAmt(/^you may cast (?:an?|one) spell from among them with mana value less than or equal to (.+?) without paying its mana cost$/.exec(w), def); if (am) { rd.mvCap = 'amt'; rd.mvAmt = am; } }   // T214 (Cosmic Cube)
    if (/mana value x or less|mana value (?:less than or equal to|equal to) (?:the|that|x)/.test(w) && !rd.pwCap && !rd.mvCap) { rd.form = 'unread'; rd.unread = 'cast from among them, mana value cap: ' + w; }
    return;
  }
  // ── the cards exiled with the source ──
  // P15d: "You may cast an instant or sorcery card exiled with this Saga[, and mana of any type can be spent to cast that
  // spell]" (Summon: Esper Valigarmanda): no duration, so during resolution (608.2g), one card of those types, paid
  { const cw = /^you may cast an? ([a-z]+(?: or [a-z]+)?) card exiled with (?:this (?:artifact|creature|enchantment|permanent|saga)|~)(, and mana of any type can be spent to cast that spell)?$/.exec(w);
    const TY = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'];
    if (cw && from === 'exile' && cw[1].split(' or ').every(x => TY.includes(x))) { rd.form = 'cast_now'; rd.pool = 'exiled_with'; rd.max = 1; rd.free = false; rd.types = cw[1].split(' or '); rd.anyMana = !!cw[2]; return; } }
  // T252: "You may cast an instant or sorcery spell from among cards exiled with Jeleva without paying its mana cost" (Jeleva,
  // Shell of the Last Kappa, Skyway Robber), "… any number of spells …" (Forger's Foundry): now (608.2g), free, the cards exiled
  // with the source (by "this <type>", ~, its name or its name's first part), of those types. Read as the pool 'last' these found
  // nothing (no earlier effect of the ability names a card) and recorded no gap.
  { const sn = lc((def && def.name) || '').split(' // ')[0], ref = '(?:this (?:artifact|creature|enchantment|permanent|saga|vehicle)|~' + (sn ? '|' + sn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '|' + sn.split(',')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '') + ')';
    // (T326: "… a spell with mana value X from among cards exiled with Kaho …" (Kaho, Minamo Historian: X paid for the ability,
    // rd.mvEq), and paid, "you may cast an Ally spell from among cards you own exiled with this creature" (Boiling Rock Rioter:
    // a subtype the data's filter holds, your own exile only, rd.ownOnly))
    const fw = new RegExp('^you may cast (an?|any number of) (?:([a-z]+(?:, [a-z]+)*,? (?:or|and/or) [a-z]+|[a-z]+) )?spells?( with mana value x)? from among cards (you own )?exiled with ' + ref + '( with total mana value x or less)?( without paying (?:its|their) mana costs?)?$').exec(/^cast any number of spells from among cards exiled with .* with total mana value x or less /.test(w) && at.includes('you may ' + w) ? 'you may ' + w : w);   // (the data dropped Rod of Absorption's "You may")
    const TY = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'];
    let tys = fw && fw[2] ? fw[2].split(/,? (?:or|and\/or) |, /) : null;
    const subOk = !!tys && tys.length === 1 && !TY.includes(tys[0]) && ((e.target && e.target.object && e.target.object.sub) || []).some(x => lc(x) === tys[0]);
    if (subOk) tys = null;
    if (fw && (fw[6] || (fw[1] !== 'any number of' && !fw[3] && !fw[5])) && from === 'exile' && !e.duration && !/\b(?:until end of turn|this turn)\b[^.]*\bfrom among cards exiled with\b/.test(at) && (subOk || !tys || tys.every(x => TY.includes(x)))) {
      rd.form = 'cast_now'; rd.pool = 'exiled_with'; rd.free = !!fw[6]; rd.max = fw[1] === 'any number of' ? Infinity : 1; rd.types = tys;
      if (fw[3]) rd.mvEq = 'x';
      if (fw[5]) rd.totalMv = 'x';   // T326 (Rod of Absorption): "… with total mana value X or less": X paid, the spells' sum (effects.js castFreeNow totalMv)
      if (fw[4]) rd.ownOnly = true;
      return; } }
  // T257 (T252's flagged class): play permissions over cards no earlier effect of the ability named, read by which cards they mean
  if (exiledWithRead(e, w, at, def, a, from, rd)) { rd.poolRead = true; return; }
  // T248: "Until end of turn, you may play cards exiled with Urianger Augurelt" (its own name): lands too (rd.lands)
  const nmW = lc((def && def.name) || '').split(' // ')[0];
  const ownPlay = from === 'exile' && nmW && (w === 'until end of turn, you may play cards exiled with ' + nmW || w === 'until end of turn, you may play cards exiled with this creature');
  if (ownPlay && !rd.free) { rd.lands = true; rd.verb = 'play'; }
  if (from === 'exile' && (ownPlay || /from among (?:the )?cards exiled with (?:this (?:artifact|creature|enchantment|permanent|saga)|~)/.test(w)) && !rd.free) {
    rd.form = 'exiled_with'; rd.dur = /until end of turn/.test(w) || e.duration === 'eot' ? 'turn' : 'exiled'; rd.oneOf = /\ba (?:creature )?spell\b/.test(w);
    // T248: "Spells you cast this way cost {2} less to cast." (Urianger Augurelt): the permission's rider (Game#spellCost playLess)
    { const cl = /\bspells you cast this way cost \{(\d+)\} less to cast\b/.exec(at); if (cl) rd.costLess = +cl[1]; }
    return;
  }
  // T203: "You may put a Saga card and/or a land card from among them onto the battlefield" (Eivor, Wolf-Kissed): up to one card
  // of each kind (rd.slots: card types or subtypes), from the cards just milled / exiled
  { const so = /^you may put an? ([a-z]+) card and\/or an? ([a-z]+) card from among them onto the battlefield( tapped)?$/.exec(w);
    if (so && (from === 'exile' || from === 'graveyard') && to === 'battlefield' && so[1] !== so[2]) {
      rd.form = 'put'; rd.pool = 'among'; rd.zone = from; rd.slots = [so[1], so[2]]; rd.types = [so[1], so[2]]; rd.tapped = !!so[3]; return; } }
  // P15d: "[You may] put all / any number of <type> [and/or <type>] cards from among them onto the battlefield [tapped]" about
  // the cards just exiled (Tezzeret, Master of the Bridge; Xenagos, the Reveler) or milled (Rampant Frogantua): pool 'among'
  // T177: "You may put a land card from among them onto the battlefield" (Aminatou's Augury): up to one (rd.one)
  { const a1 = /^you may put an? ([a-z]+(?: or [a-z]+)*) card from among them onto the battlefield( tapped)?$/.exec(w);
    const TY = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent'], tys = a1 && a1[1].split(' or ');
    if (a1 && (from === 'exile' || from === 'graveyard') && to === 'battlefield' && tys.every(x => TY.includes(x))) {
      rd.form = 'put'; rd.pool = 'among'; rd.zone = from; rd.types = tys; rd.anyNum = true; rd.one = true; rd.tapped = !!a1[2]; return; } }
  { const am = /^(you may )?put (all|any number of) ([a-z]+(?:(?: and\/or | or | and |, )[a-z]+)*) cards from among them onto the battlefield( tapped)?$/.exec(w);
    const TY = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent'];
    const tys = am && am[3].split(/ and\/or | or | and |, /);
    if (am && (from === 'exile' || from === 'graveyard') && to === 'battlefield' && tys.every(x => TY.includes(x))) {
      rd.form = 'put'; rd.pool = 'among'; rd.zone = from; rd.types = tys; rd.anyNum = am[2] !== 'all'; rd.tapped = !!am[4]; return; } }
  if (from === 'exile' && to === 'battlefield' && /^return (those cards|them|it|that card|the exiled cards?)\b/.test(w)) { rd.form = 'return'; rd.ifExiled = true; return; }
  // T20: "exile up to one target creature you own, then search your library for a basic land card. Put both cards onto the
  // battlefield under your control, then shuffle" (Sword of Hearth and Home): the card this ability exiled and the card its
  // search found (it stays in the library: search rd.to null)
  { const bm = /^put both cards onto the battlefield(?: under your control)?(, then shuffle)?$/.exec(w);
    if (bm && to === 'battlefield' && /\bexile [^.]*, then search your library for [^.]*\. put both cards\b/.test(at)) { rd.form = 'put'; rd.pool = 'exiled_found'; rd.shuffle = !!bm[1]; return; } }
  // T196: "exile cards from the top of your library until you exile a land card. Put that card onto the battlefield" (Venture
  // Forth), "… until you exile X permanent cards … Put those permanent cards onto the battlefield" (Auspicious Starrix): the
  // card(s) the exile-until stopped on (effects.js ctx.untilHit / ctx.untilHits), not the rest it exiled
  { const um = /^put (that card|those ([a-z]+ )?cards) onto the battlefield( tapped)?$/.exec(w);
    if (um && from === 'exile' && to === 'battlefield' && /\bexile cards from the top of your library until you exile (?:an?|x|one|two|three) [a-z]+ cards?\b[^.]*\. put (?:that card|those [a-z ]*cards) onto the battlefield\b/.test(at)) {
      rd.form = 'put'; rd.pool = 'until_hit'; rd.many = um[1] !== 'that card'; rd.tapped = !!um[3]; return; } }
  // T326 (Journey to the Lost City): "you may put a land card from among those cards onto the battlefield" after an exile of the top
  // cards of your library: one of the cards that exile put there, of the type (effects.js put 'exiled_way', rd.one)
  { const pm = /^(?:you may )?put an? (land|creature|artifact|enchantment|permanent) card from among those cards onto the battlefield( tapped)?$/.exec(w);
    if (pm && from === 'exile' && to === 'battlefield' && /\bexile the top (?:\w+) cards of your library\b/.test(at)) { rd.form = 'put'; rd.pool = 'exiled_way'; rd.one = pm[1]; rd.may = /^you may\b/.test(w); rd.tapped = !!pm[2]; return; } }
  // T326 (Journey to the Lost City): "put all permanent cards exiled with this enchantment onto the battlefield": every one exiled with
  // the source (effects.js put 'exiled_with', rd.all)
  // (e3 Cold Storage: "return each creature card exiled with this artifact to the battlefield under your control": the same, creature cards)
  { const rc = /^return each creature card exiled with (?:this (?:artifact|creature|enchantment|permanent)|~) to the battlefield under your control$/.exec(w);
    if (rc && from === 'exile' && to === 'battlefield') { rd.form = 'put'; rd.pool = 'exiled_with'; rd.types = ['creature']; rd.all = true; rd.targeted = false; rd.random = false; rd.mvX = false; rd.tapped = false; return; } }
  { const pa = /^put all permanent cards exiled with (?:this (?:artifact|creature|enchantment|permanent)|~) onto the battlefield$/.exec(w);
    if (pa && from === 'exile' && to === 'battlefield') { rd.form = 'put'; rd.pool = 'exiled_with'; rd.types = ['permanent']; rd.all = true; rd.targeted = false; rd.random = false; rd.mvX = false; rd.tapped = false; return; } }
  { const pm = /^put (?:all|each|every) ([a-z ]*?)cards? exiled this way onto the battlefield( tapped)?\.?$/.exec(w);
    if (pm && from === 'exile' && to === 'battlefield') { rd.form = 'put'; rd.pool = 'exiled_way'; rd.tapped = !!pm[2]; return; } }
  // T48: cards you own exiled with the source into your hand: "you may put a card you own exiled with this enchantment into
  // your hand" (Endless Horizons: one, chosen), "return all cards you own exiled with this artifact to your hand" (Bottled
  // Cloister), "If you do, put all other cards you own exiled with this artifact into your hand" (Moonring Mirror: not the
  // cards this ability just exiled). Pool 'exiled_with_hand'; `all`, `other`
  { const hm = /^(?:you may )?(?:put|return) (a|all|all other) cards? you own exiled with (?:this (?:artifact|creature|enchantment|permanent)|~) (?:into|to) your hand$/.exec(w);
    if (hm && from === 'exile' && to === 'hand') { rd.form = 'put'; rd.pool = 'exiled_with_hand'; rd.all = hm[1] !== 'a'; rd.other = hm[1] === 'all other'; return; } }
  // P15c: a card exiled with the source put onto the battlefield under your control: "Put target creature card exiled with
  // The Darkness Crystal onto the battlefield tapped under your control" (targeted), "Put a creature card with mana value X
  // exiled with Ashiok …" (mvX), "Put a creature card exiled with Sisters of Stone Death …" (one, chosen), "choose a card at
  // random exiled with this enchantment and put it onto the battlefield tapped" (Omenpath Journey: random). From any
  // player's exile (pool 'exiled_with'); `types` the card types it must have.
  // T326 (The Creation of Avacyn III): "You may put the exiled card onto the battlefield if it's a creature card. If you don't put it onto
  // the battlefield, put it into its owner's hand.": the card exiled with this permanent, done by the second sentence (effects.js put
  // 'exiled_with' elseHand; the first, under its branch "if it's a creature card", is that one's: form 'by')
  { const AV = /(?:^|[—.] )you may put the exiled card onto the battlefield if it'?s a creature card\. if you don'?t put it onto the battlefield, put it into its owner'?s hand\.?$/;
    if (AV.test(lc(String(at || '')).trim())) {
      if (/^(?:if you don'?t put it onto the battlefield, )?put it into its owner'?s hand$/.test(w)) { rd.form = 'put'; rd.pool = 'exiled_with'; rd.types = ['creature']; rd.elseHand = true; rd.targeted = false; rd.random = false; rd.mvX = false; rd.tapped = false; return; }
      if (from === 'exile' && to === 'battlefield') { rd.form = 'by'; rd.by = 'play_from_zone'; return; } } }
  if (from === 'exile' && to === 'battlefield') {
    const short = nm ? nm.split(',')[0] : null;
    let w2 = w; if (nm) w2 = w2.split(nm).join('~'); if (short) w2 = w2.split(short).join('~');
    const EW = '(?:this (?:artifact|creature|enchantment|permanent|saga)|~)';
    let pm2 = new RegExp('^put (target|an?) ([a-z]+ )?card( with mana value x)? exiled with ' + EW + ' onto the battlefield( tapped)? under your control$').exec(w2), rnd = null;
    if (!pm2) rnd = new RegExp('^choose an? ([a-z]+ )?card at random exiled with ' + EW + ' and put it onto the battlefield( tapped)?(?: under your control)?$').exec(w2);
    const ty = pm2 ? pm2[2] : rnd ? rnd[1] : null;
    if ((pm2 || rnd) && (!ty || ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent'].includes(ty.trim()))) {
      rd.form = 'put'; rd.pool = 'exiled_with'; rd.types = ty ? [ty.trim()] : null;
      rd.targeted = !!(pm2 && pm2[1] === 'target'); rd.random = !!rnd; rd.mvX = !!(pm2 && pm2[3]); rd.tapped = !!(pm2 ? pm2[4] : rnd[2]);
      // "… under your control with two additional +1/+1 counters on it" (The Darkness Crystal): it enters with them; the data's
      // put_counter for those words is this put's (rdBy)
      const wc = /\bonto the battlefield [^.]*?\bwith (an?|one|two|three|four|five|\d+) (?:additional )?(\+1\/\+1|[a-z]+) counters? on it\b/.exec(at);
      if (wc) { rd.withCounters = { [wc[2]]: num(wc[1]) }; for (const x of listOf(a && a.effects, [])) if (x.op === 'put_counter' && /^with (?:an?|one|two|three|four|five|\d+) (?:additional )?\S+ counters? on it$/.test(lc(x.text))) x.rdBy = 'play_from_zone'; }
      // "with mana value X" on a −X loyalty ability (Ashiok, Nightmare Weaver): the X paid (T21 Game#activateLoyalty ctx.x;
      // effects.js exiled_with mvX); on any other ability no X is chosen: unread
      if (rd.mvX && !(a && /^\s*[−–-]x\s*:/i.test(String(a.text || '')))) { rd.form = 'unread'; rd.unread = 'put exiled with, mana value X: ' + w; }
      return;
    }
  }
  // ── another player's hand / graveyard ──
  // e3 (Memory Vampire): "… Then you may collect evidence 9. When you do, you may cast target nonland card from defending player's
  // graveyard without paying its mana cost." (the data's cast has no words of its own): the damaged player's graveyard (effects.js
  // castNow defGy, ctx.evt.opp), the card the target, cast now free
  if (from === 'graveyard' && !lc(e.text || '').trim() && /\bcollect evidence \d+\. when you do, you may cast target nonland card from defending player'?s graveyard without paying its mana cost\.?$/.test(at) && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'deal_combat_damage') {
    rd.form = 'cast_now'; rd.pool = 'opp_gy'; rd.max = 1; rd.free = true; rd.targeted = true; rd.defGy = true; return;
  }
  if (from === 'hand' && rd.free && /from among those cards/.test(w)) { rd.form = 'cast_now'; rd.pool = 'opp_hand'; rd.max = 1; return; }
  if (from === 'graveyard' && OPP_ZONE.test(w + ' ' + at) && /\bcast\b/.test(w)) {
    rd.form = 'cast_now'; rd.pool = 'opp_gy'; rd.max = 1; rd.permOnly = /nonland permanent/.test(at);
    rd.exileAfter = /exile it instead|exile that card instead/.test(at);
    return;
  }
  // ── a permission on cards in your graveyard ──
  // trip3 (Kaldring, the Rimestaff): "You may play target snow permanent card from your graveyard this turn. If you do, it enters
  // tapped.": that card, a land too (played with the land play), and it enters tapped (effects.js gy_target verb 'play', tapIn)
  if (from === 'graveyard' && !rd.free && /^you may play target [a-z ]*permanent card from your graveyard this turn\. if you do, it enters tapped$/.test(w)) { rd.form = 'gy_target'; rd.verb = 'play'; rd.tapIn = true; return; }
  if (from === 'graveyard' && !rd.free && /^you may cast target\b/.test(w) && (e.duration === 'eot' || /\bthis turn\b/.test(w))) { rd.form = 'gy_target'; rd.exileAfter = /exile it instead|exile that card instead/.test(at);
    if (/^you may cast target [a-z ]*card in a graveyard\b/.test(w)) rd.anyGy = true;   // trip3 (Havengul Lich): any player's graveyard (effects.js gy_target: Game#gyOneTurn anyGy)
    // c5c34c (Mavinda, Students' Advocate): "If that spell doesn't target a creature you control, it costs {8} more to cast this way."
    // (Game#spellCost gyTaxUnlessOwn: the tax, or targets that include a creature you control; the data's branch and cost_increase are this)
    { const tx = /\bif that spell doesn'?t target a creature you control, it costs \{(\d+)\} more to cast this way\b/.exec(at); if (tx) rd.taxUnlessOwn = +tx[1]; }
    return; }
  if (from === 'graveyard' && !rd.free && /^choose target [a-z ]*card in your graveyard\. you may cast that card this turn\.?$/.test(w || at.replace(/^[^:]*:\s*/, ''))) { rd.form = 'gy_target'; return; }
  // "…then choose an instant or sorcery card in your graveyard. You may cast it this turn. If that spell would be put into
  // your graveyard, exile it instead." (Mission Briefing): chosen on resolution, not targeted
  if (from === 'graveyard' && !rd.free && /^(?:then )?choose an? [a-z ]+ card in your graveyard\. you may cast it this turn\b/.test(w)) { rd.form = 'gy_target'; rd.chooseOnly = true; rd.exileAfter = /exile it instead/.test(w + ' ' + at); return; }
  if (from === 'graveyard' && !rd.free && /^you may cast an? ([a-z ]+?) spell from your graveyard this turn\.?$/.test(w)) { rd.form = 'gy_one_turn'; return; }
  // P15e: "You may cast Zombie spells from your graveyard this turn" (Liliana, Untouched by Death): any number this turn, each
  // a card of those types or subtypes (`kinds`), for its cost, as its type allows
  // T183: "Until end of turn, you may cast instant and sorcery spells from any graveyard. If a spell cast this way would be put
  // into a graveyard, exile it instead." (The Great Work): any number this turn from every player's graveyard (anyGy; Game#cast
  // borrows another player's card as it is cast), each exiled instead of going to a graveyard (exileAfter: the sibling branch)
  { const gx = /^until end of turn, you may cast ([a-z]+(?: and [a-z]+)?) spells from any graveyard$/.exec(w);
    if (gx && from === 'graveyard' && !rd.free) {
      rd.form = 'gy_one_turn'; rd.many = true; rd.kinds = gx[1].split(' and '); rd.anyGy = true;
      rd.exileAfter = ANY_GY_EXILE.test(at);
      if (rd.exileAfter) for (const x of listOf(a && a.effects, [])) if (x.op === 'branch' && x.condition && ANY_GY_EXILE.test(lc(x.text))) { try { Object.defineProperty(x, 'rdBy', { value: 'play_from_zone', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ } }
      return;
    } }
  // T290: "Each player mills a card. … Until end of turn, you may cast a spell from among those cards." (Locke, Treasure Hunter):
  // the cards an earlier mill of this ability put into graveyards (ctx.milled, every player's), one spell, this turn, for its cost
  // (pool 'milled'; Game#castFromOptions borrows another player's card as it is cast, T183)
  if (from === 'graveyard' && !rd.free && /^(?:until end of turn, )?you may cast a spell from among (?:those|the milled) cards(?: this turn)?$/.test(w) && durOf(w, '', e) === 'turn') {
    const l = (a && a.effects) || [], i = l.indexOf(e);
    if (i > 0 && l.slice(0, i).some(x => x && x.op === 'mill')) { rd.form = 'gy_one_turn'; rd.pool = 'milled'; rd.anyGy = true; rd.dur = 'turn'; return; } }
  // e2: "Until end of turn, you may cast creature spells from your graveyard by foraging in addition to paying their other costs.
  // If you cast a spell this way, that creature enters with a finality counter on it." (Osteomancer Adept): any number this turn,
  // each with the extra costs (read/cost.js gyExtraParts: rd.extra) and castRider's rider (rd.castCounters); the data's rider
  // put_counter is this reading's (rdBy)
  { const gf = /^(?:until end of turn, )?you may cast ([a-z]+(?: and [a-z]+)?) spells from your graveyard by (.+?) in addition to paying their other costs$/.exec(w);
    if (gf && from === 'graveyard' && !rd.free && new RegExp('(?:^|[.:]\\s)until end of turn, ' + gf[0].replace(/^until end of turn, /, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.').test(at)) {
      const kinds = gf[1].split(' and '), extra = require('./cost').gyExtraParts(gf[2]), rider = castRider(at, kinds);
      if (extra && !extra.unread && rider && !rider.entersTapped) {
        rd.form = 'gy_one_turn'; rd.many = true; rd.kinds = kinds; rd.extra = extra; rd.dur = 'turn';
        if (rider.castCounters) { rd.castCounters = rider.castCounters; rd.castCountersType = rider.castCountersType; }
        for (const x of listOf(a && a.effects, [])) if (x !== e && x.op === 'put_counter' && x.condition && /^if you cast a spell this way\.?$/i.test(String(x.condition.text || '').trim())) { try { Object.defineProperty(x, 'rdBy', { value: 'play_from_zone', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ } }
        return;
      }
    } }
  { const ga = /^you may cast ([a-z]+(?: and [a-z]+)?) spells from your graveyard this turn$/.exec(w);
    if (ga && from === 'graveyard' && !rd.free) { rd.form = 'gy_one_turn'; rd.many = true; rd.kinds = ga[1].split(' and '); return; } }
  // P15b: "Mill a card. You may play that card this turn." (Tablet of Discovery, Ark of Hunger): the cards just put into the
  // graveyard, this turn, a land with the land play (Game#gyLands), a spell for its cost as its type allows (castFromOptions)
  // T301: "Landfall — Whenever a land you control enters, if this card is in your graveyard and it's your turn, you may cast it
  // from your graveyard this turn." (Skyclave Shade): the card itself, for its cost, this turn (gy_permit rd.self)
  if (from === 'graveyard' && !rd.free && a && a.kind === 'triggered' && /^you may cast it from your graveyard this turn$/.test(w) && /\bif this card is in your graveyard\b/.test(at)) { rd.form = 'gy_permit'; rd.verb = 'cast'; rd.dur = 'turn'; rd.self = true; return; }
  // e2 (Kethis, the Hidden Hand; cards.js): "until end of turn, each legendary card in your graveyard gains "you may play this card
  // from your graveyard."": the cards of that kind there as it resolves (611.2c), each playable this turn (gyKind)
  { const gk = from === 'graveyard' && !rd.free && /^until end of turn, each ([a-z]+) card in your graveyard gains "you may play this card from your graveyard\.?"\.?$/.exec(w);
    if (gk) { rd.form = 'gy_permit'; rd.verb = 'play'; rd.dur = 'turn'; rd.gyKind = gk[1]; return; } }
  if (from === 'graveyard' && !rd.free && /^you may (play|cast) (?:that card|it|those cards|them) this turn$/.test(w)) { rd.form = 'gy_permit'; rd.verb = /^you may play/.test(w) ? 'play' : 'cast'; rd.dur = 'turn'; return; }
  // "You may cast target instant or sorcery card with mana value 3 or less from your graveyard. If that spell would be put into
  // a graveyard, exile it instead." (Chandra, Acolyte of Flame): cast now, during resolution, paying its cost
  // T326: "Whenever you cast an instant or sorcery spell from your hand, you may cast target card with the same name as that spell
  // from your graveyard" (Harness the Storm): the same, the target named as the spell the trigger is about (sameNameEvt)
  // e2 (Bilbo, Thief in the Night): "Whenever Bilbo attacks, you may cast an artifact, instant, or sorcery spell from your graveyard.
  // If an instant or sorcery spell cast this way would be put into your graveyard, exile it instead.": one card of those types,
  // chosen as it resolves (no target), cast now for its cost (rd.paidPick, effects.js 'gy'); the exile only for those kinds
  { const pk = from === 'graveyard' && !rd.free && a && a.kind === 'triggered' && /^you may cast an? ([a-z]+(?:, [a-z]+)*,? or [a-z]+) spell from your graveyard$/.exec(w);
    const tys = pk ? pk[1].split(/,? or |, /).map(x => x.trim()) : null;
    if (tys && tys.every(x => ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'].includes(x))) {
      const dt = (at + ' ' + lc((def && (def.text || def.oracle_text)) || '').replace(/\n/g, ' ')).replace(/\s+/g, ' ');   // (the data files the rider as its own replacement)
      rd.form = 'cast_now'; rd.pool = 'gy'; rd.max = 1; rd.paidPick = true; rd.types = tys; rd.exileAfter = /\bspell cast this way would be put into (?:a|your) graveyard, exile it instead\b/.test(dt);
      const xk = /\bif an? ([a-z]+(?: or [a-z]+)*) spell cast this way would be put into (?:a|your) graveyard, exile it instead\b/.exec(dt); if (rd.exileAfter && xk) rd.exileKinds = xk[1].split(' or ');
      return; } }
  if (from === 'graveyard' && !rd.free && a && a.kind === 'triggered' && /^you may cast target card with the same name as that spell from your graveyard$/.test(w)) {
    rd.form = 'cast_now'; rd.pool = 'gy'; rd.max = 1; rd.sameNameEvt = true; rd.exileAfter = /exile it instead|exile that card instead/.test(at); return;
  }
  // T326 (Gale, Waterdeep Prodigy): "Whenever you cast an instant or sorcery spell from your hand, you may cast up to one target card of
  // the other type from your graveyard": an instant for a sorcery and a sorcery for an instant (otherTypeEvt)
  if (from === 'graveyard' && !rd.free && a && a.kind === 'triggered' && /^you may cast up to one target card of the other type from your graveyard$/.test(w) && /^whenever you cast an instant or sorcery spell\b/.test(lc(a.text))) {
    rd.form = 'cast_now'; rd.pool = 'gy'; rd.max = 1; rd.otherTypeEvt = true; rd.exileAfter = /exile it instead|exile that card instead/.test(at); return;
  }
  if (from === 'graveyard' && !rd.free && /^you may cast target [a-z ]*card(?: with mana value \d+ or less)? from your graveyard$/.test(w)) {
    rd.form = 'cast_now'; rd.pool = 'gy'; rd.max = 1; rd.exileAfter = /exile it instead|exile that card instead/.test(at); return;
  }
  // e2 (Quistis Trepe): "When ~ enters, you may cast target instant or sorcery card from a graveyard, and mana of any type can be spent
  // to cast that spell. If that spell would be put into a graveyard, exile it instead.": any player's graveyard (anyGy), any mana
  // (the data's cost_reduction for that clause is this reading's: read/cost.js), cast now for its cost
  if (from === 'graveyard' && !rd.free && /^you may cast target (?:instant or sorcery|instant|sorcery) card from a graveyard$/.test(w) && /\byou may cast target (?:instant or sorcery|instant|sorcery) card from a graveyard, and mana of any type can be spent to cast that spell\b/.test(at)) {
    rd.form = 'cast_now'; rd.pool = 'gy'; rd.max = 1; rd.targeted = true; rd.anyGy = true; rd.anyMana = true; rd.exileAfter = /exile it instead|exile that card instead/.test(at); return;
  }
  // e3e415 (Ogre Battlecaster): "you may cast target instant or sorcery card from your graveyard by paying {R}{R} in addition to its other
  // costs. If that spell would be put into a graveyard, exile it instead.": cast now for its cost plus that (effects.js castPaidNow rd.extra)
  { const xm = from === 'graveyard' && !rd.free && /^you may cast target (?:instant or sorcery|instant|sorcery) card from your graveyard by paying ((?:\{[wubrgc0-9]\})+) in addition to its other costs$/.exec(w);
    if (xm && /\bif that spell would be put into a graveyard, exile it instead\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'gy'; rd.max = 1; rd.targeted = true; rd.extra = xm[1].toUpperCase(); rd.exileAfter = true; return; } }
  // T301: "... target instant or sorcery card with mana value less than or equal to his power from your graveyard" (Helmut Zemo):
  // the same, capped by the source's power as it resolves (pwCap)
  if (from === 'graveyard' && !rd.free && /^you may cast target [a-z ]*card with mana value less than or equal to (?:his|her|its|this creature'?s) power from your graveyard$/.test(w)) {
    rd.form = 'cast_now'; rd.pool = 'gy'; rd.max = 1; rd.pwCap = true; rd.exileAfter = /exile it instead|exile that card instead/.test(at); return;
  }
  if (from === 'graveyard' && rd.free) {
    rd.form = 'cast_now'; rd.pool = 'gy'; rd.max = 1;
    // house playtest A39 (Summons of Saruman: "Mill X cards. You may cast an instant or sorcery spell with mana value X or less from among
    // them without paying its mana cost"): only a card this ability milled, of those kinds, its mana value within X (it cast any
    // card of the graveyard); the data's condition is these same words
    { const am = /^you may cast an? ((?:instant|sorcery|creature|artifact|enchantment|planeswalker)(?: or (?:instant|sorcery|creature|artifact|enchantment|planeswalker))*) spell with mana value x or less from among them without paying its mana cost$/.exec(w);
      const l = (a && a.effects) || [], i = l.indexOf(e);
      if (am) { if (!(i > 0 && l.slice(0, i).some(x => x && x.op === 'mill'))) { rd.form = 'unread'; rd.unread = 'cast from among them: no mill before it'; return; }
        rd.amongMilled = { types: am[1].split(' or '), mvX: true }; rd.condRead = true; return; } }
    // D4f (Jace's Mindseeker: "target opponent mills five cards. You may cast an instant or sorcery spell from among them without
    // paying its mana cost"): the cards the mill before it put into a graveyard, anyone's (effects.js amongMilled)
    { const am2 = /^you may cast an? ((?:instant|sorcery|creature|artifact|enchantment|planeswalker)(?: or (?:instant|sorcery|creature|artifact|enchantment|planeswalker))*) spell from among them without paying its mana cost$/.exec(w);
      const l = (a && a.effects) || [], i = l.indexOf(e);
      if (am2 && i > 0 && l.slice(0, i).some(x => x && x.op === 'mill')) { rd.amongMilled = { types: am2[1].split(' or '), mvX: false }; rd.condRead = true; return; } }
    // T326 day A (Halo Forager): "you may cast target instant or sorcery card with mana value X from a graveyard without paying its
    // mana cost" after "you may pay {X}. When you do": any player's graveyard (anyGy), the mana value exactly the X paid (mvX)
    if (/^you may cast target [a-z ]*card with mana value x from a graveyard without paying its mana cost$/.test(w)) { rd.targeted = true; rd.anyGy = true; rd.mvX = true; }
    if (/^cast any number of [a-z ,\/]+ cards from your graveyard without paying their mana costs$/.test(w)) rd.max = Infinity;   // T326 (Chandra Ablaze): every one the caster chooses, one after another
    // T326: "Counter target spell. You may cast a … spell from your graveyard with mana value less than or equal to that spell's mana
    // value without paying its mana cost" (Counterpoint): capped at the mana value of the spell the step before countered (ctx.countered)
    if (/\bfrom your graveyard with mana value less than or equal to that spell'?s mana value\b/.test(w)) { rd.mvCap = 'countered_mv'; if (e.condition && /^with mana value less than or equal to that spell'?s mana value$/.test(lc(e.condition.text).trim())) rd.condRead = true; }
    // T271: "you may cast the discarded card without paying its mana cost" (Malcolm, Alluring Scoundrel): only the card this
    // ability discarded (ctx.discarded), never another card of the graveyard
    if (/^you may cast (?:the discarded card|the card discarded this way|that discarded card)\b/.test(w)) rd.pool = 'discarded';
    rd.pwCap = /mana value less than or equal to (this creature'?s|its) power/.test(at);
    rd.exileAfter = /exile it instead|exile that card instead/.test(at);
    // T326: "If an instant or sorcery spell cast this way would be put into your graveyard, exile it instead" (Scholar of the Lost
    // Trove): only a spell of those kinds (an artifact cast this way and countered goes to the graveyard)
    { const xk = /\bif an? ([a-z]+(?: or [a-z]+)*) spell cast this way would be put into (?:a|your) graveyard, exile it instead\b/.exec(at); if (rd.exileAfter && xk) rd.exileKinds = xk[1].split(' or '); }
    return;
  }
  // T326: "Search target opponent's library for an instant or sorcery card. You may cast that card without paying its mana cost.
  // Then that player shuffles." (Knowledge Exploitation): the card the search found, left in that library (ctx.last), cast now
  if (from === 'library' && rd.free && /^you may cast that card without paying its mana cost$/.test(w) && /\bsearch target (?:opponent|player)'s library for an? [a-z ]+ card\. you may cast that card without paying its mana cost\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'last'; rd.max = 1; rd.one = true; return; }
  // T326 (Sunforger): "Search your library for a red or white instant card with mana value 4 or less and cast that card without paying its
  // mana cost. Then shuffle.": the card the search found, left in the library (ctx.last), cast now (Knowledge Exploitation's form)
  if (from === 'library' && rd.free && /^cast that card without paying its mana cost$/.test(w) && /\bsearch your library for an? [a-z0-9 ]+ card(?: with mana value \d+ or less)? and cast that card without paying its mana cost\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'last'; rd.max = 1; rd.one = true; return; }
  // ── the cards just exiled (or revealed, or copied) ──
  // T326 (Neera, Treasure Keeper): "Reveal cards from the top of your library until you reveal a nonland card [with …]. You may cast
  // that card without paying its mana cost": the card the reveal stopped on, if it is still in the library (effects.js castNow 'reveal_hit')
  // c5c34c (The Seventh Doctor): "If they guessed wrong, you may cast it without paying its mana cost": the card chosen in hand
  // for the guess (read/branch.js guess_mv; effects.js castNow 'guess')
  if (from === 'hand' && rd.free && /^you may cast it without paying its mana cost$/.test(w) && /\bchoose a card in your hand\. defending player guesses whether that card'?s mana value is greater than the number of artifacts you control\. if they guessed wrong, you may cast it without paying its mana cost\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'guess'; rd.max = 1; return; }
  if (from === 'library' && rd.free && /^you may cast that card without paying its mana cost$/.test(w) && /\breveal cards from the top of your library until you reveal an? [^.]+\. you may cast that card without paying its mana cost\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'reveal_hit'; rd.max = 1; rd.one = true; return; }
  if (from === 'exile' || from === 'library' && /\b(?:that card|it|them|those cards)\b/.test(w) && !rd.free) {
    // "Copy it. You may cast the copy [without paying its mana cost]" (Flawless Forgery, Mizzix's Mastery, Isochron Scepter):
    // the card is cast and stays in exile afterwards (rd.copyAfter)
    if (/\bcast (?:the|that) cop(?:y|ies)\b|\bany number of the copies\b|\bcast the copies\b|\bfrom among the copies\b/.test(w)) {
      rd.form = 'cast_now'; rd.pool = 'last'; rd.copyAfter = true; rd.max = /\bany number of\b|\bthe copies\b/.test(w) ? Infinity : 1;
      // a306 g49 (Uldaros Theorix): "you may cast any number of spells with total mana value 6 or less from among the copies": the sum capped
      { const tm = /\bwith total mana value (\d+) or less from among the copies\b/.exec(w); if (tm) rd.totalMv = +tm[1]; }
      // c5c34c (Wizard's Spellbook): a die table's rows are each their own: only this row's words say whether the copy is free, paid
      // another way ("by paying {1} rather than paying its mana cost": altPay), or cast from among every card exiled with it
      if (/(?:^|\n|\. )\d+(?:[—–-]\d+)? \| /.test(at)) {
        rd.free = FREE.test(w);
        const mc = /^you may cast the copy by paying ((?:\{(?:\d+|[wubrgc])\})+) rather than paying its mana cost$/.exec(w);
        if (mc) { rd.free = true; rd.altPay = 'mana'; rd.altCost = mc[1].toUpperCase(); }
        if (/^you may cast any number of the copies without paying their mana costs$/.test(w) && /\b\d+ \| copy each card exiled with (?:this (?:artifact|permanent)|~)\. you may cast any number of the copies\b/.test(at)) rd.pool = 'exiled_with';
        return;
      }
      rd.free = FREE.test(w) || FREE.test(at); return;
    }
    if (rd.free && (from === 'exile' || from === 'library')) {
      rd.form = 'cast_now'; rd.pool = 'last';
      rd.max = e.n && e.n.kind === 'fixed' ? e.n.value : /\bany number of\b/.test(w) ? Infinity : /\ba spell\b/.test(w) ? 1 : (rd.one = /^you may cast that card without paying its mana cost$/.test(w)) ? 1 : 99;   // (T53: "that card" after an exile-until: the card it stopped on, ctx.last[0])
      // T59: "cast up to X … spells" with an X the ability sets as it resolves (Wand of Wonder's d20 table, read/choose.js set_x):
      // at most X, read on resolution (effects.js: no X known is a gap); 99 dropped the X
      if (e.n && e.n.kind === 'x' && /\bup to x\b/.test(w)) rd.max = 'x';
      rd.oppChooses = /an opponent chooses a nonland card exiled this way/.test(at);
      // T326 (Brilliant Ultimatum): "An opponent separates those cards into two piles. You may play lands and cast spells from
      // one of those piles": only the pile you choose (effects.js castNow 'last' oppPiles); a land of it with a land play left
      rd.oppPiles = /\ban opponent separates those cards into two piles\. you may play lands and cast spells from one of those piles\b/.test(at) || undefined;
      rd.copyAfter = /\bcast (the|that) cop(y|ies)\b/.test(at);
      rd.dur = durOf(w, '', e);   // "Until end of turn, you may cast that card without paying" (Urza): a free permission
      if (rd.dur) { rd.form = 'permit'; rd.free = true;
        // T326 (Narset, Enlightened Master): "you may cast noncreature spells from among those cards": the type words (they were dropped)
        const tw = /\bcast (non)?(artifact|creature|enchantment|instant|sorcery|planeswalker|battle) spells\b/.exec(w);
        if (tw) { if (tw[1]) rd.notTypes = [tw[2]]; else rd.types = [tw[2]]; } }
      // P15d: "… any number of spells with mana value X or less from among them …": X of this spell (Villainous Wealth), or
      // "where X is the amount of damage dealt" (Kotis: the trigger's damage)
      // (T326, Epic Experiment: "instant and sorcery spells with mana value X or less": any number, of those types; the data's
      // condition restates the qualifier)
      if (rd.form === 'cast_now' && /^you may cast instant and sorcery spells with mana value x or less from among them without paying their mana costs$/.test(w)) {
        rd.mvCap = 'x'; rd.max = Infinity; rd.castTypes = ['instant', 'sorcery'];
        if (e.condition && /^instant and sorcery spells with mana value x or less$/.test(lc(e.condition.text))) rd.condRead = true;
        return; }
      // T3 (Muse Vortex): "You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost"
      if (rd.form === 'cast_now' && /^you may cast an instant or sorcery spell with mana value x or less from among them without paying its mana cost$/.test(w) && !/\bwhere x is\b/.test(at)) {
        rd.mvCap = 'x'; rd.max = 1; rd.castTypes = ['instant', 'sorcery'];
        if (e.condition && /^(?:an )?instant or sorcery spell with mana value x or less$/.test(lc(e.condition.text))) rd.condRead = true;
        return; }
      if (rd.form === 'cast_now' && /^you may cast (?:any number of spells|an? spell) with mana value x or less from among them without paying (?:its|their) mana costs?$/.test(w)) {
        rd.mvCap = /where x is the amount of damage dealt\b/.test(at) ? 'damage' : /\bwhere x is\b/.test(at) ? null : 'x';
        if (rd.mvCap && e.condition && /^mana value x or less$/.test(lc(e.condition.text))) rd.condRead = true;
        if (rd.mvCap) return;
      }
      // T39: "you may cast the exiled card without paying its mana cost if that spell's mana value is 4 or less" (Beseech the
      // Mirror): the one card just exiled, a fixed cap (the data's condition restates it)
      { const fc = /^you may cast (?:the exiled card|that card|it) without paying its mana cost if (?:that spell'?s|its) mana value is (\d+) or less$/.exec(w);
        if (rd.form === 'cast_now' && fc && (!e.condition || /^(?:if )?(?:that spell'?s|its) mana value is \d+ or less$/.test(lc(e.condition.text)))) { rd.max = 1; rd.mvCap = 'fixed'; rd.mvMax = +fc[1]; if (e.condition) rd.condRead = true; return; } }
      // T326 batch 11 (Ryan Sinclair): "… if it's a spell with mana value less than or equal to <this creature>'s power": the source's
      // power as it resolves (effects.js mvCapOf 'src_power')
      { const nm = lc((def && def.name) || '').split(' // ')[0], short = nm.split(',')[0];
        const pc = /^you may cast (?:the exiled card|that card|it) without paying its mana cost if it'?s a spell with mana value less than or equal to (.+?)'?s power$/.exec(w);
        const who = pc && pc[1].replace(/'$/, '');
        if (rd.form === 'cast_now' && pc && (who === 'this creature' || who === '~' || who === nm || who === short || (short.split(' ')[0] && who === short.split(' ')[0]))) {
          rd.max = 1; rd.mvCap = 'src_power';
          if (e.condition && /^(?:if )?it'?s a spell with mana value less than or equal to .+'?s power$/.test(lc(e.condition.text).trim())) rd.condRead = true;
          return; } }
      if (/mana value (?:x|less than or equal to)|if (?:that spell'?s|its) mana value/.test(w)) { rd.form = 'unread'; rd.unread = 'free cast, mana value cap: ' + w; }
      return;
    }
    // P15e: "For as long as it remains exiled, you may cast it if it's a creature spell" (Vivien, Champion of the Wilds): a
    // permission on that card for those types only; the data's condition restates it (condRead)
    // "Until your next turn, you may cast it if it's an instant or sorcery spell" (Nivix): dur until_next_turn (ends as your
    // next turn begins)
    { const vq = /^(for as long as it remains exiled|until your next turn|until end of turn|until the end of your next turn), you may cast it if it'?s an? ([a-z]+(?: or [a-z]+)?) spell$/.exec(w);
      const TY = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'];
      if (vq && vq[2].split(' or ').every(x => TY.includes(x))) { rd.form = 'permit'; rd.verb = 'cast'; rd.dur = { 'for as long as it remains exiled': 'exiled', 'until your next turn': 'until_next_turn', 'until end of turn': 'turn', 'until the end of your next turn': 'next_turn' }[vq[1]]; rd.types = vq[2].split(' or '); if (e.condition) rd.condRead = true; return; } }
    // T301: "You may cast spells from among those cards this turn. If you cast a spell this way, pay life equal to that spell's
    // mana value rather than pay its mana cost." (Xander's Pact): each of those cards, this turn, paid with life (119.4: only
    // with at least that much life; Game#exilePlayable, Game#cast o.playLife)
    if (/^you may cast spells from among (?:them|those (?:exiled )?cards) this turn\. if you cast a spell this way, pay life equal to (?:that spell'?s|its) mana value rather than pay its mana cost$/.test(w)) { rd.form = 'permit'; rd.verb = 'cast'; rd.dur = 'turn'; rd.payLife = true; return; }
    // P15e: "You may cast red spells from among them this turn" (Chandra, Dressed to Kill): those cards of that colour (`colors`)
    { const cs = /^you may cast (white|blue|black|red|green) spells from among (?:them|those (?:exiled )?cards|the exiled cards) this turn$/.exec(w);
      if (cs) { rd.form = 'permit'; rd.verb = 'cast'; rd.dur = 'turn'; rd.colors = [{ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cs[1]]]; return; } }
    if (/pay life equal to its mana value rather than/.test(at) || /play one of those cards/.test(w)) { rd.form = 'permit_one'; rd.lifeCost = /pay life equal to its mana value/.test(at); rd.dur = durOf(w, rd.lifeCost ? at : '', e) || 'turn'; return; }   // T80: "Until your next end step, you may play one of those cards" (Unlucky Witness): its own duration
    // "…then choose one of them. You may play that card this turn." (Party Thrasher, You Find Some Prisoners): one of them
    if (/^(?:if you do, exile [^.]*, then )?choose one of them\b/.test(w) || (/^choose one of them\.?$/.test(w))) {
      const rest = /choose one of them\.\s*(.*)$/.exec(w) || /choose one of them\. ([^]*)$/.exec(at);
      const tail = rest ? rest[1] : '';
      rd.form = 'permit'; rd.chooseOne = true; rd.dur = durOf(tail, '', null) || durOf(w, at, e);
      if (!rd.dur || !/\byou may (?:play|cast) that card\b/.test(tail + ' ' + at)) { rd.form = 'unread'; rd.unread = 'choose one of the exiled cards: ' + w; }
      return;
    }
    // P15c: "Until the end of your next turn, you may cast an instant or sorcery spell from among those exiled cards" (Chandra,
    // Hope's Beacon): one card of those types (a play group: casting one ends the rest), for its cost, as its type allows
    { const one = /^(?:(until [^,]+|this turn), )?you may cast an? ([a-z]+(?: or [a-z]+)?) spell from among (?:them|those (?:exiled )?cards|the exiled cards)( this turn)?$/.exec(w);
      const TY = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'];
      if (one && one[2].split(' or ').every(x => TY.includes(x))) { rd.form = 'permit'; rd.verb = 'cast'; rd.oneOf = true; rd.types = one[2].split(' or '); rd.dur = durOf(w, '', e) || 'turn'; return; } }
    // "Until end of turn, you may cast spells from among them / those exiled cards" (Apex of Power, Stolen Strategy)
    if (/^(?:until end of turn, )?you may cast spells from among (?:them|those (?:exiled )?cards|the exiled cards)\b/.test(w) && !/\b(?:if|only|during)\b/.test(w.replace(/,? and you may spend mana as though it were mana of any colou?r to cast (?:those|these|them) spells\.?$/, ''))) {
      rd.form = 'permit'; rd.verb = 'cast'; rd.dur = durOf(w, at, e) || 'turn'; rd.anyMana = rd.anyMana || ANY_MANA.test(w); return;
    }
    // "You may cast that card by paying life equal to the spell's mana value / an amount of {E} equal to its mana value rather
    // than paying its mana cost" (Bismuth Mindrender, Amped Raptor): cast now, for that instead of its mana cost
    { const pc = /^you may cast (?:that card|it) by paying (life|an amount of \{e\}) equal to (?:its|the spell'?s|that spell'?s) mana value rather than paying its mana cost\.?$/.exec(w);
      if (pc) { rd.form = 'cast_now'; rd.pool = 'last'; rd.max = 1; rd.free = true; rd.altPay = /life/.test(pc[1]) ? 'life' : 'energy'; return; }
      // P15d: "You may cast that card by discarding a card rather than paying its mana cost" (The Infamous Cruelclaw)
      if (/^you may cast (?:that card|it) by discarding a card rather than paying its mana cost$/.test(w)) { rd.form = 'cast_now'; rd.pool = 'last'; rd.max = 1; rd.free = true; rd.altPay = 'discard'; return; }
      // T326: "If it's a nonland card, you may cast it by paying {1} rather than paying its mana cost" (Jadzi, Oracle of Arcavios)
      { const mc = /^you may cast (?:that card|it) by paying ((?:\{(?:\d+|[wubrgc])\})+) rather than paying its mana cost$/.exec(w); if (mc) { rd.form = 'cast_now'; rd.pool = 'last'; rd.max = 1; rd.free = true; rd.altPay = 'mana'; rd.altCost = mc[1].toUpperCase(); return; } } }
    // T326: "Whenever Nathan Drake attacks, exile the top card of each player's library. You may cast a spell from among those
    // cards." (Nathan Drake, Treasure Hunter): one of the cards that exile just took, now, paying its costs (pool 'last')
    if (/^you may cast a spell from among those cards$/.test(w) && !rd.free && from === 'exile' && !/\b(?:during|for as long|until|this turn|while)\b/.test(at)
      && /\bexile the top card of each (?:player'?s|opponent'?s) library\. you may cast a spell from among those cards\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'last'; rd.max = 1; rd.free = false; return; }
    // "You may cast that card. If you don't, …" (Chandra, Torch of Defiance): cast now, during resolution, for its cost (608.2g)
    if (/^you may cast (?:that card|it|the exiled card)$/.test(w) && !/\b(?:during|for as long|until|this turn|while)\b/.test(at)) { rd.form = 'cast_now'; rd.pool = 'last'; rd.max = 1; rd.free = false; return; }
    // "for as long as you control Lightning" (Lightning, Security Sergeant): the card's short name is this permanent
    const wSelf = (() => { const sh = nm ? nm.split(',')[0].trim() : ''; return sh.length >= 3 ? w.split('for as long as you control ' + sh).join('for as long as you control ~') : w; })();
    rd.form = 'permit'; rd.dur = durOf(wSelf, at, e);
    if (/^you may (?:play|cast) the exiled nonland card\b/.test(w)) rd.nonland = true;   // T326: "until they exile a nonland card. … you may cast the exiled nonland card" (Black Widow, Super Spy): not the lands exiled on the way
    // P15d: "You may play it until you exile another card with this artifact" (Unstable Amulet): for as long as it is exiled,
    // until this source's next exile ends it (untilNext)
    if (/^you may (?:play|cast) (?:it|that card) until you exile another card with (?:this [a-z]+|~)$/.test(w)) { rd.dur = 'exiled'; rd.untilNext = true; if (e.condition && /^until you exile another card with (?:this [a-z]+|~)$/.test(lc(e.condition.text).trim())) rd.condRead = true; return; }   // (T300: the data's condition is the duration's words, Furious Rise)
    if (/for as long as you control (?:this|~|it\b)|for as long as [^.,]*? remains on the battlefield/.test(wSelf)) rd.whileSrc = true;
    // T20: "During any turn you attacked with a token, you may play that card" (Neyali, Suns' Vanguard): for as long as it is
    // exiled, on each turn the condition holds (rd.when, asked by Game#exilePlayable)
    { const dm = /^during any turn you attacked with an? ([a-z]+), you may play (?:that card|it|those cards|them)$/.exec(w);   // (c5c34c: "those cards", Neriv, Crackling Vanguard: the data's condition is these words, condRead)
      if (dm && !rd.dur) { const RB = require('./branch'), c = RB.read({ text: 'if you attacked with a ' + dm[1] + ' this turn' }); if (c && !c.unread && c.k !== 'text') { rd.dur = 'exiled'; rd.when = { text: 'if you attacked with a ' + dm[1] + ' this turn' }; if (e.condition && lc(e.condition.text).trim().replace(/\.$/, '') === 'during any turn you attacked with a ' + dm[1]) rd.condRead = true; return; } } }
    // e2 (Robber of the Rich): "During any turn you attacked with a Rogue, you may cast that card and you may spend mana as though it
    // were mana of any color to cast that spell.": the data split the "during" off as the condition; the same as Neyali's (rd.when)
    // (c5c34c Goblin Researcher: "during any turn you attacked with this creature": the source among this turn's attackers)
    { const ct = e.condition && /^during any turn you attacked with (?:an? ([a-z]+)|this creature)\.?$/.exec(lc(e.condition.text).trim());
      if (ct && !rd.dur && /^you may (?:play|cast) (?:that card|it)(?: and you may spend mana as though it were mana of any (?:colou?r|type) to cast that spell)?$/.test(w)) {
        const wt = ct[1] ? 'if you attacked with a ' + ct[1] + ' this turn' : 'if you attacked with this creature this turn', c = require('./branch').read({ text: wt });
        if (c && !c.unread && c.k !== 'text') { rd.dur = 'exiled'; rd.when = { text: wt }; rd.condRead = true; return; } } }
    // T326 batch 12: "During any turn you attacked with three or more creatures, you may play that card." (Boros Strike-Captain): the
    // same, the count of this turn's attackers (read/branch.js attacked_n); the data's restated condition is this one (condRead)
    { const dn = /^during any turn you attacked with ((?:two|three|four|five) or more creatures), you may play (?:that card|it)$/.exec(w);
      if (dn && !rd.dur) { const ct = 'if you attacked with ' + dn[1] + ' this turn', c = require('./branch').read({ text: ct }); if (c && !c.unread && c.k !== 'text') { rd.dur = 'exiled'; rd.when = { text: ct }; if (e.condition && lc(e.condition.text).replace(/\.$/, '') === 'during any turn you attacked with ' + dn[1]) rd.condRead = true; return; } } }
    // T326 (Summon: Brynhildr): "Exile the top card of your library. During any turn you put a lore counter on this Saga, you may
    // play that card.": for as long as it is exiled, on each turn a lore counter went on this Saga (rd.when; Game#_lore src.loreTid)
    if (!rd.dur && /\bexile the top card of your library\. during any turn you put a lore counter on this saga, you may play that card\b/.test(w || lc(rd.words || '') || lc(def && def.text).replace(/\n/g, ' ').replace(/\s+/g, ' '))) { rd.dur = 'exiled'; rd.when = { text: 'if you put a lore counter on this saga this turn' }; if (e.condition && /^during any turn you put a lore counter on this saga$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; return; }
    // T214: "For as long as they remain exiled, you may play them if you control a Wizard" (Gandalf, Goblins' Bane): for as long as
    // they are exiled, while the condition holds (rd.when, read/branch.js; Game#exilePlayable asks it each time)
    { const cm = /^for as long as (?:they|it|that card|those cards) remains? exiled, you may play (?:them|it|that card|those cards) (if [^,.]+)$/.exec(w);
      if (cm) { const RB = require('./branch'), c = RB.read({ text: cm[1] }); if (c && !c.unread && c.k !== 'text') { rd.dur = 'exiled'; rd.when = { text: cm[1] }; if (e.condition && lc(e.condition.text).trim().replace(/\.$/, '') === cm[1]) rd.condRead = true; return; } } }   // (the data's condition is this permission's, asked as it is played, not as it resolves)
    // T326 (Hama, the Bloodbender): "For as long as you control Hama, you may cast the exiled card during your turn by waterbending {X}
    // rather than paying its mana cost, where X is its mana value." (the data files the "for as long as … during your turn" as the
    // condition): while you control this permanent, on your own turns, its mana cost replaced by a waterbend of its mana value
    // (Game#spellCost playWater; artifacts and creatures tapped to help, Game#castable waterN)
    { const ct = e.condition ? /^for as long as you control (.+?), during your turn$/.exec(lc(e.condition.text).trim().replace(/\.$/, '')) : null, sh = nm ? nm.split(',')[0].trim() : '';
      if (!rd.dur && ct && (ct[1] === sh || ct[1] === '~' || ct[1] === 'this creature') && /^you may cast the exiled card during your turn by waterbending \{x\} rather than paying its mana cost, where x is its mana value$/.test(w)) {
        rd.dur = 'exiled'; rd.whileSrc = true; rd.when = { text: "if it's your turn" }; rd.water = true; rd.condRead = true; return; } }
    if (!rd.dur) { rd.form = 'unread'; rd.unread = 'permission with no duration: ' + w; return; }
    if (/\bowner may\b|\bits owner\b/.test(w)) { rd.form = 'unread'; rd.unread = 'the owner may play it: ' + w; return; }
    if (/\bfor \{[^}]*\}(?: rather than)?|\brather than (?:paying )?its mana cost\b/.test(w)) { rd.form = 'unread'; rd.unread = 'permission with another cost: ' + w; return; }
    // trip3 (The Omenkeel): "… that player exiles that many cards from the top of their library. You may play lands from among those cards
    // for as long as they remain exiled.": the lands of the cards that exile moved (effects.js landsOnly), each for as long as it stays
    if (/^you may play lands from among those cards for as long as they remain exiled$/.test(w) && rd.dur === 'exiled') { rd.landsOnly = true; rd.verb = 'play'; if (e.condition && /^for as long as they remain exiled\.?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; return; }
    // T326 (Meeting of the Five): "Exile the top ten cards of your library. You may cast spells with exactly three colors from among them
    // this turn. Add …. Spend this mana only …": those cards with exactly that many colours (105.2; Game#exilePlayable o.playNColors)
    { const nc = /^exile the top [a-z]+ cards of your library\. you may cast spells with exactly (two|three|four|five) colors from among them this turn\.(?: add [^.]+\. spend this mana only to cast spells with exactly \1 colors\.?)?$/.exec(w);
      if (nc && rd.dur === 'turn') { rd.form = 'permit'; rd.verb = 'cast'; rd.nColors = { two: 2, three: 3, four: 4, five: 5 }[nc[1]]; return; } }
    if (/\bas though it had flash\b|\bonly\b|\bif you\b|\bduring your turn\b|\bcreature spell|\bnonland|\binstant|\bsorcery|\bfrom among\b/.test(w) && !/^you may (?:play|cast) (?:that card|those cards|them|it|the exiled (?:nonland )?cards?) /.test(w)) { rd.form = 'unread'; rd.unread = 'qualified permission: ' + w; return; }
    return;
  }
  rd.form = 'unread'; rd.unread = (w || at).slice(0, 160);
}

// P15b: a standing permission on the top card of the library with qualifiers on what may be cast (and which lands may be
// played): "[Once each turn, ]you may [play [historic] lands and ]cast [a|an] <types> spell[s] [with power N or greater |
// with mana value N or less | with flash or flying | of the chosen type] from the top of your library" (Glarb, Crystal
// Skull, Realmwalker, Errant and Giada, Assemble the Players), and "[you may] play lands from the top of your library"
// (Radha). Fields on st: words (types / subtypes, 'historic'), powCmp / mvCmp {op, n}, kws (keywords, any of), chosen (the
// source's chosen creature type), landWords (which lands), once. A rider on the spells cast this way ("If you cast a
// creature spell this way, it gains haste") is another sentence: the caller refuses it (rider).
function topQualified(t, at) {
  let s = String(t || '').replace(/\.$/, '').replace(/^you may look at the top card of your library any time, and /, '');
  if (/^(?:you may )?play lands from the top of your library$/.test(s)) return { kind: 'lands_from_top' };
  // "Once each turn, you may cast a spell from the top of your library if it shares a card type with a card exiled with this
  // creature" (Cemetery Illuminator): st.sharesExiled (rules.js objTest: the cards exiled with the source, 607.2a)
  const SH = / if it shares a card type with a card exiled with (?:this creature|this permanent|~)$/;
  if (SH.test(s)) { const st0 = topQualified(s.replace(SH, ''), at); return st0 && !st0.unread && st0.kind === 'cast_from' && !st0.lands ? Object.assign(st0, { sharesExiled: true }) : st0 && st0.unread ? st0 : null; }
  // e2 (The Fourth Doctor): "Once each turn, you may play a historic land or cast a historic spell from the top of your library.
  // When you do, create a Food token.": one use a turn, land or spell (Game#topLand / #playLand, castFromOptions), and the
  // reflexive token on that use (st.whenToken)
  { const ol = /^(?:[a-z' .?]+ — )?once each turn, you may play an? (historic |snow )?land or cast an? ([a-z]+) spell from the top of your library$/.exec(s.replace(/\s*\([^)]*\)\s*$/, '').replace(/\. when you do, create an? (?:food|treasure|clue) token\.?$/, '').replace(/\.$/, ''));
    if (ol && (!ol[1] || ol[1].trim() === ol[2])) {
      const wt = /(?:^|\. )when you do, create an? (food|treasure|clue) token\.?$/.exec(String(at || '').replace(/\s*\([^)]*\)\s*$/, '').trim());
      const rest = String(at || '').replace(/\s*\([^)]*\)\s*$/, '').replace(/^(?:[a-z' .?]+ — )?once each turn, you may play an? (?:historic |snow )?land or cast an? [a-z]+ spell from the top of your library\.?\s*/, '').replace(/^when you do, create an? (?:food|treasure|clue) token\.?$/, '').trim();
      if (rest) return { unread: 'rider' };
      const st = { kind: 'cast_from', zone: 'library', lands: true, once: true, words: [ol[2]] };
      if (ol[1]) st.landWords = [ol[1].trim()];
      if (wt) st.whenToken = wt[1].charAt(0).toUpperCase() + wt[1].slice(1);
      return st; } }
  // t326 (Zefram Cochrane, Warp Pioneer): "Once during each of your turns, you may cast an artifact spell from the top of your library.":
  // once each turn, and only during its controller's turns (st.yourTurn: Game#castFromOptions)
  const yt = /^once during each of your turns, /.test(s); if (yt) s = s.replace(/^once during each of your turns, /, 'once each turn, ');
  const m = /^(once each turn, )?you may (play (historic |snow )?lands and )?cast (?:an? )?([a-z, /]*?)\s*spells?((?: with [a-z0-9 ]+?| of the chosen type)?) from the top of your library$/.exec(s);
  if (!m) return null;
  // T8: "If you cast a creature spell this way, it gains haste until end of turn" (Thundermane Dragon): st.hasteEot (Game#castFromOptions)
  const HASTE_RIDER = /\s*if you cast a creature spell this way, it gains haste until end of turn\.?/;
  const hasteEot = HASTE_RIDER.test(at);
  // T114: "If you cast a spell this way, you may cast it as though it had flash" (Elsha of the Infinite): st.flashRider (Game#flashOk)
  const FLASH_RIDER = /\s*if you cast a spell this way, you may cast it as though it had flash\.?/;
  const flashRider = FLASH_RIDER.test(at);
  const words = m[4] ? m[4].split(/,? or |,? and |, |\/| and\/or /).map(x => x.trim()).filter(Boolean) : null;
  if (words && words.some(x => !/^[a-z]+$/.test(x))) return null;
  // T130: a counter rider on the spells cast this way (Mikey & Don: "If you cast a creature spell this way, that creature enters
  // with an additional +1/+1 counter on it"): castRider; any other rider on what was cast this way: not read
  const rider = castRider(at.replace(HASTE_RIDER, ' ').replace(FLASH_RIDER, ' '), words || []);   // (train: t114's flash rider is read beside t130's riders)
  if (!rider || rider.entersTapped) return { unread: 'rider' };
  const st = Object.assign({ kind: 'cast_from', zone: 'library', lands: !!m[2], words: words && words.length ? words : null }, rider);
  if (hasteEot) st.hasteEot = true;
  if (flashRider) st.flashRider = true;
  if (m[1]) st.once = true;
  if (yt) st.yourTurn = true;
  if (m[3]) st.landWords = [m[3].trim()];   // (T130: 'snow' lands, Isu: a supertype)
  const q = m[5].trim();
  let c;
  if (!q) return st;
  if ((c = /^with (power|mana value) (\d+) or (greater|less)$/.exec(q))) { st[c[1] === 'power' ? 'powCmp' : 'mvCmp'] = { op: c[3] === 'greater' ? '>=' : '<=', n: +c[2] }; return st; }
  if ((c = /^with ([a-z]+)(?: or ([a-z]+))?$/.exec(q)) && ['flash', 'flying', 'haste', 'trample', 'deathtouch', 'lifelink', 'vigilance', 'reach', 'defender'].includes(c[1])) { st.kws = [c[1], c[2]].filter(Boolean); return st; }
  if (q === 'of the chosen type') { st.chosen = true; return st; }
  return null;
}

// T130: the rider on what a standing cast-from permission casts, its own sentence in the card's text: "If you cast a spell this
// way, that <kind> enters tapped" (Edgar) / "… enters with a finality counter on it" (Overflow Submatrix, Leonardo, Noctis) / "If
// you cast a creature spell this way, that creature enters with an additional +1/+1 counter on it" (Mikey & Don). `kinds` = the
// permission's own kind words; "that <kind>" must name them (or the rider's own "a creature spell"). Returns {} (no rider), the
// fields for st (entersTapped / castCounters + castCountersType), or null (another rider: the permission stays unread).
const CAST_RIDER = /(?:^|[.\n] *)if you cast an? (?:([a-z]+) )?spell this way, that ([a-z]+(?: [a-z]+)?) enters(?: the battlefield)? (tapped|with an? (additional )?(finality|\+1\/\+1|shield) counter on it)\.?(?=$|[\n (])/;
function castRider(dt, kinds) {
  const t = String(dt || ''), m = CAST_RIDER.exec(t), rest = m ? t.replace(CAST_RIDER, ' ') : t;
  if (/\bif you cast [^.]* this way\b/.test(rest)) return null;
  if (!m) return {};
  const ks = [].concat(kinds || []).join(' ');
  if (m[1] ? m[2] !== m[1] : m[2] !== ks && !(kinds || []).includes(m[2])) return null;
  if (m[3] === 'tapped') return m[1] ? null : { entersTapped: true };
  return { castCounters: { [m[5]]: 1 }, castCountersType: m[1] || null };
}

// T177: "Once during each of your turns, you may cast <a spell | an <kinds> spell> from your hand [or the top of your library]
// without paying its mana cost" (One with the Multiverse, Zaffai and the Tempests): a standing permission, once in each of your
// turns (one use whichever zone it came from), free (Game#castFromOptions zone 'hand' / 'hand_top', st.free)
function onceFree(at) {
  const m = /^once during each of your turns, you may cast (?:a|an) (?:([a-z]+(?: or [a-z]+)*) )?spell from your hand( or the top of your library)? without paying its mana cost\.?$/.exec(String(at || '').trim());
  if (!m) return null;
  const words = m[1] ? m[1].split(' or ') : null;
  // (e2: a creature type among the words, "a noncreature or Robot spell" (Vision, Spectral Synthezoid): rules.js typeTest
  // matches it against the card's subtypes)
  if (words && !words.every(x => ['creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'noncreature', 'permanent'].includes(x) || require('./words_only').isCreatureType(x))) return null;
  return { kind: 'cast_from', zone: m[2] ? 'hand_top' : 'hand', once: true, yourTurn: true, free: true, words };
}

// T189: "Once during each of your turns, you may play a land from your graveyard or cast a <kinds> spell [with mana value N or
// less] from your graveyard[. If you do, it gains "<granted ability>".]" (Serra Paragon): one standing permission, once in each of
// your turns whichever was used (key 'cf'+id, lands through Game#gyLands); st.gains = the granted ability's words, done by the
// grant_ability effect beside it (rules.js classifyStatic st.gainRec; Game#_entered gives it to what was played or cast this way)
function onceLandOrCast(at) {
  // c5c34c (The Eighth Doctor): "play a historic land or cast a historic permanent spell from your graveyard. If you do, it gains "If this
  // permanent would leave the battlefield, exile it instead …"": historic only (rules.js landTest / permOnly), and what was played or
  // cast this way is exiled if it would leave (Game#_entered castLeaveExile, Game#move exileInstead)
  if (/^once during each of your turns, you may play a historic land or cast a historic permanent spell from your graveyard\. if you do, it gains "if this permanent would leave the battlefield, exile it instead of putting it anywhere else\.?"\.?$/.test(String(at || '').trim()))
    return { kind: 'cast_from', zone: 'graveyard', once: true, yourTurn: true, lands: true, landsOwn: true, landWords: ['historic'], words: ['historic'], permOnly: true, leaveExile: true };
  // T326 (The Holodeck): "Once during each of your turns, you may play a permanent card you own from outside the game or from your
  // graveyard.": a Commander game has no cards outside the game (read/search_library.js 'outside'), so the graveyard: a land or a
  // permanent spell, once in each of your turns
  if (/^once during each of your turns, you may play a permanent card you own from outside the game or from your graveyard\.?$/.test(String(at || '').trim()))
    return { kind: 'cast_from', zone: 'graveyard', once: true, yourTurn: true, lands: true, landsOwn: true, words: ['permanent'], permOnly: true, holo: true };
  const m = /^once during each of your turns, you may play a land from your graveyard or cast (?:a|an) ([a-z]+(?: or [a-z]+)*) spell( with mana value (\d+) or less)? from your graveyard\.(?: if you do, it gains "([^"]+)"\.?)?$/.exec(String(at || '').trim());
  if (!m) return null;
  const words = m[1].split(' or ');
  if (!words.every(x => ['creature', 'artifact', 'enchantment', 'planeswalker', 'battle', 'permanent'].includes(x))) return null;
  return { kind: 'cast_from', zone: 'graveyard', once: true, yourTurn: true, lands: true, landsOwn: true, words, mvMax: m[3] ? +m[3] : null, gains: m[4] ? m[4].replace(/\.$/, '') : null };
}

/** T214: the amount words of "with mana value less than or equal to <amount>" when read/amount.js counts them (the card's
 *  own name as "~"), else null. */
function mvAmt(m, def) {
  if (!m) return null;
  let t = m[1].trim();
  if (def) for (const n of [def.name, String(def.name || '').split(' // ')[0], String(def.name || '').split(',')[0]]) if (n && t.includes(lc(n))) t = t.split(lc(n)).join('~');
  const r = require('./amount').read({ kind: 'variable', formula: t });
  return r && !r.unread && r.what !== 'special' && r.what !== 'probe' ? t : null;
}
// ── standing permissions (statics of permanents): rules.js classifyStatic reads rd.st ──
function staticOf(w, at, dt, def) {
  // T214: "As long as ~ is on the battlefield, you may cast Knight spells from your graveyard" (Haakon): a static of the permanent
  // holds only while it is there; the clause adds nothing
  { const AL = /^as long as (?!(?:an?|another|one|two|each|no|any) )(?:~|this [a-z]+|[a-z ,'-]+?) is on the battlefield, (?=you may )/; if (AL.test(w || '') || (!w && AL.test(at || ''))) { w = (w || '').replace(AL, ''); at = (at || '').replace(AL, ''); } }
  // t326 (Zefram Cochrane): the data kept only the head "Once during each of your turns" as the effect's words: the ability's sentence
  if (/^once during each of your turns\.?$/.test(String(w || '').trim()) && /^once during each of your turns, you may cast /.test(String(at || '').trim())) w = null;
  const t = w || at;
  let m;
  // e2 (Falco Spara, Pactweaver): "You may cast spells from the top of your library by removing a counter from a creature you control
  // in addition to paying their other costs" (the data kept only the tail): st.extra on the library permission (Game#castFromOptions:
  // payable now; Game#cast pays it)
  { const fx = /^you may cast spells from the top of your library by (.+) in addition to paying their other costs\.?$/.exec(String(at || '').trim());
    if (fx && (!w || w.replace(/\.$/, '') === fx[1] + ' in addition to paying their other costs')) { const extra = require('./cost').gyExtraParts(fx[1]); if (extra && !extra.unread) return { kind: 'cast_from', zone: 'library', lands: false, words: null, extra }; return null; } }
  { const of = onceFree(at); if (of) return of; }
  { const ol = onceLandOrCast(at); if (ol && (ol.leaveExile || ol.holo)) return ol; }   // c5c34c (The Eighth Doctor: filed as one static, not modes; T326 The Holodeck)
  // e2 (Arcade Gannon: "For Auld Lang Syne — Once during each of your turns, you may cast an artifact or Human spell from your graveyard
  // with mana value less than or equal to the number of quest counters on ~."): once in each of your turns, its mana value capped by
  // that amount as it is cast (rules.js classifyStatic st.mvAmt, counted from the source)
  { const og = MN.head(/once during each of your turns, you may cast (?:a|an) ([a-z]+(?: or [a-z]+)*) spell from your graveyard with mana value less than or equal to (.+?)\.?$/).exec(lc(at || ''));
    if (og) { const am = mvAmt([null, og[2]], def); return am ? { kind: 'cast_from', zone: 'graveyard', once: true, yourTurn: true, lands: false, words: og[1].split(' or '), mvAmt: am } : null; } }
  // T225: "Once during each of your turns, you may cast a spell from your hand by paying life equal to its mana value rather than
  // paying its mana cost" (Access Maze): once in each of your turns, for life (Game#castFromOptions zone 'hand', st.life)
  if (/^once during each of your turns, you may cast a spell from your hand by paying life equal to its mana value rather than paying its mana cost\.?$/.test(String(at || '').trim()) && (!w || /^once during each of your turns, you may cast a spell from your hand by paying life equal to its mana value rather than paying its mana cost\.?$/.test(w)))
    return { kind: 'cast_from', zone: 'hand', once: true, yourTurn: true, life: true, words: null };
  if (/^you may play lands from your graveyard\.?$/.test(t)) return { kind: 'lands_from_graveyard' };
  // T214: "During your turn, you may play cards from your graveyard" (Hades, Sorcerer of Eld), "You may play lands and cast spells
  // from your graveyard": any number, lands and spells (Game#gyLands gyLandPerms, castFromOptions)
  if ((m = /^(during your turn, )?you may play (?:cards|lands and cast spells) from your graveyard\.?$/.exec(t)) && (!w || !at || at.replace(/\.$/, '') === t.replace(/\.$/, '') || /^(during your turn, )?you may play (?:cards|lands and cast spells) from your graveyard\.?$/.test(at.replace(/^[^—]*— /, ''))))
    return { kind: 'cast_from', zone: 'graveyard', lands: true, landsOwn: true, yourTurn: !!m[1], words: null };
  if ((m = /^you may play ([a-z]+?)(?:s| lands) from your graveyard\.?$/.exec(t)) && m[1] !== 'land') return { kind: 'cast_from', zone: 'graveyard', lands: true, landsOwn: true, words: [], landSub: m[1] };
  { const tq = topQualified(t, at); if (tq && !tq.unread) return tq; }
  if ((m = /(?:you may |^)(play lands and )?cast ([a-z, ]+?) spells from the top of your library/.exec(t))) {
    const words = m[2].replace(/ spells\b/g, '').split(/,? and |, | or |\/| and\/or /).map(x => x.trim()).filter(Boolean);
    if (words.some(x => !/^[a-z]+$/.test(x))) return null;
    // T326 day D (Galea, Kindler of Hope): "… When you cast an Equipment spell this way, it gains "When this Equipment enters, attach
    // it to target creature you control."": st.gains / st.gainSub, done by the grant_ability beside it (rules.js gainOf; Game#
    // castFromOptions stamps castGain on a spell of that subtype; Game#_entered gives it the trigger)
    const gm = /\bwhen you cast an? ([a-z]+) spell this way, it gains "([^"]+)"\.?$/.exec(lc(at || ''));
    if (gm && words.includes(gm[1])) return { kind: 'cast_from', zone: 'library', lands: !!m[1], words, gains: gm[2].replace(/\.$/, ''), gainSub: gm[1] };
    return { kind: 'cast_from', zone: 'library', lands: !!m[1], words };
  }
  // T20: "you may play cards from the top of your library" (Fortune Teller's Talent): lands and spells, any of them
  if (/^you may play (?:cards from the top of your library|the top card of your library)\.?$/.test(t)) return { kind: 'cast_from', zone: 'library', lands: true, words: null };   // T326: "you may play the top card of your library" (The Lunar Whale, under its "as long as")
  if ((m = /you may (play lands and )?cast spells from the top of your library/.exec(t))) return { kind: 'cast_from', zone: 'library', lands: !!m[1], words: null, life: /pay life equal to its mana value rather than/.test(at + ' ' + t) };
  // trip3 (Abandoned Sarcophagus): "You may cast spells that have a cycling ability from your graveyard": any number, each a card
  // with a cycling keyword of any kind (rules.js st.cycling)
  if (/^you may cast spells that have a cycling ability from your graveyard\.?$/.test(t)) return { kind: 'cast_from', zone: 'graveyard', lands: false, words: null, cycling: true };
  // P15e: "You may [play lands and] cast Insect spells from your graveyard" (Zask): any number, each a card of those types or
  // subtypes, as its type allows (the lands are their own effect); no rider in the sentence
  if ((m = /^(?:you may )?(?:play lands and )?cast ([a-z]+(?: and [a-z]+)?) spells from your graveyard\.?$/.exec(t)) && /^you may (?:play lands and )?cast [a-z]+(?: and [a-z]+)? spells from your graveyard\.?$/.test(at))
    return { kind: 'cast_from', zone: 'graveyard', words: m[1].split(' and ') };
  // T24: the same with Kess's rider, "If a spell cast this way would be put into your graveyard, exile it instead" (Jaya Ballard's
  // emblem): st.exileAfter (Game#castFromOptions)
  { const XR = / if a spell cast this way would be put into (?:a|your) graveyard, exile it instead\.?$/;
    if (XR.test(t) && XR.test(at) && (m = /^(?:you may )?cast ([a-z]+(?: and [a-z]+)?) spells from your graveyard\.?$/.exec(t.replace(XR, ''))) && /^you may cast [a-z]+(?: and [a-z]+)? spells from your graveyard\.?$/.test(at.replace(XR, '')))
      return { kind: 'cast_from', zone: 'graveyard', words: m[1].split(' and '), exileAfter: true }; }
  // T130: plural grants on the graveyard, any number of them: "[During your turn, ]you may cast <kinds> spells from your
  // graveyard by <costs> in addition to [paying ]their other costs" (Noctis, Festival of Embers: st.extra as T112) and
  // "[During your turn, ]you may cast <kind> spells with power or toughness N or less from your graveyard" (Leonardo: st.ptMax),
  // each with castRider's rider when the card has one.
  { const s0 = at.replace(/^[^—|]*[—|] /, '').split(/\.(?: |$)/)[0];
    const pg = /^(during your turn, )?you may cast ([a-z]+(?:(?:,| or| and) [a-z]+)*) spells (?:with power or toughness (\d+) or less )?from your graveyard(?: by (.+?) in addition to (?:paying )?their other costs)?$/.exec(s0);
    if (pg && (pg[3] || pg[4]) && (!t || t.replace(/\.$/, '') === s0)) {
      const words = pg[2].split(/,? or |, | and /).map(x => x.trim()).filter(Boolean);
      if (!words.every(w => ['creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'].includes(w))) return null;
      const extra = pg[4] ? require('./cost').gyExtraParts(pg[4]) : null;
      if (extra && extra.unread) return null;
      if (pg[3] && pg[4]) return null;
      const rider = castRider(dt, words);
      if (!rider) return null;
      return Object.assign({ kind: 'cast_from', zone: 'graveyard', yourTurn: !!pg[1], words }, extra ? { extra } : {}, pg[3] ? { ptMax: +pg[3] } : {}, rider);
    } }
  // T112: "Once during each of your turns, you may cast a <kind> spell from your graveyard by <costs> in addition to paying its
  // other costs[. If a spell cast this way would be put into your graveyard, exile it instead.]" (Kotis, Exploration Broodship,
  // Maestros Ascendancy): st.extra, the costs read/cost.js gyExtraParts reads (Game#castFromOptions: payable now, paid as the
  // spell is cast). Any "spell from your graveyard by" sentence is this form's or nobody's (never the plain permission below).
  if (/\bspell from your graveyard by\b/.test(at + ' ' + t)) {
    const g = /^(once during each of your turns, )?you may cast (?:an?|one) ([a-z]+(?:(?:,| or| and) [a-z]+)*) spell from your graveyard by (.+?) in addition to paying its other costs\.?(?: if a spell cast this way would be put into (?:a|your) graveyard, exile it instead\.?)?$/.exec(at.replace(/^[^—|]*[—|] /, ''));
    if (!g) return null;
    const words = g[2].split(/,? or |, | and /).map(x => x.trim()).filter(Boolean);
    if (!words.every(w => ['creature', 'permanent', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle'].includes(w))) return null;
    const extra = require('./cost').gyExtraParts(g[3]);
    if (!extra || extra.unread) return null;
    return { kind: 'cast_from', zone: 'graveyard', once: !!g[1], yourTurn: !!g[1], words, extra, exileAfter: /if a spell cast this way would be put into (?:a|your) graveyard, exile it instead/.test(at) };
  }
  if ((m = /you may cast an? ([a-z]+)(?: (creature|permanent))? spell from your graveyard/.exec(t))) {
    // T115: the rider "If you cast a spell this way, that <kind> enters tapped." (Edgar, Master Machinist), its own sentence in
    // the card's text: st.entersTapped (Game#castFromOptions stamps the cast object, Game#_entered taps it). Any other rider on
    // what was cast this way leaves the permission unread (never a free permission without its rider).
    // T130: the same with a counter rider (Overflow Submatrix's finality counter); "an artifact creature spell" must be both (st.also)
    const rider = castRider(dt, m[2] ? [m[1], m[2]] : [m[1]]);
    if (!rider) return null;
    return Object.assign({ kind: 'cast_from', zone: 'graveyard', once: /once (during )?each/.test(at + ' ' + t), yourTurn: true, words: [m[1]] }, m[2] ? { also: m[2] } : {}, rider);
  }
  if (/once during each of your turns, you may play a land or cast a permanent spell from among cards in your graveyard that were put there from your library this turn/.test(at + ' ' + t))
    return { kind: 'cast_from', zone: 'graveyard', once: true, yourTurn: true, lands: true, landsOwn: true, words: ['permanent'], milled: true };
  // T225: "Once during each of your turns, you may cast a [<kind>] spell from among cards in your graveyard that were milled this
  // turn" (Raul) / "that were put there from anywhere other than the battlefield this turn" (Banon): st.milled 'mill' (Game#mill
  // marks the card) / 'nonbf' (Game#move marks a card that reached the graveyard from any zone but the battlefield)
  if ((m = /^(once during each of your turns, )?you may cast an? (?:([a-z]+) )?spell from among cards in your graveyard that were (milled|put there from anywhere other than the battlefield) this turn\.?$/.exec(at.replace(/^[^—]*— /, '')))
    && (!m[2] || ['creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'permanent', 'noncreature'].includes(m[2])))
    return { kind: 'cast_from', zone: 'graveyard', once: !!m[1], yourTurn: !!m[1], words: m[2] ? [m[2]] : null, milled: m[3] === 'milled' ? 'mill' : 'nonbf' };
  // e2: "You may play lands and cast spells from among cards in your graveyard you've surveilled this turn. If you cast a spell this
  // way, you pay life equal to its mana value rather than paying its mana cost." (Eye of Duskmantle): the cards a surveil put there
  // this turn (st.milled 'surveil': effects.js scryCards marks them), lands with the land play (landsOwn: its objTest), spells for life
  if (/^you may play lands and cast spells from among cards in your graveyard you'?ve surveilled this turn\. if you cast a spell this way, you pay life equal to its mana value rather than paying its mana cost\.?$/.test(at.trim()))
    return { kind: 'cast_from', zone: 'graveyard', lands: true, landsOwn: true, words: null, milled: 'surveil', life: true };
  // T326 (Coram, the Undertaker): "During each of your turns, you may play a land and cast a spell from among cards in graveyards that
  // were put there from libraries this turn": any player's graveyard (anyGy), the cards a library put there this turn (milled 'lib':
  // the owner's turn mark, rules.js), one land (its own once key, landSep) and one spell each of your turns
  if (/^during each of your turns, you may play a land and cast a spell from among cards in graveyards that were put there from libraries this turn\.?$/.test(String(at || '').trim()))
    return { kind: 'cast_from', zone: 'graveyard', once: true, yourTurn: true, lands: true, landsOwn: true, landSep: true, anyGy: true, words: null, milled: 'lib' };
  if (/cast a permanent spell of each permanent type from your graveyard/.test(at + ' ' + t)) return { kind: 'cast_from', zone: 'graveyard', perType: true, yourTurn: true, lands: true, words: ['permanent'] };
  // "Once during each of your turns, you may cast an instant or sorcery spell from your graveyard" (Kess), "an Aura or
  // Equipment spell" (Danitha), "a permanent spell with mana value 2 or less" (Lurrus)
  if ((m = /^(once (?:during )?each (?:of your )?turns?, )?you may cast (?:an?|one) ([a-z]+(?:(?:,| or| and) [a-z]+)*) spell( with mana value (\d+) or less)? from your graveyard\.?$/.exec(at.replace(/^[^—]*— /, '').split('. ')[0].replace(/\.$/, '') + '.'))
    && !/\b(?:as long as|if |during|by paying|rather than|in addition)\b/.test(at.replace(/^[^—]*— /, '').replace(/^once (?:during )?each (?:of your )?turns?, /, '').replace(/if a spell cast this way would be put into (?:a|your) graveyard, exile it instead\.?/, ''))) {
    return { kind: 'cast_from', zone: 'graveyard', once: !!m[1], yourTurn: !!m[1], words: m[2].split(/,? or |, | and /).map(x => x.trim()).filter(Boolean), mvMax: m[4] ? +m[4] : null,
      exileAfter: /if a spell cast this way would be put into (?:a|your) graveyard, exile it instead/.test(at + ' ' + dt) };
  }
  // T20: "During your turn, you may play cards you don't own with stash counters on them from exile, and mana of any type can
  // be spent to cast those spells" (Tinybones, Bauble Burglar): any other player's exiled card with that counter (Game#syncExiledWith
  // borrows it, Game#exilePlayable)
  if ((m = /^(during your turn, )?you may play cards you don'?t own with ([a-z]+) counters on them from exile(, and mana of any type can be spent to cast those spells)?\.?$/.exec(at.split(/\.(?: |$)/)[0] + '.')) && t === (m[0].replace(/^during your turn, /, '').replace(/\.$/, '')))
    return { kind: 'cast_from', zone: 'exile_counter', counter: m[2], notOwn: true, yourTurn: !!m[1], lands: true, words: null, anyMana: !!m[3] };
  // c5c34c (Evelyn, the Covetous): "Once each turn, you may play a card from exile with a collection counter on it if it was exiled by an
  // ability you controlled, and you may spend mana as though it were mana of any color to cast it": any player's card whose counter this
  // player's ability put (o.ctrBy), one land or spell a turn (onceAny: Game#exilePlayable / cast / playLand)
  if ((m = /^once each turn, you may play a card from exile with an? ([a-z]+) counter on it if it was exiled by an ability you controlled, and you may spend mana as though it were mana of any colou?r to cast it\.?$/.exec(at.trim())) && (!t || m[0].replace(/^once each turn, /, '').startsWith(t.replace(/\.$/, '').replace(/^once each turn, /, ''))))
    return { kind: 'cast_from', zone: 'exile_counter', counter: m[1], notOwn: false, ownOnly: false, byYou: true, yourTurn: false, lands: true, words: null, anyMana: true, onceAny: true };
  // c5c34c (Draugr Necromancer): 'You may cast spells from among cards in exile your opponents own with ice counters on them, and you may spend
  // mana from snow sources as though it were mana of any color to cast those spells': other players' cards (Game#syncExiledWith borrows
  // them), spells only; snowAny: a coloured symbol of theirs may also be paid with mana from a snow source (Game#spellCost, mana.js '~S')
  if ((m = /^you may cast spells from among cards in exile your opponents own with ([a-z]+) counters on them(, and you may spend mana from snow sources as though it were mana of any colou?r to cast those spells)?\.?$/.exec(at.trim())) && (!t || m[0].replace(/\.$/, '').startsWith(t.replace(/\.$/, ''))))
    return { kind: 'cast_from', zone: 'exile_counter', counter: m[1], notOwn: true, yourTurn: false, lands: false, words: null, anyMana: false, snowAny: !!m[2] };
  // c5c34c (Haldan, Avid Arcanist): "You may play lands and cast noncreature spells from among cards you exiled that have fetch
  // counters on them, and you may spend mana as though it were mana of any color to cast those spells": any player's card, the
  // counter put by this player (o.ctrBy, effects.js put_counter in exile; Game#exilePlayable byYou)
  if ((m = /^you may play lands and cast noncreature spells from among cards you exiled that have ([a-z]+) counters on them, and you may spend mana as though it were mana of any colou?r to cast those spells\.?$/.exec(at.split(/\.(?: |$)/)[0] + '.')) && (!t || t.replace(/\.$/, '') === m[0].replace(/\.$/, '')))
    return { kind: 'cast_from', zone: 'exile_counter', counter: m[1], notOwn: false, ownOnly: false, byYou: true, notTypes: ['creature'], yourTurn: false, lands: true, words: null, anyMana: true };
  // T225: "You may play lands and cast spells from among cards you own in exile with croak counters on them" (Grolnok): the
  // Tinybones form for the player's own cards (st.ownOnly; Game#exilePlayable)
  if ((m = /^you may play lands and cast spells from among cards you own in exile with ([a-z]+) counters on them\.?$/.exec(at.split(/\.(?: |$)/)[0] + '.')) && (!t || t.replace(/\.$/, '') === m[0].replace(/\.$/, '')))
    return { kind: 'cast_from', zone: 'exile_counter', counter: m[1], notOwn: false, ownOnly: true, yourTurn: false, lands: true, words: null, anyMana: false };
  // "You may play lands and cast spells from among cards exiled with this creature" (Nightveil Specter), "you may play cards
  // exiled with Valgavoth" (during your turn), "and you may spend mana as though it were mana of any color to cast those spells"
  // P15c: "If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost" (Valgavoth): `life`
  const LIFE_RIDER = /\s*if you cast a spell this way, pay life equal to its mana value rather than pay(?:ing)? its mana cost\.?$/;
  const life = LIFE_RIDER.test(at), at2 = at.replace(LIFE_RIDER, '');
  // T8: "During your turn, if an opponent lost life this turn, you may play lands and cast spells from among cards exiled
  // with this enchantment" (Theater of Horrors): a condition read by read/branch.js, asked each time (Game#exilePlayable: when)
  // T82: "During your turn, as long as you've sacrificed a nontoken permanent this turn, you may play cards exiled with this
  // creature" (Evendo Brushrazer): the same, the condition read by read/branch.js
  // c5c34c (Ian Malcolm, Chaotician): "During each player's turn, that player may cast a spell from among the cards they don't own exiled
  // with Ian Malcolm, and mana of any type can be spent to cast it.": every player's permission, on their own turn, for the cards exiled
  // with it that another player owns (Game#exilePlayable / syncExiledWith: eachPlayer, notOwn)
  // trip3 (Share the Spoils): "During each player's turn, that player may play a land or cast a spell from among cards exiled with this
  // enchantment, and they may spend mana as though it were mana of any color to cast that spell. When they do, exile the top card of
  // their library.": every player's permission on their own turn (eachPlayer); each play exiles the top card of that player's library
  // with it (Game#cast / playLand: xwTopSrc)
  if (/^during each player'?s turn, that player may play a land or cast a spell from among cards exiled with (?:~|this enchantment), and they may spend mana as though it were mana of any colou?r to cast that spell\. when they do, exile the top card of their library\.?$/.test(lc(at).trim()))
    return { kind: 'cast_from', zone: 'exile_with', yourTurn: true, lands: true, words: null, anyMana: true, life: false, eachPlayer: true, thenTop: true };
  if (/^during each player'?s turn, that player may cast a spell from among the cards they don'?t own exiled with (?:~|this creature|ian malcolm), and mana of any type can be spent to cast it\.?$/.test(lc(at).replace(/ian malcolm, chaotician/g, 'ian malcolm').trim()))
    return { kind: 'cast_from', zone: 'exile_with', yourTurn: true, lands: false, words: null, anyMana: true, life: false, eachPlayer: true, notOwn: true };
  // T130: "You may look at [the] cards exiled with this <permanent>, and you may play lands and cast spells from among those cards"
  // (Kheru Mind-Eater, Colfenor's Plans: the cards were exiled face down; the look is the look_at's): the same permission
  const LOOK_HEAD = /^you may look at (?:the )?cards exiled with (this [a-z]+|~), and you may play lands and cast spells from among those cards\.?$/;
  if (LOOK_HEAD.test(at2.replace(/^[^—]*— /, '').split(/\.(?: |$)/)[0] + '.') && (!t || /^you may play lands and cast spells from among those cards\.?$/.test(t) || LOOK_HEAD.test(t)))
    return { kind: 'cast_from', zone: 'exile_with', yourTurn: false, lands: true, words: null, anyMana: false, life: false };
  // T225: "You may cast <subtype> creature spells from among cards you own exiled with this creature[. If you cast a spell this way,
  // that creature enters with a finality counter on it.]" (Intrepid Paleontologist): only its owner's cards (st.ownOnly), both
  // words (the subtype and st.also), castRider's rider (Game#exilePlayable stamps it)
  if ((m = /^you may cast ([a-z]+) (creature|artifact) spells from among cards you own exiled with (?:this [a-z]+|~)\.?$/.exec(at2.split(/\.(?: |$)/)[0] + '.')) && (!t || t.replace(/\.$/, '') === m[0].replace(/\.$/, ''))) {
    const rider = castRider(dt, [m[2]]);
    if (!rider || rider.entersTapped) return null;
    return Object.assign({ kind: 'cast_from', zone: 'exile_with', yourTurn: false, lands: false, words: [m[1]], also: m[2], ownOnly: true, anyMana: false, life: false }, rider);
  }
  // e2: "During your turn, you may cast creature spells from among cards you own exiled with this creature by removing three
  // counters from among creatures you control in addition to paying their other costs" (Dawnhand Dissident): its owner's cards,
  // of that type, with the extra costs read/cost.js gyExtraParts reads (Game#exilePlayable: payable now; Game#cast pays them)
  if ((m = /^(during your turn, )?you may cast ((?:non)?(?:creature|artifact|enchantment|instant|sorcery|land|planeswalker)) spells from among cards you own exiled with (?:this [a-z]+|~) by (.+) in addition to paying their other costs\.?$/.exec(at.split(/\.(?: |$)/)[0] + '.')) && (!t || ((core) => [core, core.replace(/ in addition to paying their other costs$/, '')].includes(t.replace(/\.$/, '')))(m[0].replace(/\.$/, '').replace(/^during your turn, /, '')))) {
    const extra = require('./cost').gyExtraParts(m[3]);
    if (!extra || extra.unread) return null;
    return { kind: 'cast_from', zone: 'exile_with', yourTurn: !!m[1], lands: false, words: [m[2]], ownOnly: true, anyMana: false, life: false, extra };
  }
  // e2: "During your turn, you may cast cards exiled with ~ and you may cast them as though they had flash. Mana of any type can be
  // spent to cast those spells." (Azula, Cunning Usurper): spells only, any mana (anyMana), at instant speed (flashRider: Game#flashOk)
  if ((m = /^(during your turn, )?you may cast cards exiled with (?:this [a-z]+|~|[^.,]+?) and you may cast them as though they had flash\. mana of any type can be spent to cast those spells\.?$/.exec(at2.trim())) && (!t || /^(?:during your turn, )?you may cast cards exiled with /.test(t)))
    return { kind: 'cast_from', zone: 'exile_with', yourTurn: !!m[1], lands: false, words: null, anyMana: true, life: false, flashRider: true };
  // e2: "Once each turn, you may cast a spell with mana value less than or equal to <amount> from among cards exiled with ~ this
  // turn without paying its mana cost" (Maralen, Fae Ascendant): one spell a turn (oncePerTurn), the amount counted as it is cast
  // (st.mvAmt, rules.js objTest), only cards it exiled this turn (thisTurn), free (Game#exilePlayable)
  if ((m = /^once each turn, you may cast a spell with mana value less than or equal to (.+?) from among cards exiled with (?:this [a-z]+|~|[^.,]+?) this turn without paying its mana cost\.?$/.exec(at2.trim())) && (!t || /^(?:once each turn, )?you may cast a spell with mana value/.test(t))) {
    const am = mvAmt([null, m[1]], def);
    if (!am) return null;
    return { kind: 'cast_from', zone: 'exile_with', yourTurn: false, lands: false, words: null, anyMana: false, life: false, oncePerTurn: true, mvAmt: am, thisTurn: true, free: true };
  }
  // trip3 (Kotose, the Silent Spider): "For as long as you control Kotose, you may play one of the exiled cards, and you may spend mana
  // as though it were mana of any color to cast it.": the cards its enters ability exiled (linked: read/exile.js marks, read/search_library.js
  // link), one of them ever (onceEver: Game#exilePlayable / #cast / #playLand), any mana; only while it is on the battlefield
  if (/^for as long as you control (?:~|this [a-z]+|[^,]+), you may play one of the exiled cards, and you may spend mana as though it were mana of any colou?r to cast it\.?$/.test(at2.trim()) && (!t || /^for as long as you control [^,]+, you may play one of the exiled cards\b/.test(t)))
    return { kind: 'cast_from', zone: 'exile_with', yourTurn: false, lands: true, words: null, anyMana: true, life: false, onceEver: true };
  // c5c34c (Hauken's Insight): "Once during each of your turns, you may play a land or cast a spell from among the cards exiled with this
  // permanent without paying its mana cost.": one land or spell a turn in all (onceAny: Game#exilePlayable / cast / playLand), free
  if (/^once during each of your turns, you may play a land or cast a spell from among the cards exiled with (?:this permanent|~) without paying its mana cost\.?$/.test(at2.trim()))
    return { kind: 'cast_from', zone: 'exile_with', yourTurn: true, lands: true, words: null, anyMana: false, life: false, free: true, onceAny: true };
  // c5c34c (Pick Up the Pace): "You may play cards exiled with this enchantment as long as you attacked this turn.": the condition
  // after the permission (when, read as "if ..."; Game#exilePlayable)
  if ((m = /^you may play cards exiled with (?:this [a-z]+|~) as long as ([^.,]+)\.?$/.exec(at2.trim()))) {
    const RB = require('./branch'), ct = 'if ' + m[1], c = RB.read({ text: ct });
    if (c && c.k !== 'text' && !c.unread) return { kind: 'cast_from', zone: 'exile_with', yourTurn: false, lands: true, words: null, anyMana: false, life: false, when: { text: ct } };
  }
  // tw a35 (Null Summoner: "Threshold — As long as there are seven or more cards in your graveyard, you may cast the exiled card, and mana
  // of any type can be spent to cast that spell."): the card its own enters trigger exiled ("Exile that card"), the condition asked each time
  if ((m = /^(?:[a-z ]+ — )?as long as ([^,]+), you may cast the exiled card, and mana of any type can be spent to cast that spell\.?$/.exec(at2.trim())) && /\bexile that card\./.test(lc((def && def.text) || ''))) {
    const RB = require('./branch'), ct = 'if ' + m[1], c = RB.read({ text: ct });
    if (c && c.k !== 'text' && !c.unread) return { kind: 'cast_from', zone: 'exile_with', yourTurn: false, lands: false, words: null, anyMana: true, life: false, when: { text: ct } };
  }
  if ((m = /^(during your turn, )?(?:(if|as long as) ([^,]+), )?you may (play lands and cast spells from among cards|play cards|cast spells from among cards|play lands from among cards) exiled with (?:this [a-z]+|~|[^.,]+?)(?:,? and you may spend mana as though it were mana of any colou?r to cast (?:those|that|them|these) spells?)?\.?$/.exec(at2.replace(/^[^—]*— /, '').split(/\.(?: |$)/)[0] + '.'))
    && !/\b(?:as long as|rather than|in addition|if you cast a spell this way, pay)\b/.test(m[3] ? at2.replace(m[2] + ' ' + m[3] + ',', '') : at2)) {
    let when = null;
    if (m[3]) { const ct = m[2] + ' ' + m[3], RB = require('./branch'), c = RB.read({ text: ct }); if (!c || c.k === 'text' || c.unread) return null; when = { text: ct }; }
    // (T326 batch 12, Hedonist's Trove: "You may play lands from among cards exiled with this enchantment." lands only, landsOnly; "You
    // may cast spells from among …. You can't cast more than one spell this way each turn." one spell a turn, oncePerTurn: Game#exilePlayable)
    const once = /\byou can'?t cast more than one spell this way each turn\.?$/.test(at2.trim());
    return Object.assign({ kind: 'cast_from', zone: 'exile_with', yourTurn: !!m[1], lands: /^play/.test(m[4]), words: null, anyMana: ANY_MANA.test(at2), life }, when ? { when } : {}, /^play lands from/.test(m[4]) ? { landsOnly: true } : {}, once ? { oncePerTurn: true } : {});
  }
  return null;
}

/** T326 (Summons of Saruman): the data filed a piece of this effect's own words as its condition ("an instant or sorcery spell with
 *  mana value X or less from among them"): no condition, the words already read (rd.condRead) */
const WORD_CMD = /^look at target opponent's hand and choose a card from it\. you control that player until .+? finishes resolving\. the player plays that card if able\. while doing so, the player can activate mana abilities only if they're from lands that player controls and only if mana they produce is spent to activate other mana abilities of lands the player controls and\/or to play that card\. if the chosen card is cast as a spell, you control the player while that spell is resolving\.?$/;
function read(e, a, def, nested) {
  if (e && e.rdBy === 'roll_die' && e.rd && e.rd.form === 'by') return e.rd;   // T326 (Priority Boarding: read/roll_die.js dieRevealPlay)
  if (e && e.rdBy === 'search_library') return (e.rd = { form: 'by', by: 'search_library' });
  // e3e415 (Aether Searcher): "You may cast it without paying its mana cost. …" after a search for a card with a name noted in a draft:
  // no name was noted (read/draft.js; read/search_library.js find.draftNoted), so the search finds nothing and there is nothing to cast
  if (e && e.op === 'play_from_zone' && /^you may cast it without paying its mana cost\b/i.test(String(e.text || '').trim()) && a && (a.effects || []).some(x => x && x.op === 'search_library' && require('./draft').noted(x.text))) return (e.rd = { form: 'by', by: 'draft' });   // trip3 (Rootweaver Druid): the search's own puts (read/search_library.js gift_lands)
  // trip3 (Xanathar, Guild Kingpin): "… choose target opponent. Until end of turn, … you may play the top card of their library, and you may
  // spend mana as though it were mana of any color to cast spells this way.": this turn, that player's top card, played as this player's
  // (Game#oppTopPlay: castFromOptions, playLand, the pilot's land and cast choices; live/legal.js)
  if (e && e.op === 'play_from_zone' && e.zone_from === 'library' && e.target && e.target.object && e.target.object.controller === 'opp' && /\buntil end of turn, that player can't cast spells, you may look at the top card of their library any time, you may play the top card of their library, and you may spend mana as though it were mana of any color to cast spells this way\b/.test(lc((a && a.text) || (def && def.text)))) return { key: 'opp_top', form: 'opp_top', anyMana: true, dur: 'turn' };
  // trip3 (Sen Triplets): "… You may play lands and cast spells from that player's hand this turn.": the chosen opponent's hand, this
  // turn, played as this player's (Game#oppHandPlay, Game#oppPlayCards)
  if (e && e.op === 'play_from_zone' && e.zone_from === 'hand' && /^at the beginning of your upkeep, choose target opponent\. this turn, that player can'?t cast spells or activate abilities and plays with their hand revealed\. you may play lands and cast spells from that player'?s hand this turn\.?$/.test(lc((a && a.text) || (def && def.text)))) return { key: 'opp_hand', form: 'opp_hand', dur: 'turn' };
  const r = readCore(e, a, def, nested);
  // D4f (Triple Triad): "the card you own exiled this way and each other card exiled this way with lesser mana value than it" (effects.js permit)
  if (r && r.form === 'permit' && /\bthe card you own exiled this way and each other card exiled this way with lesser mana value than it\b/i.test(String((e && e.text) || ''))) r.lessThanOwn = true;
  const c = e && e.condition && lc(String(e.condition.text || '').trim()).replace(/\.$/, '');
  if (r && r.form && r.form !== 'unread' && !r.unread && c && c.length > 12 && !/^(?:if|when|whenever|unless|as long as|during|only)\b/.test(c) && lc(e.text).includes(c)) r.condRead = true;
  return r;
}
function readCore(e, a, def, nested) {
  if (!e || e.op !== 'play_from_zone') return null;
  const own = lc(e.text).replace(/\.$/, '');
  const at = lc(a && a.text);
  const f = (e.target && e.target.object) || {};
  const key = (nested ? 'n|' : '') + own + '|' + at.length + '|' + ((e.target && e.target.who) || '') + '|' + (e.zone_from || '') + '>' + (e.zone_to || '') + '|' + (f.text || '') + '|' + (e.duration || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = { key, own, words: own || at, form: null };
  e.rd = rd;
  // trip3: "open an Attraction" / "open two Attractions" and their reminder "put the top card of your Attraction deck onto the
  // battlefield" (701.51a): no player has an Attraction deck, so nothing is opened (read/attraction.js; effects.js 'attraction')
  if (require('./attraction').isOpen(own)) { rd.form = 'attraction'; return rd; }
  // c5c34c (Kylox's Voltstrider): "Whenever this Vehicle attacks, you may cast an instant or sorcery spell from among cards exiled with it.
  // If that spell would be put into a graveyard, put it on the bottom of its owner's library instead.": one of the cards its collect
  // evidence exiled (kwaction.js link), now, paid; the rider sends the spell to the library's bottom (effects.js castPaidNow bottomAfter)
  if (own === 'you may cast an instant or sorcery spell from among cards exiled with it' && /^whenever this vehicle attacks, you may cast an instant or sorcery spell from among cards exiled with it\. if that spell would be put into a graveyard, put it on the bottom of its owner'?s library instead\.?$/.test(at.trim())) {
    Object.assign(rd, { form: 'cast_now', pool: 'exiled_with', free: false, max: 1, types: ['instant', 'sorcery'], bottomAfter: true }); return rd; }
  // c5c34c (Dimensional Breach): "Exile all permanents. For as long as any of those cards remain exiled, at the beginning of each player's
  // upkeep, that player returns one of the exiled cards they own to the battlefield.": a standing upkeep job over the cards the exile
  // beside it moved (effects.js play_from_zone 'breach', Game#breachUpkeep)
  if (/^for as long as any of those cards remain exiled, at the beginning of each player'?s upkeep, that player returns one of the exiled cards they own to the battlefield$/.test(own) && /^exile all permanents\. /.test(at)) { rd.form = 'breach'; return rd; }
  // T326 (Evershrike): "{X}{W/B}{W/B}: Return this card from your graveyard to the battlefield. You may put an Aura card with mana value X
  // or less from your hand onto the battlefield attached to it. If you don't, exile this creature.": an Aura of the hand onto the card
  // just returned, not cast (effects.js play_from_zone 'aura_x_self'; the exile after it is "if you don't")
  if (own === 'you may put an aura card with mana value x or less from your hand onto the battlefield attached to it' && /\breturn this card from your graveyard to the battlefield\. you may put an aura card with mana value x or less from your hand onto the battlefield attached to it\. if you don'?t, exile this creature\b/.test(at)) { rd.form = 'aura_x_self'; rd.may = true; return rd; }
  // trip3 (Chandra, Pyromaster's -7): "You may cast the copies without paying their mana costs" after "copy it three times" (read/copy_spell.js
  // pick_times): the card chosen, cast once per copy (effects.js castNow 'last' times)
  if (/^you may cast the copies without paying their mana costs$/.test(own) && /\bchoose an? (?:instant or sorcery|instant|sorcery) card exiled this way and copy it (?:two|three|four) times\. you may cast the copies without paying their mana costs\.?$/.test(at)) { Object.assign(rd, { form: 'cast_now', pool: 'last', copyAfter: true, max: 1, free: true, times: true }); return rd; }
  // trip3 (Nazgûl Battle-Mace's granted trigger): "Whenever an opponent sacrifices a nontoken permanent, put that card onto the
  // battlefield under your control unless that player pays 3 life": the event's card from that graveyard (effects.js: gain_control's
  // 'gy_evt_put', as Prince of Thralls)
  { const sm = /\bwhenever an opponent sacrifices a nontoken permanent, put that card onto the battlefield under your control unless that player pays (\w+) life\b/.exec(own + ' | ' + at);
    const n = sm ? num(sm[1]) || 0 : 0;
    if (sm && n > 0 && e.zone_from === 'graveyard' && e.zone_to === 'battlefield') { rd.form = 'gy_evt_put'; rd.unlessLife = n; rd.condRead = true; return rd; } }
  // T326 (Apex Observatory): "{T}: The next spell you cast this turn of the chosen type can be cast without paying its mana cost.": a
  // free next-spell cut of the card type chosen as it entered (effects.js play_from_zone 'next_free_chosen'; Game#turnCutsFor)
  if (own === 'can be cast without paying its mana cost' && lc(f.text) === 'the next spell you cast this turn of the chosen type' && /^(?:\{t\}: )?the next spell you cast this turn of the chosen type can be cast without paying its mana cost\.?$/.test(at.trim())) { rd.form = 'next_free_chosen'; return rd; }
  // T3: the words of a free-casting emblem the data also files as a play_from_zone under it (Tamiyo, Field Researcher's −7):
  // the emblem is read and played by grant_ability (read/grant_ability.js EMBLEMS_READ, Game#spellCost)
  // (the emblem's static is handed to this reader as the ability: its whole sentence is Omniscience's, read/cost.js 'omni')
  if (/^(?:you may cast spells from your hand )?without paying their mana costs$/.test(own) && /^you may cast spells from your hand without paying their mana costs\.?$/.test(at)) { rd.form = 'by'; rd.by = 'cost_reduction'; return rd; }
  // e2 (Panglacial Wurm): "While you're searching your library, you may cast this card from your library.": as its owner searches
  // their own library, this card may be cast from it (effects.js search_library searchCast)
  if (/^while you'?re searching your library, you may cast this card from your library\.?$/.test(at) && e.zone_from === 'library') { rd.form = 'by'; rd.by = 'search_cast'; return rd; }
  // e2 (Círdan the Shipwright): "Each player who received no votes may put a permanent card from their hand onto the battlefield":
  // after a vote for players (read/vote.js 'player'), each player no one voted for, from their own hand (effects.js 'novote_put')
  if (/^each player who received no votes may put an? (?:permanent|creature|land|artifact|enchantment) card from their hand onto the battlefield$/.test(own) && (require('./vote').of(a && a.text) || {}).kind === 'player') { rd.form = 'novote_put'; rd.kind = /^each player who received no votes may put an? ([a-z]+)/.exec(own)[1]; return rd; }
  // T344 (Opposition Agent): "You may play those cards for as long as they remain exiled, and you may spend mana as though it were
  // mana of any color to cast them": the cards its search rule exiled (read/gain_control.js searchAgent; effects.js grant)
  if (/^you may play those cards for as long as they remain exiled,?$/.test(own) && require('./gain_control').searchAgent(def)) { rd.form = 'by'; rd.by = 'search_agent'; rd.anyMana = true; return rd; }
  // T344 (Tevesh Szat, Doom of Fools −10): "Put all commanders from the command zone onto the battlefield under your control":
  // every player's commanders in the command zone (903.6), each onto your battlefield as its owner's card (effects.js)
  if (e.zone_from === 'command' && /(?:^|\. )put all commanders from the command zone onto the battlefield under your control\.?$/.test(own || at)) { rd.form = 'commanders_in'; return rd; }
  // e2 (Kellan Joins Up): "you may exile a nonland card with mana value 3 or less from your hand. If you do, it becomes plotted": the
  // card just exiled is plotted (Game#plot, 702.170), as read/grant_keyword.js 'plotted' (effects.js)
  if (/^it becomes plotted$/.test(own) && /\byou may exile an? (?:nonland )?card (?:with mana value \d+ or less )?from your hand\. if you do, it becomes plotted\b/.test(at)) { rd.form = 'plotted'; return rd; }
  // e2 (Pyxis of Pandemonium): "… then puts all permanent cards among them onto the battlefield": each player's own cards this
  // permanent exiled (exiledWith), the permanent ones onto the battlefield under their owners' control (effects.js)
  if (/^then puts all permanent cards among them onto the battlefield$/.test(own) && /\beach player turns face up all cards they own exiled with this (?:artifact|enchantment|creature|permanent), then puts all permanent cards among them onto the battlefield\b/.test(at)) { rd.form = 'exiled_with_perms'; return rd; }
  const isStatic = a && a.kind === 'static' && !nested;
  // T28: "You may cast creature spells from your graveyard using their sneak abilities" (Ninja Teen, level 3; the sneak itself is
  // granted by the sentence before it, cards.js def.gySneak): the graveyard sneak cast is Game#ninjutsuOptions' (702.190a, cast
  // in the declare blockers step for the granted cost, returning an unblocked attacker; Class level gated, Game#active minLevel)
  if (isStatic && def && def.gySneak && /^you may cast creature spells from your graveyard using their sneak abilities\.?$/.test(at) && (!own || /^using their sneak abilities$/.test(own))) { rd.form = 'by'; rd.by = 'keyword:sneak'; return rd; }
  // T20: "exile the bottom card of each opponent's library face down. For as long as those cards remain exiled, you may look at
  // them, you may cast permanent spells from among them, and you may spend mana as though it were mana of any color to cast
  // those spells" (Arvinox): the data keeps only the mana sentence here; the permission is the whole sentence's (its look_at is
  // information, read/reveal.js)
  if (!isStatic && /^you may spend mana as though it were mana of any colou?r to cast (?:those|these) spells$/.test(own)
    && /\bfor as long as those cards remain exiled, you may look at them, you may cast permanent spells from among them, and you may spend mana as though it were mana of any colou?r to cast those spells\b/.test(at)) {
    Object.assign(rd, { form: 'permit', verb: 'cast', dur: 'exiled', types: ['artifact', 'creature', 'enchantment', 'planeswalker', 'battle'], anyMana: true, from: 'exile' }); return rd; }
  // T130: "Reveal the top N cards of your library. Put all <kind> cards revealed this way into your hand and the rest …" (Beast Hunt,
  // Lair Delve; Mulch files the same words as a reveal): the pick from among the revealed cards is read/reveal.js's reading
  // (rd.pk, form 'pick'; OPS.play_from_zone hands it to pickLooked like OPS.reveal)
  if (!isStatic || (def && !def.isPermanent)) { const pm = /^put all ([a-z ]+?) cards? revealed this way into your hand$/.exec(own || '');
    if (pm && a && (a.effects || []).some(y => y && y.op === 'reveal' && y !== e)) { const rv = require('./reveal').read({ op: 'reveal', text: e.text, target: e.target, zone_to: 'hand' }, a, def, own);
      if (rv && rv.form === 'pick' && rv.pick === 'among' && rv.n === 'all' && rv.to === 'hand') { rd.form = 'reveal_pick'; rd.pk = Object.assign({}, rv); return rd; } } }
  // T130: "If a spell or ability an opponent controls causes you to discard this card, put it onto the battlefield [with two +1/+1
  // counters on it] instead of putting it into your graveyard" (Obstinate Baloth, Loxodon Smiter, Dodecapod): the replacement is
  // read by read/discard.js oppDiscardLine (def.rdDisc) and applied by Game#discard; the data's put here is that reading's
  if (a && a.kind === 'replacement' && (!own || /^put it onto the battlefield\b.* instead of putting it into your graveyard$/.test(own)) && require('./discard').oppDiscardLine(at)) { rd.form = 'by'; rd.by = 'discard'; return rd; }
  // T130: "If <condition>, you may cast this spell without paying its mana cost" (the Legates) is the card's own alternative cost,
  // which the data files a second time as this static: read/cost.js alternative reads it (kind 'free' with its condition; Game
  // checks the condition as the spell is cast), so this restatement is that reading's
  if (isStatic && def && /^you may cast this spell without paying its mana cost$/.test(own || '') && /^if [^,]+, you may cast this spell without paying its mana cost\.?$/.test(at)
    && (def.alternative || []).some(x => x && lc(x.text).replace(/\.$/, '') === at.replace(/\.$/, '') && (require('./cost').alternative(x, def) || {}).kind === 'free')) { rd.form = 'by'; rd.by = 'cost:alternative'; return rd; }
  // a standing permission first (a permanent's static), then the effect forms
  // T20: "As long as <condition>, you may play cards from the top of your library" (Fortune Teller's Talent, Verge Rangers): the
  // permission read without its head, the condition asked each time it is used (st.when: Game#castFromOptions, Game#topLand);
  // (T326: st.when keeps the printed words, so a name in them reads: branch.js self_alias, The Lunar Whale)
  // the data's condition (a Class's "Level 2; " before it: Game#active's minLevel) is read here when branch.js reads it
  // (k 'text': filter.js answers it; the lock still asks the data's condition, so condRead only for the conditions branch.js names)
  // an ability word before it changes nothing ("Delirium — As long as …, you may play the top card of your library":
  // Muad'Dib, Prophet Foretold; without this the permission was read with no condition)
  if (isStatic) { const cm = /^(?:[a-z' .?]+ — )?(as long as [^,]+), (you may [^.]*)/.exec(at), ct = lc(e.condition && e.condition.text).replace(/^level \d+; /, '');
    if (cm && (!ct || ct === cm[1]) && (!own || own === cm[2])) { const RB = require('./branch'), c = RB.read({ text: cm[1] }); let st = c && !c.unread ? staticOf(cm[2], cm[2], lc(def && def.text)) : null;
      if (st && st.kind === 'lands_from_top') st = { kind: 'cast_from', zone: 'library', lands: true, words: [] };
      if (st && st.kind === 'cast_from' && st.zone === 'library') { rd.form = 'static'; rd.st = Object.assign({}, st, { when: { text: e.condition && lc(e.condition.text).replace(/^level \d+; /, '') === cm[1] ? String(e.condition.text).replace(/^level \d+; /i, '') : cm[1] } }); rd.from = e.zone_from || null; if (e.condition && c.k !== 'text') rd.condRead = true; return rd; } } }
  // e2 (Uba Mask): the permission its draw replacement gives each card it exiles (read/replacement.js EACH_PLAY, Game#drawReplaced play 'while')
  // trip3 (Shared Fate): "… and they may play lands and cast spells from among those cards.": the cards its draw replacement exiled
  // (read/replacement.js SHARED_DRAW, Game#oppPlayCards sharedExiled)
  if (isStatic && /^(?:each player may look at cards they exiled with this enchantment, and )?they may play lands and cast spells from among those cards\.?$/.test(own || at) && require('./replacement').SHARED_DRAW.test(lc(def && def.text))) { rd.form = 'by'; rd.by = 'replacement'; return rd; }
  if (isStatic && require('./replacement').EACH_PLAY.test(own || at) && /\bif a player would draw a card, that player exiles that card face up instead\b/.test(lc(def && def.text))) { rd.form = 'by'; rd.by = 'replacement'; return rd; }
  if (isStatic) { const st = staticOf(own, at, lc(def && def.text), def); if (st) { rd.form = 'static'; rd.st = st; rd.from = e.zone_from || null; return rd; } }
  if (isStatic && (/^you may play lands from the top of your library\.?$/.test(own || at) || /you may play lands from the top of your library\.?$/.test(at) && !own)) { rd.form = 'static'; rd.st = { kind: 'lands_from_top' }; return rd; }
  if (isStatic && /^you may play a land from your graveyard$/.test(own)) { rd.form = 'static'; rd.st = { kind: 'lands_from_graveyard', once: true }; return rd; }
  if (isStatic && !own && /you may play lands from your graveyard\.?$/.test(at)) { rd.form = 'static'; rd.st = { kind: 'lands_from_graveyard' }; return rd; }
  // no words of its own: the ability's sentence that gives the permission (a granted ability's text keeps its quotes)
  const clause = !own && !isStatic ? ((/(?:^|[."]\s*|^[^:."]*:\s*)((?:until [^,]*, )?you may (?:play|cast|put)\b[^."]*)/.exec(at) || [])[1]
    || (/^[^:."]*:\s*(cast any number of [^."]* from your graveyard without paying their mana costs)\.?$/.exec(at) || [])[1]
    // (a417 game 52: Ghalta, Stampede Tyrant's "When Ghalta enters, put any number of creature cards from your hand onto the
    // battlefield.", read as one card: the words after the trigger's comma)
    || (e.zone_from === 'hand' && e.zone_to === 'battlefield' ? (/^(?:when|whenever)[^,."]*,\s*(put (?:any number of|up to (?:two|three|four|five|\d+)) [^."]*? from your hand onto the battlefield[^."]*)\.?$/.exec(at) || [])[1] : '') || '') : '';   // (T326: "−7: Cast any number of red instant and/or sorcery cards from your graveyard …", Chandra Ablaze)   // (T130: or after the ability's cost, "−3: you may cast …")
  if (clause) rd.words = clause;
  classify(e, rd, own || (isStatic ? at : clause), at, def, a);
  // "Choose an exiled card …. You may play it this turn without paying its mana cost." (Dauthi Voidwalker): the choice is this
  // effect's words, read as a permission for the turn; the free play is the next sentence's (filed as a cost_reduction)
  if (rd.form === 'permit' && !rd.free && /^choose an? [a-z ]*card\b/.test(own) && /\. you may (?:play|cast) (?:it|that card) this turn without paying its mana cost\.?$/.test(at)) {
    rd.free = true; if (/\. you may play\b/.test(at)) rd.verb = 'play';
    const ce = /^choose an exiled card an opponent owns with an? ([a-z]+) counter on it$/.exec(own);
    if (ce) rd.chooseExiled = { owner: 'opp', counter: ce[1] }; else { rd.form = 'unread'; rd.unread = 'choose which exiled card: ' + own; } }
  // e2 (Quintorius, Loremaster): "Choose target card exiled with Quintorius. You may cast that card this turn without paying its mana
  // cost. If that spell would be put into a graveyard, put it on the bottom of its owner's library instead.": one card this source
  // exiled (rd.chooseExiled src), free this turn; the rider (read/tuck.js 'by') sends the spell to the library's bottom (rd.bottomAfter)
  if (rd.form === 'permit' && rd.free && def) { const nm = lc(String(def.name || '').split(' // ')[0]), sh = nm.split(',')[0];
    const cq = /^choose target card exiled with (.+?)\. you may cast that card this turn without paying its mana cost$/.exec(own);
    if (cq && ['~', 'this creature', 'this artifact', 'this enchantment', nm, sh].includes(cq[1])) { rd.chooseExiled = { src: true }; rd.dur = 'turn';
      if (/\bif that spell would be put into a graveyard, put it on the bottom of its owner'?s library instead\b/.test(at)) rd.bottomAfter = true; } }
  // "You may play that card … for as long as Intet remains on the battlefield" (Intet, the Dreamer): the permission ends when this
  // permanent leaves (rd.whileSrc: effects.js grant o.playWhile, Game#exilePlayable); the data's condition is those words
  if (rd.form === 'permit' && rd.dur === 'exiled' && def) { const nm = lc(String(def.name || '').split(' // ')[0]).trim(), sh = nm.split(',')[0].trim();
    const self = '(?:this [a-z]+|~' + [nm, sh].filter(x => x.length >= 3).map(x => '|' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('') + ')';
    const RX = new RegExp('for as long as (?:you control ' + self + '|' + self + ' remains on the battlefield)$');
    if (RX.test(own)) { rd.whileSrc = true; if (e.condition && RX.test(lc(e.condition.text).trim().replace(/\.$/, ''))) rd.condRead = true; } }
  // T326: the data's condition is the duration itself ("You may cast that card for as long as it remains exiled, and you may spend
  // colorless mana …", Abstruse Appropriation): rd.dur 'exiled' holds it
  if (rd.form === 'permit' && rd.dur === 'exiled' && e.condition && /^for as long as (?:it|that card|they|those cards) remains? exiled$/.test(lc(e.condition.text).trim().replace(/\.$/, ''))) rd.condRead = true;
  // a permanent's static ability never resolves: only a standing permission (rd.st) or another part's reading does anything
  // trip3 (Fblthp, Lost on the Range): "You may plot nonland cards from the top of your library." (Game#castable plot_exile top; read/keyword.js plotTop)
  if (isStatic && def && def.isPermanent && /^you may plot nonland cards from the top of your library\.?$/.test(lc(own || at).trim()) && require('./keyword').plotTop(def)) { rd.form = 'by'; rd.by = 'plot_top'; delete rd.unread; }
  if (isStatic && def && def.isPermanent && !['static', 'by', 'none'].includes(rd.form)) { rd.unread = 'standing permission: ' + (own || at).slice(0, 140); rd.form = 'unread'; }
  return rd;
}

// The rd of an effect, read now if it has none (an effect the engine builds at runtime).
function of(e, a, def) { return (e && e.rd) || read(e, a, def) || {}; }

function walk(effs, a, def, nested) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    if (e.op === 'play_from_zone') read(e, a, def, nested);
    // the effects of an ability a static grants ("Sliver creatures you control have 'Whenever …, exile … You may play that
    // card this turn'") resolve as that ability's, not as a standing permission
    const inner = nested || (a && a.kind === 'static' && e.op !== 'branch');
    walk(e.sub, a, def, inner); walk([].concat(e.then || []), a, def, inner); walk([].concat(e.else || []), a, def, inner);
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a, def, inner);
  }
  wayExileRider(effs);
  castWayBranch(effs);
}
// T301: "You may cast target … card … from your graveyard. … If you cast a spell this way, put a +1/+1 counter on ~" (Helmut Zemo):
// a branch right after a cast-now that holds that condition is "if the cast before it happened" (k 'cast_way': filter.js
// condition reads ctx.castWayDid, set by the cast-now). Before, the condition was text that answered false: the counter never came.
const CAST_WAY = /^if you cast an? (?:(creature|instant|sorcery|artifact|enchantment|planeswalker) )?spell this way$/;
function castWayBranch(effs) {
  const list = (effs || []).filter(x => x && typeof x === 'object');
  for (let i = 1; i < list.length; i++) {
    const x = list[i];
    // e3e415 (Ogre Battlecaster): "When you cast that spell, this creature gets +X/+0 …" on the effect itself, right after the cast-now
    // (the exile-instead rider between): the reflexive "when" is the cast-now having cast it (603.12; k 'cast_way')
    if (x.op !== 'branch' && x.condition && /^when you cast that spell$/.test(lc(x.condition.text).trim().replace(/[.,]$/, ''))) {
      const pv = list.slice(0, i).reverse().find(y => !(y.op === 'exile' && ((y.rd && y.rd.form === 'replace') || y.rdBy || /^if that spell would be put into a graveyard, exile it instead\.?$/i.test(String(y.text || '').trim()))));
      if (pv && pv.op === 'play_from_zone' && pv.rd && pv.rd.form === 'cast_now') { const rd = { k: 'cast_way', instead: false }; try { Object.defineProperty(rd, '_key', { value: String(x.condition.text), enumerable: false }); x.condition.rd = rd; } catch (_) { /* frozen */ } }
      continue;
    }
    if (x.op !== 'branch' || !x.condition || !CAST_WAY.test(lc(x.condition.text).trim().replace(/[.,]$/, ''))) continue;
    const prev = list.slice(0, i).reverse().find(y => !(y.op === 'exile' && y.rd && y.rd.form === 'replace'));   // (the exile-instead rider sits between)
    if (!prev || prev.op !== 'play_from_zone' || !prev.rd || prev.rd.form !== 'cast_now') continue;
    const ty = CAST_WAY.exec(lc(x.condition.text).trim().replace(/[.,]$/, ''))[1] || null;
    const rd = Object.assign({ k: 'cast_way', instead: false }, ty ? { type: ty } : {});
    try { Object.defineProperty(rd, '_key', { value: String(x.condition.text), enumerable: false }); x.condition.rd = rd; } catch (_) { /* frozen */ }
    // T326: "If you cast a creature spell this way, it gains haste and 'At the beginning of the end step, sacrifice this creature.'"
    // (Strago and Relm): the spell cast keeps both as the permanent it becomes (prev.rd.gains: effects.js cast_now marks the spell,
    // Game#resolve applies them, as a copy's gains, copy_spell.js); the two grants in the branch are the cast-now's words
    { const sub = (x.sub || []).filter(y => y && typeof y === 'object');
      const kw = sub.find(y => y.op === 'grant_keyword' && /^haste$/i.test(String(y.keyword || '')) && !y.duration && y.target && y.target.object && /^that (?:creature )?spell$/i.test(String(y.target.object.text || '')));
      const tr = sub.find(y => y.op === 'grant_ability' && y.granted && y.granted.kind === 'triggered' && y.granted.event === 'end_step' && /^at the beginning of the end step, sacrifice this creature\.?$/i.test(String(y.text || '').trim()));
      if (sub.length && sub.every(y => y === kw || y === tr) && (ty === 'creature' || !ty)) {
        prev.rd.gains = { haste: !!kw, sacEnd: !!tr, type: ty || null };
        const by = (y, v) => Object.defineProperty(y, 'rd', { value: v, enumerable: false, writable: true, configurable: true });
        if (kw) by(kw, { kw: 'haste', until: null, form: 'read_elsewhere', where: 'play_from_zone', by: 'play_from_zone' });
        if (tr) by(tr, { key: 'by:play_from_zone', standing: false, st: null, form: 'by', by: 'play_from_zone', unread: null });
      } }
  }
}
// T194: "If a spell cast this way would be put into your graveyard, exile it instead" filed as its own effect (an exile, or a
// branch holding one) beside the permission it qualifies (Jaya Ballard's emblem, Radiant Scrollwielder, Finale of Promise):
// the permission carries it (rd.exileAfter / rd.st.exileAfter: Game#cast exiles that spell instead), and the rider effect is
// that reading's (rdBy). Only a permission in the same list whose own reading can carry it: a cast-now / graveyard form that
// already set exileAfter from the ability's words, a standing graveyard permission with st.exileAfter, or a permit to cast the
// cards just exiled (effects.js grant: o.playExileAfter, kept to that object).
const WAY_GY = /^if an? (?:[a-z]+(?: or [a-z]+)* )?spell cast this way would be put into (?:your|a) graveyard$/;   // (T326: "a graveyard", Diluvian Primordial: a card from an opponent's graveyard)   // (T326: "an instant or sorcery spell", Scholar of the Lost Trove: rd.exileKinds)
function wayExileRider(effs) {
  const list = (effs || []).filter(x => x && typeof x === 'object');
  for (const x of list) {
    if (!x.condition || !WAY_GY.test(lc(x.condition.text).trim().replace(/[.,]$/, ''))) continue;
    const body = x.op === 'exile' ? [x] : x.op === 'branch' ? [].concat(x.sub || []) : [];
    if (body.length !== 1 || body[0].op !== 'exile' || !/(?:^|, )exile it instead\.?"?$/.test(lc(x.text || (x.rd && x.rd.words) || '').trim())) continue;
    const p = list.concat(list.filter(y => y.op === 'repeat_for_each').flatMap(y => [].concat(y.sub || []))).find(y => y !== x && y.op === 'play_from_zone' && y.rd &&   // (T326: the permission inside "for each opponent, …", Diluvian Primordial)
      ((y.rd.st && y.rd.st.kind === 'cast_from' && y.rd.st.zone === 'graveyard' && y.rd.st.exileAfter) || (y.rd.exileAfter && ['cast_now', 'gy_target', 'gy_one_turn'].includes(y.rd.form)) || (y.rd.form === 'permit' && y.rd.verb === 'cast' && !y.rd.owner)));
    if (!p) continue;
    if (p.rd.form === 'permit') p.rd.exileAfter = true;
    try { Object.defineProperty(x, 'rdBy', { value: 'play_from_zone', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ }
  }
}
function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities', 'cmdAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects, a, def); }
}

const SWAP_TOP = /\bthe owner of target [a-z ]+ shuffles it into their library, then exiles the top card of their library\. if it'?s a land card, they put it onto the battlefield\. otherwise, they may cast it without paying its mana cost\b/;
module.exports = { SWAP_TOP, parse, read, of, durOf, onceFree, onceLandOrCast, CHOOSE_GY_CAST, CONTROLLER_MANIFESTS };
