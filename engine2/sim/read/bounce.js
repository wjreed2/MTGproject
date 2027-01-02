'use strict';
// Reader for the part bounce (P20, 9 Dec): every wording decision about a "return … to its owner's hand" / "put … into
// your hand" effect is made here, once, when the card is loaded. The handler (effects.js OPS.bounce, removal() for a
// bounce, and the bounce cases of runList) reads only the fields written under `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   form   'permanent'   permanents on the battlefield to their OWNERS' hands (a target, several, "each" / "all" of a
//                        kind, your own, this permanent, or the event's object): removal() picks them
//          'spell'       "return target spell to its owner's hand" (aimed at a spell on the stack as it is cast)
//          'spell_or_permanent' "return target spell or creature / nonland permanent": one target, a spell or a permanent
//          'that_spell'  "return that spell to its owner's hand" (Krark: the spell the trigger is about)
//          'command'     "put your commander into your hand from the command zone" (Command Beacon)
//          'exiled_with' "put all cards exiled with this <permanent> into their owners' hands"
//          'by'          another part's code does it (`by`: 'play_from_zone' = Hellkite Courser's return, its backEnd)
//          'beheld'      "return the exiled card to its owner's hand" (Champions of the Perfect: the card it exiled)
//          'exiled'      "return the exiled card(s) to their owner's hand" (what this ability's exile just took: ctx.exiled)
//          'exile_target' "return target exiled card [with <keyword>] you own to your hand" (Runic Repetition)
//          'pick'        "put N of them / one of them / that card / it into your hand" from cards just looked at or
//                        revealed (ctx.revealed): `n` ('rest' = all that are left), `anaphor`
//          'later'       the event's object or what came back, later (603.7 delayed trigger): `when` 'end' | 'combat',
//                        `of` 'event' | 'revived'
//          'revived'     "return it to its owner's hand" about what an earlier effect returned to the battlefield
//          'countered'   "If that spell is countered this way, return it to its owner's hand instead" (runList moves it)
//          'unread'      not understood: the handler records a gap and does nothing
//   chooseN  N of your own, no target (Dust Elemental), chosen as it resolves (pilot.chooseReturnOwn)
//   anaphor 'that' | 'it'    targets (the ability says "target")   theirs ("an opponent controls" / "you don't control")
//   youOwn ("… you own")     upTo     may     n     xTargets     anyNumber     thatPlayer ("that player returns …")
//   unread   the words, when not understood

const { lc, num, assign, listOf } = require('./clauses');
const VERB = /\breturns? \b.*\bhands?\b|\b(?:put|puts) [^.]*?\binto (?:your|its owner'?s|their owner'?s|their owners?'?|their|his or her) hands?\b|\binto (?:your|its owner'?s|their owner'?s|their owners?'?) hands?\b/;   // (T134: "into their owner's hand", Kyren Archive)

function read(e, a, def, cl) {
  if (!e || e.op !== 'bounce') return null;
  const own = lc(e.text).replace(/\.$/, '');
  const f = (e.target && e.target.object) || {};
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + (f.text || '') + '|' + (e.zone_from || '') + '|' + lc(e.condition && e.condition.text);
  // (T326: an unread reading of an effect with no words of its own is not kept for another ability's words: a granted
  // ability's effects are read again with the quoted words, read/grant_ability.js readGranted; Aethermage's Touch)
  // (e3 Waterspout Djinn: an "unless" payment read/sacrifice_forced.js marked after this was first read)
  if (e.rdBy === 'sacrifice_forced' && !(e.rd && e.rd.by === 'sacrifice_forced')) { e.rd = { key, form: 'by', by: e.rdBy }; return e.rd; }
  // e3e415 (Bull Elephant: "sacrifice it unless you return two Forests you control to their owner's hand"): the data's sibling "optional:
  // return two Forests you control to avoid the sacrifice" is the branch's "unless" payment (read/branch.js unless_pick; effects.js offers it)
  if (/^optional: return [^.]+ to avoid the sacrifice\.?$/.test(own) && a && (a.effects || []).some(x => x && x !== e && x.op === 'branch' && x.condition && /^unless you return /i.test(String(x.condition.text || '').trim()) && require('./branch').read(x.condition).k === 'unless_pick')) { e.rd = { key, form: 'by', by: 'sacrifice_forced' }; return e.rd; }
  if (e.rd && (e.rd.key === key || (e.rd.form && (!own ? e.rd.form !== 'unread' : e.rd.own === own)))) return e.rd;
  if (e.rdBy === 'reveal' || e.rdBy === 'exile') { e.rd = { key, form: 'by', by: e.rdBy }; return e.rd; }
  // c5c34c (Remove Enchantments): the whole sentence is one sweep (effects.js bounce 'remove_ench'): the first return does it, the rest is its
  if (a && Array.isArray(a.effects) && /^return to your hand all enchantments you both own and control, all auras you own attached to permanents you control, and all auras you own attached to attacking creatures your opponents control\. then destroy all other enchantments you control, all other auras attached to permanents you control, and all other auras attached to attacking creatures your opponents control\.?$/.test(lc(a.text || '').trim())) { e.rd = { key, form: a.effects.indexOf(e) === 0 ? 'remove_ench' : 'by', by: 'remove_ench' }; return e.rd; }
  if (own === 'that player returns the cards they exiled this way to their hand' && /\bthat player exiles a card from it, then you exile a card from it\. repeat this process until all cards in that hand have been exiled\. that player returns the cards they exiled this way to their hand and puts the rest into their graveyard\b/.test(lc(a && a.text))) { e.rd = { key, form: 'by', by: 'exile' }; return e.rd; }   // c5c34c (Struggle for Sanity: effects.js exile 'struggle')
  // e3 (Search the City): "you may put one of those cards with that name into its owner's hand": one card exiled with this permanent
  // named as the card the trigger's player played (effects.js bounce 'xw_named')
  if ((own === "you may put one of those cards with that name into its owner's hand" || (!own && /, you may put one of those cards with that name into its owner's hand\./i.test(String((a && a.text) || '')))) && a && a.trigger && /^whenever you play a card with the same name as one of the exiled cards, /i.test(String(a.text || '').trim())) { e.rd = { key, own, form: 'xw_named', may: true }; return e.rd; }   // (T326 'exile': Abstract Performance)   // P45b: read/reveal.js read these words as the reveal's
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  const words = (VERB.test(own) || /\breturn\b/.test(own) ? own : lc(cl || own)).replace(/\.$/, '');
  const rd = { key, own, words, form: null };
  e.rd = rd;
  classify(e, rd, words, lc(a && a.text), a, def);
  return rd;
}

function classify(e, rd, w0, at, a, def) {
  let w = w0;
  // e3e415 (Hanabi Blast: "Return Hanabi Blast to its owner's hand, then discard a card at random."): a clause's ", then …" tail that
  // is the ability's next effect, read there on its own, when this effect has no words of its own
  { const tl = !lc(e.text) && /, then ([a-z][^,]+)$/.exec(w); if (tl && listOf(a && a.effects, []).some(x => x && x !== e && lc(x.text).replace(/\.$/, '') === tl[1])) { w = w.slice(0, tl.index); rd.now = true; } }
  const f = (e.target && e.target.object) || {}, who = (e.target && e.target.who) || null;
  const cond = lc(e.condition && e.condition.text);
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  // T326 (Suppress): "Target player exiles all cards from their hand face down. At the beginning of the end step of that player's next
  // turn, that player returns those cards to their hand.": a delayed trigger (603.7) at that player's next turn's end step for the
  // cards this ability exiled (effects.js bounce later_tp_end)
  if (/^at the beginning of the end step of that player'?s next turn, that player returns those cards to their hand$/.test(w) && e.zone_from === 'exile') return set('later_tp_end', {});
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  // t326 (Red Herring): the exchange (701.12) of this card in hand with a permanent or spell of yours, and the targets moved to it:
  // the whole ability (effects.js bounce 'herring'); its play_from_zone and restriction effects are these words (rdBy)
  { const hm = /^\{1\}\{u\}: exchange ([^.]+?) from your hand with a permanent you control on the battlefield or a spell you control on the stack\. if that permanent or spell was the target of a spell or ability, change that target to \1\.?$/i.exec(String(at || '').trim());
    if (hm && def && hm[1].toLowerCase() === String(def.name || '').toLowerCase() && /^exchange [^.]+ from your hand with a permanent you control on the battlefield or a spell you control on the stack$/.test(w)) {
      for (const x of (a && a.effects) || []) if (x && x !== e && (x.op === 'play_from_zone' || x.op === 'restriction') && !x.rdBy) Object.defineProperty(x, 'rdBy', { value: 'bounce', enumerable: false, configurable: true });
      return set('herring', { anaphor: null, self: false }); } }
  // t326 (Psychic Theft, Planeswalker's Mischief): "At the beginning of the next end step, if you haven't cast the card / it, return it to
  // its owner's hand": the card the exile before took, back from exile then; cast (gone from exile), it stays where it went (effects.js 'later' of 'exiled')
  if (e.zone_from === 'exile' && /^(?:you may )?return (?:it|that card) to its owner'?s hand$/.test(w) && /^at the beginning of the next end step, if you haven'?t cast (?:the card|it)$/.test(cond || '')) return set('later', { when: 'end', of: 'exiled', condRead: true, anaphor: 'it', plural: false });
  // c5 (Ignorant Bliss): "Exile all cards from your hand face down. At the beginning of the next end step, return those cards to your hand,
  // then draw a card.": the cards that exile took (runList defers this effect and the draw to the next end step: Synthetic Destiny's)
  if (e.zone_from === 'exile' && /^at the beginning of the next end step, return those cards to your hand$/.test(w) && /\bexile all cards from your hand face down\b/.test(at) && /\breturn those cards to your hand, then draw a card\b/.test(at)) return set('exiled');
  // c5c34c (Portent of Calamity): "Then put the rest of the exiled cards into your hand.": the cards its per-type exile took that are
  // still in exile (the one cast is gone; effects.js bounce 'exiled_rest')
  // c5c34c (Scarab of the Unseen): "Return all Auras attached to target permanent you own to their owners' hands": the target is the
  // permanent (yours by ownership, whoever controls it); every Aura on it as it resolves goes (effects.js bounce 'auras_on_owned')
  if (/^return all auras attached to target permanent you own to their owners'? hands$/.test(w)) return set('auras_on_owned');
  // e3e415 (Planar Overlay): "Each player chooses a land they control of each basic land type. Return those lands to their owners'
  // hands.": each player, for each basic land type, one land of theirs with it (a different one each; their choice), all returned
  // (effects.js bounce 'each_basic_type')
  if (/^return those lands to their owners'? hands$/.test(w) && /^each player chooses a land they control of each basic land type\. return those lands to their owners'? hands\.?$/.test(at.trim())) return set('each_basic_type');
  if (/^(?:then )?put the rest of the exiled cards into your hand$/.test(w) && /\bfor each card type, you may exile a card of that type from among them\b/.test(at)) return set('exiled_rest');
  if (/^if that spell is countered this way\b/.test(cond) || / instead of into (?:that player'?s|its owner'?s|their|his or her) graveyard$/.test(w)) return set('countered');   // a countered spell's "instead" destination (runList)
  // e2 (Soulfire Grand Master): "The next time you cast an instant or sorcery spell from your hand this turn, put that card into your
  // hand instead of into your graveyard as it resolves": a rider on that spell (Game#cast nextCastReturn; it returns as buyback does)
  { const nc = /^the next time you cast an? ((?:instant or sorcery|instant|sorcery)) spell( from your hand)? this turn$/.exec(cond);
    if (nc && /^put that card into your hand instead of into your graveyard as it resolves$/.test(w)) return set('next_cast_return', { types: nc[1].split(' or '), fromHand: !!nc[2], condRead: true }); }
  if (!w) return unread('(no words)');
  w = w.replace(/^(?:if you do|when you do|then|and),? /, '');
  // e2 (Kaito, Dancing Shadow): "Whenever one or more creatures you control deal combat damage to a player, you may return one of
  // them to its owner's hand": one of the creatures that dealt that damage (effects.js dmg_one: ctx.evt.records)
  if (/^you may return one of them to its owner'?s hand$/.test(w) && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'deal_combat_damage' && /^whenever one or more creatures you control deal combat damage to a player, /i.test(String(a.text || ''))) return set('dmg_one', { may: true });
  // T326 (The Eagles Are Coming!): "Choose target creature you own. [If this spell was kicked, instead choose any number of target
  // creatures you own.] Return each chosen creature to your hand.": the choice is the return's target
  { const cm = /^choose (target [a-z ]+? you own)\. return each chosen creature to your hand$/.exec(w);
    const om = !cm && w === 'return each chosen creature to your hand' && /^(?:instead )?choose ((?:any number of|up to (?:one|two|three)) target [a-z ]+? you own)$/.exec(lc(rd.own || '').replace(/\.$/, ''));
    if (cm || om) w = 'return ' + (cm || om)[1] + ' to your hand'; }
  // T326: a buyback line filed as "if the buyback cost was paid, put this spell into your hand as it resolves" (Fanning the Flames):
  // the keyword's own (702.27a: Game#_resolveSpell returns a resolved spell with obj.buyback), as Capsize's replacement (read/replacement.js)
  if (w === 'put this spell into your hand as it resolves' && /^buyback (?:\{[^}]*\})+\.?$/.test(at) && def && def.keywords && def.keywords.has && def.keywords.has('buyback')) return set('by', { by: 'keyword:buyback' });
  // "The next time you would draw a card this turn, each player returns … instead" (Words of Wind): the condition is the one-shot
  // draw replacement (read/branch.js next_draw, effects.js); the effect is what follows it
  if (cond === 'the next time you would draw a card this turn' && w.startsWith(cond + ', ')) w = w.slice(cond.length + 2);
  // T326: the sub of a "for each opponent, return up to one target … that player controls …" repeat (read/repeat_for_each.js per_opp,
  // Enigma Thief): the data gave it no words, so the ability's clause is read here; in play each opponent's copy has the words after
  // "for each opponent," and a target among that player's permanents (effects.js perOppSubs)
  if (/^for each opponent, (?=return up to one target [a-z ]+? that player controls to its owner'?s hand$)/.test(w) && a && (a.effects || []).some(x => x && x.op === 'repeat_for_each' && (x.sub || []).includes(e) && /^for each opponent,/i.test(String(x.text || '').trim()))) w = w.replace(/^for each opponent, /, '');
  // e2 (Vronos, Masked Inquisitor): the same clause filed as one bounce with no repeat (target who each_opponent, one): up to one
  // target among each opponent's permanents, each its own choice (rd.eachOpp; effects.js removal)
  if (/^for each opponent, return up to one target [a-z ]+? that player controls to its owner'?s hand$/.test(w) && e.target && e.target.who === 'each_opponent' && e.target.n_targets === 1 && e.target.up_to && !(a && (a.effects || []).some(x => x && x.op === 'repeat_for_each' && (x.sub || []).includes(e)))) { w = w.replace(/^for each opponent, /, ''); rd.eachOpp = true; }
  // T226: "exile that card instead of putting it into your graveyard as it resolves. If you do, return it to your hand at the
  // beginning of the next end step" (Feather): the exile's 'stack_instead' does both (effects.js runList: featherBack, skipNext)
  // T326: "Return target exiled card with flashback you own to your hand." (Runic Repetition): a card in exile, targeted (effects.js
  // bounce exile_target: kw, a card you own, face up)
  // (T326: "Return target card with flashback you own from exile to your hand." (Rootcoil Creeper): the same, worded the other way)
  { const m = /^return target exiled card(?: with ([a-z]+))? you own to your hand$/.exec(w) || /^return target card(?: with ([a-z]+))? you own from exile to your hand$/.exec(w);
    if (m && e.zone_from === 'exile') return set('exile_target', { kw: m[1] || null, targets: true }); }
  if (/^(?:if you do, )?return it to your hand at the beginning of the next end step$/.test(w) && /\bexile that card instead of putting it into your graveyard as it resolves\. if you do, return it to your hand at the beginning of the next end step\b/.test(at)) return set('by', { by: 'exile' });
  // T217: a mode of "choose odd or even" (read/modal.js): the mode's filter holds the quality (filter.js reads it)
  if (/\b(?:odd|even)\b/.test(lc(f.text)) && / with (?:mana value|power) of the chosen quality\b/.test(w)) w = w.replace(/ with (?:mana value|power) of the chosen quality\b/, '');
  if (/^if [^,]+, (?:instead )?(?:you may )?(?:return|put)\b/.test(w)) { w = w.replace(/^if [^,]+, /, ''); rd.branchLead = true; }
  // T326 (Meticulous Excavation): "…, instead exile it, then return that card to its owner's hand": the card the exile before it
  // exiled (effects.js 'exiled': still in exile)
  if (e.zone_from === 'exile' && /^(?:if it has unearth, )?instead exile it, then return that card to its owner'?s hand$/.test(w)) return set('exiled');
  // T326: "Each player chooses a nonland permanent they control. Return all nonland permanents not chosen this way to their
  // owners' hands." (Consuming Tide): each player keeps one of their own, chosen by that player as it resolves (effects.js
  // bounce rd.eachKeeps: src.sparedNow, which "not chosen this way" reads, filter.js)
  { const m = /^each player chooses an? (nonland permanent|permanent|creature|artifact|enchantment|land) they control\. return all ([a-z ]+?)s not chosen this way to their owners'? hands$/.exec(w);
    if (m && m[1] === m[2] && f.all) return set('permanent', { eachKeeps: m[1], anaphor: null, self: false }); }
  // T326 (Rescuer Sphinx): "As this creature enters, you may return a nonland permanent you control to its owner's hand. If you do,
  // this creature enters with a +1/+1 counter on it.": a choice made as it enters (614.12, read/replacement.js enters_with; Game#_entered),
  // never the entering creature itself (it is not on the battlefield yet: effects.js bounce rd.asEnters)
  if (a && a.kind === 'replacement' && /^as (?:~|this [a-z]+) enters, you may return an? (?:nonland )?permanent you control to its owner'?s hand$/.test(w)) { w = w.replace(/^as (?:~|this [a-z]+) enters, /, ''); rd.asEnters = true; }
  // c5 (Aether Burst): "return up to X target creatures to their owners' hands, where X is one plus the number of cards named ~ in
  // all graveyards as you cast this spell": the number of targets, counted as they are chosen (601.2c: as it is cast; the removal
  // path's xr.nX, as read/destroy.js)
  { const mx = /^(return up to x target [^,]+), where x is ((?:one plus )?the number of cards named [a-z' ,-]+? in all graveyards|the number of [a-z]+ counters on this (?:enchantment|artifact))( as you cast this spell)?$/.exec(w);   // (c5c34c Recantation: its verse counters)
    if (mx && e.n && e.n.kind === 'x' && e.target && e.target.up_to) { const AM = require('./amount').read({ kind: 'variable', formula: mx[2] }); if (AM && !AM.unread) { rd.nX = mx[2]; w = mx[1]; } } }
  rd.may = /^(?:you may )(?:return|put)\b/.test(w);
  rd.upTo = !!(e.target && e.target.up_to) || /\bup to (?:\w+|x) (?:other )?target\b|\bany number of (?:other )?target\b/.test(w);
  rd.anyNumber = /\bany number of (?:other )?target\b/.test(w);
  rd.xTargets = /\breturn x target\b/.test(w) || !!(e.n && e.n.kind === 'x' && /\bx target\b/.test(w));
  rd.youOwn = /\b(?:creatures?|permanents?|artifacts?|enchantments?|lands?|planeswalkers?) you own\b/.test(w);
  rd.theirs = f.controller === 'opp' || /\bopponent|you don'?t control\b/.test(lc(f.text));
  rd.targets = /\btarget\b/.test(at);
  rd.thatPlayer = /\bthat player returns\b|\bthey return\b/.test(w);
  // T326: "you may choose a player. They return a creature they control to its owner's hand" (Multiple Choice): no target; the
  // caster names a player as it resolves (or no one), who returns one of their own, their choice (effects.js bounce chosenPl)
  { const m = /^you may choose a player\. they return an? (creature|permanent|nonland permanent|artifact|enchantment|land) they control to its owner'?s? hand$/.exec(w); if (m) rd.chosenPl = m[1]; }
  { const m = /\breturn (?:up to )?(\w+) (?:other )?target\b/.exec(w); rd.n = (e.target && e.target.n_targets) || (m ? num(m[1]) : null) || null; }
  if (/\binstead\b/.test(w) && !(e.condition || rd.branchLead)) return unread(w);
  // "return three creatures you control to their owner's hand" (Dust Elemental): no target; that many of yours, chosen as it
  // resolves (all of them when there are fewer): `chooseN`
  { const m = /^(?:you may )?return (two|three|four|five|six|\d+) (?:other )?(?:creatures?|permanents?|lands?|artifacts?|enchantments?|nonland permanents?) you control to (?:its|their) owners?'?s? hands?$/.exec(w);
    if (m && !/\btarget\b/.test(w)) rd.chooseN = num(m[1]); }
  // T279: "Return any number of Plains you control to their owner's hand" (Sweep: Charge Across the Araba): no target; as many of
  // yours as its controller chooses as it resolves (effects.js removal: ctx.returnedWay, "for each Plains returned this way")
  if (/^(?:you may )?return any number of (?:[a-z]+ )?(?:plains|islands|swamps|mountains|forests|lands|creatures|artifacts|enchantments|permanents) you control to (?:its|their) owners?'?s? hands?$/.test(w) && !/\btarget\b/.test(w)) rd.anyOwn = true;
  w = w.replace(/^instead /, '').replace(/ instead$/, '');
  // T134: "… unless its controller pays {N}" (Crystal Shard, Erratic Portal, Withdraw, Plague Fiend): as it resolves, each
  // object's controller may pay (effects.js removal unlessCtl); the condition is this reader's, not runList's tax
  // e3e415 (Cut the Tethers): "For each Spirit, return it to its owner's hand unless that player pays {3}": each one, its owner asked
  // (the controller's payment, effects.js removal unlessCtl: the one who has it now; owner and controller differ only for a stolen Spirit)
  { const fe = /^for each ([a-z]+), return it to its owner'?s hand unless that player pays (\{\d+\})$/.exec(w);
    if (fe && (!cond || cond === 'unless that player pays ' + fe[2])) { w = 'return each ' + fe[1] + ' to its owner\'s hand unless its controller pays ' + fe[2]; } }
  // c5c34c (Barrin's Unmaking): "… if that permanent shares a color with the most common color …": the data's condition
  // (read/branch.js common_colour it), checked as it resolves (runList)
  if (/^if that permanent shares a colou?r with the most common colou?r among all permanents or a colou?r tied for most common$/.test(cond) && w.endsWith(' ' + cond)) w = w.slice(0, -cond.length - 1);
  { const um = / unless its controller pays (\{\d+\})$/.exec(w), cm = /^unless its controller pays (\{\d+\})$/.exec(cond);
    if (um || cm) { if (um) w = w.slice(0, um.index); rd.unlessCtl = (um || cm)[1]; rd.condRead = true; } }
  // trip3 (Magmatic Sprinter): "return this creature to its owner's hand unless you remove two oil counters from it": the condition
  // is that "unless" and effects.js runList pays it (read/branch.js unlessPick remove_self)
  { const ur = / (unless you remove [^,]+ counters? from (?:it|this creature))$/.exec(w);
    if (ur && cond === ur[1] && require('./branch').unlessPick(cond)) w = w.slice(0, ur.index); }
  // T326 (Blood Clock): "that player returns a permanent they control to its owner's hand unless they pay 2 life": that player
  // may pay the life instead (effects.js removal unlessLife; the AI pays while it keeps 10 or more life, a person is asked)
  { const ul = /^(that player returns an? [a-z ]+ they control to its owner'?s hand) unless they pay (\w+) life$/.exec(w), cl = /^unless they pay (\w+) life$/.exec(cond);
    if (ul && num(ul[2]) > 0 && (!cond || (cl && cl[1] === ul[2]))) { w = ul[1]; rd.unlessLife = num(ul[2]); rd.condRead = true; } }
  rd.words = w;

  // Command Beacon
  if (e.zone_from === 'command' && /\byour commander\b/.test(w)) return set('command');
  // what an exile of this source marked
  // T326: "Roll a d10. Return up to X cards from among cards exiled with this artifact to their owners' hands, where X is the
  // result." (Bag of Devouring): up to the die's result of them (effects.js ctx.dieResult), its controller choosing which
  if (/^return up to x cards from among cards exiled with (?:this (?:artifact|creature|enchantment|permanent)|~) to their owners'? hands, where x is the result$/.test(w) && /\broll a d\d+\. return up to x cards\b/.test(at)) return set('exiled_with', { upToDie: true });
  // c5c34c (Negative Zone Portal): "… sacrifice this artifact and return a card exiled with it at random to its owner's hand": one of the
  // cards this permanent exiled (obj.exiledWith, kept after it left), at random (effects.js exiled_with rd.random)
  if (/^return a card exiled with it at random to its owner'?s hand$/.test(w) && /\bsacrifice this artifact and return a card exiled with it at random to its owner'?s hand\b/.test(at)) return set('exiled_with', { random: true });
  // e2 (The Aesir Escape Valhalla): "III — Return this Saga and the exiled card to their owner's hand." split in two: this half is the
  // card chapter I exiled, linked to the Saga (read/exile.js marks): the cards exiled with it, to their owners' hands
  if (/^return this saga and the exiled card to their owner'?s'? hands?$/.test(w) && !(f.or_self) && def && require('./exile').cardFacts && require('./exile').cardFacts(def).marks) return set('exiled_with');
  if (/\ball cards exiled with (?:this (?:artifact|creature|enchantment|permanent)|~)(?!\w)/.test(w + ' ' + lc(f.text))) return set('exiled_with');
  // e2 (Toluz, Clever Conductor): "When ~ dies, put the cards exiled with it into their owner's hand" (its own exiles, 607.2a)
  if (/^put the cards exiled with it into their owners?'?s?'? hands?$/.test(w) && /^when [^,.]+ (?:dies|leaves the battlefield), put the cards exiled with it\b/.test(at)) return set('exiled_with');
  // T219: "you may put the exiled card into its owner's hand" where another ability of the card searched for it and exiled it
  // (Hoarding Dragon, 607.2a: linked): the card exiled with this source (read/search_library.js link)
  if (e.zone_from === 'exile' && /^(?:you may )?put the exiled card into its owner'?s hand$/.test(w) && /\bsearch your library for [^.]*?, exile it\b/.test(lc(def && def.text))) return set('exiled_with', { linkMay: /^you may /.test(w) });
  // T134: "When this enchantment leaves the battlefield, each player returns to their hand all cards they own exiled with it"
  // (Parallax Nexus): every card its exile marked, each to its owner's hand
  if (who === 'each_player' && /^each player returns to their hand all cards they own exiled with it$/.test(w) && /^when this [a-z]+ leaves the battlefield\b/.test(at)) return set('exiled_with');
  // T134: "Return / Put a card exiled with this creature / this Saga to / into its owner's hand" (Bane Alley Broker, Roads Go Ever,
  // Ever On): one card its exile marked (607.2a), chosen by this ability's controller as it resolves (no target)
  // T3 (Gustha's Scepter): "Return a card you own exiled with this artifact to your hand": one of those its controller owns (rd.youOwn)
  if (!/\btarget\b/.test(w) && /^return a card you own exiled with (?:this (?:artifact|creature|enchantment|permanent)|~) to your hand$/.test(w)) return set('exiled_with', { one: true, youOwn: true });
  if (!/\btarget\b/.test(w) && /^(?:return|put) a card exiled with (?:this (?:artifact|creature|enchantment|permanent|saga)|~) (?:to its owner'?s hand|into its owner'?s hand)$/.test(w)) return set('exiled_with', { one: true });
  // trip3 (Nyla, Shirshu Sleuth): "return target card exiled with Nyla to its owner's hand": one card this source exiled (607.2a), named
  // by its short name; the target is one of those cards, picked as it resolves (rd.one)
  if (def && /\btarget\b/.test(w)) { const nm = lc(String(def.name || '').split(' // ')[0]).trim(), sh = nm.split(',')[0].trim();
    const m = /^return target card exiled with (.+?) to its owner'?s hand$/.exec(w);
    if (m && ['~', 'this creature', 'this artifact', 'this enchantment', 'this permanent', nm, sh].includes(m[1])) return set('exiled_with', { one: true }); }
  if (e.zone_from === 'exile' && /\bthe exiled card\b/.test(w) && (/\bbeholds?\b|\bbehold\b/.test(at + ' ' + lc(def && def.text)) || !!(def && def.keywords && def.keywords.has && def.keywords.has('behold')))) return set('beheld');   // the behold is the card's cost, not this ability's
  // T3 (Muse Vortex): "Then put the exiled instant and sorcery cards that weren't cast this way into your hand" after a free cast from
  // among them: the cards this ability exiled of those types still in exile (a card cast left it)
  if (e.zone_from === 'exile' && /^(?:then )?put the exiled instant and sorcery cards that weren'?t cast this way into your hand$/.test(w) && (a && a.effects || []).some(x => x && x.op === 'play_from_zone')) return set('exiled', { types: ['instant', 'sorcery'] });
  // c5 (Flamewar, Brash Veteran): "Put all exiled cards you own with intel counters on them into your hand": every card of yours in
  // exile with a counter of that kind on it (effects.js bounce 'exiled_ctr')
  { const m = /^put all exiled cards you own with ([a-z+\/0-9-]+) counters on them into your hand$/.exec(w); if (m) return set('exiled_ctr', { ctr: m[1] }); }
  // c5 (Worlds Within Worlds): "Exile all creatures. … Then put all cards exiled this way into their owners' hands.": what the exile took
  if (/^(?:then )?put all cards exiled this way into their owners'? hands$/.test(w) && /^exile all creatures\./.test(at)) return set('exiled');
  if (e.zone_from === 'exile' && /^(?:return|put) the exiled cards? (?:to (?:its|their) owners?'?s? hands?|into (?:your|its owner'?s|their owners?'?) hands?)$/.test(w)) return set('exiled');
  // T38: "Target opponent chooses a permanent they control and returns it to its owner's hand" (Teferi, Temporal Pilgrim);
  // "Each opponent chooses a creature with the greatest mana value among creatures they control. Return those creatures to
  // their owners' hands" (Summon: Valefor): each such player chooses one of their own as it resolves (not a target):
  // `chooser` 'target' | 'each', `kind` (a card type), `gm` { least, stat }
  { const m = /^(target opponent|each opponent) chooses (?:a|an) (permanent|creature|artifact|enchantment|land|planeswalker|nonland permanent)(?: they control| with the (greatest|least) (mana value|power) among (creature|permanent|artifact|land)s they control)(?: and returns it to its owner'?s hand|\. return (?:those|the chosen) (?:permanents|creatures|artifacts|enchantments|lands|planeswalkers|cards) to their owners'? hands)$/.exec(w);
    if (m) {
      const chooser = /^target/.test(m[1]) ? 'target' : 'each';
      if (who !== (chooser === 'target' ? 'target_opponent' : 'each_opponent')) return unread(w);
      if (m[3] && m[5] !== m[2]) return unread(w);
      return set('chooses', { chooser, kind: m[2], gm: m[3] ? { least: m[3] === 'least', stat: m[4] === 'power' ? 'power' : 'mv' } : null });
    } }
  // T79: "Each player returns a creature they control to its owner's hand" (Curfew; it was one TARGET creature, any player's):
  // each such player chooses one of their own as it resolves (chooser 'all' / 'each')
  // T326: "… with the greatest mana value among permanents they control …" (Dispersal): among that player's of the kind (a land's
  // mana value is 0, so for "nonland permanent" among permanents is the same set)
  { const m = /^(each player|each opponent) returns (?:a|an) (permanent|creature|artifact|enchantment|land|planeswalker|nonland permanent) they control(?: with the (greatest|least) (mana value|power) among (creature|permanent|artifact|land)s they control)? to its owner'?s hand$/.exec(w);
    if (m) {
      if (who !== (m[1] === 'each player' ? 'each_player' : 'each_opponent')) return unread(w);
      if (m[3] && !(m[5] === m[2] || (m[2] === 'nonland permanent' && m[5] === 'permanent' && m[3] === 'greatest' && m[4] === 'mana value'))) return unread(w);
      return set('chooses', { chooser: m[1] === 'each player' ? 'all' : 'each', kind: m[2], gm: m[3] ? { least: m[3] === 'least', stat: m[4] === 'power' ? 'power' : 'mv' } : null });
    } }
  // "return all creatures to their owners' hands except for Merfolk, Krakens, …" (Slinn Voda) where the data kept the exception
  // only in the words: it is the filter's (filter.js reads "except for <subtypes>", Whelming Wave)
  { const m = /^return all (?:creatures|permanents|nonland permanents) to their owners'? hands (except for (?:(?:[a-z]+, )*[a-z]+,? (?:and|or) [a-z]+|[a-z]+))$/.exec(w);
    if (m && e.target && e.target.object && !e.target.object.text && e.target.object.all) e.target.object.text = m[1]; }
  // T39: "Put the exiled card into your hand if it wasn't cast this way." (Beseech the Mirror): the card this ability exiled,
  // if it is still in exile (a spell cast from there has left it; effects.js 'exiled' takes only cards still exiled)
  // e3 (Mangara's Tome): "The next time you would draw a card this turn, instead put the top card of the exiled pile into its owner's hand":
  // the replacement's own move (read/branch.js next_draw_pile; Game#draw nd.pile: the top card of this source's pile, o.pile)
  if (/^(?:the next time you would draw a card this turn, instead )?put the top card of the exiled pile into its owner'?s hand$/.test(w) && /\bexile them in a face-down pile\b/.test(lc((def && def.text) || ''))) { rd.by = 'branch'; return set('by'); }
  // e3 (Imbraham, Dean of Theory): "Then you may put a card you own in exile with a study counter on it into your hand." (effects.js bounce 'exile_ctr_pick')
  { const m = e.zone_from === 'exile' && /^(?:then )?you may put a card you own in exile with an? ([a-z]+) counter on it into your hand$/.exec(w); if (m) { rd.kind = m[1]; rd.may = true; return set('exile_ctr_pick'); } }
  // e3e415 (Venser's Diffusion): "Return target nonland permanent or suspended card to its owner's hand.": one target, a nonland permanent or
  // a suspended card in any exile (702.62b; effects.js bounce 'perm_or_susp')
  if (/^return target nonland permanent or suspended card to its owner'?s hand$/.test(w)) return set('perm_or_susp');
  // e3 (Kianne, Dean of Substance): "Exile the top card of your library. If it's a land card, put it into your hand.": the card just exiled
  if (e.zone_from === 'exile' && /^put it into your hand$/.test(w) && /^(?:\{[^}]+\}(?:, )?)*: exile the top card of your library\. if it'?s an? [a-z]+ card, put it into your hand\./.test(at)) return set('exiled');
  if (e.zone_from === 'exile' && /^put the exiled card into your hand if it wasn'?t cast this way$/.test(w) && /\byou may cast the exiled card\b/.test(at)) return set('exiled');
  // T326 (Discover the Impossible): "You may cast the exiled card …. If you don't, put that card into your hand.": the card this
  // ability exiled, if it is still in exile (one cast has left it: effects.js 'exiled' takes only cards still exiled)
  if (e.zone_from === 'exile' && rd.branchLead && /^put that card into your hand$/.test(w) && /\byou may cast the exiled card\b[^.]*\. if you don'?t, put that card into your hand\b/.test(at)) return set('exiled');
  // (a2305 game 7: Narset's Reversal, "Copy target instant or sorcery spell, then return it to its owner's hand", cast on our own Austere
  // Command: read as a permanent, the spell stayed and resolved after its copy): "it" is the spell the copy before it targeted
  if (/^(?:then )?return it to its owner'?s hand$/.test(w) && /\bcopy target (?:instant or sorcery |instant |sorcery )?spell(?: [a-z ]+)?, then return it to its owner'?s hand\b/.test(at)) return set('copied_spell', { anaphor: null, self: false, targets: false });
  // a spell on the stack
  { const types = f.types || [];
    if (types.includes('spell') && /\bthat spell\b/.test(w + ' ' + lc(f.text))) return set('that_spell');
    if (types.length && types.every(t => t === 'spell') && !/\b(?:activated|triggered) ability\b/.test(lc(f.text))) return set('spell');
    if (types.includes('spell') && types.some(t => t !== 'spell') && /^return target spell or [a-z ]+ to its owner'?s hand$/.test(w)) return set('spell_or_permanent');
    if (types.includes('spell')) return unread(w); }
  // T40: "exile cards from the top of your library until you exile a nonland card. You may cast it … If you don't, put that
  // card into your hand" (Breaching Dragonstorm): the card that exile stopped on (ctx.untilHit), if it is still in exile
  // T326 (Invasion of Alara): "exile cards … until you exile two nonland cards with mana value 4 or less. You may cast one of those two
  // cards … Put one of them into your hand.": one of the two the exile stopped on still in exile (ctx.untilHits), chosen
  if (e.zone_from === 'exile' && /^put one of them into your hand$/.test(w) && /\bexile cards from the top of your library until you exile two [^.]*cards\b[^.]*\. you may cast one of those two cards without paying its mana cost\. put one of them into your hand\b/.test(at)) return set('until_hits_one');
  if (e.zone_from === 'exile' && /^(?:if you don'?t,? )?put (?:that card|it) into your hand$/.test(w) && /\bexile cards from the top of your library until you exile a nonland card\b(?! with| that)/.test(at)) return set('until_hit');
  // "exile the top four cards of your library. You may cast any number of spells from among them … Put the rest into your
  // hand." (Glorious Purpose): the cards that exile took, those still in exile (effects.js 'exiled'; a card cast has left)
  if (e.zone_from === 'exile' && /^put the rest into your hand$/.test(w) && /\bexile the top (?:[a-z]+|\d+) cards of your library\b[^.]*\.\s*you may cast [^.]*\bfrom among them\b/.test(at)) return set('exiled');
  // picks from cards just looked at / revealed / exiled ("put one of them into your hand")
  if (e.zone_from === 'library' || e.zone_from === 'graveyard' || (e.zone_from === 'exile' && !/\bexiled with\b/.test(w))) {
    if (/\bthe rest\b|\bthe other\b/.test(w) && !/\binto your hand\b/.test(w)) return unread(w);
    const m = /^(?:you may )?(?:reveal [^,]*? and )?put (one|two|three|four|five|\d+|x|that card|it|them|those cards|the rest|any number) (?:of (?:them|those cards) )?into your hand$/.exec(w);
    if (!m || e.zone_from !== 'library') return unread(w);
    const n = m[1] === 'that card' || m[1] === 'it' ? 1 : m[1] === 'the rest' || m[1] === 'them' || m[1] === 'those cards' ? 'rest' : m[1] === 'any number' ? 'any' : num(m[1]);
    if (n == null) return unread(w);
    return set('pick', { n, anaphor: /^(?:that card|it)$/.test(m[1]) ? 'it' : null });
  }
  // T326 (Contempt): "When enchanted creature attacks, return it and this Aura to their owners' hands at end of combat.": a delayed
  // trigger (603.7) for both, the attacker and the Aura (effects.js bounce later of 'evt_and_self')
  if (/^return it and this aura to their owners'? hands at end of combat$/.test(w) && (!cond || cond === 'at end of combat') && /^when enchanted creature attacks, return it and this aura to their owners'? hands at end of combat\.?$/.test(lc(String((a && a.text) || '')).trim())) return set('later', { when: 'combat', of: 'evt_and_self', condRead: !!cond, anaphor: 'it', plural: true });
  // later: "return it / that creature to its owner's hand at the beginning of the next end step / at end of combat"
  // (Greasefang: "… at the beginning of your next end step"; Hellkite Courser: "return it to the command zone …", `to`)
  // "At the beginning of the next end step, return those creatures to their owner's hand" (Random Encounter): the time leads
  // T97: "Return this artifact to its owner's hand at the beginning of the next end step" (Rakalite), the granted "{2}{U}{U}:
  // Return Sakashima the Impostor to its owner's hand at the beginning of the next end step." (the data keeps only the time as
  // the effect's words, the return of the source itself in the ability's): a delayed trigger (603.7) for this object
  { const nm = lc(String((def && def.name) || '').split(' // ')[0]).trim();
    const self = x => (nm.length >= 3 ? x.split(nm).join('~') : x);
    // (T326: "Return this land to its owner's hand at the beginning of the next cleanup step" (Thawing Glaciers): 'cleanup',
    // the turn's cleanup step (514.3a: its trigger is put on the stack there), not the end step)
    const SELF = /^return (?:this (?:creature|artifact|enchantment|permanent|land)|~) to its owner'?s hand at (end of combat|the beginning of the next (?:end|cleanup) step)$/;
    let sm = SELF.exec(self(w));
    if (!sm && !cond && /^at (?:end of combat|the beginning of the next (?:end|cleanup) step)$/.test(rd.own || '') && f.or_self && e.zone_to === 'hand') {
      const m2 = /\breturn (?:this (?:creature|artifact|enchantment|permanent|land)|~) to its owner'?s hand at (end of combat|the beginning of the next (?:end|cleanup) step)\b/.exec(self(at));
      if (m2 && 'at ' + m2[1] === rd.own) sm = m2;
    }
    if (sm) return set('later', { when: /combat/.test(sm[1]) ? 'combat' : /cleanup/.test(sm[1]) ? 'cleanup' : 'end', of: 'self', condRead: !!cond && cond.replace(/^at /, '') === sm[1], anaphor: null, plural: false });   // (the data's condition, when it is that time: read here)
  }
  // t326 (Erica Ortegas, Plucky Pilot): "return a land you control to its owner's hand at the beginning of the next end step": the land chosen then (effects.js own_land)
  if (/^(?:if you do, )?return a land you control to its owner'?s hand at the beginning of the next end step$/.test(w)) return set('later', { when: 'end', of: 'own_land', condRead: false, anaphor: null, plural: false });
  let lead = null;
  { const t = /^at (end of combat|the beginning of (?:the|your) next end step), (?=(?:you may )?return\b)/.exec(w); if (t && !cond) { lead = t[1]; w = w.slice(t[0].length); } }
  { const m = /^(?:you may )?return (it|that creature|that card|that permanent|those creatures|them|that token)(?: to (?:its|their) owners?'?s? hands?| to your hand| to the command zone)?(?: at (end of combat|the beginning of (?:the|your) next end step))?$/.exec(w);
    const c = /^(?:at )?(end of combat|the beginning of (?:the|your) next end step)$/.exec(cond || (lead ? 'at ' + lead : ''));
    const toCmd = !!m && / to the command zone\b/.test(w);
    // "… put a commander you own from the command zone onto the battlefield … Return it to the command zone at the beginning of
    // the next end step" (Hellkite Courser): read/play_from_zone.js's 'commander' (backEnd) does this return
    if (toCmd && /\bcommander\b[^.]*\bfrom the command zone onto the battlefield\b/.test(at)) return set('by', { by: 'play_from_zone' });
    const ONTO = /\b(?:return|put)s? [^.]*\b(?:onto|to) the battlefield\b/;
    if (m && (m[2] || c)) {
      const before = at.slice(0, Math.max(0, at.indexOf(w.slice(0, 12))));
      const of = ONTO.test(before) ? 'revived' : /\bcreate\b/.test(before) ? 'made' : 'event';
      return set('later', { when: /combat/.test(m[2] || c[1]) ? 'combat' : /\byour next end step\b/.test(m[2] || c[1]) ? 'yourEnd' : 'end', of, condRead: !!c, anaphor: 'it', plural: /those|them/.test(m[1]) });
    }
    if (toCmd) return unread(w);
    // T217: "Target player returns each commander they control from the battlefield to the command zone" (Leadership Vacuum):
    // that player's commanders, wherever they are owned (903.9: a commander's owner's command zone)
    if (/^target player returns each commander they control from the battlefield to the command zone$/.test(w) && who === 'target_player') return set('commanders_home', { targets: false });
    if (m && ONTO.test(at.slice(0, Math.max(0, at.indexOf(w.slice(0, 12))))) && !/\btarget\b/.test(w)) return set('revived', { anaphor: 'it' });
    if (/\bat (?:end of combat|the beginning of (?:the|your) next (?:end step|upkeep))\b/.test(w)) return unread(w); }
  // "return another permanent you control that shares a permanent type with it" (Cloudstone Curio): `sharesType` 'event' =
  // a permanent type in common with the permanent that just entered
  const SH = / that shares a (?:permanent|card) type with it\b/;
  if (SH.test(w) && ctxEvt(a)) { rd.sharesType = 'event'; w = w.replace(SH, ''); }
  // a qualifier filter.js reads ("that aren't of the chosen type", "with toughness X or less, where X is the number of
  // Islands you control") is the filter's, not words this reader must understand
  if (f.text && !qualifierUnread(f)) for (const piece of lc(f.text).split(/, /)) w = w.replace(piece, ' ').replace(/\s+/g, ' ').trim();
  // T217: "Return target nonland permanent and each other nonland permanent with the same mana value as that permanent to their
  // owners' hands" (Mists of Lórien): the second effect bounces, besides the target the first one returned (ctx.removed, as it last
  // existed), every other nonland permanent with its mana value
  if (f.all && f.other && /^nonland permanent with the same mana value as that permanent$/.test(lc(f.text)) && /^(?:return target nonland permanent )?(?:and )?each other nonland permanent with the same mana value as that permanent to their owners'? hands$/.test(w))
    return set('same_mv', { targets: false });
  // c5c34c (Drake Familiar): "sacrifice it unless you return an enchantment to its owner's hand": the payment of the branch's "unless"
  // (effects.js runList, read/branch.js unlessPick anyCtl), not a step of its own
  if (/^return an? (enchantment|artifact|creature|land) to its owner'?s hand$/.test(w) && ((a && a.effects) || []).some(x => x && x.op === 'branch' && x.condition && lc(x.condition.text).trim() === 'unless you ' + w)) return set('by', { by: 'unless' });
  // T217: "Return all permanents of the color of your choice to their owners' hands" (Wash Out): the color is chosen as it
  // resolves (effects.js bounce rd.colorChoice)
  if (f.all && /^of the colou?r of your choice$/.test(lc(f.text)) && /^return all permanents of the colou?r of your choice to their owners'? hands$/.test(w) && (f.types || ['permanent']).join() === 'permanent' && !f.controller)
    return set('permanent', { colorChoice: true, anaphor: null, self: false });
  // T217: "Return target nonland permanent and all other permanents with the same name as that permanent to their owners'
  // hands" (Echoing Truth; the data put the second half into the filter's text): the target, then every other permanent with
  // its name as it last existed (effects.js bounce rd.sameName)
  if (/^return target nonland permanent and all other permanents with the same name as that permanent to their owners'? hands$/.test(w)
      && /^nonland,? and all other permanents with the same name$/.test(lc(f.text)) && e.target && e.target.n_targets === 1) {
    if (!e.rdSameName) { Object.defineProperty(e, 'rdSameName', { value: true, enumerable: false }); e.target = Object.assign({}, e.target, { object: Object.assign({}, f, { text: 'nonland' }) }); }
    return set('permanent', { sameName: true, anaphor: null, self: false, words: "return target nonland permanent to its owner's hand" }); }
  if (e.rdSameName && /^return target nonland permanent and all other permanents with the same name as that permanent to their owners'? hands$/.test(w)) return set('permanent', { sameName: true, anaphor: null, self: false });
  // T217: "Return target creature to its owner's hand unless its controller pays {1}" (Crystal Shard, Erratic Portal): the
  // target's controller (you too, for your own creature) may pay as it resolves; paid, it stays (effects.js bounce rd.ctlTax)
  { const ut = /^((?:you may )?return target [a-z ]+? to its owner'?s hand) unless its controller pays ((?:\{\d+\})+)$/.exec(w);
    if (ut && (!cond || /^unless its controller pays (?:\{\d+\})+$/.test(cond))) { rd.ctlTax = (ut[2].match(/\d+/g) || []).reduce((x, y) => x + +y, 0); rd.condRead = true; w = ut[1]; } }
  // T326 (Decoy Gambit): "choose up to one target creature that player controls, then return that creature to its owner's hand unless
  // its controller has you draw a card" (read/repeat_for_each.js per_opp): the target's controller may let you draw a card instead
  // (effects.js bounce rd.ctlDraw)
  { const dg = /^choose up to one target ([a-z]+) that player controls, then return that \1 to its owner'?s hand unless its controller has you draw a card$/.exec(w);
    if (dg && e.target && e.target.up_to && (e.target.n_targets || 1) === 1) { rd.ctlDraw = 1; rd.condRead = true; w = 'return up to one target ' + dg[1] + " to its owner's hand"; } }
  if (/\bunless\b|\bfor each\b|\bat random\b|\bchosen\b|\bwhere x is\b|\bwith the (?:least|greatest|highest|lowest)\b|\bthe rest\b|\bthe other\b|\bexcept\b|\bshares? \b/.test(w)) return unread(w);
  const anaphor = /^(?:then )?(?:you may )?return (?:that creature|that land|that artifact|that enchantment|that permanent|that token)\b/.test(w) ? 'that'
    : /^(?:then )?(?:you may )?return (?:it|them)\b/.test(w) ? 'it' : null;
  // e2 (Kairi, the Swirling Sky): "Return any number of target nonland permanents with total mana value 6 or less …": the cap is
  // the pick's rule (effects.js removal rd.totalMv: the chosen set kept within it), not a quality of each target
  { const tm = rd.anyNumber && /\s*\bwith total mana value (\d+) or less$/.exec(lc(f.text));
    if (tm && new RegExp('\\bany number of target [a-z ]+ with total mana value ' + tm[1] + ' or less\\b').test(w)) { rd.totalMv = +tm[1]; rd.tmText = lc(f.text).slice(0, tm.index).trim(); } }
  { const f2 = rd.totalMv != null ? Object.assign({}, f, { text: rd.tmText || undefined }) : f;
    const q = qualifierUnread(rd.sharesType ? Object.assign({}, f2, { text: lc(f2.text).replace(/^that shares a (?:permanent|card) type with it$/, '') || undefined }) : f2); if (q) return unread('qualifier: ' + q); }
  // T326: "{U}{B}, Pay 1 life: Return Wydwen to its owner's hand." (Wydwen, the Biting Gale): this permanent by its own name
  { const m = /^(?:then )?(?:you may )?return ([a-z][a-z' -]*?) to its owner'?s hand$/.exec(w), nm = lc(def && def.name);
    if (m && nm && def.isPermanent && !(e.target && e.target.n_targets) && (m[1] === nm || m[1] === nm.split(',')[0].trim() || m[1] === nm.split(' // ')[0])) return set('permanent', { anaphor: null, self: true });
    // T326: "If you win, return Research the Deep to its owner's hand." / "… return Pulse of the Grid to its owner's hand." (an
    // instant or sorcery by its own name): the spell goes to its owner's hand as it finishes resolving, not to the graveyard
    // (Game#resolve ctx.selfHand; as read/tuck.js self_spell)
    if (m && nm && def.isPermanent === false && !(e.target && e.target.n_targets) && m[1] === nm.split(' // ')[0]) return set('self_spell'); }
  // (a2101 game 97: Glitterfang's "At the beginning of the end step, return this creature to its owner's hand", the data keeping no
  // object: it never went back): "this creature / permanent / …" with no object of the data's is the source itself
  if (!f.types && !f.or_self && !f.all && !f.sub && !f.controller && !f.text && !(e.target && e.target.n_targets) && /^(?:then )?(?:you may )?return this (?:creature|permanent|artifact|enchantment|land|vehicle) to its owner'?s hand$/.test(w)) return set('permanent', { anaphor: null, self: true });
  if (f.types || f.or_self || f.all || f.sub || f.controller || f.text || who === 'any' || anaphor
      || /^(?:then )?(?:you may )?return (?:target|another target|other target|up to|all|each|any number|two target|three target|x target|this|enchanted|equipped|a |an )\b/.test(w))
    return set('permanent', { anaphor, self: !!(f.or_self && !f.types && !f.sub) });
  return unread(w);
}

function walkAbility(a, def) {
  const map = assign(a, 'bounce', VERB);
  for (const [e, { clause }] of map) read(e, a, def, clause);
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
}


// What filter.js cannot read in a filter's free text (interpretText leaves words it does not know; those that are not
// subtypes make F.matches skip): the reading marks such a filter unread instead of letting it fail at the table.
let SUBS = null;
// an ability that answers a permanent entering ("it" is that permanent)
const ctxEvt = a => !!a && /^whenever (?:a|another|one or more) [^,]*\benters?\b/.test(lc(a.text));

function qualifierUnread(f, words) {
  return require('./filter').qualifierUnread(f);   // P34: one reader for qualifiers
}

module.exports = { qualifierUnread, parse, read, VERB };
