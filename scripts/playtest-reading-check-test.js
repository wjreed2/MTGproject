#!/usr/bin/env node
'use strict';
// The reading check's own test (scripts/playtest-reading-check.js), P42: the wordings it used to flag wrongly, and the
// rules the P42 audit added (each from a kind of misreading the hand audit found). Synthetic card data, no database.
const R = require('./playtest-reading-check');

let passed = 0, failed = 0;
const check = (name, ok, info) => { if (ok) passed++; else { failed++; console.log('FAIL ' + name + (info !== undefined ? ' ' + JSON.stringify(info) : '')); } };
const face = (abilities, extra) => Object.assign({ face_name: 'Test Card', keywords: [], abilities, restrictions: [], costs: { additional: [], alternative: [] } }, extra);
const run = (abilities, oracle, extra) => R.checkFace(face(abilities, extra), oracle, []);
const codes = (abilities, oracle, extra) => run(abilities, oracle, extra).wrong.map(w => w.code).sort().join(',');
const nf = (abilities, oracle, extra) => run(abilities, oracle, extra).nofield.map(w => w.code).filter(c => c !== 'optional' && c !== 'filter_text').sort().join(',');
const ab = (text, effects, kind, more) => Object.assign({ kind: kind || 'static', text, effects }, more);

console.log('reading check: wordings it used to flag wrongly');
{
  // a granted ability: its words are the nested effect's (Acidic Sliver, Armor Sliver)
  const G = 'All Slivers have "{2}, Sacrifice this permanent: This permanent deals 2 damage to any target."';
  const grant = (sub, more) => [ab(G, [Object.assign({ op: 'grant_ability', target: { who: 'any', object: { sub: ['Sliver'], all: true } }, duration: 'while_condition', sub, text: '{2}, Sacrifice this permanent: This permanent deals 2 damage to any target.' }, more)])];
  check('a grant whose nested effect targets is not target_lost', codes(grant([{ op: 'damage', n: { kind: 'fixed', value: 2 }, target: { who: 'any', n_targets: 1 } }]), G) === '');
  check('a grant whose nested effect targets nothing still is', codes(grant([{ op: 'damage', n: { kind: 'fixed', value: 2 }, target: { who: 'any', object: { all: true } } }]), G) === 'target_lost');
  const A = 'All Sliver creatures have "{2}: This creature gets +0/+1 until end of turn."';
  const ag = d => [ab(A, [{ op: 'grant_ability', target: { who: 'any', object: { sub: ['Sliver'], all: true } }, duration: 'while_condition', sub: [{ op: 'pump', pump: { p: 0, t: 1 }, duration: d, target: { who: 'you', object: { or_self: true } } }], text: '{2}: This creature gets +0/+1 until end of turn.' }])];
  check('a grant lasting while the source is there, its nested pump until end of turn: no duration flag', codes(ag('eot'), A) === '');
  check('the nested pump with the wrong duration still is flagged', codes(ag('permanent'), A) === 'duration');

  // a target inside an amount: no field holds it
  const J = "Add {R} for each card in target opponent's hand.";
  const jw = [ab(J, [{ op: 'add_mana', mana: 'R', n: { kind: 'count', of: { zone: 'hand', controller: 'opp' } }, target: { who: 'you' }, text: J }])];
  check('"for each card in target opponent\'s hand" is no field (target_in_amount), not target_lost', codes(jw, J) === '' && nf(jw, J) === 'target_in_amount');

  // two objects in one effect: a source and a victim
  const B = 'Target creature you control deals damage equal to its power to another target creature.';
  const bw = [ab(B, [{ op: 'damage', n: { kind: 'variable', formula: 'its power' }, target: { who: 'any', n_targets: 2, object: { types: ['creature'] } }, text: B }])];
  check('a bite (two objects, one filter) is no field (two_objects), not controller', codes(bw, B) === '' && nf(bw, B) === 'two_objects');
  const F = 'Target creature you control fights up to one target creature you don\'t control.';
  check('"fights up to one target": two counts, one field: no field, not targets_count', codes([ab(F, [{ op: 'fight', target: { who: 'any', n_targets: 2, object: { types: ['creature'] } }, text: F }])], F) === '');
  // one object: still checked
  const C = 'Copy target instant or sorcery spell you control.';
  check('"copy target spell you control" is one object: its controller is still checked', codes([ab(C, [{ op: 'copy_spell', target: { who: 'any', n_targets: 1, object: { types: ['instant', 'sorcery'] } }, text: C }])], C) === 'controller');
  check('...and who "you" on an object filter holds "you control" (as every Equip does)', codes([ab(C, [{ op: 'copy_spell', target: { who: 'you', n_targets: 1, object: { types: ['instant', 'sorcery'] } }, text: C }])], C) === '');
  const P = "Pack Rat's power and toughness are each equal to the number of Rats you control.";
  check('"the number of Rats you control" counts things, it does not choose them', codes([ab(P, [{ op: 'set_pt', n: { kind: 'count', of: { sub: ['Rat'], controller: 'you' } }, target: { who: 'you', object: { or_self: true } }, text: P }])], P, { face_name: 'Pack Rat' }) === '');

  // a target chosen aside, a player who decides
  const H = 'Choose target creature you control. Each other creature you control becomes a copy of it until end of turn.';
  const hw = [ab(H, [{ op: 'clone', target: { who: 'you', object: { types: ['creature'], controller: 'you', all: true } }, duration: 'eot', text: H }])];
  check('"Choose target creature ..., each other creature becomes a copy" is no field (target_aside)', codes(hw, H) === '' && nf(hw, H) === 'target_aside');
  const T = 'Target opponent may have you draw a card.';
  check('"target opponent may have you draw" is no field (target_aside)', codes([ab(T, [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: T }])], T) === '');
  // an effect that should target and does not: still target_lost
  const D = 'Destroy target creature.';
  check('a plain lost target is still target_lost', codes([ab(D, [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], all: true } }, text: D }])], D) === 'target_lost');

  // "each player on your team" is "you" outside team games
  const Z = 'Each player on your team may discard a card.';
  check('"each player on your team" is not who each_player', codes([ab(Z, [{ op: 'discard', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: Z }])], Z) === '');

  // amounts: "for each" said before the verb, in the data's formula, or a keyword's reminder
  const W1 = 'Whenever Worf attacks, for each attacking non-Faerie creature, create a tapped and attacking 1/1 blue Faerie creature token with flying.';
  check('"for each ..., create a token" (for each in the ability\'s words) is not an amount flag', codes([ab(W1, [{ op: 'create_token', n: { kind: 'count', of: { types: ['creature'] } }, token: { name: 'Faerie' }, text: 'create a tapped and attacking 1/1 blue Faerie creature token with flying' }], 'triggered', { trigger: { event: 'attack' } })], W1, { face_name: 'Worf' }) === '');
  const W2 = 'Create a 2/2 green Wolf creature token.';
  check('"create a" with a variable count is still an amount flag', codes([ab(W2, [{ op: 'create_token', n: { kind: 'variable', formula: 'a 2/2 green Wolf' }, token: { name: 'Wolf' }, text: W2 }])], W2) === 'amount');

  // durations that are not the effect's
  const L = 'Players can\'t search libraries. Any player may pay {2} for that player to ignore this effect until end of turn.';
  check('a payment\'s "until end of turn" is not the restriction\'s duration', codes([ab(L, [{ op: 'restriction', restriction_kind: 'cant_search', target: { who: 'each_player' }, duration: 'while_condition', text: L }])], L) === '');
  const TM = 'Until your next turn, whenever a creature attacks you, it gets -2/-0 until end of turn.';
  check('"until your next turn, whenever ..., it gets -2/-0 until end of turn": eot is the pump\'s own', codes([ab(TM, [{ op: 'pump', pump: { p: -2, t: 0 }, duration: 'eot', target: { who: 'any', object: { types: ['creature'] } }, text: TM }])], TM) === '');

  // modes: "choose any number instead" after kicker has no field
  const I = 'Choose one. If this spell was kicked, choose any number instead.\n• Draw a card.\n• You gain 2 life.';
  const iw = [ab(I, [{ op: 'modal', text: I, modes: { choose: 1, options: [[{ op: 'draw', text: 'Draw a card.' }], [{ op: 'gain_life', n: { kind: 'fixed', value: 2 }, text: 'You gain 2 life.' }]] } }])];
  check('"if kicked, choose any number instead" is no field (modes_instead), not modes_choose', codes(iw, I) === '' && nf(iw, I) === 'modes_instead');

  // sentences said another way
  const U = 'Enchanted creature gets +3/+3 and has reach and vigilance.';
  check('a keyword list in another order is the same sentence', codes([ab('Enchanted creature gets +3/+3 and has vigilance and reach.', [{ op: 'pump', pump: { p: 3, t: 3 } }])], U) === '');
  check('an additional cost the data keeps without "As an additional cost to cast this spell,"', codes([ab('Draw two cards.', [{ op: 'draw', n: { kind: 'fixed', value: 2 }, text: 'Draw two cards.' }])], 'As an additional cost to cast this spell, sacrifice a creature.\nDraw two cards.', { costs: { additional: [{ kind: 'sacrifice', text: 'sacrifice a creature' }], alternative: [] } }) === '');
  check('"this card" and "this creature" are the same words', codes([ab('Exile this creature from your hand: Add {G}.', [{ op: 'add_mana', mana: 'G' }], 'mana')], 'Exile this card from your hand: Add {G}.') === '');
  check('a period inside a name does not end a sentence', codes([ab('When this creature enters, draw a card.', [{ op: 'draw', n: { kind: 'fixed', value: 1 }, text: 'draw a card' }])], 'When U.S.S. Test enters, draw a card.', { face_name: 'U.S.S. Test' }) === '');
  check('reminder text over several lines is not a sentence to quote', codes([ab('I — Draw a card.', [{ op: 'draw', n: { kind: 'fixed', value: 1 } }], 'triggered', { trigger: { event: 'saga_chapter' } })], '(As this Saga enters and after your draw\nstep, add a lore counter.\nSacrifice after III.)\nI — Draw a card.') === '');
  check('a sentence of joined clauses the data quotes clause by clause', codes([ab('x', [{ op: 'x', text: 'This creature attacks each combat if able' }]) ], 'This creature attacks each combat if able and can\'t attack its owner.', { restrictions: [{ kind: 'cant_attack', text: 'can\'t attack its owner' }] }) === '');
  check('"as long as" and "if" for a standing condition', codes([ab('This creature has hexproof if it hasn\'t dealt damage yet.', [{ op: 'grant_keyword', keyword: 'Hexproof', duration: 'while_condition' }])], 'This creature has hexproof as long as it hasn\'t dealt damage yet.') === '');
  check('an ability word before the trigger is not part of the sentence', codes([ab('When this creature enters, draw a card.', [{ op: 'draw', n: { kind: 'fixed', value: 1 } }], 'triggered', { trigger: { event: 'etb' } })], 'Cone of Cold — When this creature enters, draw a card.') === '');
  check('a cost condition is quoted with its cost', codes([ab('Destroy all enchantments.', [{ op: 'destroy', target: { who: 'any', object: { types: ['enchantment'], all: true } } }])], "If you've cast another white spell this turn, you may cast this spell without paying its mana cost.\nDestroy all enchantments.", { costs: { additional: [], alternative: [{ name: 'free_condition', condition: { text: "If you've cast another white spell this turn" }, text: 'you may cast this spell without paying its mana cost' }] } }) === '');
}

console.log('reading check: rules from the P42 audit');
{
  // a keyword the card only names
  const M = 'When this creature enters, search your library for a creature card with deathtouch, hexproof, reach, or trample and reveal it.';
  const mw = [ab(M, [{ op: 'search_library', text: M }], 'triggered', { trigger: { event: 'etb' } })];
  check('keyword_unprinted: Reach listed, only named in a sentence (Mwonvuli Beast Tracker)', codes(mw, M, { keywords: [{ name: 'Reach' }] }) === 'keyword_unprinted');
  check('a printed keyword line is not', codes(mw, 'Reach\n' + M, { keywords: [{ name: 'Reach' }] }) === '');
  check('a keyword action the data lists (Treasure, Mill) is not', codes(mw, M, { keywords: [{ name: 'Mill' }] }) === '');

  // the effect type
  const S = 'Look at the top five cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order.';
  check('effect_type: "put two of them into your hand" filed as draw (Stock Up)', codes([ab(S, [{ op: 'look_at', n: { kind: 'fixed', value: 5 } }, { op: 'draw', n: { kind: 'fixed', value: 2 } }])], S) === 'effect_type');
  check('a draw the words say is not', codes([ab('Draw two cards.', [{ op: 'draw', n: { kind: 'fixed', value: 2 } }])], 'Draw two cards.') === '');
  const PE = "Put target face-up exiled card into its owner's graveyard.";
  check('effect_type: destroy for words that never destroy (Pull from Eternity)', codes([ab(PE, [{ op: 'destroy', target: { who: 'any', n_targets: 1, object: { zone: 'exile' } } }])], PE) === 'effect_type');
  const CH = 'Channel — {1}{G}, Discard this card: Destroy target artifact. This ability costs {1} less to activate for each legendary creature you control.';
  // rf1: "This ability costs {N} less ..." that read/activated.js cutOf reads is the ability's own cost (Game#abilityCost): not flagged
  check('rf1: an ability\'s own cost reduction read as its cost (Boseiju) is not effect_type', !codes([ab(CH, [{ op: 'destroy', target: { who: 'any', n_targets: 1, object: { types: ['artifact'] } } }, { op: 'cost_reduction', n: { kind: 'count', of: {} } }], 'activated')], CH).includes('effect_type'));
  const KJ = '{4}{B}: Each opponent loses 2 life and you gain 2 life. This ability costs {4}{B} less to activate if you\'ve drawn three or more cards this turn.';
  check('rf1 / T326: "{4}{B} less … if …" read by cutOf (generic and coloured symbols, Game#activatable; scripts/sim-part-t326-test.js) is not effect_type (Kami of Jealous Thirst)', !codes([ab(KJ, [{ op: 'drain', n: { kind: 'fixed', value: 2 }, target: { who: 'each_opponent' } }, { op: 'cost_reduction', text: 'This ability costs {4}{B} less to activate if you\'ve drawn three or more cards this turn.' }], 'activated')], KJ).includes('effect_type'));
  const KBX = '{4}{B}: Each opponent loses 2 life and you gain 2 life. This ability costs {B} less to activate.';
  check('rf1: a cut cutOf cannot read ("{B} less") is still effect_type (no generic part)', codes([ab(KBX, [{ op: 'drain', n: { kind: 'fixed', value: 2 }, target: { who: 'each_opponent' } }, { op: 'cost_reduction', text: 'This ability costs {B} less to activate.' }], 'activated')], KBX).includes('effect_type'));
  const AN = 'Look at the top two cards of your library. Put one of them into your hand and the other into your graveyard.';
  check('rf1: "put one of them into your hand" read by read/draw.js as cards moved (to_hand) is not effect_type (Anticipate-like)', codes([ab(AN, [{ op: 'look_at', n: { kind: 'fixed', value: 2 }, text: 'Look at the top two cards of your library.' }, { op: 'draw', n: { kind: 'fixed', value: 1 }, text: 'Put one of them into your hand' }], 'spell')], AN) === '');
  const GG = 'Whenever this creature attacks, defending player reveals the top card of their library. If it\'s a land card, that player puts it into their hand.';
  check('rf1 / T326: "that player puts it into their hand" is not effect_type: the card to its owner\'s hand, read/draw.js to_hand toOwner (Goblin Guide; scripts/sim-part-t326-test.js)', !codes([ab(GG, [{ op: 'reveal', target: { who: 'each_opponent' }, text: 'defending player reveals the top card of their library' }, { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent' }, text: 'that player puts it into their hand' }], 'triggered', { trigger: { event: 'attack' } })], GG).split(',').includes('effect_type'));
  const PR = 'Creatures can\'t attack you unless their controller pays {2} for each creature they control that\'s attacking you.';
  check('an attack tax ("pays {2}") filed as cost_increase is not', codes([ab(PR, [{ op: 'cost_increase', n: { kind: 'fixed', value: 2 } }])], PR) === '');

  // the trigger event
  const HG = 'Whenever a player plays a land, that player draws a card.';
  // t14: read/trigger_landfall.js reads "plays a land" as `played` (only a land played fires it): not flagged when it reads
  // the head; a head it cannot read still is
  check('t14: "plays a land" filed as landfall, read as played by the landfall reader (Horn of Greed)', !codes([ab(HG, [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'controller' } }], 'triggered', { trigger: { event: 'landfall' } })], HG).split(',').includes('trigger_event'));
  const HG2 = 'Whenever a player plays a land from exile, that player draws a card.';
  check('t14: "plays a land" filed as landfall, a head the reader cannot read', codes([ab(HG2, [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'controller' } }], 'triggered', { trigger: { event: 'landfall' } })], HG2).split(',').includes('trigger_event'));
  const IM = 'Whenever a creature you control connives, put a +1/+1 counter on each Villain you control.';
  // T227: a connives head the data files as draw is heard as the connives event (read/trigger_connives.js): no flag; a connives
  // head that reader does not read still flags
  check('trigger_event: "connives" filed as draw, read by the connives reader (Iron Monger): no flag', codes([ab(IM, [{ op: 'put_counter', n: { kind: 'fixed', value: 1 } }], 'triggered', { trigger: { event: 'draw' } })], IM) === '');
  { const OC = 'Whenever a creature an opponent controls connives, you gain 1 life.';
    check('trigger_event: an unread "connives" head filed as draw still flags', codes([ab(OC, [{ op: 'gain_life', n: { kind: 'fixed', value: 1 } }], 'triggered', { trigger: { event: 'draw' } })], OC) === 'trigger_event'); }
  const ML = "Untap all creatures you control during each other player's untap step.";
  // t14: read/untap.js reads "untap all ... you control during each other player's untap step" as a static (form 'step'):
  // not flagged; a subject it cannot read (Ivorytusk Fortress's "with a +1/+1 counter on it") still is
  check('t14: an untap-step static filed as a trigger, read by the untap reader (Murkfiend Liege)', codes([ab(ML, [{ op: 'untap', target: { who: 'you', object: { types: ['creature'], controller: 'you' } } }], 'triggered', { trigger: { event: 'turn_begins' } })], ML) === '');
  const IF = "Untap each creature you control with a +1/+1 counter on it during each other player's untap step.";
  check('t14: an untap-step static filed as a trigger, a subject the reader cannot read (Ivorytusk Fortress)', codes([ab(IF, [{ op: 'untap', target: { who: 'you', object: { types: ['creature'], controller: 'you' } } }], 'triggered', { trigger: { event: 'turn_begins' } })], IF) === 'trigger_event');
  check('a Case\'s "To solve" is not', codes([ab('To solve — You control seven or more lands.', [{ op: 'change_type', text: 'this Case becomes solved' }], 'triggered', { trigger: { event: 'end_step' } })], 'To solve — You control seven or more lands.') === '');

  // a target the words never name
  const SH = 'Whenever an opponent draws a card, they lose 2 life.';
  // rf1: the event's player ("they", "that player", "defending player") in a triggered ability is not a target, and the engine
  // never targets it (scripts/sim-part-event_player-test.js): not flagged; the same words outside a trigger, beside "each
  // opponent", or a chosen player still are
  check('rf1: "they lose 2 life" in a trigger is the event\'s player, not an invented target (Sheoldred)', codes([ab(SH, [{ op: 'lose_life', n: { kind: 'fixed', value: 2 }, target: { who: 'target_opponent', n_targets: 1 } }], 'triggered', { trigger: { event: 'draw' } })], SH) === '');
  // t14: "that player's library, then exile it" (one earlier effect names the event's player): the same player, not flagged;
  // "their library" with no earlier effect naming the player (Kotis) still is. "An opponent gains control of it": chosen as it
  // resolves (read/gain_control.js give / chosen_opp), not flagged (scripts/fixtures/parts/who-t14.json)
  const EK = "Whenever a Vehicle you control deals combat damage to a player, look at the top card of that player's library, then exile it face down.";
  check('t14: "that player\'s library, then exile it" follows the event\'s player (Edward Kenway)', codes([ab(EK, [{ op: 'look_at', n: { kind: 'fixed', value: 1 }, target: { who: 'target_player' }, text: "look at the top card of that player's library" }, { op: 'exile', target: { who: 'target_player' }, text: 'then exile it face down' }], 'triggered', { trigger: { event: 'deal_combat_damage' } })], EK) === '');
  const KO = 'Whenever Kotis deals combat damage to a player, exile the top X cards of their library.';
  // T237: "their library" after a head that names one player ("deals combat damage to a player") is that player: not flagged.
  // Played by scripts/sim-part-t237-test.js (three seats: the damaged player's library only). A head naming several players
  // ("one or more players") still is.
  check('T237: "their library" after "deals combat damage to a player" is the event\'s player (Kotis)', codes([ab(KO, [{ op: 'exile', target: { who: 'target_opponent' }, text: 'exile the top X cards of their library' }], 'triggered', { trigger: { event: 'deal_combat_damage' } })], KO) === '');
  const KO2 = 'Whenever one or more creatures you control deal combat damage to one or more players, exile the top X cards of their library.';
  check('T237: "their library" after "one or more players" is still flagged', codes([ab(KO2, [{ op: 'exile', target: { who: 'target_opponent' }, text: 'exile the top X cards of their library' }], 'triggered', { trigger: { event: 'deal_combat_damage' } })], KO2) === 'target_invented');
  const KB = 'Whenever this creature attacks, defending player sacrifices an artifact of their choice.';
  check('rf1: "defending player sacrifices" in an attack trigger is not (Kibo)', codes([ab(KB, [{ op: 'sacrifice_forced', target: { who: 'target_player' }, text: 'defending player sacrifices an artifact of their choice' }], 'triggered', { trigger: { event: 'attack' } })], KB) === '');
  const SS = 'Whenever this creature deals combat damage to a player, that player discards a card.';
  check('rf1: "that player discards" in a combat damage trigger is not (Specter)', codes([ab(SS, [{ op: 'discard', n: { kind: 'fixed', value: 1 }, target: { who: 'target_player' } }], 'triggered', { trigger: { event: 'deal_combat_damage' } })], SS) === '');
  const BR = 'At the beginning of your end step, you may sacrifice a creature. If you do, each opponent may sacrifice a creature. For each opponent who doesn\'t, that player loses 2 life.';
  check('rf1: "that player" after "each opponent" is still flagged (Braids, Arisen Nightmare)', codes([ab(BR, [{ op: 'lose_life', n: { kind: 'fixed', value: 2 }, target: { who: 'target_opponent' }, text: 'that player loses 2 life' }], 'triggered', { trigger: { event: 'end_step' } })], BR) === 'target_invented');
  const AH = 'When this creature enters, an opponent gains control of it.';
  // t14: read/gain_control.js reads "an opponent gains control of it" (give, chosen_opp): chosen as it resolves, not flagged
  check('t14: "an opponent gains control of it" is chosen, not an invented target (Akroan Horse)', codes([ab(AH, [{ op: 'gain_control', target: { who: 'target_opponent' }, text: 'an opponent gains control of it' }], 'triggered', { trigger: { event: 'etb' } })], AH) === '');
  const BM = 'If the {1}{B} cost was paid, an opponent draws a card.';
  // T174: read/draw.js reads "an opponent draws a card" as who 'chosen_opponent': effects.js picks the opponent as it resolves
  // (pilot.chooseNamedOpp; the person is asked), never a target, so a hexproof opponent can be chosen. Proven in play:
  // scripts/sim-part-t174-test.js (Baleful Mastery: three seats, the chosen opponent draws, the other does not; the person picks).
  check('t174: "an opponent draws a card" is chosen as it resolves, not an invented target (Baleful Mastery)', codes([ab(BM, [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent' }, text: 'an opponent draws a card' }], 'spell')], BM) === '');
  const VC = '{T}: A player of your choice adds {C}.';
  check('rf1: an activated ability is still flagged (Victory Chimes)', codes([ab(VC, [{ op: 'add_mana', target: { who: 'target_player' } }], 'activated')], VC) === 'target_invented');
  // t34: with its mana read (rd.to 'chosen'), the player of your choice is chosen, not an invented target
  check('t34: "a player of your choice adds {C}" read is not an invented target (Victory Chimes)', codes([ab(VC, [{ op: 'add_mana', mana: '{C}', target: { who: 'target_player' }, text: 'A player of your choice adds {C}.' }], 'activated')], VC) === '');
  const MS = 'Whenever a creature an opponent controls dies, that player loses 1 life.';
  check('rf1: the same words in a static ability are still flagged', codes([ab(MS, [{ op: 'lose_life', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent' } }], 'static')], MS) === 'target_invented');
  check('a player the words do target is not', codes([ab('Target opponent loses 2 life.', [{ op: 'lose_life', n: { kind: 'fixed', value: 2 }, target: { who: 'target_opponent', n_targets: 1 }, text: 'Target opponent loses 2 life.' }])], 'Target opponent loses 2 life.') === '');
  check('a target inside a granted ability\'s quotes counts as named', codes([ab('Creatures you control have "{T}: Target opponent loses 1 life."', [{ op: 'grant_ability', sub: [{ op: 'lose_life', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent', n_targets: 1 } }], text: '{T}: Target opponent loses 1 life.' }])], 'Creatures you control have "{T}: Target opponent loses 1 life."') === '');

  // half a trigger
  const TG = 'Whenever this creature attacks or becomes the target of a spell an opponent controls, draw a card.';
  check('trigger_half: "attacks or becomes the target" with one trigger (Tectonic Giant)', codes([ab(TG, [{ op: 'draw', n: { kind: 'fixed', value: 1 } }], 'triggered', { trigger: { event: 'attack' } })], TG) === 'trigger_half');
  check('two triggers for the two events are not', codes([ab(TG, [{ op: 'draw', n: { kind: 'fixed', value: 1 } }], 'triggered', { trigger: { event: 'attack' } }), ab(TG, [{ op: 'draw', n: { kind: 'fixed', value: 1 } }], 'triggered', { trigger: { event: 'becomes_target' } })], TG) === '');

  // t14: a granted ability's verb is inside the quotes the check strips (Harmonic Sliver): not flagged
  const HS = 'All Slivers have "When this permanent enters, destroy target artifact or enchantment."';
  check('t14: a granted destroy in quotes is not effect_type (Harmonic Sliver)', codes([ab(HS, [{ op: 'grant_ability', target: { who: 'any', object: { sub: ['Sliver'], all: true } }, granted: { kind: 'triggered', event: 'etb' }, sub: [{ op: 'destroy', target: { who: 'any', n_targets: 1, object: { types: ['artifact', 'enchantment'] } } }] }], 'static')], HS) === '');
  // t14: a damage replacement read by read/damage.js as a mod: its target_opponent is never used (Fiendish Duo)
  const FD = 'If a source would deal damage to an opponent, it deals double that damage to that player instead.';
  check('t14: a damage replacement read as a mod is not an invented target (Fiendish Duo)', codes([ab(FD, [{ op: 'damage', n: { kind: 'variable', formula: 'double that damage' }, target: { who: 'target_opponent', n_targets: 1 } }], 'replacement')], FD) === '');
  // t14: "to the chosen player" with "As this creature enters, choose a player" on the card (Stuffy Doll): read as the chosen
  // player, not flagged; the same words with no choice on the card still are
  const SD = 'Whenever this creature is dealt damage, it deals that much damage to the chosen player.';
  const sd = [ab(SD, [{ op: 'damage', n: { kind: 'variable', formula: 'that much damage' }, target: { who: 'target_player', n_targets: 1 }, text: 'it deals that much damage to the chosen player' }], 'triggered', { trigger: { event: 'dealt_damage' } })];
  check('t14: damage to the chosen player of an "as this enters, choose a player" card (Stuffy Doll)', !codes(sd, 'As this creature enters, choose a player.\n' + SD).split(',').includes('target_invented'));
  check('t14: …still flagged with no choice on the card', codes(sd, SD) === 'target_invented');
  // half an effect
  const IN = '{1}: This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until end of turn.';
  // t14: a set_pt alone, read whole by read/change_type.js in its "becomes" sentence (types, subtypes, keywords): not flagged
  check('t14: "becomes a ... creature" filed as a set_pt alone, read whole by the change_type reader (Inkmoth Nexus)', codes([ab(IN, [{ op: 'set_pt', pump: { p: 1, t: 1 }, duration: 'eot' }], 'activated')], IN) === '');
  const AS = 'Enchanted creature gets +1/+1, has menace, and is a Symbiote in addition to its other types.';
  // T202: an Aura's / Equipment's host sentence ending "and is a <Subtype> in addition to its other types" with that clause lost is
  // added back as its own change_type (cards.js, read/change_type.js lostAddition; played: scripts/sim-part-t202-test.js Alien
  // Symbiosis, Paladin's Arms): not flagged. Any other lost type clause still is.
  check('T202: "… and is a Symbiote in addition to its other types" with the clause lost, rebuilt by read/change_type.js lostAddition (Alien Symbiosis): not flagged', codes([ab(AS, [{ op: 'pump', pump: { p: 1, t: 1 } }], 'static')], AS) === '');
  const AS2 = 'Enchanted creature gets +1/+1 and is a Zombie Horror in addition to its other types.';
  check('effect_lost: a lost type clause lostAddition does not rebuild (two subtypes) is still flagged', codes([ab(AS2, [{ op: 'pump', pump: { p: 1, t: 1 } }], 'static')], AS2) === 'effect_lost');
  check('the same words held on the set_pt effect (read/change_type.js reads them) are not', codes([ab(IN, [{ op: 'set_pt', pump: { p: 1, t: 1 }, duration: 'eot', text: IN }], 'activated')], IN) === '');
  check('earthbend (a keyword action the engine does in code) is not', codes([ab('When this creature enters, earthbend 1.', [{ op: 'put_counter', n: { kind: 'fixed', value: 1 }, text: 'earthbend 1' }], 'triggered', { trigger: { event: 'etb' } })], 'When this creature enters, earthbend 1.') === '');
}

console.log('D3: who gets it (who_other)');
{
  const ND = 'Whenever one or more creatures an opponent controls deal combat damage to you, that opponent gets a poison counter.';
  const nd = who => [ab(ND, [{ op: 'put_counter', counter_kind: 'poison', n: { kind: 'fixed', value: 1 }, target: { who, n_targets: 1 } }], 'triggered', { trigger: { event: 'deal_combat_damage' } })];
  // t19: with who controller the engine now gives it to the damage source's controller (read/put_counter.js 'source_ctl')
  check('"that opponent gets a poison counter" with who controller is read (Norn\'s Decree, t19: source_ctl)', !codes(nd('controller'), ND).split(',').includes('who_other'), codes(nd('controller'), ND));
  check('…with who you it is who_other', codes(nd('you'), ND).split(',').includes('who_other'));
  check('…not when the data names another player', !codes(nd('opponent'), ND).split(',').includes('who_other'));
  const SP = "When this creature leaves the battlefield, the exiled card's owner creates an X/X white Spirit creature token, where X is the mana value of the exiled card.";
  const sp = who => [ab(SP, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, target: { who }, token: { name: 'Spirit', types: 'Creature — Spirit', pt: 'X/X' }, text: 'where X is the mana value of the exiled card' }], 'triggered', { trigger: { event: 'ltb' } })];
  // t326 (23 Dec): read/create_token.js now reads the owner from the ability's words when the data's text is only the where-clause
  // (rd.who 'exiled_owner' with X the exiled card's mana value): not flagged. Proven: scripts/sim-part-t326-test.js (Severance Priest: op's 4/4 Spirit)
  check('"the exiled card\'s owner creates" with who owner and only the where-clause is read (Severance Priest, t326)', !codes(sp('owner'), SP).split(',').includes('who_other'), codes(sp('owner'), SP));
  const SP2 = "When this creature leaves the battlefield, the exiled card's owner creates a 2/2 white Spirit creature token.";
  const sp2 = who => [ab(SP2, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, target: { who }, token: { name: 'Spirit', types: 'Creature — Spirit', pt: '2/2' }, text: 'a 2/2 white Spirit' }], 'triggered', { trigger: { event: 'ltb' } })];
  check('…but with words the reader does not take for the owner, who owner is still who_other', codes(sp2('owner'), SP2).split(',').includes('who_other'), codes(sp2('owner'), SP2));
  // t14: the same subject in the effect's own words, read by read/create_token.js as exiled_owner: not flagged (Skyclave Apparition)
  const SA = "When this creature leaves the battlefield, the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card.";
  check('t14: "the exiled card\'s owner creates" in the effect\'s own words is read (Skyclave Apparition)', !codes([ab(SA, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, target: { who: 'owner' }, token: { name: 'Illusion', types: 'Creature — Illusion', pt: 'X/X' }, text: "the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card" }], 'triggered', { trigger: { event: 'ltb' } })], SA).split(',').includes('who_other'));
  const IO = "When this creature dies, return it to the battlefield under its owner's control.";
  check('"its owner" with who owner is not', !codes([ab('Whenever a creature dies, its owner draws a card.', [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'owner' } }], 'triggered', { trigger: { event: 'dies' } })], 'Whenever a creature dies, its owner draws a card.').split(',').includes('who_other'));
  const YD = 'When this creature enters, you draw a card.';
  check('"you draw" with who you is not', !codes([ab(YD, [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], 'triggered', { trigger: { event: 'etb' } })], YD).split(',').includes('who_other'));
  // rf2: who 'controller' is the controller of the object acted on / the event's player (effects.js resolveWho, runList thatController)
  const STP = 'Exile target creature. Its controller gains life equal to its power.';
  check('"its controller gains" with who controller is not (Swords to Plowshares)', !codes([ab(STP, [{ op: 'exile', target: { who: 'any', n_targets: 1, object: { types: ['creature'] } }, text: 'Exile target creature.' }, { op: 'gain_life', n: { kind: 'variable', formula: 'equal to its power' }, target: { who: 'controller' }, text: 'Its controller gains life equal to its power.' }])], STP).split(',').includes('who_other'));
  const MW = 'Whenever a creature an opponent controls dies, that player loses 2 life.';
  check('"that player loses" in a trigger with who controller is not (Massacre Wurm)', !codes([ab(MW, [{ op: 'lose_life', n: { kind: 'fixed', value: 2 }, target: { who: 'controller' } }], 'triggered', { trigger: { event: 'dies' } })], MW).split(',').includes('who_other'));
  const AD = "Sacrifice target artifact creature. That player draws a card.";
  // T126: a spell's or activated ability's "that player" after "target X an opponent controls" / "target X's controller" is read
  // (effects.js thatSeat / ctx.thatController; scripts/sim-part-t126-test.js): this one names no controller, so it still is
  check('"that player" outside a trigger with who controller still is', codes([ab(AD, [{ op: 'sacrifice_forced', target: { who: 'any', n_targets: 1 }, text: 'Sacrifice target artifact creature.' }, { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'controller' }, text: 'That player draws a card.' }], 'activated')], AD).split(',').includes('who_other'));
  const RD = 'Goad target creature an opponent controls. That player draws a card.';
  check('T126: "goad target creature an opponent controls. That player draws a card" with who controller is not (Red Death, Shipwrecker)', !codes([ab(RD, [{ op: 'goad', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, text: 'Goad target creature an opponent controls.' }, { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'controller' }, text: 'That player draws a card.' }], 'activated')], RD).split(',').includes('who_other'));
  const ST = 'Whenever an opponent casts a spell, unless that player pays {1}, you create a Treasure token.';
  const st2 = 'Whenever an opponent casts a spell, that player may pay {2}. If they don\'t, you create a Treasure token.';
  check('"that player may pay …, you create" (a choice aside) is not', !codes([ab(st2, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, token: { name: 'Treasure', predefined: true } }], 'triggered', { trigger: { event: 'cast_spell' } })], st2).split(',').includes('who_other'));
}

console.log('D13: attacking stored as tapped (attack_as_tapped)');
{
  const IG = 'Destroy target attacking creature.';
  // P31j: read/filter.js now reads these as combat (f.rdCombat; filter.js asks attacking / blocking, not tapped): no flag
  check('"target attacking creature" held as tapped: true is read as attacking, not flagged (Immolating Glare)', !codes([ab(IG, [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], tapped: true, text: 'attacking' }, n_targets: 1 }, text: IG }], 'sorcery')], IG).split(',').includes('attack_as_tapped') && require('../engine2/sim/read/filter').combatWord({ types: ['creature'], tapped: true, text: 'attacking' }, { op: 'destroy' }) === 'attacking');
  check('…not with an attacking field', !codes([ab(IG, [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], attacking: true }, n_targets: 1 }, text: IG }], 'sorcery')], IG).split(',').includes('attack_as_tapped'));
  const TT = 'Destroy target tapped creature.';
  check('…not "target tapped creature"', !codes([ab(TT, [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], tapped: true }, n_targets: 1 }, text: TT }], 'sorcery')], TT).split(',').includes('attack_as_tapped'));
  const HK = 'Untap all attacking creatures.';
  check('…not untap ("untap all attacking creatures": an untapped attacker needs none)', !codes([ab(HK, [{ op: 'untap', target: { who: 'you', object: { types: ['creature'], tapped: true, text: 'attacking creatures', all: true } }, text: HK }], 'sorcery')], HK).split(',').includes('attack_as_tapped'));
}

console.log('D8: who chooses, and whose (who_chooses)');
{
  const SE = "At the beginning of combat on each opponent's turn, tap target creature that player controls.";
  const se = [ab(SE, [{ op: 'tap', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, text: 'tap target creature that player controls' }], 'triggered', { trigger: { event: 'begin_combat' } })];
  check('RF3c: "target creature that player controls" on an opponent\'s step (bound to the active player) is not who_chooses (Sentinel of the Eternal Watch)', !codes(se, SE).split(',').includes('who_chooses'), codes(se, SE));
  const GO = 'For each opponent, tap up to one target creature that player controls.';
  check('…not "for each opponent, … that player controls" (one target per player)', !codes([ab(GO, [{ op: 'tap', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1, up_to: true }, text: GO }], 'sorcery')], GO).split(',').includes('who_chooses'));
  const TO = 'Destroy target creature an opponent controls.';
  check('…not "an opponent controls"', !codes([ab(TO, [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, text: TO }], 'sorcery')], TO).split(',').includes('who_chooses'));
  const GS = '{2}, {T}: Target player exiles a card from their graveyard. If it\'s a creature card, you gain 2 life.';
  const gs = [ab(GS, [{ op: 'exile', n: { kind: 'fixed', value: 1 }, target: { who: 'target_player', n_targets: 1, object: { zone: 'graveyard' } } }, { op: 'branch', condition: { text: "If it's a creature card" }, sub: [{ op: 'gain_life', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }] }], 'activated')];
  // T126: read by clause as cards.js reads it (read/exile.js parse: chooser 'owner'): that player chooses; proven in play by
  // scripts/sim-part-t126-test.js (Graveyard Shovel: the targeted person is asked, an AI target picks its own card)
  check('T126: "target player exiles a card from their graveyard" with no words of its own is read by clause: that player chooses, not who_chooses (Graveyard Shovel)', !codes(gs, GS).split(',').includes('who_chooses'), codes(gs, GS));
  // RF3: exile's reader names the chooser (read/exile.js chooser 'owner'; effects.js asks that player): accepted by rule
  const RP = '{T}: Target player exiles a card from their graveyard.';
  const rp = [ab(RP, [{ op: 'exile', target: { who: 'target_player' }, zone_from: 'graveyard', n: { kind: 'fixed', value: 1 }, text: 'Target player exiles a card from their graveyard.' }], 'activated')];
  check('RF3: "target player exiles a card from their graveyard" as the data files it (no object, its own words): that player chooses, not who_chooses (Relic of Progenitus)', !codes(rp, RP).split(',').includes('who_chooses'), codes(rp, RP));
  const SW = 'When this creature enters, return target card from your graveyard to your hand, then choose an opponent. That player returns a card from their graveyard to their hand.';
  { const CI = 'When this creature dies, target opponent puts a card from their hand on top of their library.';
    const ci = t => [ab(CI, [{ op: 'tuck', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent', n_targets: 1, object: { zone: 'hand' } }, zone_from: 'hand', zone_to: 'library', library_position: 'top', text: t }], 'triggered', { trigger: { event: 'dies' } })];
    check('RF3c: …as the data files it (no words of its own: the ability\'s) is not either', !codes(ci(undefined), CI).split(',').includes('who_chooses'), codes(ci(undefined), CI));
    check('RF3c: "target opponent puts a card from their hand on top" (read/tuck.js who target: that player picks) is not who_chooses (Chimney Imp)', !codes(ci('target opponent puts a card from their hand on top of their library'), CI).split(',').includes('who_chooses'), codes(ci('target opponent puts a card from their hand on top of their library'), CI)); }
  { const YO = 'When Yosei dies, target player skips their next untap step. Tap up to five target permanents that player controls.';
    const yo = first => [ab(YO, (first ? [{ op: 'skip_step', target: { who: 'target_player' }, text: 'target player skips their next untap step' }] : []).concat([{ op: 'tap', target: { who: 'any', object: { types: ['permanent'] }, n_targets: 5, up_to: true }, text: 'tap up to five target permanents that player controls' }]), 'triggered', { trigger: { event: 'dies' } })];
    check('RF3c: "target player … target permanents that player controls" (bound to the targeted player) is not who_chooses (Yosei)', !codes(yo(true), YO).split(',').includes('who_chooses'), codes(yo(true), YO));
    check('…with no player targeted before it, still is', codes(yo(false), YO).split(',').includes('who_chooses')); }
  { const MB = 'Whenever a player casts a spell, that player returns a land they control to its owner\'s hand.';
    const mb = k => [ab(MB, [{ op: 'bounce', target: { who: 'controller', object: { types: ['land'] } }, zone_to: 'hand', text: 'that player returns a land they control to its owner\'s hand' }], k, k === 'triggered' ? { trigger: { event: 'cast_spell' } } : undefined)];
    check('RF3c: a trigger\'s "that player returns a land they control" (read/bounce.js thatPlayer: that player picks) is not who_chooses (Mana Breach)', !codes(mb('triggered'), MB).split(',').includes('who_chooses'), codes(mb('triggered'), MB)); }
  { const SF = 'Whenever you attack a player, goad target creature that player controls.';
    const sf = (t, txt) => [ab(txt, [{ op: 'goad', target: { who: 'any', object: { types: ['creature'], text: 'that player controls' }, n_targets: 1 } }], 'triggered', { trigger: { event: t } })];
    check('RF3d: "whenever you attack a player ... that player controls" (the attacked player, evt.opp) is not who_chooses (Seifer)', !codes(sf('attack', SF), SF).split(',').includes('who_chooses'), codes(sf('attack', SF), SF));
    const SA = 'Whenever this creature attacks, goad target creature that player controls.';
    check('…an attack trigger that names no attacked player still is', codes(sf('attack', SA), SA).split(',').includes('who_chooses')); }
  // (c5c34c: "that entered this turn" is read now, Pick Up the Pace: a subject read/trigger_attack.js still leaves unread)
  { const WK = 'Whenever one or more creatures you control that entered from a graveyard this turn attack a player, target creature that player controls can\'t block this turn.';
    const wk = [ab(WK, [{ op: 'restriction', target: { who: 'any', object: { types: ['creature'], text: 'that player controls' }, n_targets: 1 } }], 'triggered', { trigger: { event: 'attack', subject: { types: ['creature'], controller: 'you' } } })];
    check('RF3d: an attack trigger read/trigger_attack.js leaves unread is trigger_unread (it never triggers in play)', codes(wk, WK).split(',').includes('trigger_unread'), codes(wk, WK));
    const SF2 = 'Whenever you attack a player, goad target creature that player controls.';
    check('…one it reads is not', !codes([ab(SF2, [{ op: 'goad', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 } }], 'triggered', { trigger: { event: 'attack' } })], SF2).split(',').includes('trigger_unread')); }
  { const AA = 'Until end of turn, creatures you control gain "Whenever this creature deals damage to an opponent, you may return target creature that player controls to its owner\'s hand."';
    const aa = ev => [ab(AA, [{ op: 'grant_ability', target: { who: 'you', object: { types: ['creature'], controller: 'you', all: true } }, duration: 'eot', granted: { kind: 'triggered', event: ev }, sub: [{ op: 'bounce', target: { who: 'any', n_targets: 1, up_to: true, object: { types: ['creature'], controller: 'opp', text: 'that player controls' } }, zone_to: 'hand' }], text: 'Whenever this creature deals damage to an opponent, you may return target creature that player controls to its owner\'s hand.' }], 'static')];
    check('RF3e: a granted "deals damage to an opponent ... that player controls" trigger (the damaged player bound) is not who_chooses (Arm with Aether)', !codes(aa('deals_damage'), AA).split(',').includes('who_chooses'), codes(aa('deals_damage'), AA));
    check('…granted on another event, still is', codes(aa('attack'), AA).split(',').includes('who_chooses'), codes(aa('attack'), AA)); }
  check('RF3c: "choose an opponent. That player returns a card" (read/reanimate.js opp_own: that player picks) is not (Skullwinder)', !codes([ab(SW, [{ op: 'return_from_gy', target: { who: 'target_opponent', object: { zone: 'graveyard' } }, text: 'then choose an opponent. That player returns a card from their graveyard to their hand' }], 'triggered', { trigger: { event: 'etb' } })], SW).split(',').includes('who_chooses'));
  check('…a "that player returns" read some other way (no opponent chosen) still is', codes([ab(SW, [{ op: 'return_from_gy', target: { who: 'target_opponent', object: { zone: 'graveyard' } }, text: 'That player returns a card from their graveyard to their hand' }], 'triggered', { trigger: { event: 'etb' } })], SW).split(',').includes('who_chooses'));
  const MS = "Whenever this creature deals combat damage to a player, you may return target creature that player controls to its owner's hand.";
  const ms = ev => [ab(MS, [{ op: 'bounce', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, zone_to: 'hand' }], 'triggered', { trigger: { event: ev } })];
  check('RF3: a combat-damage trigger\'s "target creature that player controls" (bound to the damaged player, read/filter.js thatHits) is not who_chooses (Mistblade Shinobi)', !codes(ms('deal_combat_damage'), MS).split(',').includes('who_chooses'), codes(ms('deal_combat_damage'), MS));
  check('…another event (no player bound: a cast) still is', codes(ms('cast'), MS).split(',').includes('who_chooses'));
  const SK = 'Whenever this creature deals combat damage to a player, you may have this creature deal 1 damage to target creature that player controls.';
  check('RF3b: damage aimed at "target creature that player controls" (aim filter copies the binding) is not (Spark Mage)', !codes([ab(SK, [{ op: 'damage', n: { kind: 'fixed', value: 1 }, target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 } }], 'triggered', { trigger: { event: 'deal_combat_damage' } })], SK).split(',').includes('who_chooses'));
  const TS = 'Whenever this creature deals combat damage to a player, destroy target nonblack creature that player controls.';
  check('RF3c: "deals damage to a player ... that player controls" (the event carries the player) is not who_chooses (Soltari Visionary)', !codes([ab(TS, [{ op: 'destroy', target: { who: 'any', object: { types: ['enchantment'], text: 'enchantment that player controls' }, n_targets: 1 } }], 'triggered', { trigger: { event: 'deals_damage' } })], TS).split(',').includes('who_chooses'));
  check('RF3c: "at the beginning of each opponent\'s upkeep ... that player controls" (the active player) is not who_chooses (Topplegeist)', !codes([ab(TS, [{ op: 'tap', target: { who: 'any', object: { types: ['creature'], text: 'creature that player controls' }, n_targets: 1 } }], 'triggered', { trigger: { event: 'upkeep' } })], TS).split(',').includes('who_chooses'));
  check('RF3c: a cast trigger ("that player controls", no player the event carries) stays who_chooses', codes([ab(TS, [{ op: 'tap', target: { who: 'any', object: { types: ['creature'], text: 'creature that player controls' }, n_targets: 1 } }], 'triggered', { trigger: { event: 'cast' } })], TS).split(',').includes('who_chooses'));
  check('RF3b: the words in the filter\'s own text (filter.js binds them the same way) are not who_chooses (Throat Slitter)', !codes([ab(TS, [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], text: 'nonblack creature that player controls' }, n_targets: 1 } }], 'triggered', { trigger: { event: 'deal_combat_damage' } })], TS).split(',').includes('who_chooses'));
  const EX = 'Each player puts a creature card from their graveyard onto the battlefield.';
  check('…not "each player puts a …" (each seat chooses its own)', !codes([ab(EX, [{ op: 'reanimate', target: { who: 'each_player', object: { types: ['creature'], zone: 'graveyard' } }, text: EX }], 'sorcery')], EX).split(',').includes('who_chooses'));
  const LD = 'Target player exiles all cards from their graveyard.';
  check('…not "exiles all cards" (no choice)', !codes([ab(LD, [{ op: 'exile', target: { who: 'target_player', object: { all: true, zone: 'graveyard' } }, text: LD }], 'sorcery')], LD).split(',').includes('who_chooses'));
}

console.log('D7: a reflexive trigger with a target (reflexive_lost)');
{
  const AB = 'Whenever this creature deals combat damage to a player, roll a d20. When you do, put X +1/+1 counters on each of up to two target creatures, where X is the result.';
  const abd = [ab(AB, [{ op: 'roll_die', sides: 20 }, { op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'x', formula: 'the result' }, target: { who: 'any', object: { types: ['creature'] }, n_targets: 2, up_to: true } }], 'triggered', { trigger: { event: 'deal_combat_damage' } })];
  // RF3: the engine reads the split from the verbs (read/branch.js reflexSplit: roll / put counters) and plays it as a reflexive trigger
  check('"roll a d20. When you do, … target" with no condition: the split is read (RF3 reflexSplit), not reflexive_lost (Ancient Bronze Dragon)', !codes(abd, AB).split(',').includes('reflexive_lost'), codes(abd, AB));
  const SM = 'When this creature enters, you may sacrifice an artifact. When you do, put a +1/+1 counter on target creature and draw a card.';
  const sm = [ab(SM, [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 1 }, target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 } }, { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], 'triggered', { trigger: { event: 'etb' } })];
  check('…but with the action missing from the data (no effect does "sacrifice"), still reflexive_lost (Selfcraft Mechan)', codes(sm, SM).split(',').includes('reflexive_lost'), codes(sm, SM));
  const FA = 'Whenever this creature attacks, you may sacrifice another creature. When you do, destroy target creature an opponent controls.';
  const leaf = cond => [ab(FA, [{ op: 'sacrifice_forced', target: { who: 'you', object: { types: ['creature'], controller: 'you', other: true } } }, { op: 'destroy', condition: { text: cond }, target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 } }], 'triggered', { trigger: { event: 'attack' } })];
  check('RF3: "When you do" as the condition of an effect (no branch) is played as a reflexive trigger: not reflexive_lost (Terror Ballista)', !codes(leaf('When you do'), FA).split(',').includes('reflexive_lost'), codes(leaf('When you do'), FA));
  const HK = 'Whenever another creature you control enters, you may pay {2}. When you do, that creature deals damage equal to its power to target creature.';
  const hk = cond => [ab(HK, [{ op: 'damage', n: { kind: 'variable', formula: 'equal to its power' }, condition: { text: cond }, target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 } }], 'triggered', { trigger: { event: 'etb' } })];
  check('RF3: "you may pay {2}. When you do" as the condition (mana, paid first): not reflexive_lost (Halana, Kessig Ranger)', !codes(hk('you may pay {2}. When you do'), HK).split(',').includes('reflexive_lost'), codes(hk('you may pay {2}. When you do'), HK));
  check('RF3b: "you may pay {X}. When you do" (X chosen and paid, the trigger\'s X): not reflexive_lost (Electro)', !codes(hk('you may pay {X}. When you do'), HK.replace('{2}', '{X}')).split(',').includes('reflexive_lost'));
  const HF = 'When this creature enters, you may pay {X}. When you do, you may cast target instant or sorcery card with mana value X from a graveyard without paying its mana cost.';
  check('…but X inside the target\'s words (not in the filter): still reflexive_lost (Halo Forager)', codes([ab(HF, [{ op: 'branch', condition: { text: 'you may pay {X}. When you do' }, sub: [{ op: 'play_from_zone', target: { who: 'you', object: { types: ['instant', 'sorcery'], zone: 'graveyard' }, n_targets: 1 } }] }], 'triggered', { trigger: { event: 'etb' } })], HF).split(',').includes('reflexive_lost'));
  const RG = 'Whenever you attack, you may pay {E}{E}. When you do, target creature you control gains lifelink until end of turn.';
  check('RF3b: energy "you may pay {E}{E}" with "When you do" opening the branch\'s effect: not reflexive_lost (Riddle Gate Gargoyle)', !codes([ab(RG, [{ op: 'branch', condition: { text: 'you may pay {E}{E}' }, sub: [{ op: 'grant_keyword', keyword: 'Lifelink', duration: 'eot', target: { who: 'any', object: { types: ['creature'], controller: 'you' }, n_targets: 1 }, text: 'When you do, target creature you control gains lifelink until end of turn' }] }], 'triggered', { trigger: { event: 'attack' } })], RG).split(',').includes('reflexive_lost'));
  check('…"you may sacrifice it. When you do" (not a payment of mana or life): still reflexive_lost', codes(hk('you may sacrifice it. When you do'), HK.replace('pay {2}', 'sacrifice it')).split(',').includes('reflexive_lost'));
  check('RF3b: energy ("you may pay {E}{E}. When you do"): not reflexive_lost', !codes(hk('you may pay {E}{E}. When you do'), HK.replace('{2}', '{E}{E}')).split(',').includes('reflexive_lost'));
  const OW = 'Whenever Old Man Willow attacks, you may sacrifice another creature or a token. When you do, target creature an opponent controls gets -2/-2 until end of turn.';
  const ow = [ab(OW, [{ op: 'sacrifice_forced', target: { who: 'you', object: { types: ['creature'], controller: 'you', other: true } }, text: 'you may sacrifice another creature or a token' }, { op: 'branch', condition: { text: 'When you do' }, sub: [{ op: 'pump', pump: { p: -2, t: -2 }, duration: 'eot', target: { who: 'any', object: { controller: 'opp', types: ['creature'] }, n_targets: 1 } }] }], 'triggered', { trigger: { event: 'attack' } })];
  check('…not with a "When you do" branch (Old Man Willow: effects.js queues it, 603.12)', !codes(ow, OW).split(',').includes('reflexive_lost'), codes(ow, OW));
  const NT = 'When this creature enters, you may sacrifice a creature. When you do, draw two cards.';
  check('…not without a target', !codes([ab(NT, [{ op: 'sacrifice_forced', target: { who: 'you', object: { types: ['creature'] } } }, { op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], 'triggered', { trigger: { event: 'etb' } })], NT).split(',').includes('reflexive_lost'));
}

console.log('T37: a permission read as free from a conditional sentence (free_conditional)');
{
  const COURT = {"kind": "triggered", "trigger": {"event": "upkeep", "controller_scope": "you"}, "effects": [{"op": "exile", "n": {"kind": "fixed", "value": 1}, "target": {"who": "target_opponent", "n_targets": 1}, "zone_from": "library", "zone_to": "exile", "text": "exile the top card of target opponent's library"}, {"op": "play_from_zone", "zone_from": "exile", "target": {"who": "you"}, "duration": "while_condition", "text": "You may play that card for as long as it remains exiled, and mana of any type can be spent to cast it."}, {"op": "branch", "condition": {"text": "If you're the monarch"}, "sub": [{"op": "play_from_zone", "zone_from": "exile", "target": {"who": "you"}, "duration": "eot", "text": "you may cast a spell from among cards exiled with this enchantment without paying its mana cost"}]}], "text": "At the beginning of your upkeep, exile the top card of target opponent's library. You may play that card for as long as it remains exiled, and mana of any type can be spent to cast it. If you're the monarch, until end of turn, you may cast a spell from among cards exiled with this enchantment without paying its mana cost."};
  // T200: read/play_from_zone.js now reads the plain permission as paid and only the monarch branch's permission as free, so the
  // flag no longer fires; the row asserts the reading itself (the plain permit paid, the branch's permit free) and no flag.
  { const RP = require('../engine2/sim/read/play_from_zone'), C = JSON.parse(JSON.stringify(COURT)), pf = C.effects.find(e => e.op === 'play_from_zone'), br = C.effects.find(e => e.op === 'branch'), sub = br && [].concat(br.sub || [])[0];
    const r1 = RP.read(pf, C, {}), r2 = sub && RP.read(sub, C, {});
    check('Court of Locthwain: "You may play that card for as long as it remains exiled" is read paid, the monarch branch\'s "without paying" permission free, and nothing is flagged', r1 && r1.free === false && r2 && r2.free === true && !codes([COURT], COURT.text).split(',').includes('free_conditional'), [r1 && r1.free, r2 && r2.free, codes([COURT], COURT.text)]); }
  const BU = {"kind": "static", "effects": [{"op": "exile", "n": {"kind": "fixed", "value": 5}, "zone_from": "library", "target": {"who": "you"}, "text": "Exile the top five cards of your library."}, {"op": "play_from_zone", "zone_from": "exile", "target": {"who": "you"}, "text": "An opponent separates those cards into two piles. You may play lands and cast spells from one of those piles."}, {"op": "cost_reduction", "condition": {"text": "If you cast a spell this way"}, "text": "you cast it without paying its mana cost."}], "text": "Exile the top five cards of your library. An opponent separates those cards into two piles. You may play lands and cast spells from one of those piles. If you cast a spell this way, you cast it without paying its mana cost."};
  check('Brilliant Ultimatum: "If you cast a spell this way, you cast it without paying" is the permission\'s own rider: not free_conditional', !codes([BU], BU.text).split(',').includes('free_conditional'), codes([BU], BU.text));
  const IG = {"kind": "static", "effects": [{"op": "exile", "n": {"kind": "fixed", "value": 3}, "zone_from": "library", "zone_to": "exile", "target": {"who": "you"}, "text": "Exile the top three cards of your library."}, {"op": "play_from_zone", "zone_from": "exile", "duration": "until_your_next_turn", "target": {"who": "you"}, "text": "Until the end of your next turn, you may play those cards."}, {"op": "branch", "condition": {"text": "If this spell was cast from a graveyard"}, "sub": [{"op": "cost_reduction", "text": "you may play cards this way without paying their mana costs"}], "text": "If this spell was cast from a graveyard, you may play cards this way without paying their mana costs."}], "text": "Exile the top three cards of your library. Until the end of your next turn, you may play those cards. If this spell was cast from a graveyard, you may play cards this way without paying their mana costs."};
  check('Ignite the Future: the permission is no longer read free (read/play_from_zone.js), the conditional half is read/cost.js by play_free: not free_conditional', !codes([IG], IG.text).split(',').includes('free_conditional'), codes([IG], IG.text));
}

console.log('T38: a delayed bounce set up by a tap for mana is a trigger without "when" (trigger_event)');
{
  const UP = "{T}: Add one mana of any color. During your next untap step, as you untap your permanents, return this land to its owner's hand.";
  const mana = ab('{T}: Add one mana of any color.', [{ op: 'add_mana', text: 'Add one mana of any color' }], 'mana');
  const bounce = t => ab(t, [{ op: 'bounce', target: { who: 'you', object: { self: true } }, text: "return this land to its owner's hand" }], 'triggered', { trigger: { event: 'becomes_untapped' } });
  const up = [mana, bounce("During your next untap step, as you untap your permanents, return this land to its owner's hand.")];
  check('Undiscovered Paradise: read/trigger_tap.js reads it as bounceUntap: not trigger_event', !codes(up, UP).split(',').includes('trigger_event'), codes(up, UP));
  const OT = "{T}: Add one mana of any color. During your next untap step, as you untap your permanents, sacrifice this land.";
  const ot = [mana, ab('During your next untap step, as you untap your permanents, sacrifice this land.', [{ op: 'sacrifice_forced', target: { who: 'you', object: { self: true } } }], 'triggered', { trigger: { event: 'becomes_untapped' } })];
  check('…another delayed action the reader does not set up: still trigger_event', codes(ot, OT).split(',').includes('trigger_event'), codes(ot, OT));
}

console.log('T39: "you add the mana lost this way" after "that player loses all unspent mana" (who_other)');
{
  const DP = 'Target player activates a mana ability of each land they control. Then that player loses all unspent mana and you add the mana lost this way.';
  const dp = [ab(DP, [{ op: 'tap', target: { who: 'target_player', object: { types: ['land'] } }, text: 'Target player activates a mana ability of each land they control.' }, { op: 'add_mana', target: { who: 'you' }, text: 'Then that player loses all unspent mana and you add the mana lost this way.' }])];
  check('Drain Power: read/add_mana.js drain_lands, the mana is yours: not who_other', !codes(dp, DP).split(',').includes('who_other'), codes(dp, DP));
  const OT = 'Target player taps their lands. Then that player adds {G}.';
  const ot = [ab(OT, [{ op: 'add_mana', target: { who: 'you' }, text: 'Then that player adds {G}.' }])];
  check('…"that player adds" with the data\'s who you: still who_other', codes(ot, OT).split(',').includes('who_other'), codes(ot, OT));
}

console.log('T40: "whenever this creature trains" on a card with training (trigger_unread)');
{
  const SO = 'Whenever this creature trains, exile up to one other target creature until this creature leaves the battlefield.';
  const so = [ab(SO, [{ op: 'exile', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1, up_to: true } }], 'triggered', { trigger: { event: 'attack', subject: { or_self: true }, condition: { text: 'whenever this creature trains' } } })];
  check('Savior of Ollenbock (training): read/trigger_attack.js trains: not trigger_unread', !codes(so, 'Training\n' + SO, { keywords: [{ name: 'Training' }] }).split(',').includes('trigger_unread'), codes(so, 'Training\n' + SO, { keywords: [{ name: 'Training' }] }));
  check('…without training: still trigger_unread', codes(so, SO).split(',').includes('trigger_unread'), codes(so, SO));
}

console.log('T41: "An opponent chooses one of the exiled cards" read whole by reanimate coin_split (target_invented)');
{
  const CF = '{3}{W}, {T}, Exile two creature cards from your graveyard, Sacrifice this artifact: An opponent chooses one of the exiled cards. You put that card on the bottom of your library and return the other to the battlefield tapped. You become the monarch.';
  const effs = rean => [{ op: 'choose', choice: 'other', target: { who: 'target_opponent' }, text: 'An opponent chooses one of the exiled cards.' }, { op: 'tuck', library_position: 'bottom', zone_from: 'exile', zone_to: 'library', text: 'You put that card on the bottom of your library' }].concat(rean ? [{ op: 'reanimate', zone_from: 'exile', zone_to: 'battlefield', target: { who: 'you', object: { types: ['creature'], zone: 'exile', text: 'the other exiled card' } }, text: 'return the other to the battlefield tapped' }] : []);
  check('Coin of Fate: not target_invented', !codes([ab(CF, effs(true), 'activated')], CF).split(',').includes('target_invented'), codes([ab(CF, effs(true), 'activated')], CF));
  check('…without the coin_split reanimate: still target_invented', codes([ab(CF, effs(false), 'activated')], CF).split(',').includes('target_invented'), codes([ab(CF, effs(false), 'activated')], CF));
}

console.log('T42: an opponent chosen, not targeted, by a reader that reads the sentence whole (target_invented)');
{
  const AL = 'Reveal the top six cards of your library. An opponent exiles a nonland card from among them, then you put the rest into your hand. That opponent may cast the exiled card without paying its mana cost.';
  const al = [ab(AL, [{ op: 'reveal', n: { kind: 'fixed', value: 6 }, target: { who: 'you' }, text: 'Reveal the top six cards of your library.' }, { op: 'exile', target: { who: 'target_opponent' }, text: 'An opponent exiles a nonland card from among them' }, { op: 'draw', n: { kind: 'variable', formula: 'the rest' }, target: { who: 'you' }, text: 'then you put the rest into your hand' }, { op: 'play_from_zone', zone_from: 'exile', target: { who: 'target_opponent' }, text: 'That opponent may cast the exiled card without paying its mana cost.' }])];
  check('Allure of the Unknown: read/exile.js allure, read/play_from_zone.js allure_cast: not target_invented', !codes(al, AL).split(',').includes('target_invented'), codes(al, AL));
  const OT = 'An opponent exiles a creature card from your graveyard.';
  const ot = [ab(OT, [{ op: 'exile', target: { who: 'target_opponent' }, zone_from: 'graveyard', text: 'An opponent exiles a creature card from your graveyard.' }])];
  check('…an exile no reader reads that way: still target_invented', codes(ot, OT).split(',').includes('target_invented'), codes(ot, OT));
}

console.log('T43: a player chosen as it resolves for a bounce they make (target_invented)');
{
  const MC = "If X is 2, you may choose a player. They return a creature they control to its owner's hand.";
  const bn = w => ({ op: 'bounce', target: { who: 'target_player', object: { types: ['creature'] }, n_targets: 1 }, zone_to: 'hand', text: w });
  const mc = [ab(MC, [{ op: 'branch', condition: { text: 'If X is 2' }, sub: [bn("you may choose a player. They return a creature they control to its owner's hand.")], text: MC }])];
  check('Multiple Choice: read/bounce.js chosenPl: not target_invented', !codes(mc, MC).split(',').includes('target_invented'), codes(mc, MC));
  const TR = "They return a creature they control to its owner's hand.";
  const tr = [ab(TR, [bn(TR)])];
  check('…a bounce no player is chosen for: still target_invented', codes(tr, TR).split(',').includes('target_invented'), codes(tr, TR));
}

console.log('T44: an opponent chosen as it resolves for a sacrifice and a reanimate (target_invented, who_chooses)');
{
  const IS = 'Choose an opponent. You and that player each sacrifice a creature.';
  const is = [ab(IS, [{ op: 'sacrifice_forced', target: { who: 'you', object: { types: ['creature'], controller: 'you' } }, text: IS }, { op: 'sacrifice_forced', target: { who: 'target_opponent', object: { types: ['creature'], controller: 'opp' } }, text: 'You and that player each sacrifice a creature.' }])];
  check('Infernal Offering sacrifice: read/sacrifice_forced.js you_and_chosen: not target_invented', !codes(is, IS).split(',').includes('target_invented'), codes(is, IS));
  const IR = 'Choose an opponent. Return a creature card from your graveyard to the battlefield, then that player returns a creature card from their graveyard to the battlefield.';
  const ir = [ab(IR, [{ op: 'reanimate', target: { who: 'you', object: { types: ['creature'], zone: 'graveyard' } }, text: 'Choose an opponent. Return a creature card from your graveyard to the battlefield' }, { op: 'reanimate', target: { who: 'target_opponent', object: { types: ['creature'], zone: 'graveyard' } }, text: 'then that player returns a creature card from their graveyard to the battlefield.' }])];
  const c2 = codes(ir, IR).split(',');
  check('Infernal Offering reanimate: read/reanimate.js opp_own: neither target_invented nor who_chooses', !c2.includes('target_invented') && !c2.includes('who_chooses'), c2);
  const TR = 'That player returns a creature card from their graveyard to the battlefield.';
  const tr = [ab(TR, [{ op: 'reanimate', target: { who: 'target_opponent', object: { types: ['creature'], zone: 'graveyard' } }, text: TR }])];
  check('…no opponent chosen: still target_invented', codes(tr, TR).split(',').includes('target_invented'), codes(tr, TR));
}

console.log("T45: each player's upkeep, that player returns a permanent they control (who_chooses)");
{
  const BC = "At the beginning of each player's upkeep, that player returns a permanent they control to its owner's hand unless they pay 2 life.";
  const bc = ev => [ab(BC, [{ op: 'bounce', target: { who: 'each_player', object: { controller: 'any', text: 'a permanent they control' } }, zone_to: 'hand', condition: { text: 'unless they pay 2 life' }, text: "that player returns a permanent they control to its owner's hand unless they pay 2 life." }], 'triggered', { trigger: { event: ev } })];
  check('Blood Clock: upkeep, effects.js bounce upkThat: not who_chooses', !codes(bc('upkeep'), BC).split(',').includes('who_chooses'), codes(bc('upkeep'), BC));
  check('…the same words on an end-step trigger: still who_chooses', codes(bc('end_step'), BC).split(',').includes('who_chooses'), codes(bc('end_step'), BC));
}

console.log('T46: "Then sacrifice it if … When you do, return target …" inside a branch (reflexive_lost)');
{
  const BS = 'Whenever one or more creatures die, mill a card and put a bloodstain counter on this enchantment. Then sacrifice it if it has five or more bloodstain counters on it. When you do, return target creature card from your graveyard to your hand.';
  const rt = { op: 'return_from_gy', target: { who: 'you', object: { types: ['creature'], zone: 'graveyard' }, n_targets: 1 }, zone_to: 'hand', text: 'When you do, return target creature card from your graveyard to your hand.' };
  const br = first => [ab(BS, [{ op: 'mill', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'mill a card' }, { op: 'branch', condition: { text: 'if it has five or more bloodstain counters on it' }, sub: [first, rt], text: 'Then sacrifice it if it has five or more bloodstain counters on it.' }], 'triggered', { trigger: { event: 'dies' } })];
  const ok = br({ op: 'sacrifice_forced', target: { who: 'you' }, text: '' });
  check('Blood Spatter Analysis: read/branch.js subReflex: not reflexive_lost', !codes(ok, BS).split(',').includes('reflexive_lost'), codes(ok, BS));
  const no = br({ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: '' });
  check('…a step before it that is not the action named: still reflexive_lost', codes(no, BS).split(',').includes('reflexive_lost'), codes(no, BS));
}

console.log('T47: each player names a card and reveals the top card; named to hand (effect_type)');
{
  const CS = "Whenever this creature attacks, each player chooses a card name. Then each player reveals the top card of their library. If the card a player revealed has the name they chose, that player puts it into their hand. If it doesn't, that player puts it on the bottom of their library.";
  const rv = { op: 'reveal', target: { who: 'each_player' }, text: 'each player chooses a card name. Then each player reveals the top card of their library.' };
  const dr = { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'each_player' } };
  const tk = { op: 'tuck', target: { who: 'each_player' } };
  const cs = withRv => [ab(CS, (withRv ? [rv] : []).concat([{ op: 'branch', condition: { text: 'If the card a player revealed has the name they chose' }, sub: [dr], text: 'that player puts it into their hand.' }, { op: 'branch', condition: { text: "If it doesn't" }, sub: [tk], text: 'that player puts it on the bottom of their library.' }]), 'triggered', { trigger: { event: 'attack' } })];
  check('Conundrum Sphinx: read/reveal.js name_top_each reads the hand step: not effect_type', !codes(cs(true), CS).split(',').includes('effect_type'), codes(cs(true), CS));
  check('…no reveal reading it: still effect_type', codes(cs(false), CS).split(',').includes('effect_type'), codes(cs(false), CS));
}

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
