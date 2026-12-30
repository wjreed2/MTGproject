'use strict';
// Reader for the part tuck (P20, 9 Dec): every wording decision about an effect that puts cards into a library is made
// here, once, when the card is loaded. The handler (effects.js OPS.tuck, removal() for a tuck, and the tuck cases of
// runList) reads only the fields written under `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   form   'permanent'   permanents on the battlefield into their OWNERS' libraries (a target, several, all of a kind, this
//                        permanent, the event's object): removal() picks them; `pos` says where
//          'rest'        the cards just looked at / revealed that are still in the library (ctx.revealed): "put the rest
//                        on the bottom of your library in a random order / in any order", "… on top in any order"
//          'hand'        cards from a hand: `n` (a number, 'all' = the whole hand, 'any' = any number), `who` 'you' | 'each'
//          'graveyard'   cards from a graveyard: `n` (number, 'all', 'any'), `targeted`, `who` 'you' | 'each' | 'player'
//          'self_spell'  this spell, as it finishes resolving ("Shuffle Blue Sun's Zenith into its owner's library")
//          'self_gy'     this card, from a graveyard ("When Vigor is put into a graveyard from anywhere, shuffle it into its
//                        owner's library")
//          'exiled'      what this ability exiled (ctx.exiled) or exiled with this permanent, into the library
//          'by'          another part's code does this clause (`by`: 'draw' = read/draw.js's wheel; 'counter' = a countered
//                        spell's "instead" destination, runList; 'search' = a search's own shuffle)
//          'unread'      not understood: the handler records a gap and does nothing
//   pos    'top' | 'bottom' | 'shuffle' | 'nth' (`nth`: 2 = second from the top, 3 = third) | 'choice' (the owner chooses
//          the top or the bottom) | 'choice_nth' (the owner chooses `nth` from the top or the bottom)
//   order  'random' | 'any' (the player who puts them there chooses the order, 401.4) | null (one card)
//   may, upTo, n, targeted, who, anaphor, chooser ('owner' | 'you'), gy (form 'hand': the graveyard goes in too)
//   unread   the words, when not understood

const { lc, num, assign, listOf } = require('./clauses');
const VERB = /\blibrar(?:y|ies)\b|\bon the bottom\b|\bon top\b/;
const NTH = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };

function read0(e, a, def, cl) {
  if (!e || e.op !== 'tuck') return null;
  { const ga = require('./clauses').grantedAbility(e, a); if (ga) { a = ga; cl = undefined; } }   // T326 (Duelist's Flame): a granted quoted ability's own
  const own = lc(e.text).replace(/\.$/, '');
  const f = (e.target && e.target.object) || {};
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + (f.text || '') + '|' + (e.zone_from || '') + '|' + (e.library_position || '') + '|' + lc(e.condition && e.condition.text) + '|' + (e.rdBy || '');
  if (e.rd && (e.rd.key === key || (e.rd.form && (!own || e.rd.own === own)))) return e.rd;
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  // c5 (Overgrown Pest): the data's words "the rest in a random order" for "Put the rest on the bottom of your library in a random order."
  const own1 = own === 'the rest in a random order' && /\bput the rest on the bottom of your library in a random order\b/.test(lc(a && a.text)) ? 'put the rest on the bottom of your library in a random order' : own;
  const words = (VERB.test(own1) ? own1 : lc(cl || own1)).replace(/\.$/, '');
  const rd = { key, own, words, form: null };
  e.rd = rd;
  // c5c34c (Kylox's Voltstrider): "… you may cast an instant or sorcery spell from among cards exiled with it. If that spell would be put
  // into a graveyard, put it on the bottom of its owner's library instead.": the cast's rider (read/play_from_zone.js bottomAfter)
  if (/^(?:if that spell would be put into a graveyard, )?put it on the bottom of its owner'?s library instead$/.test(own) && /\byou may cast an instant or sorcery spell from among cards exiled with it\. if that spell would be put into a graveyard, put it on the bottom of its owner'?s library instead\b/.test(lc(a && a.text))) { rd.form = 'by'; rd.by = 'play_from_zone'; return rd; }
  // e2 (Quintorius, Loremaster): "If that spell would be put into a graveyard, put it on the bottom of its owner's library instead."
  // after "You may cast that card this turn without paying its mana cost": the permission's rider (read/play_from_zone.js rd.bottomAfter;
  // Game#move from the stack)
  if (/^if that spell would be put into a graveyard, put it on the bottom of its owner'?s library instead$/.test(own) && /\byou may cast that card this turn without paying its mana cost\. if that spell would be put into a graveyard, put it on the bottom of its owner'?s library instead\b/.test(lc(a && a.text))) { rd.form = 'by'; rd.by = 'play_from_zone'; return rd; }
  if (a && a.kind === 'replacement' && /^if (?:~|this creature) would deal combat damage to a creature, prevent that damage and that creature'?s owner shuffles it into their library\.?$/.test(lc(a.text).replace(lc(def && def.name || '~'), '~').trim())) { rd.form = 'by'; rd.by = 'prevent_damage'; return rd; }   // e2 (Weeping Angel): read/prevent_damage.js then 'shuffle_that' (prevent.js)
  if (a && a.kind === 'replacement' && require('./discard').NEPH.test(lc(a.text).trim())) { rd.form = 'by'; rd.by = 'replacement'; return rd; }   
  if (a && a.kind === 'replacement' && require('./replacement').LOOK_DRAW.test(lc(a.text).trim())) { rd.form = 'by'; rd.by = 'replacement'; return rd; }
  if (a && a.kind === 'replacement' && require('./replacement').DONT_BLINK.test(lc(a.text).trim().replace(/\s+/g, ' '))) { rd.form = 'by'; rd.by = 'replacement'; return rd; }   // T326 (Don't Blink): Game#move enterShuffleTurn   // T326 (Tomorrow, Azami's Familiar): Game#drawReplaced 'look_pick'   // e2 (Nephalia Academy): Game#discard (nephOf)
  // trip3 (Guff Rewrites History): "For each player, choose target nonenchantment, nonland permanent that player controls. Those
  // permanents' owners shuffle them into their libraries. Each player who controlled one of those permanents exiles cards from the top
  // of their library until they exile a nonland card, then puts the rest on the bottom of their library in a random order. Each player
  // may cast the nonland card they exiled without paying its mana cost.": the whole of it (effects.js tuck 'guff'); the exile and the
  // cast after it are this reading's (rdBy)
  if (/^for each player, choose target nonenchantment, nonland permanent that player controls\. those permanents' owners shuffle them into their libraries$/.test(own) && a && Array.isArray(a.effects)) {
    const i = a.effects.indexOf(e), x1 = a.effects[i + 1], x2 = a.effects[i + 2];
    if (x1 && x1.op === 'exile' && /^each player who controlled one of those permanents exiles cards from the top of their library until they exile a nonland card, then puts the rest on the bottom of their library in a random order\.?$/i.test(String(x1.text || '').trim())
      && x2 && x2.op === 'play_from_zone' && /^each player may cast the nonland card they exiled without paying its mana cost\.?$/i.test(String(x2.text || '').trim())) {
      for (const x of [x1, x2]) try { Object.defineProperty(x, 'rdBy', { value: 'tuck', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:tuck', form: 'by', by: 'tuck' }, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
      rd.form = 'guff'; rd.ownQual = true; return rd;
    }
  }
  classify(e, rd, words, lc(a && a.text), a, def);
  return rd;
}

const own0 = e => lc(e && e.text).replace(/\.$/, '');

function posOf(w, e) {
  const m = /\b(second|third|fourth|fifth|sixth|seventh) from the top\b/.exec(w);
  if (m && /\bor (?:on )?the bottom\b|\bor on the bottom\b/.test(w)) return { pos: 'choice_nth', nth: NTH[m[1]] };
  if (m) return { pos: 'nth', nth: NTH[m[1]] };
  if (/\b(?:their|your|its owner'?s|the) choice of the top or bottom\b|\bon the top or bottom\b|\btop or bottom of\b/.test(w)) return { pos: 'choice' };
  if (/\bshuffles?\b[^.]*\binto\b[^.]*\blibrar/.test(w)) return { pos: 'shuffle' };
  if (/\bon (?:the )?bottom\b|\bon the bottom\b/.test(w)) return { pos: 'bottom' };
  if (/\bon top\b|\bon the top\b/.test(w)) return { pos: 'top' };
  if (e.library_position === 'shuffled') return { pos: 'shuffle' };
  if (e.library_position === 'top' || e.library_position === 'bottom') return { pos: e.library_position };
  return null;
}

function classify(e, rd, w0, at, a, def) {
  let w = w0;
  const f = (e.target && e.target.object) || {}, who = (e.target && e.target.who) || null;
  const cond = lc(e.condition && e.condition.text);
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  // T326 (Coin of Fate): "You put that card on the bottom of your library and return the other …": the reanimate's (read/reanimate.js coin_split)
  if (/^you put that card on the bottom of your library$/.test(w) && /\ban opponent chooses one of the exiled cards\. you put that card on the bottom of your library and return the other to the battlefield tapped\b/.test(lc(at || ''))) return set('by', { by: 'reanimate' });
  // T326 (Memories Returning): "Then choose an opponent. They put one on the bottom of your library. … Then they put one on the bottom
  // of your library.": the chosen opponent (not a target, chosen once: ctx.chosenOpp) puts one of the cards revealed still there on the
  // bottom (effects.js tuck 'opp_revealed_bottom')
  if (/^(?:then )?(?:choose an opponent\. )?they put one on the bottom of your library$/.test(w) && /\breveal the top [a-z]+ cards of your library\. put one of them into your hand\. then choose an opponent\. they put one on the bottom of your library\b/.test(lc(at || ''))) return set('opp_revealed_bottom', { pos: 'bottom', targeted: false });
  // e2 (Emergent Ultimatum): "Search your library for up to three … cards … and exile them. An opponent chooses one of those cards.
  // Shuffle that card into your library.": an opponent (chosen once, ctx.chosenOpp; not a target) picks one of the cards the search
  // exiled, which is shuffled in; the rest stay for what comes after ("the other cards": ctx.last) (effects.js tuck 'opp_found_shuffle')
  if (/^an opponent chooses one of those cards\. shuffle that card into your library$/.test(w) && /\bsearch your library for up to [a-z]+ [^.]+ and exile them\. an opponent chooses one of those cards\. shuffle that card into your library\b/.test(lc(at))) return set('opp_found_shuffle');
  // T326 (Ancestral Knowledge): "shuffle your library" on its own: nothing put into it, the library shuffled
  if (/^shuffle your library$/.test(w)) return set('shuffle_lib', { pos: 'shuffle' });
  // T326 (The Three Seasons): "Choose three cards in each graveyard. Their owners shuffle those cards into their libraries.": not
  // targets (115.10); the controller chooses up to that many in every graveyard (all of them when fewer), each owner shuffles
  // (effects.js tuck 'gy_each')
  { const ge = /^their owners shuffle those cards into their libraries$/.test(w) && /\bchoose (one|two|three|four|five) cards? in each graveyard\. their owners shuffle those cards into their libraries\b/.exec(at || '');
    if (ge) return set('gy_each', { n: { one: 1, two: 2, three: 3, four: 4, five: 5 }[ge[1]], pos: 'shuffle' }); }
  // T326 (Boneyard Parley): "… Put all cards from the pile of your choice onto the battlefield under your control and the rest
  // into their owners' graveyards": the other pile (effects.js runList 'opp_piles' keeps it, ctx.pileRest) to the graveyards
  if (/^(?:and )?the rest into their owners'? graveyards?$/.test(w) && /\bput all cards from the pile of your choice\b/.test(at || '')) return set('pile_rest');
  // T326 (Time Reaper): "Whenever this creature deals combat damage to a player, put target face-up card they own in exile on the
  // bottom of their library": a card of that player's own exile, face up, the target (effects.js tuck 'exile_target')
  if (/^put target face-up card (?:they own|that player owns) in exile on the bottom of their library$/.test(w) && a && a.trigger && /combat_damage|deal_combat_damage/.test(String(a.trigger.event || '')) && /\bto a player\b/.test(at)) return set('exile_target', { whose: 'damaged', pos: 'bottom' });
  // T326 (Riftsweeper): "choose target face-up exiled card. its owner shuffles it into their library": anyone's face-up exiled card
  // T326 (Sentinel of Lost Lore): "put target card you don't own in exile that has an Adventure on the bottom of its owner's library"
  // c5 (Blade of the Swarm): "put target exiled card with warp on the bottom of its owner's library": anyone's face-up exiled card
  // that has warp (702.185), to the bottom of its owner's library
  // c5 (Gravegouger): "When this creature leaves the battlefield, return the exiled cards to their owner's graveyard": what its
  // enters ability exiled (607.2a, read/exile.js link), back to its owner's graveyard (effects.js tuck 'linked_gy')
  if (/^return the exiled cards to their owners?'?s? graveyards?$/.test(w) && e.zone_from === 'exile' && a && a.trigger && a.trigger.event === 'ltb') return set('linked_gy');
  if (/^put target exiled card with warp on the bottom of its owner'?s library$/.test(w)) return set('exile_target', { whose: 'any', pos: 'bottom', kw: 'warp' });
  if (/^put target card you don'?t own in exile that has an adventure on the bottom of its owner'?s library$/.test(w)) return set('exile_target', { whose: 'any', pos: 'bottom', notMine: true, adventure: true });
  if (/^(?:its owner shuffles it into their library)$/.test(w) && /\bchoose target face-up exiled card\. its owner shuffles it into their library\b/.test(lc(at))) return set('exile_target', { whose: 'any', pos: 'shuffle' });
  // T326 (Marchesa, Dealer of Death): "look at the top two cards of your library. Put one of them into your hand and the other
  // into your graveyard": filed as a tuck with the hand part's words; one of the looked-at cards into your hand (the mill takes the other)
  if (/^put one of them into your hand$/.test(own0(e)) && /\blook at the top (?:two cards of your library\. put one of them into your hand and the other|three cards of your library\. put one of them into your hand and the rest) into your graveyard\b/.test(lc(at))) return set('looked_hand', { n: 1 });   // (c5: Testament Bearer, three and "the rest")
  // T326 (Psychotic Episode): "You choose a card revealed this way. That player puts the chosen card on the bottom of their
  // library." after "target player reveals their hand and the top card of their library": that player's hand and top card, you choose
  if (/^you choose a card revealed this way\. that player puts the chosen card on the bottom of their library$/.test(w) && /^target player reveals their hand and the top card of their library\. /.test(lc(at))) return set('hand_top', { pos: 'bottom' });
  // T326 (Worldpurge): "Return all permanents to their owners' hands. Each player chooses up to seven cards in their hand, then shuffles
  // the rest into their library. Each player loses all unspent mana.": each player in turn order keeps up to that many (the rest
  // shuffled in; the AI keeps what its cleanup discard would), then every pool empties (the sentence after it, rdBy; effects.js tuck 'keep_hand')
  { const m = /^each player chooses up to (seven|\d+) cards in their hand, then shuffles the rest into their library$/.exec(w);
    if (m) { const sibs = listOf((a && a.effects) || [], []), lm = sibs.find(x => x && x !== e && /^each player loses all unspent mana\.?$/i.test(String(x.text || '').trim()));
      if (lm) try { Object.defineProperty(lm, 'rdBy', { value: 'tuck', enumerable: false, configurable: true, writable: true }); } catch (_) {}
      return set('keep_hand', { n: m[1] === 'seven' ? 7 : +m[1], pos: 'shuffle', loseMana: !!lm }); } }
  // T326 (Mirror of Fate): "Choose up to seven face-up exiled cards you own. Exile all the cards from your library, then put the
  // chosen cards on top of your library": the chosen cards were in exile before the library went there (effects.js: not ctx.exiled)
  if (/^choose up to seven face-up exiled cards you own\.\.\. put the chosen cards on top of your library$/.test(w) && /\bexile all the cards from your library, then put the chosen cards on top of your library\b/.test(lc(at))) return set('mirror', { n: 7, pos: 'top' });
  // T326 (Visions): "Look at the top five cards of target player's library. You may then have that player shuffle that library.": you
  // decide; that player shuffles (effects.js tuck may_shuffle_that)
  if (/^you may then have that player shuffle that library$/.test(w) && /^look at the top (?:\w+) cards? of target player'?s library\. you may then have that player shuffle that library\.?$/.test(lc(at).trim())) return set('may_shuffle_that', {});
  // T326 (Agonizing Memories): "Look at target player's hand and choose two cards from it. Put them on top of that player's library in
  // any order.": you choose any two in that hand (fewer if it holds fewer); they go on top, in the order you choose (effects.js tuck hand_choose)
  // T326 (Painful Memories): "Look at target opponent's hand and choose a card from it. Put that card on top of that player's library.": one card
  if (/^put that card on top of that player'?s library$/.test(w) && /^look at target (?:player|opponent)'?s hand and choose a card from it\. put that card on top of that player'?s library\.?$/.test(lc(at).trim())) return set('hand_choose', { n: 1, pos: 'top' });
  if (/^put them on top of that player'?s library in any order$/.test(w) && /^look at target player'?s hand and choose two cards from it\. put them on top of that player'?s library in any order\.?$/.test(lc(at).trim())) return set('hand_choose', { n: 2, pos: 'top' });
  // e2 (Vendilion Clique): "look at target player's hand. You may choose a nonland card from it. If you do, that player reveals the
  // chosen card, puts it on the bottom of their library, then draws a card": you choose (none: nothing else happens); the reveal is
  // this step's, and the draw after it (rdBy) is done here only when a card went (effects.js tuck 'hand_pick')
  // e3 (Lost Hours): "Target player reveals their hand. You choose a nonland card from it. That player puts that card into their
  // library third from the top.": you choose (no "may"); it goes that deep (effects.js tuck 'hand_pick')
  { const lm = /^you choose a nonland card from it\. that player puts that card into their library (second|third|fourth) from the top$/.exec(w);
    if (lm && /^target player reveals their hand\. /.test(lc(at))) return set('hand_pick', { pos: 'nth', nth: { second: 2, third: 3, fourth: 4 }[lm[1]], must: true }); }
  if (/^puts it on the bottom of their library$/.test(w) && /\blook at target player'?s hand\. you may choose a nonland card from it\. if you do, that player reveals the chosen card, puts it on the bottom of their library, then draws a card\b/.test(lc(at))) {
    const sibs = listOf((a && a.effects) || [], []), dr = sibs.find(x => x && x.op === 'draw' && /^then draws a card\.?$/i.test(String(x.text || '').trim()));
    for (const x of [dr]) if (x) try { Object.defineProperty(x, 'rdBy', { value: 'tuck', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    return set('hand_pick', { pos: 'bottom', thenDraw: !!dr });
  }
  // trip3 (U.S.S. Farragut, Bold Explorer): "… onto the battlefield. That creature gains haste. At the beginning of the next end step, put
  // it on the bottom of your library. When you do, draw a card.": a delayed trigger (603.7) for the creature the step before put
  // there; the reflexive draw after it (rdBy) only when it went (effects.js tuck 'later_bottom')
  if (/^at the beginning of the next end step, put (?:it|that creature) on the bottom of (?:your|its owner'?s) library$/.test(w)) {
    const sibs = listOf((a && a.effects) || [], []), i = sibs.indexOf(e), dr = i >= 0 && sibs[i + 1] && sibs[i + 1].op === 'draw' && /^when you do, draw a card\.?$/i.test(String(sibs[i + 1].text || '').trim()) ? sibs[i + 1] : null;
    if (dr) try { Object.defineProperty(dr, 'rdBy', { value: 'tuck', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    return set('later_bottom', { pos: 'bottom', thenDraw: !!dr });
  }
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  if (e.rdBy) return set('by', { by: e.rdBy });
  // e3e415 (Grim Reminder): "Search your library for a nonland card and reveal it. Each opponent who … loses 6 life. Then shuffle.":
  // the search's own shuffle (read/search_library.js shuffle), not a step of its own
  if (/^then shuffle\.?$/.test(own0(e)) && /^search your library\b/.test(w) && sibling(a, e, 'search_library')) return set('by', { by: 'search' });
  // c5 (Anurid Scavenger): "sacrifice this creature unless you put a card from your graveyard on the bottom of your library": the
  // payment of the sacrifice's "unless" (its condition; effects.js runList pays it, read/branch.js unlessPick tuck_gy), not a step
  { const um = /^sacrifice [^.]+? (unless you put a card from your graveyard on the bottom of your library)$/.exec(w);
    if (um && listOf((a && a.effects) || [], []).some(x => x && x.op === 'sacrifice_forced' && x.condition && lc(x.condition.text).trim() === um[1])) return set('by', { by: 'unless' }); }
  // T326 (The Great Aurora): "Each player shuffles all cards from their hand and all permanents they own into their library, then draws
  // that many cards.": one shuffle of both (form 'hand' perms, permsCount: "that many" counts the cards of both); the data's second
  // half, "and all permanents they own into their library", is that same step's
  if (/^and all permanents they own into their library$/.test(lc(e.text || '').trim()) && /^each player shuffles all cards from their hand and all permanents they own into their library, then draws that many cards\./.test(lc(at).trim())) return set('by', { by: 'tuck' });
  // T326: "… exile it and the top six cards of your library in a face-down pile. If you do, shuffle that pile and put it back on
  // top of your library." (Triumph of Saint Katherine): the cards that exile took, in a random order, on top
  if (/^(?:if you do, )?shuffle that pile and put it back on top of your library$/.test(w) && /\bin a face-down pile\. if you do, shuffle that pile and put it back on top of your library\b/.test(lc(at))) return set('exiled', { pos: 'top', order: 'random' });
  // T226 (Planar Atlas): "then put that card on top of your library" after read/reveal.js 'pick_show'
  if (/^(?:then )?put that card on top of your library$/.test(w) && /\breveal up to one [a-z]+ card from among them, then put that card on top of your library\b/.test(String(at).toLowerCase())) return set('pick_top');
  // T190: "Then shuffle and put the last cards you looked at this way on top in any order." (Lim-Dûl's Vault): the cards the look
  // (and the repeat's looks, read/repeat_for_each.js 'pay_look') saw last (ctx.last): the library shuffled, then they go on top
  // c5c34c (Sage Aven): "look at the top four cards of your library, then put them back in any order" with the putting back filed on
  // its own: the look_at before it does it (read/reveal.js back 'any')
  if (/^put them back in any order$/.test(lc(e.text || '').trim()) && /\blook at the top (?:\w+ )?cards? of your library, then put them back in any order\.?$/.test(lc(at || '').trim()) && (a.effects || []).some(x => x && x.op === 'look_at')) return set('by', { by: 'look_at' });
  if (/^(?:then )?shuffle and put the last cards you looked at this way on top(?: of your library)? in any order$/.test(w) && a && (a.effects || []).some(x => x && x.op === 'look_at')) return set('looked_last', { pos: 'top', order: 'any' });
  // T3 (Muse Vortex): "… into your hand and the rest on the bottom of your library in a random order" after an exile from the top of
  // the library: the cards this ability exiled still in exile (form 'exiled')
  if (e.zone_from === 'exile' && /^(?:and )?the rest on the bottom of your library in a random order$/.test(w) && /\bput the exiled instant and sorcery cards that weren'?t cast this way into your hand and the rest on the bottom of your library in a random order\b/.test(lc(at))) return set('exiled', { pos: 'bottom', order: 'random' });
  if (/^the rest on the bottom of their library in a random order$/.test(w) && require('./reveal').VASTLANDS.test(lc(at).replace(/\s+/g, ' '))) return set('by', { by: 'reveal' });   // T175: Explore the Vastlands (read/reveal.js each_top_pick)
  if (/^if that spell is countered this way\b/.test(cond) || / instead of into (?:that player'?s|its owner'?s|their|his or her) graveyard$/.test(w)) { const p = posOf(w, e); return set('by', Object.assign({ by: 'counter' }, p || { pos: null })); }
  // T174: "If you don't cast it, put it on the bottom of your library" after "reveal / look at the top card of your library"
  // (Descendants' Path): the data gave no words; the one card seen, if it is still in the library (form 'rest')
  { const m = /\bif you don'?t (?:cast|play) (?:it|that card), put (?:it|that card) on (?:the )?(bottom|top) of your library\b/.exec(at);
    if (!own0(e) && m && /\b(?:reveal|look at) the top card of your library\b/.test(at) && sibling(a, e, 'reveal')) return set('rest', { pos: m[1], n: 1, order: null, words: m[0] }); }
  // T326 (Garruk, Savage Herald): "Reveal the top card of your library. If it's a creature card, put it into your hand. Otherwise,
  // put it on the bottom of your library.": the one card revealed, if it is still in the library (form 'rest')
  if (/^otherwise, put it on the bottom of your library$/.test(w) && /\breveal the top card of your library\. if it'?s an? [a-z ]+ card, put it into your hand\. otherwise, put it on the bottom of your library\b/.test(lc(at)) && sibling(a, e, 'reveal')) return set('rest', { pos: 'bottom', n: 1, order: null, words: 'put it on the bottom of your library' });
  // e2 (Bucolic Ranch; cards.js): "If you don't put it into your hand, you may put it on the bottom of your library" after "look at
  // the top card of your library": the card looked at, if it is still in the library (the hand took it: nothing), you choose
  if (/^if you don'?t put it into your hand, you may put it on the bottom of your library$/.test(own0(e)) && /\blook at the top card of your library\b/.test(lc(at))) return set('rest', { pos: 'bottom', n: 1, order: null, may: true, words: 'put it on the bottom of your library' });
  // T3 (Gustha's Scepter): "When you lose control of this artifact, put all cards exiled with this artifact into their owner's
  // graveyard." (no words of its own): every card its exile marked (607.2a), each into its owner's graveyard (effects.js tuck)
  if (!w && e.zone_from === 'exile' && /^when (?:you lose control of|this (?:artifact|creature|enchantment|permanent) leaves the battlefield)(?: this (?:artifact|creature|enchantment|permanent))?, put all cards exiled with (?:it|this (?:artifact|creature|enchantment|permanent)) into their owners?'?s?'? graveyards?\.?$/.test(lc(at).trim())) return set('exiled_with_gy');   // (e3e415 Knowledge Vault: "When this artifact leaves the battlefield, … exiled with it …")
  if (!w) return unread('(no words)');
  // e3 (All Hallow's Eve): "At the beginning of your upkeep, if this card is exiled with a scream counter on it, … put it into your
  // graveyard …": this card, from exile into its owner's graveyard (effects.js tuck 'self_exile_gy')
  if (/^put it into your graveyard$/.test(w) && a && a.kind === 'triggered' && /^at the beginning of your upkeep, if this card is exiled with an? [a-z]+ counter on it, /.test(lc(at || ''))) return set('self_exile_gy');
  // c5 (Mind Raker): "you may put a card an opponent owns from exile into that player's graveyard. If you do, each opponent discards a
  // card.": no target; one face-up card in exile that an opponent owns, the controller's choice (effects.js tuck 'opp_exiled_gy')
  if (/^you may put a card an opponent owns from exile into that player'?s graveyard$/.test(w)) return set('opp_exiled_gy', { may: true });
  // c5 (Soldevi Digger): "Put the top card of your graveyard on the bottom of your library.": the last card put there (effects.js tuck 'gy_top')
  if (/^put the top card of your graveyard on the bottom of your library$/.test(w)) return set('gy_top');
  // t326 (Crown of Convergence): "{G}{W}: Put the top card of your library on the bottom of your library." (effects.js tuck 'lib_top_bottom')
  if (/^put the top card of your library on the bottom of your library$/.test(w)) return set('lib_top_bottom', { pos: 'bottom', n: 1 });
  // t326 (Guiding Spirit): "If the top card of target player's graveyard is a creature card, put that card on top of that player's library.":
  // the top card of the target player's graveyard (read/branch.js tp_gy_top checks it), on top of their library (effects.js tuck 'gy_top_tp')
  if (/^(?:if the top card of target player'?s graveyard is an? [a-z]+ card, )?put that card on top of that player'?s library$/.test(w) && /^if the top card of target player'?s graveyard is an? [a-z]+ card$/.test(lc(e.condition && e.condition.text))) return set('gy_top_tp', { pos: 'top' });
  w = w.replace(/^(?:if you do|when you do|then|and),? /, '');
  if (/^if [^,]+, (?:instead )?(?:you may )?(?:put|shuffle)\b/.test(w)) { w = w.replace(/^if [^,]+, /, ''); rd.branchLead = true; }
  // T326: the data split "If you win, you may put that creature on top of its owner's library instead" (Whirlpool Whelm): the
  // tuck's words without their lead, which the ability's own sentence has (the branch above it holds the condition)
  else if (/^(?:you may )?(?:put|shuffle)\b.* instead$/.test(w) && at.includes(', ' + w) && new RegExp('(?:^|\\. )if [^,.]+, ' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(at)) rd.branchLead = true;
  rd.may = /^you may (?:put|shuffle)\b/.test(w);
  // T326 (Neera, Wild Mage): "Whenever you cast a spell, you may put it on the bottom of its owner's library": the spell the trigger is
  // about, if it is still on the stack (effects.js tuck 'evt_spell'; not countered: it just leaves the stack)
  if (/^you may put it on the bottom of its owner'?s library$/.test(w) && /^whenever you cast a spell, you may put it on the bottom of its owner'?s library\b/.test(lc(at))) return set('evt_spell', { pos: 'bottom' });
  // T326 (Neera, Treasure Keeper): "(Then) put all revealed cards not cast this way on the bottom of your library in a random order"
  // after "reveal cards from the top of your library until you reveal …" and a cast of that card: every card it revealed still in
  // the library (form 'rest', lib 'revealed'; the one cast has left it)
  if (/^put all revealed cards not cast this way on the bottom of your library in a random order$/.test(w) && sibling(a, e, 'reveal') && sibling(a, e, 'play_from_zone') && /\breveal cards from the top of your library until you reveal an? [^.]+\. you may cast that card without paying its mana cost\b/.test(lc(at)))
    return set('rest', { pos: 'bottom', order: 'random', lib: 'revealed' });
  rd.upTo = !!(e.target && e.target.up_to) || /\bup to (?:\w+|x) (?:other )?target\b|\bany number of target\b/.test(w);
  rd.targeted = /\btarget\b/.test(w);
  rd.order = /\bin a random order\b/.test(w) ? 'random' : /\bin any order\b/.test(w) ? 'any' : null;
  { const p = posOf(w, e); if (p) Object.assign(rd, p); }
  // a replacement ("If ~ would be put into a graveyard from anywhere, … shuffle it into its owner's library instead")
  // (T2: except the data's spelled-out "Hideaway N (When this land enters, look at …, exile one face down, then put the rest on
  // the bottom in a random order.)" filed as a replacement, Windbrisk Heights: it runs as the permanent enters (Game#_entered,
  // K8b), so its rest is the cards looked at)
  if (a && a.kind === 'replacement' && require('./discard').LENG.test(String(at || '').toLowerCase().trim())) return set('by', { by: 'replacement' });   // e2 (Library of Leng): Game#discard (read/discard.js lengOf)
  // c5c34c (Gurzigost): the data files the "unless" payment twice, as this tuck and as the branch's condition: the branch pays it
  // (read/branch.js unlessPick tuck_gy; effects.js runList)
  if (/^you may put (?:a card|two cards|three cards) from your graveyard on the bottom of your library$/.test(w) && a && (a.effects || []).some(x => x && x !== e && x.op === 'branch' && x.condition && /^unless you put (?:a card|two cards|three cards) from your graveyard on the bottom of your library$/i.test(String(x.condition.text || '').trim()))) return set('by', { by: 'branch' });
  if (a && a.kind === 'replacement' && /^if you would draw a card, instead reveal the top (two|three|four|five|\d+) cards of your library\. put all creature cards revealed this way into your hand and the rest on the bottom of your library in any order\.?$/.test(lc(at).trim())) return set('by', { by: 'replacement' });   // c5c34c (Sages of the Anima): Game#draw (read/replacement.js draw_sages)
  if (a && a.kind === 'replacement' && !/^hideaway \d+ \(/.test(at)) return unread('replacement: ' + w);
  // e2 (Spirit Water Revival): "Draw two cards. If this spell's additional cost was paid, instead shuffle your graveyard into your
  // library, draw seven cards, …": the first step of the branch that replaces the draw before it (effects.js runList, RB.insteadOf)
  if (/^instead shuffle your graveyard into your library$/.test(w) && /^draw (?:a card|\w+ cards)\. if this spell'?s additional cost was paid, instead shuffle your graveyard into your library, draw \w+ cards\b/.test(lc(at).trim())) w = w.replace(/^instead /, '');
  if (/\binstead\b/.test(w) && !(e.condition || rd.branchLead)) return unread(w);
  w = w.replace(/^instead /, '').replace(/ instead$/, '');
  // T326 (Duelist's Flame): "exile up to one nonland card from among them and put the rest on the bottom …": the exile is the
  // sibling exile's own; this is the rest
  if (/^exile up to one [a-z ]+? from among them and put the rest on the bottom of your library in a random order$/.test(w) && sibling(a, e, 'exile')) w = w.replace(/^exile up to one [a-z ]+? from among them and /, '');
  // c5c34c (Sealed Fate): "exile one of those cards and put the rest back on top of that player's library in any order": the exile is the
  // sibling exile's own; this is the rest
  if (/^exile one of (?:those cards|them) and put the rest back on top of (?:that player'?s|their|your) library in any order$/.test(w) && sibling(a, e, 'exile')) w = w.replace(/^exile one of (?:those cards|them) and /, '').replace(/ back on top of (?:that player'?s|their) library/, ' back on top of your library');
  rd.words = w;
  // "… into its owner's library just beneath the top X cards of that library, where X is the result" (Underdark Rift): X + 1
  // from the top, X the effect's number (F.quantity: the die's result)
  if (/ just beneath the top x cards of (?:that|its owner'?s|their) library, where x is [^,]+$/.test(w) && e.n && e.n.kind === 'x') { w = w.replace(/ just beneath the top x cards of [^,]+, where x is [^,]+$/, ''); rd.pos = 'nth'; rd.nth = 'x'; }
  // T326: "Put target nonland permanent into its owner's library just beneath the top X cards of that library" (Unexpectedly
  // Absent): X the spell's own (the data may give no amount: the X paid)
  else if (/ just beneath the top x cards of (?:that|its owner'?s|their) library$/.test(w) && def && def.cost && def.cost.x) { w = w.replace(/ just beneath the top x cards of [a-z' ]+$/, ''); rd.pos = 'nth'; rd.nth = 'x'; rd.nthPaid = true; }
  // T326 (Quarry Colossus): the same words with the "where X is" in the data's amount only ("the number of Plains you control"): X that count
  else if (/ just beneath the top x cards of (?:that|its owner'?s|their) library$/.test(w) && e.n && e.n.kind === 'x' && e.n.formula && !/^x$/i.test(String(e.n.formula).trim())) { w = w.replace(/ just beneath the top x cards of [a-z' ]+$/, ''); rd.pos = 'nth'; rd.nth = 'x'; }
  // "{5}{B}{B}: Put this card from your graveyard on top of your library" (Champion of Stray Souls)
  { const m = /^put (?:this card|~) from your graveyard on (?:the )?(top|bottom) of your library$/.exec(w); if (m) return set('self_gy', { pos: m[1] }); }
  // "Put one of them into your hand, put one of them on the bottom of your library, and exile one of them" (Expressive
  // Iteration): N of the cards looked at that are left (`n`)
  { const m = /^put (one|two|three) of them on (?:the )?(bottom|top) of your library$/.exec(w); if (m && /\b(?:look at|reveal) the top\b/.test(at)) return set('rest', { n: num(m[1]), pos: m[2], order: null }); }
  // T284: "Put one of those cards into your hand, one on top of your library, and one on the bottom of your library" (Telling
  // Time): the data's pieces "one on top …" / "and one on the bottom …" are N of the cards looked at each (before: all of them on top)
  { const m = /^(?:and )?(one|two|three) on (?:the )?(bottom|top) of your library,?$/.exec(w); if (m && /\b(?:look at|reveal) the top\b/.test(at)) return set('rest', { n: num(m[1]), pos: m[2], order: null }); }
  // T2: "At the beginning of each player's draw step, that player puts the cards in their hand on the bottom of their library
  // in any order" (Teferi's Puzzle Box): the hand of the step's player (the active player), who orders them (401.4)
  // T326: "Whenever a spell or ability causes its controller to shuffle their library, that player puts a card from their hand on
  // top of their library" (Widespread Panic): the player who shuffled (the event's: effects.js thatSeat), who chooses the card
  if (/^that player puts (?:a|one) card from their hand on top of their library$/.test(w) && a && a.kind === 'triggered' && ((a.trigger && a.trigger.event) || '') === 'shuffles') return set('hand', { n: 1, who: 'that' });
  if (/^that player puts the cards in their hand on (?:the )?(?:bottom|top) of their library in any order$/.test(w) && a && a.kind === 'triggered' && STEP_EVENTS.test((a.trigger && a.trigger.event) || '')) return set('hand', { n: 'all', who: 'that' });
  // T2: "Look at the top card of target player's library. You may put that card on the bottom of that player's library" (Jace,
  // the Mind Sculptor): the card looked at, in the library it was looked at in (ctx.revealed; rd.theirs)
  { const m = /^(?:you )?(?:may )?put that card on (?:the )?(bottom|top) of that (?:player'?s )?library$/.exec(w); if (m && (/\blook at the top card of (?:target (?:player|opponent)|defending player)'?s library\b/.test(at) || /\bfateseal 1\b/.test(at)))   /* (T326 Coral Fighters: defending player's) */ return set('rest', { pos: m[1], theirs: true, n: 1, order: null }); }
  // ea806f (Deceiver of Form): "reveal the top card of your library. … You may put that card on the bottom of your library": the card
  // revealed, still in the library (ctx.revealed); the "may" is the effect's own gate
  if (/^(?:you )?(?:may )?put that card on (?:the )?bottom of your library$/.test(w) && /\breveal the top card of your library\b/.test(at)) return set('rest', { pos: 'bottom', n: 1, order: null });
  // T2: "For each attacking creature, its owner puts it on their choice of the top or bottom of their library" (Aetherspouts):
  // all of them (the filter is the data's), each owner choosing for each of theirs
  if (f.all && /^for each [a-z ]+?, its owner puts it on their choice of the top or bottom of their library$/.test(w)) w = 'its owner puts each on their choice of the top or bottom of their library';
  // T53: "(Then) [that player puts | they put] the exiled cards that weren't cast this way / not cast this way on the bottom
  // of that / their / your library in a random order" after an exile from the top of a library and a cast from among them
  // (Chaos Wand, Collected Conjuring, Dazzling Sphinx): the cards this ability exiled that are
  // still in exile (a card cast this way has left exile; form 'exiled' moves only those still there), each into its owner's
  // library (400.3); in a random order nobody chooses, so who "puts" them changes nothing
  if (EXILED_NOT_CAST.test(w) && sibling(a, e, 'exile') && sibling(a, e, 'play_from_zone')) return set('exiled', { pos: 'bottom', order: 'random' });
  // c5 (Lieutenant Nyota Uhura): "Target opponent exiles the top X cards of their library … You may cast an instant or sorcery spell from
  // among them … Then that player puts the rest on the bottom of their library in a random order.": "the rest" are those exiled
  // cards still in exile (as T53)
  if (/^(?:then )?that player puts the rest on the bottom of their library in a random order$/.test(w) && sibling(a, e, 'exile') && sibling(a, e, 'play_from_zone') && /\btarget opponent exiles the top \w+ cards of their library\b/.test(at)) return set('exiled', { pos: 'bottom', order: 'random' });
  // T69: "Exile any number of cards from your hand face down. … Then look at the exiled cards and put them on top of your library
  // in any order" (Scroll Rack): the cards this ability exiled (ctx.exiled), in the order their owner chooses (form 'exiled')
  if (/^put them on top of your library in any order$/.test(w) && sibling(a, e, 'exile') && /\bexile any number of cards from your hand face down\b[^]*\bthen look at the exiled cards and put them\b/.test(at)) return set('exiled', { pos: 'top', order: 'any' });
  // T56: "Put the rest / each other card exiled this way / the other cards exiled this way on the bottom of your library in a
  // random order" after an exile UNTIL a card (Jodah, Codie, Invasion of Alara) and a cast from among them, nothing looked at
  // or revealed: the rest are the cards this ability exiled still in exile (form 'exiled'); read before as 'rest' (cards still
  // in the library), so they stayed in exile and nothing was said. T301: also after "exile the top N cards of your library"
  // (Herald of Amity: the seven not cast stayed in exile)
  // (T196: "Put that card onto the battlefield and the rest on the bottom …" (Venture Forth): the data's own effect starts at
  // "the rest", the verb is the sentence's)
  // trip3 (The Day of the Doctor): "Exile cards from the top of your library until you exile a legendary card. You may play that card
  // for as long as this Saga remains on the battlefield. Put the rest of those exiled cards on the bottom …": the card it stopped on
  // stays in exile (exceptHit: ctx.untilHit), the others go to the bottom
  if (/^put the rest of those exiled cards on the bottom of your library in a random order$/.test(w) && sibling(a, e, 'exile') && sibling(a, e, 'play_from_zone') && /\bexile cards from the top of your library until you exile an? [a-z ]+ card\. you may play that card\b/.test(at) && !/\b(?:look at|reveals?|revealed)\b/.test(at))
    return set('exiled', { pos: 'bottom', order: 'random', exceptHit: true });
  if ((/^put (?:the rest|each other card exiled this way|the other cards exiled this way) on the bottom of your library in a random order$/.test(w)
       || (/^the rest on the bottom of your library in a random order$/.test(w) && /\. put (?:that card|those [a-z ]*cards) onto the battlefield and the rest on the bottom of your library in a random order\b/.test(at)))
      && sibling(a, e, 'exile') && sibling(a, e, 'play_from_zone') && /\bexile (?:cards from the top of your library until|the top [a-z]+ cards of your library\.)/.test(at) && !/\b(?:look at|reveals?|revealed)\b/.test(at))
    return set('exiled', { pos: 'bottom', order: 'random' });
  // T53: "Choose up to three target cards in graveyards. The owners of those cards shuffle them into their libraries" (Turn the
  // Earth, Those Old Scientists): targets in any graveyard, each shuffled into its owner's library
  if (e.zone_from === 'graveyard' && e.target && e.target.n_targets && /^(?:choose (?:up to )?\w+ target cards? in graveyards\. )?the owners? of (?:those|that|the) cards? shuffles? (?:them|it) into their librar(?:y|ies)$/.test(w))
    return set('graveyard', { n: e.target.n_targets, who: 'any', targeted: true, fromAny: true, pos: 'shuffle', upTo: !!e.target.up_to });
  // T138: "Target opponent reveals the top X cards of their library. You may put … from among them onto the battlefield under
  // your control. That player puts the rest on the bottom of their library in a random order." (Lonis, Cryptozoologist): the
  // cards revealed from THAT player's library still there (form 'rest', `lib` 'revealed': the library that holds them)
  if (/^(?:then )?that player puts the rest on the bottom of their library in a random order$/.test(w) && a && Array.isArray(a.effects)
      && a.effects.some(x => x && x !== e && x.op === 'reveal' && (() => { try { const r = require('./reveal').read(x, a, def); return r && r.form === 'top' && (r.whose === 'aim' || r.whose === 'that'); } catch (_) { return false; } })()))
    return set('rest', { pos: 'bottom', order: 'random', lib: 'revealed' });
  // T326 (Nascent Metamorph): "Then that player puts all cards revealed this way on the bottom of their library in a random order"
  // after "target opponent reveals cards … until they reveal …": every card that reveal showed still in that library (the found one too)
  if (/^(?:then )?(?:that player )?puts all cards revealed this way on the bottom of their library in a random order$/.test(w) && a && Array.isArray(a.effects)
      && a.effects.some(x => x && x !== e && x.op === 'reveal' && (() => { try { const r = require('./reveal').read(x, a, def); return r && r.form === 'until' && (r.whose === 'aim' || r.whose === 'that'); } catch (_) { return false; } })()))
    return set('rest', { pos: 'bottom', order: 'random', lib: 'revealed' });
  // T326 (Jace, Architect of Thought): "Put one pile into your hand and the other on the bottom of your library in any order" after
  // the piles (read/draw.js piles puts the chosen one in hand): the revealed cards still in the library, in the order you choose
  if (/^put one pile into your hand and the other on the bottom of your library in any order$/.test(w) && /\breveal the top \w+ cards of your library\. an opponent separates those cards into two piles\b/.test(at)) return set('rest', { pos: 'bottom', order: 'any' });
  // e2 (Teferi Akosa of Zhalfir): "shuffle target <kind> with mana value X or less into its owner's library, where X is the number
  // of creatures tapped this way": X an amount (rd.xAmt, effects.js xAmtOf sets g._runX; filter.js reads "mana value x or less")
  { const m = /^shuffle target [a-z ]+? with mana value x or less into its owner'?s library, where x is (the number of [a-z]+ tapped this way)$/.exec(w);
    if (m) { rd.xAmt = { kind: 'variable', formula: m[1] }; w = w.replace(/, where x is [^,]+$/, ''); } }
  if (/\bunless\b|\bfor each\b|\bat random\b|\bchosen\b|\bwhere x is\b|\bpiles?\b|\bnot cast\b|\bweren'?t cast\b|\bthat (?:player|opponent) puts\b|\beach opponent\b|\bexcept\b|\bshares?\b|\bmilled\b/.test(w)) return unread(w);
  // "Shuffle this creature and target creature with a stun counter on it into their owners' libraries" (Floodpits Drowner):
  // the data splits one clause in two; the second piece ("and target creature … into their owners' libraries") takes the
  // clause's place, and the first is only this permanent
  if (!rd.pos && /^target\b/.test(w) && /^and target\b/.test(own0(e))) { const p = posOf(at, e); if (p) Object.assign(rd, p); }
  if (f.or_self && !f.types && !f.sub && /^(?:put|shuffle) (?:this (?:creature|permanent|artifact|enchantment|land)|~)$/.test(own0(e))) rd.targeted = false;
  // "Each player shuffles their hand and graveyard into their library" (Time Reversal, Timetwister): the hand here, the
  // graveyard as its own piece below (`gy`); the data's second piece "and graveyard into their library" is part of this one
  if (/^and graveyard into (?:their|your) librar(?:y|ies)$/.test(own0(e))) return set('by', { by: 'hand_gy' });
  // T284: the same second piece filed with no words of its own (Echo of Eons): the piece with the words moved both zones
  if (!own0(e) && e.zone_from === 'graveyard' && /^(?:each player )?shuffles? (?:your|their) hands? and graveyards? into (?:your|their) librar(?:y|ies)\b/.test(w)) return set('by', { by: 'hand_gy' });
  // T2: "Shuffle your graveyard and hand into your library" (Trenzalore Clocktower): the data files it as two pieces, the
  // graveyard (with the words) and the hand (no words of its own): the first is the whole clause, the second is done by it
  if (/^shuffle your graveyard and hand into your library,?(?: then draw [a-z]+ cards?)?$/.test(w)) {
    if (!own0(e) && e.zone_from === 'hand') return set('by', { by: 'hand_gy' });
    return set('hand', { n: 'all', who: 'you', gy: true });
  }
  if (!rd.pos) return unread(w);
  // T2: this spell by its own name ("Shuffle Beacon of Immortality into its owner's library", "put Approach of the Second Sun
  // into its owner's library seventh from the top"): the spell itself as it finishes resolving (Game#cast reads rd.pos / nth)
  { const m = /^(?:put|shuffle) (.+?) (?:into|on the bottom of|on top of) its owner'?s library(?: (?:second|third|fourth|fifth|sixth|seventh) from the top)?$/.exec(w); if (m && isSpellDef(def) && selfName(m[1], def)) return set('self_spell'); }
  // T326 (Fblthp, the Lost: "When Fblthp becomes the target of a spell, shuffle Fblthp into its owner's library"): a permanent's own
  // trigger naming itself (its short name): this permanent, wherever it is (the data gives no object)
  { const m = /^shuffle (.+?) into its owner'?s library$/.exec(w); if (m && !isSpellDef(def) && selfTrigger(a) && !(e.target && e.target.object) && selfName(m[1], def, true)) return set('permanent', { anaphor: null, self: true }); }

  // (T53: "on the bottom of its owner's library" too: Spell Crumple, Sanguine Sacrament)
  // the rest of the cards looked at / revealed
  if (/\b(?:the rest|the others?|the other cards?|all other cards revealed this way|the revealed cards|those cards|the remaining cards|all the cards revealed this way|the cards revealed this way|the cards you revealed this way)\b/.test(w)   // (T326 Sanity Grinding: "the cards you revealed this way")
      || /^the rest$/.test(lc(f.text)) || (e.zone_from === 'library' && !f.types)
      || (/^(?:then )?put the revealed card on the bottom of your library$/.test(w) && sibling(a, e, 'reveal'))) {   // (trip3 Lost in the Woods: the one card revealed, still in the library)
    // T2: "Then shuffle the rest into your library" (Genesis Hydra): the cards left are still in the library: it is shuffled
    if (rd.pos === 'shuffle' && /^shuffle the rest(?: of the revealed cards)? into your library$/.test(w)) return set('rest', { order: null });   // (T326: "the rest of the revealed cards", Mass Polymorph)
    if (rd.pos !== 'bottom' && rd.pos !== 'top') return unread(w);
    if (/\bfrom your hand\b|\bgraveyard\b|\bexiled?\b/.test(w)) return unread(w);
    // T326 (Arcane Investigator, filed inside a d20 row): "Put one of them into your hand and the rest on the bottom …" as this
    // effect's own words with no step of its own for the hand part: those go to the hand first (rd.toHand), then the rest
    { const ow = lc(e.text).replace(/\.$/, '').trim(), th = /^put (one|two|three) of them into your hand and the rest\b/.exec(ow);
      // (a step of its own for the hand part beside it, Dig Through Time's draw: that step's, as before)
      if (th && !(a && listOf(a.effects, []).some(x => x && x !== e && x.op === 'draw' && /\binto your hand\b/.test(lc(x.text))))) return set('rest', { order: rd.order || null, toHand: num(th[1]) }); }
    return set('rest', { order: rd.order || (/\band the other\b|\bthe other on\b/.test(w) ? null : null) });
  }
  // this spell
  if (e.zone_from === 'stack' || /^shuffle (?:~|this (?:spell|card)|[a-z',\- ]+?) into its owner'?s library$/.test(w) && (f.or_self) && (e.zone_from === 'stack' || /\b(?:instant|sorcery)\b/.test([...((def && def.types) || [])].join(' ')))) {
    if (f.or_self) return set('self_spell');
    return unread(w);
  }
  // from a hand
  if (e.zone_from === 'hand' || /\bfrom (?:your|their) hands?\b|\b(?:shuffles?|put) (?:the cards from |all the cards in |the cards in )?(?:your|their) hands?\b|\bshuffle your hand\b/.test(w)) {
    const gy = /^(?:each player )?shuffles? (?:your|their) hands? and graveyards? into (?:your|their) librar(?:y|ies)\b/.test(w);
    // T326 (Sway of the Stars): "each player shuffles their hand, graveyard, and all permanents they own into their library"
    if (/^each player shuffles their hand, graveyard, and all permanents they own into their library$/.test(w)) return set('hand', { n: 'all', who: 'each', gy: true, perms: true, pos: 'shuffle' });
    if (/^each player shuffles all cards from their hand and all permanents they own into their library(?:, then draws that many cards)?$/.test(w) && /^each player shuffles all cards from their hand and all permanents they own into their library, then draws that many cards\./.test(lc(at).trim())) return set('hand', { n: 'all', who: 'each', perms: true, permsCount: true, pos: 'shuffle' });   // T326 (The Great Aurora)
    if (/\bgraveyard\b/.test(w) && !gy) return unread(w);
    if (gy) { const each = who === 'each_player' || /\beach player\b/.test(w + ' ' + at.slice(0, 40)); return set('hand', { n: 'all', who: each ? 'each' : 'you', gy: true }); }
    const each = who === 'each_player' || /\beach player\b/.test(w + ' ' + at.slice(0, 40));
    const m = /\b(?:puts?|shuffles?) (?!the\b)(\w+|any number of|x) cards? from (?:your|their) hand\b/.exec(w);   // (T326: "shuffle any number of cards from your hand into your library", Credit Voucher)   // ("target opponent puts a card from their hand": Chittering Rats)
    const all = !m && /\b(?:the cards from|all the cards in|the cards in|cards in) (?:your|their) hands?\b|\bshuffles? (?:your|their) hands?\b|\bput (?:your|their) hands?\b/.test(w);
    const n = all ? 'all' : m ? (m[1] === 'any number of' ? 'any' : m[1] === 'x' ? 'x' : num(m[1])) : (e.n && e.n.kind === 'fixed' ? e.n.value : null);
    if (n == null) return unread(w);
    // "target opponent / target player puts a card from their hand on top of their library" (Chimney Imp): that player's hand,
    // and that player chooses the card (effects.js tuck)
    const tgt = !each && /^target_(?:opponent|player)$/.test(who || '') && (/^(?:then )?target (?:opponent|player) puts\b/.test(w)
      // T2: "Exile all cards from target player's library, then that player shuffles their hand into their library" (Jace, the
      // Mind Sculptor's -12): "that player" is the ability's target player, never you
      || (/^(?:then )?that player (?:shuffles|puts)\b/.test(w) && /\btarget (?:player|opponent)\b/.test(at)));
    // (T2: "Target opponent reveals their hand. You choose a card from it. That player shuffles that card into their library",
    // Perish the Thought: you choose the card, from that player's hand)
    return set('hand', { n, who: each ? 'each' : tgt ? 'target' : 'you', chooser: tgt && /\byou choose\b/.test(lc(f.text)) ? 'you' : undefined });
  }
  // T326 (Endless Detour): "The owner of target spell, nonland permanent, or card in a graveyard puts it on their choice of the
  // top or bottom of their library": one target of three kinds; the graveyard card is the third choice (effects.js tuck gyCard,
  // a card in an opponent's graveyard when there is no spell and no permanent to aim at). The object is read whole here (ownQual).
  const m3 = /^the owner of target spell, (nonland permanent|creature),? or card in a graveyard puts it on their choice of the top or bottom of their library$/.exec(w);
  if (m3 && rd.pos === 'choice' && /^target spell, (?:nonland permanent|creature),? or card in a graveyard$/.test(lc(f.text)))
    return set('spell_or_permanent', { spellTypes: null, nonland: m3[1] === 'nonland permanent', permTypes: m3[1] === 'creature' ? ['creature'] : null, colours: null, chooser: 'owner', anaphor: null, self: false, gyCard: true, ownQual: true });
  // from a graveyard
  if (e.zone_from === 'graveyard' || /\bgraveyards?\b/.test(w)) {
    if (/\bhand\b/.test(w)) return unread(w);
    if (f.or_self && !f.types) return set('self_gy');
    // T2: "When this artifact is put into a graveyard from the battlefield, its owner shuffles it into their library" (Lembas):
    // "it" in a trigger on this object's own leaving is this card
    if (!(e.target && e.target.object) && selfTrigger(a) && /^its owner shuffles it into their library$/.test(w)) return set('self_gy');
    // T326: "When this creature is put into your graveyard from the battlefield, put it into your library third from the top"
    // (Enigma Sphinx): "it" is this card, in the graveyard (the data files the zone it comes from)
    if (a && a.trigger && a.trigger.event === 'dies' && selfTrigger(a) && /^(?:you may )?(?:put|shuffle) (?:it|him|her) (?:into|on the bottom of|on top of) (?:(?:its|his|her) owner'?s|your) library\b/.test(w)) return set('self_gy', { zone: 'graveyard' });
    const each = who === 'each_player' || /\beach player\b/.test(w);
    const pl = who === 'target_player' || /\btarget player\b/.test(w) ? 'player' : each ? 'each' : 'you';
    if (/\bfrom a graveyard\b|\bfrom an opponent'?s graveyard\b|\bfrom any graveyard\b/.test(w) && !rd.targeted) return unread(w);
    const all = f.all || /\b(?:shuffles? )?(?:your|their|his or her|its owner'?s) graveyards? into\b|\ball (?:the )?cards (?:from|in) (?:your|their) graveyard\b|\beach card in your graveyard\b/.test(w);
    const m = /\b(?:put|shuffle|shuffles) (?:up to )?(\w+|any number of) (?:other )?target\b/.exec(w) || /\b(?:put|shuffle|shuffles) (?:up to )?(\w+) [a-z ]*?cards? from\b/.exec(w);
    const n = all ? 'all' : (e.target && e.target.n_targets) || (m ? (m[1] === 'any number of' ? 'any' : num(m[1])) : null);
    if (n == null) return unread(w);
    return set('graveyard', { n, who: rd.targeted && pl === 'you' && !/\byour graveyard\b/.test(w) ? 'any' : pl, fromAny: rd.targeted && /\bfrom a graveyard\b/.test(w) });
  }
  // what was exiled
  // T2: "When God-Eternal Rhonas dies or is put into exile from the battlefield, you may put it into its owner's library third
  // from the top": the exiled half's "it" is this card, in exile (the dies half is form 'permanent')
  // (the dies half too: "it" in a trigger on this object dying / being exiled is the card in its new zone, which removal()
  // never finds on the battlefield: the God-Eternals did nothing, silently)
  { const ev = a && a.trigger && a.trigger.event;
    if ((ev === 'dies' || ev === 'exiled') && ((f.or_self && !f.types && !f.sub) || !(e.target && e.target.object)) && selfTrigger(a) && /^(?:you may )?(?:put|shuffle) (?:it|him|her) (?:into|on the bottom of|on top of) (?:(?:its|his|her) owner'?s|your) library\b/.test(w)) return set('self_gy', { zone: ev === 'dies' ? 'graveyard' : 'exile' }); }
  if (e.zone_from === 'exile' || /\bexiled\b/.test(w)) {
    if (/^(?:put|shuffle) (?:the exiled cards?|all cards exiled with (?:this|~)[a-z ]*?)(?: (?:on the bottom of|into) (?:your|its owner'?s|their owners?'?) librar(?:y|ies))?(?: in a random order)?$/.test(w)
      || /^(?:put|shuffle) (?:the exiled cards?|all cards exiled with [a-z ~]+?) (?:on the bottom|into)/.test(w)) return set('exiled');
    // T326: "the owner of each card exiled with this Saga puts that card on the bottom of their library" (Trial of a Time Lord)
    if (/^the owner of each card exiled with (?:this [a-z]+|~) puts that card on the bottom of their library$/.test(w)) return set('exiled');
    return unread(w);
  }
  // T2: a spell on the stack. "Choose up to one target creature spell or planeswalker spell. Its owner puts it on their choice
  // of the top or bottom of their library" (Subtlety); "Put target spell or nonland permanent into its owner's library second
  // from the top" (Commit): aimed as it is put on the stack (bounce's 'spell' forms); `spellTypes` the card types it may be
  { const m = /^(?:choose )?(up to one )?target ((?:[a-z]+ )?spell(?: or [a-z]+ spell)*)\.? its owner puts it on their choice of the top or bottom of their library$/.exec(w);
    if (m) { const ts = m[2].split(' or ').map(x => x.replace(/ ?spell$/, '')).filter(Boolean); if (ts.every(t => SPELL_TYPES.includes(t))) return set('spell', { spellTypes: ts.length ? ts : null, upTo: !!m[1] || rd.upTo, pos: 'choice', chooser: 'owner' }); } }
  if (/^put target spell or nonland permanent into its owner'?s library (?:second|third) from the top$/.test(w) && rd.pos === 'nth') return set('spell_or_permanent', { spellTypes: null, nonland: true });
  // T138: "The owner of target spell or nonland permanent / spell or creature puts it on their choice of the top or bottom of
  // their library" (Sudden Setback, Swat Away; the data may keep the target words only in the filter), "Choose target spell or
  // permanent that's red or green. Its owner puts it …" (Aether Gust): one target, a spell or a permanent of that kind
  // (`permTypes`, `colours`), the owner choosing top or bottom (spell side above; the permanent side removal()'s 'choice')
  { const tw = /^puts it on their choice of the top or bottom of their library$/.test(w) && /^target spell or (nonland permanent|creature)$/.test(lc(f.text)) ? lc(f.text) : null;
    const m = /^(?:the owner of target spell or (nonland permanent|creature) puts|choose target spell or permanent that'?s (red or green)\. its owner puts) it on their choice of the top or bottom of their library$/.exec(w) || (tw && [null, tw.slice('target spell or '.length), null]);
    if (m && rd.pos === 'choice') {
      const col = m[2] ? m[2].split(' or ').map(c => ({ red: 'R', green: 'G' })[c]) : null;
      return set('spell_or_permanent', { spellTypes: null, nonland: m[1] === 'nonland permanent', permTypes: m[1] === 'creature' ? ['creature'] : null, colours: col, chooser: 'owner', anaphor: null, self: false });
    }
  }
  // T198: "[they] shuffle another creature they own into their library" (This Is How It Ends' villainous choice, "they" the player
  // facing it): that player picks one creature they own on the battlefield (effects.js tuck 'they_own'); never a target
  if (/^(?:they )?shuffle another creature they own into their library$/.test(w) && (who === 'target_player' || who === 'target_opponent')) return set('they_own', { pos: 'shuffle', chooser: 'that', targeted: false, types: ['creature'] });
  // T326 (Gandalf the Grey): "Put Gandalf on top of its owner's library": the card itself by the first word of its name
  { const m = /^put (.+?) on top of its owner'?s library$/.exec(w); if (m && !isSpellDef(def) && !(e.target && e.target.object && e.target.object.types) && (selfName(m[1], def, true) || (def && m[1] === lc(def.name).split(' ')[0] && m[1].length >= 4))) return set('permanent', { anaphor: null, self: true, pos: 'top' }); }
  // T326 (The Raven's Warning III): "You may put a card you own from outside the game on top of your library": a Commander game has
  // no cards outside the game (as read/search_library.js 'outside'): never one (effects.js tuck 'outside')
  if (/^(?:you may )?put a card you own from outside the game on top of your library$/.test(w)) return set('outside', {});
  // c5c34c (Research): "Shuffle up to four cards you own from outside the game into your library": the same, none (effects.js tuck 'outside')
  if (/^shuffle up to (?:\w+) cards you own from outside the game into your library$/.test(w)) return set('outside', { outShuffle: true });
  // a permanent
  if (/\bspell\b/.test(w) || (f.types || []).includes('spell')) return unread(w);
  const anaphor = /^(?:then )?(?:you may )?(?:put|shuffle) (?:that creature|that land|that artifact|that permanent)\b/.test(w) ? 'that'
    : /^(?:then )?(?:you may )?(?:put|shuffle) (?:it|them)\b/.test(w) ? 'it' : null;
  rd.chooser = /\bowner (?:puts|shuffles)\b|\btheir choice\b|\bits owner'?s choice\b/.test(w) ? 'owner' : 'you';
  { const q = qualifierUnread(f); if (q) return unread('qualifier: ' + q); }
  // T38: "Then they shuffle each nonland permanent they control into its owner's library" after "Target opponent …" (Teferi,
  // Temporal Pilgrim): only that player's (runList ctx.tpNow, as read/destroy.js tpWhose), never every opponent's
  if (f.all && (who === 'target_player' || who === 'target_opponent') && /\b(?:they|that player|target (?:player|opponent)) controls?\b/.test(w)) rd.tpWhose = true;
  if (f.types || f.or_self || f.all || f.sub || f.controller || f.text || who === 'any' || anaphor
      || /\b(?:target|another target|up to|all|each|this|enchanted|equipped)\b/.test(w))
    return set('permanent', { anaphor, self: !!(f.or_self && !f.types && !f.sub) });
  return unread(w);
}

const EXILED_NOT_CAST = /^(?:(?:that player|they) puts? )?(?:put )?the exiled cards (?:that weren'?t|not) cast this way on the bottom of (?:that|their|your) library in a random order$/;
/** Does the ability hold another effect of this op (before this one)? */
const sibling = (a, e, op) => !!(a && Array.isArray(a.effects) && a.effects.some(x => x && x !== e && x.op === op));
const SPELL_TYPES = ['creature', 'planeswalker', 'instant', 'sorcery', 'artifact', 'enchantment', 'battle', 'noncreature'];
const STEP_EVENTS = /^(?:upkeep|draw_step|begin_combat|end_step|precombat_main|postcombat_main|end_combat)$/;
const isSpellDef = def => !!(def && def.types && typeof def.types.has === 'function' && (def.types.has('instant') || def.types.has('sorcery')));
/** Is this the card's own name (or "this spell" / "~")? Split and double-faced cards: either face's name. */
function selfName(n, def, short) {
  if (/^(?:~|this spell|this card)$/.test(n)) return true;
  const names = [def && def.name, def && def.frontName].filter(Boolean).flatMap(x => String(x).split(' // ')).map(x => lc(x));
  if (short) for (const x of names.slice()) names.push(x.split(',')[0].trim());   // (T326: a legend's short name, "Fblthp")
  return names.includes(n);
}
/** A trigger on this object's own zone change (subject or_self: dies, leaves, is put into a graveyard / exile). */
const selfTrigger = a => !!(a && a.kind === 'triggered' && a.trigger && a.trigger.subject && a.trigger.subject.or_self);

function walkAbility(a, def) {
  const map = assign(a, 'tuck', VERB);
  // T326: an effect with no words of its own takes the first unclaimed clause about a library, which may be the look before it
  // ("Look at the top X cards of your library, where X is … Put the rest on the bottom of your library in any order", Muzzio):
  // such an effect's clause is one that puts or shuffles cards, the first no other effect of the ability claimed
  const PUTS = /\b(?:put|puts|shuffle|shuffles|place|places)\b/;
  const taken = new Set([...map.values()].map(x => x.clause));
  for (const [e, x] of map) if (!x.own && x.clause && !PUTS.test(x.clause)) {
    const c = require('./clauses').clausesOf(a.text, VERB).find(c => PUTS.test(c) && !taken.has(c));
    if (c) { taken.add(c); x.clause = c; }
  }
  for (const [e, { clause }] of map) read(e, a, def, clause);
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
}


// What filter.js cannot read in a filter's free text (interpretText leaves words it does not know; those that are not
// subtypes make F.matches skip): the reading marks such a filter unread instead of letting it fail at the table.
let SUBS = null;
function qualifierUnread(f, words) {
  if (!f || !f.text) return null;
  const F = require('../filter');
  const t = F.interpretText(f.text);
  SUBS = SUBS || new Set(require('../subtypes.json'));
  const bad = (t.words || []).filter(w => !SUBS.has(w) && !SUBS.has(w.replace(/s$/, '')) && !SUBS.has(w.replace(/es$/, '')));
  return bad.length ? f.text : null;
}

// c5 (Void Stalker): "Put this creature and target creature on top of their owners' libraries, then those players shuffle their
// libraries": both go into their owners' libraries shuffled (the top, then a shuffle, is the same); the shuffle sentence restates it
const VOID_STALKER = /^\{[^}]+\}(?:\{[^}]+\})*, \{t\}: put this creature and target creature on top of their owners'? libraries, then those players shuffle their libraries\.?$/;
const CLASH = /^choose target nonland permanent\. its owner may put it on the top of their library\. if they do, ~ deals (\d+) damage to them\. if they didn't put the card on top of their library, they put it on the bottom\.?$/;
function read(e, a, def, cl) {
  const vs = a && VOID_STALKER.test(lc(a.text || '').trim());
  if (vs && /^then those players shuffle their libraries\.?$/.test(lc(e && e.text).trim())) { const r = { key: 'by:tuck', own: lc(e.text), words: lc(e.text), form: 'by', by: 'tuck' }; e.rd = r; return r; }
  if (/^put this creature into its owner'?s graveyard instead of onto the battlefield\.?$/.test(lc(e && e.text).trim()) && def && require('./replacement').gyExileEnter(def)) { const r = { key: 'by:gy_exile_enter', own: lc(e.text), words: lc(e.text), form: 'by', by: 'replacement' }; e.rd = r; return r; }   // e3 (Frankenstein's Monster): Game#move
  const rd = read0(e, a, def, cl);
  // a340 game 13 (Clash of Elements): "Choose target nonland permanent. Its owner may put it on the top of their library. If they do,
  // ~ deals 2 damage to them. If they didn't put the card on top of their library, they put it on the bottom.": the owner's choice of
  // the top (hurt) or the bottom; the two branches after it are this tuck's (effects.js skipNext 2)
  if (rd && rd.form === 'permanent' && /^its owner may put it on the top of their library$/.test(rd.own)) {
    const m = CLASH.exec(lc(a && a.text).replace(lc(def && def.name || '~'), '~').trim());
    if (m) { rd.pos = 'choice'; rd.may = false; rd.topHurt = +m[1]; rd.skipN = 2; }
  }
  if (vs && rd && rd.form === 'permanent' && (rd.pos === 'top' || rd.pos === 'shuffle')) { rd.pos = 'shuffle'; rd.andSrc = true; }
  return rd;
}
module.exports = { qualifierUnread, parse, read, VERB };
