'use strict';
// Reader for the part remove_counter (P26, 10 Dec): what a "remove … counters" effect takes away (122.8 is putting; removing
// is the effect's own words), read once when the card is loaded. effects.js OPS.remove_counter reads only `e.rd`:
//
//   form   'kind'      counters of one named kind (rd.kind; the data's counter_kind when the words say "those" / "them")
//          'any_kind'  counters of any kinds, the ability's controller choosing which ("Remove up to three counters from
//                      target permanent", Glissa Sunslayer; "a counter from target nonland permanent", Thrull Parasite)
//          'player'    a player loses all their counters ("Target opponent loses all counters", Suncleanser)
//          'energy'    paying energy ("you may pay {E}{E}", Thriving Rhino): rd.n energy, the player's counters (107.14)
//          'move'      the first half of "move … counters from A onto B" (read/put_counter.js marks it e.rdMove)
//          'move_any'  "move any number of +1/+1 counters from this creature onto other creatures" (Forgotten Ancient)
//          'by'        words another part acts on (rd.by: 'prevent_damage' for "prevent that damage and remove a counter")
//   from   'self' (this permanent) | 'granter' (the permanent granting this ability) | 'it' (the permanent the ability already names: the data's target) | 'target' |
//          'each' (every permanent the data's filter matches) | 'own_one' (one of its controller's permanents of rd.types
//          with a counter, chosen) | 'own_n' (exactly rd.count of its controller's rd.noun with such a counter) | 'each_any' (any number of its controller's permanents of rd.noun,
//          chosen as it resolves)
//   n      a number | 'x' | 'all' | 'that' (that many: the data's amount) ; upTo (none may be removed) ; may
//   unread the words, when not understood (the handler records a gap and does nothing)

const { lc, num, listOf } = require('./clauses');
const PD = require('./prevent_damage');

const KIND = "([a-z+/0-9-]+(?: [a-z]+)?)";
const SELF = '(?:~|it|him|her|this card|this (?:creature|artifact|enchantment|land|aura|permanent|equipment|vehicle|saga|planeswalker|token))';
const NW = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|\\d+)';
const NOUN = '(?:permanent|creature|artifact|planeswalker|land|enchantment|saga|battle)';
const TGT = '(?:up to one )?(?:another )?target (?:(?:non)?[a-z-]+ )*?' + NOUN + '(?: or ' + NOUN + ')?(?: (?:you control|an opponent controls))?';
const IT = '(?:it|that creature|that permanent|the creature|enchanted creature)';

// the rest of the sentence another op of the same ability does ("remove them all and that player loses the game": lose_game)
// (T322: "remove those counters and untap it", Prize Pig; "remove all +1/+1 counters from ~, and it deals that much damage to …",
// Ashling the Pilgrim: the untap and the damage are the data's next effects)
const TAIL = /(?:,? and|,) (?:(?:transform|create|destroy|sacrifice|exile|put|return|untap) |(?:it|~|she|he|they) deals (?:that much|\d+) damage\b|(?:that player|target player|you) (?:loses|wins) the game$).*$/;
// T322: a legendary card named by its short name before " the " ("Ashling" for Ashling the Pilgrim) is ~ (as read/replacement.js)
function shortNorm(t, def) {
  const n = def && def.name && def.isLegendary && / the /.test(def.name) && !/,/.test(def.name) ? lc(def.name.split(' the ')[0]) : null;
  return n && n.length >= 3 ? String(t).replace(new RegExp('\\b' + n.replace(/[^a-z0-9 ]/g, '.') + '\\b', 'g'), '~') : t;
}
// T322: "put a plague counter on ~ or remove a plague counter from it" (Plague Boiler's choice): the remove half, "it" = ~
function orHalves(x) {
  const m = /^(?:you may )?put [^.]*? counters? on ~ or (remove [^.]*?) from it$/.exec(x);
  return m ? [m[1] + ' from ~'] : [x];
}

function energyN(s) {
  let m;
  if ((m = /^pay ((?:\{e\})+)$/.exec(s))) return m[1].length / 3;
  if ((m = /^pay (one|two|three|four|five|six|seven|eight|nine|ten|\d+) \{e\}$/.exec(s))) return num(m[1]);
  return null;
}

function readWords(s, e) {
  let m;
  s = s.replace(/[.;]$/, '').replace(/^(?:then )?(?:you may )?/, '').trim();
  const may = /^you may /.test(s);
  // trip3 (Alaundo the Seer): "remove a time counter from each other card you own in exile" (effects.js exile_each)
  if ((m = /^remove an? ([a-z]+) counter from each other card you own in exile$/.exec(s))) return { form: 'exile_each', kind: m[1], n: 1, ownQual: true };
  // T326 (Bounty of the Hunt): "For each +1/+1 counter you put on a creature this way, remove a +1/+1 counter from that creature at the
  // beginning of the next cleanup step": the counters the distribute before it put, each creature its own (effects.js ctx.putEach)
  if ((m = /^remove an? ([+-]\d\/[+-]\d) counter from that creature at the beginning of the next cleanup step$/.exec(s))) return { form: 'undo_put', kind: m[1], when: 'cleanup' };
  // T326 (Clockwork Beetle): "Whenever this creature attacks or blocks, remove a +1/+1 counter from it at end of combat": one of
  // that kind from this permanent, later (a delayed trigger made now, 603.7: effects.js rd.later 'combat')
  if ((m = /^remove an? ([+-]\d\/[+-]\d) counter from (?:it|~|this creature) at end of combat$/.exec(s)) && e && e.rdSelfCombat) return { form: 'kind', from: 'self', kind: m[1], n: 1, later: 'combat' };
  // trip3 (Portent Tracker; cards.js rdFromTarget): "Choose target battle. If an opponent protects it, remove a defense counter from
  // it": the ability's one target, held by this step (from 'target')
  if (e && e.rdFromTarget && (m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters? from it$').exec(s)) && num(m[1]) != null) return { form: 'kind', from: 'target', kind: m[2], n: num(m[1]) };
  // trip3 (Systems Override): "If you do, remove ten charge counters from it at the beginning of the next end step": that many of
  // the kind from the permanent the spell put them on (its one target, from 'aimed': effects.js ctx.picked), later (a delayed trigger made now, 603.7: rd.later)
  if ((m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters? from ' + IT + ' at the beginning of the next end step$').exec(s)) && num(m[1]) != null) return { form: 'kind', from: 'aimed', kind: m[2], n: num(m[1]), later: 'end' };
  // T326: "put a charge counter on it or remove one from it" (Immard, the Stormcleaver; Jinxed Choker): one counter of the kind
  // the put half names (the data's counter_kind), from this permanent
  if (/^remove one from (?:it|~)$/.test(s) && e && e.counter_kind && e.target && e.target.object && e.target.object.or_self) return { form: 'kind', from: 'self', kind: lc(e.counter_kind), n: 1 };
  // e2 (Sigurd, Jarl of Ravensthorpe): "Put a lore counter on target Saga you control or remove one from it": the other half of
  // the choice, one counter of the kind the put half names, from that same target (the data's target)
  if (/^remove one from it$/.test(s) && e && e.counter_kind && e.target && e.target.n_targets === 1 && e.target.object && !e.target.object.or_self) return { form: 'kind', from: 'target', kind: lc(e.counter_kind), n: 1 };
  // e2 (Jace, Mirror Mage): "Remove a number of loyalty counters equal to that card's mana value from Jace": that many (the data's
  // amount, the card the draw before it revealed), from this permanent
  if ((m = new RegExp('^remove a number of ' + KIND + ' counters equal to that card\'s mana value from ' + SELF + '$').exec(s)) && e && e.n && e.n.kind === 'variable') return { form: 'kind', from: 'self', kind: m[1], n: 'that' };
  // T326: "you may remove a counter from this creature" (Slumbering Walker), "… from her" (Leatherhead): one counter of any kind
  // from this permanent, its controller choosing which
  if (/^remove (?:a|an|one) counter from (?:~|him|her|this (?:creature|artifact|enchantment|land|permanent|vehicle|planeswalker))$/.test(s)) return { form: 'any_kind', from: 'self', n: 1, upTo: false };
  // T326: "Remove two time counters from each permanent and each suspended card" (Dust of Moments): every player's
  if ((m = new RegExp('^remove ' + NW + ' time counters? from each permanent and each suspended card$').exec(s)) && num(m[1]) != null) return { form: 'kind', from: 'time_each', kind: 'time', n: num(m[1]) };
  // T326: "Remove two time counters from target permanent or suspended card" (Shivan Sand-Mage, Fury Charm): effects.js timeTarget
  if ((m = new RegExp('^remove ' + NW + ' time counters? from target permanent or suspended card$').exec(s)) && (num(m[1]) != null || m[1] === 'x')) return { form: 'kind', from: 'time_target', kind: 'time', n: m[1] === 'x' ? 'x' : num(m[1]), ownQual: true };   // (T326 x: Timecrafting, X as paid)
  // e2 (Vault 112: Sadistic Simulation): "Pay any amount of {E}.": as many of their energy counters as the player chooses (107.14;
  // effects.js 'energy_any': ctx.energyPaid / ctx.amount, "if you paid one or more {E} this way", "that many")
  if (/^pay any amount of \{e\}$/.test(s) && e && lc(e.counter_kind) === 'energy') return { form: 'energy_any', anyNumber: true };
  // e2 (Aether Refinery): "then you may pay one or more {E}. If you do, create an X/X … where X is the amount of {E} paid this way":
  // the same choice (none paid: not done, ctx.energyPaid 0 and the token after it is not made)
  if (/^pay one or more \{e\}$/.test(s) && e && lc(e.counter_kind) === 'energy') return { form: 'energy_any', anyNumber: true, min1: true };   // (anyNumber: the amount is the payer's choice, never filter.quantity)
  const n0 = energyN(s);
  if (n0) return { form: 'energy', n: n0 };
  // T97: "remove a hit counter from a card that player owns in exile" (Mari, the Killing Quill's granted trigger): one card of that
  // player's in exile with a counter of that kind, chosen as it resolves (not a target); "that player" = the player the event names
  if ((m = new RegExp('^remove (?:a|an|one) ' + KIND + ' counter from a card that player owns in exile$').exec(s))) return { form: 'exile_card', kind: m[1], n: 1, owner: 'that', ownQual: true };
  // c5c34c (Descendant of Masumaro): "then remove a +1/+1 counter from this creature for each card in target opponent's hand": that
  // many from this permanent (the data's count: read/amount.js tpHand, the opponent a target: effects.js handCountKey)
  if ((m = new RegExp('^remove (?:a|an|one) ' + KIND + ' counter from ' + SELF + " for each card in target (?:opponent|player)'s hand$").exec(s)) && e && e.n && e.n.kind === 'count') return { form: 'kind', from: 'self', kind: m[1], n: 'that' };
  if ((m = /^(target opponent|target player|each opponent) loses all (?:([a-z]+) )?counters$/.exec(s))) return { form: 'player', who: m[1].replace(/ /g, '_'), kind: m[2] || null, n: 'all' };
  // "remove all counters from target creature" / "remove up to three counters from target permanent" (no kind named)
  // (T326, Cemetery Desecrator: "remove X counters from target permanent, where X is the mana value of the exiled card": X is the
  // data's amount, counted as it resolves (rd.n 'that')) (c5 Thornmantle Striker: the data's X of kind 'x' with its formula)
  if ((m = new RegExp('^remove x counters from (' + TGT + '), where x is .+$').exec(s)) && e && e.n && (e.n.kind === 'variable' || (e.n.kind === 'x' && e.n.formula))) return { form: 'any_kind', from: 'target', n: 'that', upTo: /^up to one /.test(m[1]) };
  if ((m = new RegExp('^remove (up to )?' + NW + ' counters? from (' + TGT + ')$').exec(s))) return { form: 'any_kind', from: 'target', n: m[2] === 'x' ? 'x' : num(m[2]), upTo: !!m[1] || /^up to one /.test(m[3]) };
  if ((m = new RegExp('^remove all counters from (' + TGT + ')$').exec(s))) return { form: 'any_kind', from: 'target', n: 'all', upTo: /^up to one /.test(m[1]) };
  // "remove all counters from up to one target permanent or opponent" (Mutated Cultist): a permanent or an opponent (rd.orOpp)
  // T326: "When you do, you may remove a counter from another target permanent or opponent." (Etched Slith): one counter of any
  // kind, from a permanent other than this one or from an opponent (rd.orOpp, n 1: effects.js takes one counter that player has)
  if ((m = /^(?:when you do, )?(you may )?remove (?:a|one) counter from another target permanent or opponent$/.exec(s))) return { form: 'any_kind', from: 'target', n: 1, upTo: !!m[1], orOpp: true };
  // c5 (Price of Betrayal): "Remove up to five counters from target artifact, creature, planeswalker, or opponent.": a permanent of
  // those types (the data's types) or an opponent (rd.orOpp; effects.js: up to N of that player's counters, never their poison)
  if ((m = new RegExp('^remove up to ' + NW + ' counters from target artifact, creature, planeswalker, or opponent$').exec(s)) && m[1] !== 'x') return { form: 'any_kind', from: 'target', n: num(m[1]), upTo: true, orOpp: true };
  if ((m = /^remove all counters from up to one target permanent or opponent$/.exec(s))) return { form: 'any_kind', from: 'target', n: 'all', upTo: true, orOpp: true };
  if ((m = new RegExp('^remove all counters from (?:all|each) (?:permanents?|creatures?)$').exec(s))) return { form: 'any_kind', from: 'each', n: 'all' };
  if ((m = new RegExp('^remove all counters from ' + IT + '$').exec(s))) return { form: 'any_kind', from: 'it', n: 'all' };
  if ((m = new RegExp('^remove (?:all|those|all of the) ' + KIND + ' counters from ' + IT + '$').exec(s))) return { form: 'kind', from: 'it', kind: m[1], n: 'all' };
  // "you may remove a slumber counter" (Arixmethes): from the permanent itself
  if ((m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters?$').exec(s)) && e.target && e.target.object && e.target.object.or_self) return { form: 'kind', from: 'self', kind: m[2], n: num(m[1]) };
  // T326: a granted ability naming the permanent that grants it ("Enchanted creature … has '{T}: Remove a task counter from
  // Heliod's Punishment …'", the data's target "the granting Aura"): from the granter (Game#grantedAbilities rec.granter)
  if ((m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters? from ~$').exec(s)) && e && e.target && e.target.object && /^the granting (?:aura|equipment|permanent)$/i.test(String(e.target.object.text || '').trim())) return { form: 'kind', from: 'granter', kind: m[2], n: m[1] === 'x' ? 'x' : num(m[1]) };
  // e3e415 (Venarian Gold): an Aura's "at the beginning of the upkeep of enchanted creature's controller, remove a sleep counter
  // from that creature": from the Aura's host (rd.from 'host'; e.rdHost set by read())
  if (e && e.rdHost && (m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters? from that creature$').exec(s)) && num(m[1]) != null) return { form: 'kind', from: 'host', kind: m[2], n: num(m[1]) };
  // a named kind
  if ((m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters? from ' + SELF + '$').exec(s))) return { form: 'kind', from: /^(?:it|him|her)$/.test(s.split(' from ').pop()) ? 'it' : 'self', kind: m[2], n: m[1] === 'x' ? 'x' : num(m[1]) };
  // T326: "remove all but one +1/+1 counter from it" (Lily Bowen, Raging Grandma): all of that kind but one (rd.keep)
  if ((m = new RegExp('^remove all but one ' + KIND + ' counter from ' + SELF + '$').exec(s))) return { form: 'kind', from: /^(?:it|him|her)$/.test(s.split(' from ').pop()) ? 'it' : 'self', kind: m[1], n: 'all', keep: 1 };
  if ((m = new RegExp('^remove all ' + KIND + ' counters from ' + SELF + '$').exec(s))) return { form: 'kind', from: /^(?:it|him|her)$/.test(s.split(' from ').pop()) ? 'it' : 'self', kind: m[1], n: 'all' };
  if ((m = /^remove (?:all of them|them all|them|those counters|all of those counters)(?: from (?:it|~))?$/.exec(s)) && e.counter_kind) return { form: 'kind', from: 'self', kind: lc(e.counter_kind), n: 'all' };
  if ((m = new RegExp('^remove that many ' + KIND + ' counters from ' + SELF + '$').exec(s))) return { form: 'kind', from: 'self', kind: m[1], n: 'that' };
  // T326 (Give // Take: "Remove all +1/+1 counters from target creature you control. Draw that many cards."): every counter of that kind on the target
  if ((m = new RegExp('^remove all ' + KIND + ' counters from (' + TGT + ')$').exec(s))) return { form: 'kind', from: 'target', kind: m[1], n: 'all', upTo: /^up to one /.test(m[2]) };
  // T326: "Remove twice X loyalty counters from target planeswalker an opponent controls" (Confront the Past): n 'x2' (effects.js)
  if ((m = new RegExp('^remove twice x ' + KIND + ' counters from (' + TGT + ')$').exec(s))) return { form: 'kind', from: 'target', kind: m[1], n: 'x2', upTo: /^up to one /.test(m[2]) };
  if ((m = new RegExp('^remove (up to )?' + NW + ' ' + KIND + ' counters? from (' + TGT + ')$').exec(s))) return { form: 'kind', from: 'target', kind: m[3], n: m[2] === 'x' ? 'x' : num(m[2]), upTo: !!m[1] || /^up to one /.test(m[4]) };
  if ((m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters? from each (?:creature|permanent|planeswalker)(?: you control)?$').exec(s))) return { form: 'kind', from: 'each', kind: m[2], n: num(m[1]) };
  // T191: "remove a lore counter from each of any number of Sagas you control" (Garnet): its controller chooses which of their
  // permanents of that kind (none is allowed), one counter from each (effects.js 'each_any', pilot.chooseUpTo / the person asked)
  if ((m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters? from each of any number of ([a-z]+?)s you control$').exec(s)) && num(m[1]) != null) return { form: 'kind', from: 'each_any', kind: m[2], n: num(m[1]), noun: m[3] };
  // T326 (Quicksilver Fountain): "if all lands on the battlefield are Islands, remove all flood counters from them": "them" is every
  // permanent the data's filter names (target.object.all with its types)
  if ((m = new RegExp('^remove all ' + KIND + ' counters from them$').exec(s)) && e && e.target && e.target.object && e.target.object.all && (e.target.object.types || []).length) return { form: 'kind', from: 'each', kind: m[1], n: 'all', them: true };
  // c5c34c (Temporal Distortion: "At the beginning of each player's upkeep, remove all hourglass counters from permanents that player
  // controls", the data's words stopping at "counters"): the upkeep player's permanents (effects.js rd.evtCtl)
  if ((m = new RegExp('^remove all ' + KIND + ' counters$').exec(s)) && e && e.target && e.target.object && /^permanents that player controls$/i.test(String(e.target.object.text || '').trim())) return { form: 'kind', from: 'each', kind: m[1], n: 'all', them: true, evtCtl: true };
  if ((m = new RegExp('^remove all ' + KIND + ' counters from (?:all|each) (?:creatures|permanents|lands)$').exec(s))) return { form: 'kind', from: 'each', kind: m[1], n: 'all' };
  // T218: "remove a counter from a creature or planeswalker you control" (Sanctuary Warden): one of its controller's permanents of
  // those types that has a counter, chosen as it resolves (not a target), one counter of any kind ('own_one', rd.types)
  if ((m = /^remove (?:a|an|one) counter from an? ((?:creature|planeswalker|artifact|enchantment|land|permanent)(?:,? or (?:an? )?(?:creature|planeswalker|artifact|enchantment|land|permanent))*) you control$/.exec(s))) return { form: 'any_kind', from: 'own_one', n: 1, types: m[1].split(/,? or (?:an? )?/) };
  // T218: "remove a +1/+1 counter from each of two creatures you control" (Dyadrine): exactly that many of its controller's
  // <noun>s that have such a counter, one from each; with fewer there is nothing to remove ("if you do" fails) ('own_n', rd.count)
  if ((m = new RegExp('^remove (?:a|an|one) ' + KIND + ' counter from each of (two|three|four) ([a-z]+?)s you control$').exec(s))) return { form: 'kind', from: 'own_n', kind: m[1], n: 1, count: num(m[2]), noun: m[3] };
  // T224: "you may remove up to three stun counters from among all permanents" (Sensational Spider-Man): counters of that kind
  // from any permanents on the battlefield, up to n in all, the ability's controller choosing which ('among')
  if ((m = new RegExp('^remove up to ' + NW + ' ' + KIND + ' counters from among all permanents$').exec(s)) && num(m[1]) != null) return { form: 'kind', from: 'among', kind: m[2], n: num(m[1]), upTo: true };
  // T322: "choose a suspended card you own and remove that many time counters from it" (Amy Pond): one of its controller's
  // suspended cards in exile, chosen as it resolves (not a target); the last time counter off it casts it (702.62a)
  if ((m = new RegExp('^choose a suspended card you own and remove (that many|' + NW + ') time counters? from it$').exec(s))) return { form: 'kind', from: 'suspended_own', kind: 'time', ownQual: true, n: m[1] === 'that many' ? 'that' : m[1] === 'x' ? 'x' : num(m[1]) };
  // T322: "you may remove three quest counters from among permanents you control" (Overseer of Vault 76): exactly that many of the
  // kind from its controller's permanents, split as they choose; with fewer in all, none is removed (the reflexive "when you do"
  // fails) ('among_own')
  if ((m = new RegExp('^remove ' + NW + ' ' + KIND + ' counters from among permanents you control$').exec(s)) && num(m[1]) != null) return { form: 'kind', from: 'among_own', kind: m[2], n: num(m[1]) };
  // T322: "remove any number of counters from among permanents on the battlefield" (Eventide's Shadow): any kinds, from any
  // permanents, as many as its controller chooses (none allowed); what follows counts them (ctx.removedCounters) ('among_any')
  // T326: "you may remove any number of +1/+1 counters from among creatures you control" (Galloping Lizrog): of the kind, from
  // its controller's creatures, as many as it chooses (none allowed); what follows counts them (ctx.removedCounters) ('among_own_any')
  // T326 (Tetravus): "you may remove any number of +1/+1 counters from this creature": as many of its own as its controller chooses
  // (effects.js remove_counter 'self_any': ctx.removedCounters for "that many"; the AI takes them all)
  if ((m = new RegExp('^(?:you may )?remove any number of ' + KIND + ' counters from (?:~|this creature)$').exec(s))) return { form: 'kind', from: 'self_any', kind: m[1], n: 'any', upTo: true };
  if ((m = new RegExp('^remove any number of ' + KIND + ' counters from among creatures you control$').exec(s))) return { form: 'kind', from: 'among_own_any', kind: m[1], n: 'any', upTo: true, noun: 'creature' };
  if (/^remove any number of counters from among permanents on the battlefield$/.test(s)) return { form: 'any_kind', from: 'among_any', n: 'any', upTo: true };
  // T326 batch E (Rhys, the Evermore): "Remove any number of counters from target creature you control.": any kinds from that target,
  // as many as its controller chooses (none allowed; effects.js any_kind with rd.n 'any': pilot.chooseCountersToRemove)
  if ((m = /^remove any number of counters from target (creature|permanent|artifact|planeswalker)( you control)?$/.exec(s))) return { form: 'any_kind', from: 'target', n: 'any', upTo: true };
  return null;
}

function read(e, a, def) {
  if (!e || e.op !== 'remove_counter') return null;
  const key = lc(e.text) + '|' + lc(a && a.text).length + '|' + ((def && def.name) || '') + '|' + (e.rdMove ? 'm' : '') + (e.rdBy || '');
  if (e.rd && e.rd.key === key) return e.rd;
  if (e.rd && e.rd.form === 'by' && e.rd.by === 'replacement') return e.rd;   // e3e415 (Magma Pummeler): a replacement's own words (read/replacement.js, read before this)
  let rd = null;
  if (e.rdMove) rd = { form: 'move' };
  else if (/^time travel(?:, then time travel)+\.?$/.test(lc(e.text || '').trim())) rd = { form: 'time_travel', n: lc(e.text).split('time travel').length - 1 };   // c5c34c (The Parting of the Ways II: effects.js remove_counter)
  else if (e.rdBy) rd = { form: 'by', by: e.rdBy };
  // c5c34c (Soul Echo): "Otherwise, target opponent may choose that for each 1 damage that would be dealt to you until your next upkeep,
  // you remove an echo counter from this enchantment instead.": a replacement on this player's damage until their next turn (effects.js
  // remove_counter 'dmg_ctr_instead', Game#dmgCtrInstead)
  else if (/^for each 1 damage that would be dealt to you until your next upkeep, you remove an? ([a-z]+) counter from (?:this enchantment|~) instead\.?$/.test(lc(e.text || '').trim())) rd = { form: 'dmg_ctr_instead', kind: /remove an? ([a-z]+) counter/.exec(lc(e.text))[1] };
  /* c5c34c (Cyclopean Tomb): "When this artifact is put into a graveyard from the battlefield, at the beginning of each of your upkeeps for
     the rest of the game, remove all mire counters from a land that a mire counter was put onto with this artifact but that a mire counter has
     not been removed from with this artifact.": a standing upkeep job of its controller's (effects.js remove_counter 'tomb_upkeep',
     Game#tombUpkeep; the lands it mired: effects.js put_counter wrap, o.mireBy) */
  else if (/^remove all ([a-z]+) counters from a land$/.test(lc(e.text || '').trim()) && /^at the beginning of each of your upkeeps for the rest of the game$/.test(lc(e.condition && e.condition.text).trim()) && /\bremove all ([a-z]+) counters from a land that an? \1 counter was put onto with this artifact but that an? \1 counter has not been removed from with this artifact\.?$/.test(lc((a && a.text) || (def && def.text) || '').trim())) rd = { form: 'tomb_upkeep', kind: /^remove all ([a-z]+) counters/.exec(lc(e.text).trim())[1], condRead: true };
  // c5c34c (Dr. McCoy, Surly Surgeon): a destroy replacement's "instead remove all +1/+1 counters from it and all damage already dealt to
  // it is healed": Game#counterSave does it (counterSaveOf below), not a remove_counter that runs
  else if (a && a.kind === 'replacement' && counterSaveOf(def)) rd = { form: 'by', by: 'counter_save' };
  else if (a && a.kind === 'replacement' && /^if a permanent with an? ([a-z]+) counter on it would untap during its controller'?s untap step, remove all \1 counters from it instead\.?$/.test(lc(a.text || '').trim())) rd = { form: 'by', by: 'untap_step' };   // c5c34c (Freyalise's Winds): Game#untapStep (read/restriction.js windUntap)
  // T326 (Spikeshell Harrier): "reduce that opponent's speed by 1. This effect can't reduce their speed below 1." after a bounce of an
  // opponent's permanent: that player's speed (effects.js remove_counter 'speed_down'; the "if" before it is read/branch.js that_opp_speed_max)
  else if (/^reduce that opponent'?s speed by 1\. this effect can'?t reduce their speed below 1\.?$/.test(lc(e.text || '').trim())) rd = { form: 'speed_down', n: 1, min: 1, condRead: false };
  // trip3 (Comet, Stellar Pup): a die result's loyalty change, "3 — [−1]" or "… then [−2]" after the damage: that many loyalty counters
  // from this planeswalker (the data's amount; a loyalty ability's own symbol, 606.4, as the put_counter "[+2]" beside it)
  else if (lc(e.counter_kind) === 'loyalty' && e.target && e.target.object && e.target.object.or_self && e.n && e.n.kind === 'fixed' && e.n.value > 0
    && (/^(?:\d+(?: or \d+)? — )?\[[\u2212-]\d+\]\.?$/.test(lc(e.text || '').trim()) || (!String(e.text || '').trim() && new RegExp('\\bthen \\[[\\u2212-]' + e.n.value + '\\]').test(lc(a && a.text)))))
    rd = { form: 'kind', from: 'self', kind: 'loyalty', n: e.n.value };
  // T326 batch E (Xenosquirrels): "After you roll a die, you may remove a +1/+1 counter from this creature. If you do, increase or
  // decrease the result by 1.": the cost of the die adjust its roll_die sub reads (read/roll_die.js 'adjust', def.diceAdjust; effects.js adjustDie)
  else if (/^after you roll a die, you may remove a \+1\/\+1 counter from this creature\. if you do, increase or decrease the result by 1\.?$/.test(lc(a && a.text).trim()) && ((a && a.effects) || []).some(x => x && x.op === 'branch' && [].concat(x.sub || []).some(y => y && y.op === 'roll_die'))) rd = { form: 'by', by: 'roll_die' };
  else {
    if (a && a.kind === 'triggered' && a.trigger && /^(?:attack|block|attack_or_block|attacks_or_blocks)$/.test(String(a.trigger.event || '')) && a.trigger.subject && a.trigger.subject.or_self && !e.rdSelfCombat) Object.defineProperty(e, 'rdSelfCombat', { value: true, enumerable: false, configurable: true, writable: true });   // (T326 Clockwork Beetle)
    if (a && a.kind === 'triggered' && /^at the beginning of the upkeep of enchanted creature's controller, /.test(lc(a.text || '')) && !e.rdHost) Object.defineProperty(e, 'rdHost', { value: true, enumerable: false });
    let own = PD.norm(e.text || '', def).replace(/\.$/, '').trim();
    // c5c34c (Ebon Praetor): the data gave the removal the ability's timing sentence ("Activate only during your upkeep …", read/activated.js):
    // no words of its own, so the ability's "remove" sentence
    if (/^activate only\b/.test(own) && a && a.kind === 'activated') own = '';
    if (/^only the controller of the enchanted creature may activate this ability\.?$/.test(own) && a && a.kind === 'activated') own = '';   // c5c34c (Merseine: read/any_activate.js)
    // c5 (Clockwork Vorrac): the data keeps only "at end of combat" of the Beetle's sentence: the whole clause from the ability's words
    if (own === 'at end of combat' && e.rdSelfCombat) { const fm = /\b(remove an? [+-]\d\/[+-]\d counter from (?:it|~|this creature) at end of combat)\.?$/.exec(lc(a.text || '')); if (fm) own = fm[1]; }
    if (/^(?:you may )?move any number of \+1\/\+1 counters from ~$/.test(own) && e.target && e.target.object && e.target.object.or_self) rd = { form: 'move_any' };
    let words = own;
    if (words && !readWords(words, e)) { const ss = PD.sentencesOf(e.text || '', def).flatMap(x => x.split(/,? then |\. if you do, /)).map(x => x.replace(/\.$/, '').replace(/^(?:then )?if [^,]*, /, '').replace(TAIL, '').trim()).filter(x => readWords(x, e)); if (ss.length === 1) words = ss[0]; }
    // b29 (Mabel, Bitter Recluse): the data cut the sentence short ("remove up to three counters"): the ability's sentence that begins
    // with those words ("… from another target creature or planeswalker"), when exactly one does and it reads
    if (words && !readWords(words, e) && a && a.text) { const ss = PD.sentencesOf(a.text, def).map(x => shortNorm(x.replace(/\.$/, '').replace(/^(?:when|whenever|at) [^,]+, /, ''), def).replace(TAIL, '').trim()).filter(x => x.startsWith(words + ' ') && readWords(x, e)); if (ss.length === 1) words = ss[0]; }
    if (!words) {
      // no words of its own: the ability's one "remove" sentence (several: the effect's place among this op's effects)
      const ss = PD.sentencesOf((a && a.text) || '', def).flatMap(x => x.split(/,? then |\. if you do, /)).map(x => shortNorm(x.replace(/\.$/, '').replace(/^(?:then )?if [^,]*, /, '').replace(/^otherwise, /, ''), def).replace(TAIL, '').trim()).flatMap(orHalves);
      // (T326, Enchanted River's Grasp: "When this Aura enters, tap enchanted creature and remove all counters from it": the
      // "remove" after the trigger's head and the step before it, as Honest Work's data gives it)
      const ss2 = ss.flatMap(x => /^(?:(?:when|whenever|at) [^,]+, )?(?:tap [a-z ]+|draw an additional card) and remove\b/.test(x)   // (T326 Midnight Oil: "draw an additional card and remove …")
         ? [x, x.split(/,? and (?=remove\b)/).slice(-1)[0]] : [x]);
      const mine = ss2.filter(x => /^(?:then )?(?:you may )?(?:remove\b|pay [^.]*\{e\})|loses all\b.*counters/.test(x));
      const all = listOf((a && a.effects) || [e], []).filter(x => x.op === 'remove_counter' && !x.text);
      words = mine[Math.min(Math.max(0, all.indexOf(e)), mine.length - 1)] || '';
    }
    if (!rd) {
      const may = /^(?:then )?you may /.test(words);
      // T326 day C (Cursed Recording): "Then if there are seven or more time counters on it, remove those counters and it deals 20
      // damage to you": "those counters" are the kind the condition names (the data gave no counter_kind)
      const ck = !e.counter_kind && /\b(?:there are|it has) [a-z0-9]+ or more ([a-z+\/0-9-]+) counters on (?:it|her|him|them|this [a-z]+|~), remove (?:those counters|them all|all of them)\b/.exec(lc(a && a.text));
      rd = readWords(words, ck ? Object.assign({}, e, { counter_kind: ck[1] }) : e);
      // "if it has ten or more point counters on it, remove them all": "them" are the counters the condition names
      if (rd) { if (may && rd.from !== 'each_any') rd.may = true; }   // (each_any: choosing none is the "may")
      else rd = { unread: words || lc(a && a.text) || '(no words)' };
    }
  }
  // T326 (Giant Oyster): "When this creature leaves the battlefield or becomes untapped, remove all -1/-1 counters from the creature.":
  // the creature its draw-step counters went on (effects.js remove_counter 'drained', put_counter 'drain_draw')
  if (rd && rd.form === 'kind' && rd.from === 'it' && rd.n === 'all' && /^remove all \S+ counters from the creature\.?$/i.test(String(e.text || '').trim()) && a && /^when (?:this creature|~) leaves the battlefield or becomes untapped, /i.test(String(a.text || '').trim()) && def && (def.abilities || []).some(b => /\bat the beginning of each of your draw steps, put an? \S+ counter on that creature\b/i.test(String((b && b.text) || '')))) rd = Object.assign({}, rd, { from: 'drained' });
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === 'remove_counter') read(e, a, def);
  }
  return def;
}
/** c5c34c (Dr. McCoy, Surly Surgeon): "If another creature you control with a +1/+1 counter on it would be destroyed, instead remove all
 *  +1/+1 counters from it and all damage already dealt to it is healed." (614.1a): the card's such replacement, or null. */
const SAVE_RE = /^if another creature you control with a \+1\/\+1 counter on it would be destroyed, instead remove all \+1\/\+1 counters from it and all damage already dealt to it is healed\.?$/;
function counterSaveOf(def) {
  if (!def) return null;
  if (def.rdCounterSave !== undefined) return def.rdCounterSave;
  const r = (def.replacements || []).find(x => x && x.a && x.a.replaces && x.a.replaces.event === 'destroy' && SAVE_RE.test(lc(x.a.text).trim())) || null;
  try { Object.defineProperty(def, 'rdCounterSave', { value: r ? { other: true, kind: '+1/+1' } : null, enumerable: false, configurable: true, writable: true }); } catch (_) { return r ? { other: true, kind: '+1/+1' } : null; }
  return def.rdCounterSave;
}
module.exports = { read, parse, readWords, counterSaveOf, SAVE_RE };
