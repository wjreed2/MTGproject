'use strict';
// Reader for the parts reanimate and return_from_gy (P19, 9 Dec): every wording decision about an effect that returns or puts
// a card from a graveyard (or, for a blink's second half, from exile) to the battlefield, a hand or a library is made here,
// once, when the card is loaded. The handlers (effects.js OPS.reanimate, OPS.return_from_gy, fromGraveyard and runList's
// cases for them) read only the fields written under `e.rd`. read/return_from_gy.js is the same reader for the other op
// (one grammar: the two ops are one sentence shape with a different destination).
//
//   key        the words it was read from (an effect copied with other words is read again)
//   words      the sentence it was read from (its own text, or the ability's sentence when the data gave it none)
//   form       'pick'       cards chosen from a graveyard (targeted or not): `from`, `n`, `upTo`, `any`, `all`, `random`, `totalMv`,
//                           `differentMv`, `milled` (only among the cards a step before milled / revealed)
//              'self'       this card ("return this card from your graveyard"): only while it is in a graveyard
//              'evt'        the card the trigger is about ("return it", "return that card"): the event's object, if it is still
//                           in the graveyard (400.7)
//              'chosen'     the card an earlier "choose target … card" picked (ctx.chosen; Meren, Stitch Together's "that card")
//              'blink'      the second half of a blink: the cards the exile before it took, still in exile (`mine`: "under your
//                           control" keeps an opponent's card off your battlefield)
//              'each_exiled' Living Death: "puts all cards they exiled this way onto the battlefield" (each player's own)
//              'linked'     Faceless Devourer: "return the exiled card", the card its enters ability exiled (607.2a)
//              'ghostform'  Kaya's Ghostform: "return that card" after the event put it into exile
//              'top'        "the top creature card of your graveyard" (Corpse Dance)
//              'aura'       Animate Dead: "return enchanted creature card", the card the Aura was cast at
//              'this_way'   "a creature card put into a/your graveyard this way" (`yours`)
//              'revealed'   filed here but from the library: "put all land cards revealed this way into your hand"
//              'god'        the Ixalan Gods' "return it to the battlefield tapped and transformed under its owner's control"
//                           from its own dies trigger (the card that died, its back face up)
//              'shuffle_gy' "target player shuffles their graveyard into their library"
//              'by'         another part's code does it (`by`)
//              'unread'     not understood: the handler records a gap and does nothing
//   to         'battlefield' | 'hand' | 'library' (top) | 'bottom' | 'shuffle' (shuffled into the library)
//   from       whose graveyard: 'you' | 'any' (a graveyard / graveyards / all graveyards) | 'opp' (an opponent's) | 'that'
//              (that player's: the trigger's player)
//   control    'you' | 'owner' (who controls a permanent put onto the battlefield; 110.2: no controller named = the
//              player who put it there, i.e. you, except for "its owner's")
//   targeted   the cards are targets, chosen as it goes on the stack
//   n          how many: a number, or null when the data's e.n / n_targets says (X, "that many")
//   upTo / any / all / random / totalMv ("with total mana value N or less") / differentMv ("each with a different mana value")
//   tapped, attacking, transformed, faceDownForest, enchantment (Enduring: "It's an enchantment. (It's not a creature.)")
//   addColour  'W'|'U'|'B'|'R'|'G' and addSub: "That creature is a black Zombie in addition to its other colors and types"
//   delay      'end' (at the beginning of the next end step); restDelayed: the rest of the list goes with it (Phelia)
//   wasCreature the data's "if it was a creature" (Enduring: not when it dies as the enchantment)
//   unread     the words when they are not understood

const lc = s => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const NUM = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (w == null ? null : /^\d+$/.test(w) ? +w : NUM[w] != null ? NUM[w] : null);
const NUMW = '(?:an|a|one|two|three|four|five|six|seven|eight|nine|ten|\\d+|x)';
const COLOUR = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };

const RETURN_VERB = /\b(?:return|returns|put|puts|shuffle|shuffles)\b/;
// The sentences of an ability's text that return or put a card somewhere (reminder text and the activation cost removed).
function clausesOf(at) {
  const body = lc(at).replace(/\([^)]*\)/g, '');
  // T326 (S.S. Botany Bay): dotted initials in a name ("s.s.") end no sentence
  const sents = body.split(/(?<=\.)(?<!\b[a-z]\.[a-z]\.)\s+|(?<=\.")\s+(?=[a-z])|\s*•\s*|\n/).map(s => s.trim()).filter(Boolean);
  // T20: "…, choose target <card> in <graveyard> [that …]. Put it onto the battlefield …" (Captain N'ghathrod): one clause
  for (let i = 0; i + 1 < sents.length; i++) if (/(?:^|, )choose (?:up to \w+ )?target [^.]*\bgraveyard\b[^.]*\.$/.test(sents[i]) && /^(?:then )?(?:you may )?(?:put|return) (?:it|that card|them)\b/.test(sents[i + 1])) { sents.splice(i, 2, sents[i] + ' ' + sents[i + 1]); }
  const out = [];
  for (let s of sents) {
    s = s.replace(/^[ivx]+(?:, [ivx]+)* — /, '').replace(/^[+−-]?\d+: /, '').replace(/^[a-z' .-]+ — /, '').trim();
    if (/^[^"]*?:\s/.test(s)) s = s.replace(/^[^"]*?:\s+/, '');
    if (!RETURN_VERB.test(s) || !/\b(?:graveyards?|battlefield|hands?|library|exiled)\b/.test(s)) continue;
    // T326 (Helm of Obedience): a passive "until a creature card or X cards have been put into their graveyard this way" names
    // no return: the sentence is a mill's
    if (!RETURN_VERB.test(s.replace(/\b(?:have|has|had) been put into\b|\b(?:were|was) put into\b/g, ''))) continue;
    // T226: a trigger's own event words ("whenever a creature is put into your graveyard from the battlefield, you may sacrifice
    // this enchantment", Angelic Renewal): the verb is the event's; the effect after the comma returns nothing
    { const tw = /^(?:whenever|when) [^,]+, (.+)$/.exec(s); if (tw && !RETURN_VERB.test(tw[1])) continue; }
    out.push(s);
  }
  return out;
}

const keyOf = (e, a) => lc(e.text).replace(/\.$/, '') + '|' + lc(a && a.text).length + '|' + (e.op || '') + '|' + (e.zone_from || '') + '>' + (e.zone_to || '') + '|' + JSON.stringify((e.target && e.target.object) || null).length + '|' + String((e.condition && e.condition.text) || '').length + '|' + JSON.stringify(e.n || null) + '|' + (e.rdBy || '');

const OPS = new Set(['reanimate', 'return_from_gy']);
const SELF_TICK = /^at the beginning of your upkeep, if this card is exiled with an? ([a-z]+) counter on it, remove an? \1 counter from it\. then if this card has no \1 counters on it, return it to the battlefield\.?$/;
/** T326 (Darigaaz Reincarnated): the counter kind of its "if this card is exiled with an egg counter on it" upkeep, or null. */
function selfTickOf(def) { for (const r of (def && def.triggers) || []) { const m = r && r.a && SELF_TICK.exec(lc(r.a.text).trim()); if (m) return m[1]; } return null; }
const PARENT = new WeakMap();   // an effect inside a branch → that branch (its condition may be the clause's trailing "if …")
function listOf(effs, out) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    out.push(e);
    if (e.op === 'branch') for (const x of e.sub || []) if (x && typeof x === 'object') PARENT.set(x, e);
    listOf(e.sub, out); listOf([].concat(e.then || []), out); listOf([].concat(e.else || []), out);
    if (e.modes && e.modes.options) for (const o of e.modes.options) listOf([].concat(o), out);
  }
  return out;
}

// T326 (Bronzehide Lion): "… return it to the battlefield. It's an Aura enchantment with enchant creature you control and "<ability>," and
// it loses all other abilities.": the quoted ability is the Aura's own (rd.creatureAura; effects.js putBack)
const CREATURE_AURA = /\breturn it to the battlefield\. it'?s an aura enchantment with enchant creature you control and "([^"]+?),?" and it loses all other abilities\.?$/;
const LAND_AURA_GRANTS = /\breturn it to the battlefield\. it'?s an aura enchantment with enchant (forest|island|swamp|mountain|plains|land) you control and "enchanted (?:forest|island|swamp|mountain|plains|land) has '[^']+' and '[^']+'\.?'?"\.?$/;
function read(e, a, def, cl) {
  if (!e || !OPS.has(e.op)) return null;
  const key = keyOf(e, a);
  // c5 (Wood Sage): "… Reveal the top four cards of your library and put all of them with that name into your hand.": the revealed cards
  // with the chosen name (effects.js reanimate 'revealed_named'); the mill after it puts the rest away
  if (e.op === 'return_from_gy' && /^put all of them with that name into your hand\.?$/.test(lc(e.text).trim()) && /\bchoose a creature card name\. reveal the top \w+ cards of your library and put all of them with that name into your hand\. put the rest into your graveyard\b/.test(lc(a && a.text))) return (e.rd = { key, own: lc(e.text).replace(/\.$/, ''), form: 'revealed_named', gy: true, to: 'hand' });
  // c5c34c (Audacious Swap): "If it's a land card, they put it onto the battlefield": the card the owner's exile took, onto that owner's battlefield (effects.js runList)
  if (/^they put it onto the battlefield\.?$/.test(lc(e.text).trim()) && require('./play_from_zone').SWAP_TOP.test(lc((a && a.text) || (def && def.text) || ''))) { e.rd = { key, form: 'by', by: 'owner_swap' }; return e.rd; }
  if (e.rd && e.rd.key === key) return e.rd;
  if (e.op === 'reanimate' && /\bfor each creature that died this way, put a creature card from the graveyard of the player who controlled that creature the last time it became blocked by that wall onto the battlefield under its owner'?s control\b/.test(lc((a && a.text) || (def && def.text) || ''))) { e.rd = { key, form: 'by', by: 'destroy' }; return e.rd; }   // T326 (Glyph of Reincarnation: read/destroy.js wall_blocked_all)
  if (e.op === 'return_from_gy' && e.rdBy === 'exile') return (e.rd = { key, form: 'by', by: 'exile' });   // c5c34c (Phyrexian Grimoire: read/exile.js opp_top2)
  // c5 (Corpse Appraiser): "If a card is put into exile this way, look at the top three cards of your library, then put one of those
  // cards into your hand and the rest into your graveyard.": one of the cards looked at into your hand, the rest into your graveyard
  // (effects.js gyReturn 'looked_hand_gy'; the look before it is read/reveal.js 'top')
  if (e.op === 'return_from_gy' && /^put one of those cards into your hand and the rest into your graveyard\.?$/.test(lc(e.text).trim()) && /\bif a card is put into exile this way, look at the top (two|three|four) cards of your library, then put one of those cards into your hand and the rest into your graveyard\b/.test(lc((a && a.text) || ''))) { e.rd = { key, own: lc(e.text).replace(/\.$/, ''), form: 'looked_hand_gy', n: 1, gy: true, to: 'hand' }; return e.rd; }
  // T326 (Magar of the Magic Strings): "Note the name of target instant or sorcery card in your graveyard and put it onto the battlefield
  // face down. It's a 3/3 creature with "Whenever this creature deals combat damage to a player, …" and "If this creature would leave the
  // battlefield, exile it instead of putting it anywhere else."": the card face down as an N/N creature (Game#putFaceDown as), its name noted
  // (obj.noted), the quoted trigger gained (obj.gained; read/copy_spell.js of 'noted') and the exile instead (obj.exileInstead); the
  // records after it are this one's words (claimed)
  { const ND = /^(?:\{[^}]+\})+: note the name of target instant or sorcery card in your graveyard and put it onto the battlefield face down\. it'?s a (\d+)\/(\d+) creature with "(whenever this creature deals combat damage to a player, [^"]+)" and "if this creature would leave the battlefield, exile it instead of putting it anywhere else\."\.?$/;
    const nm = ND.exec(lc(a && a.text).trim());
    if (nm && e.op === 'reanimate' && /^note the name of target instant or sorcery card in your graveyard and put it onto the battlefield face down\.?$/.test(lc(e.text).trim())) {
      const L = listOf(a.effects, []), i = L.indexOf(e), rest = L.slice(i + 1);
      const trig = rest.find(x => x && x.op === 'grant_ability' && x.granted && x.granted.kind === 'triggered' && x.granted.event === 'deal_combat_damage');
      const ltb = rest.find(x => x && x.op === 'grant_ability' && /^if this creature would leave the battlefield, exile it instead of putting it anywhere else\.?$/i.test(String(x.text || '').trim()));
      if (i >= 0 && trig && ltb) {
        for (const x of rest) if (x && (x.op === 'change_type' || x.op === 'set_pt' || x === ltb || x === trig)) x.rdBy = 'reanimate';
        for (const y of ltb.sub || []) if (y) y.rdBy = 'reanimate';
        return (e.rd = { key, own: lc(e.text).replace(/\.$/, ''), form: 'noted_down', gy: true, pt: nm[1] + '/' + nm[2], trig });
      } } }
  // e3 (Shrouded Lore): "Target opponent chooses a card in your graveyard. You may pay {B}. If you do, repeat this process except
  // that opponent can't choose a card already chosen for ~. Then put the last chosen card into your hand.": the opponent's picks,
  // one more each time the cost is paid, the last to the hand (effects.js gyReturn 'opp_choose_repeat')
  { const m = /^target opponent chooses a card in your graveyard\. you may pay ((?:\{[^}]+\})+)\. if you do, repeat this process except that opponent can'?t choose a card already chosen for [^.]+\. then put the last chosen card into your hand\.?$/.exec(lc(e.text).trim());
    if (m && e.op === 'return_from_gy') return (e.rd = { key, own: lc(e.text).trim().replace(/\.$/, ''), form: 'opp_choose_repeat', cost: m[1].toUpperCase() }); }
  /* c5c34c (Forgotten Lore): the same words filed as a choose, a "you may pay {G}. If you do" branch around the repeat's choose, and
     this return ("Then put the last chosen card into your hand"): the whole sentence is this return's (effects.js 'opp_choose_repeat');
     the choose and the branch are its words (rdBy) */
  { const m = /^target opponent chooses a card in your graveyard\. you may pay ((?:\{[^}]+\})+)\. if you do, repeat this process except that opponent can'?t choose a card already chosen for [^.]+\. then put the last chosen card into your hand\.?$/.exec(lc((a && a.text) || (def && def.text) || '').trim());
    if (m && e.op === 'return_from_gy' && /^then put the last chosen card into your hand\.?$/.test(lc(e.text).trim())) {
      const by = x => { try { Object.defineProperty(x, 'rdBy', { value: 'reanimate', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
      for (const x of listOf((a && a.effects) || [], [])) if (x && x !== e && (x.op === 'choose' || x.op === 'branch')) { by(x); for (const y of x.sub || []) if (y) by(y); }
      return (e.rd = { key, own: lc(e.text).trim().replace(/\.$/, ''), form: 'opp_choose_repeat', cost: m[1].toUpperCase() });
    } }
  // e3 (Split the Spoils): "Exile up to five target permanent cards from your graveyard and separate them into two piles. An opponent
  // chooses one of those piles. Put that pile into your hand and the other into your graveyard.": the cards that exile took, split by
  // their owner, the pile an opponent chooses to the hand, the other back to the graveyard (effects.js gyReturn 'opp_pile')
  if (lc(e.text).replace(/\.$/, '').trim() === 'put that pile into your hand and the other into your graveyard' && /\bfrom your graveyard and separate them into two piles\. an opponent chooses one of those piles\. put that pile into your hand\b/.test(lc((a && a.text) || (def && def.text) || ''))) return (e.rd = { key, own: 'put that pile into your hand and the other into your graveyard', form: 'opp_pile' });
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  let own = lc(e.text).replace(/\.$/, '');
  // tw a3658 game 81 (Borg Queen, Perfection Manifest: "When Borg Queen enters, assimilate target creature card from an opponent's
  // graveyard.", filed with the reminder's "Put it onto the battlefield under your control" as its words, "it" read as the event's):
  // the ability's own "assimilate target … card from … graveyard" is these words
  if (own === 'put it onto the battlefield under your control' && e.target && e.target.n_targets) { const am = /(?:^|, |\. )(assimilate target [a-z ]+? card from (?:an opponent'?s|a|your) graveyard)\.?$/.exec(lc((a && a.text) || '').replace(/\s*\([^)]*\)/g, '').trim()); if (am) own = am[1]; }
  // c5c34c (Builder's Talent): the data's copy of the level 3 trigger's return inside the "{4}{W}: Level 3" grant: the card's own
  // level_up trigger is the return (cards.js rec.minLevel; read/grant_ability.js 'class_level')
  if (!own && a && a.kind === 'activated' && /^(?:\{[^}]+\})+: level \d+\.?$/i.test(String(a.text || '').trim())) return (e.rd = { key, own, form: 'by', by: 'class_level' });
  /* c5c34c (Pure Intentions): "Whenever a spell or ability an opponent controls causes you to discard cards this turn, return those cards
     from your graveyard to your hand.": a rule for this turn (effects.js 'opp_discard_turn'; Game#discard returns them) */
  if (e.op === 'return_from_gy' && /^whenever a spell or ability an opponent controls causes you to discard cards this turn$/i.test(String((e.condition && e.condition.text) || '').trim()) && /^return those cards from your graveyard to your hand\.?$/.test(lc((a && a.text) || String((def && def.text) || '').split('\n')[0]).replace(/^whenever a spell or ability an opponent controls causes you to discard cards this turn, /, '').trim())) return (e.rd = { key, own, form: 'opp_discard_turn', condRead: true });
  // e2 (Sivriss, Nightmare Speaker): the return inside "For each opponent, you mill a card, then return that card from your graveyard to
  // your hand unless that player pays 3 life": the for-each's (read/repeat_for_each.js 'opp_mill_return'), its condition too
  if (!own && e.op === 'return_from_gy' && /\bfor each opponent, you mill a card, then return that card from your graveyard to your hand unless that player pays \d+ life\b/.test(lc(a && a.text))) return (e.rd = { key, own, form: 'by', by: 'repeat_for_each', condRead: true });
  // t326 (Elspeth's Devotee): "search your library and/or graveyard for a card named …, reveal it, and put it into your hand": the data adds a
  // return "if the card is found in your graveyard"; the search beside it looks in both zones and puts the card into the hand (read/search_library.js zones)
  if (!own && e.op === 'return_from_gy' && a && /^if the card is found in your graveyard\.?$/.test(lc(e.condition && e.condition.text).trim()) && (a.effects || []).some(x => x && x.op === 'search_library' && /\bsearch your library and\/or graveyard for\b/.test(lc(x.text || a.text || '')))) return (e.rd = { key, own, form: 'by', by: 'search_library', condRead: true });
  // t326 (Harvest Wurm): "sacrifice it unless you return a basic land card from your graveyard to your hand": the payment of the
  // sacrifice's "unless" (effects.js runList pays it, read/branch.js unlessPick gy_hand), not a step of its own (as Anurid Scavenger's tuck)
  if (!own && e.op === 'return_from_gy' && a) { const um = /\bsacrifice (?:it|this creature|~) (unless you return an? (?:basic )?(?:land|creature|artifact|enchantment) card from your graveyard to your hand)\b/.exec(lc(a.text || ''));
    if (um && require('./clauses').listOf(a.effects || [], []).some(x => x && x.op === 'sacrifice_forced' && x.condition && lc(x.condition.text).trim().replace(/\.$/, '') === um[1])) return (e.rd = { key, own, form: 'by', by: 'unless' }); }
  // T326 (Jeskai Infiltrator): "exile it and the top card of your library in a face-down pile, shuffle that pile, then manifest those
  // cards": the cards those exiles took, each put onto the battlefield face down as a 2/2 (701.40; effects.js gyReturn 'manifest_exiled')
  if (/^then manifest those cards$/.test(own) && /\bexile it and the top (?:card|two cards|three cards) of your library in a face-down pile, shuffle that pile, then manifest those cards\b/.test(lc(a && a.text)) && a && (a.effects || []).filter(x => x && x.op === 'exile').length >= 2) { const r = { key, form: 'manifest_exiled', to: 'battlefield', from: 'you', gy: false }; e.rd = r; return r; }
  // e3 (Tawnos's Coffin): "… return that exiled card to the battlefield under its owner's control tapped with the noted number and kind
  // of counters on it. If you do, return the other exiled cards to the battlefield under their owner's control attached to that
  // permanent.": the card this source's ability exiled (src.coffinRec), tapped, its counters back, then its Auras on it (effects.js
  // gyReturn 'coffin_ret'); the Aura sentence is this one's
  { const cof = /\bexile target creature and all auras attached to it\. note the number and kind of counters that were on that creature\. when this artifact leaves the battlefield or becomes untapped, return that exiled card to the battlefield under its owner'?s control tapped with the noted number and kind of counters on it\. if you do, return the other exiled cards to the battlefield under their owner'?s control attached to that permanent\b/.test(lc((def && def.text) || ''));
    if (cof && /^return that exiled card to the battlefield under its owner'?s control tapped with the noted number and kind of counters on it$/.test(own)) { const r = { key, form: 'coffin_ret', to: 'battlefield', from: 'you', gy: false }; e.rd = r; return r; }
    if (cof && /^return the other exiled cards to the battlefield under their owner'?s control attached to that permanent$/.test(own)) { const r = { key, form: 'by', by: 'reanimate' }; e.rd = r; return r; } }
  // e3 (Write into Being): "Look at the top two cards of your library. Manifest one of those cards, then put the other on the top or
  // bottom of your library.": one of the looked-at cards manifested (701.40), the other placed (effects.js gyReturn 'manifest_looked';
  // the tuck after it is this reading's)
  if (/^manifest one of those cards$/.test(own) && /^look at the top two cards of your library\. manifest one of those cards, then put the other on the top or bottom of your library\.?(?: \(|$)/.test(lc((a && a.text) || (def && def.text)).trim())) {
    for (const x of ((a && a.effects) || [])) if (x && x.op === 'tuck' && x !== e) try { Object.defineProperty(x, 'rdBy', { value: 'reanimate', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:reanimate', form: 'by', by: 'reanimate' }, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    const r = { key, form: 'manifest_looked', to: 'battlefield', from: 'you', gy: false }; e.rd = r; return r; }
  // T326 (Wood Sage): "Choose a creature card name. Reveal the top four cards of your library and put all of them with that name into
  // your hand.": the revealed cards with the chosen name, as Tamiyo's "put all cards with the chosen name from among them" (effects.js
  // gyReturn 'among_lib': search_library 'among'); the reveal is read/reveal.js's
  if (own === 'put all of them with that name into your hand' && /\bchoose an? (?:[a-z]+ )?card name\. reveal the top \w+ cards of your library and put all of them with that name into your hand\b/.test(lc((a && a.text) || (def && def.text) || ''))) { const r = { key, form: 'among_lib', to: 'hand', from: 'you', gy: false, among: { key: key + '|among', form: 'among', may: false, reveal: false, upTo: false, n: 'all', find: { any: true, nameOf: 'chosen' }, to: 'hand', tapped: false, rest: null } }; e.rd = r; return r; }
  // T326 (Revival Experiment): "For each permanent type, return up to one card of that type from your graveyard to the battlefield"
  // (effects.js gyReturn 'per_type')
  if (/^for each permanent type, return up to one card of that type from your graveyard to the battlefield$/.test(own)) { const r = { key, form: 'per_type', to: 'battlefield', from: 'you', gy: true }; e.rd = r; return r; }
  // T326 (Harness Infinity, Morality Shift): "Exchange your hand and graveyard." / "Exchange your graveyard and library. Then shuffle
  // your library.": every card of each zone goes to the other at once, nothing discarded or milled (effects.js gyReturn
  // 'exchange_zones'); the data's discard / mill of the same words is this one's
  { const xm = /^exchange your (hand|graveyard|library) and (hand|graveyard|library)(\. then shuffle your library)?$/.exec(own);
    if (xm && xm[1] !== xm[2] && (xm[1] === 'graveyard' || xm[2] === 'graveyard')) { const r = { key, form: 'exchange_zones', z: [xm[1], xm[2]], shuffle: !!xm[3] || xm[1] === 'library' || xm[2] === 'library' }; e.rd = r; return r; } }
  // T326 (Fang-Druid Summoner): "search your library and/or graveyard for …" filed again as a return of its graveyard half ("and/or
  // graveyard for …"): the search's (read/search_library.js zones library + graveyard)
  // e2 (The Hunger Tide Rises): the whole "search your library and/or graveyard for … and put it onto the battlefield" filed again
  // as a return: the search's, as above
  if (/^search your library and\/or graveyard for\b/.test(own) && a && listOf(a.effects || [], []).some(x => x && x !== e && x.op === 'search_library' && lc(String(x.text || '')).startsWith(own.slice(0, 60)))) { const r = { key, form: 'by', by: 'search_library', condRead: true, gy: true }; e.rd = r; return r; }   // (its condition, the search's cap again, is the search's)
  if (/^and\/or graveyard for\b/.test(own) && a && listOf(a.effects || [], []).some(x => x && x !== e && x.op === 'search_library' && /\bsearch your library and\/or graveyard\b/i.test(String(x.text || '')))) { const r = { key, form: 'by', by: 'search_library' }; e.rd = r; return r; }
  // e2 (Back for Seconds): "Return up to two target creature cards from your graveyard to your hand. If this spell was bargained, you
  // may put one of those cards with mana value 4 or less onto the battlefield instead of putting it into your hand.": one of the
  // cards the return before it took, one that fits, onto the battlefield in place of the hand (effects.js gyReturn 'those_one_bf')
  { const tm = /^you may put one of those cards with mana value (\d+) or less onto the battlefield instead of putting it into your hand$/.exec(own);
    if (tm && /\breturn up to (?:one|two|three) target [a-z ]*cards? from your graveyard to your hand\. if [^,]+, you may put one of those cards with mana value \d+ or less onto the battlefield instead of putting it into your hand\b/.test(lc((a && a.text) || (def && def.text)).replace(/\s+/g, ' '))) { const r = { key, form: 'those_one_bf', mvLe: +tm[1], may: true }; e.rd = r; return r; } }
  // e2 (Assimilate the Wounded): "For each opponent, assimilate up to one target creature card from that player's graveyard that was
  // put there from the battlefield this turn.": up to one such card of each opponent's, onto your battlefield assimilated (effects.js
  // gyReturn 'assim_per_opp'; the data files it with target who each_opponent and the reminder as its own words)
  // t326 (The Weaver King): "Then for each opponent, put a creature card from that player's graveyard that was put there from their library
  // this turn onto the battlefield under your control.": one per opponent, no target (effects.js reanimate 'per_opp_lib'; Game#move gyFromLib)
  if (e.target && e.target.who === 'each_opponent' && /^for each opponent, put an? ([a-z]+) card from that player'?s graveyard that was put there from their library this turn onto the battlefield under your control\.?$/.test(lc(e.text || '').trim())) {
    const r = { key, form: 'per_opp_lib', kind: /^for each opponent, put an? ([a-z]+) card/.exec(lc(e.text).trim())[1], to: 'battlefield', control: 'you', gy: true }; e.rd = r; return r; }
  { const am = /^for each opponent, assimilate up to one target ([a-z]+) card from that player'?s graveyard( that was put there from the battlefield this turn)?\.?$/.exec(lc(a && a.text).replace(/\s*\([^)]*\)/g, '').trim());
    if (am && e.target && e.target.who === 'each_opponent' && (!own || /^assimilate\b/.test(own))) { const r = { key, form: 'assim_per_opp', kind: am[1], thisTurn: !!am[2], to: 'battlefield', control: 'you', assimilate: true, gy: true }; e.rd = r; return r; } }
  // e2 (Borg Cube, Assimilation Assessor): "assimilate a creature card exiled with it": one card this permanent's own exiles marked
  // (read/exile.js marks), its controller's choice, onto the battlefield under their control assimilated (effects.js gyReturn 'assim_exiled')
  { const am = /^assimilate an? ([a-z]+ )?card exiled with (?:it|this [a-z]+)$/.exec(own); if (am) { const r = { key, form: 'assim_exiled', kind: am[1] ? am[1].trim() : null, to: 'battlefield', control: 'you', assimilate: true, gy: false }; e.rd = r; return r; } }
  const ownOk = RETURN_VERB.test(own) && /\b(?:graveyard|battlefield|hand|library|exiled)\b/.test(own);
  let words = (ownOk ? own : lc(cl || own)).replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '').trim();
  // c5 (Mtenda Griffin): "Return this creature to its owner's hand and return target Griffin card from your graveyard to your hand."
  // the clause is the bounce's (read/bounce.js self) and this one's: the words after the "and"
  { const bm = e.op === 'return_from_gy' && /^return this creature to its owner'?s hand and (return target [a-z]+ card from your graveyard to your hand)$/.exec(words);
    if (bm && a && listOf(a.effects, []).some(x => x && x !== e && x.op === 'bounce')) words = bm[1]; }
  // T326 day D (Avatar Destiny: "Return this card to its owner's hand and up to one creature card milled this way to the battlefield
  // under your control."): the data's second object of the same "Return", its own words with no verb: that return, read alone
  if (!ownOk && /^and (?:up to (?:one|two|three) |an? |target )[^.]*? (?:to|onto) (?:the battlefield|your hand)\b/.test(own) && /^(?:then )?return\b/.test(lc(cl || '').trim())) words = 'return ' + own.slice(4);
  // T326 (Nomad Mythmaker): "Put target Aura card from a graveyard onto the battlefield under your control attached to a creature you
  // control." with "attached to a creature you control" filed as an attach after it: the rider is this return's (read/attach.js reRider)
  if (ownOk && a && Array.isArray(a.effects)) { const i = a.effects.indexOf(e), nx = i >= 0 ? a.effects[i + 1] : null;
    if (nx && nx.op === 'attach' && /^attached to a creature you control\.?$/i.test(String(nx.text || '').trim()) && lc(a.text).includes(own + ' attached to a creature you control')) words = words + ' attached to a creature you control'; }
  // c5 (Grim Captain's Call): "Return a Pirate card from your graveyard to your hand, then do the same for Vampire, Dinosaur, and Merfolk.":
  // the data files one return per creature type (its target names the type); each is the plain return of a card of its type
  { const gc = /^return an? ([a-z]+) card from your graveyard to your hand, then do the same for ((?:[a-z]+, )+and [a-z]+)\.?$/.exec(lc(a && a.text).trim());
    const sub = e.op === 'return_from_gy' && e.target && e.target.object && (e.target.object.sub || [])[0];
    if (gc && sub && [gc[1]].concat(gc[2].split(/, (?:and )?/)).includes(lc(sub))) words = 'return a ' + lc(sub) + ' card from your graveyard to your hand'; }
  // "Soulshift 4 (When this creature dies, you may return target Spirit card …)", "Recover {1}{G} (When a creature is put into
  // your graveyard …)": a keyword the engine has no rule of its own for; its reminder text is the sentence
  let wd = words;
  if (!wd && a && /^(?:soulshift|recover)\b[^(]*$/.test(lc(a.text).trim())) {
    const head = lc(a.text).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const km = new RegExp('(?:^|[\\n.] ?)' + head + '\\s*\\(([^)]+)\\)').exec(lc(def && def.text));
    if (km) wd = km[1].replace(/\.$/, '').trim();
  }
  words = wd;
  // c5 (Estrid, the Masked): "Return all non-Aura enchantment cards from your graveyard to the battlefield, then do the same for
  // Aura cards.": the data's two returns, in order; each one's own half (the Auras come back after the others, so they can be
  // attached to them)
  { const sm = /^return all non-aura ([a-z]+) cards from your graveyard to the battlefield, then do the same for aura cards$/.exec(lc(words || ''));
    if (sm) words = own === 'then do the same for aura cards' ? 'return all aura cards from your graveyard to the battlefield' : 'return all non-aura ' + sm[1] + ' cards from your graveyard to the battlefield'; }
  // e2 (Call Damage Control): a mode "• Target artifact card." under "Choose up to two. Return those cards from your graveyard to
  // your hand.": the sentence's verb, the mode's own target in place of "those cards" (read/modal.js returnThose)
  { const tm = /^(target [a-z]+ card)$/.exec(String(own || '').trim());
    if (tm && /^return those cards from your graveyard to your hand$/.test(lc(words || '')) && e.target && e.target.n_targets === 1) words = 'return ' + tm[1] + ' from your graveyard to your hand'; }
  // T326 batch E (Deliver Unto Evil): "Choose up to four target cards in your graveyard. If you control …, return those cards to your
  // hand.": those cards are the targets chosen as it is cast (601.2c), the return a targeted one
  { const ch = /^choose (up to (?:two|three|four|five)) target cards in your graveyard\. if you control [^.]+, return those cards to your hand\b/.exec(lc(a && a.text).trim());
    if (ch && words === 'return those cards to your hand' && e.target && e.target.n_targets) words = 'return ' + ch[1] + ' target cards from your graveyard to your hand'; }
  const rd = { key, own, words, form: null, gy: true };
  // e2 (Queen Kayla bin-Kroog): "You may choose an artifact or creature card with mana value 1 you discarded this way, then do the
  // same for artifact or creature cards with mana values 2 and 3. Return those cards to the battlefield.": of the cards the discard
  // before took (ctx.discarded), up to one of each of those mana values, onto the battlefield (effects.js gyReturn 'mv_ladder')
  { const lw = lc(words || '').replace(/\s+/g, ' ');
    const km = /^(?:you may )?choose an? (artifact or creature|creature|artifact) card with mana value (\d+) you discarded this way, then do the same for (?:artifact or creature|creature|artifact) cards with mana values (\d+) and (\d+)\. return those cards to the battlefield$/.exec(lw);
    if (km && +km[3] === +km[2] + 1 && +km[4] === +km[3] + 1) { Object.assign(rd, { form: 'mv_ladder', kinds: km[1].split(' or '), mvs: [+km[2], +km[3], +km[4]], to: 'battlefield', may: /^you may /.test(lw) }); e.rd = rd; return rd; } }
  // "… creature cards from their graveyard that weren't put there this way" (Bringer of the Last Gift): every other one (effects.js
  // gyReturn notThisWay); the data's condition is these words
  if (/\bthat weren'?t put there this way\b/.test(lc(words))) { rd.notThisWay = true; if (e.condition && /^that weren'?t put there this way\.?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; }
  e.rd = rd;
  // T326 (Diminishing Returns): "Each player shuffles their hand and graveyard into their library." filed as one graveyard
  // return (the hand with no piece of its own): both zones, each player (effects.js gyReturn 'hand_gy_each'; as Timetwister's tuck)
  if (e.op === 'return_from_gy' && e.zone_from === 'graveyard' && /^each player shuffles their hand and graveyard into their library$/.test(lc(words)) && !(a && (a.effects || []).some(x => x && x !== e && x.op === 'tuck'))) { Object.assign(rd, { form: 'hand_gy_each', to: 'library' }); return rd; }
  // T326 (Death or Glory): "Separate all creature cards in your graveyard into two piles. Exile the pile of an opponent's choice and
  // return the other to the battlefield." (effects.js gyReturn 'gy_piles'; the exile is this one's: read/exile.js 'by')
  // T326 (Lucius the Eternal): "When ~ dies, exile it and choose target creature an opponent controls. When that creature leaves the
  // battlefield, return this card from exile to the battlefield under its owner's control.": a delayed trigger linked to the chosen
  // creature (effects.js gyReturn 'exiled_self_ltb'; the choice is its target: read/choose.js by reanimate)
  if (e.op === 'reanimate' && e.condition && /^when that creature leaves the battlefield$/i.test(String(e.condition.text || '').trim()) && /^return this card from exile to the battlefield under its owner'?s control$/.test(lc(words)) && /\bwhen [^.]* dies, exile it and choose target creature an opponent controls\. when that creature leaves the battlefield, return this card from exile to the battlefield under its owner'?s control\b/.test(lc(a && a.text))) { Object.assign(rd, { form: 'exiled_self_ltb', to: 'battlefield', condRead: true }); return rd; }
  // T326 (Darigaaz Reincarnated): "At the beginning of your upkeep, if this card is exiled with an egg counter on it, remove an egg counter
  // from it. Then if this card has no egg counters on it, return it to the battlefield.": its owner's upkeep from exile (Game#suspendUpkeep selfTickOf)
  if (e.op === 'reanimate' && SELF_TICK.test(lc(a && a.text).trim())) { Object.assign(rd, { form: 'by', by: 'self_tick' }); return rd; }
  if (e.op === 'reanimate' && /^return the other to the battlefield$/.test(lc(words)) && /^separate all creature cards in your graveyard into two piles\. exile the pile of an opponent'?s choice and return the other to the battlefield\.?$/.test(lc(a && a.text))) { Object.assign(rd, { form: 'gy_piles', to: 'battlefield' }); return rd; }
  // T326 (Skyship Weatherlight): "Choose a card at random that was exiled with <this>. Put that card into its owner's hand.": one of
  // the cards linked to this source (607.2a, obj.exiledWith: read/search_library.js rd.link), at random (effects.js gyReturn 'exiled_random')
  // T326 (Custodi Squire): "… each player votes for an? <types> card in your graveyard. Return each card with the most votes or tied for
  // most votes to your hand": the cards the vote chose (read/vote.js f.gy; effects.js gyReturn 'voted_gy')
  if (e.op === 'return_from_gy' && /^starting with you, each player votes for an? [a-z, ]+ card in your graveyard\. return each card with the most votes or tied for most votes to your hand\.?$/.test(lc(words).trim())) { Object.assign(rd, { form: 'voted_gy', to: 'hand' }); return rd; }
  if (e.op === 'return_from_gy' && def && def.name && /^choose a card at random (?:that was )?exiled with (?:~|this (?:artifact|creature|enchantment|permanent))(?:\.| and) put that card into its owner'?s hand$/.test(lc(words).split(lc(def.name)).join('~').split(lc(def.name).split(',')[0]).join('~'))) { Object.assign(rd, { form: 'exiled_random', to: 'hand' }); return rd; }
  // T326 batch E (Deliver Unto Evil): "Choose up to four target cards in your graveyard. If you control a Bolas planeswalker, return
  // those cards to your hand. Otherwise, an opponent chooses two of them. Leave the chosen cards in your graveyard and put the rest into
  // your hand.": the targets are the first return's; an opponent (not targeted) chooses two of them to stay (effects.js gyReturn opp_keeps)
  if (e.op === 'return_from_gy' && words === 'put the rest into your hand' && /\bchoose up to (?:two|three|four|five) target cards in your graveyard\b[^]*\botherwise, an opponent chooses (one|two|three) of them\. leave the chosen cards in your graveyard and put the rest into your hand\b/.test(lc((a && a.text) || (def && def.text) || ''))) {
    const m = /\botherwise, an opponent chooses (one|two|three) of them\b/.exec(lc((a && a.text) || (def && def.text) || '')); Object.assign(rd, { form: 'opp_keeps', n: { one: 1, two: 2, three: 3 }[m[1]], to: 'hand' }); return rd; }
  // T224: "Put all commanders you own from the command zone and from your graveyard into your hand" (Campfire), filed as one
  // record per zone (zone_from 'command' / 'graveyard'): each moves the commanders its owner has in that zone (903.9 asks nothing:
  // effects.js gyReturn passes commanderChoice so the move to the hand stands)
  if (e.op === 'return_from_gy' && /^put all commanders you own from the command zone and from your graveyard into your hand$/.test(words) && (e.zone_from === 'command' || e.zone_from === 'graveyard') && e.zone_to === 'hand') {
    Object.assign(rd, { form: 'commanders', zone: e.zone_from, to: 'hand' }); return rd; }
  classify(e, rd, words, lc(a && a.text), def, a);
  // T326 (Old-Growth Troll): "… return it to the battlefield. It's an Aura enchantment with enchant Forest you control and "Enchanted
  // Forest has '<ability>' and '<ability>'."": the data files the Aura sentence (change_type) and each granted ability (grant_ability)
  // apart: they are this return's (rdBy; change_type form 'by'); the Aura enters on a land of that type its controller controls
  // (rd.landAura.grants: the grant_ability effects whose st the Aura gives its land, Game#rules landAuraSts)
  if (e.op === 'reanimate' && a && !rd.landAura && LAND_AURA_GRANTS.test(lc(a.text || '').trim())) {
    const m = LAND_AURA_GRANTS.exec(lc(a.text || '').trim()), gs = (a.effects || []).filter(x => x && x.op === 'grant_ability');
    if (gs.length === 2) { rd.landAura = { type: m[1], grants: true };
      for (const x of gs) Object.defineProperty(x, 'rdBy', { value: 'reanimate', configurable: true, writable: true, enumerable: false }); }
  }
  if (e.op === 'reanimate' && a && !rd.landAura && !rd.creatureAura && CREATURE_AURA.test(lc(a.text || '').trim())) {
    const gs = (a.effects || []).filter(x => x && x.op === 'grant_ability');
    if (gs.length === 1 && gs[0].granted && gs[0].granted.kind === 'activated' && (gs[0].sub || []).length) {
      const g0 = gs[0], tx = String(g0.text || '').trim().replace(/,$/, '');
      rd.creatureAura = { a: { kind: 'activated', cost: Object.assign({}, g0.granted.cost_mana ? { mana: g0.granted.cost_mana } : {}, g0.granted.cost_other ? { other: g0.granted.cost_other } : {}), effects: g0.sub, text: tx + (/[.]$/.test(tx) ? '' : '.') } };
      Object.defineProperty(g0, 'rdBy', { value: 'reanimate', configurable: true, writable: true, enumerable: false }); }
  }
  // T326 (Revivify): "15+ | Return those cards from your graveyard to the battlefield", "those cards" the row before's: the data's own
  // filter ("creature … put there from the battlefield this turn"), every one of them
  if (rd.form === 'evt' && /^return those cards from your graveyard to the battlefield$/.test(String(rd.own || '')) && e.target && e.target.object && /^put there from the battlefield this turn$/i.test(String(e.target.object.text || ''))) { rd.form = 'pick'; rd.obj = 'pick'; rd.all = true; }   return rd;
}

// ── the sentence grammar ──────────────────────────────────────────────────────────────────────────────────────────────
// Modifiers after the destination, in any order: they become fields; anything left over is unread.
const MODS = [
  // T326 (Hans Eriksson): "tapped and attacking defending player or a planeswalker they control": attacking as the source does (attackAs)
  [/^tapped and attacking defending player or a planeswalker they control\b/, rd => { rd.tapped = true; rd.attacking = true; }],
  [/^tapped and attacking\b/, rd => { rd.tapped = true; rd.attacking = true; }],
  [/^tapped and transformed\b/, rd => { rd.tapped = true; rd.transformed = true; }],
  [/^tapped\b/, rd => { rd.tapped = true; }],
  [/^transformed\b/, rd => { rd.transformed = true; }],
  [/^flipped\b/, rd => { rd.flipped = true; }],   // trip3 (Homura, Human Ascendant): a flip card comes back with its flipped half up (710; effects.js putBack)
  [/^converted\b/, rd => { rd.transformed = true; }],   // c5c34c (Optimus Prime, Hero): convert is transform (701.50a)
  // T313 (Deathmist Raptor): "… to the battlefield face up or face down": its controller chooses as it enters (effects.js putBack0;
  // face down only a card with morph / megamorph / disguise, 702.37 / 702.168: the cost that turns it up)
  [/^face up or face down\b/, rd => { rd.faceUpOrDown = true; }],
  [/^face down\b/, rd => { rd.faceDown = true; }],
  [/^under your control\b/, rd => { rd.control = 'you'; }],
  [/^under (?:its|their) owners?'?'? control\b/, rd => { rd.control = 'owner'; }],
  [/^under (?:its|their) owner'?s'? control\b/, rd => { rd.control = 'owner'; }],
  [/^at the beginning of the next end step\b/, rd => { rd.delay = 'end'; }],
  [/^at the beginning of your next end step\b/, rd => { rd.delay = 'yourEnd'; }],
  [/^at the beginning of that player'?s next end step\b/, rd => { rd.delay = 'ownerEnd'; }],   // c5c34c (The Eternal Wanderer +1: the owner's own next end step)   // T80: the controller's own end step
  [/^at the beginning of your next upkeep\b/, rd => { rd.delay = 'yourUpkeep'; }],   // Obzedat, Kaya, Breathkeeper Seraph, Nahiri's Resolve
  [/^at the beginning of the next upkeep\b/, rd => { rd.delay = 'upkeep'; }],
  // T3 (Meandering Towershell): "… tapped and attacking at the beginning of the declare attackers step on your next turn": a delayed
  // return as this player's next declare attackers step begins (effects.js later 'yourAttackers'; Game#runAtAttackers)
  [/^at the beginning of the declare attackers step on your next turn\b/, rd => { rd.delay = 'yourAttackers'; }],
  // b60 (Noctis, Heir Apparent's Warp-Strike: "Exile Noctis. Return it … under its owner's control tapped and attacking at the beginning of
  // that player's next declare attackers step"): the owner's, who activated it (the same delayed return)
  [/^at the beginning of that player'?s next declare attackers step\b/, rd => { if (rd.control === 'owner') rd.delay = 'yourAttackers'; else rd.controlUnread = true; }],
  [/^under that player'?s control\b/, rd => { if (rd.tpChoose) rd.control = 'tp'; else rd.controlUnread = true; }],   // T326 day A (Plague Reaver)
  [/^at the beginning of their next upkeep\b/, rd => { if (rd.control === 'owner') rd.delay = 'ownerUpkeep'; else if (rd.control === 'tp') rd.delay = 'tpUpkeep'; else rd.controlUnread = true; }],   // T219: the owner's (Phytotitan); T326 day A: the chosen opponent's   // T219: the owner's (Phytotitan)
  [/^under (?:her|his) owner'?s control\b/, rd => { rd.control = 'owner'; }],   // Hellcat
  // "return target permanent card in an opponent's graveyard to the battlefield under their control" (Jailbreak): "their" is
  // that card's owner; from your own graveyard it would be another player's control (The Beamtown Bullies: not read here)
  [/^under their control\b/, rd => { if (/opponent/.test(rd.fromWords || '')) rd.control = 'owner'; else rd.controlUnread = true; }],
  // "with a +1/+1 counter on it", "with a finality counter on it": the put_counter op after it (read/put_counter.js form
  // with_return) puts them on as it enters; the words only say so.
  // When no put_counter op follows (Gilraen's "with a vigilance counter and a lifelink counter on it", The War in Heaven's
  // necrodermis counter), the words are the counters: rd.counters { kind: n }.
  // T39: "with one fewer revival counter on it" (Nine-Lives Familiar): the number it had as it last left the battlefield, minus
  // one (effects.js withCountersOf; the put_counter after it is read/put_counter.js with_return fewer)
  // e2 (Grave Endeavor): "with a number of +1/+1 counters on it equal to that result": the put_counter after it says how many
  [/^with a number of ([a-z0-9+/\-]+) counters on it equal to that result\b/, rd => { rd.withCounters = true; }],
  [/^with one fewer ([a-z0-9+/\-]+) counters? on (?:it|him|her)\b/, (rd, m) => { rd.withCounters = true; rd.fewer = m[1]; }],
  [/^with (a|an|one|two|three|four|five|x|\d+) (?:additional )?([a-z0-9+/\-]+) counters?(?:,? and (a|an|one|two|three|\d+) ([a-z0-9+/\-]+) counters?)? on (?:it|them|each of them|him|her)\b/, (rd, m) => {
    rd.withCounters = true; const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }; const c = {};
    if (m[1] !== 'x') c[m[2]] = NUM[m[1]] || +m[1];
    if (m[3]) c[m[4]] = NUM[m[3]] || +m[3];
    if (Object.keys(c).length) rd.counters = c; }],
  // T326 (Bogardan Phoenix): "… return it to the battlefield under your control and put a death counter on it" with no put_counter op
  // filed: the counter, on it as it is returned (rd.counters; nothing sees the difference from "enters with" for a death counter)
  [/^put (a|an|one|two|three) (death) counters? on it\b/, (rd, m) => { rd.withCounters = true; rd.counters = Object.assign({}, rd.counters, { [m[2]]: { a: 1, an: 1, one: 1, two: 2, three: 3 }[m[1]] }); }],
  // "…, then return this card to the battlefield transformed under your control" (Journey to Eternity): the Aura itself after
  [/^then return this card to the battlefield transformed under your control\b/, rd => { rd.thenSelfTransformed = true; }],
  // Harold and Bob: "It's an Aura enchantment with enchant Forest you control and "Enchanted Forest has '{T}: Add three mana
  // of any one color. You get two rad counters.'" Harold and Bob loses all other abilities." (rd.landAura)
  [/^it'?s an aura enchantment with enchant (forest|island|swamp|mountain|plains|land) you control and "enchanted (?:forest|island|swamp|mountain|plains|land) has '\{t\}: add (one|two|three|four|five|\d+) mana of any one colou?r\. you get (one|two|three|\d+) rad counters?\.'"[.,]? [^.]+ loses all other abilities\b/, (rd, m) => {
    const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5 }; rd.landAura = { type: m[1], n: NUM[m[2]] || +m[2], rad: NUM[m[3]] || +m[3] }; }],
  [/^in any order\b/, rd => { if (rd.to === 'library') rd.anyOrder = true; else rd.orderUnread = true; }],   // e2 (Stillness in Motion): "on top of your library in any order": the owner orders them (the AI: as chosen)
  [/^attached to enchanted creature\b/, rd => { rd.attachHost = true; }],   // Mantle of the Ancients: the Aura's own creature
  [/^attached to you\b/, rd => { rd.attachYou = true; }],
  [/^attached to target opponent\b/, rd => { rd.attachOpp = true; }],   // trip3 (Radiant Grace): its Curse face back on the battlefield, enchanting an opponent of this ability's controller (effects.js gyReturn 'self' ctx.attachPlayer, auraPick player)   // T326 (Lynde, Cheerful Tormentor): a Curse back on the battlefield, enchanting this ability's controller (effects.js auraPick player)
  [/^(?:they'?re|it'?s) (?:an? )?(artifact|enchantment)s? in addition to (?:their|its) other types\b/, (rd, m) => { rd.addType = m[1]; }],
  // c5 (Eagle's Rescue): "attached to target creature you control with power 1 or less": one of yours with that power or less, targeted as the ability goes on the stack (effects.js gyReturn 'self' target creature)
  [/^attached to target creature you control with power (\d+) or less\b/, (rd, m) => { rd.attached = true; rd.attachedTo = 'target creature'; rd.attachYours = true; rd.attachPowMax = +m[1]; }],
  [/^attached to (it|that creature|that token|this creature|a creature you control|target creature you control|target creature)\b/, (rd, m) => { rd.attached = true; rd.attachedTo = m[1]; }],
  // c5 (Reins of the Vinesteed): "… attached to a creature that shares a creature type with that creature": the creature that died (its
  // last known types), any player's, its controller's choice, not a target (effects.js putBack 'shares_type')
  [/^attached to a creature that shares a creature type with that creature\b/, rd => { rd.attached = true; rd.attachedTo = 'shares_type'; }],
  [/^attached to creatures you control\b/, rd => { rd.attached = true; rd.attachedTo = 'a creature you control'; }],   // T326 (Storm Herald): each Aura on one its controller chooses   // (T29: which one; 'that creature' after a creature returned before it: Unfinished Business, effects.js putBack0)
  // T326: "put it onto the battlefield from your graveyard instead" (Yidaro, Wandering Monster): the zone said after the destination
  [/^from your graveyard(?= instead\b)/, rd => { rd.fromWords = rd.fromWords || 'from your graveyard'; }],
  [/^instead(?: of putting it into your graveyard)?\b/, rd => { rd.instead = true; }],
  [/^(?:and )?those creatures gain haste until end of turn\b/, () => {}],
  [/^when that token dies$/, () => {}],   // T326 (Tatsumasa): the branch's condition, read/branch.js FLOW 27 (effects.js whenDies)   // T326 (Legion's Initiative): the grant_keyword op after it
  [/^and you gain \d+ life\b/, () => {}],   // the gain_life op after it
  [/^(?:and )?you become the monarch\b/, () => {}],
  // T313 (Nim Deathmantle): "return that card to the battlefield and attach this Equipment to it": the data's attach after it is this
  // return's (rdBy, classify); effects.js gyReturn attaches the source to what returned
  [/^(?:and )?attach this equipment to it\b/, rd => { rd.attachSelf = true; }],   // T313 (Heart-Shaped Herb): the become_monarch op after it
  // T326 (Last Voyage of the _____): "… to the battlefield and attach this Aura to it": the attach op after it (read/attach.js asAura,
  // host 'it': the card this return put there)
  [/^(?:and )?attach this aura to it$/, () => {}],
  // T313 (Reincarnation): "under the control of that creature's owner": the owner of the creature the delayed trigger is about
  [/^under the control of that creature'?s owner\b/, rd => { rd.control = 'evtOwner'; }],
  // T326 (Bookwurm): "put this card from your graveyard into your library third from the top" (Game#move fromTop)
  [/^(second|third|fourth|fifth|sixth|seventh) from the top\b/, (rd, m) => { if (rd.toWords === 'shuffle') { rd.toWords = 'nth'; rd.nth = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 }[m[1]]; } else rd.controlUnread = true; }],
  [/^it'?s an enchantment\b/, rd => { rd.enchantment = true; }],
  // T326 (Tom, Bert, and William: "They're an artifact. (They're no longer a creature.)"): the Enduring cycle's words with artifact
  [/^(?:it'?s|they'?re) an artifact$/, rd => { rd.enchantment = true; rd.addType = 'artifact'; }],
  [/^it'?s an? forest land\b/, rd => { rd.faceDownForest = true; }],
  // "… for each card discarded this way" / "for each opponent": the amount is the data's e.n (filter.quantity)
  [/^for each [^.]+$/, rd => { rd.perEach = true; }],
  // a trailing condition the data holds as the effect's condition ("… instead if there are seven or more cards in your graveyard")
  [/^(?:instead )?if [^.]+$/, (rd, m) => { rd.condWords = m[0].replace(/^(?:instead )?if /, ''); if (/^instead/.test(m[0])) rd.instead = true; }],
  [/^(?:that creature|it) is an? (?:white|blue|black|red|green) [a-z]+ in addition to its other colou?rs and types\b/, () => {}],   // rd.addColour / addSub, read in classify
  [/^(?:that creature|it)(?: is|'s) an? [a-z]+ in addition to its other (?:creature )?types\b/, () => {}],
  [/^when you do, it fights (?:up to one )?target creature you don'?t control$/, rd => { rd.whenFight = true; }],   // T326 (Back for More): the data's fight sub, on what returned (ctx.last)   // T326: rd.addSub alone (Sorin, Vengeful Bloodlord), read in classify
  // c5c34c (Brilliance Unleashed): "Return it … if it's an artifact creature card. Otherwise, return it to the battlefield and it's a 3/3
  // Robot artifact creature with flying": a noncreature artifact comes back as that creature (effects.js reanimate rd.asCreature)
  [/^if it'?s an artifact creature card\. otherwise, return it to the battlefield and it'?s an? (\d+)\/(\d+) ([a-z]+) artifact creature with (flying)$/, (rd, m) => { rd.asCreature = { p: +m[1], t: +m[2], sub: m[3], kw: m[4] }; }],
  // "where X is …": the amount is the data's e.n (filter.quantity), not these words
  [/^where x is .+$/, rd => { rd.xWords = true; }],
];
let _SRA = null; const SUBS_RA = () => _SRA || (_SRA = new Set(require('../subtypes.json').map(x => String(x).toLowerCase())));
function eatMods(rd, s) {
  for (let guard = 0; guard < 12 && s; guard++) {
    s = s.replace(/^(?:[,.]\s*|and\s+|then\s+)/, '').trim();
    let hit = false;
    for (const [re, f] of MODS) { const m = re.exec(s); if (m) { f(rd, m); s = s.slice(m[0].length).trim(); hit = true; break; } }
    if (!hit) break;
  }
  return s.replace(/^[,.;]\s*/, '').trim();
}

// Whose graveyard: from the words, else the data.
function fromOf(s, e) {
  if (/\bfrom (?:all|each player'?s'?|every) graveyards?\b|\bin (?:all )?graveyards\b|\bfrom graveyards\b|\bfrom a graveyard\b|\bin a graveyard\b|\bfrom any graveyard\b/.test(s)) return 'any';
  if (/\bfrom (?:an|target) opponent'?s graveyard\b|\bin (?:an|target) opponent'?s graveyard\b|\bfrom (?:each|all) opponents'? graveyards?\b/.test(s)) return 'opp';
  if (/\bfrom (?:that|the defending|target) player'?s graveyard\b|\bin (?:that|target) player'?s graveyard\b|\bfrom their graveyard\b/.test(s)) return 'that';
  if (/\bfrom your graveyard\b|\bin your graveyard\b|\bfrom your graveyard and\b/.test(s)) return 'you';
  const c = e.target && e.target.object && e.target.object.controller;
  return c === 'any' ? 'any' : c === 'opp' ? 'opp' : 'you';
}

// The object phrase ("target creature card", "up to two target …", "all land cards", "this card", "it"): fields, and
// the leftover filter words (the data's target.object holds the filter itself; F.matches reads it).
function objectOf(rd, o) {
  let m;
  if ((m = /^(?:this card|this creature|this permanent|this artifact|this enchantment|this land|this aura|this vehicle|this saga|~)$/.exec(o))) { rd.obj = 'self'; return true; }
  if (/^the first card$/.test(o)) { rd.obj = 'that'; return true; }
  if (/^the discarded card$/.test(o)) { rd.obj = 'that'; rd.evtOnly = true; return true; }   // T326 (Pitchstone Wall): the discard trigger's card, the event's (not a sacrifice's: effects.js gyReturn)   // T326 batch 11 (Lifeline): "the first card" is the creature that died, the event's card
  if (/^(?:it|them|the card|each of them|her|him)$/.test(o) || !/^that many /.test(o) && /^(?:that|those) (?:[a-z-]+ )*(?:card|cards|creature|creatures|permanent|permanents|land|lands|artifact|artifacts|aura|enchantment|vampire|spirit)$/.test(o)) { rd.obj = 'that'; return true; }
  if (/^(?:one|two) of (?:them|those cards)(?: with mana value \d+ or less)?$/.test(o)) { rd.obj = 'pick'; rd.n = num(o.split(' ')[0]); rd.milled = true; return fil(rd, o.replace(/^\w+ of (?:them|those cards) ?/, '')); }
  if (/^(?:the exiled card|the exiled cards|the exiled permanent|that exiled card|each card exiled with (?:it|this [a-z]+)|all cards exiled with (?:it|this [a-z]+)|the card exiled with (?:it|this [a-z]+)|each other card exiled with this [a-z]+|all (?:other )?cards exiled with [a-z ,'-]+)$/.test(o)) { rd.obj = 'exiled'; return true; }
  // "return the other cards exiled this way to the battlefield … attached to that creature" (Flickerform): the cards the exile
  // before it took besides "that card" (effects.js exile host_auras: ctx.exiledOthers), each an Aura on the creature returned before it
  if (/^the other cards exiled this way$/.test(o)) { rd.obj = 'exiled'; rd.others = true; return true; }
  if (/^the top creature card of your graveyard$/.test(o)) { rd.obj = 'top'; return true; }
  // T326: "the creature card in your graveyard with the greatest power" (Desecrator Hag; the sentence split took the "with the
  // greatest" words off: rd.greatest; a tie is the controller's choice, the card's next sentence): one of the greatest
  if (rd.greatest && (m = /^the (creature) card$/.exec(o))) { rd.obj = 'pick'; rd.n = 1; return fil(rd, m[1] + ' card'); }
  if (/^the (?:last )?chosen cards?$/.test(o)) { rd.obj = 'chosen'; return true; }
  if ((m = /^another (target )?(.+)$/.exec(o))) { rd.obj = 'pick'; rd.n = 1; rd.other = true; if (m[1]) rd.targeted = true; return fil(rd, m[2]); }
  if (/^enchanted creature card$/.test(o)) { rd.obj = 'aura'; return true; }
  // T245: "one, two, or three target creature cards" (Aberrant Return): 1..3 targets (601.2c), at least one
  if ((m = /^one, two, or three target (.+)$/.exec(o))) { rd.obj = 'pick'; rd.targeted = true; rd.upTo = true; rd.n = 3; rd.min = 1; return fil(rd, m[1]); }
  if ((m = /^(?:(up to) )?(any number of|each of up to|x|that many|an?|one|two|three|four|five|six|seven|\d+)? ?(other )?target (.+)$/.exec(o))) {
    rd.obj = 'pick'; rd.targeted = true;
    if (m[1]) rd.upTo = true;
    if (m[2] === 'any number of') { rd.any = true; rd.n = null; }
    else if (m[2] === 'x' || m[2] === 'that many') rd.n = null;
    else rd.n = m[2] ? num(m[2].replace('each of up to', '')) : 1;
    return fil(rd, m[4]);
  }
  if ((m = /^(all|each) (.+)$/.exec(o))) { rd.obj = 'pick'; rd.all = true; return fil(rd, m[2]); }
  if ((m = /^(?:(up to) )?(an?|one|two|three|four|five|x|that many|\d+|any number of) (.+)$/.exec(o))) {
    rd.obj = 'pick';
    if (m[1]) rd.upTo = true;
    if (m[2] === 'any number of') { rd.any = true; rd.n = null; } else rd.n = m[2] === 'x' || m[2] === 'that many' ? null : num(m[2]);
    return fil(rd, m[3]);
  }
  // T326 (Telemin Performance): "the <type> card" no reading above takes: read only after its reveal-until (read(): 'reveal_hit')
  if ((m = /^the (creature|artifact|enchantment|land|planeswalker|instant|sorcery) card$/.exec(o))) { rd.obj = 'that'; rd.theKind = m[1]; return true; }
  return false;
}
// The filter words: what the engine's filter can hold (the data's target.object), plus the qualifiers this reader names.
function fil(rd, s) {
  s = s.replace(/\bat random\b/, () => { rd.random = true; return ''; }).trim();
  { const t = /\bwith (?:a )?total mana value (x|\d+) or less\b/.exec(s); if (t) rd.totalMv = t[1] === 'x' ? 'x' : +t[1]; }
  { const t = /\bwith (?:a )?total power (\d+) or less\b/.exec(s); if (t) rd.totalPow = +t[1]; }   // c5c34c (Nethroi, Apex of Death: the pick's rule, like totalMv)   // the cap itself ("x": the data's amount)
  if (/\bthat each have a different mana value\b|\bwith different mana values\b/.test(s)) rd.differentMv = true;
  if (/\bcards? of the chosen type\b/.test(s)) rd.ofChosen = true;
  // T326 (Creeping Renaissance): the card type chosen before it (filter.js "of the chosen type")
  if (/\bwith different names\b/.test(s)) rd.differentNames = true;
  if (/\b(?:put into (?:a|your|graveyards?) graveyards? this way|put into graveyards this way|that died this way)\b/.test(s)) { rd.thisWay = true; rd.yours = /\bput into your graveyard this way\b/.test(s); }
  if (/\b(?:milled|discarded|exiled|revealed) this way\b/.test(s)) rd.milled = true;
  if (/\bfrom among (?:them|those cards|the milled cards|the cards milled this way|the revealed cards|the cards revealed this way)\b|\bmilled this way\b|\brevealed this way\b/.test(s)) rd.milled = true;
  rd.what = s;
  return /\bcards?\b|\bpermanents?\b|\bcreatures?\b|\bspells?\b/.test(s) || s === '';
}

const DEST = [
  [/^(?:to|onto) the battlefield\b/, 'battlefield'],
  [/^(?:to|into) (?:your|its owner'?s|their owner'?s|their owners'|their|that player'?s) hands?\b/, 'hand'],
  [/^on top of (?:your|its owner'?s|their owner'?s|their) library\b/, 'library'],
  [/^on the bottom of (?:your|its owner'?s|their owner'?s|their) library\b/, 'bottom'],
  [/^(?:in|into) (?:your|its owner'?s|their owner'?s|their) library(?: in any order| in a random order)?\b/, 'shuffle'],
  [/^(?:to|into) (?:its owner'?s|their owner'?s|their owners'|your) graveyards?\b(?! this way)/, 'graveyard'],   // Mimic Vat: from exile
];

// "return <object> [from <zone>] to <dest> <mods>" / "put <object> [from <zone>] onto the battlefield <mods>" /
// "return from your graveyard to the battlefield <object>" (Agadeem's Awakening).
const SENTENCE = /^(?:then |and )?(?:(you may|may) )?(?:(?:return|returns|put|puts|shuffle|shuffles) )(.+)$/;
function grammar(rd, w) {
  let s = w.replace(/\.$/, '').trim();
  // T38: "… Activate only if you control six or more artifacts." the data left on the effect (Metallurgic Summonings): the
  // ability's activation condition (read/activated.js reads it and marks the ability unread when it can't), not the return's words
  s = s.replace(/\. activate (?:this ability )?only (?:if|as|during|once)\b[^.]*$/, '');
  // a leading timing phrase: "at the beginning of the next end step, return …"
  s = s.replace(/^at the beginning of the next combat, /, () => { rd.nextCombat = true; return ''; });   // T326 (Legion's Initiative: the branch's condition, effects.js runList next_combat)
  s = s.replace(/^at the beginning of (the|your) next end step, /, (m0, w) => { rd.delay = w === 'your' ? 'yourEnd' : 'end'; rd.leadDelay = true; return ''; });
  // T326 day A (Plague Reaver): "Choose target opponent. Return this creature to the battlefield under that player's control …": the
  // opponent is the effect's target (the data's target.who, ctx.tpNow), "that player" below is that opponent (rd.control 'tp')
  s = s.replace(/^choose target opponent\. (?=return this (?:creature|card)\b[^.]*\bunder that player'?s control\b)/, () => { rd.tpChoose = true; return ''; });
  s = s.replace(/^(?:you may (?:pay [^.]+?|sacrifice [^.]+?|exile [^.]+?)\. if you do, )/, () => { rd.paid = true; return ''; });
  // the trigger's head and an intervening "if" the data holds as the trigger / condition: not the sentence's own words
  s = s.replace(/^∞ — /, '');
  // T313 (Body Snatcher): "When this creature dies, exile it and return target …": the exile is its own effect before this one
  s = s.replace(/^(?:when|whenever)\b[^,"]*, exile (?:it|this creature) and (?=return\b)/, '');
  // T313 (Tariel, Reckoner of Souls): "choose a creature card at random from target opponent's graveyard. put that card onto the
  // battlefield …": the opponent is the target (the data's target.who, ctx.tpNow); the card is not targeted
  { const r = /^choose (an? [a-z ]+? card) at random from target (?:opponent|player)'s graveyard\. put that card (onto the battlefield\b.*)$/.exec(s);
    if (r) { rd.fromTp = true; s = 'put ' + r[1] + " at random from target opponent's graveyard " + r[2]; } }
  // T313 (Dredge the Mire): "each opponent chooses a creature card in their graveyard. put those cards onto the battlefield under
  // your control": each opponent picks one from their own graveyard (not targeted); they come under your control
  { const r = /^each opponent chooses an? ([a-z ]+? card) in their graveyard\. put those cards (onto the battlefield\b.*)$/.exec(s);
    if (r) { rd.oppChoose = 'own'; s = 'put each ' + r[1] + ' from your graveyard ' + r[2]; } }
  // T313 (Ghouls' Night Out): "for each player, choose a creature card in that player's graveyard. put those cards onto the
  // battlefield under your control": one card from each player's graveyard, chosen as it resolves (not targeted): rd.perSeat
  { const r = /^for each player, choose an? ([a-z]+)( or [a-z]+)? card in that player's graveyard\. put those cards (onto the battlefield\b.*)$/.exec(s);
    if (r) { rd.perSeatOne = r[2] ? [r[1], r[2].slice(4)] : r[1]; s = 'put a ' + r[1] + (r[2] || '') + ' card from a graveyard ' + r[3]; } }   // (e2: "a creature or planeswalker card", Breach the Multiverse: either type, rd.perSeatType a list)
  // T313 (Sinister Waltz): "choose three target creature cards in your graveyard. return two of them at random to the battlefield
  // [and put the other on the bottom of your library]": the targets are chosen as it is cast; at random among them as it resolves
  { const r = /^choose (two|three|four|five) target ([a-z ]+? cards) in your graveyard\. return (one|two|three|four) of them at random (to the battlefield)$/.exec(s);
    if (r && num(r[3]) < num(r[1])) { rd.randomOf = num(r[3]); s = 'return ' + r[1] + ' target ' + r[2] + ' from your graveyard ' + r[4]; } }
  // T326 (All Suns' Dawn, Rogues' Gallery): "[For each color,] return up to one target card of that color …": up to one per
  // color, each target of a different color it has (effects.js gyReturn rd.perColor), chosen as it goes on the stack
  s = s.replace(/^(?:for each color, )?(return up to one target (?:creature )?card) of that color (?=from your graveyard to your hand$)/, (m0, r) => { rd.perColor = true; return r + ' '; });
  // T313 (Tempt with Immortality): "For each opponent who does, return …": the repeat_for_each around it counts the opponents who
  // took the offer (read/repeat_for_each.js 'tempted'); this is one return
  s = s.replace(/^for each opponent who does, (?=return\b)/, () => { rd.perTempted = true; return ''; });
  // "For each Mines of Moria vote, return a card from your graveyard to your hand." (Travel Through Caradhras): the count is the
  // data's e.n, the votes (read/amount.js 'votes'; effects.js runVote ctx.votes)
  s = s.replace(/^for each [a-z][a-z' -]*? votes?, (?=return an? [a-z ]*?card from your graveyard\b)/, () => { rd.perEach = true; return ''; });
  for (let i = 0; i < 3; i++) {
    const h = /^(?:when|whenever|at the beginning of|at end of)\b[^"]*?, (?=(?:if|you|return|put|then|target|each|and|choose)\b)/.exec(s);   // (T20: "choose target …" after the head, Captain N'ghathrod)
    if (h) { s = s.slice(h[0].length); continue; }
    const c = /^if (?!you do\b)[^,"]+, (?=(?:you|return|put|then|target|each|instead)\b)/.exec(s);
    if (c) { rd.condWords = c[0].slice(3, -2); s = s.slice(c[0].length); continue; }
    // T326: the payment after the trigger's head ("Whenever a creature an opponent controls dies, you may pay {1}{B}. If you do,
    // return that card …", Lim-Dûl the Necromancer): the data's condition holds the payment
    const p = /^you may pay (?:\{(?!x\})[^.]+?|\d+ life)\. (?:if|when) you do, (?=return\b)/.exec(s);
    if (p) { rd.paid = true; s = s.slice(p[0].length); continue; }
    break;
  }
  s = s.replace(/^instead /, () => { rd.instead = true; return ''; });
  // a die result's row ("1—9 | return …"): the roll part reads the row; the sentence is the rest
  s = s.replace(/^\d+(?:—\d+|\+)? \| /, () => { rd.dieRow = true; return ''; });
  // T326: the ability's cost left in the effect's words ("{T}: Return target noncreature artifact card …", Salvaging Station)
  s = s.replace(/^(?:\{[a-z0-9/]+\}(?:,\s*)?)+: (?=(?:you may )?return\b)/, '');
  // an earlier step in the same sentence ("mill three cards, then you may return …", "destroy all creatures, then return …"):
  // that step is its own effect
  { const t = /^(?:[^,"]*?(?:mill|discard|exile|destroy|sacrifice|surveil|draw)[^,"]*?), then (?=(?:you may )?(?:return|put)\b)/.exec(s); if (t) s = s.slice(t[0].length); }
  // (T40: "you gain 3 life and you may return up to one target creature card …" (Sword of Light and Shadow): the life is its own effect)
  { const t = /^(?:you )?(?:gain|lose) (?:\d+|x) life and (?=(?:you may )?return\b)/.exec(s); if (t) s = s.slice(t[0].length); }
  // T326: "choose target artifact card in your graveyard. You may sacrifice an artifact. If you do, return the chosen card to the
  // battlefield" (Daretti, Rocketeer Engineer): the target is chosen as it goes on the stack; the sacrifice is the data's condition
  { const c = /^choose (target [a-z ]+? cards?) in your graveyard\. you may (?:pay [^.]+?|sacrifice [^.]+?)\. if you do, return (?:it|the chosen card) (to the battlefield\b.*)$/.exec(s);
    if (c) { rd.chooseStep = true; rd.paid = true; s = 'return ' + c[1] + ' from your graveyard ' + c[2]; } }
  // "choose [up to N] target <cards> in <graveyard>[ that …]. return it / them / the chosen card …": the choice is the object
  { const c = /^choose ((?:up to (?:one|two|three|four|\d+) |any number of )?target .+? (?:in|from) (?:your graveyard|graveyards|a graveyard|an opponent'?s graveyard)(?: that [^.]+)?)\. (?:then )?((?:you may )?(?:return|put) )(?:it|them|each of them|that card|those cards|the chosen cards?) (.+)$/.exec(s);
    if (c) { rd.chooseStep = true; s = c[2] + c[1].replace(/ in (your graveyard|graveyards|a graveyard|an opponent'?s graveyard)/, ' from $1') + ' ' + c[3]; } }
  // "then choose an opponent. That player returns a card from their graveyard to their hand" (Skullwinder): the opponent is
  // chosen as it resolves, not targeted
  s = s.replace(/^(?:then )?choose an opponent\. (?=that player )/, () => { rd.chooseOpp = true; return ''; });
  // "Choose an opponent. Return a creature card from your graveyard to the battlefield, then that player returns …" (Infernal
  // Offering): your own return; the opponent chosen is the later "that player"'s (classify: rd.chooseOpp there)
  s = s.replace(/^choose an opponent\. (?=return\b)/, '');
  // "starting with the next opponent in turn order, each opponent chooses a creature card in your graveyard that hasn't been
  // chosen. Return each card chosen this way …" (Rejoin the Fight): the opponents choose, one card each
  { const r = /^(?:then )?starting with the next opponent in turn order, each opponent chooses an? (.+?) in your graveyard that hasn'?t been chosen\. return each card chosen this way (.+)$/.exec(s);
    if (r) { rd.oppChoose = true; s = 'return each ' + r[1] + ' from your graveyard ' + r[2]; } }
  // T326 (Wake to Slaughter): "Choose up to two target creature cards in your graveyard. An opponent chooses one of them. Return that
  // card to your hand. Return the other to the battlefield …": the targets, then an opponent's pick of the one that returns first
  // (rd.oppSplit; effects.js gyReturn), "the other" the one left (rd.obj 'split_other')
  { const r = /^choose (up to two|two) target ([a-z ]+? cards) in your graveyard\. an opponent chooses one of them\. return that card (to your hand|to the battlefield(?: under your control)?)$/.exec(s);
    if (r) { rd.oppSplit = true; s = 'return ' + r[1] + ' target ' + r[2] + ' from your graveyard ' + r[3]; } }
  // c5c34c (Neyam Shai Murad): "you may have that player return target permanent card from their graveyard to their hand": the
  // damaged player's own card back to their hand; "that player chooses a permanent card in your graveyard, then you put it onto the
  // battlefield under your control": that player picks one of yours (rd.oppChoose 'that': effects.js opp_choose, ctx.evt.opp)
  { const r = /^you may have that player return (target [a-z ]+? card) from their graveyard to their hand$/.exec(s); if (r) { rd.haveThat = true; s = 'you may return ' + r[1] + ' from their graveyard to their hand'; } }
  { const r = /^that player chooses an? (permanent|creature|artifact|enchantment|land) card in your graveyard, then you put it onto the battlefield under your control$/.exec(s);
    if (r) { rd.oppChoose = 'that'; s = 'return each ' + r[1] + ' card from your graveyard to the battlefield under your control'; } }
  // T226: "defending player chooses a nonlegendary creature card in your graveyard. You return that card to the battlefield"
  // (Drana, the Last Bloodchief): the defending player chooses one; it returns under your control
  { const r = /^defending player chooses an? (nonlegendary )?creature card in your graveyard\. you return that card to the battlefield\b(.*)$/.exec(s);
    if (r) { rd.oppChoose = 'defending'; rd.nonLegendary = !!r[1]; s = 'return each creature card from your graveyard to the battlefield' + r[2]; } }
  s = s.replace(/^each player chooses a creature type\. (?=each player returns\b)/, '');
  // e3 (All Hallow's Eve): the branch's "if there are no more scream counters on it" and the tuck's "put it into your graveyard" (read/tuck.js
  // self_exile_gy) before the mass return in the one sentence the data filed for this effect
  s = s.replace(/^(?:if there are no more [a-z]+ counters on it, )?put it into your graveyard and (?=each player returns all creature cards from their graveyard to the battlefield$)/, '');   // T20 (Patriarch's Bidding): the spell's choice (read/choose.js spellChoice each)
  // c5c34c (Underworld Cerberus): "When this creature dies, exile it and each player returns all creature cards from their graveyard to
  // their hand": the exile of itself is read/exile.js's (form 'self'); this is the mass return
  s = s.replace(/^(?:when (?:this creature|~) dies, )?exile it and (?=each player returns all creature cards from their graveyard to their hand$)/, '');
  s = s.replace(/^then (?=you |each |that )/, '');
  s = s.replace(/^[a-z][a-z' -]{1,30} — (?=(?:you may )?return\b)/, '');   // T326: an ability word or mode label ("Repair — Return …", Damage Control Crew; "Converge — …", Uncle's Musings)
  // T326: "you may return to your hand all creature cards that were put into your graveyard from the battlefield this turn" (Fell
  // Shepherd): the object after the destination; which cards is the data's qualifier (filter.js gyFromBf)
  s = s.replace(/^(you may )?return to your hand (all [a-z ]+? cards) that were put into your graveyard from the battlefield this turn$/, (_, may, o) => (may || '') + 'return ' + o + ' from your graveyard to your hand');
  // the subject: "each player returns …", "that player returns …", "you return …"
  // (T326 Virtus's Maneuver: "each friend" is you, as read/sacrifice_forced.js reads "each foe" as each opponent: friend or foe, 701.x)
  s = s.replace(/^each friend (?=(?:returns?) an? [a-z]+ card from their graveyard to their hand$)/, 'you ').replace(/^you (?=returns an? [a-z]+ card from their graveyard to their hand$)/, 'you ');
  s = s.replace(/^you returns (an? [a-z]+ card) from their graveyard to their hand$/, 'you return $1 from your graveyard to your hand');
  s = s.replace(/^(each player|that player|target player|each opponent|each other player|you) (?=(?:may )?(?:returns?|puts?|shuffles?)\b)/, (_, w) => { rd.who = w === 'you' ? 'you' : w === 'each other player' ? 'each_opponent' : w.replace(' ', '_'); return ''; });   // (T326: "each other player may return …", Enslaved Horror: each opponent, from their own graveyard)
  // T326: "Target opponent puts a creature card of their choice from their graveyard onto the battlefield under your control"
  // (Visions of Dread): that opponent chooses one from their own graveyard; it comes under your control (effects.js opp_choose)
  { const r = /^target opponent puts (an? ([a-z]+) card) of their choice from their graveyard (onto the battlefield under your control)$/.exec(s);
    if (r) { rd.oppChoose = 'target'; rd.oppType = r[2]; s = 'put ' + r[1] + ' from your graveyard ' + r[3]; } }
  // T326: "you may pay {X}. When you do, return target creature card with mana value X …" (Isareth the Awakener): the payment
  // is the choice, X the card's mana value (effects.js reanimate rd.payX: the card first, then {X} paid or the return skipped)
  s = s.replace(/^you may pay \{x\}\. when you do,? (?=return target [a-z ]*?cards? with mana value x\b(?! or))/, () => { rd.payX = true; return ''; });
  // T326: "You may choose a creature card in your graveyard. If you do, return it to the battlefield …" (Cauldron's Gift): the
  // card is chosen as it resolves, not targeted: one return of a card from your graveyard
  s = s.replace(/^you may choose (an? [a-z ]+? card) in your graveyard\. if you do, return it (to the battlefield\b.*)$/, 'you may return $1 from your graveyard $2');
  s = s.replace(/^(?:if you do|when you do|if you can'?t|otherwise),? /, '');
  // e2 (Borg Cube, Death Is Irrelevant): "assimilate <card>" (701.x): put it onto the battlefield under your control with a +1/+1
  // counter; it's a Borg artifact creature and loses all other creature types (effects.js reanimate rd.assimilate)
  // (c5c34c The Borg Queen: "assimilate that card", the creature card exiled before it)
  { const as = /^assimilate ((?:up to one |a |an |target )[a-z ,'-]+?|that card)$/.exec(s); if (as) { rd.assimilate = true; s = 'put ' + as[1].replace(/ (exiled with (?:it|this [a-z]+))$/, ' $1') + ' onto the battlefield under your control'; } }
  s = s.replace(/^roll two d\d+ and choose one result\. (?=return\b)/, '');
  // trip3 (Comet, Stellar Pup): a die result's mode "3 — [−1], then return a card …": the loyalty change is the remove_counter beside it
  s = s.replace(/^\d+(?: or \d+)? — \[[+\u2212-]\d+\], then (?=return\b)/, '');
  // e2 (Pair o' Dice Lost): "Roll two six-sided dice. Return any number of cards with total mana value X or less …, where X is the total
  // of those results": the dice are the amount's (read/amount.js diceSum, the data's X)
  if (/^roll two six-sided dice\. return any number of cards with total mana value x or less from your graveyard to your hand, where x is the total of those results$/.test(s)) s = s.replace(/^roll two six-sided dice\. /, '').replace(/, where x is the total of those results$/, '');   // e2 (Grave Endeavor): the dice are the amount's (read/amount.js endeavor)
  // T226: "Choose another target artifact creature you control. When that creature dies this turn, return it to the battlefield
  // tapped under your control." (Cryptek): the delayed trigger is runList's (RB.flow 27, effects.js whenDies); "it" is the dead creature
  { const d = /^(?:choose (?:another )?target [^.]*\. )?when that creature dies this turn, (?=return (?:it|that card) to the battlefield\b)/.exec(s); if (d && rd.cond !== false) { s = s.slice(d[0].length); rd.whenDies = true; } }
  // T326 (Helm of Obedience): "If one or more creature cards were put into that graveyard this way, sacrifice this artifact and
  // put one of them onto the battlefield under your control": the condition is the branch's, the sacrifice its own effect;
  // "one of them" the cards the mill before it put there (rd.milled)
  s = s.replace(/^if one or more ([a-z]+) cards were put into that graveyard this way, sacrifice (?:this artifact|~) and (?=put one of them onto the battlefield under your control$)/, '');
  // T326 (Chandra, Chill of Compliance): "Surveil 1. If you put a noncreature, nonland card into your graveyard this way, put that
  // card into your hand.": the card the surveil put there (ctx.wentToGy, form 'this_way'); the branch's condition picks its kind
  if (/^if you put an? (?:non)?[a-z]+(?:, (?:non)?[a-z]+)+ card into your graveyard this way, put that card into your hand$/.test(s)) { s = 'return that card from your graveyard to your hand'; rd.thisWay = true; rd.yours = true; rd.gyWay = true; }
  // tw (Silver Surfer, Cosmic Voyager): "Return those cards to the battlefield … at the beginning of the next end step. If a land enters this
  // way, it enters tapped.": only a land among them tapped (effects.js putBack0 rd.landsTapped)
  s = s.replace(/\. if a land enters this way, it enters tapped$/, () => { rd.landsTapped = true; return ''; });
  // T326 (Bortuk Bonerattle): "choose target creature card in your graveyard. Return that card to the battlefield if its mana value is
  // less than or equal to <amount>. Otherwise, put it into your hand.": one targeted return, the mana value the effect's own condition
  // (runList, read/branch.js stat_q); the "otherwise" return to hand is the effect after it
  s = s.replace(/^(?:(?:when ~ enters, )?if you cast it, )?choose target ([a-z]+) card in your graveyard\. return that card to the battlefield if its mana value is less than or equal to [^.]+(?:\. otherwise, put it into your hand)?$/, 'return target $1 card from your graveyard to the battlefield');
  // trip3 (Thunderkin Awakener): "choose target <card> in your graveyard <qualifier>. Return that card to the battlefield tapped and
  // attacking": one targeted return (the choice is the target)
  s = s.replace(/^choose target ([a-z ]+? card) in your graveyard ([^.]+)\. return that card (to the battlefield\b[^.]*)$/, 'return target $1 $2 from your graveyard $3');
  // c5 (Infectious Rage): "When enchanted creature dies, choose a creature at random this Aura can enchant. Return this card to the
  // battlefield attached to that creature.": one at random among those it could enchant (effects.js putBack 'random')
  // e3e415 (Traveling Plague): "that creature's controller returns this Aura from its owner's graveyard to the battlefield": under the
  // control of the player who controlled the creature it was on, enchanting a creature that player chooses (303.4f; effects.js putBack 'evt_ctl')
  if (/^that creature'?s controller returns this aura from its owner'?s graveyard to the battlefield$/.test(s)) { s = 'return this card from your graveyard to the battlefield'; rd.control = 'evt_ctl'; }
  if (/^choose a creature at random this aura can enchant\. return this card to the battlefield attached to that creature$/.test(s)) { s = 'return this card from your graveyard to the battlefield'; rd.attached = true; rd.attachedTo = 'random'; }
  // c5 (Oath of Ghouls): "The first player may return a creature card from their graveyard to their hand.": the upkeep's player
  // (the event's, rd.from 'that'), their own graveyard
  if (/^the first player may return an? [a-z]+ card from their graveyard to their hand$/.test(s)) { s = s.replace(/^the first player may /, 'you may '); rd.firstPlayer = true; }
  // e3e415 (Mangara's Blessing): "When a spell or ability an opponent controls causes you to discard this card, you gain 2 life, and you
  // return this card from your graveyard to your hand at the beginning of the next end step": the trigger's head and the gain before it
  // (their own effects) are not this return's words
  s = s.replace(/^(?:when a spell or ability an opponent controls causes you to discard this card, )?you gain \w+ life, and you (?=return this card from your graveyard to your hand at the beginning of the next end step$)/, '');
  // e3e415 (Retriever Phoenix): "As long as this card is in your graveyard, if you would learn, you may instead return this card to the
  // battlefield": a replacement of learn, done where learn is (effects.js rummage learnReturn), never run as its own ability
  if (/^as long as this card is in your graveyard, if you would learn, you may instead return this card to the battlefield$/.test(s)) { s = 'you may return this card from your graveyard to the battlefield'; rd.learnRep = true; }
  // e3e415 (Ragnarok, Divine Deliverance): "destroy target permanent and return target … card from your graveyard to the battlefield": the destroy is its own effect
  s = s.replace(/^(?:when ~ dies, )?destroy target permanent and (?=return target [a-z ]+? card from your graveyard to the battlefield$)/, '');
  const m = SENTENCE.exec(s);
  if (!m) return 'no return sentence';
  if (m[1]) rd.may = true;
  let rest = m[2];
  // "return from your graveyard to the battlefield any number of target creature cards …" (the object last)
  { const r = /^from (your|a|all) graveyards? (to|onto) the battlefield (.+)$/.exec(rest); if (r) rest = r[3] + ' from ' + (r[1] === 'your' ? 'your graveyard' : 'a graveyard') + ' to the battlefield'; }
  { const r = /^(to your hand|to the battlefield|onto the battlefield)((?: tapped| under your control)*) (.+?)( (?:from|in) (?:your graveyard|all graveyards|a graveyard|graveyards))?$/.exec(rest);
    if (r && !/^(?:tapped|under|at the|with|attached|instead)\b/.test(r[3])) rest = r[3] + (r[4] || '') + ' ' + (r[1] === 'onto the battlefield' ? 'to the battlefield' : r[1]) + r[2]; }
  // "shuffle your graveyard into your library"
  if (/^(?:your|their) graveyards? into (?:your|their) library$/.test(rest)) { rd.obj = 'whole_gy'; rd.toWords = 'shuffle'; return null; }
  // T326: "put your commander into your hand from the command zone" (Road of Return): a commander of yours in the command zone
  if (/^your commander into your hand from the command zone$/.test(rest)) { rd.obj = 'commander'; rd.toWords = 'hand'; return null; }
  // T326: "… the creature card in your graveyard with the greatest power" (Desecrator Hag): the greatest, read as rd.greatest
  rest = rest.replace(/ in your graveyard with the greatest (power|toughness|mana value)(?= to your hand$)/, (_, k) => { rd.greatest = k === 'mana value' ? 'mv' : k; return ' in your graveyard'; });
  // split "<object> [from <zone>] <dest> <mods>"
  const z = /\s(from|in|exiled with) (?:your|a|all|an opponent'?s|target opponent'?s|that player'?s|target player'?s|each player'?s|their|graveyards|any)[a-z' ]*?(?:graveyards?|exile)(?=\s|$)/.exec(rest);
  let dIdx = -1, dKind = null, dLen = 0;
  for (const [re, k] of DEST) {
    const re2 = new RegExp('\\s' + re.source.slice(1));
    const dm = re2.exec(rest);
    if (dm && (dIdx < 0 || dm.index < dIdx)) { dIdx = dm.index; dKind = k; dLen = dm[0].length; }
  }
  if (dIdx < 0) return 'no destination';
  rd.toWords = dKind;
  let obj = rest.slice(0, z && z.index < dIdx ? z.index : dIdx).trim();
  if (z && z.index < dIdx) rd.fromWords = rest.slice(z.index, dIdx).trim();
  rd.toOwner = /^\s(?:to|into|on top of|on the bottom of|in) (?:its owner'?s|their owner'?s|their owners'|their|that player'?s)\b/.test(rest.slice(dIdx, dIdx + dLen + 1));
  let after = rest.slice(dIdx + dLen).trim();
  // "under your control" can sit before the destination too ("put it under your control onto …" is rare; skip)
  obj = obj.replace(/\s+under your control$/, () => { rd.control = 'you'; return ''; });
  obj = obj.replace(/ from its owner'?s graveyard$/, () => { rd.fromEvtOwner = true; return ''; });   // T313 (Reincarnation; read with 'evtOwner' below)
  if (!objectOf(rd, obj)) return 'object: ' + obj;
  after = eatMods(rd, after);
  // T101: "return it to your hand unless target opponent pays 3 life" (Athreos, God of Passage): the opponent's choice is the
  // condition's (read/branch.js other_sac with life; effects.js runList asks that opponent before the return)
  if (/^unless target opponent pays \w+ life$/.test(after) && ((require('./branch').read({ text: after }) || {}).k === 'other_sac')) after = '';
  // T326 (Spirit-Sister's Call): "… and it gains "If this permanent would leave the battlefield, exile it instead of putting it
  // anywhere else."": the grant is its own op (read/grant_ability.js leave_exile on the returned card)
  if (/^(?:and )?it gains "if this permanent would leave the battlefield, exile it instead of putting it anywhere else\.?"$/.test(after)) after = '';
  if (/^when this [a-z]+ leaves the battlefield$/.test(after) && rd.obj === 'that' && rd.fromExile !== false) after = '';   // T326 batch 11 (Portcullis): the leave trigger's own head (read/trigger_leave.js), the card its linked exile holds
  // T326 (Aether Rift): "return it from your graveyard to the battlefield unless any player pays 5 life": each player in turn order may
  // pay (effects.js reanimate rd.anyLife, pilot.payToStopReturn); one who does stops the return
  { const m = /^unless any player pays (\d+|one|two|three|four|five|six|seven|eight|nine|ten) life$/.exec(after); if (m && num(m[1])) { rd.anyLife = num(m[1]); after = ''; } }
  // T326 (Soul Strings): "… to your hand unless any player pays {X}": the data's condition, run as any_pay (effects.js runList, the spell's X)
  if (/^unless any player pays \{x\}$/.test(after) && rd.to === 'hand') after = '';
  if (/^or unlock a locked door of a room you control$/.test(after)) after = '';
  // c5 (Fossil Find): ", then reorder your graveyard as you choose": any order is the player's own choice (404.2), the order kept is one
  if (/^,?\s*(?:then )?reorder your graveyard as you choose$/.test(after)) after = '';
  if (/^,?\s*then sacrifice an? (?:creature|artifact|land|permanent)$/.test(after) && rd.obj === 'self') { rd.thenSacBeside = true; after = ''; }   // c5c34c (Nim Devourer): the sacrifice_forced beside it (checked in read())
  if (/^(?:and )?it loses all abilities$/.test(after) ) { rd.losesAllBeside = true; after = ''; }   // c5 (Retched Wretch): the change_type beside it (read/change_type.js; checked in read())   // e2 (Ghostly Dancers): the other option of the choice (read/modal.js choice)
  if (/^(?:and )?the rest on the bottom of your library in a random order$/.test(after)) { rd.restBottom = true; after = ''; }   // mix15 (Identity Echo): the revealed rest (effects.js reanimate restBottom)
  if (after) return 'after: ' + after;
  if (rd.controlUnread) return 'after: under their control';
  if (rd.orderUnread) return 'after: in any order';
  return null;
}

function classify(e, rd, w, at, def, a) {
  const to = e.zone_to === 'battlefield' ? 'battlefield' : e.zone_to === 'library' ? 'library' : e.zone_to === 'hand' ? 'hand' : e.zone_to || (e.op === 'reanimate' ? 'battlefield' : 'hand');
  rd.to = to; rd.from = 'you'; rd.control = null; rd.n = 1;
  const f = (e.target && e.target.object) || {};
  const ft = lc(f.text);

  // T187: Goblin Welder's swap: the return is done with the sacrifice, at once (read/sacrifice_forced.js SWAP, effects.js 'swap')
  if (e.op === 'reanimate' && require('./sacrifice_forced').SWAP.test(String(at || '').replace(/\s+/g, ' ').trim())) { rd.form = 'by'; rd.by = 'sacrifice_forced'; return; }
  // ── forms decided by what the sentence refers to ──
  if (ft === 'enchanted creature card') { rd.form = 'aura'; rd.from = 'any'; rd.control = 'you'; if (/\b(?:on)?to the battlefield tapped\b/.test(w)) rd.tapped = true; return; }   // T111: Dance of the Dead's "onto the battlefield tapped"
  if (e.zone_from === 'exile' && /\bcards they exiled this way\b/.test(w)) { rd.form = 'each_exiled'; return; }
  // t326 (Sengir Nosferatu's Bat, cards.js tokenAbilities): "return an exiled card named <name> to the battlefield under its owner's control" (effects.js)
  { const nm = e.zone_from === 'exile' && /^return an exiled card named (.+?) to the battlefield under its owner'?s control$/.exec(w); if (nm) { rd.form = 'named_exile'; rd.named = nm[1]; rd.from = 'any'; return; } }
  if (/^the top creature card of your graveyard$/.test(ft) || /\bthe top creature card of your graveyard\b/.test(w)) { rd.form = 'top'; eatSimple(rd, w); return; }
  // T326 (Bone Dancer): "you may put the top creature card of defending player's graveyard onto the battlefield under your control" (effects.js 'top' topOf)
  if (/^(?:you may )?put the top creature card of defending player'?s graveyard onto the battlefield under your control$/.test(w)) { rd.form = 'top'; rd.topOf = 'defending'; rd.control = 'you'; rd.from = 'any'; return; }
  if (e.zone_from === 'exile' && /\bleaves the battlefield, (?:return the exiled cards? to|put the exiled cards? onto) the battlefield under (?:its|their) owner'?s'? control\b/.test(at)) { rd.form = 'linked'; return; }   // (T326, Savior of Ollenbock: "put … onto")
  // T211 (Colfenor's Urn): "if three or more cards have been exiled with this artifact, sacrifice it. If you do, return those cards
  // to the battlefield under their owner's control": those cards are the ones exiled with it (607.2a, obj.exiledWith)
  if (e.zone_from === 'exile' && /^return those cards to the battlefield under their owner'?s'? control$/.test(w) && /\bif \w+ or more cards have been exiled with this [a-z]+\b/.test(at)) { rd.form = 'linked'; return; }
  // Parallax Tide: "When this enchantment leaves the battlefield, each player returns to the battlefield all cards they own exiled
  // with it" (607.2a: what its exile marked, read/exile.js marks)
  if (e.zone_from === 'exile' && /\bleaves the battlefield, each player returns to the battlefield all cards they own exiled with it\b/.test(at)) { rd.form = 'linked'; return; }
  // Angel of Serenity: "When this creature leaves the battlefield, return the exiled cards to their owners' hands" (607.2a)
  if (e.zone_from === 'exile' && /\bleaves the battlefield, return the exiled cards? to (?:their|its) owners?'?s?'? hands?\b/.test(at)) { rd.form = 'linked'; rd.to = 'hand'; return; }
  if (e.zone_from === 'exile' && /^(?:it|that card)$/.test(ft) && /\bis put into exile, return that card to the battlefield under your control\b/.test(at)) { rd.form = 'ghostform'; rd.control = 'you'; return; }
  // Genesis Wave: "Reveal the top X cards of your library. You may put any number of permanent cards with mana value X or less from
  // among them onto the battlefield": the revealed cards, any number of those that fit (effects.js reanimate 'revealed', rd.any)
  if (e.zone_from === 'library' && /^(?:you may )?put any number of [a-z ]*?cards?\b[^.]*? from among them onto the battlefield$/.test(w) && /\breveal the top\b[^.]*\. you may put any number of\b/.test(at)) { rd.form = 'revealed'; rd.any = true; rd.all = false; rd.tapped = false; return; }
  if (e.zone_from === 'library' && /\brevealed this way\b/.test(w)) { rd.form = 'revealed'; rd.all = /^(?:put|return) (?:each|all)\b/.test(w) || !!f.all; rd.tapped = /\btapped\b/.test(w); return; }
  if (/^target player shuffles (?:their|his or her) graveyard into their library$|^(?:each player|you) shuffles? (?:their|your) graveyard into (?:their|your) library$/.test(w)) { rd.form = 'shuffle_gy'; rd.to = 'shuffle'; rd.who = /^target player/.test(w) ? 'target_player' : /^each/.test(w) ? 'each_player' : 'you'; return; }
  // the Ixalan Gods: from its own dies trigger, the card that died comes back with its back face up
  if (e.op === 'reanimate' && a && a.kind === 'triggered' && /^return it to the battlefield tapped(?: and transformed)?(?: under its owner'?s control)?$/.test(w) && /\breturn it to the battlefield tapped and transformed under its owner'?s control\b/.test(at)) { rd.form = 'god'; rd.tapped = true; rd.transformed = true; rd.control = 'owner'; return; }

  if (!w && /^(?:it|that card|that creature)$/.test(ft) && selfInGy(a)) { rd.form = 'self'; rd.obj = 'self'; rd.noWords = true; return; }
  if (!w && /^(?:it|that card|that creature)$/.test(ft)) { rd.form = 'evt'; rd.noWords = true; return; }
  // the effect of a keyword's reminder text ("Unearth {5}{B}{B}{B} (… Return this card from your graveyard to the battlefield …)"):
  // the keyword does it (Game: unearth), not this op
  if (!w && a && def && def.keywords && def.keywords.has && ['unearth', 'dredge'].some(k => new RegExp('^' + k + '\\b').test(lc(a.text)) && def.keywords.has(k))) { rd.form = 'keyword'; return; }
  // T20: "you may put an Aura or Equipment card from your hand or graveyard onto the battlefield attached to Danitha" (Danitha,
  // Benalia's Hope): one card of those subtypes from either zone; an Aura enters attached to the source (303.4f: not targeted),
  // an Equipment is attached by the data's attach step after it (read/attach.js self_host)
  { const sn = lc(def && def.name).split(/,| \/\/ /)[0].trim(), hm = /^(you may )?put an? ([a-z]+)(?: or ([a-z]+))? card from your hand or graveyard onto the battlefield attached to (.+)$/.exec(w);
    if (hm && sn && (hm[4] === sn || hm[4] === lc(def && def.name) || /^this (?:creature|permanent)$/.test(hm[4]))) {
      rd.form = 'hand_gy_attach'; rd.may = !!hm[1]; rd.subs = [hm[2], hm[3]].filter(Boolean); rd.to = 'battlefield'; rd.control = 'you'; return; } }
  // c5c34c (Dr. Leonard "Bones" McCoy): "… return that card to the battlefield under its owner's control with a +1/+1 counter on it at the
  // beginning of the next end step": the counter (filed as a put_counter of its own) is put on as it returns (effects.js withCountersOf)
  if (/\bwhen it dies this turn, return that card to the battlefield under its owner'?s control with a \+1\/\+1 counter on it at the beginning of the next end step\b/.test(lc(at))) { rd.withCounters = true; rd.counters = { '+1/+1': 1 }; }
  // T326: "You may put a creature card with mana value less than or equal to the number of lands you control onto the battlefield
  // from your hand or graveyard with two +1/+1 counters on it." (Nissa of Shadowed Boughs): one such card from either zone, the
  // cap counted as it resolves (read/amount.js), the counters put on as it enters
  { const hm = /^(you may )?put an? (creature|artifact|enchantment|permanent) card with mana value less than or equal to (the number of [a-z ]+? you control) onto the battlefield from your (?:hand or graveyard|graveyard or hand)(?: with (a|an|one|two|three) \+1\/\+1 counters? on it)?$/.exec(lc(at).replace(/^[^:]*:\s*/, '').replace(/\.$/, '').trim());
    if (hm && /from your (?:hand or graveyard|graveyard or hand)/.test(w)) {
      const AMT = require('./amount').read({ kind: 'variable', formula: hm[3] });
      if (AMT && !AMT.unread) { rd.form = 'hand_gy_mv'; rd.may = !!hm[1] || undefined; rd.kind = hm[2]; rd.cap = hm[3]; rd.to = 'battlefield'; rd.control = 'you';
        if (hm[4]) { rd.withCounters = true; rd.counters = { '+1/+1': ({ a: 1, an: 1, one: 1, two: 2, three: 3 })[hm[4]] }; } return; } } }
  // trip3 (Swift Warkite): "you may put a creature card with mana value 3 or less from your hand or graveyard onto the battlefield": a
  // fixed cap (effects.js 'hand_gy_mv')
  { const hm = /^(you may )?put an? (creature|artifact|enchantment|permanent) card with mana value (\d+) or less from your (?:hand or graveyard|graveyard or hand) onto the battlefield$/.exec(w);
    if (hm) { rd.form = 'hand_gy_mv'; rd.may = !!hm[1] || undefined; rd.kind = hm[2]; rd.cap = hm[3]; rd.to = 'battlefield'; rd.control = 'you'; return; } }
  // e3 (Next of Kin): "When enchanted creature dies, you may put a creature card you own with lesser mana value from your hand or from
  // the command zone onto the battlefield": one creature card of yours in either zone with mana value less than the dead creature's
  { const hm = /^(you may )?put a creature card you own with lesser mana value from your hand or from the command zone onto the battlefield$/.exec(w);
    if (hm && /^when enchanted creature dies, /.test(lc(at).trim())) { rd.form = 'hand_cmd_lesser'; rd.may = !!hm[1] || undefined; rd.to = 'battlefield'; rd.control = 'you'; return; } }
  // T198: "Return this card and [up to one other] target <kind> card from your graveyard to the battlefield [tapped]" (Sandman,
  // Shifting Scoundrel; Slimefoot and Squee) filed as two returns: this card (or_self), then the target card (chosen as the
  // ability is activated); each effect reads its own half of the sentence
  { const pm = e.op === 'reanimate' && f && /\breturn this card and ((?:up to one other )?target (?:land|creature) card) from your graveyard to the battlefield( tapped)?(?:\.|$| activate)/.exec(at || '');
    if (pm && f.or_self && !f.types) w = 'return this card from your graveyard to the battlefield' + (pm[2] || '');
    else if (pm && e.target.n_targets && (f.types || []).length === 1 && pm[1].endsWith((f.types[0]) + ' card') && (!/up to one other/.test(pm[1]) || (e.target.up_to && f.other))) w = 'return ' + pm[1] + ' from your graveyard to the battlefield' + (pm[2] || ''); }
  // T300 (Adarkar Valkyrie): the data's condition "When target creature [other than this creature] dies this turn" with "return that
  // card to the battlefield" as the words: the same delayed trigger as RB.flow 27 on the effect's own target (effects.js announce and runList read rd.whenDies)
  // (T326: the words may keep the condition before them, Graceful Reprieve; "is put into your graveyard this turn" (Saffi
  // Eriksdotter) is its death while you own it, rd.whenDiesOwn: effects.js checks the dead card's owner)
  { const wc = e.condition && /^when target creature is put into your graveyard this turn$/i.test(String(e.condition.text || '').trim());
    if (!rd.whenDies && wc && /^(?:when target creature is put into your graveyard this turn, )?return (?:it|that card) to the battlefield\b/.test(w) && e.target && e.target.n_targets && e.target.object) { rd.whenDies = true; rd.whenDiesOwn = true; rd.condRead = true; } }
  if (!rd.whenDies && e.condition && /^when target creature(?: other than (?:this creature|~))? dies this turn$/i.test(String(e.condition.text || '').trim()) && /^(?:when target creature(?: other than (?:this creature|~))? dies this turn, )?return (?:it|that card) to the battlefield\b/.test(w) && e.target && e.target.n_targets && e.target.object) { rd.whenDies = true; rd.condRead = true; }
  // T326: "each player chooses a creature type and returns any number of cards of that type from their graveyard to their hand"
  // (Grave Sifter): each player, in turn order from you, their own type and their own cards (effects.js gyReturn 'each_type_hand')
  if (/^each player chooses a creature type and returns any number of cards of that type from their graveyard to their hand$/.test(w)) { Object.assign(rd, { form: 'each_type_hand', who: 'each_player', from: 'own', to: 'hand' }); return; }
  // T326: "If you do, return that card under your control with a finality counter on it." (The Meathook Massacre II, its Oracle
  // words naming no zone): the data's graveyard-to-battlefield return, read with "to the battlefield" before "under your control"
  if (e.op === 'reanimate' && e.zone_from === 'graveyard' && e.zone_to === 'battlefield' && /^(?:if (?:you|they) (?:do|don'?t), )?return (?:that card|it) under your control\b/.test(w)) w = w.replace(/ under your control\b/, ' to the battlefield under your control');
  // T326 (Arden Angel, Tatsumasa): the card's own name as the object ("return Arden Angel from your graveyard"): this card (~)
  if (def && def.name) { const full = lc(def.name), short = full.split(/,| \/\/ /)[0].trim(); for (const nm of [full, short]) if (nm && w.includes(' ' + nm + ' ')) { w = w.split(' ' + nm + ' ').join(' ~ '); break; } }
  // c5c34c (Hakim, Loreweaver: "… to the battlefield attached to Hakim"): the card's own name as the host is this creature
  if (def && def.name) { const full = lc(def.name), short = full.split(/,| \/\/ /)[0].trim(); for (const nm of [full, short]) if (nm && w.endsWith(' attached to ' + nm)) { w = w.slice(0, -nm.length) + 'this creature'; break; } }
  // T326 (Ratonhnhaké꞉ton): "…, then attach it to that token": the data's own attach effect after it does that (read/attach.js host 'made')
  if (/, then attach it to that token$/.test(w) && a && (a.effects || []).some(x => x && x !== e && x.op === 'attach' && /^then attach it to that token\.?$/i.test(String(x.text || '').trim()))) w = w.replace(/, then attach it to that token$/, '');
  // e2 (Breach the Multiverse): the data puts "For each player, choose a creature or planeswalker card in that player's graveyard"
  // in the target's words and "Put those cards onto the battlefield …" as the effect's: the two sentences, as Ghouls' Night Out has them
  { const ot = lc(e.target && e.target.object && e.target.object.text).trim(); if (/^put those cards onto the battlefield\b/.test(w) && /^for each player, choose an? [a-z]+(?: or [a-z]+)? card in that player's graveyard$/.test(ot)) { w = ot + '. ' + w; rd.ownQual = true; } }
  if (/^return the other (?:to your hand|to the battlefield\b)/.test(w) && a && /\ban opponent chooses one of them\. return that card\b/.test(lc(a.text))) { rd.splitOther = true; w = w.replace(/^return the other /, 'return the chosen card '); }   // T326 (Wake to Slaughter: grammar's oppSplit)
  // T326 (Coin of Fate): "An opponent chooses one of the exiled cards. You put that card on the bottom of your library and return the
  // other to the battlefield tapped.": of the two cards the cost exiled (ctx.costGyExiled), the opponent's pick to the bottom, the other back
  if (/^return the other to the battlefield tapped$/.test(w) && a && /\ban opponent chooses one of the exiled cards\. you put that card on the bottom of your library and return the other to the battlefield tapped\b/.test(lc(a.text))) { rd.coinSplit = true; w = 'return the chosen card to the battlefield tapped'; }
  let why = grammar(rd, w);
  // (t, Otherworldly Journey: "At the beginning of the next end step, return that card …" with that timing filed as its condition too):
  // the condition is only the timing the words lead with (effects.js runList: met when the delayed return runs, not delayed again)
  if (rd.leadDelay && e.condition && lc(e.condition.text).replace(/[.,]$/, '') === 'at the beginning of ' + (rd.delay === 'yourEnd' ? 'your' : 'the') + ' next end step') rd.condTiming = true;
  // e2 (Lae'zel's Acrobatics): "Return those cards to the battlefield …, then exile them again.": the data files the exile as the
  // effect after it (an exile of "them", the cards this returned); the return itself is the words before it
  if (!why && rd.thenSacBeside && !(a && listOf(a.effects, []).some(x => x && x.op === 'sacrifice_forced'))) why = 'after: then sacrifice';   // (c5c34c Nim Devourer: only with that sacrifice)
  if (!why && rd.losesAllBeside && !(a && listOf(a.effects, []).some(x => x && x.op === 'change_type' && x.becomes && x.becomes.loses_abilities))) why = 'after: it loses all abilities';   // (c5 Retched Wretch: only with that change_type)
  if (why === 'after: then exile them again' && a) { const L = listOf(a.effects, []), x = L[L.indexOf(e) + 1]; if (x && x.op === 'exile' && /^then exile them again\.?$/.test(lc(x.text))) why = null; }
  // T313 (Deathmist Raptor): the data cut "you may" off the effect's own words ("… you may return this card from your graveyard …"):
  // read/optional.js sees no choice, so nobody asked; gyReturn asks (rd.mayLost)
  if (!rd.may && rd.own && !/\bmay\b/.test(rd.own) && a && a.kind === 'triggered' && at.includes('you may ' + rd.own)) rd.mayLost = true;
  if (rd.toWords && rd.toWords !== 'shuffle' && rd.toWords !== 'bottom' && rd.toWords !== to && !(to === 'library' && rd.toWords === 'library')) {
    // the words say where it goes; the data's zone_to disagrees (a misfiled hand/battlefield): the words win
    rd.to = rd.toWords;
  } else if (rd.toWords === 'bottom' || rd.toWords === 'shuffle') rd.to = rd.toWords;
  rd.from = rd.fromWords ? fromOf(rd.fromWords, e) : fromOf(w, e);
  if (rd.fromTp) rd.from = 'tp';   // T313: the target player's graveyard (ctx.tpNow)
  if (rd.perSeatOne) Object.assign(rd, { from: 'any', perSeat: 1, perSeatType: rd.perSeatOne, perSeatAll: true });   // T313: every player's, one each
  // T313 (Reincarnation): "a creature card from its owner's graveyard … under the control of that creature's owner": the owner of the
  // creature the delayed dies trigger is about; anything else naming its owner's graveyard is not read
  // e2 (Endless Whispers' grant: "choose target opponent. That player puts this card from its owner's graveyard onto the battlefield
  // under their control at the beginning of the next end step"): this card, in its own owner's graveyard (where it went as it
  // died), under the chosen opponent's control (rd.control 'tp', as Plague Reaver's; effects.js runList hands it the opponent)
  if (rd.fromEvtOwner && rd.obj === 'self' && rd.who === 'that_player' && rd.controlUnread && why === 'after: under their control' && e.target && e.target.who === 'target_opponent' && /^that player puts this card from its owner'?s graveyard onto the battlefield under their control\b/.test(w)) {
    rd.control = 'tp'; rd.controlUnread = false; rd.fromEvtOwner = false; why = null; }
  // T326 (The Beamtown Bullies): "Target opponent whose turn it is puts target nonlegendary creature card from your graveyard onto the
  // battlefield under their control": the data files "Target opponent whose turn it is" as the condition; the player is the active
  // player when an opponent (effects.js chosenPlayer rd.activeOpp: none on your own turn, so no activation), the card comes under
  // that player's control (rd.control 'tp')
  if (rd.controlUnread && why === 'after: under their control' && e.target && e.target.who === 'target_opponent' && /^target opponent whose turn it is$/i.test(String((e.condition && e.condition.text) || '').trim()) && /^puts target [a-z ]+ card from your graveyard onto the battlefield under their control$/.test(w)) {
    rd.control = 'tp'; rd.controlUnread = false; rd.activeOpp = true; rd.condRead = true; why = null; }
  if (rd.fromEvtOwner) { if (rd.control === 'evtOwner' && !why) rd.from = 'evtOwner'; else { rd.form = 'unread'; rd.unread = "from its owner's graveyard: " + w.slice(0, 100); return; } }
  else if (rd.control === 'evtOwner' && !why) { rd.form = 'unread'; rd.unread = "under the control of that creature's owner: " + w.slice(0, 100); return; }
  if ((rd.who === 'each_player' || rd.who === 'each_opponent') && /\btheir graveyard\b/.test(w)) rd.from = 'own';
  if (!rd.control && rd.to === 'battlefield') rd.control = rd.obj === 'pick' || rd.obj === 'aura' || rd.obj === 'top' ? 'you' : null;

  // "It's an enchantment. (It's not a creature.)" (the Enduring cycle)
  if (/\bit'?s not a creature\b|\bit'?s an enchantment\b/.test(w + ' ' + at)) rd.enchantment = true;
  // "That creature is a black Zombie in addition to its other colors and types" (Dread Slaver, Grave Betrayal)
  { const m = /\b(?:that creature|it) is an? (white|blue|black|red|green) ([a-z]+) in addition to its other colou?rs and types\b/.exec(at); if (m) { rd.addColour = COLOUR[m[1]]; rd.addSub = m[2][0].toUpperCase() + m[2].slice(1); } }
  // T326: "That creature is a Vampire in addition to its other types" (Sorin, Vengeful Bloodlord): the subtype alone (a real one)
  { const m = !rd.addSub && /\b(?:that creature|it|he|she)(?: is|'s) an? ([a-z]+) in addition to (?:its|his|her) other (?:creature )?types\b/.exec(at); if (m && SUBS_RA().has(m[1])) rd.addSub = m[1][0].toUpperCase() + m[1].slice(1); }   // (e2 Fang, Roku's Companion: "He's a Spirit …")
  // T313 (Ghouls' Night Out): "They're black Zombies in addition to their other colors and types" after a return of several cards
  { const m = rd.to === 'battlefield' && /\bthey'?re (white|blue|black|red|green) ([a-z]+?)s in addition to their other colou?rs and types\b/.exec(at); if (m && !rd.addColour) { rd.addColour = COLOUR[m[1]]; rd.addSub = m[2][0].toUpperCase() + m[2].slice(1); } }
  // "It's a Spirit Detective. (It's no longer a Human.)" (Otherworldly Escort): the creature types it has after the return, in place of
  // its printed ones (a1093 game 50: the Escort came back a Human, so its "if it's not a Spirit" let it return a second time)
  { const m = rd.to === 'battlefield' && /\bit'?s an? ([a-z]+(?: [a-z]+)*)\.\s*\(it'?s no longer an? ([a-z]+)\.\)/.exec(at);
    if (m && m[1].split(' ').every(x => SUBS_RA().has(x))) rd.setSubs = m[1].split(' '); }
  if (/\bface down\b[^.]*\.\s*it'?s an? forest land\b/.test(w + '. ' + at)) rd.faceDownForest = true;
  if (/\bif (?:it was|they were) a creature\b/.test(at)) rd.wasCreature = true;
  // "If it would leave the battlefield, exile it instead of putting it anywhere else" (Whip of Erebos, Gruesome Encore, Dreams
  // of the Dead): a replacement on the object this returned, for as long as it stays (the op after it that carries those words
  // is this, not one of its own)
  if (rd.to === 'battlefield' && /\bif (?:it|that creature|the creature|that card) would leave the battlefield, exile it instead\b|\bif those auras would leave the battlefield, exile them instead\b/.test(at)) {   // (T326: "those Auras", Storm Herald)
    rd.leaveExile = true;
    for (const x of listOf(a && a.effects, [])) {
      if (x === e || (x.op !== 'exile' && x.op !== 'restriction')) continue;
      const xw = lc(x.text) + ' ' + lc(x.condition && x.condition.text);
      if (/^exile (?:it|them|those [a-z]+) at the beginning of\b/.test(lc(x.text))) continue;   // (T326: its own delayed exile, the replacement's words after it: Storm Herald)
      if (/\bwould leave the battlefield\b/.test(xw) || /^exile it instead of putting it anywhere else\b/.test(lc(x.text))) x.rdBy = 'reanimate';
    }
  }
  // T5 (Teferi's Time Twist): "Return that card to the battlefield … If it enters as a creature, it enters with an additional
  // +1/+1 counter on it." — the branch after it is this return's (effects.js putBack0: rd.creatureCounters, only a creature)
  if (rd.to === 'battlefield' && a && Array.isArray(a.effects)) {
    const x = a.effects[a.effects.indexOf(e) + 1], sub = x && x.op === 'branch' && x.sub && x.sub.length === 1 ? x.sub[0] : null;
    const cm = sub && sub.op === 'put_counter' && x.condition && /^if it enters as a creature$/i.test(String(x.condition.text || '').trim())
      && /^if it enters as a creature, it enters with (a|an|one|two|three) (?:additional )?(\+1\/\+1) counters? on it\.?$/i.exec(String(x.text || '').trim());
    if (cm) { rd.creatureCounters = { [cm[2]]: { a: 1, an: 1, one: 1, two: 2, three: 3 }[cm[1].toLowerCase()] }; x.rdBy = 'reanimate'; }
  }
  // "…to the battlefield. Put a +1/+1 counter on each of those creatures." (Smile at Death): the put_counter after it lands on
  // what this returned, after it entered (not "enters with")
  if (rd.to === 'battlefield' && /\bput an? ([+-]\d\/[+-]\d) counter on each of (?:those creatures|them)\b/.test(at)) rd.thenCounters = /\bput an? ([+-]\d\/[+-]\d) counter on each of (?:those creatures|them)\b/.exec(at)[1];

  if (!why && rd.perEach) rd.n = null;
  if (!why && rd.attachSelf) { const L = listOf(a && a.effects, []), x = L[L.indexOf(e) + 1];
    if (x && x.op === 'attach' && /^this equipment$/i.test(String((x.target && x.target.object && x.target.object.text) || '').trim()) && def && (def.isEquipment || (def.subLc || []).includes('equipment'))) x.rdBy = 'reanimate';
    else { rd.form = 'unread'; rd.unread = 'attach this Equipment: ' + w.slice(0, 100); return; } }
  // T313 (Sinister Waltz): "… and put the other on the bottom of your library": the target not returned (the data's tuck after it is
  // this return's: rdBy)
  if (!why && rd.randomOf && a) { const L = listOf(a.effects, []), x = L[L.indexOf(e) + 1];
    if (x && x.op === 'tuck' && /^(?:and )?put the others? on the bottom of your library\.?$/.test(lc(x.text))) { rd.restBottom = true; x.rdBy = 'reanimate'; }
    else if (/\bput the others?\b/.test(at)) { rd.form = 'unread'; rd.unread = 'the other targets: ' + at.slice(0, 100); return; } }
  // K8 (Moseo, Vein's New Dean): "return up to one target creature card with mana value X or less …, where X is <an amount>":
  // the X caps the target's mana value, it is not the number of cards; the target filter reads X only from a paid X (filter.js),
  // so the cap would hold nothing: unread
  // T8: an amount read/amount.js reads (Guardian Scalelord "this creature's power", Moseo "the amount of life you gained this
  // turn"): rd.xAmt, counted as targets are chosen and again on resolution (effects.js announce / run set g._runX from it)
  // (only when the data's target holds the "mana value X" words the filter caps it with: Rodolf Duskbringer's does not)
  // T59: the data dropped the "mana value X or less" words off the target (Rodolf Duskbringer, Astelli Reclaimer) while the
  // sentence's object holds them: the reading puts the cap back on the target, so the filter caps by X (else it caps nothing)
  const tObj = e.target && e.target.object;
  const capLost = !why && rd.xWords && tObj && !/\bmana value x\b/.test(lc(tObj.text || '')) && /\bmana value x or less\b/.test(lc(rd.what || ''));
  if (!why && rd.xWords && (capLost || /\bmana value x\b/.test(lc(tObj && tObj.text || ''))) && !/\{x\}/i.test(String((a && a.cost && a.cost.mana) || ''))) {
    const xm = /\bwhere x is ([a-z0-9 ~'{}-]+?)(?:\.|$)/.exec(w), A = require('./amount');
    const r = xm && A.read({ kind: 'variable', formula: xm[1] });
    // T59: one more amount the counter counts: "the amount of mana spent to cast this creature" (Game#settleSpent manaSpent,
    // filter.js quantity). (T326: and "the number of modified creatures you control", Unforgiving One)
    // (T326: a count of your own permanents, "the number of modified creatures you control" (Unforgiving One): filter.js phraseObjs)
    const okAmt = r && !r.unread && r.what !== 'special' && (r.what === 'stat' || (r.what === 'count' && r.count === 'permanents' && r.zone === 'battlefield' && r.whose === 'you') || /^the amount of life you gained this turn$/.test(xm[1]) ||
      /^the amount of mana spent to cast this creature$/.test(xm[1]) || /^the amount of damage this creature dealt to that player$/.test(xm[1]) || /^the amount of \{s\} spent to cast this spell$/.test(xm[1]) || (r.what === 'count' && r.count === 'players' && r.whose === 'opp' && !!r.t274 && /^the number of players you attacked this combat$/.test(xm[1])));   // c5 (Custodi Soulcaller: read/amount.js fam274)   // (T198: Venerable Warsinger, Blood on the Snow)
    if (okAmt) { rd.xAmt = { kind: 'variable', formula: xm[1] }; if (capLost) tObj.text = (tObj.text ? tObj.text + ' ' : '') + 'mana value X or less'; }
  }
  if (!why && !rd.xAmt && rd.xWords && /\bmana value x\b/.test(lc(rd.what || '') + ' ' + lc(e.target && e.target.object && e.target.object.text || '')) && /\bwhere x is\b/.test(w) && !/\{x\}/i.test(String((a && a.cost && a.cost.mana) || ''))) { rd.form = 'unread'; rd.unread = 'mana value X where X is an amount (not a paid X): ' + w.slice(0, 120); return; }
  // T326 (Isareth the Awakener, Tameshi, Ruthless Technomancer, Rydia, Ascend from Avernus): a cap the data dropped off the target
  // while the sentence's object holds it, with no "where X is": a paid X caps what filter.js reads ("mana value X [or less]",
  // "power / toughness X or less"), put back on the target; any other such words with nothing on the target to hold them: unread
  if (!why && !rd.xAmt && !rd.xWords && !rd.totalMv && tObj) {
    const q = /\bwith ((?:mana value|power|toughness) .+?)(?= from\b| in\b| to (?:the|your|its|their|an?)\b|$)/.exec(lc(rd.what || ''));
    // "with mana value less than or equal to Carmen's power" (Carmen, Cruel Skymarcher): X is the source's power (rd.xAmt, as T8's;
    // set on every reading: the words put on the target stay on the data, read again by the next game's deck)
    const self = def && def.name ? lc(def.name).split(',')[0] : null;
    const sp = q && /^mana value less than or equal to (.+?)'s power$/.exec(q[1]);
    // (only when the target holds no mana value words of its own: Alesha's and Gurgling Anointer's filter reads them, f.rdq)
    const ownMv = /\bmana value\b/.test(lc(tObj.text || '').replace(/\bwith mana value x or less\b/, '')) || !!tObj.mv_cmp;
    if (sp && !ownMv && (sp[1] === 'this creature' || sp[1] === '~' || (self && (sp[1] === self || sp[1] === lc(def.name))))) {
      rd.xAmt = { kind: 'variable', formula: "this creature's power" };
      if (!/\bmana value x or less\b/.test(lc(tObj.text || ''))) tObj.text = (tObj.text ? tObj.text + ' ' : '') + 'with mana value X or less';
    }
    const held = /\b(?:mana value|power|toughness)\b/.test(lc(tObj.text || '')) || !!tObj.mv_cmp || !!tObj.power_cmp || !!tObj.toughness_cmp;
    if (q && !held) {
      if (/^(?:mana value x(?: or less)?|(?:power|toughness) x or less)$/.test(q[1])) tObj.text = (tObj.text ? tObj.text + ' ' : '') + 'with ' + q[1].replace(/\bx\b/, 'X');   // (X as the words have it: Game#activatable's graveyard check leaves a cost's X to the cost)
      else { rd.form = 'unread'; rd.unread = 'qualifier: with ' + q[1]; return; }
    }
  }
  if (!why && rd.condWords && !e.condition && !(PARENT.get(e) && PARENT.get(e).condition) && !(a && (a.condition || (a.trigger && a.trigger.condition)))) rd.form = 'unread', rd.unread = 'a condition the data does not hold: ' + rd.condWords;
  if (rd.form === 'unread') return;
  if (why) {
    // the data cut a clause off the sentence ("then return it", "tapped", "under your control") and the ability's sentence
    // is the reading: a fragment's own words are not the sentence
    rd.form = 'unread'; rd.unread = why + ' | ' + w.slice(0, 120);
    return;
  }

  // ── which form ──
  const anaph = rd.obj === 'that';
  // T326 (Telemin Performance): "then you put the creature card onto the battlefield under your control" after the reveal-until a
  // creature card and the graveyard step for the others (read/reveal.js 'until'): the card found
  { const tm = /^then you put the ([a-z]+) card onto the battlefield under your control$/.exec(w);
    if (tm) { const L = listOf(a && a.effects, []), i = L.indexOf(e), p = i > 1 ? L[i - 2] : null, q = i > 0 ? L[i - 1] : null;
      if (rd.theKind === tm[1] && p && p.op === 'reveal' && q && q.op === 'mill' && new RegExp('^(?:target opponent|target player|that player) reveals cards from the top of their library until they reveal an? ' + tm[1] + ' card\\.?$').test(lc(p.text).trim())) { rd.form = 'reveal_hit'; rd.control = 'you'; return; } }
    // ("the <type> card" read nowhere else: no other card's step to stand for)
    if (rd.theKind) { rd.form = 'unread'; rd.unread = 'object: the ' + rd.theKind + ' card'; return; } }
  if (rd.obj === 'self' || (f.or_self && !f.types && !f.sub && !f.text && rd.obj !== 'that')) {
    rd.form = 'self';
    // T89: "exile this creature. Return this creature to the battlefield … at the beginning of the next end step" (Saltskitter):
    // the card comes back from exile, not from a graveyard
    if (e.zone_from === 'exile') { rd.gy = false; rd.selfZone = 'exile'; }
    return;
  }
  if (rd.obj === 'aura') { rd.form = 'aura'; rd.from = 'any'; return; }
  if (rd.obj === 'top') { rd.form = 'top'; return; }
  if (rd.splitOther) { rd.form = 'split_other'; rd.targeted = false; rd.n = null; return; }
  if (rd.coinSplit) { rd.form = 'coin_split'; rd.targeted = false; rd.n = null; return; }
  if (rd.obj === 'chosen') { if (f.types || f.sub || e.target && e.target.n_targets) { rd.form = 'pick'; rd.targeted = true; rd.n = (e.target && e.target.n_targets) || null; } else rd.form = 'chosen'; return; }
  if (rd.obj === 'whole_gy') { rd.form = 'shuffle_gy'; rd.to = 'shuffle'; rd.who = rd.who || 'you'; return; }
  if (rd.obj === 'commander') { rd.form = 'commander_hand'; rd.to = 'hand'; rd.gy = false; return; }   // T326 (effects.js gyReturn)
  if (rd.oppChoose) { rd.form = 'opp_choose'; rd.control = 'you'; return; }
  if (!rd.chooseOpp && rd.who === 'that_player' && /\bchoose an opponent\. return [^."]*, then that player returns\b/.test(at || '')) rd.chooseOpp = true;   // (Infernal Offering)
  if (rd.chooseOpp && rd.who === 'that_player') { rd.form = 'opp_own'; rd.from = 'own'; return; }
  // Mimic Vat: "return each other card exiled with this artifact to its owner's graveyard"
  if (rd.obj === 'exiled' && rd.to === 'graveyard') { rd.form = 'exiled_other'; return; }
  // c5c34c (The Borg Queen): "target opponent exiles cards … until they exile a creature card. Assimilate that card.": that creature
  // card onto YOUR battlefield assimilated (effects.js gyReturn 'assim_that'), the rest left for the step after it
  if (rd.assimilate && rd.obj === 'that' && e.zone_from === 'exile' && /\buntil they exile an? creature card\. assimilate that card\b/.test(lc(at || ''))) { rd.form = 'assim_that'; rd.control = 'you'; rd.mine = false; return; }
  // c5c34c (The Grim Captain): "you may put an exiled creature card used to craft ~ onto the battlefield under your control tapped
  // and attacking": one of the creature cards its craft exiled (Game craftedWith), still in exile (effects.js blink rd.crafted)
  if (rd.what === 'exiled creature card used to craft ~' && rd.control === 'you' && rd.to === 'battlefield') { rd.form = 'blink'; rd.crafted = true; rd.mine = true; rd.n = 1; return; }
  // D4f (Athreos, Shroud-Veiled: "Whenever a creature with a coin counter on it … is put into exile, return that card to the battlefield
  // under your control"): the card the exile trigger is about, anyone's (effects.js gyReturn 'evt'), not a blink's second half
  if (e.zone_from === 'exile' && rd.obj === 'that' && a && a.trigger && a.trigger.event === 'exiled' && rd.to === 'battlefield') { rd.form = 'evt'; rd.fromExile = true; return; }
  // (p, v's open item: Sentinel of Lost Lore, "Return target card you own in exile that has an Adventure to your hand", with a fitting
  // card in exile resolved to nothing as a blink's second half): a targeted card in exile with no exile before it in the ability and
  // none of "exiled with" is the target itself (effects.js gyReturn 'exile_target'): your own (rd.mine, "you own"), of the card's
  // Adventure (rd.adventure), to rd.to
  if (e.zone_from === 'exile' && rd.obj === 'pick' && rd.targeted && e.target && e.target.object && e.target.object.zone === 'exile' && !/\bexiled with\b/.test(String(rd.what || ''))
    && !(a && a.effects || []).slice(0, Math.max(0, (a && a.effects || []).indexOf(e))).some(x => x && x.op === 'exile')) {
    const wt = String(rd.what || '');
    rd.form = 'exile_target'; rd.mine = /\byou own\b/.test(wt) || e.target.object.controller === 'you'; rd.adventure = /\bthat has an adventure\b/.test(wt);
    if (rd.control == null) rd.control = 'owner';
    return;
  }
  if (e.zone_from === 'exile' || rd.obj === 'exiled') {
    rd.form = 'blink'; rd.mine = rd.control === 'you';
    // (v, mix731 g5: Livio, Oathsworn Sentinel's "Return all exiled cards with aegis counters on them to the battlefield under their
    // owners' control", activated with none and never returning one): every card in any exile with a counter of that kind (rd.ctrOn;
    // effects.js blink), not the cards an exile before it took
    { const km = rd.all && /^exiled cards with ([a-z]+) counters on them$/.exec(rd.what || ''); if (km) rd.ctrOn = km[1]; }
    if (/^put all cards from the pile of your choice onto the battlefield under your control$/.test(rd.words || '')) { rd.pile = true; rd.mine = false; }   // T326 (Boneyard Parley: effects.js runList 'opp_piles')
    // T215 (silent fault: Asmodeus, Safe Haven …): "return all / each card(s) exiled with <this permanent>" with no exile before it in
    // the same ability is not a blink's second half: every card in exile its source exiled (o.exiledWith), wherever it went in
    // between (effects.js blink rd.withSrc); with an exile before it, the blink pair as before
    { const i = (a && a.effects || []).indexOf(e); const wk = /\b(?:all|each) (?:(artifact|creature|enchantment|land|planeswalker) )?cards?(?: you own)? exiled with\b/.exec(w); if (wk && !(a && a.effects || []).slice(0, Math.max(0, i)).some(x => x && x.op === 'exile')) { rd.withSrc = true; if (wk[1]) rd.withKind = wk[1]; } }
    // (T326 S.S. Botany Bay: "return each creature card you own exiled with it": of that card type (rd.withKind), your own (rd.mine))
    // (D4e Ghost Vacuum: "Put each creature card exiled with this artifact onto the battlefield under your control": every owner's
    // card it exiled, put under your control (effects.js blink rd.steal); "you own" keeps it to yours, as before)
    if (rd.withSrc && rd.control === 'you' && !/\byou own exiled with\b/.test(w) && /\bunder your control\b/.test(w)) { rd.mine = false; rd.steal = true; }
    if (rd.control == null) rd.control = 'owner';
    return;
  }
  if (rd.thisWay && (rd.to === 'battlefield' || rd.gyWay)) { rd.form = 'this_way'; return; }
  // P31j (D14): "it" in a trigger whose own intervening if keeps this card in your graveyard ("At the beginning of your upkeep, if
  // this card is in your graveyard, you may pay {1}{B}{B}. If you do, return it to your hand", Pyre Zombie) is this card
  if (anaph && selfInGy(a)) { rd.form = 'self'; rd.obj = 'self'; return; }
  // T22 (detector): "For each player, choose up to one target creature card in that player's graveyard. Put those cards onto the
  // battlefield" (Afterlife from the Loam): one target per player, chosen as it is cast; not the event's card. No form reads it.
  // T103: read: rd.perSeat (up to N targets in each player's graveyard, of rd.perSeatType), chosen as it goes on the stack (form 'pick',
  // targeted, from 'any'); "under your control" from the words
  { const pm = anaph && /^(?:return|put) those cards\b/.test(w) && /\bfor each player, choose up to (one|two|three) target ([a-z]+ )?cards? in that player's graveyard\b/.exec(at);
    if (pm) { if (!/^put those cards onto the battlefield under your control$/.test(w)) { rd.form = 'unread'; rd.unread = 'one target in each player\'s graveyard: ' + w.slice(0, 100); return; }
      Object.assign(rd, { form: 'pick', from: 'any', targeted: true, upTo: true, perSeat: { one: 1, two: 2, three: 3 }[pm[1]], perSeatType: pm[2] ? pm[2].trim() : null, to: 'battlefield', control: 'you', n: null }); return; } }
  // T219: "Put that card onto the battlefield under your control" right after another player's reveal-until (read/reveal.js
  // 'until', whose that / defending: Curse of Unbinding): the card that reveal found, from that player's library
  if (anaph && /^put that card onto the battlefield under your control$/.test(w)) {
    const L = listOf(a && a.effects, []), i = L.indexOf(e), p = i > 0 ? L[i - 1] : null;
    if (p && p.op === 'reveal' && /^(?:that|defending) player reveals cards from the top of their library until they reveal an? [a-z ]+ card$/.test(lc(p.text).replace(/\.$/, ''))) { rd.form = 'reveal_hit'; rd.control = 'you'; return; }
  }
  // mix15 (Identity Echo): "Reveal cards from the top of your library until you reveal a creature or planeswalker card. Put that card onto
  // the battlefield and the rest on the bottom of your library in a random order.": the card your own reveal found (rd.restBottom: the rest)
  if (anaph && /^put that card onto the battlefield(?: and the rest on the bottom of your library in a random order)?$/.test(w)) {
    const L = listOf(a && a.effects, []), i = L.indexOf(e), p = i > 0 ? L[i - 1] : null;
    if (p && p.op === 'reveal' && /^reveal cards from the top of your library until you reveal an? [a-z ]+ card$/.test(lc(p.text).replace(/\.$/, ''))) { rd.form = 'reveal_hit'; rd.restBottom = /\bthe rest\b/.test(w); return; }
  }
  // e2 (O-Kagachi Made Manifest): "defending player chooses a nonland card in your graveyard. Return that card to your hand.": the
  // card that player picked (effects.js gyReturn 'opp_choice'), not the event's object
  if (anaph && /^return that card to your hand$/.test(w)) {
    const L = listOf(a && a.effects, []), i = L.indexOf(e), p = i > 0 ? L[i - 1] : null;
    const cm = p && p.op === 'choose' && /^(defending player|an opponent|target opponent) chooses an? (nonland )?card (?:in|from) your graveyard$/.exec(lc(p.text).replace(/\.$/, ''));
    if (cm && cm[1] === 'defending player') { rd.form = 'opp_choice'; rd.nonland = !!cm[2]; rd.chooser = 'defending'; return; }
  }
  // trip3 (Song of Inspiration; cards.js rdAimed): "Return those cards to your hand" after "Choose up to two target permanent cards
  // in your graveyard": the cards the spell targets (the first row's return holds the target: effects.js gyReturn 'aimed')
  // T326 (Bortuk Bonerattle): "Otherwise, put it into your hand." after a targeted return of a card from your graveyard to the battlefield
  // under a condition: the card that return targeted (effects.js gyReturn 'aimed')
  if (anaph && rd.to === 'hand' && /^put it into your hand$/.test(w) && e.condition && /^otherwise\.?$/i.test(String(e.condition.text || '').trim())) {
    const L = listOf(a && a.effects, []), i = L.indexOf(e), p = i > 0 ? L[i - 1] : null;
    if (p && p.op === 'reanimate' && p.condition && p.target && p.target.n_targets === 1 && p.target.object && p.target.object.zone === 'graveyard') { rd.form = 'aimed'; return; } }
  if (e && e.rdAimed && rd.to === 'hand') { rd.form = 'aimed'; if (e.target && e.target.object) rd.targeted = true; return; }
  // c5c34c (Brilliance Unleashed): "Choose target artifact card in your graveyard. Return it to the battlefield …": the data's target on
  // this effect is the card "it" names (one target, chosen as it goes on the stack), not an event's object
  if (anaph && rd.asCreature && e && e.target && e.target.n_targets === 1 && e.target.object && e.target.object.zone === 'graveyard' && /\bchoose target artifact card in your graveyard\. return it to the battlefield\b/.test(at)) { Object.assign(rd, { form: 'pick', from: 'you', targeted: true, n: 1 }); return; }
  if (anaph) { rd.form = 'evt'; return; }
  rd.form = 'pick';
  if (rd.from === 'any' || rd.from === 'opp') { if (rd.control == null) rd.control = 'you'; }
  if (rd.targeted && !rd.n && !rd.any) rd.n = null;
}
function selfInGy(a) { const t = a && a.kind === 'triggered' && a.trigger && a.trigger.event !== 'dies' && a.trigger.condition && lc(a.trigger.condition.text); return !!t && /^if (?:this card|this creature|[a-z0-9 ,'-]+?) is in your graveyard$/.test(t); }
function eatSimple(rd, w) { if (/\btapped\b/.test(w)) rd.tapped = true; }

// Every effect of these ops in an ability, matched to the ability's sentences in order (a text-less effect takes the next
// sentence its neighbours did not claim).
function walkAbility(a, def) {
  const list = listOf(a.effects, []);
  const ds = list.filter(e => OPS.has(e.op));
  if (!ds.length) return;
  const cl = clausesOf(a.text), used = new Set();
  // c5 (Ulamog's Reclaimer): a sentence that is exactly a tuck's own words is the tuck's, never a text-less return's (tuck only: a
  // sacrifice's or a put's sentence may be the one the return reads, Danse Macabre, Earth's Mightiest Heroes)
  for (const e of list) { if (!e || e.op !== 'tuck') continue; const own = lc(e.text).replace(/\.$/, '').trim(); if (!own) continue; const i = cl.findIndex((c, k) => !used.has(k) && (c.trim().replace(/\.$/, '') === own || c.trim().replace(/\.$/, '').endsWith(', ' + own))); if (i >= 0) used.add(i); }
  for (const e of ds) { const own = lc(e.text).replace(/\.$/, ''); if (!own || !RETURN_VERB.test(own)) continue; const i = cl.findIndex((c, k) => !used.has(k) && c.includes(own.slice(0, 24))); if (i >= 0) used.add(i); }
  let k = 0;
  for (const e of ds) {
    const own = lc(e.text).replace(/\.$/, '');
    let c = null;
    if (!(RETURN_VERB.test(own) && /\b(?:graveyard|battlefield|hand|library|exiled)\b/.test(own))) {
      while (k < cl.length && used.has(k)) k++;
      if (k < cl.length) { used.add(k); c = cl[k++]; } else if (cl.length) c = cl[cl.length - 1];
      // a fragment ("tapped", "under your control"): the sentence that holds it
      if (own && c && !c.includes(own)) { const j = cl.findIndex(x => x.includes(own)); if (j >= 0) c = cl[j]; }
    }
    read(e, a, def, c);
  }
  // T151: "you may return this card from your graveyard to the battlefield attached to that creature" with the data's split:
  // the return's words stop at "to the battlefield" and the next effect is an attach whose words are only "attached to that
  // creature" (Dragon Breath, Dragon Fangs): that rider is the return's (rd.attachedTo, effects.js putBack0)
  for (let i = 0; i + 1 < list.length; i++) {
    const e = list[i], x = list[i + 1];
    if (!OPS.has(e.op) || !e.rd || e.rd.form !== 'self' || e.rd.to !== 'battlefield' || e.rd.attached || !x || x.op !== 'attach') continue;
    const own = lc(e.text).replace(/\.$/, '').trim(), xs = lc(x.text).replace(/\.$/, '').trim();
    if (/to the battlefield$/.test(own) && xs === 'attached to that creature' && lc(a.text).includes(own + ' ' + xs)) { e.rd.attached = true; e.rd.attachedTo = 'that creature'; }
  }
  // twin (Harvest Hand): "return it to the battlefield transformed under your control" with the data's split: the return's words
  // stop at "to the battlefield" and the next effect is a transform_flip whose words are only "transformed [under your control]":
  // that rider is the return's (rd.transformed, 712.14a; effects.js reanimate skips the transform_flip after it)
  for (let i = 0; i + 1 < list.length; i++) {
    const e = list[i], x = list[i + 1];
    if (!OPS.has(e.op) || !e.rd || e.rd.to !== 'battlefield' || e.rd.transformed || !x || x.op !== 'transform_flip') continue;
    const own = lc(e.text).replace(/\.$/, '').trim(), xs = lc(x.text).replace(/\.$/, '').trim();
    if (/to the battlefield$/.test(own) && /^transformed(?: under your control)?$/.test(xs) && lc(a && a.text).includes(own + ' ' + xs)) { e.rd.transformed = true; if (/under your control/.test(xs)) e.rd.control = 'you'; }
  }
  // T326 (Vengeful Strangler): "When this creature dies, return it to the battlefield transformed under your control attached to
  // target creature or planeswalker an opponent controls.": the dead card's Aura face, on a target chosen as the trigger goes on
  // the stack (rd.attachedTo 'target', rd.attachTgt; effects.js gyReturn 'evt', putBack0; Game#targetsAvailable)
  // T3 (Necrotic Plague): "When enchanted creature dies, its controller chooses target creature one of their opponents controls. Return
  // this card from its owner's graveyard to the battlefield attached to that creature.": the dead creature's controller targets a
  // creature of one of their opponents as the trigger goes on the stack (rd.chooser 'evtCtl'; effects.js gyReturn 'self'); the Aura
  // comes back under its owner's control; the attach after it is these words (read/attach.js, claimed)
  if (a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'dies' && /^when enchanted creature dies, its controller chooses target creature one of their opponents controls\. return this card from its owner'?s graveyard to the battlefield attached to that creature\.?$/.test(lc(a.text).trim())) {
    for (const e of list) if (OPS.has(e.op) && e.rd && e.rd.fromEvtOwner && e.rd.obj === 'self' && e.rd.to === 'battlefield') {
      delete e.rd.unread; delete e.rd.fromEvtOwner;
      Object.assign(e.rd, { form: 'self', control: 'owner', attached: true, attachedTo: 'target creature', chooser: 'evtCtl', targeted: true });
    }
  }
  { const at = dfcAttachTarget(a);
    if (at) for (const e of list) if (OPS.has(e.op) && e.rd && e.rd.form === 'evt' && e.rd.transformed && e.rd.to === 'battlefield' && e.rd.control === 'you' && !e.rd.attached) { e.rd.attached = true; e.rd.attachedTo = 'target'; e.rd.attachTgt = at; }
  }
}
/** "When this creature dies, return it to the battlefield transformed under your control attached to target <creature / planeswalker /
 *  creature or planeswalker> an opponent controls": { types, opp }; else null. */
function dfcAttachTarget(a) {
  if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'dies') return null;
  const m = /^when this creature dies, return it to the battlefield transformed under your control attached to target (creature or planeswalker|creature|planeswalker) an opponent controls\.?$/.exec(lc(a.text).trim());
  return m ? { types: m[1].split(' or '), opp: true } : null;
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities', 'cmdAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
  // "Creature cards in graveyards and libraries can't enter the battlefield" (Grafdigger's Cage) / "Permanent cards in
  // graveyards can't enter the battlefield" (Soulless Jailer): def.gyEnterLock = the card types it stops, while it is on the
  // battlefield (Effects putBack reads it)
  const lk = /(?:^|\n|\. )(creature|permanent|artifact|enchantment|land) cards in graveyards(?: and libraries)? can'?t enter the battlefield\b/i.exec(String(def.text || '').replace(/\([^)]*\)/g, ''));
  def.gyEnterLock = lk ? lk[1].toLowerCase() : null;
}

/** At run time, an effect parse never saw (a copy, a granted ability): read its whole ability as parse would, then this one. */
function readIn(e, a, def) {
  if (e && e.op === 'reanimate' && /^they put it onto the battlefield\.?$/.test(lc(e.text).trim()) && require('./play_from_zone').SWAP_TOP.test(lc((a && a.text) || (def && def.text) || ''))) return read(e, a, def, null);   // c5c34c (Audacious Swap): owner_swap, before the walk
  if (a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) { try { walkAbility(a, def); } catch (_) { /* read alone below */ } }
  return e.rd && e.rd.form && e.rd.key === keyOf(e, a) ? e.rd : read(e, a, def, null);
}
/** An Aura card's "Enchant <type>" as types any permanent of which it could enchant (303.4f, for an Aura put onto the
 *  battlefield by a return): ['creature'], ['land'], ['artifact', 'creature']; null when the line is anything else. */
function auraTypes(def) {
  const en = String((def && def.keywords && def.keywords.get && def.keywords.get('enchant')) || '').trim().toLowerCase();
  const T = '(?:creature|land|artifact|enchantment|planeswalker|permanent)';
  return new RegExp('^' + T + '(?:,? or ' + T + ')*$').test(en) ? en.split(/,? or /) : null;
}
module.exports = { CREATURE_AURA, selfTickOf, SELF_TICK, dfcAttachTarget, parse, read, readIn, clausesOf, walkAbility, keyOf, auraTypes };
