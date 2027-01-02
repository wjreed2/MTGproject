'use strict';
// P31g trigger:state_trigger. The card data files under "state_trigger" the real state triggers of 603.8 ("When you control
// no Islands, sacrifice this creature") and many heads it had no event for. Read here, once, into rec.a.trigger.rdState;
// Game decides from those fields only:
//   { form: 'state' }                         a 603.8 state trigger: state-triggers.js turns the state into a test, checked by
//                                             Game#stateTriggers after every state-based-action check (never heard by _emit)
//   { form: 'eoc', hear: 'end_combat', fought }  "At end of combat[, if this creature attacked or blocked this combat]" (the
//                                             turn_ends reader's reading: Game#combatPhase emits end_combat, 511.1)
//   { form: 'daynight', hear: 'daynight', to }  "Whenever day becomes night or night becomes day" (to null: either change);
//                                             the data sometimes splits the pair into one record per direction (Brimstone
//                                             Vandal): each record then hears only its own change (to 'night' / 'day')
//   { form: 'case_solved', hear: 'case_solved' }  "and whenever you solve a Case" (effects.js solve, 719.3b)
//   { form: 'room', hear: 'room_unlocked' }   Eerie's "and whenever you fully unlock a Room" (Game#unlock)
//   { form: 'fights', hear: 'fights' }        "whenever one or more creatures you control fight" (effects.js fight)
//   { form: 'monarch' | 'ring' | 'dice' | 'coin' | 'dungeon' }   P31i: readEvent below
//   { unread, foreign: true }                 every other head (Attractions,
//                                             stickers, phasing, unattach, lose control, cumulative upkeep, ...): the lock
//                                             gives the card words:trigger:state_trigger; Game keeps the old path (aliasOf)
const ST = require('../state-triggers');
const EOC = require('./trigger_turn_ends');
const AWB = require('./trigger_gains_ability_word_bonus');
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['state_trigger']);

function readState(rec, def) {
  const a = rec.a, tr = a.trigger, t = lc(String(a.text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim();
  const cond = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, '');
  if (ST.read(rec, def || { name: '' })) return ST.condRead(rec) ? { form: 'state', hear: null, condRead: true } : { unread: 'condition: ' + cond, foreign: true };
  // e3e415 (Goblin Airbrusher, A Good Day to Pie): "Whenever you place a sticker, …" / "Whenever you put a name sticker on a creature, …":
  // no player here brings a sticker sheet (read/put_counter.js 'sticker'), so no sticker is placed and it never fires (hear null);
  // a data condition restating the head is read
  { const sm = /^whenever you (place an? (?:art |name |ability )?sticker|put an? (?:art |name |ability )?sticker on (?:a creature|this [a-z]+|~)), /.exec(t);
    if (sm && (!cond || cond.replace(/^whenever /, '') === 'you ' + sm[1])) return { form: 'sticker', hear: null, condRead: true }; }
  // t326 (Motion Sickness): "Whenever you visit an Attraction, …": no player here brings an Attraction deck (read/attraction.js, 701.51a),
  // so no Attraction is visited and it never fires (hear null); a data condition restating the head is read
  if (/^whenever you visit an attraction, /.test(t) && (!cond || cond === 'whenever you visit an attraction' || cond === 'you visit an attraction')) return { form: 'attraction', hear: null, condRead: true };
  // t326 (Evidence Examiner, Surveillance Monitor): "Whenever you collect evidence, …": kwaction.js perform emits 'collects_evidence'
  // (Game kernel event, game.js); a data condition restating the head is read
  if (/^whenever you collect evidence, /.test(t) && (!cond || cond === 'whenever you collect evidence' || cond === 'you collect evidence')) return { form: 'evidence', hear: 'collects_evidence', condRead: true };
  if (/^at end of combat\b/.test(t)) { const r = EOC.readEoc(rec); return r.unread ? { unread: r.unread, foreign: true } : Object.assign({ form: 'eoc' }, r); }
  if (/^whenever day becomes night or night becomes day, /.test(t)) {
    if (!cond || /^(?:whenever )?day becomes night or night becomes day$/.test(cond)) return { form: 'daynight', hear: 'daynight', to: null, condRead: true };
    if (/^(?:whenever )?day becomes night$/.test(cond)) return { form: 'daynight', hear: 'daynight', to: 'night', condRead: true };
    if (/^(?:whenever )?night becomes day$/.test(cond)) return { form: 'daynight', hear: 'daynight', to: 'day', condRead: true };
    return { unread: 'condition: ' + cond, foreign: true };
  }
  // e3e415 (Sylvan Echoes): "Whenever you clash and win, …": Game#clash queues it after a clash its controller won (as Marvo's
  // "whenever you win a clash", read/trigger_attack.js clashWon); never heard as an event
  if (/^whenever you clash and win, /.test(t) && (!cond || /^(?:whenever )?you clash and win$/.test(cond))) return { form: 'clash_won', hear: null, condRead: true };
  // e3e415 (Entangling Trap, Rebellion of the Flamekin): "Whenever you clash, …": Game#clash queues it for each clashing player's
  // permanents after the clash, evt.clashWon whether that player won (read/branch.js "if you won": clash_won_evt)
  if (/^whenever you clash, /.test(t) && (!cond || /^(?:whenever )?you clash$/.test(cond))) return { form: 'clash_any', hear: null, condRead: true };
  // e3e415 (Orcish Mine): "When the last <kind> counter is removed from this Aura, …": hears Game's counter_removed on its source as
  // the last of that kind leaves it (fits: none of that kind left)
  { const m = /^when the last ([a-z]+) counter is removed from this (?:aura|creature|artifact|enchantment|permanent|land), /.exec(t);
    if (m && (!cond || cond === 'when the last ' + m[1] + ' counter is removed from this ' + /from this ([a-z]+)/.exec(t)[1])) return { form: 'last_ctr', kind: m[1], hear: 'counter_removed', condRead: true }; }
  if (AWB.unlocksRoom(rec)) return { form: 'room', hear: 'room_unlocked', condRead: true };
  // t326 (Teferi's Imp, Shimmering Efreet, Warping Wurm, Ertai's Familiar): "whenever this creature phases in / out": Game#phaseSelf queues it
  if (/^(?:when(?:ever)? )?this creature phases (?:in|out)$/.test(cond) && /^when(?:ever)? this creature phases (?:in|out)\b/.test(t)) return { form: 'phase_self', hear: null, condRead: true };
  // c5 (Multani's Presence): "Whenever a spell you've cast is countered, …": Table#counter emits 'my_spell_countered' on the caster (not a copy)
  if (/^whenever a spell you'?ve cast is countered, /.test(t) && (!cond || /^(?:whenever )?a spell you'?ve cast is countered$/.test(cond))) return { form: 'my_countered', hear: 'my_spell_countered', condRead: true };
  // T326 (Rohirrim Chargers): "Whenever you exert a creature, …": Game emits 'exerts' as a creature of yours is exerted (701.39; evt.obj, that creature)
  if (/^whenever you exert a creature, /.test(t) && (!cond || /^(?:whenever )?you exert a creature$/.test(cond))) return { form: 'exerts', hear: 'exerts', condRead: true };
  // T326 (Neyith of the Dire Hunt: "Whenever one or more creatures you control fight or become blocked, …"): the fight half (effects.js fight
  // emits 'fights' to each fighter's controller, once a fight); the data's becomes_blocked record of the same words is the other half
  if (/^whenever one or more creatures you control fight or become blocked, /.test(t)) return { form: 'fights', hear: 'fights', condRead: true };
  // e2 (Mobilizer Mech): "whenever this Vehicle becomes crewed" filed here: Game#crew emits becomes_crewed (read/keyword.js BECOMES_CREWED)
  if (require('./keyword').BECOMES_CREWED.test(t)) return { form: 'crewed', hear: 'becomes_crewed', condRead: true };
  // T326 (Thought Lash: "When a player doesn't pay this enchantment's cumulative upkeep, that player exiles all cards from their
  // library."): its controller, the one who pays; cards.js (cumulative upkeep) puts it on the stack as the upkeep goes unpaid
  if (/^when a player doesn'?t pay (?:this (?:enchantment|artifact|creature|permanent)|~)'s cumulative upkeep, /.test(t) && def && def.keywords && def.keywords.has('cumulative upkeep')) return { form: 'cu_unpaid', hear: null, condRead: true };
  // e3 (Balduvian Fallen): "Whenever this creature's cumulative upkeep is paid, …": cards.js (cumulative upkeep) puts it on the
  // stack once the upkeep is paid (the mana's {B}/{R} kept as obj.cuSpent)
  if (/^whenever (?:this (?:enchantment|artifact|creature|permanent)|~)'s cumulative upkeep is paid, /.test(t) && def && def.keywords && def.keywords.has('cumulative upkeep')) return { form: 'cu_paid', hear: null, condRead: true };
  const ev = readEvent(t.replace(/^[a-z' ,-]+ — /, ''), cond, def);   // P31i: other events filed here (ability word dropped)
  if (ev) return ev;
  return { unread: t.split(',')[0].slice(0, 120), foreign: true };
}
// P31i: event heads the data files as state_trigger. Each hears an engine event; the condition is the head (or the "if" read here).
//   monarch  "whenever you / an opponent / a player become(s) the monarch[, if you were the monarch as the turn began]"
//            (becomes_monarch, Game#becomeMonarch; forwarded: evt.controller says whose)
//   ring     "whenever the Ring tempts you[, if you chose a creature other than ~ as your Ring-bearer]", "whenever you choose a
//            creature as your Ring-bearer" (ring_tempts, effects.js ringTempts; evt.obj = the Ring-bearer chosen, none: no creature)
//   dice     "whenever you roll one or more dice" (once per roll, 706: evt.batch; "the result" = the batch's total),
//            "whenever you roll a die's highest natural result" (each die: its natural result equals its sides),
//            "when you roll a natural 20" (natural: that face; T326 Critical Hit, from the graveyard)
//   coin     "whenever you / a player win(s) a coin flip" (coin_flip, filter.js flipCoins; each flip won); lost: "lose(s)", each flip lost
//   dungeon  "whenever you complete a dungeon" (dungeon_completed, dungeons.js complete)
function selfWord(w, def) {
  w = String(w || '').trim();
  if (/^(this creature|~)$/.test(w)) return true;
  const name = lc(def && (def.frontName || def.name)).split(' // ')[0];
  return !!name && w.length >= 3 && (name === w || name.split(/[ ,]+/)[0] === w);
}
function readEvent(t, cond, def) {
  let m;
  if ((m = /^whenever (you|an opponent|a player) becomes? the monarch(?:, (if you were the monarch as the turn began))?, /.exec(t))) {
    const who = m[1] === 'you' ? 'you' : m[1] === 'an opponent' ? 'opp' : 'any';
    const c = cond.replace(/^whenever /, '');
    if (c && !/^(?:you|an opponent|a player) becomes? the monarch$/.test(c) && c !== (m[2] || '-')) return { unread: 'condition: ' + cond, foreign: true };
    return { form: 'monarch', hear: 'becomes_monarch', who, wasMonarch: !!m[2], condRead: true };
  }
  if ((m = /^when(?:ever)? the ring tempts you(?:, if you chose a creature other than (.+?) as your ring-bearer)?, /.exec(t))) {
    if (m[1] && !selfWord(m[1], def)) return { unread: t.split(',').slice(0, 2).join(','), foreign: true };
    return { form: 'ring', hear: 'ring_tempts', bearer: !!m[1], other: !!m[1], condRead: true };
  }
  if (/^whenever you choose a creature as your ring-bearer, /.test(t)) return { form: 'ring', hear: 'ring_tempts', bearer: true, other: false, condRead: true };
  // T326 (Coffin Queen): "When this creature becomes untapped or you lose control of this creature, …": the control half (Game#takeControl
  // emits 'lost_control' about the permanent as it leaves its controller; the untap half is read/trigger_tap.js)
  if (/^when (?:this creature|~) becomes untapped or you lose control of (?:this creature|~), /.test(t) && /^you lose control of (?:this creature|~)$/.test(cond.replace(/^when /, ''))) return { form: 'lost_control', hear: 'lost_control', condRead: true };
  // T3 (Gustha's Scepter): "When you lose control of this artifact, …": Game#takeControl's 'lost_control', and the one Game#emit adds
  // as it leaves the battlefield (you no longer control it then either)
  if (/^when you lose control of (?:this (?:artifact|creature|enchantment|permanent)|~), /.test(t) && /^(?:when )?you lose control of (?:this (?:artifact|creature|enchantment|permanent)|~)$/.test(cond)) return { form: 'lost_control', hear: 'lost_control', condRead: true, left: true };
  // (trip3 Khârn the Betrayer: the card's own name, after its label word)
  { const nm = /^when you lose control of ([^,]+), /.exec(t), nc = /^(?:when )?you lose control of (.+)$/.exec(cond);
    if (nm && nc && nm[1] === nc[1] && selfWord(nm[1], def)) return { form: 'lost_control', hear: 'lost_control', condRead: true, left: true }; }
  // e2 (Zidane, Tantalus Thief): "Whenever an opponent gains control of a permanent from you, …": Game#takeControl's 'lost_control'
  // about a permanent of yours that an opponent took (evt.taker), once each
  if (/^whenever an opponent gains control of a permanent from you, /.test(t)) return { form: 'opp_took', hear: 'lost_control', condRead: true };
  // tw a2278 (Elusen, the Giving): "Whenever a player donates a permanent to another player, …": Game#takeControl's 'donated', emitted
  // by the player whose own spell or ability gave a permanent they controlled to another player (any player's)
  if (/^whenever a player donates a permanent to another player, /.test(t)) return { form: 'donated', hear: 'donated', condRead: true };
  // c5c34c (Risky Move): "When you gain control of this enchantment from another player, …": Game#takeControl's 'gained_control' about
  // this permanent, as it joins its new controller (also back to its owner from another player)
  if (/^when you gain control of this (?:enchantment|creature|artifact|permanent) from another player, /.test(t)) return { form: 'gained_control', hear: 'gained_control', condRead: true };
  // T326 (Case File Auditor): "When this creature enters and whenever you solve a Case, …": the second head, effects.js solve's 'case_solved'
  // (719.3b; the enters head is its own etb record)
  if (/^when (?:this creature|~) enters and whenever you solve a case, /.test(t) && (!cond || /^(?:whenever )?you solve a case$/.test(cond))) return { form: 'case_solved', hear: 'case_solved', condRead: true };
  // c5c34c (Curator of Sun's Creation): 'Whenever you discover, …': effects.js discover's 'discovered' (701.57c: found a card or not), evt.n its value
  if (/^whenever you discover, /.test(t)) return { form: 'discovered', hear: 'discovered', condRead: true };
  // c5c34c (Melkotian Adjudicator): 'Whenever you face a dilemma, …' ("as you choose one or more modes for a spell or ability"): Game's 'dilemma'
  if (/^whenever you face a dilemma, /.test(t)) return { form: 'dilemma', hear: 'dilemma', condRead: true };
  // c5c34c (Psychic Battle): "Whenever a player chooses one or more targets, …": Game#becameTargets's 'targets_chosen' (any player's)
  if (/^whenever a player chooses one or more targets, /.test(t) && (!cond || /^(?:whenever )?a player chooses one or more targets$/.test(cond))) return { form: 'targets', hear: 'targets_chosen', condRead: true };
  // b16 (Chira, All In): "Whenever you discard one or more cards at random, select one or more targets at random, choose one or more
  // modes at random, flip one or more coins, or roll one or more dice, …": a list of chance events, each heard once per batch
  // (a random discard: Game#discard's random flag; a coin, a roll). Random targets and modes have no event here, so they set off nothing.
  if ((m = /^whenever you ((?:(?:discard one or more cards at random|select one or more targets at random|choose one or more modes at random|flip one or more coins|roll one or more dice)(?:, (?:or )?| or ))+)/.exec(t)) && (m[1].match(/one or more/g) || []).length > 1) {
    const L = m[1], hear = [];
    if (/discard one or more cards at random/.test(L)) hear.push('discard');
    if (/flip one or more coins/.test(L)) hear.push('coin_flip');
    if (/roll one or more dice/.test(L)) hear.push('die_roll');
    if (hear.length) return { form: 'chance', hear, condRead: true };
  }
  if (/^whenever you roll one or more dice, /.test(t)) return { form: 'dice', hear: 'die_roll', some: true, condRead: true };
  if (/^whenever you roll to visit your attractions, /.test(t)) return { form: 'dice', hear: 'die_roll', visit: true, condRead: true };   // trip3 ("Lifetime" Pass Holder: only a roll to visit, 701.52a; effects.js evt.visit)
  if ((m = /^whenever you roll your (second|third|fourth|fifth) die each turn,? /.exec(t + ' '))) return { form: 'dice', hear: 'die_roll', nth: { second: 2, third: 3, fourth: 4, fifth: 5 }[m[1]], condRead: true };   // T326 (Resolute Veggiesaur: effects.js rollDiceN evt.nth)
  if (/^whenever you roll a die's highest natural result, /.test(t)) return { form: 'dice', hear: 'die_roll', highest: true, condRead: true };
  if ((m = /^whenever you roll an? (\d+) or (\d+), /.exec(t))) return { form: 'dice', hear: 'die_roll', oneOf: [+m[1], +m[2]], condRead: true };   // T326 (Atomwheel Acrobats: that roll, either result; fits)
  if ((m = /^whenever you roll an? (\d+) or higher, /.exec(t))) return { form: 'dice', hear: 'die_roll', min: +m[1], condRead: true };   // T326 (Monoxa, Midway Manager: the branch on these words checks the roll, filter.js)
  if ((m = /^whenever you roll an? (\d+), /.exec(t))) return { form: 'dice', hear: 'die_roll', exact: +m[1], condRead: true };   // T326 (Night Shift of the Living Dead: the branch on these words checks the roll, filter.js)
  if ((m = /^when(?:ever)? you roll a natural (\d+), /.exec(t))) return { form: 'dice', hear: 'die_roll', natural: +m[1], condRead: true };   // T326 (Critical Hit)
  if ((m = /^whenever (you|a player) wins? a coin flip, /.exec(t))) return { form: 'coin', hear: 'coin_flip', who: m[1] === 'you' ? 'you' : 'any', condRead: true };
  if ((m = /^whenever (you|a player) loses? a coin flip, /.exec(t))) return { form: 'coin', lost: true, hear: 'coin_flip', who: m[1] === 'you' ? 'you' : 'any', condRead: true };   // c5c34c (Karplusan Minotaur): each flip lost
  if (/^whenever you complete a dungeon, /.test(t)) return { form: 'dungeon', hear: 'dungeon_completed', condRead: true };
  // T171: "Whenever damage that would be dealt to you is prevented, put that many +1/+1 counters on this creature" (Selfless
  // Squire): each shield's prevention of damage to this player (prevent.js apply emits damage_prevented; evt.amount = that many)
  if (/^whenever damage that would be dealt to you is prevented, /.test(t) && (!cond || /^(?:whenever )?damage that would be dealt to you is prevented$/.test(cond))) return { form: 'prevented', hear: 'damage_prevented', condRead: true };
  // T175: "Whenever this Equipment becomes unattached from a permanent, sacrifice that permanent" (Grafted Exoskeleton, Grafted
  // Wargear, Stitcher's Graft): Game#stateTriggers sees the Equipment's host change (re-equipped, unattached, the host gone) and
  // Game#_emit 'ltb' the Equipment leaving while attached; evt.obj is the permanent it left (read/sacrifice_forced.js 'that')
  if ((m = /^whenever (this equipment|~|[a-z' ,-]+?) becomes unattached from an? (permanent|creature), /.exec(t)) && (m[1] === 'this equipment' || m[1] === '~' || selfWord(m[1], def))) {
    const c = cond.replace(/^whenever /, '');
    if (c && !/^(?:this equipment|~|[a-z' ,-]+?) becomes unattached from an? (?:permanent|creature)$/.test(c)) return { unread: 'condition: ' + cond, foreign: true };
    return { form: 'unattach', hear: null, creature: m[2] === 'creature', condRead: true };
  }
  // trip3 (The Most Dangerous Gamer): "Whenever you open an Attraction" / "Whenever you claim the prize of an Attraction": no player
  // has an Attraction deck (read/attraction.js), so neither ever happens; the trigger hears no event
  if (/^whenever you (?:open an attraction|claim the prize of an attraction), /.test(t) && (!cond || /^(?:whenever )?you (?:open an attraction|claim the prize of an attraction)$/.test(cond))) return { form: 'attraction', hear: null, condRead: true };
  return null;
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdState && tr.rdState.key === key) return tr.rdState;
  const rd = readState(rec, def);
  Object.defineProperty(rd, 'key', { value: key, enumerable: false });
  try { Object.defineProperty(tr, 'rdState', { value: rd, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
  return rd;
}
function parse(def) {
  for (const rec of (def && def.triggers) || []) {
    // T221: "Whenever this Equipment becomes unattached from a permanent, …" the data files under becomes_untapped (Grafted Wargear):
    // the record is this reader's 'unattach' (Game#unattachCheck), moved to state_trigger
    if (rec.a && rec.a.trigger && rec.a.trigger.event === 'becomes_untapped' && !rec.keyword && /^whenever (?:this equipment|~) becomes unattached from an? (?:permanent|creature), /.test(lc(String(rec.a.text || '').split('\n')[0]).trim())) rec.a.trigger.event = 'state_trigger';
    // T236: "Whenever the Ring tempts you, …" filed under gains_ability_word_bonus (Galadriel of Lothlorien): this reader's 'ring'
    // head (readEvent), moved to state_trigger; "When the Ring tempts you, return this card from your graveyard" stays (a graveyard trigger)
    if (rec.a && rec.a.trigger && rec.a.trigger.event === 'gains_ability_word_bonus' && !rec.keyword && /^when(?:ever)? the ring tempts you(?:, if you chose a creature other than [^,]+? as your ring-bearer)?, /.test(lc(String(rec.a.text || '').split('\n')[0]).replace(/\([^)]*\)/g, '').trim())) rec.a.trigger.event = 'state_trigger';
    if (!rec.a || !rec.a.trigger || !EVENTS.has(rec.a.trigger.event) || rec.keyword) continue;
    // T73: "When you unlock this door, …" filed as state_trigger (Mirror Room): the door's own trigger the etb reader reads
    // (read/trigger_etb.js door: Game#unlock, and a door cast as the Room enters, 709.5h); the record is moved to that event
    const t = lc(String(rec.a.text || '').split('\n')[0]).trim(), c = lc(rec.a.trigger.condition && rec.a.trigger.condition.text).trim().replace(/[.,]$/, '');
    if (/^when you unlock this door, /.test(t) && (!c || c === 'when you unlock this door')) { rec.a.trigger.event = 'etb'; rec.a.trigger.subject = Object.assign({}, rec.a.trigger.subject, { or_self: true }); continue; }
    read(rec, def);
  }
}
/** Whether the event fits the reading (the event's name already matched rd.hear). */
function fits(g, rd, evt, src) {
  if (rd.form === 'eoc') return EOC.fought(rd, evt, src);
  if (rd.form === 'daynight') return !rd.to || (evt && evt.to === rd.to);
  if (rd.form === 'room') return !!evt && evt.controller !== 'opp';
  if (rd.form === 'crewed') return !!evt && evt.obj === src;
  if (rd.form === 'last_ctr') return !!evt && evt.obj === src && evt.kind === rd.kind && !((src.counters || {})[rd.kind] > 0);   // (e3e415 Orcish Mine)
  if (rd.form === 'fights') return !!evt && evt.controller !== 'opp';   // (T326 Neyith)
  if (rd.form === 'evidence') return !!evt && evt.controller !== 'opp';   // (t326 Evidence Examiner, Surveillance Monitor: kwaction.js emits it to the collector)
  if (rd.form === 'exerts') return !!evt && evt.controller !== 'opp' && !!evt.obj;   // (T326 Rohirrim Chargers)
  if (rd.form === 'my_countered') return !!evt && evt.controller !== 'opp' && !!evt.obj;   // (c5 Multani's Presence)
  if (!evt) return false;
  if (rd.form === 'monarch') {
    if (rd.who === 'you' ? evt.controller === 'opp' : rd.who === 'opp' ? evt.controller !== 'opp' : false) return false;
    if (rd.wasMonarch) { const T = g.table; return !!(T && T.monarchAtTurn === g); }   // intervening if (603.4): the same on resolution (it cannot change this turn)
    return true;
  }
  if (rd.form === 'ring') return evt.controller !== 'opp' && (!rd.bearer || (!!evt.obj && (!rd.other || evt.obj !== src)));
  if (rd.form === 'dice') {
    if (evt.controller === 'opp') return false;
    if (rd.visit && !evt.visit) return false;   // trip3: a roll to visit your Attractions only
    if (rd.highest) return evt.amount != null && !!evt.sides && evt.amount === evt.sides;   // a natural result (adjustments come later)
    if (rd.natural) return evt.amount === rd.natural && !evt.planar;
    if (rd.nth) return evt.nth === rd.nth;   // T326 (Resolute Veggiesaur): this player's Nth die this turn
    if (rd.exact) return evt.amount === rd.exact && !evt.planar;   // trip3 (Complaints Clerk, Dee Kay: no branch re-checks the roll): each die with that result
    if (rd.oneOf) return evt.amount != null && rd.oneOf.includes(evt.amount);   // T326 (Atomwheel Acrobats): each die with one of those results   // "a natural 20": the die's own face (effects.js emits the roll before any adjustment)
    const b = evt.batch; if (!b) return true;                                                // one or more dice: once per roll (706.2)
    b.heard = b.heard || []; if (b.heard.some(([s, r]) => s === src && r === rd)) return false; b.heard.push([src, rd]); return true;
  }
  if (rd.form === 'chance') {
    if (!evt || evt.controller === 'opp') return false;
    if (evt.obj && evt.random === false) return false;   // a discard that was not at random
    const b = evt.dBatch || evt.batch; if (!b) return true;
    b.heard = b.heard || []; if (b.heard.some(([s, r]) => s === src && r === rd)) return false; b.heard.push([src, rd]); return true;
  }
  if (rd.form === 'lost_control') return evt.obj === src;   // T326 (Coffin Queen)
  if (rd.form === 'case_solved') return evt.controller !== 'opp';   // T326 (Case File Auditor): a Case of mine
  if (rd.form === 'discovered') return evt.controller !== 'opp';   // c5c34c (Curator of Sun's Creation)
  if (rd.form === 'dilemma') return evt.controller !== 'opp';   // c5c34c (Melkotian Adjudicator)
  if (rd.form === 'targets') return !!evt.itemCtx;   // c5c34c (Psychic Battle): any player's
  if (rd.form === 'gained_control') return evt.obj === src && evt.controller !== 'opp';   // c5c34c (Risky Move)
  if (rd.form === 'donated') return !!evt.obj && (src.home || g) === g;   // (tw Elusen, the Giving: any player's; the donated Elusen itself is heard by its new controller, not as the event's object)
  if (rd.form === 'opp_took') return evt.controller !== 'opp' && !!evt.taker && evt.taker !== g;   // e2 (Zidane)
  if (rd.form === 'coin') return (rd.lost ? evt.won === false : !!evt.won) && (rd.who === 'any' || evt.controller !== 'opp');
  if (rd.form === 'dungeon') return evt.controller !== 'opp';
  if (rd.form === 'prevented') return evt.controller !== 'opp' && evt.amount > 0;
  return false;
}
function synth(g, src, rec) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  if (rd.form === 'eoc') return { h: g, ev: 'end_combat', payload: { controller: 'you', fought: [src] } };
  if (rd.form === 'daynight') return { h: g, ev: 'daynight', payload: { to: rd.to || 'night' } };
  if (rd.form === 'monarch') { const o = g.opps && g.opps.find(p => p.game && !p.game.eliminated); return rd.who === 'opp' ? (o ? { h: g, ev: 'becomes_monarch', payload: { controller: 'opp', opp: o } } : null) : { h: g, ev: 'becomes_monarch', payload: { controller: 'you' } }; }
  if (rd.form === 'ring') { const c = g.bf.find(o => o !== src && g.isCreature(o)) || (g.isCreature(src) && !rd.other ? src : null); return rd.bearer && !c ? null : { h: g, ev: 'ring_tempts', payload: { obj: c || undefined, controller: 'you' } }; }
  if (rd.form === 'dice') return { h: g, ev: 'die_roll', payload: { amount: 6, sides: 6, controller: 'you', batch: { rolls: [6], sum: 6, sides: 6 } } };
  if (rd.form === 'chance') return { h: g, ev: 'die_roll', payload: { amount: 3, sides: 6, controller: 'you', batch: { rolls: [3], sum: 3, sides: 6 } } };
  if (rd.form === 'coin') return { h: g, ev: 'coin_flip', payload: { won: !rd.lost, controller: 'you' } };
  if (rd.form === 'dungeon') return { h: g, ev: 'dungeon_completed', payload: { controller: 'you' } };
  if (rd.form === 'targets') return { h: g, ev: 'targets_chosen', payload: { controller: 'you', chooser: g, itemCtx: {} } };
  if (rd.form === 'prevented') return { h: g, ev: 'damage_prevented', payload: { controller: 'you', amount: 2 } };
  return null;
}
/** P31i: "one or more dice ... equal to the result": the roll's total (706.2), as ctx.evt.amount. */
function diceTotal(rd, evt) { return rd && rd.form === 'dice' && rd.some && evt && evt.batch ? evt.batch.sum : null; }
module.exports = { read, parse, fits, synth, diceTotal, EVENTS };
