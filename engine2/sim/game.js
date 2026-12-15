'use strict';
// FIX5: can groups [{ n, cands }] each be paid with different permanents? (a greedy plan, the scarcest group first)
function sacGroupsPlan(groups) {
  const used = new Set();
  for (const gp of groups.slice().sort((a, b) => a.cands.length - b.cands.length)) {
    const free = gp.cands.filter(o => !used.has(o));
    if (free.length < gp.n) return false;
    // (take the ones the fewest other groups want)
    free.sort((a, b) => groups.filter(x => x.cands.includes(a)).length - groups.filter(x => x.cands.includes(b)).length);
    for (const o of free.slice(0, gp.n)) used.add(o);
  }
  return true;
}
/** FIX5: pay the groups, each in turn (the pilot / the person picks each); a permanent paid for one is not offered for the next. */
function sacGroupsPay(g, groups, obj) {
  const taken = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const grp = groups[gi], rest = groups.slice(gi + 1);
    // only what leaves the later groups payable (118.3)
    const live = grp.cands.filter(o => o.zone === 'battlefield' && !taken.includes(o) && sacGroupsPlan(rest.map(r => ({ n: r.n, cands: r.cands.filter(x => x !== o && !taken.includes(x)) }))));
    const gone = (g.pilot.chooseSacrifice(g, live, grp.n, obj) || []).filter(o => live.includes(o)).slice(0, grp.n);
    for (const o of live) { if (gone.length >= grp.n) break; if (!gone.includes(o)) gone.push(o); }
    taken.push(...gone);
  }
  for (const o of taken) g.sacrifice(o);
  return taken;
}
const RB = require('./read/branch');   // P7: conditions read once (cond.rd)
// T46: the condition "Otherwise" on a static effect, as the negation of the static's first condition (filter.js evalRd 'not'), made once
const notCond = (c, of) => c._not || Object.defineProperty(c, '_not', { value: { text: c.text, rd: { k: 'not', of, _key: String(c.text == null ? '' : c.text) } } })._not;
const RM = require('./read/add_mana');
const RMODAL = require('./read/modal');   // P43: modal effects read once (e.rd)
// engine2/sim — the goldfish kernel: one player ("you") against three silent opponents.
//
// Runs entirely from CardIR (no oracle-text regex on cards; the only text read is the
// IR's own anchored residue via filter.js). There is no stack: with no opposing actions,
// triggers resolve FIFO as soon as the current action finishes. Anything the kernel
// cannot execute is skipped and recorded in `game.skips` — never guessed.
//
// The kernel makes no decisions. Every choice goes through `pilot` (see pilot.js), and
// every state change is narrated through `note()` — the seam a future tabletop UI or a
// human pilot plugs into.

const M = require('./mana'); const { parseCost, cloneCost, phyWay, twoWay, planPayment, spentNeeds, costsFor } = M;
const { keywordTriggerRecs, tokenDef, copyFace, cloneIR, KEYWORDS_MODELLED, KEYWORDS_MOOT, KEYWORDS_SPELLED, keywordSpelled, isManaAbility } = require('./cards');
const F = require('./filter');
const RD_KW_K4 = require('./read/keyword');
const RPC = require('./read/put_counter');
const DE = require('./damage-events');
const DMG_EVENTS = require('./read/trigger_damage').EVENTS;   // P30
const BE = require('./block-events');
const WARD = require('./ward');
const ROLES = require('./roles');
const K7C = require('./k7c');
const K7D = require('./k7d');
const K7E = require('./k7e');
const GIFT = require('./gift');
const COPIES = require('./copies');
const BLANK = require('./blank');
const LAY = require('./layers');           // P23: types, colours, abilities lost and base size, by layer and timestamp (613)
const PUMP = require('./read/pump');
const RC = require('./read/cost');   // P32: cost lines and cost effects read once
const ST = require('./state-triggers');
const effects = require('./effects');
const COV = require('./coverage');
const AURA_KEY = { op: 'aura_target' };          // an Aura spell's target in its ctx.picked / ctx.tpPick
const R = require('./rules');
const PV = require('./prevent');
const PD = require('./read/prevent_damage');
const RR = require('./read/replacement');   // P22: replacement abilities read once (a.rdRep, def.rdReps)
const RD_GK = require('./read/grant_keyword');
const RS = require('./read/restriction');
// T33: "Damage isn't removed from this creature during cleanup steps" (Ancient Adamantoise, def.rdr.keepsDamage; 514.2)
const keepsDamage = o => !!(o && !o.neutered && !o.faceDown && o.def && RS.rdr(o.def).keepsDamage);
const SA = require('./read/spend_any');   // T1: "spend mana as though it were mana of any color" (Game#spendAnyFor)
const RDI = require('./read/discard');   // P18: discards (Game#discard: madness, an opponent's discard replaced)
const RL = require('./read/gain_life');   // P14: life replacements read once (e.rd.mod: twice, plus N, none, lose instead)
const TE = require('./read/trigger_etb');
const XT = require('./read/extra_trigger');   // P55d: src_trigger_extra (srcFits)
const TFACE = require('./read/trigger_face');   // P47: transforms / turned-face-up triggers, read once (rec.a.trigger.rdFace)
const STEP = { upkeep: require('./read/trigger_upkeep'), draw_step: require('./read/trigger_draw_step'), begin_combat: require('./read/trigger_begin_combat'), end_step: require('./read/trigger_end_step') };   // P31: step triggers, read once (rec.a.trigger.rdStep)
const TLF = require('./read/trigger_landfall');
const TBT = require('./read/trigger_becomes_target');
const TDR = require('./read/trigger_draw');
const TLIFE = require('./read/trigger_life');   // P31c: life gained / lost triggers, read once (rec.a.trigger.rdLife)
const TCTR = require('./read/trigger_counter_placed');   // P31e: counter triggers, read once (rec.a.trigger.rdCtr)
const TGYL = require('./read/trigger_leaves_graveyard');   // P31e: leaves-your-graveyard triggers (rec.a.trigger.rdGyL)
const TMON = require('./read/trigger_becomes_monstrous');   // P31e (rec.a.trigger.rdMon)
const TEXPL = require('./read/trigger_exploits');
const TEXPR = require('./read/trigger_explores');   // POOLB (rec.a.trigger.rdExplores)   // K5 (rec.a.trigger.rdExploits)
const TPLOT = require('./read/trigger_plotted');   // P31e (rec.a.trigger.rdPlot)
const TSRCH = require('./read/trigger_searches_library');   // P31e (rec.a.trigger.rdSrch)
const TCRIME = require('./read/trigger_commits_crime');
const P31F = { token_created: require('./read/trigger_token_created'), exiled: require('./read/trigger_exiled'), activates_ability: require('./read/trigger_activates_ability'), shuffles: require('./read/trigger_shuffles'), turn_ends: require('./read/trigger_turn_ends'), state_trigger: require('./read/trigger_state_trigger'), connives: require('./read/trigger_connives'), becomes_attached: require('./read/trigger_becomes_attached'), counter_removed: require('./read/trigger_counter_removed') };   // T227: rdConn   // P31g: rec.a.trigger.rdState   // P31f: rec.a.trigger.rdTok / rdExl / rdAct / rdShuf / rdEoc   // P31e (rec.a.trigger.rdCrime)
const TMAIN = require('./read/trigger_main_phase');   // P31e: main phase triggers (main_phase / turn_begins), read once (rec.a.trigger.rdMain)
const TDIS = require('./read/trigger_discard');   // P31d: discard / cycle triggers, read once (rec.a.trigger.rdDiscard)
const TTAP = require('./read/trigger_tap');   // P31c: becomes tapped / untapped / tapped for mana triggers, read once (rec.a.trigger.rdTap)
const RAA = require('./read/any_activate');   // T158: "Any player may activate this ability"
const TATK = require('./read/trigger_attack');   // P28: attack / unblocked triggers, read once (rec.a.trigger.rdAtk)
const RML = require('./read/mill'), RSCT = require('./read/scry');   // P46: mill / scry / surveil trigger heads
const TLV = require('./read/trigger_leave');   // P27: dies / leaves-the-battlefield / put-into-a-graveyard / sacrifice triggers, read once (rec.a.trigger.rdLeave)   // P31b: draw triggers, read once (rec.a.trigger.rdDraw)   // P31b: becomes-target triggers, read once (rec.a.trigger.rdTgt)   // P31: landfall triggers, read once (rec.a.trigger.rdLand)
const CS = require('./read/trigger_cast_spell');   // P29: when a cast trigger fires, read once (rec.a.trigger.rdCast)   // P12: when an enters-the-battlefield trigger fires, read once (rec.a.trigger.rdEtb)
const RA = require('./read/activated');   // P11: activated abilities' costs and timing read once (a.rd)   // P8: restriction wordings read once (e.rd, def.rdr)
const RKW = require('./read/keyword');   // P38b: printed keywords read once (def.rdKw)
const GA = require('./read/grant_ability');   // P24: granted abilities, read once (e.rd)
const { makeOpponent } = require('./opponent');

const START_LIFE = 40, OPPONENTS = 3, MAX_HAND = 7;
const EMPTY_KW = new Set();
const SPELL_DMG_KW = ['lifelink', 'deathtouch'];
const SPELL_GAINED_DMG_KW = ['wither', 'infect', 'lifelink', 'deathtouch'];   // T289: Game#srcKw, a spell's gainedKws   // T194: damage keywords a static can give spells (Game#srcKw)
const KEYWORD_COUNTERS = new Set(['flying', 'first strike', 'double strike', 'deathtouch', 'decayed', 'exalted', 'haste', 'hexproof', 'indestructible', 'lifelink', 'menace', 'reach', 'shadow', 'trample', 'vigilance']);   // 122.1b
const MAX_MANA_PER_SOURCE = 60, MAX_COUNTERS = 1e9;
const PERMANENT_TYPE_SET = new Set(['artifact', 'creature', 'enchantment', 'planeswalker', 'battle']);
const P50_ALT = new Set(['flashback', 'madness', 'foretell', 'miracle']);   // K6: miracle   // P50: their costs from read/keyword.js (Game#spellCost)
const RETURN_ALT = new Set(['web-slinging', 'beam me up']);   // POOLA: read/keyword.js rd { cost, parts, zone }
const K2_ALT = new Set(['dash', 'blitz', 'overload', 'escape']);   // K2: their costs from read/keyword.js k2Cost (Game#spellCost); unread: the data's (play kept, the lock keeps the card out)   // P50: their costs from read/keyword.js (Game#spellCost)
const ALT_MODES = new Set(['evoke', 'dash', 'blitz', 'spectacle', 'surge', 'suspend', 'madness', 'miracle', 'overload', 'mutate', 'foretell', 'bestow', 'awaken']);
// Ways to cast a card that a commander may use from the command zone (the commander tax is owed on each).
const COMMAND_MODES = new Set(['command', 'granted', 'mutate', 'bestow', 'prototype', 'freerunning', 'impending']);
// Overload: every "target" becomes "each".
const overloaded = effs => (effs || []).map(e => {
  // T213: "target player / target opponent" becomes "each player / each opponent" (702.96b; Mind Rake: each player discards two)
  if (e.target && !e.target.object && e.target.n_targets && /^target_(player|opponent)$/.test(e.target.who || '')) { const each = e.target.who === 'target_player' ? 'each_player' : 'each_opponent'; const c = Object.assign({}, e, { target: Object.assign({}, e.target, { who: each, n_targets: null }) }); if (e.rd && e.rd.who === e.target.who) c.rd = Object.assign({}, e.rd, { who: each, key: null }); else delete c.rd; return c; }
  if (!(e.target && e.target.object && e.target.n_targets)) return e; const c = Object.assign({}, e, { target: Object.assign({}, e.target, { n_targets: null, up_to: false, object: Object.assign({}, e.target.object, { all: true }) }) }); if (e.op === 'damage') delete c.rd; if ((e.op === 'set_pt' || e.op === 'change_type') && e.rd && e.rd.form === 'shape' && e.rd.scope && e.rd.scope.k === 'target') { const f = e.rd.scope.filter || {}; c.rd = Object.assign({}, e.rd, { scope: { k: 'each', filter: f, whose: f.controller === 'you' ? 'you' : f.controller === 'opp' ? 'opp' : 'any', other: !!e.rd.scope.other } }); } /* T247: a shape's target becomes each permanent its filter names (Scale Up, Rise and Shine) */ if (e.op === 'tap' && e.rd && e.rd.form === 'target' && !e.rd.ofPlayer && !e.rd.eachOpp) c.rd = Object.assign({}, e.rd, { form: 'all', n: null, upTo: false, key: null }); return c; });   // (T213: tap's 'all' form, the target's own group and whose: Blustersquall)   // T3: damage re-reads its "each" form (its cached rd is the one-target reading)
const MAX_PERMANENTS = 300, MAX_TRIGGERS_PER_FLUSH = 20000;
const STATIC_OPS = new Set(['pump', 'grant_keyword', 'set_pt', 'cost_reduction']);
// Static ops that cannot change a goldfish result (they only constrain or inform).
const STATIC_MOOT = new Set(['restriction', 'cost_increase', 'reveal', 'look_at']);

// "If a card [or token] would be put into your / a / an opponent's graveyard from anywhere, exile it instead."
const WORDN = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** An equip ability that costs {1} less for each colour of its target (Dragonfire Blade). */
/**
 * "Exile three cards from your graveyard" / "Exile X creature cards from your graveyard" / "Exile two cards from your
 * graveyard and this creature" as an ability cost: { n | x, kind, self }. null = not this shape; { bad } = a kind of
 * card it cannot read (stays flagged).
 */
const gyKindOk = (kind, o) => !kind || (kind === 'legendary' ? !!o.def.isLegendary : o.def.types.has(kind));

/**
 * An activation cost "Remove N <kind> counters from this permanent" (cost.remove_counter: "charge counter", "+1/+1",
 * "two +1/+1 counters", "a counter from this creature"): { kind, n } on `obj` now, or null. "a counter" (no kind) is
 * any kind it has: the one it has most of.
 */

/**
 * A permanent's own "You have no maximum hand size" (its static, or its printed line when the extraction dropped it —
 * Thought Vessel); never a quoted one (an emblem a planeswalker gives, an ability it grants).
 */
function noMaxHandDef(d) {
  if (d._noMax !== undefined) return d._noMax;
  const unq = String(d.text || '').replace(/"[^"]*"/g, '');
  return (d._noMax = /(?:^|\n|\. )you have no maximum hand size\b/i.test(unq) || (d.statics || []).some(rec => /^you have no maximum hand size\.?$/i.test(String(rec.a.text || '').trim())));
}
/**
 * A static grant_keyword applied to a permanent's characteristics (read once: engine2/sim/read/grant_keyword.js). The
 * keyword, and for protection its quality (ch.prot: "from black and from green"; "the chosen color" = the source's choice).
 */
/** A grant that is not a keyword on a permanent: the player's, cards' in a zone, spells', a cast permission, or unread. */
const CARD_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'];
const KW_COUNTED = new Set(['myriad', 'mentor', 'rampage', 'annihilator', 'afterlife', 'hideaway', 'dethrone', 'training', 'enlist', 'for mirrodin!']);   // K3: kwInstances counts their printed instances from read/keyword.js (K8: rampage … for mirrodin!)
const KW_NUM_READ = new Set(['rampage', 'annihilator', 'afterlife', 'hideaway']);   // K8: kwParams takes their printed number from read/keyword.js rd.param
const KW_TRIG = new Set(['annihilator', 'extort', 'evolve', 'melee', 'dethrone', 'vanishing', 'renown', 'frenzy', 'prowess', 'provoke']);   // (T133: granted provoke, Hunter Sliver)
const offPermanent = rd => !!rd && (!!rd.unread || /^player_/.test(rd.form) || rd.form === 'card_grant' || rd.form === 'read_elsewhere' || rd.form === 'spell_kw' || rd.form === 'card_suspend' || rd.form === 'spell_next' || rd.form === 'spell_turn' || rd.form === 'fb_turn' || rd.form === 'fb_target' || rd.form === 'plotted' || rd.form === 'cast_flash' || rd.form === 'flash_turn');
const TYPE_PLURAL = { creature: 'creatures', artifact: 'artifacts', enchantment: 'enchantments', instant: 'instants', sorcery: 'sorceries', planeswalker: 'planeswalkers', land: 'lands', battle: 'battles', kindred: 'kindred' };
function grantStatic(ch, rd, src) {
  if (!rd || offPermanent(rd)) return;
  if (rd.form === 'hexproof_from') { const c = rd.hexFrom === 'chosen' ? src && src.chosenColor : rd.hexFrom; if (c) (ch.hexFrom = ch.hexFrom || []).push(c); return; }
  ch.keywords.add(rd.kw);
  if (rd.form === 'protection') {
    const plural = t => (/(?:f|fe)$/.test(t) ? t.replace(/fe?$/, 'ves') : /(?:s|x|ch|sh)$/.test(t) ? t + 'es' : t + 's');      // table.protHits reads "from <Type>s" as a creature type
    const cp = rd.protChosenPlayer && src && src.chosenPlayer, cpName = cp ? (cp.game ? cp.game.name : cp.name) : null;
    const q = rd.protChosenPlayer ? (cpName ? 'from seat:' + cpName : null) : rd.protChosenCreatureType ? (src && src.chosenType ? 'from ' + plural(String(src.chosenType).toLowerCase()) : null) : rd.protChosenType ? (src && src.chosenCardType ? 'from ' + TYPE_PLURAL[src.chosenCardType] : null) : rd.protChoose ? (src && src.chosenColor ? 'from ' + ({ W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' })[src.chosenColor] : null) : rd.prot;
    if (q) { (ch.prot = ch.prot || []).push(q); (ch.protSrc = ch.protSrc || [])[ch.prot.length - 1] = src; }
  }
  // the number of a granted annihilator / crew / mobilize instance (Game#kwParamList)
  if (rd.n != null || rd.mobilize != null) { const kp = ch.kwParam || (ch.kwParam = {}); (kp[rd.kw] = kp[rd.kw] || []).push(rd.mobilize != null ? rd.mobilize : rd.n); }
}
/** T45: life every mana ability of this permanent costs on top of its own cost (read/cost.js scope 'self_mana'). */
function manaLifeOf(d) {
  if (d._manaLife !== undefined) return d._manaLife;
  let n = 0; for (const r of d.statics || []) for (const e of ((r.a || r).effects || [])) if (e && e.op === 'cost_increase' && e.rd && e.rd.scope === 'self_mana') n += e.rd.life || 0;
  Object.defineProperty(d, '_manaLife', { value: n, enumerable: false, configurable: true }); return n;
}
class Game {
  // CR 722 (T42): "You control target player during that player's next turn" (Mindslaver). While this seat's turn is controlled
  // (Table#_ctlTurn sets turnCtl = { by }), every decision the engine hands this seat's pilot is made by the controller's
  // pilot (the person's prompts when the controller is the person's seat), still for this seat's own cards and resources
  // (CR 722). It ends with that turn, or when the controller leaves the game (800.4a).
  get pilot() { const c = this.turnCtl; return c && !c.by.eliminated ? c.by._pilot : this._pilot; }
  set pilot(v) { this._pilot = v; }
  /** Are this seat's decisions the person's right now (their own seat, or a seat the person controls this turn)? */
  get isHuman() { const c = this.turnCtl; return !!(c && !c.by.eliminated ? c.by._person : this._person); }
  set isHuman(v) { this._person = !!v; }
  /** Is this the person's own seat (whoever is making its decisions this turn)? */
  get personSeat() { return !!this._person; }
  constructor(deck, opts) {
    this.opts = Object.assign({ maxTurns: 20, interaction: 'hold', trace: false, opponents: 'typical' }, opts);
    // Who sits across the table: null = silent goldfish opponents; otherwise a policy (opponent.js).
    this.opponent = this.opts.opponent !== undefined ? this.opts.opponent : (this.opts.opponents === 'silent' ? null : makeOpponent());
    this.actingOpp = null; this.thatOpp = null;
    this.rng = this.opts.rng || Math.random;
    this.pilot = this.opts.pilot;
    this.identity = deck.identity || 'C';
    this.chosenType = deck.chosenType || null;
    this.deckDefs = deck.unique || [];
    this.deckRef = deck;
    this.uid = 0; this.epoch = 0; this._cache = { epoch: -1 };
    this.turn = 0; this.phase = 'setup'; this.over = false; this.won = false; this.winTurn = null; this.winReason = null;
    this.skips = new Map(); this.skipCounts = new Map(); this.exercised = new Map(); this.audited = new Set(); this.log = [];
    this.queue = []; this.endStep = []; this.afterCombat = []; this.extraCombats = 0; this.combat = null;
    this.stats = { damageByTurn: [], castByTurn: [], manaSpentByTurn: [], mulligans: 0, commanderTurn: null };
    this.you = { life: START_LIFE, library: [], hand: [], battlefield: [], graveyard: [], exile: [], command: [],
      pool: [], landsPlayed: 0, landPlays: 1, commanderCasts: 0, extraTurns: 0, spellsThisTurn: 0,
      monarch: false, blessing: false, drawnThisTurn: 0 };
    // T23: energy paid or lost this turn ("Activate only if you've paid or lost four or more {E} this turn": Izzet
    // Generatorium; 107.14). Every site that pays or removes energy writes you.pcounters.energy: each drop is counted for this
    // turn (energyLostNow). The object is made once and kept (code holds `pc = you.pcounters = you.pcounters || {}`); another
    // object assigned is copied into a fresh tracked one.
    { const me = this; const wrap = o => { if (o && o.__trk) return o; const w = {}; let e = 0;
        Object.defineProperty(w, '__trk', { value: true, enumerable: false });
        Object.defineProperty(w, 'energy', { enumerable: true, configurable: true, get() { return e; },
          set(v) { v = +v || 0; if (v < e) { const k = me.table ? me.table.turnId() : me.turnKey; if (me.energyLostKey !== k) { me.energyLostKey = k; me.energyLost = 0; } me.energyLost += e - v; } e = v; } });
        for (const [k, v] of Object.entries(o || {})) w[k] = v; return w; };
      let pc = wrap({});
      Object.defineProperty(this.you, 'pcounters', { enumerable: true, configurable: true, get() { return pc; }, set(v) { pc = wrap(v); } }); }
    // "You have no maximum hand size" (402.2): while a permanent you control says so (Reliquary Tower, Triskaidekaphile — a
    // static ability, gone when it leaves or loses its abilities), or for good once something sets it (an emblem).
    { const me = this; let set = false;
      Object.defineProperty(this.you, 'noMaxHand', { enumerable: true, configurable: true,
        get() { return set || me.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && !o.neutered && !o.blank && noMaxHandDef(o.def)); },
        set(v) { set = !!v; } }); }
    this.diedThisTurn = 0; this.attackedThisTurn = false; this.castNames = new Set();
    this.opps = [];
    for (let i = 0; i < OPPONENTS; i++) this.opps.push({ i, life: START_LIFE, poison: 0, cmdDmg: 0, library: 99 - 7, dead: false,
      hand: 7, lands: 0, mana: 0, creatures: 0, drawnTurn: 0, spellsTurn: 0 });
    // Subtypes and card names this game can talk about (for reading "Forest card", "an Urza's Mine").
    this.knownSubs = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'treasure', 'food', 'clue', 'aura', 'equipment', 'vehicle', 'saga']);
    this.knownNames = new Set();
    for (const def of (deck.unique || deck.defs).concat(deck.commander ? [deck.commander] : [])) {
      for (const sub of def.subLc) this.knownSubs.add(sub);
      this.knownNames.add(def.name.toLowerCase());
      if (def.backDef) for (const sub of def.backDef.subLc) this.knownSubs.add(sub);
    }
    this.oppLossTurn = 0; this.tokensThisTurn = 0; this.lifeGainTurn = 0;
    for (const def of deck.defs) this.you.library.push(this.newObj(def, 'library'));
    this.commander = deck.commander ? this.newObj(deck.commander, 'command') : null;
    if (this.commander) { this.commander.isCommander = true; this.you.command.push(this.commander); }
    // a second commander (partner with, 903.3c): its own command-zone object, its own tax (903.8) and commander damage (903.10a)
    this.commander2 = deck.commander2 ? this.newObj(deck.commander2, 'command') : null;
    if (this.commander2) { this.commander2.isCommander = true; this.you.command.push(this.commander2); }
  }

  // ── bookkeeping ───────────────────────────────────────────────────────────
  get bf() { return this.you.battlefield; }
  newObj(def, zone) {
    return { id: ++this.uid, home: this, def, zone, tapped: false, sick: false, counters: null, damage: 0, mods: null,
      attachedTo: null, isToken: !!def.isToken, isCommander: false, attacking: false, used: null, playableUntil: 0 };
  }
  /** T23: energy this player paid or lost this turn (the you.pcounters tracker above). */
  energyLostNow() { const k = this.table ? this.table.turnId() : this.turnKey; return this.energyLostKey === k ? this.energyLost || 0 : 0; }
  dirty() { this.epoch++; if (this.table) this.table.epoch++; }
  note(text) { if (this.opts.trace) this.log.push({ turn: this.turn, phase: this.phase, text: this.tag ? this.tag + text : text }); }
  // ── at a table of real players (table.js) ────────────────────────────────
  /** Does this object belong to another player? */
  // RF3: the one player "that player controls" means while an ability is announced / resolved (effects.js announce, runList).
  // Kept on the table: a filter may be matched against an object's own Game (o.home), not the controller's.
  get thatBound() { return this.table ? this.table._thatBound || null : this._thatBound || null; }
  set thatBound(v) { if (this.table) this.table._thatBound = v; else this._thatBound = v; }
  isForeign(obj) { return !!obj.oppOwned || (!!obj.home && obj.home !== this); }
  /** Every permanent the other living players control. */
  foreignBf() { const out = []; if (this.table) for (const p of this.opps) if (!p.dead && !p.game.shielded) for (const o of p.game.bf) out.push(o); return out; }
  skip(name, reason) {
    if (this.quietSkips) return;            // effects.announce reading an untargeted clause ahead of time: not a gap of its own
    let s = this.skips.get(name);
    if (!s) this.skips.set(name, (s = new Set()));
    s.add(reason);
    const k = name + '\u0001' + reason;
    this.skipCounts.set(k, (this.skipCounts.get(k) || 0) + 1);
  }
  /** A card got the chance to run its text this game (cast, entered, or an ability of it resolved). */
  exercise(def) { if (def && def.name && !def.faceDown) this.exercised.set(def.name, def.oracleId || null); }
  /**
   * Everything this seat's engine did not read this game, with card identity, in one place:
   * [{ name, oracle_id, reason, count }]. Used by the batch report and the live playtest
   * (lib/sim-unread.js) alike. `exercised` lists the cards that had the chance to run.
   */
  unread() {
    const ids = new Map();
    for (const d of this.deckDefs || []) if (d && d.oracleId) ids.set(d.name, d.oracleId);
    for (const [n, id] of this.exercised) if (id) ids.set(n, id);
    const rows = [];
    for (const [k, count] of this.skipCounts) { const i = k.indexOf('\u0001'); const name = k.slice(0, i); rows.push({ name, oracle_id: ids.get(name) || null, reason: k.slice(i + 1), count }); }
    return { rows, exercised: [...this.exercised].map(([name, oracle_id]) => ({ name, oracle_id: oracle_id || ids.get(name) || null })) };
  }
  /** Is this ability switched on? (Class enchantments gate abilities behind their level.) */
  /** P24: holder → granted trigger records whose head is about other objects (read/grant_ability.js watch), or null. */
  watchGrantRecs() {
    let m = null;
    for (const k of this.grants('grantTriggers')) {
      if (!k.watch || k.src.neutered) continue;
      const hs = k.attached ? (k.src.attachedTo && this.bf.includes(k.src.attachedTo) ? [k.src.attachedTo] : []) : this.bf.filter(o => F.matches(k.g || this, k.filter, o, k.src));
      for (const h of hs) if (!this.lostSince(h, k.src.ts)) { m = m || new Map(); if (!m.has(h)) m.set(h, []); m.get(h).push(k.rec); }
    }
    return m;
  }
  active(obj, rec) {
    if (obj.neutered || (rec.minLevel && (obj.level || 1) < rec.minLevel)) return false;
    if (rec.stationN && !K7D.charged(obj, rec.stationN)) return false;          // station symbol {N+} (721.2a)
    if (rec.levelBand && !K7E.inBand(obj, rec.levelBand)) return false;         // level symbol {LEVEL N1-N2} / {LEVEL N3+} (711.2)
    // (POOLA: the data's records drop the bullet, Hollowmurk Siege: matched without it)
    // "As this enchantment enters, choose Mardu or Jeskai. • Mardu — … • Jeskai — …" (the Sieges): only the chosen one.
    if (obj.def._named === undefined) obj.def._named = namedModes(obj.def);
    if (obj.def._named) { const m = /^\s*(?:•\s*)?([a-z][a-z ]*?) —/i.exec(rec.a.text || ''); if (m && obj.def._named.includes(m[1].toLowerCase())) return obj.chosenMode === m[1].toLowerCase(); }
    return true;
  }
  shuffle(arr) { if (arr === this.you.library && this.table && this.table.resolving && !this.over) { const it = this.table.resolving; this.emit('shuffles', { controller: 'you', byOwn: it.g === this }); }   // P31f: a spell or ability made this player shuffle (701.24)
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; }

  // ── characteristics (continuous effects) ──────────────────────────────────
  _refresh() {
    if (this._cache.epoch === this.epoch) return this._cache;
    const c = this._cache = { epoch: this.epoch, chars: new Map(), cont: null, sources: null, trig: null, statics: null };
    c.trig = this.bf.filter(o => o.def.triggers.length);
    for (const o of this.you.graveyard) if (o.def.hasGyTrigger) c.trig.push(o);
    for (const o of this.you.exile) if (o.def.hasExTrigger && !o.faceDown && !o.exiledFaceDown) c.trig.push(o);   // T178: a trigger that works from exile (Senu, cards.js rec.ex)
    c.statics = this.bf.filter(o => o.def.statics.length);
    // Eminence: a commander's "as long as it is in the command zone or on the battlefield" abilities.
    const cmd = this.commander;
    if (cmd && cmd.zone === 'command') {
      if (cmd.def.triggers.some(isEminence)) c.trig.push(cmd);
      if (cmd.def.statics.some(isEminence)) c.statics.push(cmd);
    }
    // "As long as this card is in your graveyard and …" (Anger): a static that works from the graveyard.
    for (const o of this.you.graveyard) if (o.def.statics.some(isGyStatic)) c.statics.push(o);
    // An emblem with a triggered ability (114.1, 114.4; P24): a trigger source in the command zone (its record says emblem)
    for (const em of this.emblems || []) if (em.obj && em.obj.def.triggers.length && this.emblemLive(em)) c.trig.push(em.obj);
    // An emblem with a static ability (114.1, 114.4): a source in the command zone for the rest of the game.
    for (const em of this.emblems || []) if (em.obj) c.statics.push(em.obj);
    return c;
  }
  continuous() {
    const c = this._refresh();
    if (c.cont) return c.cont;
    const out = c.cont = [];
    for (const src of c.statics) for (const rec of src.def.statics) {
      const a = rec.a;
      if (!this.active(src, rec)) continue;
      if (src.zone !== 'battlefield' && !src.emblem && !isEminence(rec) && !(src.zone === 'graveyard' && isGyStatic(rec))) continue;
      const n0 = out.length;
      try {
      const sibCond = (a.effects || []).map(x => x.condition).find(Boolean);
      for (let e of a.effects || []) {
        if (e.inShape) continue;                                 // part of what a permanent is made (layers.js has it)
        // "…, he's a 3/4 Ninja creature and has hexproof": one condition, filed on the first effect only (Kaito).
        if (!e.condition && sibCond && e.duration === 'while_condition' && /^during your turn\b/i.test(sibCond.text || '')) e = Object.assign({}, e, { condition: sibCond });
        // T46 (Evolved Spinoderm: "This creature has trample as long as it has two or fewer oil counters on it. Otherwise, it has
        // hexproof"): a static effect whose condition is "Otherwise" holds while the static's first condition does NOT (read/branch.js
        // k 'otherwise' is a flow word: asked plainly it answered true, so the hexproof was always on)
        if (e.condition && sibCond && sibCond !== e.condition && (RB.read(e.condition) || {}).k === 'otherwise') e = Object.assign({}, e, { condition: notCond(e.condition, sibCond) });
        // T46 (So Tiny): a plain pump a later "… instead as long as …" pump replaces (read/pump.js rd.replacedBy) holds only while that condition does not
        if (e.op === 'pump' && e.rd && e.rd.replacedBy && e.rd.replacedBy.condition) e = Object.assign({}, e, { condition: notCond(e.rd.replacedBy.condition, e.rd.replacedBy.condition) });
        let filter = a.applies_to || (e.target && e.target.object) || null;
        // "This creature and enchanted creature each get +X/+X" with the pair on the effect's target, not applies_to (Nighthowler).
        if (filter && filter.or_self && !filter.text && e.target && e.target.object && /^this creature and enchanted creature$/i.test(String(e.target.object.text || '').trim())) filter = Object.assign({}, filter, { text: e.target.object.text });
        // "Equipped creature gets +1/+0 and has menace" with no target in the data: the pump's reader names the host
        // (read/pump.js host), and the rest of that sentence's effects with no filter of their own are the host's too.
        if (!filter && (e.op === 'pump' || e.op === 'grant_keyword' || e.op === 'restriction')) { const hp = (a.effects || []).find(x => x && x.op === 'pump' && !(x.target && x.target.object)); const hr = hp && PUMP.of(hp, a.text); if (hr && hr.host) filter = { text: hr.host }; }
        if (!filter && src.zone === 'graveyard' && /\bcreatures you control (have|get)\b/i.test(a.text || '')) filter = { types: ['creature'], controller: 'you' };   // Anger
        // "Enchanted creature gets +2/+2 for each other enchantment on the battlefield": a pump with a count.
        if (e.op === 'repeat_for_each') {
          const pe = e._pumpEach !== undefined ? e._pumpEach : (e._pumpEach = PUMP.readEach(e, a.text));   // read/pump.js
          if (pe) out.push({ src, e: { op: 'pump', rd: pe.rd, n: pe.n, condition: e.condition }, filter, self: !filter, cross: false });
          continue;
        }
        // v7: "can't be blocked" / "can't block" / "can't be destroyed"… read as keywords on what they restrict.
        const rk = e.op === 'restriction' ? R.restrictionKeywords(e, a) : null;
        if (rk) { for (const kw of rk) out.push({ src, e: { op: 'grant_keyword', keyword: kw, condition: unlessCond(e.condition) }, filter, self: !filter, cross: !!filter && (everyones(filter) || attachedAway(this, src, filter)) }); continue; }
        // standing combat permissions (read/grant_ability.js combatKws): keyword flags on what the grant names
        if (e.op === 'grant_ability' && (GA.of(e, a, src.def).st || {}).kind === 'combat_kws') { for (const kw of GA.of(e, a, src.def).st.kws) out.push({ src, e: { op: 'grant_keyword', keyword: kw, condition: GA.of(e, a, src.def).st.condition || undefined }, filter, self: !filter, cross: !!filter && (everyones(filter) || attachedAway(this, src, filter)) }); continue; }
        // T323: keywords granted beside a quoted activated ability ('have haste and "{T}: …"', read/grant_ability.js kws)
        if (e.op === 'grant_ability' && (GA.of(e, a, src.def).st || {}).kind === 'grant_activated' && GA.of(e, a, src.def).st.kws) { for (const kw of GA.of(e, a, src.def).st.kws) out.push({ src, e: { op: 'grant_keyword', keyword: kw, condition: e.condition || undefined }, filter, self: !filter, cross: !!filter && (everyones(filter) || attachedAway(this, src, filter)) }); }
        // v7: a granted static ability ('All Slivers have "This creature gets +1/+1 as long as you control a Swamp."'): the grantees have it.
        if (e.op === 'grant_ability' && (GA.of(e, a, src.def).st || {}).kind === 'grant_static') {
          // The permanent that has the static is its source: "you" in it is that permanent's controller and "this creature"
          // the permanent (holder: its conditions are asked of it). A static about other permanents ('Commander creatures
          // you own have "Creature tokens you control get +2/+2."', Rune of Might's 'it has "Equipped creature gets +1/+1
          // and has trample."') works from each permanent that has it (GA rd.st.outward).
          const st = GA.of(e, a, src.def).st;
          const holders = st.outward ? (st.attached ? (src.attachedTo && this.bf.includes(src.attachedTo) && F.matches(this, Object.assign({}, filter, { text: null }), src.attachedTo, src) ? [src.attachedTo] : []) : this.bf.filter(o => F.matches(this, filter, o, src))) : null;
          for (const x of e.sub || []) {
            const xs = R.restrictionKeywords(x, a) ? R.restrictionKeywords(x, a).map(kw => ({ op: 'grant_keyword', keyword: kw, condition: x.condition })) : [x];
            for (const y of xs) {
              if (holders) { for (const h of holders) { const hf = y.target.object; out.push({ src: h, e: Object.assign({}, y, { target: null, condition: y.condition || null }), filter: hf, self: false, rec, cross: everyones(hf) || attachedAway(this, h, hf) }); } continue; }
              out.push({ src, e: Object.assign({}, y, { target: null, condition: y.condition || e.condition }), filter, self: !filter, holder: !!(y.condition && !e.condition), cross: !!filter && (everyones(filter) || attachedAway(this, src, filter)) });
            }
          }
          continue;
        }
        // Old Way Phyrexian: "Creatures you control with toxic lose toxic and gain infect." Applied after every other grant
        // (_chars), so a creature that was given toxic loses it too (613.8 dependency).
        // grant_keyword statics: the wording is read once (engine2/sim/read/grant_keyword.js, e.rd). An unread grant is a
        // gap (Game#audit) and grants nothing.
        const grd = e.op === 'grant_keyword' ? RD_GK.read(e, a, src.def) : null;
        if (grd && offPermanent(grd)) continue;
        // Old Way Phyrexian: "Creatures you control with toxic lose toxic and gain infect." Applied after every other grant
        // (_chars), so a creature that was given toxic loses it too (613.8 dependency).
        if (grd && grd.subject && grd.subject.lose) { out.push({ src, e: { op: 'lose_gain', lose: grd.subject.lose, gain: grd.subject.gain }, filter: { types: ['creature'], controller: 'you' }, self: false, cross: false }); continue; }
        if (e.op !== 'pump' && e.op !== 'grant_keyword') continue;
        // "Creatures you control have trample." with no target in the data (Archetype of Aggression): all of them, not itself only.
        if (!filter && grd && grd.subject && grd.subject.all) { out.push({ src, e, filter: Object.assign({ types: ['creature'], controller: 'you' }, grd.subject.other ? { other: true } : {}), self: false, cross: false }); continue; }
        // "Attacking Elves you control have deathtouch" (Elderfang Venom) with no target in the data, on a noncreature:
        // that subtype of yours (attacking ones by the condition "Attacking").
        if (!filter && grd && grd.subject && grd.subject.sub) { out.push({ src, e, filter: { types: ['creature'], sub: [grd.subject.sub], controller: 'you' }, self: false, cross: false }); continue; }
        // "this creature gets…" with no filter: applies to the source itself.
        // "All creatures…" / "creatures your opponents control…" reach the other seats at a table.
        out.push({ src, e, filter, self: !filter, cross: !!filter && (everyones(filter) || attachedAway(this, src, filter)) });
      }
      } finally { for (let i = n0; i < out.length; i++) out[i].rec = rec; if (COV.COV.on && out.length > n0) COV.staticListed(src, rec, this); }   // effect coverage (coverage.js)
    }
    return out;
  }
  /** How many colours a permanent is (W, U, B, R, G among its card's colours). */
  colorCount(obj) { return new Set(((obj && obj.def && obj.def.colors) || []).filter(c => /^[WUBRG]$/.test(c))).size; }
  chars(obj) {
    LAY.fresh(this);
    if (obj.home && obj.home !== this) return obj.home.chars(obj);            // another player's permanent: as its controller sees it
    const base = this._chars(obj), T = this.table;
    if (!T || obj.zone !== 'battlefield') return base;
    // What the other players' permanents do to this one.
    const xs = T.crossEffects(this);
    if (!xs.length) return base;
    const c = this._cache;
    if (c.xEpoch !== T.epoch) { c.xEpoch = T.epoch; c.x = new Map(); }
    let ch = c.x.get(obj.id);
    if (ch) return ch;
    ch = { power: base.power, toughness: base.toughness, keywords: new Set(base.keywords), prot: base.prot && base.prot.slice(), protSrc: base.protSrc && base.protSrc.slice(), kwParam: base.kwParam && JSON.parse(JSON.stringify(base.kwParam)), hexFrom: base.hexFrom && base.hexFrom.slice() };
    c.x.set(obj.id, ch);
    for (const { sg, ce } of xs) {
      const e = ce.e;
      if (!F.matches(sg, ce.filter, obj, ce.src, null, { basePT: true })) continue;
      if (e.condition && (ce.holder ? F.condition(this, e.condition, { src: obj, obj }) : F.condition(sg, e.condition, { src: ce.src, obj })) !== true) continue;
      if (COV.COV.on) COV.staticHit(ce.src, ce.rec, sg);
      if (e.op === 'grant_keyword') { if (e.keyword && !(obj.blank && (ce.src.ts || 0) < obj.blank.ts)) grantStatic(ch, RD_GK.read(e, ce.rec && ce.rec.a, ce.src.def), ce.src); continue; }
      if (e.op !== 'pump') continue;
      const rd = e.rd && e.rd.key === 'each' ? e.rd : PUMP.of(e, ce.rec && ce.rec.a.text);    // read/pump.js
      if (rd.unread || rd.covered || rd.double || rd.switch || rd.colour || rd.crewBonus) continue;
      if (rd.insteadBy && (ce.holder ? F.condition(this, rd.insteadBy.condition, { src: obj, obj }) : F.condition(sg, rd.insteadBy.condition, { src: ce.src, obj })) === true) continue;   // read/pump.js: replaced by an "instead" pump (So Tiny)
      let pt;
      // (T85: "you" in a counted amount is the static's controller (sg): an Aura on another player's creature, Song of Stupefaction)
      if (rd.xs) { pt = PUMP.twoValues(sg, rd, { src: ce.src, obj, staticSrc: ce.src }, obj, ch.toughness); if (!pt) continue; }
      else { let k = 0; if (rd.amount) { k = F.quantity(sg || this, rd.n || e.n, { src: obj, obj, staticSrc: ce.src }, null); if (k == null || !Number.isFinite(k)) continue; } pt = PUMP.amounts(rd, k); }
      if (base.sw) { ch.power += pt.t; ch.toughness += pt.p; } else { ch.power += pt.p; ch.toughness += pt.t; }   // 7c before a 7d switch
    }
    { const lostW = []; for (const k of [...ch.keywords]) if (/^lose:/.test(k)) { ch.keywords.delete(k); ch.keywords.delete(k.slice(5)); lostW.push(k.slice(5)); } RKW.dropLostWalks(obj.def, ch, lostW.filter(k => /walk$/.test(k))); }      // P54d: another player's 'loses flying' (Grounded, Archetype of Imagination)
    return ch;
  }
  /**
   * A static's condition for _chars. One about the controller's board only ("as long as you control seven or more
   * enchantments", "your devotion to blue is less than five") is the same for every creature it covers, so it is
   * worked out once per epoch and source (Hallowed Haunting cost 2.4M condition calls in one game).
   */
  _staticCond(c, cond, ctx) {
    if (cond.negate) { const r = this._staticCond(c, cond.negate, ctx); return r == null ? r : !r; }   // "… unless …"
    const t = cond.text;
    if (cond._boardOnly === undefined) cond._boardOnly = !!t && /^as long as (?:you control|your devotion to)\b/i.test(t) && !/\b(?:it|its|this|enchanted|equipped|that)\b/i.test(t);
    if (!cond._boardOnly || !ctx.src) return F.condition(this, cond, ctx);
    const m = c.cond || (c.cond = new Map()), k = ctx.src.id + '\u0001' + t;
    let r = m.get(k);
    if (r === undefined) { r = F.condition(this, cond, ctx); m.set(k, r); }
    return r;
  }
  _chars(obj) {
    const c = this._refresh();
    let ch = c.chars.get(obj.id);
    if (ch) return ch;
    const d = obj.def;
    ch = { power: d.basePower || 0, toughness: d.baseToughness || 0, keywords: new Set(d.keywords.keys()) };
    if (d.rdKw) for (const k in d.rdKw) if (d.rdKw[k] && d.rdKw[k].notPrinted) ch.keywords.delete(k);   // a keyword the data lists but the card only names in a sentence, or "hexproof from …" (not hexproof, 702.11d): read/keyword.js
    // An Aura made it a 1/1 with no abilities (blank.js): `d` is that plain creature; of what others give it, only what
    // came after the Aura counts (613.7: a later timestamp) — `blk.ts`.
    const blk = obj.blank && obj.zone === 'battlefield' ? obj.blank : null;
    if (blk && COV.COV.on) { const br = BLANK.recOf(obj), by = blk.aura || blk.from; if (br && by) COV.staticHit(by, br, by.home || this); }
    // "Loses all abilities" (and, with it, "is a 3/3"): an Aura an opponent put on it.
    // 604.3 / 613.4a: a characteristic-defining ability sets its own power and/or toughness, in every zone (read/set_pt.js).
    if (d.rdCda) {
      const cd = d.rdCda, cx = { src: obj, obj };
      c.chars.set(obj.id, ch);                                   // guards recursion from a count that looks at this object
      const vp = cd.p ? F.quantity(this, cd.p, cx, null) : null, vt = cd.t ? (cd.t === cd.p ? vp : F.quantity(this, cd.t, cx, null)) : null;
      if (cd.p) { if (vp == null || !Number.isFinite(vp)) this.skip(d.frontName || d.name, 'set_pt: amount not read: ' + (cd.p.formula || JSON.stringify(cd.p))); else ch.power = vp + (cd.plus || 0); }
      if (cd.t) { if (vt == null || !Number.isFinite(vt)) { if (cd.t !== cd.p) this.skip(d.frontName || d.name, 'set_pt: amount not read: ' + (cd.t.formula || JSON.stringify(cd.t))); } else ch.toughness = vt + (cd.tPlus || 0) + (cd.t === cd.p ? (cd.plus || 0) : (cd.plusT || 0)); }
      c.chars.delete(obj.id);
      if (COV.COV.on && obj.zone === 'battlefield') COV.staticHit(obj, cd.rec, this);
    }
    if (d.rdImprint && obj.zone === 'battlefield') { const ex = this.lastImprinted(obj); if (ex) { ch.power = ex.def.basePower || 0; ch.toughness = ex.def.baseToughness || 0; } }   // T195: read/set_pt.js (Duplicant)
    if (obj.earthbent && !d.isCreature) { ch.power = 0; ch.toughness = 0; ch.keywords.add('haste'); }
    // a leveler's striation P/T box (711.2a, layer 7b): a static shape of its own (k7e.js def.rdShape), applied by LAY.basePT below
    if (obj.setT != null) ch.toughness = obj.setT;
    if (obj.setP != null) ch.power = obj.setP;           // Evra, Halcyon Witness: its power exchanged with a life total
    { const yc = obj.zone === 'battlefield' && F.yourTurnCreature(d); if (yc && this.isCreature(obj)) { ch.power = yc.p; ch.toughness = yc.t; } }   // Kaito: a 3/4 during your turn
    if (obj.basePT && obj.basePT.until === (this.table ? this.table.turnId() : this.turnKey)) { ch.power = obj.basePT.p; ch.toughness = obj.basePT.t; }   // Restless Vinestalk                       // an exchanged toughness (Tree of Redemption)
    if (obj.animated && (!d.isCreature || obj.animated.awaken) && this.landAnimated(obj)) { ch.power = obj.animated.p; ch.toughness = obj.animated.t; for (const k of obj.animated.kw) ch.keywords.add(k); }   // a land that became a creature      // an earthbent land: a 0/0 with haste, plus its counters
    if (obj.neutered) { ch.keywords = new Set(); if (obj.neutered.p != null) { ch.power = obj.neutered.p; ch.toughness = obj.neutered.t; } }
    // 613.4b: a base power and toughness set by an effect (layers.js), over its own and its characteristic-defining ones.
    if (obj.shape && obj.zone === 'battlefield') {
      c.chars.set(obj.id, ch);
      const bp = LAY.basePT(this, obj);
      if (bp) { if (bp.p != null) ch.power = bp.p; if (bp.t != null) ch.toughness = bp.t; }
      c.chars.delete(obj.id);
      if (COV.COV.on) for (const ef of obj.shape.effs || []) if (ef.ent) COV.staticHit(ef.src, ef.ent.rec, ef.src.home || this);
    }
    if (obj.suspected) ch.keywords.add('menace');                   // suspected: menace (and can't block — Table#canBlock)
    // A Cursed Role on it (any player's): base power and toughness 1/1 (111.10l; layer 7b — before the pumps and counters).
    if (obj.zone === 'battlefield' && ROLES.anyMade() && ROLES.rolesOn(this, obj).some(x => x.def.roleBase && !x.neutered)) { ch.power = 1; ch.toughness = 1; }
    c.chars.set(obj.id, ch);                                   // set early: guards recursion from count-based statics
    if (obj.zone !== 'battlefield') return ch;
    // A token whose size is "the number of Spirits you control".
    if (d.starPT) { const k = F.quantity(this, { kind: 'variable', formula: d.starPT }, { src: obj }, null); if (k != null && Number.isFinite(k)) { ch.power = ch.toughness = k; if (d.starTPlus) ch.toughness += d.starTPlus; } }   // (T216: "that number plus N")
    if (obj.counters) for (const k in obj.counters) if (obj.counters[k] > 0 && KEYWORD_COUNTERS.has(k) && !(blk && blk.ctrs.has(k))) ch.keywords.add(k);   // flying counter, trample counter…
    // P/T counters (122.1a): +1/+1, -1/-1, and the older +2/+2, +1/+0, -0/-1… each kind adds its own numbers.
    let plusP = 0, plusT = 0;
    if (obj.counters) for (const k in obj.counters) { const m = obj.counters[k] > 0 && /^([+-]\d+)\/([+-]\d+)$/.exec(k); if (m) { plusP += obj.counters[k] * +m[1]; plusT += obj.counters[k] * +m[2]; } }
    const ctx = { src: null };
    for (const ce of this.continuous()) {
      const { src, e } = ce;
      if (ce.self ? src !== obj : !F.matches(this, ce.filter, obj, src, null, { basePT: true })) continue;
      ctx.obj = obj;
      if (e.condition) { ctx.src = ce.holder ? obj : src; const cr = ce.holder ? F.condition(this, e.condition, { src: obj, obj }) : this._staticCond(c, e.condition, ctx); if (cr == null && e.op === 'grant_keyword') this.skip(src.def.frontName || src.def.name, 'grant_keyword: condition not read: ' + (e.condition.text || '(no words)')); if (cr !== true) continue; }
      ctx.src = src;
      if (COV.COV.on) COV.staticHit(src, ce.rec, this);
      if (e.op === 'grant_keyword') { if (e.keyword && !(blk && (src.ts || 0) < blk.ts)) grantStatic(ch, RD_GK.read(e, ce.rec && ce.rec.a, src.def), src); continue; }
      if (e.op !== 'pump') continue;
      const rd = e.rd && e.rd.key === 'each' ? e.rd : PUMP.of(e, ce.rec && ce.rec.a.text);    // read/pump.js
      if (rd.unread || rd.covered || rd.double || rd.switch || rd.colour || rd.crewBonus) continue;
      if (rd.selfOnlyIf && obj === src && !F.hasSub(this, src, rd.selfOnlyIf)) continue;     // "Skeletons … and other Zombies …"
      let pt;
      if (rd.xs) { pt = PUMP.twoValues(this, rd, ctx, obj, ch.toughness + plusT); if (!pt) continue; }
      // (T249 rd.nOnObj: read/pump.js, "… for each +1/+1 counter on it" counted on each creature the static covers)
      else { let k = 0; if (rd.amount) { k = F.quantity(this, rd.n || e.n, rd.nOnObj ? Object.assign({}, ctx, { src: obj }) : ctx, null); if (k == null || !Number.isFinite(k)) continue; } pt = PUMP.amounts(rd, k); }
      ch.power += pt.p; ch.toughness += pt.t;
    }
    ch.power += plusP; ch.toughness += plusT;
    if (obj.mods) for (const m of obj.mods) { ch.power += m.p || 0; ch.toughness += m.t || 0; if (m.kw && !(blk && (m.ts || 0) < blk.ts) && !(m.yourTurn && m.yourTurn.table && m.yourTurn.table.active !== m.yourTurn)) { ch.keywords.add(m.kw); if (m.prot) (ch.prot = ch.prot || []).push(m.prot); if (m.n != null) { const kp = ch.kwParam || (ch.kwParam = {}); (kp[m.kw] = kp[m.kw] || []).push(m.n); } } }
    // Switching power and toughness (layer 7d, 613.4d): after every other change; two switches cancel.
    if (obj.mods && obj.mods.filter(m => m.sw).length % 2) { const p0 = ch.power; ch.power = ch.toughness; ch.toughness = p0; ch.sw = true; }
    const lostW = [];   // T49: walks lost (read/keyword.js dropLostWalks: the data's umbrella 'landwalk')
    if (obj.mods) for (const m of obj.mods) if (m.loseKw) for (const k of m.loseKw) { ch.keywords.delete(k); lostW.push(k); if (k === 'protection') ch.noProt = true; }      // Shadowspear: lost after every gain (T18: protection, table.js protTexts)
    for (const k of [...ch.keywords]) if (/^lose:/.test(k)) { ch.keywords.delete(k); ch.keywords.delete(k.slice(5)); lostW.push(k.slice(5)); if (k === 'lose:protection') ch.noProt = true; }      // P54d: a static's 'loses flying' (read/restriction.js lose:<kw>)
    RKW.dropLostWalks(obj.def, ch, lostW.filter(k => /walk$/.test(k)));
    for (const ce of this.continuous()) if (ce.e.op === 'lose_gain' && ch.keywords.has(ce.e.lose) && F.matches(this, ce.filter, obj, ce.src, null, { basePT: true })) { ch.keywords.delete(ce.e.lose); ch.keywords.add(ce.e.gain); }
    // Archetype of Aggression (an opponent's): "Creatures your opponents control lose trample and can't have or gain trample."
    if (ch.keywords.has('trample') && this.table && this.livingOpps().some(p => p.game && p.game.bf.some(x => !x.neutered && (x.def._noTrample !== undefined ? x.def._noTrample : (x.def._noTrample = /creatures your opponents control lose trample and can'?t have or gain trample/i.test(x.def.text || '')))))) ch.keywords.delete('trample');
    return ch;
  }
  /** T195: the last creature card exiled with `obj` that is still in exile (o.exiledSeq, effects.js), or null. */
  lastImprinted(obj) {
    let best = null;
    for (const h of this.table ? this.table.games : [this]) for (const c of h.you.exile) if (c.exiledWith === obj && c.def.isCreature && (!best || (c.exiledSeq || 0) > (best.exiledSeq || 0))) best = c;
    return best;
  }
  hasKw(obj, kw) { return ((kw === 'hexproof' || kw === 'shroud') && obj._hexHide === true) || this.chars(obj).keywords.has(kw); }
  /**
   * How many instances of keyword `kw` the permanent has (702.83b exalted, each triggers on its own): printed, plus each
   * static of yours that grants it to this permanent, plus each grant until end of turn. 0 when it has lost its abilities.
   */
  kwInstances(obj, kw) {
    if (!this.hasKw(obj, kw)) return 0;
    let n = obj.def.keywords.has(kw) && !obj.neutered ? 1 : 0;
    // K3: myriad / mentor: the printed instances read/keyword.js counts ("Myriad, myriad": two); an unread wording none (a gap)
    if (n && KW_COUNTED.has(kw)) { const r = RKW.kw(obj.def, kw); if (r) n = r.n || 0; else { n = 0; const u = obj.def.rdKw && obj.def.rdKw[kw]; this.skip(obj.def.name, kw + ' not read: ' + ((u && u.unread) || '')); } }
    for (const ce of this.continuous()) {
      const e = ce.e;
      if (e.op !== 'grant_keyword' || String(e.keyword || '').toLowerCase() !== kw) continue;
      if (offPermanent(RD_GK.read(e, ce.rec && ce.rec.a, ce.src.def))) continue;            // unread grants give nothing (as in _chars)
      if (ce.self ? ce.src !== obj : !F.matches(this, ce.filter, obj, ce.src, null, { basePT: true })) continue;
      if (e.condition && F.condition(this, e.condition, { src: ce.src, obj }) !== true) continue;
      n++;
    }
    for (const m of obj.mods || []) if (m.kw === kw) n++;
    if (obj.counters && obj.counters[kw] > 0) n++;                                   // a keyword counter (122.1b)
    return Math.max(1, n);
  }
  ownerOf(obj) { return obj.home && obj.home !== this ? obj.home : this; }
  /** As hasKw, but for something that has just left the battlefield, as it last was there. */
  hadKw(obj, kw) { return obj.zone !== 'battlefield' && obj.lastKw && obj.lastKwMove === obj.moves ? obj.lastKw.has(kw) : this.hasKw(obj, kw); }
  /** Is this object a creature right now? (Gods are not until their devotion is met.) */
  /** A land animated by "becomes an N/N creature": until end of turn (the table's turn) or for good. */
  landAnimated(obj) { const a = obj.animated; return !!a && (!a.until || a.until === (this.table ? this.table.turnId() : this.turnKey)); }

  isCreature(obj) {
    LAY.fresh(this);
    if (obj.home && obj.home !== this) return obj.home.isCreature(obj);
    const d = obj.def;
    if (d.isVehicle) return obj.zone === 'battlefield' && obj.crewedKey === this.turnKey;
    if (d.stationCreatureAt != null) return K7D.stationCreature(obj);                    // station: an artifact creature at N+ (721.2b)
    if (obj.earthbent && obj.zone === 'battlefield') return true;
    if (obj.animated && obj.zone === 'battlefield' && this.landAnimated(obj)) return true;
    if (!d.isCreature) { const yc = F.yourTurnCreature(d); return !!yc && obj.zone === 'battlefield' && F.condition(this, yc.cond, { src: obj }) === true; }   // Kaito
    if (obj.notCreature && obj.zone === 'battlefield') return false;                   // the Enduring cycle, back as an enchantment
    if (obj.impending && obj.zone === 'battlefield' && ((obj.counters || {}).time || 0) > 0) return false;   // impending (702.176a)
    if (obj.attachedTo && d.keywords.has('reconfigure')) return false;                 // "While attached, this isn't a creature."
    if (d.notCreatureWhile && obj.zone === 'battlefield') return F.condition(this, d.notCreatureWhile, { src: obj }) === false;
    return true;
  }

  // Record everything on a card the kernel does not model, once per game.
  audit(obj) {
    const d = obj.def;
    if (this.audited.has(d.name)) return;
    this.audited.add(d.name);
    if (d.isToken) { if (d.unmodelledText) this.skip(d.name + ' token', 'token ability: ' + d.unmodelledText); return; }
    const name = d.frontName || d.name;
    if (d.noIR) { if (!(d.isLand && d.supertypes.has('basic'))) this.skip(name, 'no card semantics — played as a blank card'); return; }
    for (const dd of [d, d.backDef].filter(Boolean)) for (const rec of dd.triggers || []) if (rec.a.trigger && rec.a.trigger.event === 'etb' && !rec.keyword) { const r = TE.read(rec, dd); if (r.unread) this.skip(name, 'enters trigger not read: ' + r.unread); }
    // P49: a predefined-token keyword (treasure, food, …) runs nothing itself (its sentences are other parts'): its unread
    // sentence only keeps the card out of verified (the lock's words:keyword:<name>), it is not a gap in play.
    for (const [k, w] of require('./read/keyword').unreadOf(d)) if (!require('./read/keyword').TOKEN_KW.has(k) && !RKW.FACE_KW.has(k) && !RKW.KEEP_PLAY_KW.has(k) && !require('./read/keyword').P50_PLAYED(k)) this.skip(name, 'keyword: ' + k + ' (wording not read: ' + w + ')');   // P38
    for (const k of d.keywords.keys()) {
      if (k === 'modular' && d.modular == null) { this.skip(name, 'keyword: modular (' + (d.keywords.get(k) || 'no number') + ')'); continue; }   // Modular—Sunburst
      if ((k === 'bloodthirst' && !d.bloodthirst) || (k === 'afflict' && !(afflictN(d) > 0))) { this.skip(name, 'keyword: ' + k); continue; }   // no number read
      if (k === 'bloodthirst' && /\bgains? bloodthirst\b/i.test(d.text || '') && !d.triggers.some(r => (r.a.effects || []).some(e => e.op === 'grant_keyword' && /^bloodthirst$/i.test(e.keyword || '') && RD_GK.read(e, r.a, d).form === 'spell_gains'))) { this.skip(name, 'keyword: bloodthirst (given to a spell: not modelled)'); continue; }   // T114: read when given to a spell (Bloodlord)
      if (KEYWORDS_SPELLED.has(k)) { if (!keywordSpelled(d, k)) this.skip(name, 'keyword: ' + k); continue; }   // run from the card data's own ability (cards.js)
      // Plot with no plot cost of its own: a card that makes others plotted ("it becomes plotted"); those read are in PLOT_READ.
      if (k === 'monstrosity' && !d.monstrosityRead) { this.skip(name, 'keyword: monstrosity (' + (d.monstrosityRead === false ? 'the ability\'s other words are not read' : 'no Monstrosity ability read') + ')'); continue; }
      if (k === 'plot' && !d.plot) { if (!PLOT_READ.has(d.name) && !RKW.plotByExile(d)) this.skip(name, 'keyword: plot (makes a card plotted in a way not modelled)'); continue; }
      if (k === 'hexproof from' && require('./read/keyword').hexFrom(d).length) continue;   // T96: read (read/keyword.js) and played by effects.js hexFromBlocks
      // T96: K5/K6b keywords whose printed line read/keyword.js reads (an unread one is recorded above) and the kernel plays:
      // transmute (transmuteRecords' hand ability), graft (Game#_entered), mayhem (Game#mayhemOk / #castable)
      if ((k === 'transmute' || k === 'graft' || k === 'mayhem') && (() => { const r = require('./read/keyword').kw(d, k); return !!r && !r.unread; })()) continue;
      // T215: detain (701.35) is a keyword action the card's own restriction effects spell out ("Detain target creature …",
      // read/restriction.js DETAIN): the keyword is those effects, wherever the data put them (a mode: Tax Collector's Arrest)
      if (k === 'detain' && (() => { const has = effs => (effs || []).some(e => e && ((e.op === 'restriction' && /\bdetain\b/i.test(e.text || '')) || has(e.sub ? [].concat(e.sub) : []) || has(e.then ? [].concat(e.then) : []) || has(e.else ? [].concat(e.else) : []) || (e.modes && Array.isArray(e.modes.options) && e.modes.options.some(o => has([].concat(o)))))); return (d.abilities || []).some(ab => has(ab.effects)); })()) continue;
      if (KEYWORDS_MODELLED.has(k) || KEYWORDS_MOOT.has(k)) continue;
      if (/cycling$/.test(k) && (d.handAbilities.length || d.keywords.get('cycling'))) continue;
      if (/walk$/.test(k)) continue;                                   // landwalk: Table.canBlock
      // Meld: moot without the other half in the deck (Mishra, Claimed by Gix without Phyrexian Dragon Engine).
      if (k === 'meld') { const pm = /a creature named ([^,.]+?) (?:are|is) attacking|and (?:a creature named )?([^,.]+?), and you both own and control them/i.exec(d.text || ''); const partner = pm && (pm[1] || pm[2]); if (partner && !['library', 'hand', 'graveyard', 'exile', 'command'].some(z => (this.you[z] || []).some(o => o.def.name === partner)) && !this.bf.some(o => o.def.name === partner)) continue; }
      if ((d.abilities || []).some(ab => String(ab.text || '').toLowerCase().startsWith(k + ' —'))) continue;   // an ability word: the ability itself is in the data
      if (require('./read/ability_word').WORDS.includes(k) && !require('./read/ability_word').unreadLines(d, k)) continue;   // K8: an ability word whose every line is read (read/ability_word.js), wherever the data put it (a spell's branch: Foolish Fate)
      if (new RegExp('(?:^|\\n)\\s*•\\s*' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' —', 'i').test(d.text || '')) continue;   // a mode's name ("• Pray for Protection — …"): the mode is in the data
      this.skip(name, 'keyword: ' + k);
    }
    // Trickster's Elk bestowed: "enchanted creature loses all abilities and is a green Elk creature with base power and
    // toughness 3/3" — the colour and creature type it sets are not modelled.
    if (d.keywords.has('bestow') && /enchanted creature loses all abilities and is an? [a-z]+ [a-z]+ creature/i.test(d.text || '')) this.skip(name, 'bestow Aura that sets the colour and creature type of what it enchants: not modelled');
    // Springheart Nantuko: a payment offered only while attached, a copy of "that creature", else an Insect — not read.
    if (d.keywords.has('bestow') && /you may pay [^.]* if this permanent is attached to a creature you control/i.test(d.text || '')) this.skip(name, 'trigger not read: "you may pay … if this permanent is attached to a creature you control. If you do, create a token that\'s a copy of that creature"');
    if (d.keywords.has('disturb') && disturbUnread(d.backDef)) this.skip(name, disturbUnread(d.backDef));
    { const w = K2_WRONG[d.formBase ? d.formBase.name : d.name]; if (w) this.skip(name, w); }
    // A static grant_keyword the reader left unread (engine2/sim/read/grant_keyword.js) grants nothing: a gap. "You may cast
    // … spells as though they had flash" is a cast permission read by live/legal.js, not a keyword on a permanent.
    for (const rec of d.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD_GK.read(e, rec.a, d);
      if (rd.unread) this.skip(name, 'grant_keyword: ' + rd.unread);
    }
    for (const r of [].concat(d.optUnread || [], (d.backDef && d.backDef.optUnread) || [], d.formBase && d.formBase.optUnread || [])) this.skip(name, r);
    // Replicate on a permanent spell: a copy of an Aura spell would need its own target to enchant (not modelled).
    if (d.opt && d.opt.replicate && d.isAura) this.skip(name, 'replicate on an Aura spell: the copies\' Aura targets are not modelled');
    if (d.otherFaces.length && !d.backDef && !d.prepDef && !d.flipDef) this.skip(name, 'other face not played (' + d.layout + ')');
    if (d.ptFallback || (d.backDef && d.backDef.ptFallback)) this.skip(name, 'power/toughness from the hand-kept fallback (engine2/sim/face-pt.json): the catalog row has no face stats — run scripts/backfill-face-stats.js');
    if (d.isVehicle && !d.crew) this.skip(name, 'vehicle with no readable crew cost (never crewed)');
    for (const rec of d.replacements) { const rr = RR.read(rec, d); if (rr.unread) this.skip(d.name, 'replacement effect: ' + (rec.a.text || '').slice(0, 80)); }   // read/replacement.js: unread = not modelled
    for (const r of d.restrictions) if (r.kind === 'cast_only_if' && RS.cardRead(r, d).unread) this.skip(d.name, 'cast restriction: ' + r.text);   // P44c: read/restriction.js onlyIfCard
    // Block requirements ("must be blocked if able", "blocks it if able", "all creatures able to block it do so", provoke):
    // the kernel's blockers never read them.
    { const r = RS.rdr(d); if (r.blockReq && !r.blockReqRead) this.skip(name, 'block requirement not modelled: ' + r.blockReq.slice(0, 80)); }
    // EV2 step 3: explore (701.44), exploit (702.110), "searches their library" — an ability that has something explore that
    // cards.js exploreOptions could not read is flagged; a card using these that no kernel scenario has played sentence by
    // sentence yet (ACTION_VERIFIED) stays blocking.
    for (const t of d.exploreUnread || []) this.skip(name, 'explore not read: ' + String(t).slice(0, 80));
    if (!d.isPermanent && (d.triggers || []).some(r => r.a.trigger && r.a.trigger.event === 'searches_library')) this.skip(name, 'reflexive trigger of a spell ("when you search your library this way"): not modelled');
    else if (!(d.exploreUnread || []).length && actionEventCard(d) && !ACTION_VERIFIED.has(d.frontName || d.name) && !ACTION_VERIFIED.has(name))
      this.skip(name, 'explore / exploit / library search trigger: not yet verified by a kernel scenario');
    for (const r of WARD.audit(d)) this.skip(name, r);                     // ward (ward.js): every sentence naming ward is read, or recorded
    for (const r of K7D.audit(d)) this.skip(name, r);                      // K7d keywords (k7d.js)
    for (const r of K7E.audit(d)) this.skip(name, r);                      // K7e keywords (k7e.js)
    for (const r of K7C.audit(d)) this.skip(name, r);                      // K7c keywords (k7c.js): unread wordings, cards not yet verified
    for (const r of ROLES.audit(d)) this.skip(name, r);                    // Role tokens (roles.js): the sentences that make one are read, or recorded
    for (const r of GIFT.audit(d)) this.skip(name, r);                     // gift (gift.js, 702.174): unread, or not yet verified
    if (!d.isPermanent) return;
    // A triggered ability whose event the kernel never emits never triggers in play ("whenever this creature blocks",
    // "is dealt damage", "becomes untapped", state triggers…): logged, so the card does not pass while it does nothing.
    for (const rec of d.triggers) {
      const ev = rec.a && rec.a.trigger && rec.a.trigger.event;
      if (ev === 'becomes_untapped' && rec.a.text && !/\buntap/i.test(String(rec.a.text).split(',')[0])) { this.skip(name, 'trigger text does not say "untap" but is filed as becomes_untapped: ' + String(rec.a.text).slice(0, 80)); continue; }
      if (ev === 'tapped_for_mana' && ((rec.a.effects || []).some(e => e.op === 'add_mana') || RM.addsMana(rec.a.text))) { this.skip(name, 'mana-adding "tapped for mana" trigger not read: ' + String(rec.a.text || '').slice(0, 80)); continue; }
      if (DMG_EVENTS.has(ev) && !rec.keyword && !aliasOf(rec) && !DE.spec(rec, d)) { this.skip(name, 'damage trigger not read: ' + String(rec.a.text || '').slice(0, 80)); continue; }
      if ((ev === 'block' || ev === 'becomes_blocked') && !rec.keyword && !aliasOf(rec) && !BE.spec(rec, d)) { this.skip(name, 'block trigger not read: ' + String(rec.a.text || '').slice(0, 80)); continue; }
      if (ev === 'state_trigger' && !rec.keyword && !P31F.state_trigger.read(rec, d).unread) continue;      // P31g: read/trigger_state_trigger.js (603.8 states: Game#stateTriggers; end of combat, day/night, Rooms: _emit)
      if (!ev || rec.keyword || aliasOf(rec) || KERNEL_EVENTS.has(ev) || SAME_EVENT[ev]) continue;
      this.skip(name, 'trigger event never happens in play (' + ev + '): ' + String(rec.a.text || '').slice(0, 80));
    }
    // EV2: a card whose blocks / becomes-blocked abilities (or flanking, bushido, rampage) no kernel scenario has played
    // sentence by sentence yet stays blocking (block-events.js VERIFIED).
    // P28: a read "blocks" / "becomes blocked" trigger is the part trigger:block / trigger:becomes_blocked, verified by its table
    // (scripts/sim-part-trigger_attack-test.js); only the three keywords still wait for a scenario here.
    // K1: flanking and bushido are verified by their part table (scripts/sim-part-keyword-k1-test.js), but dropping this gap
    // changed the card lock's card pass for 18 unrelated cards ('never saw this work'): kept until they are proven (TAILS).
    // (K8: a printed rampage read by read/keyword.js is the part keyword:rampage, verified by its table: no name gate for it)
    if ((['flanking', 'bushido', 'rampage'].some(k => d.keywords.has(k) && !(k === 'rampage' && RKW.kw(d, 'rampage')))) && !BE.VERIFIED.has(d.frontName || d.name) && !BE.VERIFIED.has(name))
      this.skip(name, 'blocks / becomes blocked: not yet verified by a kernel scenario');
    for (const rec of d.statics) {
      for (const e of rec.a.effects || []) {
        // P24: a granted ability is read once (read/grant_ability.js): given where its fields say, or logged.
        if (e.op === 'grant_ability') {
          if (GA.of(e, rec.a, d).st) continue;
          if (e.condition && F.condition(this, e.condition, { src: obj, obj }) === null) { this.skip(d.name, 'static condition: ' + e.condition.text); continue; }
          this.skip(d.name, 'static grant_ability: ' + (e.text || rec.a.text || '').slice(0, 80));
          continue;
        }
        if (/no maximum hand size/i.test((e.text || '') + (rec.a.text || ''))) continue;
        if (e.op === 'untap' && e.rd && e.rd.form === 'step') continue;   // Game#_othersUntap (read/untap.js; granted: Urban Burgeoning)
        if (/activate the loyalty abilities of planeswalkers you control twice each turn/i.test(e.text || rec.a.text || '')) continue;   // loyaltyOptions
        if (/^start your engines!?$/i.test(String(rec.a.text || '').trim())) continue;
        if (/each player may play an additional land (?:on|during) each of their turns/i.test((e.text || '') + ' ' + (rec.a.text || ''))) continue;   // Game#landPlays   // speed: Game#move (as it enters) and #damageOpp
        if (/creature cards in your graveyard have sneak|cast creature spells from your graveyard using their sneak abilities/i.test((e.text || '') + ' ' + (rec.a.text || ''))) continue;   // Ninja Teen: Game#ninjutsuOptions
        if (/^you may activate abilities of creatures you control as though those creatures had haste\.?$/i.test(String(e.text || rec.a.text || '').trim())) continue;   // canTapForCost
        if (/assigns combat damage equal to its toughness rather than its power|can attack as though they didn'?t have defender/i.test(String(e.text || rec.a.text || ''))) continue;   // combatPower, defenderMayAttack
        if (/^\s*start your engines!?\s*(start your engines!?\s*)?$|has all activated abilities of all [a-z]+ cards in (your graveyard|all graveyards)|if this card is in your opening hand[^.]*you may begin the game with|enchanted permanent is a colou?rless land with|^\{t\}: add \{c\}$|as you cascade, you may put a land card|nonland permanent cards in your graveyard have retrace|nonartifact spells you cast have improvise|choose a background|^partner with\b/i.test((e.text || '') + ' ' + (rec.a.text || ''))) continue;   // pilot castOptions / castable; deck-building
        if (/^(choose a background|partner with [^.]+|partner)\.?$/i.test(String(e.text || rec.a.text || '').replace(/\s*\(.*$/, '').trim())) continue;   // deck-building, nothing in play
        if ((e.op === 'restriction' || e.op === 'change_type') && d.notCreatureWhile && /isn'?t a creature/i.test((e.text || '') + ' ' + (rec.a.text || ''))) continue;   // a god's devotion clause: Game#isCreature
        // A restriction is read once (read/restriction.js): honoured where its fields say, or logged — never silently moot.
        if (e.op === 'restriction') {
          const rd = RS.of(e, rec.a, 'static');
          if (rd.kws && unlessCond(e.condition) && unlessCond(e.condition).negate && F.condition(this, unlessCond(e.condition).negate, { src: obj, obj }) === null) { this.skip(d.name, 'static condition: ' + e.condition.text); continue; }
          if (rd.unread) this.skip(d.name, 'static restriction (' + rd.k + '): ' + String(rd.unread).slice(0, 80));
          continue;
        }
        if (STATIC_MOOT.has(e.op) || (e.op === 'restriction' && d.notCreatureWhile)) continue;
        if (e.op === 'attach' && /^enchant /i.test(String(e.text || rec.a.text || '').trim())) continue;     // what it enchants: chosen as it resolves
        if (e.op === 'branch' && e.rdBy) continue;   // T171: a branch another reader's record plays (read/branch.js: Necromancy's late-cast sacrifice is its flash grant's)
        if (e.op === 'cost_reduction' && !rec.a.applies_to && !(e.target && e.target.object) && (RC.read(e, rec.a, d).scope === 'spells' || RC.read(e, rec.a, d).scope === 'self')) continue;
        if (e.op === 'cost_reduction' && RC.read(e, rec.a, d).by === 'free_once') continue;   // its "once each turn" is Game#freeOnceSrc's
        if (e.op === 'cost_reduction' && RC.read(e, rec.a, d).by === 'monolith') continue;   // T105: its "once each turn" is Game#monolithKey's
        if (e.op === 'cost_reduction' && RC.read(e, rec.a, d).scope === 'affinity' && RKW.kw(d, 'affinity')) continue;   // T100: the keyword's own record (read/keyword.js affinity, Game#castable)
        if (R.classifyStatic(rec, e)) continue;
        if (e.op === 'play_from_zone' && RC.energyAlt(rec.a.text)) continue;   // T326 (Nissa, Worldsoul Speaker): Game#grantedAlts plays it
        // T326 (Tovolar's Huntmaster): the day / night reminder filed as a static transform_flip is Table#dayNightStep's (702.145)
        if (e.op === 'transform_flip' && (RKW.kw(d, 'daybound') || RKW.kw(d, 'nightbound')) && /^if a player casts (?:no spells|at least two spells) during their own turn, it becomes (?:night|day) next turn\.?$/i.test(String(e.text || '').trim())) continue;
        // T344 (Opposition Agent): its three lines are one rule effects.js search_library plays (read/gain_control.js searchAgent)
        if (['gain_control', 'exile', 'play_from_zone', 'cost_reduction'].includes(e.op) && require('./read/gain_control').searchAgent(d) && e.rd && (e.rd.by === 'search_agent' || e.rd.by === 'play_from_zone' || e.rd.scope === 'by')) continue;
        if (e.condition && F.condition(this, e.condition, { src: obj, obj }) === null) { this.skip(d.name, 'static condition: ' + e.condition.text); continue; }
        if (e.op === 'repeat_for_each') { const pe = PUMP.readEach(e, rec.a.text); if (pe && F.quantity(this, pe.n, { src: obj }, null) != null) continue; }
        if (e.op === 'prevent_damage') { const pr = PD.read(e, rec.a, d); if (pr.unread) this.skip(d.name, 'damage prevention not read: ' + String(pr.unread).slice(0, 80)); continue; }   // prevent.js applies the fields
        if (e.op === 'cant_lose') { if (e.rd && e.rd.unread) this.skip(d.name, "can't lose the game not read: " + String(e.rd.unread).slice(0, 80)); continue; }   // read/cant_lose.js: Table#cantLose / #cantWin; Worship's floor: prevent.js
        // T100: "This creature enters with X +1/+1 counters on it" (Hangarback Walker): Game#move puts them as it enters (the same test)
        if (e.op === 'put_counter' && (rec.a.effects || []).every(x => x.op === 'put_counter' && RPC.read(x, rec.a, d, 'static').form === 'enters_with' && !RPC.read(x, rec.a, d, 'static').unread)) continue;
        if ((!STATIC_OPS.has(e.op) || (e.op === 'set_pt' && !(e.rd && e.rd.form))) && !(e.op === 'skip_step' && e.rd && e.rd.form === 'static') && !(e.op === 'surveil' && e.rd && e.rd.form === 'more')) this.skip(d.name, 'static ' + e.op + ': ' + (e.text || rec.a.text || '').slice(0, 80));   // the draw step skip is read in the draw step
        else if (e.op === 'pump' && (PUMP.of(e, rec.a.text).unread || PUMP.of(e, rec.a.text).double || PUMP.of(e, rec.a.text).switch || PUMP.of(e, rec.a.text).colour)) this.skip(d.name, 'static pump not read: ' + (e.text || rec.a.text || '').slice(0, 80));
        else if (e.op === 'pump' && PUMP.of(e, rec.a.text).amount && !PUMP.of(e, rec.a.text).xs && F.quantity(this, PUMP.of(e, rec.a.text).n || e.n, /\bits colou?rs\b/i.test((e.n && e.n.formula) || '') ? { src: obj, obj } : { src: obj }, null) == null) this.skip(d.name, 'static pump with a formula: ' + ((e.n && e.n.formula) || '').slice(0, 80));
      }
    }
  }
  /** Rule-changing permanents in play (doublers, extra land drops, …), recomputed when the board changes. */
  rules() {
    const c = this._refresh();
    if (c.rules) return c.rules;
    const r = c.rules = { extraLands: 0, landsFromGraveyard: false, landsFromTop: false, tokenMult: 1, creatureTokenMult: 1, tokenExtra: [], tokenReplace: [],
      counterMods: [], entersExtra: [], damageMods: [], labman: null, lantern: false, treasureDouble: false,
      drawMult: 1, drawMultAll: 1, drawFirst: [], tokenSets: [], landsUntapped: false, proliferateMult: 1, triggerExtra: [], grantMana: [], grantActivated: [], grantLoyalty: [], grantTriggers: [], grantProwl: [], grantNoMax: [], grantCantLose: [], castFrom: [], landUnits: [] };
    // "As long as this creature is in your graveyard, each Human creature you control enters with an additional +1/+1
    // counter on it" (Dearly Departed, read/put_counter.js rd.extra.zone): from the graveyard
    for (const obj of this.you.graveyard) for (const rec of obj.def.replacements || []) for (const e of (rec.a && rec.a.effects) || []) if (e.rd && e.rd.form === 'enters_extra' && e.rd.extra.zone === 'graveyard') r.entersExtra.push({ obj, x: e.rd.extra, e, rec });
    for (const obj of (this.emblems && this.emblems.some(x => x.obj && x.obj.grantSrc) ? this.bf.concat(this.emblems.map(x => x.obj).filter(o => o && o.grantSrc)) : this.bf)) {   // (P24: an emblem's standing grant, "Islands you control have '{T}: Draw a card.'")
      const d = obj.def;
      if (!obj.neutered && RS.rdr(d).landsUntapped) r.landsUntapped = true;   // a static "Lands you control enter untapped" (Spelunking)
      for (const rec of d.replacements) {
        if (!this.active(obj, rec)) continue;
        const k = R.classifyReplacement(rec);
        if (!k) continue;
        if (k.kind === 'token_mult') { if (k.scope === 'any') (r.tokenMultAny = r.tokenMultAny || []).push(k); else if (k.creatures) r.creatureTokenMult *= k.k; else r.tokenMult *= k.k; }
        else if (k.kind === 'token_extra') r.tokenExtra.push(k);
        else if (k.kind === 'token_replace') r.tokenReplace.push(k);
        else if (k.kind === 'token_copy_first') (r.tokenCopyFirst = r.tokenCopyFirst || []).push({ obj, hostCreature: k.hostCreature });   // T169 (effects.js makeTokens)
        else if (k.kind === 'counter_rd') { for (const e of rec.a.effects || []) if (e.rd && e.rd.form === 'modify') r.counterMods.push({ obj, mod: e.rd.mod, rec }); else if (e.rd && e.rd.form === 'enters_extra' && e.rd.extra.zone !== 'graveyard') r.entersExtra.push({ obj, x: e.rd.extra, e, rec }); }
        else if (k.kind === 'damage_mod') { if ((!k.maxSpeed || (this.speed || 0) >= 4) && !k.turn) r.damageMods.push(Object.assign({ obj }, k)); }
        else if (k.kind === 'labman') r.labman = d.name;
        else if (k.kind === 'draw_dig') r.drawDig = Math.max(r.drawDig || 0, k.n);
        else if (k.kind === 'draw_kind') r.drawKind = r.drawKind || obj;   // T190: Abundance
        else if (k.kind === 'draw_instead') { if (k.maxSpeed && (this.speed || 0) < 4) continue; if (k.firstEachTurn) r.drawFirst.push({ obj, n: k.n }); else if (k.all) r.drawMultAll *= k.n; else r.drawMult *= k.n; }
        else if (k.kind === 'token_set') r.tokenSets.push(k);
        else if (k.kind === 'lands_untapped') { if (k.subs) (r.landsUntappedSubs = r.landsUntappedSubs || []).push(...k.subs); else r.landsUntapped = true; }   // (T2: "Gates you control enter untapped")
        else if (k.kind === 'proliferate_mult') r.proliferateMult *= k.k;
        else if (k.kind === 'mana_persists') { if (k.into) r.manaInto = k.into; else r.manaPersists = r.manaPersists === 'all' || !k.colors ? 'all' : (r.manaPersists || '') + (k.colors || []).join(''); }
      }
      // Harold and Bob as an Aura (effects putBack, def.landAuraGrant): "Enchanted Forest has '{T}: Add three mana of any one
      // color. You get two rad counters.'"
      if (d.landAuraGrant && obj.attachedTo) r.grantMana.push({ kind: 'grant_mana', src: obj, attached: true, tap: true, any: true, anyColour: true, oneColour: true, n: d.landAuraGrant.n, rad: d.landAuraGrant.rad });
      for (const rec of d.statics) {
        if (!this.active(obj, rec)) continue;
        for (const e of rec.a.effects || []) {
          const k = R.classifyStatic(rec, e);
          if (!k) continue;
          if (k.condition && F.condition(this, k.condition, { src: obj }) !== true) continue;     // a v7 grant "as long as …"
          if (k.kind === 'extra_land') r.extraLands += k.n;
          else if (k.kind === 'lands_from_graveyard') { r.landsFromGraveyard = true; if (!k.once) r.gyLandFree = true; }
          else if (k.kind === 'lands_from_top') r.landsFromTop = true;
          else if (k.kind === 'lantern') r.lantern = true;
          else if (k.kind === 'treasure_double') r.treasureDouble = true;
          else if (k.kind === 'trigger_extra') r.triggerExtra.push(k);
          else if (k.kind === 'attack_trigger_extra') { if (k.whose === 'you') r.attackTrigExtra = (r.attackTrigExtra || 0) + 1; else r.attackTrigExtraAny = (r.attackTrigExtraAny || 0) + 1; }   // P55d: Wulfgar 'a creature you control attacking' / Isshin 'a creature attacking'
          else if (k.kind === 'cdmg_trigger_extra') { if (k.whose === 'you') r.cdmgTrigExtra = (r.cdmgTrigExtra || 0) + 1; else r.cdmgTrigExtraAny = (r.cdmgTrigExtraAny || 0) + 1; }   // T191: Felix Five-Boots
          else if (k.kind === 'spell_trigger_extra') r.spellTrigExtra = (r.spellTrigExtra || 0) + 1;
          else if (k.kind === 'event_trigger_extra') (r.eventTrigExtra || (r.eventTrigExtra = {}))[k.event] = (r.eventTrigExtra[k.event] || 0) + 1;   // T326: Krang (draw), Panoptic Projektor (turned_face_up)
          else if (k.kind === 'src_trigger_extra') (r.srcTrigExtra || (r.srcTrigExtra = [])).push(Object.assign({ src: obj }, k));
          else if (k.kind === 'land_type') r.landUnits.push(...(k.units || [k.unit]));      // (read/grant_ability.js: a land type filed as an ability grant)
          else if (k.kind === 'creature_forests') r.creatureForests = true;
          else if (k.kind === 'mana_persists') { if (k.into) r.manaInto = k.into; else r.manaPersists = r.manaPersists === 'all' || !k.colors ? 'all' : (r.manaPersists || '') + k.colors.join(''); }
          else if (k.kind === 'grant_mana') r.grantMana.push(Object.assign({ src: obj }, k, k.attached && rec.a && rec.a.applies_to && /\bas long as it is\b/i.test(String(rec.a.applies_to.text || '')) ? { attWhile: { text: String(rec.a.applies_to.text).replace(/^.*?(,? as long as it is)/i, '$1').trim() } } : {}));   // T145: "as long as enchanted permanent is a creature, it has '{T}: …'" (Careful Cultivation)
          else if (k.kind === 'cast_from') { const cf = Object.assign({ src: obj, id: obj.id + ':' + rec.idx }, k); r.castFrom.push(cf); if (k.lands && k.zone === 'library') { if (k.when) (r.topLandWhen = r.topLandWhen || []).push(cf); else if (k.landTest) (r.topLandTests = r.topLandTests || []).push(k.landTest); else r.landsFromTop = true; } if (k.lands && k.zone === 'graveyard') { if (k.landsOwn) (r.gyLandPerms = r.gyLandPerms || []).push(cf); else r.landsFromGraveyard = true; } }
          else if (k.kind === 'grant_trigger') r.grantTriggers.push(Object.assign({ src: obj }, k));
          else if (k.kind === 'gy_encore') (r.gyEncore || (r.gyEncore = [])).push(Object.assign({ src: obj }, k));   // T305: Game#graveyardKeywordOptions
          else if (k.kind === 'gy_kw') (r.gyKws || (r.gyKws = [])).push(Object.assign({ src: obj }, k));   // T17: Game#gyKw
          else if (k.kind === 'grant_enters') (r.grantEnters || (r.grantEnters = [])).push({ src: obj, which: k.which });   // T24: Game#entersExtras (Master Chef)
          else if (k.kind === 'grant_prowl') r.grantProwl.push(Object.assign({ src: obj }, k));   // T18: Game#prowlCost
          else if (k.kind === 'grant_cantlose') r.grantCantLose.push(Object.assign({ src: obj }, k));   // T213: Table#_cantStatic (Cloudsteel Kirin)
          else if (k.kind === 'grant_nomax') r.grantNoMax.push(Object.assign({ src: obj }, k));   // T18: Game#noMaxHand (Nerd Rage)
          else if (k.kind === 'grant_activated') r.grantActivated.push(Object.assign({ src: obj, idx: 'g' + obj.id + ':' + rec.idx }, k));
          else if (k.kind === 'grant_loyalty') r.grantLoyalty.push(Object.assign({ src: obj, idx: 'gl' + obj.id + ':' + rec.idx }, k));   // T133: Game#loyaltyAbilitiesOf
        }
      }
    }
    if (r.tokenMult > 64 || r.proliferateMult > 8) this.skip('(kernel)', 'token/counter/proliferate multiplier capped (64/64/8)');
    r.tokenMult = Math.min(r.tokenMult, 64); r.creatureTokenMult = Math.min(r.creatureTokenMult, 64); r.proliferateMult = Math.min(r.proliferateMult, 8);
    // T178: a turn-long "you may play cards from the top of your library" an ability made (Gwenom: effects.js top_turn)
    if (this.topTurn && this.topTurn.key === (this.table ? this.table.turnId() : this.turnKey)) { const tt = this.topTurn; r.castFrom.push({ kind: 'cast_from', zone: 'library', lands: tt.lands, words: null, life: tt.life, src: tt.src || { def: { name: 'top' }, used: {} }, id: 'topTurn', test: () => true, objTest: null, landTest: null }); if (tt.lands) r.landsFromTop = true; }
    return r;
  }
  /**
   * Damage a source you control deals, after doublers and "+2" effects (614.1a; read/damage.js reads each one's `to`): to an
   * opponent, or (`o.perm`) to a permanent — an opponent's, or your own (`o.own`), or (`o.self`) to you. A modifier applies
   * where its words say: 'opp_side' an opponent or a permanent an opponent controls, 'opp' an opponent, 'any' anything.
   */
  modDamage(n, srcObj, o) {
    if (!(n > 0)) return n;
    o = o || {};
    const T = this.table, seats = T ? T.games.filter(h => !h.eliminated) : [this];
    const srcCtl = srcObj && srcObj.home && srcObj.home.you ? srcObj.home : this;
    // the player dealt the damage, or the controller of the permanent dealt it (null: a goldfish opponent)
    const to = o.self ? this : o.obj ? (o.obj.home || this) : o.to && o.to.you ? o.to : o.to && o.to.game ? o.to.game : null;
    const toPlayer = !o.perm && !o.obj;
    const mods = [];
    for (const h of seats) {
      const turnMods = (h.turnDamageMods || []).filter(m => m.until === (T ? T.turnId() : this.turnKey) || (m.until === 'next' && (h.turnSeq || 0) <= (m.seq || 0)));
      if (h.turnDamageMods && turnMods.length !== h.turnDamageMods.length) h.turnDamageMods = turnMods;
      for (const m of h.rules().damageMods.concat(turnMods)) {
        if (m.obj && m.obj.zone !== 'battlefield' && !m.temp) continue;
        if (m.noncombat && o.combat) continue;
        if ((m.combat === true || m.combatOnly) && !o.combat) continue;
        if (m.combat === false && o.combat) continue;
        if (m.cond && !(F.condition(h, { text: m.cond }, { src: m.obj }) === true)) continue;
        if (!this.dmgSrcFits(h, srcObj, srcCtl, m)) continue;
        // the recipient the words name, seen from the replacement's controller
        const tw = m.to || (m.perms ? 'opp_side' : 'opp');
        const ok = tw === 'any' ? true
          : tw === 'opp_side' ? (to ? to !== h : true)
          : tw === 'opp' ? toPlayer && (to ? to !== h : true)
          : tw === 'you' ? toPlayer && to === h
          : tw === 'self_perm' ? o.obj === m.obj
          : tw === 'creature' ? !!o.obj && (o.obj.home || this).isCreature(o.obj)
          : tw === 'enchanted' ? toPlayer && !!m.obj && to === m.obj.enchantsPlayer
          : tw === 'chosen' ? !!m.obj && to === (m.obj.chosenPlayer && (m.obj.chosenPlayer.game || m.obj.chosenPlayer))
          : tw === 'that_side' ? !!m.that && to === m.that
          : tw === 'player_battle' ? toPlayer || (!!o.obj && o.obj.def.types.has('battle')) : false;
        if (ok) mods.push({ h, m });
      }
    }
    if (!mods.length) return n;
    // a floor first ("…less than Ojer Axonil's power … deals damage equal to its power instead"): to opponents only
    for (const { m } of mods) if (m.floorPower && toPlayer && m.obj && m.obj.zone === 'battlefield') n = Math.max(n, (m.obj.home || this).chars(m.obj).power);
    let add = 0, mult = 1;
    for (const { h, m } of mods) {
      if (m.floorPower) continue;
      add += m.addPower ? (m.obj && m.obj.zone === 'battlefield' ? Math.max(0, (m.obj.home || h).chars(m.obj).power) : 0) : m.addCtr ? (m.obj && m.obj.zone === 'battlefield' ? ((m.obj.counters || {})[m.addCtr] || 0) : 0) : (m.add || 0);   // T97: addCtr, the counters of that kind on it now
      mult *= m.mult || 1;
    }
    if (mult > 64) this.skip(srcObj ? srcObj.def.name : '(kernel)', 'damage multiplier capped at 64');
    mult = Math.min(mult, 64);
    if (!add || mult === 1) return (n + add) * mult;
    // 616.1: the player dealt the damage (or the permanent's controller) chooses the order of the replacements: the "+N"
    // first or the doubling first (the AI takes the lesser; the person is asked)
    const opts = [n * mult + add, (n + add) * mult];
    const who = to && to.pilot && !o.peek ? to : null;   // (a combat prediction, Table#duel peek: no question)
    const pick = who && who.pilot.chooseDamageOrder ? who.pilot.chooseDamageOrder(who, opts, { n, add, mult, src: srcObj }) : null;
    return opts.includes(pick) ? pick : Math.min(...opts);
  }
  /** Does the damage replacement `m` (of seat `h`) cover damage from `src` (controlled by `ctl`)? read/damage.js mod.src. */
  dmgSrcFits(h, src, ctl, m) {
    const sp = m.src;
    if (!sp) return m.colors ? !!(src && (src.def.colors || []).some(c => m.colors.includes(c))) && ctl === h && !(m.other && src === m.obj) : ctl === h && !(m.other && src === m.obj);   // (older records)
    if (!src || !src.def) return false;
    if (sp.self) return src === m.obj;
    if (sp.host) return !!m.obj && src === m.obj.attachedTo;
    if (sp.that) return src === m.that;
    if (sp.ctl === 'you' && ctl !== h) return false;
    if (sp.other && src === m.obj) return false;
    const d = src.def, sh = src.home || h, onBf = src.zone === 'battlefield';
    if (sp.spell && !(src.zone === 'stack' || src.zone === 'gone' || (!d.isPermanent && !onBf))) return false;
    const colourOk = !sp.colors || (d.colors || []).some(c => sp.colors.includes(c));
    const typeOk = !sp.types || sp.types.some(t => (t === 'creature' && onBf ? sh.isCreature(src) : d.types.has(t)));
    const subOk = !sp.subs || sp.subs.some(x => F.hasSub(sh, src, x));
    if (sp.anyOf ? !(colourOk && sp.colors || typeOk && sp.types || subOk && sp.subs) : !(colourOk && typeOk && subOk)) return false;
    if (sp.odd && !((d.mv || 0) % 2 === 1)) return false;
    if (sp.counters && !Object.values(src.counters || {}).some(v => v > 0)) return false;
    if (sp.entered && !(onBf && src.enteredTurn === sh.turn && (!this.table || sh.turnSeq === (src.enteredSeq != null ? src.enteredSeq : sh.turnSeq)))) return false;
    if (sp.chosenType) { const t = m.obj && (m.obj.chosenType || h.chosenType); if (!t || !F.hasSub(sh, src, String(t).toLowerCase())) return false; }
    return true;
  }
  /**
   * P24: this player gets an emblem (114.1). `em` = { text, from, effects }; with `statics` (the quoted static ability's own
   * effects: pumps and keyword grants over a group) the emblem is also a standing source in the command zone
   * (Game#_refresh → Game#continuous), so it covers what arrives later too. Emblems have no characteristics (114.3) and
   * nothing removes them.
   */
  /** An emblem lasts the game; a "this turn" / "until your next turn" trigger kept as one (P24 turn_trigger) only that long. */
  emblemLive(em) {
    if (!em.until) return true;
    if (em.obj && em.obj.def.triggers.some(r => r.once && r.fired)) return false;   // T16: a "when you next" trigger, used
    const T = this.table, now = T ? T.turnId() : this.turnKey;
    if (em.until === 'eot') return now === em.t0;
    // T265: "until your next turn": until this player's next turn begins (its own turns are counted by turnSeq; turnKey also
    // changes on each opponent's turn, so a check made only then saw the emblem alive again after that turn had passed)
    if (em.until === 'next_turn' && em.s0 != null) return (this.turnSeq || 0) === em.s0;
    return !(now !== em.t0 && (T ? T.active === this : true) && this.turnKey !== em.k0);
  }
  addEmblem(em, statics) {
    if (em.until) { em.t0 = this.table ? this.table.turnId() : this.turnKey; em.k0 = this.turnKey; em.s0 = this.turnSeq || 0; }
    // a triggered ability (P24: "You get an emblem with 'Whenever you cast a spell, this emblem deals 5 damage to any target'")
    if (em.trigger) {
      const name = 'Emblem (' + (em.from || '') + ')', rec = Object.assign({ emblem: true, idx: 'emblem:' + ((this.emblems || []).length) }, em.trigger, em.bound ? { bound: new Set(em.bound) } : {});
      em.obj = { id: 'em' + this.name + ':' + ((this.emblems || []).length), emblem: true, zone: 'command', home: this, ts: BLANK.stamp ? BLANK.stamp(this) : 0, counters: {},
        def: { name, frontName: name, text: em.text, statics: [], triggers: [rec], activated: [], manaAbilities: [], replacements: [], keywords: new Map(), types: new Set(), subtypes: [], subLc: [], colors: [], isPermanent: false } };
    }
    // a standing grant to a group of your permanents (Game#rules reads it as a static of the emblem)
    if (em.grant) {
      const name = 'Emblem (' + (em.from || '') + ')', rec = { emblem: true, a: { kind: 'static', effects: [].concat(em.grant), text: em.text }, idx: 'emblem:' + ((this.emblems || []).length) };
      em.obj = { id: 'em' + this.name + ':' + ((this.emblems || []).length), emblem: true, grantSrc: true, zone: 'command', home: this, ts: BLANK.stamp ? BLANK.stamp(this) : 0, counters: {},
        def: { name, frontName: name, text: em.text, statics: [rec], triggers: [], activated: [], manaAbilities: [], replacements: [], keywords: new Map(), types: new Set(), subtypes: [], subLc: [], colors: [], isPermanent: false } };
    }
    if (statics && statics.length) {
      const name = 'Emblem (' + (em.from || '') + ')';
      const rec = { a: { kind: 'static', effects: statics, text: em.text }, idx: 'emblem:' + ((this.emblems || []).length) };
      em.obj = { id: 'em' + this.name + ':' + ((this.emblems || []).length), emblem: true, zone: 'command', home: this, ts: BLANK.stamp ? BLANK.stamp(this) : 0, counters: {},
        def: { name, frontName: name, text: em.text, statics: [rec], triggers: [], activated: [], manaAbilities: [], replacements: [], keywords: new Map(), types: new Set(), subLc: [], colors: [], isPermanent: false } };
    }
    // T244: a static ability another part reads from its source's fields: a standing prevention (prevent.js standing, def.rdPrev)
    // or a cast ban (Table#locksOn, em.locks); the emblem is that source in the command zone
    if (!em.obj && (em.prev || em.locks)) {
      const name = 'Emblem (' + (em.from || '') + ')';
      em.obj = { id: 'em' + this.name + ':' + ((this.emblems || []).length), emblem: true, zone: 'command', home: this, ts: BLANK.stamp ? BLANK.stamp(this) : 0, counters: {},
        def: { name, frontName: name, text: em.text, statics: [], triggers: [], activated: [], manaAbilities: [], replacements: [], keywords: new Map(), types: new Set(), subtypes: [], subLc: [], colors: [], isPermanent: false, rdPrev: em.prev ? [em.prev] : undefined } };
    }
    (this.emblems = this.emblems || []).push(em);
    this.dirty();
    this.note(`    you get an emblem: ${String(em.text || '').slice(0, 70)}`);
    return em;
  }
  /**
   * The standing grants that reach this player's permanents (113.6: the permanent has the ability, whoever's card gave it,
   * and its controller controls it): this player's own, another player's "All Slivers have …" / "Other Zombies have …",
   * and what another player's Aura or Equipment gives the permanent of this player's it is on. kind: 'grantActivated' |
   * 'grantMana' | 'grantTriggers'.
   */
  grants(kind) {
    const own = this.rules()[kind], T = this.table;
    if (!T || T.games.length < 2) return own;
    if (!this._xg || this._xg.epoch !== T.epoch) this._xg = { epoch: T.epoch };
    let out = this._xg[kind];
    if (out) return out;
    out = own;
    for (const s of T.games) {
      if (s === this || s.eliminated) continue;
      // (T121: an Aura or Equipment of another player's on a creature of this player's that just died: its "When this creature
      // dies" is the creature's, controlled by this player (113.8, 603.10a looks back); Game#_emit checks lastHost exactly)
      for (const k of s.rules()[kind]) if (k.attached ? (!!k.src.attachedTo && this.bf.includes(k.src.attachedTo)) || (!k.src.attachedTo && !!k.src.lastHost && k.src.lastHost.home === this && k.src.lastHost.zone !== 'battlefield') : everyones(k.filter)) { if (out === own) out = own.slice(); out.push(k.attached ? k : Object.assign({}, k, { g: s })); }   // g: the source's player, whom 'you' / 'your opponents' in its filter mean (P24b)
    }
    return (this._xg[kind] = out);
  }
  /** T268 (603.10a): a granted leaves-the-battlefield trigger ("When this creature dies", given by an Aura, Equipment, a soulbond
   * mate, a "creatures you control have" static) looks back: the grants the permanent had just before it left, taken as it leaves
   * (Game#move) and used by Game#_emit for that leaving. Leaving at the same time as others (a sweeper, a state-based check:
   * the lookBack batch): what each had as the batch began, before any of them left (a grant source, a soulbond mate, a condition). */
  leaveGrantsOf(obj, onlySrc) {
    const out = [];
    for (const k of this.grants('grantTriggers')) {
      if (k.holder || k.watch || !GRANT_LEAVE.has(k.event) || k.src.neutered || (onlySrc && k.src !== onlySrc)) continue;
      const on = k.attached ? k.src.attachedTo === obj : F.matches(k.g || this, k.filter, obj, k.src);
      if (on && !this.lostSince(obj, k.src.ts)) out.push(k);
    }
    return out;
  }
  /** T273 (603.10a): leaving at the same time as others (the lookBack batch), each permanent is as the batch began, before any
   * of them left: its keywords (a lord's undying / persist, "has persist as long as you control a black creature") and the granted
   * triggers about other objects it held ("Enchanted creature has 'Whenever another creature dies, …'", Game#watchGrantRecs).
   * Taken once, by the batch's first leaver, before it leaves. Null outside a batch. */
  batchSnap() {
    const T = this.table || this, lb = T.lookBack;
    if (!lb) return null;
    if (!lb.snap) {
      const kw = new Map(), watch = new Map(), lk = new Map();
      for (const g of (T.games || [this])) {
        for (const o of g.bf) { const ch = g.chars(o), ks = new Set(ch.keywords); kw.set(o, ks); lk.set(o, { power: ch.power, toughness: ch.toughness, after: ks.has('afterlife') ? g.kwParams(o, 'afterlife') : null, lki: TLV.snapshot(g, o, F) }); }   // T276: P/T, afterlife counts, last known information (608.2h)
        const w = g.watchGrantRecs(); if (w) for (const [o, rs] of w) watch.set(o, rs);
      }
      lb.snap = { kw, watch, lk };
    }
    return lb.snap;
  }
  snapLeaveGrants(obj) {
    const T = this.table || this, lb = T.lookBack;
    let ks = this.leaveGrantsOf(obj);
    if (lb) {   // the batch's first leaver: every permanent's leave grants as the batch began (all leave at the same time)
      if (!lb.grantSnap) { lb.grantSnap = new Map(); if ((T.games || [this]).some(g => g.grants('grantTriggers').some(k => GRANT_LEAVE.has(k.event)))) for (const g of (T.games || [this])) for (const o of g.bf) { if (o === obj) continue; const gk = g.leaveGrantsOf(o); if (gk.length) lb.grantSnap.set(o, gk); } }
      const was = lb.grantSnap.get(obj);
      if (was) for (const k of was) if (!ks.some(x => x.src === k.src && x.rec === k.rec)) ks = ks.concat([k]);   // (another seat's grant is a fresh copy each epoch, Game#grants)
    }
    obj.lastGrantTrigs = ks.length ? ks : null; obj.lastGrantMove = obj.moves;
  }
  /** Did this permanent lose all abilities after timestamp `ts` (613.7: what it was given before that is gone; what it is given later it has)? */
  lostSince(obj, ts) {
    if (obj.blank ? (ts || 0) < obj.blank.ts : (obj.blankLeftTs && obj.zone !== 'battlefield' && (ts || 0) < obj.blankLeftTs)) return true;
    if (obj.neutered && obj.neutered.aura && (ts || 0) < (obj.neutered.aura.ts || 0)) return true;
    return false;
  }
  /** Abilities other permanents grant to this one ("Creatures you control have '{T}: …'"). */
  grantedAbilities(obj) {
    const out = [];
    for (const k of this.grants('grantActivated')) {
      if (k.attached ? k.src.attachedTo !== obj : !F.matches(k.g || this, k.filter, obj, k.src)) continue;
      if (this.lostSince(obj, k.src.ts)) continue;                            // given before it lost all abilities (blank.js)
      out.push({ a: k.a || { cost: k.cost, effects: k.effects, text: k.text }, idx: k.idx, granted: true, granter: k.src });   // granter: the permanent that gives it (a cost that sacrifices or unattaches it)   // k.a: the granted ability as read (read/grant_ability.js); its cost and timing are read/activated.js's
    }
    // a granted outlast [cost] (702.107a; Enduring Sliver, Arcus Acolyte): the ability k7c builds for a printed one, one per instance
    if (obj.zone === 'battlefield' && this.hasKw(obj, 'outlast')) (this.chars(obj).kwParam || {}).outlast?.forEach((c, i) => { if (typeof c === 'string') out.push({ a: { kind: 'activated', cost: { mana: c, tap: true }, activation_limit: 'sorcery_only',
      effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { or_self: true } }, text: 'Put a +1/+1 counter on this creature' }],
      text: `Outlast ${c} (${c}, {T}: Put a +1/+1 counter on this creature. Activate only as a sorcery.)` }, idx: 'outlast:g' + i, outlast: true, granted: true }); });
    // a granted equip [cost] (Astor): "attach to target creature you control; activate only as a sorcery", one per instance
    if (obj.zone === 'battlefield' && obj.def.isEquipment && this.hasKw(obj, 'equip')) (this.chars(obj).kwParam || {}).equip?.forEach((c, i) => { if (typeof c === 'string') out.push({ a: { kind: 'activated', cost: { mana: c },
      effects: [{ op: 'attach', target: { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 } }], text: 'Equip ' + c }, idx: 'equip:g' + i, granted: true }); });
    // abilities it gained itself ("I — This Saga gains '{2}, {T}: Create …'", Urza's Saga)
    if (obj.gainedActs) { const now = this.table ? this.table.turnId() : this.turnKey; for (const rec of obj.gainedActs) if (!(rec.ts && this.lostSince(obj, rec.ts)) && !(rec.while && !rec.while()) && (rec.until == null || ((rec.until === now || (rec.until.by && (rec.until.by.turnSeq || 0) === rec.until.seq)) && rec.entry === (obj.bfEntries || 0)))) out.push(rec); }   // backup's grants last until end of turn (K7c)
    const inh = obj.def.inherits;
    if (inh && !inh.holders) for (const c of this.inheritFrom(obj)) for (const rec of c.def.activated) if (!rec.levelUp) out.push(Object.assign({}, rec, { granted: true, from: c.def.name }));
    for (const s of this.inheritSources(obj)) for (const c of this.inheritFrom(s)) for (const rec of c.def.activated) if (!rec.levelUp) out.push(Object.assign({}, rec, { granted: true, from: c.def.name }));   // T18 (Agatha's Soul Cauldron)
    return out;
  }
  /** T18: the permanents of ours whose "creatures you control with +1/+1 counters on them have all activated abilities of …"
   *  (def.inherits.holders, read/grant_ability.js inheritOf) gives `obj` those abilities now. */
  inheritSources(obj) {
    if (!obj || obj.zone !== 'battlefield' || !this.bf.includes(obj)) return [];
    let out = null;
    for (const s of this.bf) { const h = s.def.inherits && s.def.inherits.holders; if (!h || s === obj || s.neutered || s.phasedOut) continue;
      if (h.types.includes('creature') && !this.isCreature(obj)) continue;
      if (h.counter && !(((obj.counters || {})[h.counter] || 0) > 0)) continue;
      if (h.sub && !F.hasSub(this, obj, h.sub)) continue;   // T190: "Foods you control have …" (Hazel's Brewmaster)
      (out = out || []).push(s); }
    return out || [];
  }
  /** The cards whose activated abilities `obj` has ("Thranduil has all activated abilities of all Elf cards in your graveyard"). */
  inheritFrom(obj) {
    const inh = obj.def.inherits;
    if (!inh) return [];
    // (read/grant_ability.js inheritOf: which cards, in which zone; fields only)
    const fits = c => !inh.whats || inh.whats.some(w => w === 'historic' ? false : (c.def.subLc || []).includes(w) || c.def.types.has(w));
    if (inh.zone === 'top') { const c = this.you.library[0]; return c && fits(c) ? [c] : []; }
    if (inh.zone === 'exile') return (this.table ? this.table.games : [this]).flatMap(h => h.you.exile).filter(c => (c.exiledWith === obj || obj.imprinted === c) && fits(c));
    if (inh.zone === 'battlefield') {
      const all = this.bf.map(o => [o, true]).concat((inh.whose === 'any' || inh.whose === 'opp') && this.table ? this.foreignBf().map(o => [o, false]) : []).filter(([o, mine]) => inh.whose !== 'opp' || !mine);
      return all.filter(([o]) => o !== obj && (!inh.whats || inh.whats.some(w => w === 'creature' ? (o.home || this).isCreature(o) : o.def.types.has(w) || F.hasSub(o.home || this, o, w)))
        && (!inh.legendary || o.def.isLegendary) && (!inh.counter || ((o.counters || {})[inh.counter] || 0) > 0) && (!inh.notSameName || o.def.name !== obj.def.name)).map(([o]) => o);
    }
    const gys = inh.all && this.table ? [this.you.graveyard].concat(this.opps.filter(p => p.game && !p.dead).map(p => p.game.you.graveyard)) : [this.you.graveyard];
    const out = [];
    for (const gy of gys) for (const c of gy) if (fits(c)) out.push(c);
    return out;
  }
  /** Mana abilities, the inherited ones included (Thranduil with Elvish Archdruid in the graveyard). */
  manaRecs(obj) {
    const d = obj.def;
    const hs = this.inheritSources(obj);
    if ((!d.inherits || d.inherits.holders) && !obj.gainedMana && !hs.length) return d.manaAbilities;
    const now = this.table ? this.table.turnId() : this.turnKey;   // a grant until end of turn / your next turn ends (effects mana_group)
    const out = d.manaAbilities.concat((obj.gainedMana || []).filter(rec => !(rec.while && !rec.while())).filter(rec => rec.until == null || ((rec.until === now || (rec.until.by && (rec.until.by.turnSeq || 0) === rec.until.seq)) && rec.entry === (obj.bfEntries || 0))));
    for (const c of d.inherits && !d.inherits.holders ? this.inheritFrom(obj) : []) for (const rec of c.def.manaAbilities) out.push(Object.assign({}, rec, { granted: true, from: c.def.name }));
    for (const s2 of hs) for (const c of this.inheritFrom(s2)) for (const rec of c.def.manaAbilities) out.push(Object.assign({}, rec, { granted: true, from: c.def.name }));   // T18 (Agatha's Soul Cauldron)
    return out;
  }
  /** P54d: why this player can't play lands now ("Players can't play lands": lock no_land; "Target player can't play lands this
   * turn": Table landBans), or null. */
  landBanWhy() {
    const T = this.table; if (!T) return null;
    const lk = T.locked(this, 'no_land'); if (lk) return `${lk[0].o.def.name}: ${lk[0].l.you ? 'you' : 'players'} can't play lands`;
    const b = (T.landBans || []).find(x => x.turn === T.turnId() && x.seat === this.seat); if (b) return `${b.src}: you can't play lands this turn`;
    return null;
  }
  landPlays() {
    if (this.landBanWhy()) return 0;
    // "Each player may play an additional land on each of their turns" (Ghirapur Orrery, Rites of Flourishing): anyone's.
    const each = o => !o.neutered && (o.def._eachLand !== undefined ? o.def._eachLand : (o.def._eachLand = /\beach player may play an additional land (?:on|during) each of their turns\b/i.test(o.def.text || '')));
    const k = this.bf.concat(this.foreignBf()).filter(each).length;
    return this.you.landPlays + this.rules().extraLands + k;
  }
  /** The cleanup step's discard (514.1): the active player with more cards in hand than their maximum hand size discards down
   * to it, choosing which; no maximum hand size (402.2) means none. Returns the cards discarded. */
  cleanupHand() {
    const hl = this.table && this.table.locked(this, 'hand_minus');
    const maxHand = Math.max(0, this.maxHandSize() - (hl ? hl.reduce((n, x) => n + x.l.n, 0) : 0));
    if (this.noMaxHand() || this.you.hand.length <= maxHand) return [];
    const out = [];
    out.push(...this.discardAll(this.pilot.chooseDiscard(this, this.you.hand.length - maxHand) || []));
    return out;
  }
  /** "Your maximum hand size is five" (Necrodominance): the smallest such number among this player's permanents, else seven. */
  maxHandSize() {
    let n = MAX_HAND;
    // 402.2 / 613.7: the latest 'is N' sets it (Necrodominance five, Twenty-Toed Toad twenty), then the changes apply
    let ts = -Infinity;
    for (const o of this.bf) { if (o.neutered) continue; const mh = RS.rdr(o.def).maxHand; if (mh != null && Number.isFinite(mh) && (o.ts || 0) >= ts) { n = mh; ts = o.ts || 0; } }
    for (const o of this.bf) if (!o.neutered && !o.faceDown) n += RS.rdr(o.def).maxHandDelta || 0;   // P54d: Thought Eater -3, Trusted Advisor +2
    return Math.max(0, n);
  }
  /**
   * A card or permanent that would be put into this player's graveyard: the replacement that sends it elsewhere instead
   * (614.1a; fields from read/replacement.js def.rdReps.gy), or null. Its own replacement applies first (614.15); among
   * the others, when they send it to different places, its owner chooses (616.1: pilot.chooseReplacement; `dry` asks no
   * one). Returns { to: 'exile' | 'hand' | 'library', where: 'shuffle' | 'top' | 'bottom' | null, by }.
   */
  gyReplace(obj, from, wasCreature, dry) {
    const zone = k => (k.to === 'exile' ? { to: 'exile', where: null } : k.to === 'hand' ? { to: 'hand', where: null } : { to: 'library', where: k.to });
    const own = obj.def.rdReps && !(from === 'battlefield' && obj.neutered) ? obj.def.rdReps.gy.filter(k => k.what === 'self' && (k.from === 'anywhere' || from === 'battlefield')) : [];
    if (own.length) return Object.assign(zone(own[0]), { by: obj }, own[0].rider ? { k: own[0], h: obj.home && obj.home.you ? obj.home : this } : {});   // T221: its own rider (Ugin's Nexus), done by its controller
    const ctl = obj.home && obj.home.you ? obj.home : this, cands = [];
    // T2: a spell's "If a card would be put into your graveyard from anywhere this turn, exile that card instead" (Yawgmoth's
    // Will: Game#cast sets gyTurnKey as it resolves)
    if (this.gyTurnKey && this.gyTurnKey === (this.table ? this.table.turnId() : this.turnKey)) cands.push({ to: 'exile', where: null, by: this.gyTurnBy || null, k: { to: 'exile' } });
    for (const h of [this].concat((this.opps || []).map(p => p.game).filter(x => x && !x.eliminated))) for (const o of h.bf) {
      const list = o.def.rdReps && o.def.rdReps.gy;
      if (!list || !list.length || o.neutered || o.phasedOut || o.faceDown) continue;
      for (const k of list) {
        if (k.what === 'self') continue;
        if (k.what === 'card') { if ((k.whose === 'you' && h !== this) || (k.whose === 'opp' && h === this) || (obj.isToken && !k.tokens)) continue;
          if (k.notCtl && (obj.ctlWas || ctl) === h) continue; }   // T283: "a card you didn't control" (its last controller; a card in a hidden zone is its owner's, 108.4a)
        else {
          if (from !== 'battlefield' || (k.what === 'creature' && !wasCreature)) continue;
          if ((k.ctl === 'you' && ctl !== h) || (k.ctl === 'opp' && ctl === h) || (k.other && o === obj) || (k.nontoken && obj.isToken)) continue;
          if (k.subs && !k.subs.some(sb => F.hasSub(ctl, obj, sb))) continue;
        }
        cands.push(Object.assign(zone(k), { by: o, k, h }));
      }
    }
    if (!cands.length) return null;
    const kinds = [...new Set(cands.map(c => c.k.to))];
    if (kinds.length < 2 || dry || !this.pilot.chooseReplacement) return cands[0];
    const first = kinds.map(t => cands.find(c => c.k.to === t));
    const i = this.pilot.chooseReplacement(this, { what: 'zone', src: obj, text: `${obj.def.name} would be put into a graveyard: which applies?` }, first.map(c => `${c.by.def.name}: ${c.to === 'exile' ? 'exile it' : c.to === 'hand' ? 'return it to hand' : c.where === 'shuffle' ? 'shuffle it into the library' : 'put it on the ' + c.where + ' of the library'}`));
    return first[i] || first[0];
  }
  /** (kept for callers) is a card going to this player's graveyard exiled instead? */
  gyExiled(obj) { const r = this.gyReplace(obj, obj.zone, obj.zone === 'battlefield' && this.isCreature(obj), true); return !!r && r.to === 'exile'; }
  /** A replacement run as the permanent enters ("enters with N counters", the hideaway exile): read/replacement.js. */
  _simpleReplacement(rec) { return !!RR.read(rec, null).simple; }

  // ── zones ─────────────────────────────────────────────────────────────────
  _remove(obj) {
    const arr = this.you[obj.zone];
    if (arr) { const i = arr.indexOf(obj); if (i >= 0) arr.splice(i, 1); }
  }
  /** Move an object between zones, firing zone-change events. Returns false if it ceased to exist. */
  move(obj, to, opts) {
    opts = opts || {};
    const from = obj.zone;
    // T138: a card in ANOTHER player's library / graveyard / hand put onto this player's battlefield ("put … from among them onto
    // the battlefield under your control", Lonis): it leaves its owner's zone and enters here as that owner's card (Game#borrow's
    // stand-in, which goes home to its owner's zones when it leaves); before, it stayed in the owner's zone as well
    if (to === 'battlefield' && this.table && (from === 'library' || from === 'graveyard' || from === 'hand') && !(this.you[from] || []).includes(obj)) {
      const h = this.table.games.find(x => x !== this && (x.you[from] || []).includes(obj));
      if (h) { const p = this.borrow(h, obj, 'quiet'); return p ? this.move(p, to, opts) : false; }
    }
    // T344: "Xantcha enters under the control of an opponent of your choice" (read/replacement.js enterUnderOpp): the player putting
    // it onto the battlefield chooses one of their opponents as it would enter (the person is asked: chooseNamedOpp); it enters on
    // that player's battlefield as its owner's card (Game#borrow's stand-in, which goes home to its owner's zones when it leaves)
    if (to === 'battlefield' && from !== 'battlefield' && this.table && obj.def && obj.def.rdReps && obj.def.rdReps.enterUnderOpp && !obj.stolen && !opts.underOpp) {
      const opps = this.livingOpps().filter(p => p.game && !p.game.eliminated);
      if (opps.length) {
        const p = (this.pilot.chooseNamedOpp ? this.pilot.chooseNamedOpp(this, opps, obj.def.name + ' enters under the control of') : null) || opps[0], h = opps.includes(p) ? p.game : opps[0].game;
        this.note(`    ${obj.def.name} enters under ${h.name}'s control (${this.name}'s choice)`);
        const n = h.borrow(this, obj, 'quiet'); if (!n) return false;
        return h.move(n, 'battlefield', Object.assign({}, opts, { underOpp: true }));
      }
    }
    if (obj.discardKey) obj.discardKey = null;   // K6b: a new object (400.7); Game#discard stamps it again
    if (to === 'exile' && from === 'battlefield' && this.table && this.trigTokenSafe(obj)) { this.note(`    ${obj.def.name} can't be exiled (a triggered ability you control)`); return false; }   // T36 (The Master, Multiplied)
    if (obj.uncounterable && from === 'stack' && to !== 'stack') obj.uncounterable = false;   // T23: a spell's "can't be countered" ends with the spell (400.7)
    // P54k: "Creature cards in graveyards can't enter the battlefield" (Grafdigger's Cage) and the like: it stays where it is.
    if (to === 'battlefield' && from !== 'battlefield' && this.table && obj.def) { const w = this.table.enterBanWhy(this, obj, from); if (w) { this.note(`    ${obj.def.name} can't enter the battlefield (${w})`); return false; } }
    // T2: "If a nontoken creature would enter and it wasn't cast, exile it instead" (Containment Priest; def.rdReps.enterExile):
    // a creature card coming from anywhere but the stack (a spell that resolves was cast)
    if (to === 'battlefield' && ['hand', 'graveyard', 'exile', 'library', 'command'].includes(from) && this.table && obj.def && obj.def.types && obj.def.types.has('creature')) {
      const ext = this.table.enterExileTurn && this.table.enterExileTurn.key === this.table.turnId() && !(this.table.enterExileTurn.nontoken && obj.isToken) ? this.table.enterExileTurn : null;   // T92: a spell's, this turn
      const pr = (ext && ext.src) || this.table.games.filter(h => !h.eliminated).flatMap(h => h.bf).find(o => o !== obj && !o.neutered && !o.phasedOut && o.def.rdReps && o.def.rdReps.enterExile && !(o.def.rdReps.enterExile.nontoken && obj.isToken));
      if (pr) { this.note(`    ${obj.def.name} is exiled instead of entering (${pr.def.name})`); return this.move(obj, 'exile', {}); }
    }
    // last known information (608.2h): its power and toughness as it last existed on the battlefield (Fling: "the sacrificed creature's power")
    if (from === 'battlefield' && to !== 'battlefield' && obj.def && (obj.home || this).isCreature(obj)) { try { const c = (obj.home || this).chars(obj); obj.lkiPT = { power: c.power, toughness: c.toughness }; } catch (_) { obj.lkiPT = null; } }
    if (obj.escaped && to !== 'stack' && to !== 'battlefield') obj.escaped = false;   // a new object: it no longer "escaped"
    if (from === 'graveyard' && to !== 'graveyard') { const ow = [this].concat(this.table ? this.table.games : []).find(h => h.you.graveyard.includes(obj)); if (ow) ow.turnLog('leftGy').push({ def: obj.def }); obj.leftGyOf = ow || null; }   // P33b: "if a card left your graveyard this turn"
    if (from === 'graveyard' && to !== 'graveyard') { obj.gyCastUntil = 0; obj.gyAdvUntil = 0; }                // a permission to cast it from the graveyard (Zul Ashur) is for that card there
    if (from === 'exile' && to !== 'exile') { obj.warpedAt = null; obj.exiledWith = null; obj.foretold = null; obj.playableUntil = 0; obj.playMore = 0; obj.playLess = 0; obj.playUndaunted = false; obj.exiledFaceDown = false; obj.remainOf = null; }   // 400.7: a new object, no longer "exiled with" anything, and no permission to play it
    if (obj.chosenMode && from === 'battlefield' && to !== 'battlefield') obj.chosenMode = null;   // the Sieges: chosen again as it enters
    // A finality counter (122.1h): "If this permanent would be put into a graveyard from the battlefield, exile it instead."
    if (from === 'battlefield' && to === 'graveyard' && obj.counters && obj.counters.finality > 0) { this.note(`    ${obj.def.name} is exiled instead (finality counter)`); to = 'exile'; }
    // T215: "If this land would enter, sacrifice two untapped lands instead. If you do, put this land onto the battlefield. If you
    // don't, put it into its owner's graveyard." (Lotus Vale; read/replacement.js enterSac): no choice whether, only which
    if (to === 'battlefield' && from !== 'battlefield' && obj.def.rdReps && obj.def.rdReps.enterSac) {
      const es = obj.def.rdReps.enterSac, F2 = require('./filter');
      const cands = this.bf.filter(o => o !== obj && o.zone === 'battlefield' && this.isLandObj(o) && (!es.untapped || !o.tapped) && (!es.sub || F2.hasSub(this, o, es.sub)) && !this.sacProtected(o));
      if (cands.length < es.n) { this.note(`    ${obj.def.name}: can't sacrifice ${es.n === 2 ? 'two' : 'a'}${es.untapped ? ' untapped' : ''} ${es.sub || 'land'}${es.n === 2 ? 's' : ''} — it goes to the graveyard`); return this.move(obj, 'graveyard', opts); }
      const pick = (this.pilot.chooseSacrifice ? this.pilot.chooseSacrifice(this, cands, es.n, obj) || [] : []).filter(o => cands.includes(o));
      const gone = pick.length === es.n ? pick : cands.slice(0, es.n);
      for (const o of gone) this.sacrifice(o);
    }
    // Mox Diamond: "If this artifact would enter, you may discard a land card instead. If you do, put it onto the battlefield.
    // If you don't, put it into its owner's graveyard."
    if (to === 'battlefield' && from !== 'battlefield' && obj.def.rdReps && obj.def.rdReps.enterCost === 'discard_land') {
      let land = this.you.hand.filter(o => o.def.isLand).sort((a, b) => (a.def.types.has('basic') ? 0 : 1) - (b.def.types.has('basic') ? 0 : 1))[0];
      if (!land) { this.note(`    ${obj.def.name}: no land to discard — it goes to the graveyard`); return this.move(obj, 'graveyard', opts); }
      // T23: "you may" — the person is asked, and picks the land (the AI discards, basic lands first)
      if (this.isHuman) {
        const yes = this.pilot.chooseMay ? this.pilot.chooseMay(this, { src: obj }, `${obj.def.name}: discard a land card? (If you don't, it goes to the graveyard.)`) : true;
        if (!yes) { this.note(`    ${obj.def.name}: no land discarded — it goes to the graveyard`); return this.move(obj, 'graveyard', opts); }
        const pick = (this.pilot.chooseDiscard ? this.pilot.chooseDiscard(this, 1, null, { only: o => o.def.isLand }) : null) || [];
        if (pick[0] && pick[0].def.isLand && this.you.hand.includes(pick[0])) land = pick[0];
      }
      this.note(`    ${obj.def.name}: discard ${land.def.name}`); this.discard(land);
    }
    // "…until this leaves the battlefield": what it exiled comes back under its owner's control.
    if (from === 'battlefield' && to !== 'battlefield' && obj.exileUntil) {
      const back = obj.exileUntil; obj.exileUntil = null;
      for (const { o, h, to } of back) if (o.zone === 'exile' && !h.eliminated) { h.move(o, to || (o.def.isPermanent ? 'battlefield' : 'hand')); h.note(`    ${o.def.name} returns (${obj.def.name} left the battlefield)`); }
    }
    // A mutated permanent is several cards: when it leaves, each goes to the same zone, and it is its own card again.
    if (from === 'battlefield' && to !== 'battlefield' && obj.merged && obj.merged.length) {
      const cards = obj.merged; obj.merged = null;
      if (obj.ownDef) { obj.def = obj.ownDef; obj.ownDef = null; }
      const r = this.move(obj, to, opts);
      for (const c of cards) { c.zone = 'limbo'; this.move(c, to === 'command' ? 'graveyard' : to); }
      return r;
    }
    if (from === to && to !== 'library') return true;
    // Harmonize / flashback paid (Game#cast): exiled instead of going anywhere else as it leaves the stack (702.180a, 702.34a).
    if (from === 'stack' && obj.stackExile) { obj.stackExile = false; if (to !== 'exile' && !obj.castCopy) { this.note(`    ${obj.def.name} is exiled instead (it was cast for its ${obj.castMode === 'harmonize' ? 'harmonize' : 'flashback'} cost)`); to = 'exile'; } }
    if (from === 'battlefield') obj.impending = false;                        // impending: only "this permanent's" cost was paid
    // A copy of a card cast as a spell (cipher, 707.12) ceases to exist once it leaves the stack (a permanent's copy: a token).
    if (obj.castCopy && from === 'stack' && to !== 'battlefield') { this._remove(obj); obj.zone = 'gone'; return false; }
    if (obj.castCopy && from === 'stack' && to === 'battlefield') obj.isToken = true;
    // Each zone change makes a new object (400.7): `moves` counts them. Last-known keywords, for "whenever a creature with
    // flying dies" (603.10): good while the card stays where it went (Game#hadKw).
    obj.moves = (obj.moves || 0) + 1;
    if (obj.zone === 'battlefield' && to !== 'battlefield') { const bs = this.batchSnap(), bk = bs && bs.kw.get(obj), bl = bk && bs.lk.get(obj), lk = bl || this.chars(obj); obj.lastKw = new Set(bk || lk.keywords); obj.lastPower = lk.power; obj.lastToughness = lk.toughness; obj.lastKwMove = obj.moves; obj.lastAfterlife = bl ? bl.after : obj.lastKw.has('afterlife') ? this.kwParams(obj, 'afterlife') : null; obj.lki = bl ? Object.assign({}, bl.lki, { moves: obj.moves }) : TLV.snapshot(this, obj, F); }   // T276: in a batch, all of it as the batch began   // P27: what it was as it left (603.10a)
    // Leaving at the same time as others (a state-based check, a sweeper): they see each other leave (603.10a).
    { const T = this.table || this; if (obj.zone === 'battlefield' && to !== 'battlefield' && T.lookBack) T.lookBack.push({ obj, g: this }); }
    if (obj.zone === 'battlefield' && to !== 'battlefield') this.snapLeaveGrants(obj);   // T268: granted leaves-the-battlefield triggers as it left (603.10a)
    if (from === 'exile') { obj.onAdventure = false; obj.plotted = null; }
    if (to === 'exile' && from !== 'exile') { const T = this.table || this, k = this.table ? this.table.turnId() : this.turnKey; if (T.exiledKey !== k) { T.exiledKey = k; T.exiledN = 0; } T.exiledN++; }   // P33g: "if one or more cards were put into exile this turn" (any player's)      // a plotted card is plotted only while it stays in exile
    if (to === 'graveyard') { const k = from === 'battlefield' ? this.dmgKey() : null; obj.gyFromBf = k; if (obj.ownerCard && obj.ownerCard.card) obj.ownerCard.card.gyFromBf = k; }   // "put there from the battlefield this turn"
    if (to === 'graveyard' && obj.def.isCreature && !obj.isToken) this.gyCreatureKey = this.turnKey;
    // Something taken from another player: when it leaves the battlefield, the card goes to its owner's zone.
    // "If it would leave the battlefield, exile it instead" (unearth; Gruesome Encore's rider) before a borrowed object goes home
    // a granted "if this creature would leave the battlefield [die], exile it instead" (P24 leave_exile): while it lasts, on this object, not lost since
    if (obj.exileInstead && from === 'battlefield' && to !== 'battlefield') { const x = obj.exileInstead, now = this.table ? this.table.turnId() : this.turnKey; obj.exileInstead = null; if ((!x.die || (to === 'graveyard' && this.isCreature(obj))) && x.entry === (obj.bfEntries || 0) && !this.lostSince(obj, x.ts) && (x.until == null || x.until === now || (x.until.by && (x.until.by.turnSeq || 0) === x.until.seq))) obj.unearthed = true; }
    if (obj.unearthed && from === 'battlefield' && to !== 'battlefield') { obj.unearthed = false; if (to !== 'exile') to = 'exile'; }
    if (obj.stolen && obj.stolen.held && from === 'exile' && (to === 'stack' || to === 'battlefield')) { const { from: h, card } = obj.stolen; if (card.zone === 'exile') { h._remove(card); card.zone = 'limbo'; } obj.stolen.held = false; }
    if (obj.stolen && to !== 'battlefield' && to !== 'stack' && !(from === to)) {
      const { from: h, card } = obj.stolen;
      this._remove(obj); obj.zone = 'gone'; obj.stolen = null; obj.ownerCard = { h, card };   // what a "dies" trigger's "it" now is
      // T111: "whenever equipped / enchanted creature dies" of a borrowed creature (Resurrection Orb, Skullclamp on a stolen one) reads lastHostKey /
      // lastHostEntry (Game#_emit): set them as the plain path does, on every seat's attachments
      if (from === 'battlefield') { for (const h of this.table ? this.table.games : [this]) for (const o of h.bf) if (o.attachedTo === obj) { o.attachedTo = null; o.lastHost = obj; o.lastHostKey = h.turnKey; o.lastHostEntry = obj.bfEntries || 0; if (h !== this) h.dirty(); }
      if (to === 'graveyard') this.emit('dies', { obj }); this.emit('ltb', { obj, to }); }
      if (card.zone === 'exile' && to === 'exile') { this.dirty(); return false; }
      const ck0 = from === 'battlefield' && to === 'graveyard' ? this._comebackKind(obj) : null;   // K1: persist / undying of a stolen creature
      if (!h.eliminated && !card.isToken) { card.zone = 'limbo'; card.ctlWas = this; try { h.move(card, to, opts); } finally { card.ctlWas = null; } }   // (T283: who controlled it last, for "a card you didn't control")
      if (ck0 && card.zone === 'graveyard') this._queueComeback(obj, ck0, h, card);
      this.dirty();
      return false;
    }
    if (obj.pacifies && from === 'battlefield') { const h = obj.pacifies; if (h.pacified === obj) h.pacified = null; if (h.neutered && h.neutered.aura === obj) { if (h.neutered.land) h.notCreature = false; h.neutered = null; } if (h.home) h.home.dirty(); obj.pacifies = null; }
    // The commander goes back to the command zone instead of a graveyard / exile / hand / library.
    const askedTo = to;
    if (obj.isCommander && from !== 'command' && to !== 'battlefield' && to !== 'stack' && to !== 'command' && !(to === 'exile' && (opts.blink || opts.commanderExile)) && !(to === 'graveyard' && opts.commanderChoice) && !((to === 'hand' || to === 'library') && (opts.commanderChoice || !this.commanderInstead(obj, to)))) to = 'command';   // (hand / library: 903.9b, the owner may put it into the command zone instead: commanderInstead)   // (destroyed: 903.9a, graveyard first, the owner chooses as a state-based action)
    if (obj.unearthed && from === 'battlefield' && to !== 'battlefield') { obj.unearthed = false; if (to !== 'exile') to = 'exile'; }
    // Persist / undying: read before the object forgets its counters.
    let comeback = from === 'battlefield' && to === 'graveyard' ? this._comebackKind(obj) : null;
    const wasCreature = from === 'battlefield' && this.wasCreature(obj);
    // "If a creature an opponent controls would die, exile it instead" (Vren, the Relentless) — and the table counts creatures exiled this turn.
    // "If a card or token would be put into your graveyard from anywhere, exile it instead" (Necrodominance), "…into a
    // graveyard…" (Rest in Peace), "If a card would be put into an opponent's graveyard…" (Leyline of the Void).
    const gz = to === 'graveyard' || (to === 'command' && askedTo === 'graveyard') ? this.gyReplace(obj, from, wasCreature, to === 'command') : null;
    let gzCounter = null, riderNow = null;
    if (to === 'graveyard' && gz) {
      to = gz.to; comeback = null; gzCounter = gz.k && gz.k.counter && gz.to === 'exile' ? gz.k.counter : null;   // "… exile it with a void counter on it" (Dauthi)
      if (gz.to === 'library') opts = Object.assign({}, opts, gz.where === 'bottom' ? { bottom: true } : {}, { shuffleIn: gz.where === 'shuffle' });
      // T92: the replacement's rider (read/replacement.js gy.rider): done by its controller now (Kalitas), or a reflexive trigger (Head of the Hunt)
      if (gz.to === 'exile' && gz.k && gz.k.rider && gz.h && gz.k.riderEffects && gz.k.riderEffects.length) {
        if (gz.k.rider === 'reflexive') gz.h.queueDelayed(gz.by, gz.k.riderText || gz.by.def.name, { effects: gz.k.riderEffects });
        else riderNow = gz;
      }
      this.note(`    ${obj.def.name} is ${gz.to === 'exile' ? 'exiled' : gz.to === 'hand' ? "returned to its owner's hand" : gz.where === 'shuffle' ? "shuffled into its owner's library" : 'put on the ' + gz.where + " of its owner's library"} instead${gz.by && gz.by !== obj ? ' (' + gz.by.def.name + ')' : ''}`);
    }
    // A commander that is exiled, or that would die while something exiles it instead, IS exiled first; its owner then
    // moves it to the command zone as a state-based action (903.9a). The engine moves it there at once, so the exile is
    // counted here ("creatures that were exiled under your opponents' control this turn", Vren, the Relentless).
    if (wasCreature && to === 'command' && this.table && (askedTo === 'exile' || (gz && gz.to === 'exile'))) this.table.noteExiled(this);
    if ((wasCreature || obj.def.isPlaneswalker) && to === 'graveyard' && obj.exileIfDies && obj.exileIfDies === (this.table ? this.table.turnId() : this.turnKey)) { to = 'exile'; comeback = null; }   // Suplex, Lava Coil
    // P22b: "If a creature dealt damage by this creature this turn would die, exile it instead" (Frostwielder; def.rdReps.dieBySelf)
    if (wasCreature && to === 'graveyard' && from === 'battlefield' && obj.hurtKey === this.dmgKey() && (obj.hurtBy || []).some(x => x.src && x.src.zone === 'battlefield' && (x.src.bfEntries || 0) === x.entry && x.src.def.rdReps && x.src.def.rdReps.dieBySelf && !x.src.neutered)) { to = 'exile'; comeback = null; this.note(`    ${obj.def.name} is exiled instead`); }
    // a spell's "if a permanent you control would be put into a graveyard from the battlefield this turn, exile it instead"
    // (Cosmic Intervention: effects.js exileBy 'turn_instead' leaves { key, what, caught } here for the turn)
    if (from === 'battlefield' && to === 'graveyard' && this.exileInstead && this.exileInstead.length) {
      const key = this.table ? this.table.turnId() : this.turnKey;
      this.exileInstead = this.exileInstead.filter(x => x.key === key);
      const hit = this.exileInstead.find(x => x.what === 'permanent' || wasCreature);
      if (hit) { to = 'exile'; comeback = null; hit.caught.push(obj); this.note(`    ${obj.def.name} is exiled instead`); }
    }
    if (from === 'battlefield') obj.exileIfDies = null;
    if (from === 'battlefield') { obj.monstrous = false; obj.renowned = false; obj.bargained = false; obj.hidden = null; }   // …nor can it play what the old one hid (hideaway, 400.7)                         // a new object is not monstrous (701.37c)
    if (from === 'graveyard') { obj.fbGrant = null; obj.fbGrantCost = null; obj.gyKwGrant = null; }
    if (wasCreature && to === 'exile' && this.table) this.table.noteExiled(this);
    // An earthbent land that dies or is exiled comes back tapped, a plain land again.
    const quake = from === 'battlefield' && obj.earthbent && !obj.isToken && (to === 'graveyard' || to === 'exile') ? (obj.earthbent === true ? this : obj.earthbent) : null;
    if (from === 'battlefield') { obj.lastAnimSub0 = obj.animated && obj.animated.sub; obj.earthbent = false; obj.animated = null; obj.setT = null; obj.setP = null; obj.wasNonCreature = !!obj.notCreature; obj.notCreature = false; }
    if (from === 'exile' && to !== 'exile') obj.airbent = false;
    // An Aura had made it a plain 1/1 (blank.js): it leaves as that (what saw it leave saw no abilities) and is its own card
    // again everywhere else; Auras on other players' battlefields let go of it too (it is a new object if it returns).
    let blankLeft = null;
    if (from === 'battlefield' && obj.blank) { blankLeft = obj.def; obj.blankLeftTs = obj.blank.ts; if (obj.blank.lay) LAY.leave(this, obj); else BLANK.lift(this, obj); }
    if (from === 'battlefield' && (obj.shape || obj.fx)) LAY.leave(this, obj);                 // a new object if it comes back (400.7)   // blankLeftTs: what it had been given before it lost its abilities does not see it leave either (lostSince)
    const transformedLeft = from === 'battlefield' && to !== 'battlefield' ? obj.transformedDef : null;
    let backLeft = null;   // a transformed permanent leaves as its back face: what sees it leave (its own abilities too) sees that face (603.10a)
    if (from === 'battlefield' && this.table) for (const h of this.table.games) if (h !== this) for (const o of h.bf) if (o.attachedTo === obj) { o.attachedTo = null; o.lastHost = obj; o.lastHostKey = h.turnKey; o.lastHostEntry = obj.bfEntries || 0; h.dirty(); }
    if (obj.blanks && from === 'battlefield') { const h = obj.blanks; if (h.blank && h.blank.aura === obj) BLANK.lift(this, h); obj.blanks = null; }
    this._remove(obj);
    // A spell leaving the stack other than by resolving into a permanent is its card again: front face up, not
    // bestowed or prototyped (a disturb spell countered, a bestow Aura whose target is gone resolves as a creature: see _resolveSpell).
    if (from === 'stack' && to !== 'battlefield') { if (obj.frontDef) { obj.def = obj.frontDef; obj.frontDef = null; } if (obj.def.formBase) obj.def = obj.def.formBase; }
    if (to === 'graveyard') obj.fromLibKey = from === 'library' ? this.turnKey : null;   // "put there from your library this turn" (Kagha)
    if (to === 'graveyard') { obj.gyNonBfKey = from !== 'battlefield' ? this.turnKey : null; obj.milledKey = null; }   // T225: "put there from anywhere other than the battlefield this turn" (Banon); Game#mill sets milledKey after
    if (to === 'graveyard') obj.fromLibTurn = from === 'library' ? (this.table ? this.table.turnId() : this.turnKey) : null;   // T20: the table's turn (Captain N'ghathrod: an opponent's card)
    if (from === 'battlefield') {
      if (this.table && crossDef(obj.def)) this.table.crossDirty = true;
      for (const o of this.bf) if (o.attachedTo === obj) { o.attachedTo = null; o.lastHost = obj; o.lastHostKey = this.turnKey; o.lastHostEntry = obj.bfEntries || 0; }
      if (obj.frontDef) { backLeft = obj.def; obj.def = obj.frontDef; obj.frontDef = null; } obj.cloneUntil = null; obj.copyFx = null; obj.copyUnder = null; obj.flipped = false;       // a double-faced card is its front face everywhere else
      if (obj.def.formBase) obj.def = obj.def.formBase;                                               // bestowed / prototyped: the card's own characteristics elsewhere (718.4)
      obj.cloneOf = null;
      obj.level = 0; obj.wasCast = false; obj.sneakPaid = false; obj.castFromHand = false; obj.crewedKey = null; obj.unlocked = false;
      if (wasCreature && to === 'graveyard') { this.diedThisTurn++; this.turnLog('died').push({ def: obj.def, obj, token: !!obj.isToken, sub: obj.lastAnimSub0 || null, mod: (!!obj.counters && Object.values(obj.counters).some(v => v > 0)) || this.bf.some(x => x.attachedTo === obj && (x.def.isEquipment || x.def.isAura)) }); }   // (T300 mod: modified as it died, 700.9)
      if (to === 'hand') this.toHandKey = this.turnKey;
      this.turnLog('left').push({ def: backLeft || obj.def, creature: !!wasCreature, land: !!((backLeft || obj.def).types && (backLeft || obj.def).types.has('land')) });   // T110: 'creatures that left the battlefield under your control this turn'
      this.leftKey = this.turnKey;                                               // P53 revolt: a permanent left the battlefield under your control this turn
      if (this.table) this.table.leftAny = this.table.turnId(); else this.leftAny = this.turnKey;   // any permanent left the battlefield this turn (Sarevok)
      if (!((backLeft || obj.def).types && (backLeft || obj.def).types.has('land'))) { if (this.table) this.table.leftNonland = this.table.turnId(); else this.leftNonland = this.turnKey; }   // P53c void: a nonland permanent left the battlefield this turn (anyone's)
      if (obj.neutered && !obj.neutered.aura) obj.neutered = null;               // a new object: what Curious Colossus did is gone
      // "…until this creature leaves the battlefield" (Deep-Cavern Bat): what it held goes back to its owner's hand.
      if (obj.heldUntilLeaves) { const held = obj.heldUntilLeaves; obj.heldUntilLeaves = null; for (const h of held) if (h.card.zone === 'exile') { h.home.move(h.card, 'hand'); this.note(`    ${h.card.def.name} returns to ${h.home.name}'s hand`); } }
      obj.gainedActs = obj.gainedMana = null;                                      // abilities it gained itself (Urza's Saga) leave with it
      obj.lastCounters = obj.counters ? Object.assign({}, obj.counters) : null;    // last known: "put its counters on …" (Broodguard Elite)
      if (obj.mods) for (const m of obj.mods) if (m.undo) m.undo();          // a colour change ends with the permanent (400.7)
      obj.leftHost = obj.attachedTo || null; obj.raisedBy = null;                                   // last known: what this Aura enchanted ("that creature's controller sacrifices it", Animate Dead)
      obj.lastAttacking = !!obj.attacking; obj.lastBlocking = !!obj.blocking;   // T96 last known: "draw a card if it was attacking" (Zurgo Stormrender)
      obj.attachedTo = null; obj.tapped = false; obj.damage = 0; obj.deathtouched = false; obj.mods = null; obj.counters = null; obj.attacking = false; obj.sick = false; obj.used = null; obj.suspected = false;
      if (this.combat) { const i = this.combat.attackers.indexOf(obj); if (i >= 0) this.combat.attackers.splice(i, 1); }
    }
    // A face-down permanent (or spell) is revealed as it goes anywhere else; what saw it leave saw a 2/2 with no abilities.
    let fdLeft = null;
    if (obj.faceDown && to !== 'battlefield' && to !== 'stack') { if (from === 'battlefield') fdLeft = obj.def; obj.def = obj.faceDown.def; obj.faceDown = null; }
    this.dirty();
    if (obj.isToken && to !== 'battlefield') {
      obj.zone = 'gone';
      if (from === 'battlefield' && to === 'graveyard') this.turnLog('gyBf').push({ def: obj.def, creature: !!(wasCreature || obj.def.isCreature), token: true });   // T10: a token reaches the graveyard before it ceases to exist (704.5d): gravestorm, "put into a graveyard from the battlefield this turn"
      if (from === 'battlefield') { const real = obj.def; if (blankLeft || backLeft) obj.def = blankLeft || backLeft; if (to === 'graveyard') this.emit('dies', { obj }); this.emit('ltb', { obj, to }); if (to === 'exile' && this.listens('exiled')) this.emitExiled(obj, from); obj.def = transformedLeft || real; if (transformedLeft) obj.transformedDef = null; }
      // A Wicked Role's "when this token is put into a graveyard from the battlefield" (111.10q): the token does reach the
      // graveyard before it ceases to exist (704.5d): its own trigger. (Other tokens' graveyard triggers are heard as "dies".)
      if (from === 'battlefield' && to === 'graveyard' && obj.def.role) for (const rec of obj.def.triggers) if (!obj.neutered && !leaveRead(rec, obj.def)) this.queue.push({ src: obj, rec, evt: { obj, controller: 'you', event: 'to_graveyard' } });   // (a head read/trigger_leave.js reads hears the token's 'dies' itself, P27)
      if (riderNow) effects.run(riderNow.h, riderNow.k.riderEffects, { src: riderNow.by, abilityText: riderNow.k.riderText, evt: { obj } });   // T92 (a token exiled instead)
      return false;
    }
    if (to === 'battlefield' && from !== 'battlefield') obj.enterFrom = from;   // P33d: "if it entered from your graveyard" (with obj.leftGyOf)
    obj.zone = to;
    obj.commanderExileChoice = obj.isCommander && ((to === 'exile' && !!opts.commanderExile) || (to === 'graveyard' && !!opts.commanderChoice));
    if (to === 'stack') return true;
    if (to === 'library') { if (opts.bottom) this.you.library.push(obj); else if (opts.fromTop > 0) this.you.library.splice(Math.min(opts.fromTop, this.you.library.length), 0, obj); else this.you.library.unshift(obj); if (opts.shuffleIn) this.shuffle(this.you.library); }   // (fromTop: "second from the top" = 1; shuffleIn: a replacement shuffled it in)
    else this.you[to].push(obj);
    if (gzCounter && to === 'exile') obj.counters = Object.assign({}, obj.counters, { [gzCounter]: 1 });
    if (gz && gz.k && gz.k.link && gz.by && to === 'exile') obj.exiledWith = gz.by;   // T283: exiled by a replacement whose card plays "cards exiled with ~" (607.2a: Valgavoth)
    if (to === 'graveyard' && obj.def.isPermanent && !obj.isToken && !obj.isCopy) this.turnLog('gyPerm').push({ def: obj.def });
    if (to === 'graveyard') this.turnLog(from === 'battlefield' ? 'gyBf' : 'gyNotBf').push({ def: obj.def, creature: !!(wasCreature || obj.def.isCreature), from });   // P33d: "an enchantment was put into your graveyard from the battlefield this turn" (Kami of Transience), "three or more cards … from anywhere other than the battlefield" (Dimir Strandcatcher)   // P33d: "if you descended this turn" (a permanent card put into your graveyard)
    if (to === 'graveyard') obj.gyKey = this.table ? this.table.turnId() : this.turnKey;   // T311: "put there … this turn" (filter.js)
    if (to === 'graveyard') { if (this.gyInKey !== this.turnKey) { this.gyInKey = this.turnKey; this.gyInTurn = 0; } this.gyInTurn++; }
    if (to === 'graveyard' && this._gyBatch && from === 'library' && !this._gyBatch.mill) this._gyBatch.events.push({ event: 'to_graveyard', obj });
    if (to === 'graveyard' && this._gyWatch !== false) this.emit('to_graveyard', this._gyBatch && from === 'library' ? { obj, from, batch: this._gyBatch } : { obj, from });   // (P46: the cards one action puts there from a library share a batch)
    if (obj.isCommander && to === 'command' && from !== 'battlefield' && from !== 'stack') this.emit('to_command', { obj, from, to });   // a commander moved there later (903.9a: from the graveyard or exile; Myth Unbound)
    if (to === 'exile' && from !== 'exile' && this.listens('exiled')) this.emitExiled(obj, from);   // P31f: evt.exBatch (603.2c)            // "whenever a card is put into exile" (p13 event)
    // "…or a creature card is put into a graveyard from anywhere other than the battlefield, or a creature card leaves your graveyard" (Syr Konrad).
    if (obj.def.isCreature && to === 'graveyard' && from !== 'battlefield') this.emit('creature_card_gy', { obj });
    if (obj.def.isCreature && from === 'graveyard' && to !== 'graveyard') this._emit('creature_leaves_gy', { obj });
    // P31e: each card leaving a graveyard is heard (read/trigger_leaves_graveyard.js): the cards that leave between two settles are one batch (603.2c)
    if (from === 'graveyard' && to !== 'graveyard') this.emit('leaves_gy', { obj, to, gyBatch: (this.table ? this.table.settleSeq || 0 : 0) + ':' + (this.table ? this.table.turnId() : this.turnKey) });
    if (from === 'battlefield') { const real = obj.def; if (fdLeft || blankLeft || backLeft) obj.def = fdLeft || blankLeft || backLeft; if (to === 'graveyard' || (to === 'command' && askedTo === 'graveyard')) this.emit('dies', { obj }); this.emit('ltb', { obj, to });   // a commander put into the command zone instead of a graveyard still died (903.9a)
      if (fdLeft || blankLeft || backLeft) obj.def = real; if (transformedLeft) { obj.def = transformedLeft; obj.transformedDef = null; } }
    // A permanent that returns is a new object: what was attached to it before no longer sees it (Kaya's Ghostform returned it once).
    if (to === 'battlefield' && opts.attachTo) obj.attachedTo = opts.attachTo;                  // an Aura or Equipment put onto the battlefield attached
    if (to === 'battlefield') { obj.bfEntries = (obj.bfEntries || 0) + 1; obj.hurtKey = obj.hurtBy = obj.dmgAmtKey = obj.excessKey = obj.dealtKey = obj.hitCrKey = obj.defending = obj.dmgTo = obj.blkWith = obj.ctrPut = null;   /* a new object (400.7): no damage history */ this._entered(obj, Object.assign({}, opts, { from })); }
    // 701.66a: "When it dies or is put into exile, return it to the battlefield tapped under your control": a trigger of the
    // earthbender's (K4: on the stack); the card must still be where it went (400.7)
    if (quake && obj.zone === to) {
      const eg = quake.queueDelayed ? quake : this, mv = obj.moves || 0, home = this;
      eg.queueDelayed(obj, 'Earthbend — return that land to the battlefield tapped', { run: () => {
        if (obj.zone !== to || (obj.moves || 0) !== mv) return;
        eg.note(`    ${obj.def.name} returns tapped (earthbent)`);
        home.move(obj, 'battlefield'); if (obj.zone === 'battlefield') { obj.tapped = true; this.dirty(); }
      } });
    }
    if (comeback && obj.zone === 'graveyard') this._queueComeback(obj, comeback, this, obj);
    if (from === 'stack' && to !== 'battlefield') obj.spellGain = null;   // T292: a grant held for the permanent this spell would become (effects.js spellHold)
    if (from === 'graveyard') obj.gyLeft = (obj.gyLeft || 0) + 1;   // K1: a card that left the graveyard is a new object (400.7)
    if (riderNow) effects.run(riderNow.h, riderNow.k.riderEffects, { src: riderNow.by, abilityText: riderNow.k.riderText, evt: { obj } });   // T92: Kalitas's token, with the exile (614.1a)
    return true;
  }
  /** K1: persist (702.79a) / undying (702.93a): the counter kind a creature dying now returns with, or null (read before
   * it forgets its counters; its keywords as it last existed on the battlefield, 603.10a). */
  /** T276 (603.10a): a creature as it left (in a batch, as the batch began: a lord that made it one left first), else now. */
  wasCreature(obj) { return obj.lki && obj.lastKwMove === obj.moves && obj.lki.moves === obj.moves ? obj.lki.creature : this.isCreature(obj); }
  _comebackKind(obj) {
    if (obj.isToken || !this.wasCreature(obj)) return null;
    const cs = obj.counters || {};
    const kw = obj.lastKw && obj.lastKwMove === obj.moves ? obj.lastKw : this.chars(obj).keywords;   // T273: as it left (a batch: as the batch began)
    if (kw.has('persist') && !(cs['-1/-1'] > 0)) return '-1/-1';
    if (kw.has('undying') && !(cs['+1/+1'] > 0)) return '+1/+1';
    return null;
  }
  /** K1: the persist / undying trigger goes on the stack (controlled by the creature's last controller, this seat); as it
   * resolves, the card returns from its OWNER's (`h`) graveyard under its owner's control with the counter, if it is still
   * the same object there. */
  _queueComeback(src, ck, h, card) {
    this.queue.push({ src, rec: COMEBACK_REC, evt: { obj: src, ck, h, card, gyLeft: card.gyLeft || 0, controller: 'you', event: 'dies' } });
  }
  _entered(obj, opts) {
    // T292: grants given to this permanent while it was a spell (effects.js spellHold), from that stay on the stack only
    if (obj.spellGain) { const fs = obj.spellGain; obj.spellGain = null; if (opts && opts.from === 'stack') for (const f of fs) f(obj); }
    obj.blankLeftTs = null;
    obj.ts = BLANK.stamp(this);                                             // 613.7: its timestamp (read by blank.js: what it gives others, before or after)
    this.exercise(obj.def);
    // A creature spell cast by suspend gains haste until you lose control of it (702.62a)
    if (obj.suspendHaste) { if (obj.suspendHaste === this) this.addMod(obj, { kw: 'haste', suspend: true }); obj.suspendHaste = null; }
    // T8: "If you cast a creature spell this way, it gains haste until end of turn" (Thundermane Dragon; Game#castFromOptions)
    if (obj.castHasteKey) { if (obj.castHasteKey === this.turnKey) { this.addMod(obj, { kw: 'haste', until: 'eot' }); this.note(`    ${obj.def.name} gains haste until end of turn (cast from the top of the library)`); } obj.castHasteKey = null; }
    // T115: "If you cast a spell this way, that artifact enters tapped" (Edgar; Game#castFromOptions stamped it as it was cast)
    if (obj.castTappedKey) { if (obj.castTappedKey === this.turnKey) { opts = Object.assign({}, opts, { tapped: true }); this.note(`    ${obj.def.name} enters tapped (cast from the graveyard)`); } obj.castTappedKey = null; }
    // T189: 'If you do, it gains "When this permanent is put into a graveyard from the battlefield, …"' (Serra Paragon; Game#castFromOptions /
    // Game#playLand stamped what was played or cast this way): this object carries the trigger for good (obj.gained, Game#emit)
    if (obj.castGain) { const cg = obj.castGain; obj.castGain = null; if (cg.key === this.turnKey) { const ev = cg.rec.a.trigger.event === 'put_into_graveyard' ? 'dies' : cg.rec.a.trigger.event;
      const fresh = JSON.parse(JSON.stringify(cg.rec.a.effects || [], (k, v) => (k === 'rd' ? undefined : v)));   // (read again as this trigger's own words, not the permission's sentence)
      const rec = Object.assign({}, cg.rec, { a: Object.assign({}, cg.rec.a, { effects: fresh, trigger: Object.assign({}, cg.rec.a.trigger, { event: ev }) }), idx: 'gained:' + cg.rec.idx });
      for (const x of fresh) if (x && x.op === 'exile') require('./read/exile').read(x, rec.a, obj.def);   // (its own clause: "exile it", before any context-free read)
      (obj.gained = obj.gained || []).push({ event: ev, rec, until: null, entry: obj.bfEntries || 0, by: this, ts: BLANK.stamp(this) }); this.note(`    ${obj.def.name} gains "${String(cg.rec.a.text || '').slice(0, 70)}" (${cg.src})`); } }
    // T130: "If you cast a spell this way, that <kind> enters with a finality counter on it" (Overflow Submatrix, Noctis) / "an additional
    // +1/+1 counter" (Mikey & Don): part of the one counter event it enters with (122.6), below
    if (obj.castCounters) { const cc = obj.castCounters; obj.castCounters = null; if (cc.key === this.turnKey) { const w = Object.assign({}, opts.withCounters); for (const k in cc.c) w[k] = (w[k] || 0) + cc.c[k]; opts = Object.assign({}, opts, { withCounters: w }); this.note(`    ${obj.def.name} enters with ${Object.keys(cc.c).map(k => cc.c[k] + ' ' + k + ' counter').join(', ')} (${cc.src})`); } }
    // "If that mana is spent on a creature spell, it gains haste" (Hall of the Bandit Lord; Game#cast set obj.manaKw).
    if (obj.manaKw && obj.manaKw.length) { for (const kw of obj.manaKw) this.addMod(obj, { kw }); this.note(`    ${obj.def.name} gains ${obj.manaKw.join(', ')} (the mana spent on it)`); obj.manaKw = null; }
    // P48: "As this enters, choose a color / a creature type / a card name / a number / a card type" (614.12; read/choose.js
    // def.rdChoose): made as it enters, kept on this object while it stays (a new object chooses again, 400.7).
    obj.chosenColor = obj.chosenType = obj.chosenName = obj.chosenNumber = obj.chosenCardType = obj.chosenLandType = obj.chosenParity = null;
    obj.secret = null;   // T344: which of its choices are still secret (choose.js secret; read/activated.js reveal_choice shows one)
    for (const c of RCH.enterChoices(obj.def)) {
      if (c.unread) { this.skip(obj.def.name, 'choice as it enters not read: ' + String(c.unread).slice(0, 80)); continue; }
      if (c.kind === 'card_type') { obj.chosenCardType = this.pilot.chooseCardType ? this.pilot.chooseCardType(this, obj, c.opts || CARD_TYPES, null, { own: !!c.own }) : 'creature'; this.note(`    ${obj.def.name}: chooses ${obj.chosenCardType}`); }
      else if (c.kind === 'creature_type') { obj.chosenType = this.pilot.chooseCreatureType ? this.pilot.chooseCreatureType(this, obj, c) : null; if (obj.chosenType) this.note(`    ${obj.def.name}: chooses ${obj.chosenType}`); }
      else if (c.kind === 'color') { const k = this.pilot.chooseColor ? this.pilot.chooseColor(this, obj, { choice: c }) : null; obj.chosenColor = /^[WUBRG]$/.test(k || '') && k !== c.not ? k : 'WUBRG'.split('').find(x => x !== c.not); this.note(`    ${obj.def.name}: chooses ${({ W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' })[obj.chosenColor]}`); }
      else if (c.kind === 'card_name') { obj.chosenName = this.pilot.chooseCardName ? this.pilot.chooseCardName(this, obj, c) : null; if (obj.chosenName) this.note(`    ${obj.def.name}: chooses the name ${obj.chosenName}`); }
      else if (c.kind === 'basic_land_type') { const t = this.pilot.chooseBasicLandType ? this.pilot.chooseBasicLandType(this, c.whose === 'enchanted' ? obj.attachedTo || null : obj, { src: obj, own: c.whose !== 'enchanted' }) : null; obj.chosenLandType = t ? String(t).toLowerCase() : null; if (obj.chosenLandType) this.note(`    ${obj.def.name}: chooses ${obj.chosenLandType}`); else this.skip(obj.def.name, 'basic land type as it enters: none chosen'); }   // read by change_type (sp.chosenL 'src')
      else if (c.kind === 'parity') { const k = this.pilot.chooseParity ? this.pilot.chooseParity(this, obj, c) : null; obj.chosenParity = k === 'odd' || k === 'even' ? k : 'even'; this.note(`    ${obj.def.name}: chooses ${obj.chosenParity}`); }   // P48c
      else if (c.kind === 'number') { const hi = c.hi == null ? 20 : c.hi; obj.chosenNumber = this.pilot.chooseNumber ? this.pilot.chooseNumber(this, obj, c.lo, hi, { choice: c }) : c.lo; this.note(`    ${obj.def.name}: chooses ${obj.chosenNumber}`); }
      else if ((c.kind === 'opponent' || c.kind === 'player') && !obj.def.choosePlayer) this.skip(obj.def.name, 'player chosen as it enters: nothing keeps it (def.choosePlayer)');   // P48b: never a silent no-choice
      else if (c.kind !== 'opponent' && c.kind !== 'player' && c.kind !== 'named') this.skip(obj.def.name, 'choice as it enters not modelled: ' + c.kind);   // opponent / player: def.choosePlayer below; named: def._named
    }
    // "As this enters, choose a player / an opponent" (read/damage.js def.choosePlayer): remembered on the permanent
    if (obj.def.choosePlayer) {
      const opps = this.livingOpps(), seats = (obj.def.choosePlayer === 'any' ? [this] : []).concat(opps);
      const p = seats.length && this.pilot.chooseDamagedPlayer ? this.pilot.chooseDamagedPlayer(this, seats, obj, RCH.enterChoices(obj.def).find(c => c.kind === 'opponent' || c.kind === 'player')) : opps[0];   // P48c: its purpose (c.prefer)
      obj.chosenPlayer = p === this ? this : p || null;
      const sec = RCH.enterChoices(obj.def).some(c => (c.kind === 'opponent' || c.kind === 'player') && c.secret);
      if (obj.chosenPlayer && sec) { obj.secret = Object.assign(obj.secret || {}, { chosenPlayer: true }); this.note(`    ${obj.def.name}: ${this.name} secretly chooses ${obj.def.choosePlayer === 'any' ? 'a player' : 'an opponent'}`); }   // T344: who is not shown until revealed
      else if (obj.chosenPlayer) this.note(`    ${obj.def.name}: chooses ${p === this ? this.name : p.game ? p.game.name : 'an opponent'}`);
    }
    if (obj.def.entersPrepared) obj.prepared = true;
    // "You may have this enter as a copy of a creature you control": it is that card while it stays.
    // T178: "The next time one or more creatures or planeswalkers enter this turn, they enter as copies of the chosen creature"
    // (Mystic Reflection, effects.js Table#nextEnterCopy): every one of those types entering in that one event (Table#settleSeq)
    { const nx = this.table && this.table.nextEnterCopy;
      if (nx && nx.tid !== this.table.turnId()) this.table.nextEnterCopy = null;
      else if (nx && !obj.frontDef && (nx.batch == null || nx.batch === (this.table.settleSeq || 0)) && nx.types.some(t => (t === 'creature' ? !!obj.def.isCreature : obj.def.types.has(t)))) {
        nx.batch = this.table.settleSeq || 0;
        const o2 = nx.orig, base = o2.zone === 'battlefield' ? copyFace(o2.blank && o2.blank.def0 ? o2.blank.def0 : o2.frontDef && !o2.def.isBack && !o2.cloneOf ? o2.frontDef : LAY.own(o2)) : nx.base;
        obj.frontDef = obj.def; obj.cloneOf = base; obj.def = base;
        this.note(`    ${obj.frontDef.name} enters as a copy of ${base.name}`);
      } }
    if (!obj.frontDef && !obj.isToken) for (const rec of obj.def.replacements) {
      const k = R.classifyReplacement(rec);
      if (!k || k.kind !== 'clone') continue;
      const pool = k.gy ? (k.gy === 'you' || !this.table ? this.you.graveyard : [].concat(...[this].concat(this.table.games.filter(h => h !== this && !h.eliminated)).map(h => h.you.graveyard)))   // T178: "any land card in a graveyard" (Echoing Deeps)
        : k.whose === 'opp' ? this.foreignBf() : k.whose === 'any' ? this.bf.concat(this.foreignBf()) : this.bf;
      const landsToo = (k.filter.types || []).includes('land');   // Copy Land: a land is what it copies (P25b)
      const fit = o => o !== obj && nonOk(o) && (landsToo || !o.def.isLand) && !o.oppOwned && F.matches(o.home || this, Object.assign({}, k.filter, { controller: null, other: false }), o, obj) && (k.notLegendary || k.vehicleCrew || !o.def.isLegendary);
      // The rules' choice ("any creature on the battlefield": a land creature, a legendary one, a token — no target, so
      // hexproof does not matter): the person is offered them all; the AI keeps its own (it never copies a legendary
      // creature it would then lose to the legend rule, but takes an opponent's when nothing else is there).
      const nonOk = o => !(k.non || []).some(t => o.def.types.has(t)) && (!k.thisTurn || o.enteredTid === (this.table ? this.table.turnId() : this.turnKey))
        && (k.powerMin == null || ((o.home || this).chars(o).power || 0) >= k.powerMin) && (!k.mvSpent || (o.def.mv || 0) <= (obj.manaSpent || 0));   // T2: "with power 4 or greater", "mana value ≤ the mana spent to cast this" (Mockingbird)   // "that entered this turn" (Sakashima's Protege)   // "any nonland permanent" (P25b)
      const any = o => o !== obj && !o.phasedOut && nonOk(o) && F.matches(o.home || this, Object.assign({}, k.filter, { controller: null, other: false }), o, obj);
      let cands = pool.filter(fit);
      if (this.isHuman) cands = pool.filter(any);
      else if (!cands.length) cands = pool.filter(o => any(o) && (landsToo || !o.def.isLand) && (this.isForeign(o) || !o.def.isLegendary));
      const [orig] = this.pilot.chooseCreatures(this, cands, 1, 'copy', { src: obj });
      if (!orig) break;
      // What it copies (707.2): the creature's copiable values — a creature that is itself a copy: what it copies, with
      // its exceptions (707.3); one an Aura made a 1/1 with no abilities: its own card (that effect is not copied).
      const base = COPIES.withGrants(copyFace(orig.blank && orig.blank.def0 ? orig.blank.def0 : orig.frontDef && !orig.def.isBack && !orig.cloneOf ? orig.frontDef : LAY.own(orig)), obj.def);
      obj.frontDef = obj.def; obj.cloneOf = base;
      if (k.vehicleCrew) {
        // A Vehicle artifact with the copied creature's P/T and abilities, crewed like any other.
        const key = '_asVehicle' + k.vehicleCrew;
        obj.def = base[key] || (base[key] = Object.assign(Object.create(base), { types: new Set(['artifact']), isCreature: false, isVehicle: true, crew: k.vehicleCrew, isLegendary: false,
          subtypes: ['Vehicle'], subLc: ['vehicle'], isPermanent: true }));
      } else obj.def = k.notLegendary && base.isLegendary ? (base._nonLegendary || (base._nonLegendary = Object.assign(Object.create(base), { isLegendary: false, supertypes: new Set([...(base.supertypes || [])].filter(x => x !== 'legendary')) }))) : base;
      if (k.addSubs) { const d0 = obj.def, key = '_plus' + k.addSubs.join('_'); obj.def = d0[key] || (d0[key] = Object.assign(Object.create(d0), { subtypes: [...new Set((d0.subtypes || []).concat(k.addSubs))], subLc: [...new Set((d0.subLc || []).concat(k.addSubs.map(x => x.toLowerCase())))] })); }   // 707.9b: part of the copy effect
      if (k.haste && !obj.def.keywords.has('haste')) { const d0 = obj.def; obj.def = d0._withHaste || (d0._withHaste = Object.assign(Object.create(d0), { keywords: new Map([...d0.keywords, ['haste', null]]) })); }
      // (P25b) the rest of the exception (707.9b): card types in addition, keywords, and "it enters with an additional counter
      // if it's a creature / planeswalker" (Spark Double); "enter tapped as a copy" (Callidus Assassin)
      if (k.addTypes) { const d0 = obj.def, key = '_plusT' + k.addTypes.join('_'); obj.def = d0[key] || (d0[key] = Object.assign(Object.create(d0), { types: new Set([...d0.types, ...k.addTypes]), isCreature: d0.types.has('creature') || k.addTypes.includes('creature'), isArtifact: d0.types.has('artifact') || k.addTypes.includes('artifact'), isPermanent: true })); }
      if (k.kw && k.kw.some(w => w !== 'haste' && !obj.def.keywords.has(w))) { const d0 = obj.def, key = '_kw' + k.kw.join('_'); obj.def = d0[key] || (d0[key] = Object.assign(Object.create(d0), { keywords: new Map([...d0.keywords, ...k.kw.map(w => [w, null])]) }, k.kw.includes('changeling') ? { changeling: true, subLc: require('./cards').everyType(d0.subLc || []) } : {})); }   // T230: "except it has changeling" (702.73a)
      if (k.counters) for (const c of k.counters) if (c.when === 'creature' ? obj.def.types.has('creature') : obj.def.types.has(c.when)) { opts = Object.assign({}, opts, { putCounters: Object.assign({}, opts.putCounters || {}, { [c.kind]: ((opts.putCounters || {})[c.kind] || 0) + 1 }) }); }
      if (k.tapped) opts = Object.assign({}, opts, { tapped: true });
      // T178: "except it has vanishing 3 if that creature doesn't have vanishing" (Flesh Duplicate): the keyword, its triggers
      // (cards.js keywordTriggerRecs) and its N time counters as it enters (702.63a), only when the copy lacks vanishing
      if (k.kwIfNot && !obj.def.keywords.has(k.kwIfNot.kw)) { const d0 = obj.def, w = k.kwIfNot, nd = Object.create(d0); nd.keywords = new Map([...d0.keywords, [w.kw, String(w.n)]]); nd.triggers = (d0.triggers || []).concat(keywordTriggerRecs(w.kw, w.n).map((r, i) => Object.assign({}, r, { idx: 'kwx' + i }))); nd.entersWith = Object.assign({}, d0.entersWith || {}, { time: ((d0.entersWith || {}).time || 0) + w.n }); obj.def = nd; }
      // "except it has Sakashima's other abilities": the copier's own abilities other than this replacement stay (707.9b)
      if (k.keepOwn) { const me0 = obj.frontDef, d0 = obj.def, nd = Object.create(d0); for (const f of ['triggers', 'activated', 'statics']) nd[f] = (d0[f] || []).concat(me0[f] || []); nd.replacements = (d0.replacements || []).concat((me0.replacements || []).filter(r => r !== rec)); nd.keywords = new Map([...d0.keywords, ...me0.keywords]); obj.def = nd; }
      if (k.pt) { const d0 = obj.def, key = '_pt' + k.pt.join('/'); obj.def = d0[key] || (d0[key] = Object.assign(Object.create(d0), { basePower: k.pt[0], baseToughness: k.pt[1], hasPT: true, starPT: null })); }   // "except it's 7/7"
      // the quoted ability of "except it has "…"" when the card data holds it only inside this replacement (Phantasmal Image,
      // Callidus Assassin): built from the words, as a token's text is (707.9a: part of the copy's copiable values)
      if (k.abilities && !obj.frontDef.cloneGrants) { const d0 = obj.def, key = '_ab' + k.abilities.join('|'); obj.def = d0[key] || (d0[key] = (() => {
        const extra = require('./cards').tokenDef({ name: d0.name, types: [...d0.types].map(t => t.charAt(0).toUpperCase() + t.slice(1)).join(' '), abilities_text: k.abilities.join('\n') }), nd = Object.create(d0);
        for (const f of ['triggers', 'activated', 'statics', 'replacements']) if ((extra[f] || []).length) nd[f] = (d0[f] || []).concat(extra[f].map((r, i) => Object.assign({}, r, { idx: 'cg' + f + i })));
        // T30: a quoted triggered ability the token reader cannot build from the words is the clone's own grant_ability reading
        // of it (read/grant_ability.js form clone_except; its st.rec: Estrid's Invocation's upkeep flicker)
        if (!['triggers', 'activated', 'statics', 'replacements'].some(f => (extra[f] || []).length)) {
          const gt = [];
          for (const e of rec.a.effects || []) if (e && e.op === 'grant_ability') { const gd = GA.of(e, rec.a, obj.frontDef, 'replacements'); if (gd && gd.form === 'clone_except' && gd.st && gd.st.kind === 'grant_trigger' && gd.st.rec) gt.push(Object.assign({}, gd.st.rec, { idx: 'cgt' + gt.length, a: Object.assign({}, gd.st.rec.a, { effects: JSON.parse(JSON.stringify(gd.st.rec.a.effects || []), (kk, v) => (kk === 'rd' ? undefined : v)) }) })); }   // (fresh effects: read in the trigger's own words, not the replacement's)
          if (gt.length) nd.triggers = (d0.triggers || []).concat(GA.readStandIn(d0, gt));
          // T97: a quoted activated ability the same way (Sakashima the Impostor's "{2}{U}{U}: Return Sakashima the Impostor to its
          // owner's hand at the beginning of the next end step."): its st.a, with the grant's own words as its text
          const ga = [];
          for (const e of rec.a.effects || []) if (e && e.op === 'grant_ability') { const gd = GA.of(e, rec.a, obj.frontDef, 'replacements'); if (gd && gd.form === 'clone_except' && gd.st && gd.st.kind === 'grant_activated' && gd.st.a && e.text) ga.push({ idx: 'cga' + ga.length, a: Object.assign({}, gd.st.a, { text: String(e.text), effects: JSON.parse(JSON.stringify(gd.st.a.effects || []), (kk, v) => (kk === 'rd' ? undefined : v)) }) }); }
          if (ga.length) nd.activated = (d0.activated || []).concat(ga);
          // T326: "Other creatures with the same name as this creature are goaded" (Mocking Doppelganger; read/goad.js same_name):
          // a flag Game#sameNameGoader reads
          for (const e of rec.a.effects || []) if (e && e.op === 'grant_ability') for (const x of [].concat(e.sub || [])) if (x && x.op === 'goad' && x.rd && x.rd.form === 'same_name') nd.goadsSameName = true;
        }
        nd.text = [d0.text].concat(k.abilities).filter(Boolean).join('\n'); return nd; })()); }
      // T2 (707.9b): its name (Chameleon, Sakashima), legendary (Sakashima), card types that replace its own (Machine God's
      // Effigy "it's an artifact": not a creature), and X counters as it enters (Altered Ego)
      if (k.name || k.legendary || k.setTypes) { const d0 = obj.def, key = '_ex' + [k.name, k.legendary, (k.setTypes || []).join('_')].join('|'); obj.def = d0[key] || (d0[key] = (() => {
        const nd = Object.create(d0);
        if (k.name) { const own = (obj.frontDef || d0).name || ""; nd.name = own.toLowerCase() === String(k.name).toLowerCase() ? own : k.name; }
        if (k.legendary) { nd.isLegendary = true; nd.supertypes = new Set([...(d0.supertypes || []), 'legendary']); }
        if (k.setTypes) { nd.types = new Set(k.setTypes); nd.isCreature = k.setTypes.includes('creature'); nd.isArtifact = k.setTypes.includes('artifact'); nd.isPermanent = true; if (!nd.isCreature) { nd.subtypes = []; nd.subLc = []; nd.hasPT = false; } }   // (205.1a: no creature types once it isn't a creature)
        return nd; })()); }
      if (k.xCounters && (obj.paidX || 0) > 0) opts = Object.assign({}, opts, { putCounters: Object.assign({}, opts.putCounters || {}, { [k.xCounters]: ((opts.putCounters || {})[k.xCounters] || 0) + obj.paidX }) });
      if (k.untilEot) obj.cloneUntil = true;                     // back to itself in the cleanup step (Table / Game end of turn)
      this.note(`    ${obj.frontDef.name} enters as a copy of ${base.name}${k.untilEot ? ' until end of turn' : ''}`);
      break;
    }
    if (obj.def.isCreature) this.turnLog('entered').push({ def: obj.def, obj, token: !!obj.isToken });
    this.turnLog('perm').push({ def: obj.def, obj });   // P33b: every permanent that entered under this player's control this turn
    if (obj.def.isLand) this.landEnteredKey = this.table ? this.table.turnId() : this.turnKey;
    // T31: what entered under this player's control this turn ("as long as you had another creature enter the battlefield under
    // your control this turn", Saddled Rimestag; "as long as an artifact entered …", Sentinel Sarah Lyons): read/branch.js turn entered
    { const k = this.table ? this.table.turnId() : this.turnKey; if (!this.enteredLog || this.enteredLog.key !== k) this.enteredLog = { key: k, list: [] }; this.enteredLog.list.push({ o: obj, types: [...obj.def.types] }); }   // "if you had a land enter the battlefield under your control this turn"
    obj.sick = true; obj.enteredTurn = this.turn; obj.enteredBy = this.seat; obj.enteredTid = this.table ? this.table.turnId() : this.turnKey;
    // "Lands you control enter untapped" (Spelunking) is a replacement its controller applies last (616.1), over the land's own
    // "enters tapped", an opponent's lock and an effect's "put it onto the battlefield tapped" (P44).
    const untapLand = obj.def.isLand && (this.rules().landsUntapped || (this.rules().landsUntappedSubs || []).some(x => F.hasSub(this, obj, x)));
    obj.tapped = !untapLand && (!!opts.tapped || this._entersTapped(obj));
    if (!obj.tapped && !untapLand && this.table && this.table.etTurnRules) { const k = this.table.turnId(); if (this.table.etTurnRules.some(x => x.key === k && (!x.by || x.by === this) && (!x.types || x.types.some(t => (t === 'creature' ? this.isCreature(obj) : obj.def.types.has(t)))))) obj.tapped = true; }   // T34: "… enter tapped this turn"
    if (!obj.tapped && !untapLand && this.table) { const et = this.table.locked(this, 'enter_tapped'); if (et && et.some(x => x.o !== obj && (!x.l.nonbasic || !obj.def.supertypes.has('basic')) && (!x.l.snow || obj.def.supertypes.has('snow')) && (!x.l.notSub || !F.hasSub(this, obj, x.l.notSub)) && (!x.l.notType || !obj.def.types.has(x.l.notType)) && (x.l.types.some(t => (t === 'creature' ? this.isCreature(obj) : obj.def.types.has(t))) || (x.l.landsNonbasic && obj.def.isLand && !obj.def.supertypes.has('basic'))))) obj.tapped = true; }
    if (this.table && crossDef(obj.def)) this.table.crossDirty = true;
    // Everything it enters with is one counter event (614.1c, 122.6): gathered here and put once, below (Game#putCounters),
    // so counter replacements (Doubling Season, Hardened Scales) and "enters with an additional counter" apply once.
    const ent = {}, entAdd = (k, n) => { if (n > 0) ent[k] = (ent[k] || 0) + n; };
    for (const src of [opts.withCounters, obj.def.entersWith, opts.putCounters]) if (src) for (const k in src) entAdd(String(k).toLowerCase(), src[k]);   // impending / vanishing N / "return it … with a +1/+1 counter on it"
    if (obj.def.modular) entAdd('+1/+1', obj.def.modular);     // modular N: enters with N +1/+1 counters (122.6: they are "put" on it)
    // Sunburst (702.44a-c): a +1/+1 counter (entering as a creature) or a charge counter for each colour of mana spent to cast it,
    // per instance; 0 when it was not cast or cast without paying mana (702.44b). The count: read/keyword.js coloursSpent.
    // T195: and an instance its spell gained (Lux Artillery: "Whenever you cast an artifact creature spell, it gains sunburst";
    // obj.gainedKwN, only when this object is that spell's next one)
    const sbGained = (obj.gainedKwN || []).filter(gk => gk.kw === 'sunburst' && gk.moves + 1 === (obj.moves || 0)).length;
    if ((obj.def.sunburst || sbGained) && !obj.neutered) {
      const X = RKW.coloursSpent(obj) * ((obj.def.sunburst || 0) + sbGained), kind = this.isCreature(obj) ? '+1/+1' : 'charge';
      entAdd(kind, X); this.note(`    sunburst: ${obj.def.name} enters with ${X} ${kind} counter${X === 1 ? '' : 's'}`);
    }
    // Ravenous (702.156a): it enters with X +1/+1 counters (X as cast; 0 otherwise, 107.3m); "When this permanent enters, if X
    // is 5 or more, draw a card" — a trigger with that X kept on the object (an intervening "if": RAVENOUS_REC).
    if (obj.def.keywords.has('ravenous') && !obj.neutered) {
      const X = Math.max(0, opts.x || 0); obj.ravenousX = X;
      if (X > 0) { entAdd('+1/+1', X); this.note(`    ravenous: ${obj.def.name} enters with ${X} +1/+1 counter${X === 1 ? '' : 's'}`); }
      if (X >= 5) this.queue.push({ src: obj, rec: RAVENOUS_REC, evt: { obj, controller: 'you', event: 'etb' } });
    }
    // K8: hideaway N (702.75a) "When this permanent enters, look at the top N cards …, exile one of them face down, then put the
    // rest on the bottom …": the data writes it as an enters trigger on some cards (that one plays, effects.js); on a card whose
    // data has none (Shelldock Isle, Fight Rigging, Evercoat Ursine …) the keyword's own trigger, one per printed instance.
    if (obj.def.keywords.has('hideaway') && !obj.neutered && !(obj.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && /^\s*hideaway\b/i.test(r.a.text || '')) && !(obj.def.replacements || []).some(r => r.a && /^\s*hideaway\b/i.test(r.a.text || '') && (r.a.effects || []).some(e => e && e.op === 'exile'))) {   // (K8b: or as a replacement as it enters, Windbrisk Heights: that one plays; never both)
      const r = RKW.kw(obj.def, 'hideaway');
      if (!r || !(r.param > 0)) this.skip(obj.def.name, 'hideaway not read');
      else for (let i = 0; i < (r.n || 1); i++) this.queue.push({ src: obj, rec: HIDEAWAY_REC, evt: { obj, n: r.param, controller: 'you', event: 'etb' } });
    }
    // Riot (702.136a): for each instance, its controller chooses: an additional +1/+1 counter as it enters, or it gains
    // haste (pilot.chooseRiot; the person is asked). A granted riot (Rhythm of the Wild, Spider-Punk) counts as it enters.
    if (this.isCreature(obj) && this.hasKw(obj, 'riot')) for (let i = this.kwInstances(obj, 'riot'); i > 0; i--) {
      const pick = this.pilot.chooseRiot ? this.pilot.chooseRiot(this, obj) : 'counter';
      if (pick === 'haste') { this.addMod(obj, { kw: 'haste', riot: true }); this.note(`    riot: ${obj.def.name} gains haste`); }
      else { entAdd('+1/+1', 1); this.note(`    riot: ${obj.def.name} enters with a +1/+1 counter`); }
    }
    // Tribute N (702.104a): its controller names an opponent (pilot.chooseTributeOpp), who may put N +1/+1 counters on it
    // (that player's pilot.chooseTribute; the person is asked). obj.tributePaid: "if tribute wasn't paid" (read/branch.js).
    { const rt = this.isCreature(obj) && !obj.neutered ? RKW.kw(obj.def, 'tribute') : null;
      obj.tributePaid = false;
      if (rt) {
        const opps = (this.opps || []).filter(p => !p.dead && p.game);
        const p = opps.length ? (this.pilot.chooseTributeOpp ? this.pilot.chooseTributeOpp(this, obj, opps) : opps[0]) || opps[0] : null;
        const n = rt.param * (rt.n || 1);
        if (p && p.game.pilot.chooseTribute && p.game.pilot.chooseTribute(p.game, obj, n, this)) { entAdd('+1/+1', n); obj.tributePaid = true; this.note(`    tribute ${n}: ${p.game.name} puts ${n} +1/+1 counter${n === 1 ? '' : 's'} on ${obj.def.name}`); }
        else if (p) this.note(`    tribute ${n}: ${p.game.name} declines; tribute wasn't paid`);
      } }
    // Amplify N (702.38a, POOLA): as it enters, its controller reveals any number of cards in their hand that share a creature
    // type with it; N +1/+1 counters for each (702.38b: each instance separately). The AI reveals every one; the person
    // chooses (pilot.chooseAmplify). read/keyword.js NUMBERED: rd.param = N, rd.n = printed instances.
    { const ra = this.isCreature(obj) && !obj.neutered ? RKW.kw(obj.def, 'amplify') : null;
      if (ra && ra.param > 0) {
        const mine = new Set(F.subsOf(this, obj));
        const share = o => o !== obj && o.def.isCreature && (o.def.changeling || obj.def.changeling ? true : (o.def.subLc || []).some(t => mine.has(t)));
        const cands = this.you.hand.filter(share);
        for (let i = 0; i < (ra.n || 1) && cands.length; i++) {
          const shown = this.pilot.chooseAmplify ? this.pilot.chooseAmplify(this, obj, cands) || [] : cands;
          if (!shown.length) continue;
          this.revealed(shown, 'hand');
          entAdd('+1/+1', ra.param * shown.length); this.note(`    amplify ${ra.param}: reveals ${shown.map(o => o.def.name).join(', ')}; ${ra.param * shown.length} +1/+1 counter${ra.param * shown.length === 1 ? '' : 's'}`);
        }
      } }
    // Unleash (702.98a): its controller may have it enter with a +1/+1 counter (pilot.chooseUnleash; the person is asked).
    // 702.98b, it can't block while it has a +1/+1 counter: Table#canBlock.
    if (this.isCreature(obj) && this.hasKw(obj, 'unleash') && !obj.neutered && this.pilot.chooseUnleash && this.pilot.chooseUnleash(this, obj)) { entAdd('+1/+1', 1); this.note(`    unleash: ${obj.def.name} enters with a +1/+1 counter`); }
    // Exploit (702.110a): "When this creature enters, you may sacrifice a creature." One trigger per instance, a granted one
    // too (Colonel Autumn, Henry Wu); EXPLOIT_REC resolves it.
    if (this.isCreature(obj) && this.hasKw(obj, 'exploit') && !this.etbLocked(obj))
      for (let i = this.kwInstances(obj, 'exploit'); i > 0; i--) this.queue.push({ src: obj, rec: EXPLOIT_REC, evt: { obj, controller: 'you', event: 'etb', entries: obj.bfEntries || 0 } });
    // Fabricate, offspring, squad (K7c, k7c.js): their "when this enters" triggers; the paid costs belong to this object only.
    if (!this.etbLocked(obj)) K7C.entered(this, obj); else { obj.offspringPaid = false; obj.squadPaid = 0; }
    // Bloodthirst N (702.54a): "If an opponent was dealt damage this turn, this permanent enters with N +1/+1 counters on it."
    // Bloodthirst X (702.54c): "… enters with X +1/+1 counters on it, where X is the damage dealt to your opponents this turn."
    // 702.54b: each instance applies; T114: an instance a static gives it (Twins of Discord, 614.12: the statics already on the
    // battlefield apply to it as it enters: kwParam) and one its spell gained (Bloodlord of Vaasgoth: obj.gainedKwN, only
    // when this object is that spell's next one)
    { const bts = [];
      if (obj.def.bloodthirst) bts.push(obj.def.bloodthirst);
      if (this.hasKw(obj, 'bloodthirst')) for (const v of ((this.chars(obj).kwParam || {}).bloodthirst || [])) if (Number.isFinite(v)) bts.push(v);
      for (const gk of obj.gainedKwN || []) if (gk.kw === 'bloodthirst' && gk.moves + 1 === (obj.moves || 0)) bts.push(gk.n);
      obj.gainedKwN = null;
      if (bts.length && this.oppDamagedThisTurn()) for (const b of bts) {
        const n = b === 'X' ? this.oppDamageThisTurn() : b;
        entAdd('+1/+1', n); this.note(`    bloodthirst: ${obj.def.name} enters with ${n} +1/+1 counter${n > 1 ? 's' : ''}`);
      } }
    // "Each other creature you control … enters with an additional +1/+1 counter on it" (Metallic Mimic, Gev): read once
    // (read/put_counter.js rd.extra) and applied with the entering counters (Game#entersExtras).
    obj.echoDone = false;   // "returns with a flying counter on it"
    if (obj.def._named === undefined) obj.def._named = namedModes(obj.def);
    if (obj.def._named && !obj.chosenMode) { const pick = this.pilot.chooseNamedMode ? this.pilot.chooseNamedMode(this, obj, obj.def._named) : null; obj.chosenMode = obj.def._named.includes(pick) ? pick : obj.def._named[0]; this.note(`    ${obj.def.name}: ${obj.chosenMode[0].toUpperCase() + obj.chosenMode.slice(1)} is chosen`); }
    const d = obj.def;
    // T316: what an earlier "as ~ enters" record removed counts for a later one of the same entry ("for each counter removed this way")
    { let rc; for (const rec of d.replacements) if (this._simpleReplacement(rec)) { const c = { src: obj, x: opts.x, entering: ent }; if (rc != null) c.removedCounters = rc; effects.run(this, rec.a.effects, c); if (c.removedCounters != null) rc = c.removedCounters; } }
    // a static the data filed for "This creature enters with X counters" (read/put_counter.js): the same replacement (614.1c)
    for (const rec of d.statics) if ((rec.a.effects || []).length && rec.a.effects.every(e => e.op === 'put_counter' && RPC.read(e, rec.a, d, 'static').form === 'enters_with')) effects.run(this, rec.a.effects, { src: obj, x: opts.x, entering: ent });
    // A planeswalker enters with its printed loyalty (306.5b): counters put on as it enters.
    // A battle enters with its printed defense (310.4b): damage dealt to it removes them (120.3h)
    if (d.types.has('battle') && d.defense != null && parseInt(d.defense, 10) > 0) entAdd('defense', parseInt(d.defense, 10));
    // T113 (310.11a): as a Siege enters, its controller chooses an opponent to protect it (the battle's protector, 310.8)
    if (d.types.has('battle')) this.chooseProtectorFor(obj);
    // Compleated (702.150a): two fewer for each Phyrexian symbol paid with life as it was cast (read/keyword.js rd).
    const phyCut = obj.phyLife && require('./read/keyword').kw(d, 'compleated') && !obj.neutered ? 2 * obj.phyLife : 0; obj.phyLife = 0;
    if (phyCut) this.note(`    compleated: ${d.name} enters with ${phyCut} fewer loyalty`);
    if (d.loyalty != null && (parseInt(d.loyalty, 10) || d.casualtyLoyalty === 0)) { const L = parseInt(d.loyalty, 10) - phyCut; if (L > 0) entAdd('loyalty', L); else (obj.counters = obj.counters || {}).loyalty = 0; }
    // Living weapon: a 0/0 Germ to carry it. For Mirrodin!: a 2/2 Rebel.
    // K3: living weapon (702.92a) is a triggered ability ("When this Equipment enters, create a 0/0 black Phyrexian Germ
    // creature token, then attach this to it"): LIVING_WEAPON_REC on the stack, one per printed instance (read/keyword.js).
    if (!opts.noCarrier && d.keywords.has('living weapon') && !obj.neutered) {
      const r = RKW.kw(d, 'living weapon');
      if (!r) this.skip(d.name, 'living weapon not read: ' + ((d.rdKw && d.rdKw['living weapon'] && d.rdKw['living weapon'].unread) || ''));
      else for (let i = 0; i < (r.n || 1); i++) this.queue.push({ src: obj, rec: LIVING_WEAPON_REC, evt: { obj, controller: 'you', event: 'etb' } });
    }
    // POOLB job select (702.182a): "When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this to
    // it." The data's spelled-out trigger plays when it has one (create_token + attach); otherwise the rule's own, on the stack.
    if (!opts.noCarrier && d.keywords.has('job select') && !obj.neutered && !(d.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && /^\s*job select\b|^\s*when this equipment enters, create a 1\/1 colou?rless hero creature token, then attach this to it\b/i.test(r.a.text || ''))) {   // (T202: the data spelling the rule's trigger out as its reminder words, Paladin's Arms: one Hero, not two)
      const r = RKW.kw(d, 'job select');
      if (!r) this.skip(d.name, 'job select not read: ' + ((d.rdKw && d.rdKw['job select'] && d.rdKw['job select'].unread) || ''));
      else for (let i = 0; i < (r.n || 1); i++) this.queue.push({ src: obj, rec: JOB_SELECT_REC, evt: { obj, controller: 'you', event: 'etb' } });
    }
    // (K8: a card whose data writes For Mirrodin! as its own enters trigger, create_token + attach, plays that one: not a second Rebel here)
    if (!opts.noCarrier && d.keywords.has('for mirrodin!') && !(d.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && /^\s*for mirrodin!/i.test(r.a.text || ''))) {
      const germ = false;
      const t = this.createToken(tokenDef(germ ? { name: 'Phyrexian Germ', types: 'Creature — Phyrexian Germ', pt: '0/0', colors: ['B'] } : { name: 'Rebel', types: 'Creature — Rebel', pt: '2/2', colors: ['R'] }), { tapped: false });
      if (t) { obj.attachedTo = t; this.dirty(); this.note(`    ${germ ? 'living weapon' : 'for Mirrodin!'}: ${t.def.name} token carries ${d.name}`); }
    }
    if (this.table && !this.table.dayNight && d.rdReps && d.rdReps.day) this.table.setDayNight('day');
    if (this.table && (RKW.kw(d, 'daybound') || RKW.kw(d, 'nightbound'))) {
      if (!this.table.dayNight) this.table.setDayNight('day');
      else if (this.table.dayNight === 'night' && RKW.kw(d, 'daybound') && d.backDef && !obj.frontDef) this.transform(obj);
    }
    if (RKW.kw(d, 'start your engines!') && !this.speed) {   // K6b: read/keyword.js (702.179a)
      this.speed = 1; this.note('    start your engines! (speed 1)'); }
    // Devour N (702.82a, K3: read/keyword.js rd.param / rd.what): as it enters, its controller may sacrifice any number of
    // the other creatures (lands, Foods, artifacts) they control; N +1/+1 counters for each (Thromok: X = the number
    // devoured, so X times X). 702.82b: those are the permanents it devoured. The choice is the pilot's (chooseDevour; the
    // person is asked). An unread wording records the gap and sacrifices nothing.
    if (d.keywords.has('devour') && !obj.neutered) {
      const r = RKW.kw(d, 'devour');
      if (!r) this.skip(d.name, 'devour not read: ' + ((d.rdKw && d.rdKw.devour && d.rdKw.devour.unread) || ''));
      else {
        const fits = o => r.what === 'creature' ? this.isCreature(o) : r.what === 'land' || r.what === 'artifact' ? F.matches(this, { types: [r.what] }, o, obj) : F.hasSub(this, o, r.what);
        const cands = this.bf.filter(o => o !== obj && o.zone === 'battlefield' && fits(o));
        const pick = cands.length ? (this.pilot.chooseDevour ? this.pilot.chooseDevour(this, cands, { src: obj, rd: r }) : []) || [] : [];
        const fodder = pick.filter(o => cands.includes(o));
        const done = [];
        for (const o of fodder) { const was = o.zone; this.sacrifice(o); if (o.zone !== was) done.push(o); }
        obj.devoured = done.map(o => ({ def: o.def, isToken: !!o.isToken }));
        const k = r.param === 'devoured' ? done.length : r.param;
        if (done.length) { this.note(`    ${d.name} devours ${done.length}`); entAdd('+1/+1', k * done.length); }
      }
    }
    this.putCounters(obj, ent, { entering: true, by: this });
    obj.pairedWith = null;   // K5: soulbond pairs by its trigger (cards.js keywordTriggers, 702.95a); a new object is unpaired (400.7)
    this.audit(obj);
    if (this.bf.length > this.capOf('permanents', MAX_PERMANENTS) && !(this.capped && this.capped.has('(bf)'))) { (this.capped = this.capped || new Set()).add('(bf)'); this.skip(d.name, 'permanent cap reached'); }
    obj.enteredFrom = opts.from || null; obj.entryBatch = this.table ? this.table.settleSeq || 0 : 0;   // "one of them" (effects copy_permanent)
    { const T = this.table || this; obj.etbGroup = T.etbHold ? T.etbHold.id : null; }      // entered together with others (Game#enterTogether)
    this.emit('etb', { obj, from: opts.from });
    if (d.subtypes.includes('Saga')) {
      // Read ahead (702.155a, 714.3a): its controller chooses a chapter; it enters with that many lore counters and only
      // that chapter (none below it) triggers.
      if (d.keywords.has('read ahead') || this.hasKw(obj, 'read ahead')) {   // printed, or granted (Barbara Wright: "Sagas you control have read ahead")
        const last = sagaLast(d);
        const k = last > 1 && this.pilot.chooseReadAhead ? Math.max(1, Math.min(last, this.pilot.chooseReadAhead(this, obj, last) || 1)) : 1;
        if (k > 1) { (obj.counters = obj.counters || {}).lore = k - 1; this.note(`    read ahead: ${d.name} starts at chapter ${k}`); }
      }
      this._lore(obj);
    }
    if (d.isLand || (d.isCreature && !obj.isToken && this.isLandObj(obj))) this.emit('landfall', { obj, played: !!opts.played, from: opts.from });   // played: Game#playLand (305.1), read by read/trigger_landfall.js
    if (obj.isToken) { this.tokensThisTurn++; for (const sub of d.subLc) this.knownSubs.add(sub);
      const tkKey = (this.table ? (this.table.settleSeq || 0) + ':' + this.table.turnId() : this.turnKey); if (!this._tkBatch || this._tkBatch.key !== tkKey) this._tkBatch = { key: tkKey, objs: [] }; this._tkBatch.objs.push(obj);   // P31f: the tokens entering between two settles (603.2c)
      this.emit('token_created', { obj, tkBatch: this._tkBatch }); }
  }
  /** Does this permanent enter tapped? `dry`: only predict (the pilot choosing a land) — pay nothing, log nothing. */
  _entersTapped(obj, dry) {
    const forms = RS.rdr(obj.def).entersTapped;   // read/restriction.js entersTappedForm, one per sentence
    if (!forms) return false;
    if (obj.def.isLand && (this.rules().landsUntapped || (this.rules().landsUntappedSubs || []).some(x => F.hasSub(this, obj, x)))) return false;
    if (LAY.lostAsEnters(this, obj)) return false;   // P23b, 614.12: it enters with no abilities (Blood Moon on Bojuka Bog)
    for (const f of forms) {
      switch (f.kind) {
        // "You may reveal an Island or Mountain card from your hand. If you don't, this land enters tapped."
        case 'reveal': if (this.you.hand.some(o => o !== obj && f.subs.some(sb => o.def.subLc.includes(sb)))) continue; return true;
        // "As this land enters, you may pay N life. If you don't, it enters tapped": its controller's choice (the person is
        // asked; a prediction asks no one); paying life needs that much life (119.4) and is life lost (119.3).
        case 'pay_life': {
          const n = f.n, ai = this.you.life > 10 + n && this.payForUntapped !== false;
          const yes = this.you.life >= n && (dry || !this.pilot.choosePayToUntap ? ai : this.pilot.choosePayToUntap(this, obj, n, ai));
          if (yes) { if (!dry) { this.note(`    ${obj.def.name}: pays ${n} life (enters untapped)`); this.loseLife(n, { pay: true }); } continue; }
          return true;
        }
        case 'two_opps': if (this.livingOpps().length >= 2) continue; return true;
        // Fast lands (Seachrome Coast)
        case 'fast': if (this.bf.filter(o => o !== obj && o.def.isLand).length <= f.n) continue; return true;
        // Mines of Moria: "unless you control a legendary creature"
        case 'legendary': if (this.bf.some(o => o !== obj && this.isCreature(o) && o.def.isLegendary)) continue; return true;
        case 'control': {
          const have = this.bf.filter(o => o !== obj && (f.subs || [f.sub]).some(sb => F.hasSub(this, o, sb) || (sb === 'land' && o.def.isLand) || (sb === 'basic' && o.def.supertypes.has('basic')))).length;
          if (have >= f.need) continue;
          return true;
        }
        case 'x_le': if ((obj.xPaid || 0) <= f.n) return true; continue;   // Slumbering Trudge (read/restriction.js)
        case 'if_lands': if (this.bf.filter(o => o !== obj && o.def.isLand).length >= f.n) return true; continue;
        case 'player_life': if (this.you.life <= f.n || this.livingOpps().some(p => (p.game ? p.game.you.life : p.life) <= f.n)) continue; return true;
        case 'not_your_turn': if (!this.table || this.table.active === this) continue; return true;
        case 'early_turn': if ((!this.table || this.table.active === this) && this.turn <= f.n) continue; return true;
        case 'opp_lands': if (this.livingOpps().reduce((n, p) => n + (p.game ? p.game.bf.filter(o => o.def.isLand).length : 0), 0) >= f.n) continue; return true;
        // "You may have this land enter tapped. If you do, …" (Mariposa Military Base): untapped, without the bonus.
        case 'may_tapped': continue;
        // Any other "unless <condition>": the condition reader decides; unreadable falls back to tapped.
        case 'cond': { const r = F.condition(this, { text: f.cond }, { src: obj }); if (r === true) continue; if (r === false) return true; if (!dry) this.skip(obj.def.name, 'conditional enters-tapped (assumed tapped): ' + f.text.slice(0, 70)); return true; }
        case 'unread': if (!dry) this.skip(obj.def.name, 'conditional enters-tapped (assumed tapped): ' + f.text.slice(0, 70)); return true;
        default: return true;
      }
    }
    return false;
  }
  draw(n, opts) {
    // T19: "If an opponent would draw two or more cards, instead you and that player each draw a card" (Alms Collector,
    // read/replacement.js effect 'share'): the draw of n cards as one event (121.2), replaced once (614.5)
    if (n >= 2 && this.table && this.phase !== 'setup' && !(opts && (opts.raw || opts.rep))) {
      for (const h of this.table.games) if (h !== this && !h.eliminated) for (const o of h.bf) {
        const list = o.def.rdReps && o.def.rdReps.draw;
        const d = list && !o.neutered && !o.phasedOut && !o.faceDown && list.find(x => x.effect === 'share' && n >= x.min);
        if (!d) continue;
        this.note(`    ${o.def.name}: instead of ${n} cards, ${h.name} and ${this.name} each draw a card`);
        h.draw(1, { rep: true }); this.draw(1, Object.assign({}, opts, { rep: true }));
        return;
      }
    }
    // "If you would draw a card except the first one in your draw step, draw two instead" (each
    // replacement gets one go at a draw; the cards it adds are not replaced again by the same card).
    if (!(opts && opts.raw)) {
      const r = this.rules();
      if (r.drawMult > 1 || r.drawMultAll > 1 || r.drawFirst.length) {
        let total = 0;
        for (let i = 0; i < n; i++) {
          if (opts && opts.drawStep && i === 0) { total += r.drawMultAll; continue; }
          let k = r.drawMult * r.drawMultAll;
          for (const f of r.drawFirst) if (f.obj.drawFirstKey !== this.turnKey) { f.obj.drawFirstKey = this.turnKey; k += f.n - 1; }
          total += k;
        }
        return this.draw(total, Object.assign({}, opts, { raw: true }));
      }
    }
    const oneDraw = this.table && this.phase !== 'setup' && this.table.locked(this, 'one_draw');
    const noDraw = this.table && this.phase !== 'setup' && this.table.locked(this, 'no_draw');
    if (noDraw && n > 0) { this.note(`    (${noDraw[0].o.def.name}: ${this.name} can't draw cards)`); return; }
    for (let i = 0; i < n; i++) {
      // "If you would draw a card, you may skip that draw instead", "…while you have no cards in hand, draw two cards
      // instead" (read/replacement.js def.rdReps.draw): each applies once to a draw (614.5: what it draws instead is `rep`)
      if (this.phase !== 'setup' && !(opts && opts.rep)) { const dr = this.drawReplaced(!!(opts && opts.drawStep && i === 0)); if (dr === 'skip') continue; if (dr) { this.draw(dr.n, Object.assign({}, opts, { raw: true, rep: true })); if (dr.lose) this.loseLife(dr.lose); continue; } }
      if (oneDraw && this.you.drawnThisTurn >= 1) { this.note(`    (${oneDraw[0].o.def.name}: no more than one card each turn)`); return; }
      // "Until end of turn, if target player would draw a card, instead that player skips that draw and you draw a card"
      // (Plagiarize, read/draw.js 'steal_draws'): a replacement of each of this player's draws this turn (614.1a)
      if (this.phase !== 'setup' && this.drawSteals && this.drawSteals.length) {
        const now = this.table ? this.table.turnId() : this.turnKey;
        this.drawSteals = this.drawSteals.filter(x => x.turn === now && !x.by.eliminated);
        const st = this.drawSteals[this.drawSteals.length - 1];
        if (st && st.by !== this) { this.note(`    ${this.name} skips a draw: ${st.by.name} draws instead (${st.src ? st.src.def.name : 'replacement'})`); st.by.draw(1); if (st.by !== this && st.by.flush) st.by.flush(); continue; }
      }
      // T55: "The next time you would draw a card this turn, <effect> instead" (the Words of … cycle; effects.js nextDraw): the
      // first such replacement made this turn, used up (614.1a; 616.1: in the order they were made); the draw does not happen
      if (this.phase !== 'setup' && this.nextDrawReps && this.nextDrawReps.length) {
        const now = this.table ? this.table.turnId() : this.turnKey;
        this.nextDrawReps = this.nextDrawReps.filter(x => x.turn === now);
        const nd = this.nextDrawReps.shift();
        if (nd) {
          this.note(`    ${this.name} would draw a card: ${nd.src ? nd.src.def.name : 'a replacement'} instead`);
          effects.run(this, [nd.e], { src: nd.src, abilityText: nd.abilityText, nextDrawApply: nd.e });
          if (this.flush) this.flush();
          continue;
        }
      }
      // Dredge N: instead of drawing, mill N and return the card from the graveyard to hand.
      if (this.phase !== 'setup' && !(opts && opts.silent) && this.pilot.wantsDredge) {
        // (K6: N from read/keyword.js rdKw.dredge; 702.52b: at least N cards in the library. Unread: never dredged.)
        const dN = o => { const r = this.gyKw(o, 'dredge'); return r && r.param > 0 ? r.param : 0; };
        const dc = this.you.graveyard.find(o => dN(o) && this.you.library.length >= dN(o) && this.pilot.wantsDredge(this, o));
        if (dc) { const k = dN(dc); this.note('dredge ' + k + ': ' + dc.def.name + ' returns to hand instead of a draw'); this.mill(k); if (dc.zone === 'graveyard') this.move(dc, 'hand'); continue; }
      }
      // Underrealm Lich: look at the top N, one to hand, the rest to the graveyard (an empty library still loses).
      const dig = this.phase !== 'setup' && !(opts && opts.silent) && this.you.library.length && this.rules().drawDig;
      if (dig) {
        const top = this.you.library.slice(0, dig);
        const pick = (this.pilot.chooseCards(this, top, 1, 'hand') || [])[0] || top[0];
        this.note(`    instead of a draw: looks at ${top.length}, keeps ${pick.def.name}`);
        this.move(pick, 'hand');
        for (const o of top) if (o !== pick && o.zone === 'library') this.move(o, 'graveyard');
        continue;   // not a draw: no "whenever you draw" triggers
      }
      // T190 (Abundance): instead choose land or nonland, reveal until one of that kind; it to hand, the rest on the bottom in any
      // order (not a draw: no "whenever you draw" triggers). An empty library: nothing revealed, nothing to hand.
      { const ab = this.phase !== 'setup' && !(opts && opts.silent) && this.you.library.length ? this.rules().drawKind : null;
        const kind = ab && this.pilot.chooseDrawKind ? this.pilot.chooseDrawKind(this, ab) : null;
        if (kind === 'land' || kind === 'nonland') {
          const seen = []; let hit = null;
          for (const o of this.you.library.slice()) { seen.push(o); if (!!o.def.isLand === (kind === 'land')) { hit = o; break; } }
          this.revealed(seen, 'library');
          this.note(`    ${ab.def.name}: instead of a draw, ${kind}: reveals ${seen.length}${hit ? ', ' + hit.def.name + ' to hand' : ', none of that kind'}`);
          if (hit) this.move(hit, 'hand');
          let rest = seen.filter(o => o !== hit && o.zone === 'library');
          if (rest.length > 1 && this.pilot.chooseOrder) { const o2 = this.pilot.chooseOrder(this, rest.slice(), 'library_bottom'); if (o2 && o2.length === rest.length && o2.every(x => rest.includes(x))) rest = o2; }
          for (const o of rest) this.move(o, 'library', { bottom: true });
          continue;
        } }
      const c = this.you.library[0];
      if (!c) {
        // Laboratory Maniac / Jace, Wielder of Mysteries: a replacement, the game is won instead of the draw (614.1a)
        const lab = this.rules().labman;
        if (lab) { this.win(lab + ': drew from an empty library'); return; }
        // 704.5b: a player who attempted to draw from an empty library since the last check loses at the next one; the
        // effect goes on (the draw simply doesn't happen)
        if (!this.drewEmpty) this.note(`    ${this.name} tries to draw from an empty library`);
        this.drewEmpty = true;
        continue;
      }
      this.move(c, 'hand');
      c.drawnTid = this.table ? this.table.turnId() : this.turnKey;   // T115: "cards in your hand drawn this turn" (effects.js modal 'pay_or_top')
      if (!(opts && opts.silent)) this.emit('draw', { obj: c, index: ++this.you.drawnThisTurn, drawStep: !!(opts && opts.drawStep) && i === 0 });
      // Miracle (702.94a, K6): the first card drawn this turn may be revealed as it is drawn; when it is, a trigger goes on the
      // stack and, as it resolves, its owner may cast it for its miracle cost (read/keyword.js rdKw.miracle; MIRACLE_REC).
      if (!(opts && opts.silent) && this.you.drawnThisTurn === 1 && c.zone === 'hand' && (RKW.kw(c.def, 'miracle') || this.miracleGrant(c)) && !this.over && this.castable(c, 'miracle')) {
        this.note('miracle: ' + c.def.name + ' is the first card drawn this turn (revealed)');
        c.miracleKey = this.turnKey;
        this.queue.push({ src: c, rec: MIRACLE_REC, evt: { obj: c, controller: 'you', event: 'draw' } });
      }
    }
  }
  /** Discard a card from this player's hand (701.9a). `opts.by`: the player whose spell or ability makes them discard (an
   * opponent's: "If a spell or ability an opponent controls causes you to discard this card, put it onto the battlefield
   * instead", read/discard.js oppDiscardOf). Madness (702.35a): the card is discarded into exile, and a madness trigger lets
   * its owner cast it for its madness cost or put it into the graveyard (702.35b). Returns true when the card was discarded. */
  /** P31d: discard several cards as one event batch (603.2c: "whenever you discard one or more cards" triggers once). Returns those discarded. */
  discardAll(list, opts) {
    const outer = this.dBatchOpen; if (!outer) this.dBatchOpen = { objs: [] };
    const done = [];
    try { for (const o of list || []) if (this.discard(o, opts)) done.push(o); } finally { if (!outer) this.dBatchOpen = null; }
    return done;
  }
  discard(obj, opts) {
    if (obj.zone !== 'hand') return false;
    const by = opts && opts.by;
    const mad = obj.def.alternative.some(a => a.name === 'madness');
    const opp = by && by !== this && !mad ? RDI.oppDiscardOf(obj.def) : null;
    this.note(`discard ${obj.def.name}${mad ? ' (madness: into exile)' : opp ? ' (an opponent made them: onto the battlefield instead)' : ''}`);
    if (opp) this.move(obj, 'battlefield', opp.counters ? { putCounters: opp.counters } : undefined);
    else this.move(obj, mad ? 'exile' : 'graveyard');
    // P31d: the cards one effect or cost discards together are one batch (Game#discardAll; "one or more cards"), numbered per turn
    const tk = this.table ? this.table.turnId() : this.turnKey;
    if (obj.zone === 'graveyard') obj.discardKey = tk;   // K6b: mayhem (702.191a) "if you discarded it this turn"
    if (!this.dTurn || this.dTurn.key !== tk) this.dTurn = { key: tk, batches: 0, cycles: 0 };
    let dBatch = this.dBatchOpen;
    if (!dBatch) dBatch = { objs: [], nth: ++this.dTurn.batches };
    else if (!dBatch.nth) dBatch.nth = ++this.dTurn.batches;
    dBatch.objs.push(obj);
    const cycled = !!(opts && opts.cycled);
    this.turnLog('discarded').push({ def: obj.def });   // P35e: 'cards you've discarded this turn'
    this.emit('discard', { obj, by: by || null, random: !!(opts && opts.random), cycled, cycNth: cycled ? ++this.dTurn.cycles : 0, dBatch });
    if (this.table) this.table.markDiscard(this); else this.discardKey = this.turnKey;
    if (mad && obj.zone === 'exile') {
      const moves = obj.moves || 0;
      obj.madnessKey = moves;
      this.queueDelayed(obj, `Madness — cast ${obj.def.name} for its madness cost or put it into your graveyard`, { run: () => {
        if (obj.zone !== 'exile' || (obj.moves || 0) !== moves) return;            // it left exile: a new object (400.7)
        obj.madnessKey = null;
        const info = this.castable(obj, 'madness');
        if (info && (!this.pilot.mayCast || this.pilot.mayCast(this, obj, 'madness'))) { this.note(`madness: cast ${obj.def.name}`); this.cast(obj, info); return; }
        this.note(`madness: ${obj.def.name} goes to the graveyard`); this.move(obj, 'graveyard');
      } });
    }
    return true;
  }
  /**
   * Mill n (701.17a): the top n cards of this player's library into their graveyard, as ONE event (fewer when the library is
   * smaller, 701.17b; 0 is no event). Each card still emits 'mill' (its own object for "whenever a player mills a nonland
   * card"), all sharing one `batch`, so "whenever one or more cards are put into your graveyard from your library" hears the
   * batch once. Replacements of opponents' permanents (read/mill.js def.rdMillRep): Bruvac twice that many, The Water
   * Crystal that many plus four. Returns the milled cards.
   */
  mill(n) {
    if (this.table && n > 0) for (const p of this.opps) if (!p.dead && p.game) for (const o of p.game.bf) { const r = o.def.rdMillRep; if (r && r.mult) n *= r.mult; }
    if (this.table && n > 0) for (const p of this.opps) if (!p.dead && p.game) for (const o of p.game.bf) { const r = o.def.rdMillRep; if (r && r.plus) n += r.plus; }
    const cards = this.you.library.slice(0, Math.max(0, n));
    if (!cards.length) return [];
    const batch = { mill: true, events: [] }, was = this._gyBatch;
    this._gyBatch = batch;
    try { for (const c of cards) { this.move(c, 'graveyard'); if (c.zone === 'graveyard') c.milledKey = this.turnKey; batch.events.push({ event: 'mill', obj: c }); } } finally { this._gyBatch = was; }   // (T225: "milled this turn", Raul)
    for (const c of cards) this.emit('mill', { obj: c, batch, n: cards.length });
    return cards;
  }
  /** T36 (The Master, Multiplied; def.rdSac.trigTokens): is this creature token of ours kept from a sacrifice or exile because a
   *  triggered ability we control is what causes it (`trig`: the cause is known to be one; else the resolving stack item)? */
  trigTokenSafe(obj, trig) {
    if (!obj || !obj.isToken || obj.zone !== 'battlefield' || (obj.home && obj.home !== this) || !this.isCreature(obj)) return false;
    if (!trig) { const it = this.table && this.table.resolving; if (!it || !it.trigger || it.g !== this) return false; }
    return this.bf.some(o => o.def.rdSac && o.def.rdSac.trigTokens && !o.phased && !o.neutered && !o.faceDown);
  }
  sacrifice(obj) { if (obj.zone !== 'battlefield') return false; if (this.trigTokenSafe(obj)) { this.note(`    ${obj.def.name} can't be sacrificed (a triggered ability you control)`); return false; } if (!this.sacTurn || this.sacTurn.key !== this.turnKey) this.sacTurn = { key: this.turnKey, words: new Set() }; for (const w of obj.def.subLc.concat([...obj.def.types])) { this.sacTurn.words.add(w); if (!obj.isToken) (this.sacTurn.nontoken = this.sacTurn.nontoken || new Set()).add(w); } this.note(`sacrifice ${obj.def.name}`); { const ctl = (this.table ? this.table.games : [this]).find(h => h.bf.includes(obj)) || this; ctl.turnLog('sac').push({ def: obj.def, token: !!obj.isToken, types: [...(this.isCreature(obj) ? new Set([...obj.def.types, 'creature']) : obj.def.types)] }); }   /* T110: 'permanents you've sacrificed this turn' (the player who controlled it; every seat's turn) */ this.move(obj, 'graveyard', { commanderChoice: true }); this.emit('sacrifice', { obj }); return true; }   // a commander: graveyard first, its owner chooses (903.9a)
  /** Can't this permanent be sacrificed to an effect of `by`'s? (read/sacrifice_forced.js def.rdSac: "This artifact can't be
   * sacrificed"; "Spells and abilities your opponents control can't cause you to sacrifice permanents", Sigarda.) */
  sacProtected(obj, by) {
    if (obj.def.rdSac && obj.def.rdSac.self) return true;
    if (obj.sacSafe && (obj.bfEntries || 0) === (obj.sacSafeEntry || 0) && obj.sacSafe()) return true;   // T326: a granted "can't be sacrificed" for a while (Stilt-Man)
    if (this.trigTokenSafe(obj)) return true;   // T36: a triggered ability we control is resolving (The Master, Multiplied)
    for (const h of (this.table ? this.table.games : [this])) if (h.bf.some(e => e.attachedTo === obj && e.def.rdSac && e.def.rdSac.equipped && !e.phased && !e.neutered)) return true;   // T33: Assault Suit
    if (by && by !== this) for (const o of this.bf) if (o.def.rdSac && o.def.rdSac.fromOpps && !o.phased) return true;
    return false;
  }
  destroy(obj, opts) {
    if (obj.zone !== 'battlefield' || this.hasKw(obj, 'indestructible')) return false;
    if (this.shieldCounter(obj, 'destroyed')) return false;                       // a shield counter (122.1c)
    const regen = !(opts && opts.noRegen) && !(this.table && obj.noRegenKey === this.table.turnId()) && this.regenShield(obj);
    if (this.umbraSave(obj, regen)) return false;                                // umbra armor (702.89a)
    if (regen && this.regenerate(obj)) return false;
    if (!regen && obj.dmgShield && obj.dmgShield.n > 0 && this.regenerate(obj)) return false;   // Pyramids: not regeneration, so "can't be regenerated" doesn't stop it
    // T72: who destroyed it, for "whenever a spell or ability an opponent controls destroys …" (Karmic Justice): the controller
    // of the spell or ability resolving now (Table#resolving); a state-based destruction has none (Game#_emit evt.destroyedBy)
    obj.destroyedByNow = (this.table && this.table.resolving && this.table.resolving.g) || null;
    try { this.move(obj, 'graveyard', { commanderChoice: true }); } finally { obj.destroyedByNow = null; }
    return true;   // a commander: its owner may move it to the command zone (903.9a)
  }
  /**
   * A replacement of this draw (def.rdReps.draw: who, cond, may, effect): 'skip', { n, lose } (draw that many instead), or
   * null. "You may skip": the AI skips only a draw from an empty library; the person is asked (pilot.chooseReplacement).
   */
  drawReplaced(dsFirst) {
    for (const h of this.table ? this.table.games.filter(x => !x.eliminated) : [this]) for (const o of h.bf) {
      const list = o.def.rdReps && o.def.rdReps.draw;
      if (!list || !list.length || o.neutered || o.phasedOut || o.faceDown) continue;
      for (const d of list) {
        if (d.who === 'you' && h !== this) continue;
        if (d.who === 'opp' && h === this) continue;   // T92: an opponent's draws only (Notion Thief)
        if (d.effect === 'share') continue;   // T19: a whole draw of several cards (Game#draw)
        if (d.cond === 'no_hand' && this.you.hand.length) continue;
        if (d.cond === 'no_library' && this.you.library.length) continue;
        if (d.selfCtr && ((o.counters || {})[d.selfCtr.kind] || 0) < d.selfCtr.min) continue;   // T283: "as long as ~ has N or more <kind> counters on it"
        // T283: "you may instead search your library for a card, put that card into your hand, then shuffle" (Archmage Ascension; 614.6:
        // not a draw). The AI always takes it (a chosen card for a random one, and no loss from an empty library); the person is asked.
        if (d.effect === 'tutor') {
          if (d.may && this.isHuman && this.pilot.chooseReplacement && this.pilot.chooseReplacement(this, { what: 'draw', src: o, text: `${o.def.name}: you would draw a card` }, ['Draw the card', 'Search your library for a card instead']) !== 1) continue;
          const lib = this.you.library.slice();
          const pick = lib.length ? (((this.pilot.chooseCards ? this.pilot.chooseCards(this, lib, 1, 'hand', `${o.def.name}: search your library for a card`) : null) || []).find(c => lib.includes(c)) || lib[0]) : null;
          if (pick) this.move(pick, 'hand');
          this.shuffle(this.you.library);
          this.note(`    ${o.def.name}: ${this.name} searches their library${pick ? ' for a card' : ' (nothing found)'} instead of drawing`);
          return 'skip';
        }
        if (d.effect === 'skip') {
          if (d.may) { const dflt = this.you.library.length ? 0 : 1; const k = this.pilot.chooseReplacement && this.isHuman ? this.pilot.chooseReplacement(this, { what: 'draw', src: o, text: `${o.def.name}: you would draw a card` }, ['Draw the card', 'Skip this draw']) : dflt; if (k !== 1) continue; }
          this.note(`    ${this.name} skips a draw (${o.def.name})`);
          return 'skip';
        }
        if (d.exceptDS && dsFirst) continue;   // "except the first one they draw in each of their draw steps"
        if (d.effect === 'steal') { this.note(`    ${this.name} skips a draw: ${h.name} draws instead (${o.def.name})`); h.draw(1); if (h.flush) h.flush(); return 'skip'; }
        // T215: Asmodeus (face down, exiled with it), Eruth (you may play them this turn): the top N exiled instead of the draw
        if (d.effect === 'exile_top') {
          const top = this.you.library.slice(0, d.n), T = this.table;
          for (const c of top) { this.move(c, 'exile'); c.exiledWith = o; if (d.faceDown) c.exiledFaceDown = true;
            if (d.play) { c.playableUntil = this.turnSeq || 0; c.playTurn = T ? T.turnId() : null; } }
          this.note(`    ${o.def.name}: ${this.name} exiles the top ${top.length === 1 ? 'card' : top.length + ' cards'} of their library${d.faceDown ? ' face down' : ''} instead of drawing${d.play ? ' (they may play them this turn)' : ''}`);
          return 'skip';
        }
        // T215: Out of the Tombs (only with an empty library): a creature card from the graveyard onto the battlefield, else the game is lost
        if (d.effect === 'reanimate_or_lose') {
          const cands = this.you.graveyard.filter(c => c.def && c.def.types && c.def.types.has('creature'));
          if (!cands.length) { this.note(`    ${o.def.name}: no creature card to return — ${this.name} loses the game`); this.lose('could not return a creature card (' + o.def.name + ')'); return 'skip'; }
          const pick = ((this.pilot.chooseCards ? this.pilot.chooseCards(this, cands, 1, 'battlefield', `${o.def.name}: return a creature card from your graveyard to the battlefield`) : null) || []).find(c => cands.includes(c)) || cands.slice().sort((x, y) => (y.def.mv || 0) - (x.def.mv || 0))[0];
          this.note(`    ${o.def.name}: returns ${pick.def.name} to the battlefield instead of drawing`); this.move(pick, 'battlefield');
          return 'skip';
        }
        if (d.effect === 'draw') { this.note(`    ${o.def.name}: ${this.name} draws ${d.n} cards instead${d.lose ? ' and loses ' + d.lose + ' life' : ''}`); return { n: d.n, lose: d.lose || 0 }; }
      }
    }
    return null;
  }
  /** Has it a regeneration shield that would apply now? (A shield made this turn, or its own "if this would be destroyed, regenerate it".) */
  regenShield(obj) { const key = this.table ? this.table.turnId() : this.turnKey; return !!(obj.regen && obj.regen.key === key && obj.regen.n > 0) || !!(obj.def.rdReps && obj.def.rdReps.regenAuto && !obj.neutered); }
  /** A regeneration shield this turn (v7 op regenerate): the next destruction taps it, removes its damage and takes it out of combat. */
  regenerate(obj) {
    const key = this.table ? this.table.turnId() : this.turnKey;
    const shield = !!(obj.regen && obj.regen.key === key && obj.regen.n > 0);
    // Pyramids' shield (read/regenerate.js soft): the destruction is replaced by removing damage only (no tap, stays in combat)
    if (!shield && !(obj.def.rdReps && obj.def.rdReps.regenAuto && !obj.neutered) && obj.dmgShield && obj.dmgShield.key === key && obj.dmgShield.n > 0) {
      obj.dmgShield.n--; obj.damage = 0; obj.deathtouched = false; this.dirty();
      this.note(`    ${obj.def.name}: its damage is removed instead of it being destroyed`);
      return true;
    }
    if (!shield && !(obj.def.rdReps && obj.def.rdReps.regenAuto && !obj.neutered)) return false;
    if (shield) obj.regen.n--;
    obj.tapped = true; obj.damage = 0; obj.deathtouched = false; obj.attacking = false; obj.blocking = null; this.dirty();
    this.note(`    ${obj.def.name} regenerates`);
    return true;
  }
  /** How many tokens are created for each one of `def` an effect would create: the token multipliers in play (616.1; a
   * creature-only one, Ojer Taq, counts only for a creature token). Capped at 64. */
  tokenMultFor(def) {
    const r = this.rules(), cr = def && def.types && def.types.has('creature') ? r.creatureTokenMult || 1 : 1;
    // an ability's doubling for a while (Kaya, Geist Hunter −2: until end of turn; read/create_token.js 'modify_until')
    let tm = 1;
    if (this.tokenModsUntil && this.tokenModsUntil.length) { const now = this.table ? this.table.turnId() : this.turnKey; this.tokenModsUntil = this.tokenModsUntil.filter(x => x.until === now); for (const x of this.tokenModsUntil) if (!x.mod.creatures || (def && def.types && def.types.has('creature'))) tm *= x.mod.k; }
    // "If one or more tokens would be created" with no controller named (Primal Vigor): every player's tokens, wherever it is
    for (const h of this.table ? this.table.games : [this]) { if (h.eliminated) continue; const rr = h === this ? r : h.rules(); for (const k of rr.tokenMultAny || []) if (!k.creatures || (def && def.types && def.types.has('creature'))) tm *= k.k; }
    return Math.min(64, r.tokenMult * cr * tm);
  }
  createToken(def, opts) {
    // Caps, recorded once a game: past them no more tokens are made (the board already decides the game).
    const capped = why => { this.capped = this.capped || new Set(); if (!this.capped.has(def.name + why)) { this.capped.add(def.name + why); this.skip(def.name, why); this.note(`    (${def.name}: ${why})`); } return null; };
    if (this.bf.length >= this.capOf('permanents', MAX_PERMANENTS)) return capped('permanent cap reached (token not made)');
    // No cap on token copies that trigger themselves (Scute Swarm doubles: Will, 10 Dec); the permanent cap above still holds.
    const o = this.newObj(def, 'gone'); o.isToken = true;
    // T92: "Until end of turn, if a creature would enter and it wasn't cast, exile it instead" (Hallowed Moonlight): a creature token is
    // exiled instead and ceases to exist (111.7)
    { const T = this.table, ext = T && T.enterExileTurn; if (ext && !ext.nontoken && ext.key === T.turnId() && def.types && def.types.has('creature')) { this.note(`    ${def.name} token is exiled instead of entering (${ext.src ? ext.src.def.name : 'a replacement'})`); return o; } }
    // The card that made it (the table shows that card's own token: Vren's Rat, not another set's 1/1 Rat).
    { const by = (this.table || this).runSrc; const bd = by && (by.frontDef || by.def); if (bd && bd.name && !bd.isToken) o.madeBy = bd.name; }
    this.you.battlefield.push(o); o.zone = 'battlefield'; this.dirty();
    this.tokFirstKey = this.turnKey;   // T169: "the first time you would create one or more tokens each turn" (effects.js makeTokens)
    this._entered(o, opts || {});
    return o;
  }
  /** Cards shown to every player (a reveal): the live table shows them face up (engine2/live/driver.js sets onReveal). */
  revealed(cards, from) { const cs = (cards || []).filter(Boolean); for (const o of cs) o.knownTo = 'all'; if (this.onReveal && cs.length) this.onReveal(cs, from || 'library'); }
  /** Cards one player looks at (P45: a look, not a reveal): known to that player only (o.knownTo, a Set of seats; 'all' once revealed). */
  looked(cards, from, viewer) { const v = viewer || this; for (const o of (cards || []).filter(Boolean)) { if (o.knownTo === 'all') continue; if (!(o.knownTo instanceof Set)) o.knownTo = new Set(); o.knownTo.add(v.seat != null ? v.seat : v); } }
  /** A batch cap, raised for a live table (engine2/live sets table.liveCaps; a batch table has none). */
  capOf(k, d) { return (this.table && this.table.liveCaps && this.table.liveCaps[k]) || d; }
  /**
   * Put `n` counters of `kind` on `obj` (n < 0 removes them: no replacement applies). Call it on the permanent's controller
   * (`o.home || g`). opts: { by: the Game of the player putting them (122.6a: the controller, unless the effect says who),
   * cost: true when they are put as a cost (Doubling Season's "an effect" does not apply), src }.
   */
  addCounter(obj, kind, n, opts) {
    if (obj.zone !== 'battlefield' || !n) return;
    if (n > 0) return void this.putCounters(obj, { [kind]: n }, opts);
    const c = obj.counters = obj.counters || {}, was = c[kind] || 0;
    c[kind] = Math.min(MAX_COUNTERS, Math.max(0, (c[kind] || 0) + n));
    this.dirty();
    if (kind === 'time' && was > 0 && !c[kind]) this.emit('last_time_counter', { obj });   // K5: vanishing's "when the last is removed" (702.63a)
  }
  /**
   * One counter event (122.6): `bundle` { kind: n } put on `obj` at once (everything a permanent enters with is one event,
   * 614.1c). Every counter replacement on the table that applies (read/put_counter.js rd.mod; "enters with an additional
   * counter", rd.extra, while entering) changes it, in the order the permanent's controller chooses (616.1). Returns
   * { kind: n } actually put.
   */
  putCounters(obj, bundle, opts) {
    opts = opts || {};
    if (obj.zone !== 'battlefield') return {};
    if (!obj.neutered && !obj.faceDown && RS.rdr(obj.def).noCountersSelf) return {};   // Tatterkite (read/restriction.js)
    const by = opts.by || this, put = {};
    const extras = opts.entering ? this.entersExtras(obj) : [];
    for (const x of extras) if (x.asSub) (obj.addedSubs = obj.addedSubs || []).push({ sub: x.asSub, entry: obj.bfEntries || 0 });
    const kinds = new Set(Object.keys(bundle).filter(k => bundle[k] > 0).concat(extras.map(x => x.kind)));
    for (const kind of kinds) {
      // A lore counter put on a Saga by an effect (Satsuki, proliferate) reaches its next chapter.
      { const w = this.table && this.table.counterBanWhy(obj, kind); if (w) { this.note(`    no ${kind} counter on ${obj.def.name} (${w})`); continue; } }   // P54k: Solemnity, Blightbeetle, Melira, Blossombind
      if (kind === 'lore' && !opts.entering && obj.def.triggers.some(r => r.a.trigger.event === 'saga_chapter')) { for (let i = 0; i < Math.min(bundle[kind], 7) && obj.zone === 'battlefield'; i++) this._lore(obj); continue; }
      const mods = this.counterMods({ obj }, kind, by, opts).concat(extras.filter(x => x.kind === kind).map(x => ({ obj: x.obj, mod: { op: 'extra', k: x.n } })));
      const n = this.applyCounterMods({ obj }, kind, bundle[kind] || 0, mods);
      if (!(n > 0)) continue;
      const c = obj.counters = obj.counters || {};
      c[kind] = Math.min(MAX_COUNTERS, (c[kind] || 0) + n); put[kind] = n;
      if (obj.blank) obj.blank.ctrs.delete(kind);                    // a keyword counter put on after it lost its abilities works (a later timestamp)
    }
    if (Object.keys(put).length) { this.dirty(); if (this.table) this.table.crossDirty = true; if (this.isCreature(obj) && by.dmgKey) by.ctrCreatureKey = by.dmgKey(); if (put['+1/+1']) this.p11Key = this.dmgKey(); if (by.dmgKey) { const k = by.dmgKey(); if (this.isCreature(obj) && put['+1/+1']) by.p11ByKey = k; const was = obj.ctrPut && obj.ctrPut.by === by && obj.ctrPut.key === k ? obj.ctrPut : null; obj.ctrPut = { by, key: k, p11: !!put['+1/+1'] || !!(was && was.p11) }; } }   // (Sigardian Paladin, Fractal Tender, Beast: who put counters, this turn)   // (p11Key: "a +1/+1 counter was put on a permanent under your control this turn", Fairgrounds Trumpeter)   // P33d: "if you put a counter on a creature this turn"
    // one event per kind (kind-named triggers hear theirs); `bundle` is the whole event, `first` marks its first kind so a
    // "one or more counters" trigger (read/put_counter.js: trigger.rdOnce) triggers once for it (Aragorn's ruling)
    if (put['+1/+1'] && this.isCreature(obj) && by.turnLog) by.turnLog('p11put').push({ n: put['+1/+1'], ctl: this, obj });   // T110: '+1/+1 counters you've put on creatures under your control this turn' (the player putting them)
    Object.keys(put).forEach((kind, i) => this.emit('counter_placed', { obj, kind, amount: put[kind], bundle: put, first: i === 0, by }));
    return put;
  }
  /**
   * `n` counters of `kind` this player gets (energy, experience, poison, rad, ticket …): the counter replacements that apply
   * to a player (Winding Constrictor's "if you would get", Vorinclex's "on a permanent or player"). by: the Game putting them.
   */
  /** T18: why this player can't get counters ("Players can't get counters": Solemnity, lock no_player_counters), or null. */
  playerCounterBan() { const l = this.table && this.table.locked(this, 'no_player_counters'); return l ? `${l[0].o.def.name}: ${l[0].l.words}` : null; }
  givePlayerCounter(kind, n, opts) {
    opts = opts || {};
    if (!(n > 0) || this.eliminated) return 0;
    { const w = this.playerCounterBan(); if (w) { this.note(`    ${this.name} gets no ${kind} counter (${w})`); return 0; } }
    n = this.applyCounterMods({ player: this }, kind, n, this.counterMods({ player: this }, kind, opts.by || this, opts));
    if (!(n > 0)) return 0;
    if (kind === 'poison') this.you.poison = (this.you.poison || 0) + n;
    else { const pc = this.you.pcounters = this.you.pcounters || {}; pc[kind] = (pc[kind] || 0) + n; }
    this.dirty();
    this.note(`    ${this.name} gets ${n} ${kind} counter${n > 1 ? 's' : ''}`);
    // T175: "whenever you put one or more counters on a permanent or player" (All Will Be One; read/trigger_counter_placed.js
    // orPlayer): heard on the seat that put them (opts.by, else this player)
    { const by = opts.by && opts.by.emit ? opts.by : opts.by && opts.by.by && opts.by.by.emit ? opts.by.by : this; by.emit('player_counter', { player: this, kind, amount: n, by, controller: 'you' }); }
    if (kind === 'energy') this.emit('energy', { controller: 'you', amount: n });   // T159: "whenever you get one or more {E}" (read/trigger_counter_placed.js hear 'energy')
    if (kind === 'poison' && this.you.poison >= 10 && this.table) this.table.eliminate(this, '10 poison counters');
    return n;
  }
  /** The counter replacements (rd.mod) of every seat that apply to `kind` counters put on `to` ({obj} or {player}) by `by`. */
  counterMods(to, kind, by, opts) {
    const seats = this.table ? this.table.games.filter(h => !h.eliminated) : [this];
    const ctl = to.obj ? (to.obj.home || this) : to.player;
    const out = [];
    for (const h of seats) for (const { obj: src, mod } of h.rules().counterMods) {
      if (mod.kinds && !mod.kinds.includes(kind)) continue;
      if (mod.effectOnly && opts && opts.cost) continue;
      if (mod.modularOnly && !(opts && opts.modular)) continue;          // Zabaz: only a modular triggered ability's counters
      if (mod.putter === 'you' && by !== h) continue;
      if (mod.putter === 'opp' && (by === h || !by)) continue;
      if (to.player) {
        if (!mod.players) continue;
        if (mod.players === 'you' && to.player !== h) continue;
      } else {
        const o = to.obj, p = mod.perm;
        if (!p) continue;
        if (mod.owner === 'you' && ctl !== h) continue;
        if (p.self && o !== src) continue;
        if (p.other && o === src) continue;
        if (p.types && p.types.length && !p.types.some(t => (t === 'creature' ? ctl.isCreature(o) : o.def.types.has(t))) && !(p.sub && p.sub.some(s => F.hasSub(ctl, o, s)))) continue;
        if ((!p.types || !p.types.length) && p.sub && !p.sub.some(s => F.hasSub(ctl, o, s))) continue;
      }
      out.push({ obj: src, mod });
    }
    return out;
  }
  /**
   * Apply counter replacements to n (616.1): each applies once; the affected object's controller (or the affected player)
   * chooses the order when orders give different results (pilot.chooseCounterOrder; the person is asked). "Twice/that many
   * plus one/half" need one or more counters to be put; "enters with an additional" counters apply from none.
   */
  applyCounterMods(to, kind, n, mods) {
    if (!mods.length) return n;
    const step = (v, m) => (m.op === 'extra' ? v + m.k : !(v > 0) ? v : m.op === 'mult' ? v * m.k : m.op === 'add' ? v + m.k : m.op === 'half' ? Math.floor(v / 2) : v);
    const orders = [];
    const perm = (rest, acc) => { if (orders.length >= 120) return; if (!rest.length) { orders.push(acc); return; } rest.forEach((m, i) => perm(rest.slice(0, i).concat(rest.slice(i + 1)), acc.concat([m]))); };
    perm(mods.slice(0, 5), []);
    const results = new Map();
    for (const o of orders) { const v = o.reduce((a, x) => Math.min(MAX_COUNTERS, step(a, x.mod)), n); if (!results.has(v)) results.set(v, o); }
    if (results.size === 1) return [...results.keys()][0];
    const chooser = to.obj ? (to.obj.home || this) : to.player;
    const opts = [...results].map(([v, o]) => ({ n: v, order: o.map(x => x.obj.def.name) }));
    const pick = chooser.pilot.chooseCounterOrder ? chooser.pilot.chooseCounterOrder(chooser, to.obj || null, kind, opts) : null;
    const got = opts.find(x => x === pick) || opts.find(x => pick && x.n === pick.n) || opts.reduce((a, b) => (b.n > a.n ? b : a));
    if (results.size > 1) this.note(`    ${got.order.join(' then ')}: ${got.n} ${kind} counter${got.n === 1 ? '' : 's'}`);
    return got.n;
  }
  /** "Each other creature you control … enters with an additional <kind> counter" (rd.extra) that applies to `obj` entering. */
  entersExtras(obj) {
    const out = [], now = this.table ? this.table.turnId() : this.turnKey;
    // (the lasting effects of Combine Guildmage / Arlinn's +1: g.entersTemp, effects.js put_counter 'enters_temp')
    const temp = (this.entersTemp || []).filter(t => (t.seq != null ? t.seq === (this.turnSeq || 0) : t.key === now)).map(t => ({ obj: t.src || obj, x: t.x, temp: true }));
    for (const { obj: src, x, temp: tmp } of this.rules().entersExtra.concat(temp)) {
      if (src === obj && x.other) continue;
      if (!tmp && src.neutered) continue;
      if (x.types.length && !x.types.some(t => (t === 'creature' ? this.isCreature(obj) : obj.def.types.has(t))) && !(x.sub && x.sub.some(s => F.hasSub(this, obj, s)))) continue;
      if (!x.types.length && x.sub && !x.sub.some(s => F.hasSub(this, obj, s))) continue;
      if (x.types.length && x.sub && !x.sub.some(s => F.hasSub(this, obj, s)) && !(x.types.length && x.sub.every(s => s === 'vehicle'))) continue;
      if (x.notSub && x.notSub.some(s => F.hasSub(this, obj, s))) continue;
      if (x.nontoken && obj.isToken) continue;
      if (x.colorless && (this.chars(obj).colors || obj.def.colors || []).length) continue;
      if (x.legendary && !obj.def.types.has('legendary')) continue;
      if (x.chosenType) { const t = src.chosenType || this.chosenType; if (!t || !F.hasSub(this, obj, String(t).toLowerCase())) continue; }
      if (x.lostLife && !(this.table ? this.livingOpps().some(p => p.game && p.game.lostThisTurn() > 0) : (this.oppLossTurn || 0) > 0)) continue;
      let n = x.n;
      if (x.mvMax != null) n = (obj.def.mv || 0) <= x.mvMax ? 1 : x.elseN;
      if (x.perKind === 'creature_types') {      // Jean-Luc: the creature types among the others you already control (not the one entering)
        const types = new Set(); for (const o of this.bf) if (o !== obj && this.isCreature(o) && !(x.perNotSub && F.hasSub(this, o, x.perNotSub))) for (const s of F.subsOf(this, o)) types.add(s);
        n = types.size * (x.n === 'x' ? 1 : x.n);
      } else if (x.perKind === 'opp_lost_life') n = (this.table ? this.livingOpps().filter(p => p.game && p.game.lostThisTurn() > 0).length : ((this.oppLossTurn || 0) > 0 ? 1 : 0)) * (x.n === 'x' ? 1 : x.n);   // Gev
      else if (x.per || x.equal || n === 'x') {
        // "for each Angel you already control" (Giada): the count without the one entering
        const already = x.per && / you already control$/.test(x.per), at = already ? this.bf.indexOf(obj) : -1;
        if (at >= 0) this.bf.splice(at, 1);
        let q; try { q = F.quantity(this, { kind: 'variable', formula: x.per ? 'for each ' + (already ? x.per.replace(/ already control$/, ' control') : x.per) : x.equal || 'x' }, { src, obj, evt: { obj } }, 1); } finally { if (at >= 0) this.bf.splice(at, 0, obj); } if (q == null) { this.skip(src.def.name, 'entering counters: ' + (x.per || x.equal || 'X')); continue; } n = x.per ? q * (x.n === 'x' ? 1 : x.n) : q; }
      if (x.asSub) out.push({ obj: src, kind: x.kind, n: 0, asSub: x.asSub });     // "and as a Mutant": whatever the number
      if (n > 0) out.push({ obj: src, kind: x.kind, n });
    }
    // T24: abilities granted to the commander creatures this player owns (Master Chef): "This creature enters with an additional
    // +1/+1 counter on it" (the commander entering, 614.12: it has the ability as it enters) and "Other creatures you control
    // enter with …" (each such commander on the battlefield, one each)
    for (const { src, which } of this.rules().grantEnters || []) {
      if (src.neutered || src === obj) continue;
      const mine = c => !!c && (c === this.commander || c === this.commander2);
      if (which === 'self' && mine(obj) && obj.def.isCreature) out.push({ obj: src, kind: '+1/+1', n: 1 });
      if (which === 'other' && obj.def.isCreature) for (const c of this.bf) if (c !== obj && mine(c) && this.isCreature(c)) out.push({ obj: src, kind: '+1/+1', n: 1 });
    }
    return out;
  }
  /** Total toxic value (702.164b): the printed instance plus each one granted ("gains toxic 1": Skrelv). */
  toxicTotal(o) {
    let n = 0;
    // P55: the printed instances read once by read/keyword.js (rdKw.toxic: param N, n instances); an unread one is an audit gap
    if (o.def.keywords.has('toxic') && !o.neutered) { const r = RKW.kw(o.def, 'toxic'); if (r) n += r.param * (r.n || 1); }
    for (const m of o.mods || []) if (m.kw === 'toxic') { if (m.toxicN == null) this.skip(o.def.name, 'toxic: the number of a granted instance is not read'); else n += m.toxicN; }
    return n;
  }
  /**
   * "Becomes <colour> until end of turn" (layer 5, 613.1e): the permanent's colours are `cols` while the mod lasts. Its card is
   * seen through a derived def (as blank.js does), restored when the mod ends (Game#expireMods) or the permanent leaves.
   */
  recolor(o, cols, until, by) {
    const was = o.def, d = Object.create(was, { colors: { value: cols.slice(), enumerable: true } });
    o.def = d;
    const mod = { recolor: true, until, by, undo: () => { if (o.def === d) o.def = was; else { let x = o.def; while (x && Object.getPrototypeOf(x) !== d) x = Object.getPrototypeOf(x); if (x) Object.setPrototypeOf(x, was); } } };
    Object.defineProperty(mod, 'undo', { value: mod.undo, enumerable: false });
    this.addMod(o, mod);
  }
  /** Ends the mods of `o` that `gone(m)` says are over, undoing what they changed (a colour). */
  expireMods(o, gone) {
    if (!o.mods || !o.mods.some(gone)) return;
    for (const m of o.mods) if (gone(m) && m.undo) m.undo();
    o.mods = o.mods.filter(m => !gone(m));
  }
  addMod(obj, mod) { if (mod && mod.ts == null) mod.ts = BLANK.stamp(this);
    // T80: "until end of combat": a turn-long mod that also ends when this combat ends (controlEnds); outside a combat it ends at once
    if (mod && mod.until === 'combat') { const T = this.table, cg = this.combat ? this : T && T.active && T.active.combat ? T.active : null, c = cg && cg.combat; mod.until = 'eot'; Object.defineProperty(mod, 'while', { value: () => !!c && cg.combat === c, enumerable: false }); } { const T = this.table || this; if (mod && T._curWhile && !mod.while) Object.defineProperty(mod, 'while', { value: T._curWhile, enumerable: false }); if (mod && T._curYourTurn && mod.kw && mod.yourTurn == null) Object.defineProperty(mod, 'yourTurn', { value: T._curYourTurn, enumerable: false }); }   // T32: a granted "During your turn, …" (effects.js static_now)   // P33b: a duration's "while" (effects.js DUR_OPS) if (mod && mod.by) Object.defineProperty(mod, 'by', { value: mod.by, enumerable: false });   // whose effect (a Game): kept off JSON (a cycle)
    (obj.mods = obj.mods || []).push(mod); this.dirty(); }
  /** Unearth granted to a creature card in this graveyard (Dregscape Sliver, Sedris: read/grant_keyword.js card_grant): its cost, or null. */
  unearthGrant(obj) { const rd = obj && obj.zone === 'graveyard' && obj.def.isPermanent ? this.grantKwCard(obj, 'unearth') : null; return rd ? rd.cost : null; }   // (702.84a: any permanent card; T133 Mishra's artifact cards)

  /** Can this graveyard card be cast with flashback: its own, or granted this turn (Snapcaster Mage, effects grant_ability)? */
  /**
   * Escape granted to a graveyard card it doesn't have itself (Underworld Breach, The Master of Keys: a static of this
   * player's permanents; The Grim Captain's Locker: obj.escGrant until end of turn). { mana | null, n } or null.
   */
  /**
   * A keyword a card in this player's graveyard has: its own (read/keyword.js) or one a permanent of this player's grants
   * ("Merfolk and Druid cards in your graveyard have retrace", "During your turn, nonland permanent cards in your graveyard
   * have retrace", "Land cards in your graveyard have dredge 2": read/grant_ability.js gy_kw). → { param } or null.
   */
  gyKw(obj, kw) {
    if (!obj || obj.zone !== 'graveyard' || !this.you.graveyard.includes(obj)) return null;
    const own = RKW.kw(obj.def, kw); if (own) return own;
    // T326: one an effect gave this card until end of turn ("… gains jump-start until end of turn", Filigree Racer)
    if (obj.gyKwGrant && obj.gyKwGrant.kw === kw && obj.gyKwGrant.key === (this.table ? this.table.turnId() : this.turnKey)) return { granted: true };
    const d = obj.def;
    for (const k of this.rules().gyKws || []) {
      if (k.kw !== kw || (k.src && k.src.neutered)) continue;
      if (k.yourTurn && this.table && this.table.active !== this) continue;
      if (!k.words.some(w => (w === 'nonland permanent' ? d.isPermanent && !d.isLand : w === 'land' ? !!d.isLand : d.types.has(w) || (d.subLc || []).includes(w)))) continue;
      return { param: k.n, granted: true };
    }
    return null;
  }
  escapeGrant(obj) {
    if (!obj || obj.zone !== 'graveyard' || (obj.def.alternative || []).some(a => a.name === 'escape')) return null;
    const now = this.table ? this.table.turnId() : this.turnKey;
    if (obj.escGrant && obj.escGrant.until === now) return obj.escGrant;
    for (const src of this.bf) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD_GK.read(e, rec.a, src.def);
      if (rd.form !== 'card_grant' || rd.kw !== 'escape' || src.neutered || !this.active(src, rec)) continue;
      if (rd.nonland && obj.def.isLand) continue;
      const f = e.target && e.target.object;
      if (f && !F.matches(this, Object.assign({}, f, { zone: null, all: false, controller: null }), obj, src)) continue;
      return rd.escape;
    }
    return null;
  }
  hasFlashback(obj) {
    if (obj.zone !== 'graveyard') return false;
    if (obj.def.alternative.some(a => a.name === 'flashback')) return true;
    const now = this.table ? this.table.turnId() : this.turnKey;
    if (obj.fbGrant && obj.fbGrant === now) return true;
    return !!this.grantKwCard(obj, 'flashback');      // "… has flashback" (Lier), while it is on the battlefield
  }
  /** A static of this player's permanents granting keyword `kw` to the card `obj` in its zone (read/grant_keyword.js card_grant): its rd, or null. */
  grantKwCard(obj, kw) {
    for (const src of this.bf) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword' || String(e.keyword || '').toLowerCase() !== kw) continue;
      const rd = RD_GK.read(e, rec.a, src.def);
      if (rd.form !== 'card_grant' || src.neutered || !this.active(src, rec)) continue;
      const f = (e.target && e.target.object) || rec.a.applies_to;
      if (f && !F.matches(this, Object.assign({}, f, { zone: null, all: false, controller: null }), obj, src)) continue;
      // "During your turn, each … has flashback" (Return the Past): only while the condition holds; unread = not given
      const cond = e.condition || rec.a.condition;
      if (cond && F.condition(this, cond, { src, obj }) !== true) continue;
      return rd;
    }
    return null;
  }

  // ── life & winning ────────────────────────────────────────────────────────
  livingOpps() { return this.opps.filter(o => !o.dead); }
  /** The opponent an effect is about: "that player" when a trigger names one, else the pilot's usual target. */
  /**
   * Clash with an opponent (the one the spell aims at, else the focus): each reveals their top card and keeps it on top
   * or puts it on the bottom; you win if yours has the greater mana value. Once per resolution (ctx.clash).
   */
  clash(ctx) {
    // P45b (701.30): "clash with an opponent": you choose the opponent (not a target; the person is asked: chooseNamedOpp)
    // unless the spell aims at one of that player's permanents; both top cards are revealed to every player, then each
    // clashing player, you first, keeps theirs on top or puts it on the bottom (their own choice); you win when yours has the
    // greater mana value (a tie, or nothing to reveal, loses; an opponent with an empty library reveals nothing).
    if (ctx.clash) return ctx.clash.won;
    const aimed = ctx.picked ? [...ctx.picked.values()].flat().find(o => o && o.home && o.home !== this) : null;
    const opps = this.table && this.livingOpps ? this.livingOpps().filter(p => p.game && !p.game.eliminated) : [];
    const opp = (aimed && this.opps && this.opps.find(p => p.game === aimed.home))
      || (this.table ? (opps.length > 1 && this.pilot.chooseNamedOpp ? this.pilot.chooseNamedOpp(this, opps, ((ctx.src && ctx.src.def.name) || 'Clash') + ': clash') || opps[0] : opps[0]) : this.targetOpp());
    const h = opp && opp.game, mine = this.you.library[0] || null, theirs = h ? h.you.library[0] || null : null;
    const won = !!mine && (h ? !theirs || mine.def.mv > theirs.def.mv : this.rng() < 0.5);
    ctx.clash = { won, opp };
    if (mine) this.revealed([mine], 'library');
    if (theirs) h.revealed([theirs], 'library');
    this.note(`    clash${h ? ' with ' + h.name : ''}: ${mine ? mine.def.name + ' (' + mine.def.mv + ')' : 'nothing'}${h ? ' against ' + (theirs ? theirs.def.name + ' (' + theirs.def.mv + ')' : 'nothing') : ''} — ${won ? 'won' : 'lost'}`);
    for (const [p, o] of [[this, mine], [h, theirs]]) if (p && o && o.zone === 'library' && !p.pilot.keepOnTop(p, o)) { const L = p.you.library; L.splice(L.indexOf(o), 1); L.push(o); p.dirty(); }
    return won;
  }
  /** May this player play `o` from exile now (a permission an effect gave: effects playTurn)? */
  exilePlayable(o) {
    if (o.zone !== 'exile') return false;
    // a standing permission: "you may play [lands and cast spells from among] cards exiled with this creature" (Valgavoth,
    // Nightveil Specter, Rogue Class): only while that permanent is on the battlefield (rules().castFrom, read/play_from_zone.js)
    const xw = o.exiledWith || o.viaExiledWith;
    if (xw) for (const k of this.rules().castFrom) {
      if (k.zone !== 'exile_with' || xw !== k.src || k.src.zone !== 'battlefield') continue;
      if (o.stolen && o.stolen.card && o.stolen.card.zone !== 'exile') continue;   // a stand-in whose card left exile
      if (k.yourTurn && this.table && this.table.active !== this) continue;
      if (k.when && F.condition(this, k.when, { src: k.src }) !== true) continue;   // T8: "if an opponent lost life this turn" (Theater of Horrors)
      if (o.def.isLand ? !k.lands : !k.test(o.def)) continue;
      if (k.ownOnly && o.stolen) continue;   // T225: "cards you own exiled with this creature" (Intrepid Paleontologist)
      if (k.castCounters && (!k.castCountersType || o.def.types.has(k.castCountersType))) o.castCounters = { key: this.turnKey, c: k.castCounters, src: k.src.def.name };   // its rider: "that creature enters with a finality counter on it"
      if (k.anyMana) o.anyMana = true;
      // "pay life equal to its mana value rather than pay its mana cost" (Valgavoth): only with that much life (119.4)
      if (k.life && !o.def.isLand && this.you.life < (o.def.mv || 0)) continue;
      o.playLife = !!k.life && !o.def.isLand;
      return true;
    }
    // T20: "During your turn, you may play cards you don't own with stash counters on them from exile, and mana of any type can
    // be spent to cast those spells" (Tinybones, Bauble Burglar; read/play_from_zone.js zone 'exile_counter')
    for (const k of this.rules().castFrom) {
      if (k.zone !== 'exile_counter' || k.src.zone !== 'battlefield') continue;
      if (k.ownOnly && o.stolen) continue;   // T225: "cards you own in exile with croak counters on them" (Grolnok)
      if (o.def.isLand && !k.lands) continue;
      const c = o.stolen && o.stolen.card ? o.stolen.card : (k.notOwn ? null : o);
      if (!c || c.zone !== 'exile' || !(((c.counters || {})[k.counter] || 0) > 0)) continue;
      if (k.yourTurn && this.table && this.table.active !== this) continue;
      if (k.anyMana) o.anyMana = true;
      return true;
    }
    if (o.stolen && o.stolen.card && o.stolen.card.zone !== 'exile') return false;   // the card it stands for left exile (Hostage Taker left: it returned)
    if (o.playVerb === 'cast' && o.def.isLand) return false;                            // "you may cast that card": a land can't be cast
    if (o.playTypes && !o.playTypes.some(t => o.def.types.has(t))) return false;       // "an instant or sorcery spell from among them"
    if (o.playLife && this.you.life < (o.def.mv || 0)) return false;                    // T301: paid with life (119.4)
    if (o.playColors && !o.playColors.some(c => (o.def.colors || []).includes(c))) return false;   // P15e: "red spells from among them"
    if (o.playWhen && F.condition(this, o.playWhen.cond, { src: o.playWhen.src }) !== true) return false;   // T20: asked each turn (Neyali)
    if (o.warpedAt) return o.warpedAt !== this.turnMark();                              // K4: warped out (702.185a): castable from exile after that turn, for as long as it stays exiled
    if (o.playWhile && !(o.playWhile.src.zone === 'battlefield' && (o.playWhile.src.bfEntries || 0) === o.playWhile.entry)) return false;   // "for as long as you control this creature"
    return !!o.playableUntil && o.playableUntil >= this.turnSeq && (!o.playTurn || !this.table || o.playTurn === this.table.turnId());
  }
  targetOpp() {
    // T42 (CR 722): the person controls this seat's turn: "target opponent" is theirs to say (live/driver.js chooseOpponent)
    { const c = this.turnCtl; if (c && !c.by.eliminated && c.by.live && !(this.thatOpp && !this.thatOpp.dead)) return c.by.live.chooseOpponent(this); }
    // While a target is being chosen (effects.chosenPlayer sets tpTargeting): only an opponent who can be targeted (702.11b).
    if (this.tpTargeting) {
      if (this.thatOpp && !this.thatOpp.dead && !this.thatOpp.game.playerHexproof(this)) return this.thatOpp;
      let best = null; for (const o of this.opps) if (!o.dead && !o.game.playerHexproof(this) && (!best || o.life < best.life)) best = o; return best;
    }
    return this.thatOpp && !this.thatOpp.dead ? this.thatOpp : this.focusOpp();
  }
  /**
   * "You have hexproof" / "You gain hexproof until end of turn" (702.11b): this player can't be the target of spells or
   * abilities their opponents control. `youHexproof` = the turn key it lasts through (Surge of Salvation).
   */
  /**
   * "Your life total can't change" (Teferi's Protection, Perch Protection; 119.7-119.8): no life gained or lost, damage dealt to
   * you takes none, life can't be paid. `lifeLock` = the turnSeq it lasts through ("until your next turn").
   */
  lifeFrozen() { return !!this.shielded || (this.lifeLock != null && (this.turnSeq || 0) <= this.lifeLock) || (this.lifeLockEot != null && this.lifeLockEot === (this.table ? this.table.turnId() : 'solo')) || this._rdFlag('lifeFixed'); }   // + Platinum Emperion (printed, read/restriction.js)
  playerHexproof(by) { if (by && by !== this && this.table && this.table.hexOkTurn(by) && !this.you.protected && !this.playerShroud()) return false;   // T36: Detection Tower (Table#hexOkTurn) lifts hexproof for `by`
    return !!(this.youHexproof && this.table && (this.youHexproof === 'next' || this.youHexproof === this.table.turnId())) || !!this.you.protected || this.playerShroud() || this.playerStatic('player_hexproof_static'); }   // protection from everything (702.16b) too
  /**
   * "You have shroud" (Solitary Confinement; 702.18a/b): while such a permanent of this player's is on the battlefield, the
   * player can't be the target of spells or abilities at all — their opponents' (playerHexproof) nor their own (the
   * "target player" choices in effects.js ask this).
   */
  playerShroud() { return this.playerStatic('player_shroud') || !!(this.youShroud && this.table && (this.youShroud === 'next' || this.youShroud === this.table.turnId())); }   // (Gilded Light: until end of turn)
  /** "You … gain hexproof from blue and from black until end of turn" (Veil of Summer): is `src` (an opponent's spell or ability source) one this player can't be targeted by? */
  playerHexFrom(src) {
    const h = this.youHexFrom;
    if (!h || !this.table || h.key !== this.table.turnId() || !src || !src.def || (src.home || this) === this) return false;
    const cols = src.def.colors || [];
    return h.from.some(c => (c === 'mono' ? cols.length === 1 : c === 'multi' ? cols.length > 1 : c.length > 1 ? src.def.types.has(c) : cols.includes(c)));
  }
  /**
   * Has this player protection from `src` (702.16: "You … have protection from the chosen card type", Serra's Emissary)?
   * A static of theirs with form 'player_prot' (read/grant_keyword.js): no damage from it, and it can't target them.
   */
  playerProtFrom(src) {
    if (!src || !src.def) return false;
    const TB = require('./table');
    // T344: "You … gain protection from <quality> until end of turn" (Guardian Archon; effects.js player_prot_turn)
    if (this.youProtTurn && this.table) for (const x of this.youProtTurn) if (x.key === this.table.turnId() && TB.protHits(this, String(x.q).toLowerCase(), src, TB.colourNow ? TB.colourNow(src) : (src.def.colors || []), { home: this })) return true;
    for (const o of this.bf) for (const rec of o.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword' && e.op !== 'grant_ability') continue;
      const rd = e.op === 'grant_ability' ? (GA.of(e, rec.a, o.def).st || {}) : RD_GK.read(e, rec.a, o.def);   // T18: Absolute Virtue (grant_ability st player_prot)
      if ((e.op === 'grant_ability' ? rd.kind : rd.form) !== 'player_prot' || o.neutered || o.blank || !this.active(o, rec)) continue;
      const q = rd.protChosenType ? (o.chosenCardType ? TYPE_PLURAL[o.chosenCardType] : null) : String(rd.prot || '').replace(/^from /, '');
      if (q && TB.protHits(this, q.toLowerCase(), src, TB.colourNow ? TB.colourNow(src) : (src.def.colors || []), { home: this })) return true;   // (the player: 'each of your opponents' is judged from its seat)
    }
    return false;
  }
  /** A static grant_keyword of this player's permanents with that player form (read/grant_keyword.js) that applies now. */
  playerStatic(form) {
    for (const src of this.bf) for (const rec of src.def.statics || []) {
      if (!(rec.a.effects || []).some(e => e.op === 'grant_keyword' && RD_GK.read(e, rec.a, src.def).form === form)) continue;
      if (src.neutered || src.blank || !this.active(src, rec)) continue;
      if (COV.COV.on) COV.staticHit(src, rec, this);
      return true;
    }
    return false;
  }
  /** T294: "[As long as …,] all damage is dealt to you as though its source had infect" (Phyrexian Unlife; read/grant_keyword.js
   *  form 'player_infect_static'): a static of this player's whose condition holds now. */
  damageAsInfect() {
    for (const src of this.bf) for (const rec of src.def.statics || []) {
      const e = (rec.a.effects || []).find(x => x.op === 'grant_keyword' && RD_GK.read(x, rec.a, src.def).form === 'player_infect_static');
      if (!e || src.neutered || src.blank || !this.active(src, rec)) continue;
      if (e.condition && F.condition(this, e.condition, { src }) !== true) continue;
      if (COV.COV.on) COV.staticHit(src, rec, this);
      return true;
    }
    return false;
  }
  /** The opponents this player may target now (an opponent with hexproof is not one). */
  targetableOpps() { return this.livingOpps().filter(p => !p.game.playerHexproof(this)); }
  /** An opponent draws cards (their draw step, or one of your effects). */
  oppDraw(opp, n, info) {
    if (!opp || opp.dead || n <= 0) return;
    if (this.table) { opp.game.draw(n); opp.game.flush(); return; }          // a real player really draws
    opp.library -= n; this.checkOpp(opp);
    if (!this.opponent) return;                              // silent opponents: nothing else to see
    opp.hand += n;
    for (let i = 0; i < Math.min(n, 60) && !this.over; i++) this.emit('draw', { controller: 'opp', opp, index: ++opp.drawnTurn, drawStep: !!(info && info.drawStep) && i === 0 });
  }
  /** Ask an opponent to pay a mana tax. Returns true if they paid. */
  oppPays(opp, n, info) {
    if (this.table) return !!opp && !opp.dead && this.table.payTax(this, opp, n, info);
    if (!this.opponent || !opp || opp.dead) return false;
    if (!this.opponent.payTax(this, opp, n, info || {})) { this.note(`    opponent ${opp.i + 1} does not pay {${n}}`); return false; }
    opp.mana -= n;
    this.note(`    opponent ${opp.i + 1} pays {${n}}`);
    return true;
  }
  /**
   * T151: "Counter that spell unless its controller discards a card / exiles all cards from their graveyard" (read/counter_spell.js
   * rd.unless.act): true when that player did it. Only at a table (a silent opponent has no cards to choose from).
   */
  oppActs(opp, act, info) {
    if (!this.table || !opp || opp.dead || !opp.game) { this.note('    the opponent has no way to ' + (act.act === 'discard' ? 'discard' : 'exile its graveyard') + ' here'); return false; }
    return this.table.unlessAct(this, opp.game, act, info || {});
  }
  /** "Loses life unless they discard": true if they discarded instead. Silent opponents always have a card to spare. */
  oppDiscardsInstead(opp, cards, life) {
    if (this.table) return this.table.discardInstead(this, opp, cards, life);
    if (!this.opponent) return true;
    if (!this.opponent.discardInstead(this, opp, cards, life)) return false;
    opp.hand -= cards;
    this.note(`    opponent ${opp.i + 1} discards ${cards > 1 ? cards + ' cards' : 'a card'} instead`);
    return true;
  }
  // A stand-in object for an opponent's spell or permanent, so "noncreature spell" filters can read it.
  phantom(type, opp) {
    const def = tokenDef({ name: "an opponent's " + type, types: type.charAt(0).toUpperCase() + type.slice(1), pt: type === 'creature' ? '2/2' : null });
    return { id: ++this.uid, def, zone: 'opp', oppOwned: true, opp, isToken: false, tapped: false, counters: null, mods: null };
  }
  focusOpp() { let best = null; for (const o of this.opps) if (!o.dead && (!best || o.life < best.life)) best = o; return best; }
  /**
   * Damage (info.damage) or life loss to an opponent. Damage from a source with infect is poison counters (120.3b);
   * from a source with lifelink its controller gains that much (702.15b). Returns the damage dealt after prevention.
   */
  damageOpp(opp, n, info) {
    if (!opp || opp.dead || n <= 0) return 0;
    const kw = info && info.damage ? this.srcKw(info.src) : EMPTY_KW;
    if (info && info.damage && (kw.has('infect') || (opp.game && opp.game.damageAsInfect()))) info = Object.assign({}, info, { infect: true });   // (T294: Phyrexian Unlife)
    if (info && info.damage && opp.game && !info.noPrevent) {          // "this damage can't be prevented" (615.12): none of it
      if (opp.game.you.protected || opp.game.playerProtFrom(info.src)) return 0;
    }
    // prevention shields and redirection (prevent.js); unpreventable damage is still redirected (615.12)
    if (info && info.damage && opp.game) { n = PV.apply(this, n, info.src, { pl: opp.game }, info); if (n <= 0) return 0; }
    if (info && info.damage && info.src) info.src.dealtKey = this.dmgKey();   // "a creature that dealt damage this turn": to a player counts too
    if (info && info.damage && !info.noMod) n = this.modDamage(n, info.src, { combat: !!info.combat, to: opp });
    if (info && info.damage && opp.game) { n = PV.floor(opp.game, n); if (n <= 0) return 0; }   // Worship: "…reduces it to 1 instead"
    if (info && info.damage) this.noteDealt(info.src, null, opp.game || opp, n, !!info.combat, info.step);
    if (info && info.damage && n > 0) hurt(opp.game ? opp.game.you : opp, this.dmgKey(), n);   // "was dealt damage this turn" (bloodthirst)
    if (info && info.damage && n > 0 && !info.combat) { const r = opp.game ? opp.game.you : opp, k = this.dmgKey(); if (r.ncHurtKey !== k) { r.ncHurtKey = k; r.ncHurtN = 0; } r.ncHurtN += n; }   // T6: noncombat, this turn (Chandra's Incinerator)
    // The life it costs them (119.3, 120.3a): their life total can't change / they can't lose life, and loss replacements
    // (Bloodletter of Aclazotz: "they lose twice that much life instead"), are the losing player's (Game#lossFor).
    // The hit itself is said before what it causes (life lost, lifelink, the player going out): the live table's op order.
    if (info && info.combat && n > 0 && this.onCombatHit) this.onCombatHit(opp, n, info);
    let lost = n;
    if (info && info.infect) { if (!(opp.game && opp.game.playerCounterBan())) { opp.poison += n; this.emit('player_counter', { player: opp.game, kind: 'poison', amount: n, by: this, controller: 'you' }); } }   // (T175: the infect source's controller puts them: All Will Be One)
    else {
      lost = opp.game ? (info && info.damage && opp.game.dmgNoLoss() ? 0 : opp.game.lossFor(n)) : this.goldfishLoss(n);   // (T215: Archon of Coronation)
      if (lost > 0) { opp.life -= lost; this.oppLossTurn += lost; opp.lostTurn = (opp.lostKey === this.turnKey ? opp.lostTurn : 0) + lost; opp.lostKey = this.turnKey; }
    }
    // Speed: once each of your turns an opponent loses life, it goes up by one, to at most 4 ("max speed").
    if (!(info && info.infect) && lost > 0 && this.speed && this.speed < 4 && this.speedKey !== this.turnKey && (!this.table || this.table.active === this)) { this.speed++; this.speedKey = this.turnKey; this.dirty(); this.note(`    your speed is ${this.speed}`); }
    // 903.10a: 21 combat damage from the SAME commander; cmdDmg is the most any one of them has dealt
    if (info && info.commander) { const by = opp.cmdBy || (opp.cmdBy = new Map()), k = (info.src && (info.src.ownerCard ? info.src.ownerCard.card : info.src)) || 'cmd'; by.set(k, (by.get(k) || 0) + n); opp.cmdDmg = Math.max(...by.values()); }
    // Combat damage to the player with the initiative takes it.
    if (info && info.combat && this.table && opp.game && this.table.initiative === opp.game && !this.over) effects.takeInitiative(this, { src: info.src });
    // Combat damage to the monarch takes the crown (724.2).
    if (info && info.combat && opp.game && opp.game.you.monarch && !this.you.monarch && !this.over) this.becomeMonarch();
    this.turnDamage += n;
    // "Whenever <a player> loses life": the losing player's event (forwarded to the other seats as an opponent's: Table#forward);
    // a goldfish opponent has no seat of its own, so its loss is heard here
    if (!(info && info.infect) && lost > 0) { if (opp.game) opp.game.emit('lifeloss', { amount: lost, nth: opp.game.lifeNth('loss'), lifeBatch: this.lifeBatch() }); else this.emit('lifeloss', { controller: 'opp', amount: lost, opp, nth: 1, lifeBatch: this.lifeBatch() }); }
    if (info && info.damage && kw.has('lifelink') && n > 0) (info.src && info.src.home && info.src.home.you ? info.src.home : this).linkGain(info.src, n, info.step);
    this.checkOpp(opp);
    return n;
  }
  checkOpp(opp) {
    // 704.5a / 704.5c: a player at a table with 0 or less life, or ten poison counters, loses at the next state-based check
    // (Table#collect / _settle), not in the middle of a spell or ability; a goldfish opponent is out at once
    const atTable = !!(this.table && opp.game);
    if (!opp.dead && ((!atTable && (opp.life <= 0 || opp.poison >= 10)) || opp.cmdDmg >= 21 || opp.library < 0)) { if (!this.table) this.note(`opponent ${opp.i + 1} is eliminated`); opp.dead = true; }
    if (!this.livingOpps().length) this.win('all opponents eliminated');
  }
  loseLifeOpp(opp, n) { return this.damageOpp(opp, n, null); }
  /** "Your life total can't change" (lifeFrozen) or "can't lose life this turn" (Table lossBans: Courageous Resolve, Everybody Lives!). */
  noLoss() { return this.lifeFrozen() || !!(this.table && (this.table.lossBans || []).some(b => b.turn === this.table.turnId() && b.seats.has(this.seat))); }
  /** T215: "As long as <cond>, damage doesn't cause you to lose life" on a permanent this player controls (Archon of Coronation). */
  dmgNoLoss() {
    for (const o of this.bf) { if (o.neutered || o.phasedOut || o.faceDown || o.home && o.home !== this) continue;
      for (const a of o.def.abilities || []) { if (a.kind !== 'static') continue; for (const e of a.effects || []) { if (!e || e.op !== 'restriction') continue; const rd = RS.of(e, a, 'static');
        if (rd && rd.form === 'dmg_no_loss' && F.condition(this, { text: rd.when }, { src: o, obj: o }) === true) return o; } } }
    return null;
  }
  /** Can't gain life: a lock (Erebos, Sulfuric … no: Sulfuric is a replacement), "can't gain life this turn" (Table lifeBans). */
  noGain() { return this.lifeFrozen() || !!(this.table && (this.table.locked(this, 'no_lifegain') || (this.table.lifeBans || []).some(b => (b.turn === this.table.turnId() || b.turn === 'game') && b.seats.has(this.seat)))); }
  /**
   * The life replacements (616) that apply when this player would gain (`on` 'gain') or lose ('loss') life: every seat's
   * permanents' read mods (read/gain_life.js): "you" (its controller is this player), "an opponent", "a player"; only during
   * its controller's turn (yourTurn); only while its controller has N or less life (lifeAtMost).
   */
  lifeMods(on) {
    const seats = this.table ? this.table.games.filter(h => !h.eliminated) : [this], out = [];
    for (const h of seats) for (const o of h.bf) {
      if (o.neutered || o.phasedOut || o.faceDown) continue;
      for (const m of RL.mods(o.def)) {
        if (m.on !== on || (m.whose === 'you' && h !== this) || (m.whose === 'opps' && h === this)) continue;
        if (m.yourTurn && h.table && h.table.active !== h) continue;
        if (m.lifeAtMost != null && !(h.you.life <= m.lifeAtMost)) continue;
        out.push({ m, src: o });
      }
    }
    return out;
  }
  /**
   * What a gain or loss of n becomes after the replacements (616.1: the affected player chooses the order, each applies
   * once; once a gain became a loss (Tainted Remedy) only loss replacements apply). Returns { on, n }.
   */
  lifeAfter(on, n) {
    if (!(n > 0)) return { on, n };
    const finals = [], step = (st, used, path) => {
      const can = st.n > 0 ? this.lifeMods(st.on).filter(x => !used.has(x.src)) : [];
      if (!can.length || path.length > 6) { finals.push({ on: st.on, n: st.n, path }); return; }
      for (const x of can) {
        const m = x.m, ns = { on: st.on, n: st.n };
        if (m.twice) ns.n *= 2; else if (m.plus) ns.n += m.plus; else if (m.none) ns.n = 0; else if (m.lose) ns.on = 'loss';
        step(ns, new Set([...used, x.src]), path.concat(x.src.def.name));
      }
    };
    step({ on, n }, new Set(), []);
    const dist = []; for (const f of finals) if (!dist.some(d => d.on === f.on && d.n === f.n)) dist.push(f);
    if (dist.length === 1) return dist[0];
    // AI: the order best for its life total; the person is asked (human.js chooseLifeOrder)
    const val = f => (f.on === 'gain' ? f.n : -f.n);
    const best = dist.slice().sort((a, b) => val(b) - val(a))[0];
    const pick = this.pilot.chooseLifeOrder ? this.pilot.chooseLifeOrder(this, dist, best) : best;
    return dist.includes(pick) ? pick : best;
  }
  /** The life this player loses when an effect or damage would make them lose n (0 when it can't change). */
  lossFor(n, info) { if (!(n > 0) || this.noLoss()) return 0; return info && info.pay ? n : this.lifeAfter('loss', n).n; }
  /** A goldfish opponent (no seat): only this seat's own "an opponent would lose life" replacements can reach it. */
  goldfishLoss(n) { let k = n; for (const x of this.lifeMods('loss')) if (x.m.whose !== 'you' && x.m.twice) k *= 2; return this.lifeMods('loss').length ? k : n; }
  /**
   * This player gains n life (119.3): nothing while it can't (119.7-119.8), then the replacements (lifeAfter): a gain turned
   * into a loss is lost instead. One "gains life" event per call (119.10: per source and per event). Returns the life gained.
   */
  /**
   * Lifelink (702.15b): damage dealt by a source with lifelink makes its controller (this player) gain that much life. All of
   * one source's damage in one damage event (a combat damage step, one spell's damage: Game#dmgBatch) is ONE life gain
   * (one "whenever you gain life" trigger); `step` names the combat damage step ('first' / 'regular').
   */
  linkGain(src, n, step) {
    if (!(n > 0)) return 0;
    const T = this.table || this;
    if (!T.dmgOpen) return this.gainLife(n);
    const m = T.linkOpen || (T.linkOpen = new Map()), k = src || this;
    let byStep = m.get(k); if (!byStep) m.set(k, byStep = new Map());
    const key = this.seat + '|' + (step || '');
    const e = byStep.get(key); if (e) e.n += n; else byStep.set(key, { h: this, n });
    return n;
  }
  gainLife(n) {
    if (!(n > 0) || this.noGain()) return 0;
    const r = this.lifeAfter('gain', n);
    if (r.on === 'loss') { if (r.n > 0) this.note(`    ${this.name} loses ${r.n} life instead`); this.loseLife(r.n, { replaced: true }); return 0; }
    n = r.n;
    if (n > 0) { this.you.life += n; this.lifeGainTurn = (this.lifeGainTurn || 0) + n; this.emit('lifegain', { amount: n, nth: this.lifeNth('gain') }); }
    return n;
  }
  /**
   * This player loses n life (119.3), or pays it (`info.pay`, 119.4: the caller checked it has that much). At a table a life
   * total of 0 or less loses the game at the next state-based check (704.5a: Table#collect / _settle). Returns the life lost.
   */
  loseLife(n, info) {
    if (!(n > 0)) return 0;
    const k = info && info.replaced ? (this.noLoss() ? 0 : this.lifeAfter('loss', n).n) : this.lossFor(n, info);
    if (!(k > 0)) return 0;
    this.markLoss(k); this.you.life -= k; this.emit('lifeloss', { amount: k, paid: !!(info && info.pay), nth: this.lifeNth('loss'), lifeBatch: info && info.pay ? null : this.lifeBatch() });
    if (!this.table && this.you.life <= 0) this.lose('life total reached 0');
    return k;
  }
  win(reason) { if (this.table) return this.table.declare(this, reason); if (this.over) return; this.over = true; this.won = true; this.winTurn = this.turn; this.winReason = reason; this.note(`WIN — ${reason}`); }
  lose(reason) { if (this.table) return this.table.eliminate(this, reason); if (this.over) return; if (!/conced/i.test(String(reason || '')) && this.bf.some(o => !o.neutered && require('./read/cant_lose').statics(o.def).some(x => x.rd.who === 'you' || x.rd.who === 'all'))) return; this.over = true; this.won = false; this.winReason = reason; this.note(`LOSS — ${reason}`); }

  sba() {
    // Damage being dealt (Game#dmgBatch): its triggers trigger first, the state-based actions follow as the batch closes.
    { const T = this.table || this; if (T.dmgOpen || T.resolveOpen) { T.sbaWanted = true; return; } }   // 704.3: none while a spell or ability resolves (Table#run)
    for (let guard = 0; guard < 50; guard++) if (!this.sbaPass() && !this.controlEnds()) break;
    if (this.dungeon) require('./dungeons').check(this);   // P26f: a dungeon on its bottommost room is completed (704.5t)
    if (this.phased && this.phased.length) this.phaseInLeft();   // P26f: "until <source> leaves the battlefield" phasing ends
    this.stateTriggers();
  }
  /**
   * State-triggered abilities (603.8, state-triggers.js): each triggers as soon as its state holds, and not again while it is
   * waiting to go on the stack or is on the stack (it may trigger again once it has resolved or left the stack).
   */
  stateTriggers() {
    if (this.over || this.eliminated) return;
    this.attachCheck();
    this.counterCheck();
    const c = this._refresh();
    for (const src of c.trig) {
      if (src.zone !== 'battlefield' || src.phasedOut) continue;
      for (const rec of src.def.triggers) {
        if (!rec.a.trigger || !this.active(src, rec)) continue;
        if (rec.a.trigger.event !== 'state_trigger' && !(TCTR.EVENTS.has(rec.a.trigger.event) && !rec.keyword && TCTR.read(rec, src.def).form === 'state') && !(rec.a.trigger.event === 'token_created' && !rec.keyword && P31F.token_created.read(rec, src.def).form === 'state')) continue;   // T73: Endrek Sahr   // T8: Dark Depths, Darksteel Reactor
        const st = ST.read(rec, src.def);
        if (!st) continue;
        if (this.queue.some(q => q.src === src && q.rec === rec) || (this.table && this.table.stack.some(it => it.q && it.q.src === src && it.q.rec === rec))) continue;
        if (st(this, src)) this.queue.push({ src, rec, evt: { obj: src, controller: 'you', event: 'state_trigger' } });
      }
      this.unattachCheck(src);
    }
  }
  /** T227: an Aura or Equipment whose host is not the one it was last seen on (o.attSeen) became attached to it (an Aura entering
   *  attached too): becomes_attached on the host's controller, evt.obj the host, evt.att the attachment (evt.attBy its controller) (read/trigger_becomes_attached.js). */
  attachCheck() {
    for (const o of this.bf.slice()) {
      const now = o.attachedTo || null;
      if (o.attSeen === now) continue;
      o.attSeen = now;
      if (!now || !now.def || now.zone !== 'battlefield' || !(o.def.isAura || o.def.isEquipment)) continue;
      // T326: "As this Equipment becomes attached to a creature, choose a color" (Sanctuary Blade; read/replacement.js attachChoose):
      // its controller chooses now; "the last chosen color" is this one (o.chosenColor, the static's protection reads it)
      if (o.def.rdReps && o.def.rdReps.attachChoose === 'colour' && !o.neutered && this.isCreature(now) && this.pilot.chooseColor) { const c = this.pilot.chooseColor(this, o, { choice: 'protection' }); if (c) { o.chosenColor = c; this.note(`    ${o.def.name}: chooses ${({ W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' })[c] || c}`); this.dirty(); } }
      const hg = now.home || this; hg.emit('becomes_attached', { obj: now, att: o, attBy: this, controller: 'you' });   // on the host's controller (its own triggers hear it as theirs)
    }
  }
  /** T227: counters gone from a permanent or an exiled card since the last check on that same object (o.ctrSeen; a zone change
   *  makes a new object, 400.7, and starts over): counter_removed once per kind, evt.amount (read/trigger_counter_removed.js). */
  counterCheck() {
    for (const zone of [this.bf, this.you.exile]) for (const o of zone.slice()) {
      const c = o.counters || null, at = o.moves + ':' + o.zone;
      if (!c && !o.ctrSeen) continue;
      const seen = o.ctrSeenAt === at ? o.ctrSeen : null;
      o.ctrSeen = c ? Object.assign({}, c) : null; o.ctrSeenAt = at;
      if (!seen) continue;
      for (const k of Object.keys(seen)) { const n = (seen[k] || 0) - ((c && c[k]) || 0); if (n > 0) this.emit('counter_removed', { obj: o, kind: k, amount: n, controller: 'you' }); }
    }
  }
  /** T175: "Whenever this Equipment becomes unattached from a permanent" (read/trigger_state_trigger.js form 'unattach'): the host
   *  it was last seen on (src.eqHost) is not the one it is on now; `left`: the Equipment is leaving the battlefield attached. */
  unattachRecs(src) { return (src.def.triggers || []).filter(rec => rec.a && rec.a.trigger && rec.a.trigger.event === 'state_trigger' && !rec.keyword && P31F.state_trigger.read(rec, src.def).form === 'unattach'); }
  unattachCheck(src, left) {
    if (!src.eqHost && !src.attachedTo) return;
    const now = left ? null : src.attachedTo || null, was = src.eqHost || (left ? src.attachedTo : null) || null;
    src.eqHost = now;
    if (!was || was === now) return;
    const recs = this.unattachRecs(src);
    for (const rec of recs) if (!(rec.a.trigger.rdState.creature && !(was.home || this).isCreature(was))) this.queue.push({ src, rec, evt: { obj: was, eq: src, controller: (was.home || this) === this ? 'you' : 'opp', event: 'unattached' } });
  }
  /**
   * One check of the state-based actions (704.3): everything it puts into a graveyard leaves at the same time, so each
   * sees the others leave (603.10a: Game#_emit looks back at the batch, `lookBack`). Returns whether anything changed.
   */
  // 903.9a: a commander that actually entered exile can be moved at the next state-based check.
  returnExiledCommander() { return true; }
  /** 903.9b: the commander would go to its owner's hand or library: the command zone instead? (the AI: yes; the person is asked, live/human.js) */
  commanderInstead(obj, to) { return true; }
  /**
   * Ascend on a permanent (702.131b-c): the moment you control ten or more permanents while you control a permanent with
   * ascend, you get the city's blessing for the rest of the game. Checked whenever the game checks its state.
   */
  ascendCheck() {
    if (!this.you.blessing && this.bf.filter(o => !o.phasedOut).length >= 10 && this.bf.some(o => !o.phasedOut && !o.neutered && RKW.kw(o.def, 'ascend'))) {   // K5: read/keyword.js; phased-out permanents don't count (702.26b)
      this.you.blessing = true; this.note(`    ${this.name} gets the city's blessing`);
    }
    return !!this.you.blessing;
  }
  /**
   * T10 storied: "If you control three or more artifacts, legendaries, and/or Sagas, you have an enduring story for the rest of
   * the game" (the keyword's own rule, like ascend): checked whenever the game checks its state, while you control a permanent
   * with storied. Phased-out permanents don't count (702.26b).
   */
  storyCheck() {
    if (!this.you.story && this.bf.some(o => !o.phasedOut && !o.neutered && RKW.kw(o.def, 'storied'))
      && this.bf.filter(o => !o.phasedOut && (o.def.types.has('artifact') || o.def.isLegendary || F.hasSub(this, o, 'saga'))).length >= 3) {
      this.you.story = true; this.note(`    ${this.name} has an enduring story`);
    }
    return !!this.you.story;
  }
  sbaPass() {
    // 704.5b: attempted to draw from an empty library since the last check
    if (this.drewEmpty && !this.over && !this.eliminated) { this.drewEmpty = false; this.lose('drew from an empty library'); return true; }
    this.ascendCheck(); this.storyCheck();
    for (const o of this.bf) if (o.pairedWith && (!RKW.pairedMate(o) || !this.isCreature(o) || !this.isCreature(o.pairedWith))) { const m = o.pairedWith; o.pairedWith = null; if (m && m.pairedWith === o) m.pairedWith = null; this.note(`    ${o.def.name} is no longer paired`); }   // K5: soulbond (702.95e)
    const T = this.table || this, own = !T.lookBack;
    if (own) T.lookBack = [];
    try {
      let changed = false;
      for (const o of this.you.exile.concat(this.you.graveyard).filter(o => o.commanderExileChoice)) {
        o.commanderExileChoice = false;
        if (this.returnExiledCommander(o)) { this.move(o, 'command'); changed = true; }
      }
      for (const o of this.bf.slice()) {
        if (!this.isCreature(o) || o.zone !== 'battlefield') continue;
        const ch = this.chars(o);
        const dt = o.deathtouched; if (dt) o.deathtouched = false;     // 704.5h: dealt deathtouch damage since the last check
        if (ch.toughness <= 0 && o.def.ptUnknown) { this.skip(o.def.frontName || o.def.name, 'power/toughness missing from the card data'); continue; }
        if (ch.toughness <= 0) {
          // Said before it moves, so a live table shows it reaching the battlefield and why it died (Spore Frog under
          // M.O.D.O.K.'s "creatures your opponents control get -1/-1"), not a card going from the stack to exile.
          if (this.opts.trace) {
            const all = this.table ? this.table.games.filter(h => !h.eliminated).flatMap(h => h.bf) : this.bf;
            const why = [...new Set(all.filter(x => x !== o && /\bget -\d+\/-\d+/i.test(x.def.text || '')).map(x => x.def.name))].slice(0, 3);
            this.note(`${o.def.name} dies: its toughness is ${ch.toughness}${why.length ? ' (' + why.join(', ') + ')' : ''}`);
          }
          this.move(o, 'graveyard'); changed = true;
        }
        else if ((o.damage >= ch.toughness || dt) && !ch.keywords.has('indestructible')) { if (!this.umbraSave(o, this.regenShield(o)) && !this.regenerate(o)) this.move(o, 'graveyard'); changed = true; }   // 704.5g/h: destroyed
      }
      // 704.5s / 714.4: a Saga with at least as many lore counters as its final chapter number, and no chapter ability of its own
      // that has triggered but not yet left the stack, is sacrificed (Urza's Saga: right after chapter III resolves).
      for (const o of this.bf.slice()) {
        if (o.zone !== 'battlefield' || !o.def.subtypes.includes('Saga') || o.neutered || o.blank) continue;
        const ch = o.def.triggers.filter(r => r.a.trigger && r.a.trigger.event === 'saga_chapter');
        if (!ch.length) continue;
        const last = Math.max(...ch.flatMap(r => chapterNums(r)));
        if (!Number.isFinite(last) || ((o.counters || {}).lore || 0) < last) continue;
        const pending = (this.table ? this.table.stack : []).some(it => it.ctx && it.ctx.sagaChapter === o) || this.queue.some(q => q.src === o && q.rec && q.rec.a && q.rec.a.trigger && q.rec.a.trigger.event === 'saga_chapter');
        if (pending) continue;
        this.note(`${o.def.name} is sacrificed (last chapter)`);
        this.sacrifice(o); changed = true;
      }
      // The other checks in one pass (one copy of the battlefield, not five).
      let seen = null;
      // "The 'legend rule' doesn't apply to permanents you control" (Mirror Box, Mirror Gallery's mine-only cousin).
      // P54k: rdr.noLegendRule = { all (every player's: Mirror Gallery), scope, sub }: what fits is exempt (704.5j).
      const lrs = []; for (const s of (this.table ? this.table.games : [this])) if (!s.eliminated) for (const x of s.bf) { const r = !x.neutered && !x.faceDown && RS.rdr(x.def).noLegendRule; if (r && (r.all || s === this)) lrs.push(r); }
      const lrFree = o => lrs.some(r => r.scope === 'permanents' || (r.scope === 'tokens' && o.isToken) || (r.scope === 'creatures' && this.isCreature(o)) || (r.scope === 'creature_tokens' && o.isToken && this.isCreature(o)) || (r.scope === 'sub' && F.hasSub(this, o, r.sub)));
      if (ROLES.anyMade() && ROLES.sba(this)) changed = true;
      if (BLANK.sync(this)) changed = true; if (LAY.settle(this)) changed = true;                         // "loses all abilities and is a 1/1 Frog" Auras and what they are on, kept in step      // 704.5y: only the newest Role a player controls stays on a permanent
      for (const o of this.bf.slice()) {
        if (o.zone !== 'battlefield') continue;
        const d = o.def;
        if (d.isLegendary && !(o.isToken && RS.notLegendTok(d)) && !(lrs.length && lrFree(o))) {   // (T215: "Aeve isn't legendary if it's a token")
          if (!seen) seen = new Map();
          if (seen.has(d.name)) {
            // the legend rule (704.5j): of all the legendary permanents with that name a player controls, that player keeps
            // one and the rest go to their owners' graveyards at the same time (five token copies of your commander: one
            // choice among the six, not five). A live pilot chooses; otherwise the one there first stays.
            const first = seen.get(d.name);
            if (first.zone !== 'battlefield') { seen.set(d.name, o); continue; }
            const all = this.bf.filter(x => x.zone === 'battlefield' && x.def.isLegendary && !(x.isToken && RS.notLegendTok(x.def)) && x.def.name === d.name && !(lrs.length && lrFree(x)));
            if (first === o || all.length < 2) { seen.set(d.name, o); continue; }   // the one already kept, met again: nothing to choose
            const keep = (this.pilot.chooseLegend ? this.pilot.chooseLegend(this, all) : null) || first;
            changed = true;
            this.note(`    the legend rule: ${this.name} keeps one ${d.name}${all.length > 2 ? ' of ' + all.length : ''}`);
            for (const x of all) if (x !== keep && x.zone === 'battlefield') this.move(x, 'graveyard');
            seen.set(d.name, keep);
            if (keep !== o) continue;
          } else seen.set(d.name, o);
        }
        if (o.enchantsPlayer && o.enchantsPlayer !== this && o.enchantsPlayer.eliminated) { this.move(o, 'graveyard'); changed = true; continue; }
        // Bestow (702.103f): attached to nothing, or to something that is no longer a creature, it is unattached and
        // stops being bestowed — an enchantment creature again, still on the battlefield (not put into a graveyard).
        if (d.bestowed) { const h = o.attachedTo, hh = h && (h.home || this); if (!h || h.zone !== 'battlefield' || !hh.isCreature(h)) { o.attachedTo = null; o.def = d.formBase; this.note(`    ${d.name} is no longer attached: it is a creature again (bestow)`); this.dirty(); changed = true; continue; } }
        // 704.5m: an Aura whose host has left goes to the graveyard, whatever its enchant line (T109: Animate Dead, once on a creature, too). (An Aura put onto the battlefield without being cast
        // is not attached to anything here — 303.4f is not modelled — and stays, inert, as before.)
        if (d.isAura && (o.attachedTo ? o.attachedTo.zone !== 'battlefield' : !!o.lastHost) && (d.auraNeedsHost || (!o.attachedTo && !!o.lastHost)) && !(o.pacifies && o.pacifies.zone === 'battlefield') && !(o.goads && o.goads.zone === 'battlefield') && !o.enchantsPlayer && !(o.enchantsCard && !o.lastHost)) { this.move(o, 'graveyard'); changed = true; continue; }
        if (o.pacifies && o.pacifies.zone !== 'battlefield') { this.move(o, 'graveyard'); changed = true; continue; }
        // 704.5m: an Aura attached to an object its enchant line no longer allows (a creature that stopped being one, a
        // creature "you control" now someone else's, an "Enchant tapped creature" whose creature untapped …) goes to its
        // owner's graveyard. Read from rdKw.enchant (read/keyword.js).
        if (d.isAura && !d.bestowed && !o.enchantsPlayer && !o.enchantsCard) {
          const host = o.attachedTo || (o.pacifies && !o.pacifies.notCreature ? o.pacifies : null) || o.goads;
          if (host && host.zone === 'battlefield' && !host.kind && (RKW.enchantFits(this, o, host) === false || require('./read/attach').cantEnchant(this, o, host))) {
            this.note(`    ${d.name} is put into its owner's graveyard: ${host.def.name} is no longer something it can enchant (704.5m)`); this.move(o, 'graveyard'); changed = true; continue;
          }
        }
        // 704.5n: an Equipment attached to something that is not a creature (or no longer there) becomes unattached; it stays
        // on the battlefield.
        if (d.isEquipment && !d.isCreature && o.attachedTo && !o.attachedTo.kind) {
          const host = o.attachedTo;
          if (host.zone !== 'battlefield' || !(host.home || this).isCreature(host) || require('./read/attach').cantEquip(host) || !require('./read/attach').attachOnlyOk(this, o, host)) {   // (T215: O-Naginata's power 3 or greater, 301.5c)
            o.attachedTo = null; if (host.zone === 'battlefield') this.note(`    ${d.name} becomes unattached: ${host.def.name} ${require('./read/attach').cantEquip(host) ? "can't be equipped" : !require('./read/attach').attachOnlyOk(this, o, host) ? "is not a creature it can be attached to" : 'is not a creature'} (704.5n)`); this.dirty(); changed = true;
          }
        }
        // 702.16c/d, 704.5m/n: an Aura or Equipment attached to a permanent with protection from one of its qualities —
        // an Aura is put into its owner's graveyard, an Equipment becomes unattached. Protection that says "this effect
        // doesn't remove …" (Flickering Ward) is left out of the check (protTexts keepers).
        if ((d.isAura || d.isEquipment) && !d.bestowed && o.attachedTo && o.attachedTo.zone === 'battlefield' && !o.attachedTo.kind) {
          const host = o.attachedTo, hh = host.home || this;
          if (require('./table').protectedFrom(hh, host, o, { keepersOut: true })) {
            if (d.isAura) { this.note(`    ${d.name} falls off ${host.def.name} (protection)`); this.move(o, 'graveyard'); changed = true; continue; }
            o.attachedTo = null; this.note(`    ${d.name} becomes unattached from ${host.def.name} (protection)`); this.dirty(); changed = true;
          }
        }
        // 704.5q: +1/+1 and -1/-1 counters on the same permanent: N of each are removed, N the smaller number.
        { const c = o.counters; if (c && c['+1/+1'] > 0 && c['-1/-1'] > 0) { const k = Math.min(c['+1/+1'], c['-1/-1']); c['+1/+1'] -= k; c['-1/-1'] -= k; this.dirty(); changed = true; } }
        // T106 (310.11b): a Siege has "When the last defense counter is removed from this permanent, exile it, then you may cast
        // it transformed without paying its mana cost"; while that trigger waits it is not put into the graveyard (310.7).
        // T113 (704.5w/x): a battle not being attacked whose protector is gone, or a Siege protected by its own controller, gets a new
        // protector chosen by its controller (an opponent for a Siege); with none to choose it is put into its owner's graveyard.
        if (d.types.has('battle') && !o.siegeDefeated && this.table && !this.battleAttacked(o) && (!o.protector || o.protector.eliminated || !this.livingOpps().some(p => p.game === o.protector))) {
          o.protector = null; this.chooseProtectorFor(o);
          if (!o.protector) { this.note(`    ${d.name} has no protector (704.5w)`); this.move(o, 'graveyard'); changed = true; continue; }
        }
        if (d.types.has('battle') && o.counters && o.counters.defense != null && o.counters.defense <= 0 && !o.siegeDefeated && d.backDef && F.hasSub(this, o, 'siege')) { o.siegeDefeated = true; this.siegeTrigger(o); continue; }
        if (d.types.has('battle') && o.counters && o.counters.defense != null && o.counters.defense <= 0 && !o.siegeDefeated) { this.note(`    ${d.name} has no defense counters left`); this.move(o, 'graveyard'); changed = true; continue; }   // 704.5v
        if (d.isPlaneswalker && o.counters && o.counters.loyalty != null && o.counters.loyalty <= 0) { this.note(`    ${d.name} has no loyalty left`); this.move(o, 'graveyard'); changed = true; }
      }
      return changed;
    } finally { if (own) T.lookBack = null; }
  }

  // ── events & triggers ─────────────────────────────────────────────────────
  /** "Whenever a Dwarf you control becomes tapped" (Magda): only worth emitting when such a trigger is in play. */
  tappedNow(list, extra) {
    { const k = this.table ? this.table.turnId() : this.turnKey; for (const o of [].concat(list)) if (o && o.tapped) { if (o.tapT !== k) { o.tapT = k; o.tapN = 0; } o.tapN++; } }   // T223: each permanent's taps this turn (read/branch.js first_tap)
    if (!this.listens('becomes_tapped')) return;
    for (const o of [].concat(list)) if (o && o.zone === 'battlefield' && o.tapped) this.emit('becomes_tapped', Object.assign({ obj: o, controller: 'you' }, extra || {}));   // (T23: extra.declared, tapped as it is declared an attacker)
  }
  /**
   * Join forces (Minds Aglow, Collective Voyage, Alliance of Arms, Shared Trauma): starting with the spell's controller and in
   * turn order, each player may pay any amount of mana (pilot.chooseJoinForces; the person is asked how much). Paid once
   * per resolution (ctx.joinForces); returns the total.
   */
  joinForces(ctx) {
    if (ctx.joinForces != null) return ctx.joinForces;
    if (ctx.announcing) return 0;
    let total = 0;
    for (const h of this.table ? this.table.orderFrom(this) : [this]) {
      if (h.eliminated) continue;
      const max = h.available();
      const want = Math.max(0, Math.min(max, (h.pilot.chooseJoinForces ? h.pilot.chooseJoinForces(h, ctx.src, max, this) : (h === this ? max : 0)) | 0));
      if (!want) { this.note(`    ${h.name} pays no mana`); continue; }
      const plan = planPayment({ generic: want, pips: [] }, h.you.pool, h.sourcesFor(null));
      if (!plan) continue;
      h.pay(plan); h.you.pool = plan.poolAfter;
      total += want; this.note(`    ${h.name} pays {${want}}`);
    }
    // kept on the resolution's own ctx: a per-player ctx (Object.create(ctx), effects.js millOp / each_player loops) sees it
    // through its prototype, so the next player's X is not asked again (Shared Trauma milled only the caster)
    let root = ctx; for (let p = Object.getPrototypeOf(root); p && p !== Object.prototype; p = Object.getPrototypeOf(root)) root = p;
    root.joinForces = total;
    return (ctx.joinForces = total);
  }
  /**
   * "Whenever this creature becomes untapped" (inspired, Mesmeric Orb): each permanent that was just untapped, from its
   * controller's seat (every seat hears it). Every untap goes through here: the untap step, the untap op, "untap during each
   * other player's untap step".
   */
  /**
   * A shield counter (122.1c): "If this permanent would be destroyed as the result of an effect, instead remove a shield
   * counter from it" / "If damage would be dealt to this permanent, prevent that damage and remove a shield counter from it."
   * True when one was removed (the event did not happen).
   */
  shieldCounter(o, why) {
    if (!o || !o.counters || !(o.counters.shield > 0)) return false;
    o.counters.shield--; (o.home || this).dirty();
    this.note(`    ${o.def.name}: a shield counter is removed instead${why === 'damage' ? ' (the damage is prevented)' : ' (not destroyed)'}`);
    return true;
  }
  untappedNow(list, extra) {
    // A stun counter (122.1d): "If a permanent with a stun counter on it would become untapped, instead remove a stun counter
    // from it." Every untap calls this right after untapping, so the permanent stays tapped and nothing triggers.
    list = [].concat(list).filter(o => {
      if (!o || o.zone !== 'battlefield' || o.tapped || !o.counters || !(o.counters.stun > 0)) return true;
      // T33: "Stun counters can't be removed from permanents your opponents control" (Fear of Sleep Paralysis, def.rdr.stunStays):
      // the counter stays and so does the tap (the card's reminder: "They won't untap if they have stun counters").
      const ctl = o.home || this, T = this.table, keep = T && T.games.some(h => h !== ctl && !h.eliminated && h.bf.some(x => !x.neutered && !x.faceDown && RS.rdr(x.def).stunStays));
      o.tapped = true; if (!keep) o.counters.stun--; ctl.dirty(); this.note(`    ${o.def.name} stays tapped: ${keep ? 'its stun counter can\'t be removed' : 'a stun counter is removed'}`);
      return false;
    });
    if (!this.listens('becomes_untapped')) return;
    for (const o of [].concat(list)) if (o && o.zone === 'battlefield' && !o.tapped) (o.home && o.home.you ? o.home : this).emit('becomes_untapped', Object.assign({ obj: o, controller: 'you' }, extra || {}));
  }
  /** What entered and what died under your control during the current turn (whoever's turn it is). */
  turnLog(kind) { const k = this.table ? this.table.turnId() : this.turnKey; if (!this._tl || this._tl.k !== k) this._tl = { k, died: [], entered: [], perm: [], leftGy: [], gyPerm: [], gyBf: [], gyNotBf: [], discarded: [], sac: [], left: [], p11put: [] }; return this._tl[kind]; }
  /** Does any trigger at the table wait for this event? (Cheap gate for events most games never use.) */
  listens(ev) {
    // From the decks' cards, once a game (tokens and granted triggers aside: none use these events).
    for (const h of this.table ? this.table.games : [this]) {
      if (h.eliminated) continue;
      if (!h._evs) { const y = h.you; h._evs = new Set(); for (const x of [].concat(y.library, y.hand, y.battlefield, y.command, y.graveyard, y.exile, this.table ? this.table.stack.filter(it => it.obj && it.obj.def && (it.obj.home || it.g) === h).map(it => it.obj) : [], this.casting && this.casting.obj && this === h ? [this.casting.obj] : [])) for (const d of [x.frontDef || x.def, (x.frontDef || x.def).backDef]) if (d) { for (const r of d.triggers) if (r.a.trigger) h._evs.add(r.a.trigger.event); for (const r of d.statics) for (const e of (r.a && r.a.effects) || []) if (e.op === 'grant_ability' && e.rd && e.rd.st && e.rd.st.event) h._evs.add(e.rd.st.event); } }   // (P24b: a standing granted trigger's event too) a back face too (disturb: Brinebound Gift)
      if (h._evs.has(ev)) return true;
      // T216: a token's own trigger (Wildfire Awakener's Elementals: "Whenever this token becomes tapped, …"): the tokens on the
      // battlefield now (not cached: tokens come and go)
      if (h.bf.some(o => o.isToken && o.def && (o.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === ev))) return true;
      // T265: a delayed trigger kept as an emblem ("until your next turn, whenever a creature becomes tapped, destroy it": Don't Move)
      if ((h.emblems || []).some(em => em.obj && em.obj.def && (em.obj.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === ev))) return true;
    }
    return false;
  }
  /**
   * A delayed triggered ability (rule 603.7): "at the beginning of the next end step, …", "when that creature dies this
   * turn, …", dash, unearth, rebound. When its moment comes (`runAt`, the "dies" event) it is queued like any trigger: at a
   * table it goes on the stack with its source, its targets chosen then (effects.announce), players may respond and an
   * ability-counter can counter it; it fizzles if its targets are gone. `body`: { effects, carry (what the effect that made it
   * knew: ctx.last, the cards exiled …), evt } or { run(ctx) } for an engine-made one.
   */
  /** T106: a defeated Siege's intrinsic trigger (310.11b): exile it, then its controller may cast it transformed for free. */
  siegeTrigger(o) {
    this.note(`    ${o.def.name} has no defense counters left (defeated)`);
    this.queueDelayed(o, 'When the last defense counter is removed from this permanent, exile it, then you may cast it transformed without paying its mana cost.', { run: () => {
      o.siegeDefeated = false;
      if (o.zone !== 'battlefield') return;
      if (!(o.counters && o.counters.defense > 0)) {} else return;     // defense counters put back on it before it resolved: nothing (it was not exiled)
      this.move(o, 'exile');
      if (o.zone !== 'exile' || !o.def.backDef) return;
      const front = o.def; o.def = front.backDef;
      let info = null; try { info = this.castable(o, 'free'); } finally { o.def = front; }
      if (!info) { this.skip(front.name, 'a defeated Siege: its back face could not be cast'); return; }
      if (this.pilot.chooseMay && !this.pilot.chooseMay(this, { src: o }, `cast ${front.backDef.name} (${front.name} transformed) without paying its mana cost`)) return;
      info.transformed = true; this.cast(o, info);
    } });
  }
  queueDelayed(src, text, body) {
    const rec = { a: { kind: 'triggered', trigger: { event: 'delayed' }, effects: body.effects || [], text: text || 'delayed trigger' }, idx: 'delayed', granted: true, delayed: true };
    if (body.run) rec.run = (g, ctx) => body.run(ctx);
    this.queue.push({ src, rec, evt: Object.assign({}, body.evt || {}), carry: body.carry || null });
  }
  /**
   * Delayed triggers "whenever … this turn / this combat" (603.7c) that the card's data files as trigger records of their own
   * right after the ability (or, on a spell, anywhere in the spell) that makes them: armed as that ability or spell resolves,
   * for the rest of the turn (or of this combat), about the objects it named when the words say "that creature" / "those
   * creatures" (its targets, else what it acted on). Kept in g.untilEotWhen with { kind, turn, combat } (Subira's entries have
   * no kind). The next-upkeep / next-end-step delayed triggers can use the same list later ({ kind, until }).
   */
  armLater(src, rec, ctx, phase) {
    if (!src || !src.def || !src.def.triggers) return;
    const trs = src.def.triggers, i0 = rec ? (trs.indexOf(rec) >= 0 ? trs.indexOf(rec) : trs.findIndex(r => r.idx === rec.idx && r.a && rec.a && r.a.text === rec.a.text)) + 1 : 0;
    if (rec && i0 <= 0) return;
    const T = this.table, now = T ? T.turnId() : this.turnKey, ag = (T && T.active) || this;
    for (let i = i0; i < trs.length; i++) {
      const r = trs[i], ev = r.a && r.a.trigger && r.a.trigger.event;
      let kind = null, later = null, bound = false;
      // P31h: "at the beginning of your next upkeep / the next end step" (603.7): made as the ability resolves, after its effects
      const rdN = STEP[ev] && !r.keyword ? STEP[ev].read(r, src.def) : null;
      if (rdN && rdN.delayed && !rdN.unread) { if (phase !== 'pre') this.armStep(src, r, rdN, ctx); continue; }
      if (DMG_EVENTS.has(ev)) { const sp = DE.spec(r, src.def); if (sp && sp.later) { kind = 'dmg'; later = sp.later; bound = !!sp.bound; } }
      else if (TLV.EVENTS.has(ev) && !r.keyword) { const rd = TLV.read(r, src.def); if (rd && rd.later) { kind = 'leave'; later = rd.later; } }
      if (!kind) { if (rec) break; continue; }
      // 'pre' (before the ability's effects): the unbound ones, so what the ability itself kills is seen (Massacre Girl);
      // 'post': the bound ones, once the ability has named its creatures
      if (phase && (phase === 'pre') === bound) continue;
      let objs = null;
      if (bound) {
        objs = new Map();
        const add = o => { if (o && o.def && !o.kind && o.zone === 'battlefield') objs.set(o, o.moves || 0); };
        if (ctx && ctx.picked) for (const v of ctx.picked.values()) for (const o of [].concat(v || [])) add(o);
        if (!objs.size && ctx) for (const o of [].concat(ctx.last || [])) add(o);
        if (!objs.size && ctx && ctx.evt && ctx.evt.attackers) for (const o of ctx.evt.attackers) add(o);
        if (!objs.size) continue;
      }
      (this.untilEotWhen = this.untilEotWhen || []).push({ kind, turn: now, combat: later === 'combat' ? (ag.combatsBegun || 0) : null, src, rec: r, bound: objs, carry: ctx && src.def && !src.def.isPermanent ? { get exiled() { return (ctx.exiled || []).slice(); } } : null });   // T178: what the spell exiled, read as the trigger resolves (armed before the spell's effects: "copy the exiled card", Surge to Victory)
      this.note(`    until end of ${later}: ${String(r.a.text || '').slice(0, 90)}`);
    }
  }
  /**
   * P31h: a delayed step trigger (603.7a) "at the beginning of your next upkeep" (this player's own next upkeep) / "of the next
   * end step" (whoever's comes first), made now by its source's spell or ability (read/trigger_phase.js rd.delayed). It goes on
   * the stack then with what the making ability knew (ctx.last: Firecat Blitz's tokens). An effect that is itself a delayed
   * one (its reading's form 'later': "exile them at the beginning of the next end step") is made by running it now.
   */
  armStep(src, r, rd, ctx) {
    const effs = r.a.effects || [];
    if (effs.length && effs.every(e => e && e.rd && e.rd.form === 'later')) { effects.run(this, effs, Object.assign({}, ctx, { rec: r, abilityText: r.a.text })); return; }
    const carry = effects.carryOf ? effects.carryOf(ctx) : null, text = r.a.text, g = this;
    const f = () => { if (!g.eliminated && !g.over) g.queueDelayed(src, text, { effects: effs, carry }); };   // runAt calls it; queueDelayed puts the trigger on the stack
    if (r.a.trigger.event === 'end_step') (rd.delayed.whose === 'you' ? this : ((this.table && this.table.active) || this)).endStep.push(f);
    else if (rd.delayed.whose === 'you') (this.atUpkeep = this.atUpkeep || []).push(f);
    else (this.table ? this.table.nextUpkeep : (this.atUpkeep = this.atUpkeep || [])).push(f);
    this.note(`    delayed trigger: ${String(text || '').slice(0, 90)}`);
  }
  /** The armed delayed triggers of a kind still alive (this turn; this combat). */
  laterTrigs(kind) {
    if (!this.untilEotWhen || !this.untilEotWhen.length) return [];
    const T = this.table, now = T ? T.turnId() : this.turnKey, ag = (T && T.active) || this;
    this.untilEotWhen = this.untilEotWhen.filter(d => d.turn === now);
    return this.untilEotWhen.filter(d => d.kind === kind && (d.combat == null || (d.combat === (ag.combatsBegun || 0) && !!ag.combat)));
  }
  /** Mark an end-step / upkeep / after-combat function as a delayed trigger of `src` (runAt queues it instead of calling it). */
  delayed(fn, src, text) { fn.delayedBy = { g: this, src, text }; return fn; }
  /** Run (or queue, for a delayed trigger) what waits for this moment. */
  /** Delayed triggers "at the beginning of your next main phase" (g.atMain: { f, key }): at precombat main those made on an
   *  earlier turn; at postcombat main those made earlier this turn. */
  runAtMain(post) {
    if (!this.atMain || !this.atMain.length) return;
    const due = this.atMain.filter(x => (post ? x.key === this.turnKey : x.key !== this.turnKey));
    if (!due.length) return;
    this.atMain = this.atMain.filter(x => !due.includes(x));
    this.runAt(due.map(x => x.f)); this.flush();
  }
  runAt(list) {
    for (const fn of list.splice(0)) {
      const d = fn.delayedBy;
      if (d && d.src) { if (!d.g.eliminated) d.g.queueDelayed(d.src, d.text, { run: () => fn() }); }
      else fn();
    }
  }
  /**
   * 603.6a: every permanent put onto the battlefield by one event is there when enters-triggers are checked. effects.js runs
   * each effect op inside this: the etb / landfall events of everything the op puts onto the battlefield are held and
   * emitted once it is done, so permanents entering together each see the others.
   */
  enterTogether(fn) {
    const T = this.table || this;
    if (T.etbHold) return fn();
    T.etbHold = { id: (T.etbSeq = (T.etbSeq || 0) + 1), list: [] };
    try { return fn(); } finally {
      const h = T.etbHold; T.etbHold = null;
      for (const [g, ev, p] of h.list) if (!g.over) g.emit(ev, p);
    }
  }
  emit(event, payload) {
    // Haunt (702.55a, POOLA): a creature card with haunt that dies is exiled haunting a creature (HAUNT_REC); "When the creature
    // it haunts dies" (read/trigger_leave.js rd.haunt) triggers from exile for the card haunting the creature that died (702.55c).
    if (event === 'dies' && payload && payload.obj && !payload.fwd) this.hauntDies(payload.obj);
    // Champion (702.72a, POOLA; cards.js): the linked leaves trigger of a champion that exiled a card (src.championed)
    if (event === 'ltb' && payload && payload.obj && payload.obj.championed && !payload.fwd) { const o = payload.obj; this.queue.push({ src: o, rec: CHAMPION_BACK_REC, evt: { obj: o, c: o.championed } }); o.championed = null; }
    // (T209: 'token_created' too: "whenever a creature token you control enters" is an enters trigger, 603.6a)
    if ((event === 'etb' || event === 'landfall' || event === 'token_created') && payload && !payload.fwd) { const T = this.table || this; if (T.etbHold) { T.etbHold.list.push([this, event, payload]); return; } }
    if (event === 'damage_batch') return this.dispatchDamage(payload.batch);     // the card pass's damage event (damage-events.js synth)
    if (event === 'block_declared') {   // the card pass's declaration of blockers (block-events.js synth): the creatures in combat as declared
      const info = payload.info, ag = info.ag, act = (this.table && this.table.active) || ag;
      const atts = [...new Set(info.pairs.map(p => p.att))], was = [ag.combat, act.combat];
      for (const p of info.pairs) { p.att.attacking = true; p.b.blocking = act.turnKey; }
      ag.combat = { attackers: atts, declared: atts.slice(), index: 1, synthetic: true, blocked: new Set(atts) };
      if (act !== ag && !act.combat) act.combat = ag.combat;
      payload.undo = () => { for (const p of info.pairs) { p.att.attacking = false; p.b.blocking = null; } ag.combat = was[0]; act.combat = was[1]; };
      return this.dispatchBlocks(info);
    }
    this._emit(event, payload);
    // The other players at the table see it as an opponent's.
    if (this.table && payload !== undefined && !payload.fwd && payload.controller === 'you') this.table.forward(this, event, payload);
    else if (this.table && payload === undefined) this.table.forward(this, event, { event, controller: 'you' });
  }
  /** Torpor Orb, Hushbringer, Elesh Norn (read/trigger_etb.js lockOf): does this permanent's entering set off nothing here? */
  etbLocked(obj, dying) {
    if (!this.table) return false;
    const ls = this.table.locked(this, 'no_etb_trig');
    if (!ls) return false;
    return ls.some(x => (!dying || x.l.dies) && (!x.l.f || !obj || TE.objFits(obj.home || this, x.l.f, obj, null, F)));
  }
  /** T256: a card or token put into exile from another zone. evt.exBatch: the cards exiled between two settles of the table (one
   *  event, 603.2c); evt.by: the seat whose spell or ability is resolving (Table#resolving; none: a rule or a cost). Each one is
   *  kept in that batch's list (read/trigger_exiled.js batchCount: "that many"). */
  emitExiled(obj, from) {
    const T = this.table || this, key = this.table ? (this.table.settleSeq || 0) + ':' + this.table.turnId() : this.turnKey;
    const by = (this.table && this.table.resolving && this.table.resolving.g) || null;
    if (!T.exList || T.exList.key !== key) T.exList = { key, list: [] };
    T.exList.list.push({ obj, from, g: this, by });
    this.emit('exiled', { obj, from, by, exBatch: key });
  }
  _emit(event, payload) {
    if (this.over && event !== 'dies') return;
    // Elesh Norn, Mother of Machines: permanents entering do not set off your abilities.
    if ((event === 'etb' || event === 'landfall') && this.etbLocked(payload && payload.obj)) return;
    if (event === 'dies' && payload && payload.obj && this.etbLocked(payload.obj, true)) return;      // Hushbringer: "or dying"
    const evt = payload || {};
    evt.event = event; evt.controller = evt.controller || 'you';
    if ((event === 'ltb' || event === 'dies') && evt.obj && evt.obj.destroyedByNow && evt.destroyedBy == null) evt.destroyedBy = evt.obj.destroyedByNow;   // T72 (Game#destroy)
    // P27: things leaving at the same time (603.10a; Table/Game lookBack): one batch, for "one or more" / "two or more" heads
    if (LEAVE_EVTS.has(event) && evt.obj && evt.objMoves == null) evt.objMoves = evt.obj.moves;   // P27: "return it" finds this object only (400.7)
    if (LEAVE_EVTS.has(event) && evt.obj && !evt.fwd) { const T1 = this.table || this; if (T1.lookBack) { evt.batch = T1.lookBack; (T1.lookBack.events = T1.lookBack.events || []).push({ obj: evt.obj, event, g: this, to: evt.to, from: evt.from }); } }
    // "When that creature dies this turn, …" (Searing Blood, Kelsien, Felonious Rage): set on the creature by effects.js.
    // K2: a blitzed creature's "When this creature dies, draw a card" (702.152a): a trigger its controller puts on the stack
    if (event === 'dies' && evt.obj && evt.obj.blitzMoves != null) {
      const o = evt.obj, ok = (evt.objMoves != null ? evt.objMoves : o.moves) === o.blitzMoves + 1; o.blitzMoves = null;
      if (ok) this.queueDelayed(o, `${o.def.name} (blitz) — when this creature dies, draw a card`, { run: () => { this.note(`    ${o.def.name} (blitz): draw a card`); this.draw(1); } });
    }
    // K8: afterlife N (702.135a) "When this creature dies, create N 1/1 white and black Spirit creature tokens with flying": the
    // data writes it as a dies trigger on most cards (that one plays); on a card whose data has no such trigger (Syndicate
    // Messenger, Tithe Taker, Seraph of the Scales) the keyword's own trigger, N from read/keyword.js (an unread wording: none).
    if (event === 'dies' && evt.obj && !evt.fwd && evt.obj.def.keywords.has('afterlife') && !evt.obj.neutered && !(evt.obj.def.triggers || []).some(r => /^\s*afterlife\b/i.test((r.a && r.a.text) || ''))) {
      const r = RKW.kw(evt.obj.def, 'afterlife'), mv = evt.objMoves != null ? evt.objMoves : evt.obj.moves;
      if (evt.obj.afterlifeAt === mv) { /* the same death emitted again: one trigger */ }
      else if (!r) this.skip(evt.obj.def.name, 'afterlife not read');
      else { evt.obj.afterlifeAt = mv; for (let i = 0; i < (r.n || 1); i++) this.queue.push({ src: evt.obj, rec: AFTERLIFE_REC, evt: { obj: evt.obj, n: r.param, controller: 'you', event: 'dies' } }); }
    }
    // T110: granted afterlife N (an Aura's or a spell's "has / gain afterlife 1"): the instances it had as it left the battlefield
    // beyond its printed ones (Game#kwParams as it last existed, 603.10a), each its own trigger with its own number
    if (event === 'dies' && evt.obj && !evt.fwd && evt.obj.lastAfterlife && evt.obj.lastKwMove === evt.obj.moves) {
      const o = evt.obj, mv = evt.objMoves != null ? evt.objMoves : o.moves, r = o.def.keywords.has('afterlife') && !o.neutered ? RKW.kw(o.def, 'afterlife') : null;
      const granted = o.lastAfterlife.slice(r ? r.n || 1 : 0);
      if (granted.length && o.afterlifeGrantAt !== mv) { o.afterlifeGrantAt = mv; for (const n of granted) { if (typeof n === 'number') this.queue.push({ src: o, rec: AFTERLIFE_REC, evt: { obj: o, n, controller: 'you', event: 'dies' } }); else this.skip(o.def.name, 'granted afterlife: its number not read'); } }
    }
    // T183: a token's linked "when that token leaves the battlefield" (effects.js create_token wrapper)
    if (event === 'ltb' && evt.obj && evt.obj.whenLeaves && !evt.fwd) { const w = evt.obj.whenLeaves; evt.obj.whenLeaves = null; for (const d of w) d.fn(evt.obj); }
    if (event === 'ltb' && evt.obj && !evt.fwd && (evt.obj.eqHost || evt.obj.attachedTo) && evt.obj.def && this.unattachRecs(evt.obj).length) this.unattachCheck(evt.obj, true);   // T175: an Equipment leaving attached becomes unattached
    if (event === 'dies' && evt.obj && evt.obj.whenDies) {
      const w = evt.obj.whenDies, now = this.table ? this.table.turnId() : this.turnKey; evt.obj.whenDies = null;
      for (const d of w) if (d.turn === now) d.fn(evt.obj);
    }
    // Cipher (702.99a): the encoded creature dealt combat damage to a player — a trigger for each card encoded on it,
    // controlled by the creature's controller (this player); "may cast a copy" is asked as it resolves.
    if (event === 'deal_combat_damage' && evt.controller === 'you' && evt.opp && evt.obj && evt.obj.encoded && evt.obj.encoded.length) {
      const host = evt.obj;
      for (const card of this.encodedOn(host)) this.queueDelayed(host, `${host.def.name} (${card.def.name} encoded): whenever this creature deals combat damage to a player, its controller may cast a copy of ${card.def.name} without paying its mana cost`,
        { run: () => { if (card.zone !== 'exile') { this.note(`    ${card.def.name} is no longer in exile: no copy`); return; } this.castCopyOf(card, 'cipher'); } });
    }
    // A delayed trigger ("When you next cast an instant or sorcery spell this turn, copy that spell", Sword of Wealth and Power).
    if (event === 'cast_spell' && evt.controller === 'you' && evt.obj && !evt.copy && this.delayedCast && this.delayedCast.length) {
      const now = this.table ? this.table.turnId() : this.turnKey;
      this.delayedCast = this.delayedCast.filter(d => d.turn === now);
      const i = this.delayedCast.findIndex(d => d.types.some(t => evt.obj.def.types.has(t)) && (!d.from || evt.obj.castFrom === d.from));   // (T244: "from your hand")
      if (i >= 0) { const d = this.delayedCast.splice(i, 1)[0]; this.queue.push({ src: d.src, rec: d.rec, evt }); }
    }
    // "Until end of turn, whenever a creature you control [with power 2 or less] deals combat damage to a player, …" (Subira):
    // a standing trigger of the player's until the turn ends; each hit puts one on the stack.
    if (event === 'deal_combat_damage' && evt.obj && evt.opp && this.untilEotWhen && this.untilEotWhen.length) {
      const now = this.table ? this.table.turnId() : this.turnKey;
      this.untilEotWhen = this.untilEotWhen.filter(d => d.turn === now);
      for (const d of this.untilEotWhen) if (!d.kind && d.test(evt)) this.queue.push({ src: d.src, rec: d.rec, evt });
    }
    // Delayed "whenever a creature dies this turn" triggers an ability or spell made (Game#armLater; read/trigger_leave.js rd.later)
    if (LEAVE_EVTS.has(event === 'put_into_graveyard' ? 'to_graveyard' : event) && evt.obj) for (const d of this.laterTrigs('leave')) {
      const rd = TLV.read(d.rec, d.src.def), ev = event === 'put_into_graveyard' ? 'to_graveyard' : event;
      if (!rd || rd.unread || !TLV.fits(this, rd, evt, d.src, F, ev)) continue;
      if (d.bound && !d.bound.has(evt.obj)) continue;
      this.queue.push({ src: d.src, rec: d.rec, evt });
    }
    const c = this._refresh();
    let sources = c.trig;
    // permanents with a granted keyword trigger and no trigger of their own (Pontiff of Blight's extort, Tyranid Prime's evolve)
    const kwT = this.kwTrigAny() ? new Map() : null;
    if (kwT) { for (const o of this.bf) { const r = this.kwTrigRecs(o); if (r) kwT.set(o, r); } const more = [...kwT.keys()].filter(o => !o.def.triggers.length); if (more.length) sources = sources.concat(more); }
    // granted triggers about other objects ('Enchanted creature has "Whenever another creature dies, …"'): the holder's own
    const wT = this.watchGrantRecs(); if (wT) { const more = [...wT.keys()].filter(o => sources.indexOf(o) < 0); if (more.length) sources = sources.concat(more); }
    const gyEvt = event === 'creature_card_gy' || event === 'creature_leaves_gy';
    if (gyEvt && !sources.length) return;
    // The thing itself, once it has left (its own "when this dies") — never another player's: that one is theirs to trigger.
    const extra = evt.obj && evt.controller !== 'opp' && evt.obj.def.triggers.length && sources.indexOf(evt.obj) < 0 ? evt.obj : null;
    // 603.10a: permanents of yours that left the battlefield at the same time as this one look back: their leaves-the-battlefield
    // abilities ("whenever another creature dies") see it, as they were on the battlefield.
    const T0 = this.table || this, back = (event === 'dies' || event === 'ltb') && T0.lookBack && T0.lookBack.length
      ? T0.lookBack.filter(x => x.g === this && x.obj !== evt.obj && x.obj.zone !== 'battlefield' && (x.obj.def.triggers.length || (T0.lookBack.snap && T0.lookBack.snap.watch.has(x.obj))) && sources.indexOf(x.obj) < 0).map(x => x.obj) : [];
    const wB = back.length && T0.lookBack.snap ? T0.lookBack.snap.watch : null;   // T273: what it held as the batch began (Game#batchSnap)
    const all = back.length ? sources.concat(back) : sources;
    for (let i = 0; i <= all.length; i++) {
      const src = i < all.length ? all[i] : extra;
      if (!src) continue;
      if (src === extra && back.includes(src)) continue;
      const onBf = src.zone === 'battlefield' || (i >= sources.length && i < all.length);
      const kr0 = kwT && src.zone === 'battlefield' ? kwT.get(src) : null, wr = wT && src.zone === 'battlefield' ? wT.get(src) : wB && back.includes(src) ? wB.get(src) : null;
      const kr = wr ? (kr0 || []).concat(wr) : kr0;
      for (const rec of kr ? src.def.triggers.concat(kr) : src.def.triggers) {
        const tr = rec.a.trigger;
        if (!this.active(src, rec)) continue;
        if (tr.event === 'block' || tr.event === 'becomes_blocked') continue;     // Game#dispatchBlocks (block-events.js)
        // P12: an enters trigger decides from its reading only (read/trigger_etb.js): who, what, how many, from where, when.
        const rdE = tr.event === 'etb' && !rec.keyword ? TE.read(rec, src.def) : null;
        if (rdE) {
          if (event !== 'etb' || !evt.obj) continue;
          if (rdE.unread) { this.skip(src.def.frontName || src.def.name, 'enters trigger not read: ' + rdE.unread); continue; }
          if (!onBf && evt.obj !== src && !src.emblem && !(rec.gy && src.zone === 'graveyard')) continue;          // off the battlefield: only its own arrival (an emblem's: any, P24; T151: a graveyard ability from there: Dragon Breath)
          if (!TE.fits(this, rdE, evt, src, F)) continue;
          if (rdE.door && !evt.obj.wasCast) continue;                      // 709.5h: the door it was cast as is unlocked as it enters
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
          const grp = evt.obj.etbGroup;
          // "Whenever one or more … enter": once for permanents entering together (603.2c), unless the effect counts them.
          if (rdE.n === 'some' && !rdE.perObject && grp != null && this.queue.some(q => q.src === src && q.rec === rec && q.evt && q.evt.obj && q.evt.obj.etbGroup === grp)) continue;
          // "Whenever two or more … enter": once, when that many of one group fit.
          if (typeof rdE.n === 'number' && rdE.n > 1) {
            if (grp == null || TE.groupCount(this, rdE, evt, src, F) < rdE.n) continue;
            src.used = src.used || {}; if (src.used['eg' + rec.idx] === grp) continue; src.used['eg' + rec.idx] = grp;
          }
        }
        // P29: a cast trigger decides from its reading only (read/trigger_cast_spell.js): who cast what, from where, when, which
        // spell of the turn, what it targets, a copy or not.
        const rdC0 = tr.event === 'cast_spell' && !rec.keyword ? CS.read(rec, src.def) : null, rdC = rdC0 && !rdC0.alias ? rdC0 : null;
        if (rdC) {
          if (!(event === 'cast_spell' || (event === 'play_card' && rdC.playCard)) || !evt.obj) continue;
          if (rdC.unread) { this.skip(src.def.frontName || src.def.name, 'cast trigger not read: ' + rdC.unread); continue; }
          // off the battlefield: only the spell's own casting, eminence from the command zone, a graveyard ability from there
          if (!onBf && !(rdC.self && evt.obj === src) && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;
          if (!CS.fits(this, rdC, evt, src, F)) continue;
          if (tr.once_each_turn && !rdC.nth && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31: a step trigger ("at the beginning of <whose> upkeep / draw step / combat / end step") decides from its reading only
        // (read/trigger_phase.js): whose step it is.
        const rdS0 = STEP[tr.event] && !rec.keyword ? STEP[tr.event].read(rec, src.def) : null, rdS = rdS0 && !rdS0.keyword ? rdS0 : null;
        if (rdS) {
          if (event !== tr.event) continue;
          if (rdS.unread) { this.skip(src.def.frontName || src.def.name, 'step trigger not read: ' + rdS.unread); continue; }
          if (rdS.delayed) continue;   // P31h: "at the beginning of your next upkeep": armed by the ability that makes it (armLater)
          if (!onBf && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;
          if (!STEP[tr.event].fits(this, rdS, evt, src)) continue;
          if (tr.once_each_turn && !rdS.first && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31: a land-entering trigger decides from its reading only (read/trigger_landfall.js): whose land, played or put, which.
        const rdL = tr.event === 'landfall' && !rec.keyword ? TLF.read(rec, src.def) : null;
        if (rdL) {
          if (event !== 'landfall' || !evt.obj) continue;
          if (rdL.unread) { this.skip(src.def.frontName || src.def.name, 'landfall trigger not read: ' + rdL.unread); continue; }
          if (!onBf && !(rdL.other === 'orSelf' && evt.obj === src) && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;
          if (!TLF.fits(this, rdL, evt, src, F)) continue;
          if (rdL.some && evt.obj.etbGroup != null && this.queue.some(q => q.src === src && q.rec === rec && q.evt && q.evt.obj && q.evt.obj.etbGroup === evt.obj.etbGroup)) continue;   // "one or more lands": once per group
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31b: a "becomes the target" trigger decides from its reading only (read/trigger_becomes_target.js): what is aimed at,
        // by what kind of spell or ability, whose, the first time this turn, once for one spell or ability.
        const rdT = tr.event === 'becomes_target' && !rec.keyword ? TBT.read(rec, src.def) : null;
        if (rdT) {
          if (event !== 'becomes_target' || !(evt.obj || evt.player)) continue;
          if (rdT.unread) { this.skip(src.def.frontName || src.def.name, 'becomes-target trigger not read: ' + rdT.unread); continue; }
          if (!onBf) continue;
          if (!TBT.fits(this, rdT, evt, src, F)) continue;
          if (rdT.first && !TBT.firstFits(this, rdT, evt)) continue;
          if (rdT.some && this.queue.some(q => q.src === src && q.rec === rec && q.evt && q.evt.entry === evt.entry)) continue;
          if (tr.once_each_turn && !rdT.first && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31b: a draw trigger decides from its reading only (read/trigger_draw.js): whose draw, which card of the turn, the
        // draw step's own draw or not, whose turn.
        const rdD = tr.event === 'draw' && !rec.keyword ? TDR.read(rec, src.def) : null;
        if (rdD) {
          if (event !== 'draw') continue;
          if (rdD.unread) { this.skip(src.def.frontName || src.def.name, 'draw trigger not read: ' + rdD.unread); continue; }
          if (!onBf && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;
          if (!TDR.fits(this, rdD, evt, src)) continue;
          if (tr.once_each_turn && !rdD.nth && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31c: a tap trigger decides from its reading only (read/trigger_tap.js): what became tapped or untapped (or was tapped
        // for mana), whose, by whom, when; a pair head of the source itself ("enters or becomes tapped") hears that event too.
        const rdP = TTAP.EVENTS.has(tr.event) && !rec.keyword ? TTAP.read(rec, src.def) : null;
        if (rdP) {
          if (rdP.unread) { if (event === tr.event) this.skip(src.def.frontName || src.def.name, 'tap trigger not read: ' + rdP.unread); continue; }
          if (!rdP.hear.includes(event) || !evt.obj) continue;
          if (!onBf && !src.emblem && !((event === 'ltb') && evt.obj === src)) continue;   // (T265: a delayed trigger kept as an emblem hears it from the command zone)
          if (!TTAP.fits(this, rdP, evt, src, F, event)) continue;
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31c: a life trigger decides from its reading only (read/trigger_life.js): whose life, gained or lost or paid, the first
        // time this turn, whose turn; once per life event with its amount (119.9, 119.10).
        const rdF0 = TLIFE.EVENTS.has(tr.event) && !rec.keyword ? TLIFE.read(rec, src.def) : null, rdF = rdF0 && !rdF0.keyword ? rdF0 : null;
        if (rdF) {
          if (rdF.unread) { if (event === tr.event) this.skip(src.def.frontName || src.def.name, 'life trigger not read: ' + rdF.unread); continue; }
          if (!rdF.hear.includes(event)) continue;
          if (!onBf && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;
          if (!TLIFE.fits(this, rdF, evt, src, F, event)) continue;
          if (tr.once_each_turn && !rdF.first && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
          if (rdF.batch && evt.lifeBatch != null && this.queue.some(q => q.src === src && q.rec === rec && q.evt && q.evt.lifeBatch === evt.lifeBatch)) continue;   // T66: once per event (603.2c)
        }
        // P31d: a discard trigger decides from its reading only (read/trigger_discard.js): whose discard, cycled or not, made by an
        // opponent's spell or ability, the card itself or another, what kind of card, N or more of one batch, the first this turn.
        const rdDi = TDIS.EVENTS.has(tr.event) && !rec.keyword ? TDIS.read(rec, src.def) : null;
        if (rdDi) {
          if (event !== 'discard') continue;
          if (rdDi.unread) { this.skip(src.def.frontName || src.def.name, 'discard trigger not read: ' + rdDi.unread); continue; }
          if (!onBf && !TDIS.offField(rdDi, evt, src) && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;
          if (!TDIS.fits(this, rdDi, evt, src)) continue;
          if (rdDi.some) { const b = evt.dBatch || evt; src.used = src.used || {}; if (src.used['db' + rec.idx] === b) continue; src.used['db' + rec.idx] = b; }
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31e: a main phase trigger decides from its reading only (read/trigger_main_phase.js): which main phase, whose.
        const rdMn = TMAIN.EVENTS.has(tr.event) && !rec.keyword ? TMAIN.read(rec, src.def) : null;
        if (rdMn) {
          if (rdMn.staticRule) continue;
          if (rdMn.unread) { if (event === 'precombat_main' && (evt.controller !== 'opp')) this.skip(src.def.frontName || src.def.name, 'main phase trigger not read: ' + rdMn.unread); continue; }
          if (!onBf && !(src.zone === 'command' && isEminence(rec))) continue;
          if (!TMAIN.fits(this, rdMn, evt, src, event)) continue;
        }
        // P31e: a counter trigger decides from its reading only (read/trigger_counter_placed.js): what kind, on what, put by whom,
        // once per event or per counter, the Nth counter, the first time this turn; "whenever you proliferate".
        const rdCt0 = TCTR.EVENTS.has(tr.event) && !rec.keyword ? TCTR.read(rec, src.def) : null, rdCt = rdCt0 && !rdCt0.foreign ? rdCt0 : null;
        if (rdCt) {
          if (rdCt.unread) { if (event === 'counter_placed' && evt.controller !== 'opp') this.skip(src.def.frontName || src.def.name, 'counter trigger not read: ' + rdCt.unread); continue; }
          if (!onBf && !(src.zone === 'command' && isEminence(rec)) && !(src.zone === 'graveyard' && (rec.gy || (tr.condition && tr.condition.rd && tr.condition.rd.k === 'self_in_gy')))) continue;
          if (!TCTR.fits(this, rdCt, evt, src, F, event)) continue;
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31e: "when this creature becomes monstrous" (read/trigger_becomes_monstrous.js): the source itself only
        const rdMo = TMON.EVENTS.has(tr.event) && !rec.keyword ? TMON.read(rec, src.def) : null;
        if (rdMo) {
          if (event !== 'becomes_monstrous') continue;
          if (rdMo.unread) { this.skip(src.def.frontName || src.def.name, 'monstrous trigger not read: ' + rdMo.unread); continue; }
          if (!TMON.fits(this, rdMo, evt, src)) continue;
        }
        // POOLB: "whenever a creature you control explores [a land / nonland card]" (read/trigger_explores.js): the explorer and
        // the card it revealed, from the event
        const rdXp = TEXPR.EVENTS.has(tr.event) && !rec.keyword ? TEXPR.read(rec, src.def) : null;
        if (rdXp) {
          if (event !== 'explores') continue;
          if (rdXp.unread) { this.skip(src.def.frontName || src.def.name, 'explores trigger not read: ' + rdXp.unread); continue; }
          if (!TEXPR.fits(this, rdXp, evt, src)) continue;
        }
        // K5: "when this creature exploits a creature" / "whenever a creature you control exploits a nontoken creature"
        // (read/trigger_exploits.js): the exploiter and the creature it exploited, from the event
        const rdEx = TEXPL.EVENTS.has(tr.event) && !rec.keyword ? TEXPL.read(rec, src.def) : null;
        if (rdEx) {
          if (event !== 'exploits') continue;
          if (rdEx.unread) { this.skip(src.def.frontName || src.def.name, 'exploits trigger not read: ' + rdEx.unread); continue; }
          if (!TEXPL.fits(this, rdEx, evt, src)) continue;
        }
        // P31e: "when this card becomes plotted" (read/trigger_plotted.js): the card itself, in exile
        const rdPl = TPLOT.EVENTS.has(tr.event) && !rec.keyword ? TPLOT.read(rec) : null;
        if (rdPl) {
          if (event !== 'plotted') continue;
          if (rdPl.unread) { this.skip(src.def.frontName || src.def.name, 'plotted trigger not read: ' + rdPl.unread); continue; }
          if (!TPLOT.fits(this, rdPl, evt, src)) continue;
        }
        // P31e: "whenever an opponent searches their library" (read/trigger_searches_library.js)
        const rdSl = TSRCH.EVENTS.has(tr.event) && !rec.keyword ? TSRCH.read(rec) : null;
        if (rdSl) {
          if (event !== 'searches_library') continue;
          if (rdSl.unread) { if (evt.controller !== 'opp') this.skip(src.def.frontName || src.def.name, 'search trigger not read: ' + rdSl.unread); continue; }
          if (!onBf || !TSRCH.fits(this, rdSl, evt)) continue;
        }
        // P31e: "whenever you / an opponent commit(s) a crime" (read/trigger_commits_crime.js)
        const rdCr = TCRIME.EVENTS.has(tr.event) && !rec.keyword ? TCRIME.read(rec) : null;
        if (rdCr) {
          if (event !== 'commits_crime') continue;
          if (rdCr.unread) { if (evt.controller !== 'opp') this.skip(src.def.frontName || src.def.name, 'crime trigger not read: ' + rdCr.unread); continue; }
          if (!onBf && !(rec.gy && src.zone === 'graveyard')) continue;
          if (!TCRIME.fits(this, rdCr, evt)) continue;
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P31f: a token / exile / activation / shuffle / end-of-combat trigger decides from its reading only (read/trigger_<event>.js)
        // T285: a head the data files under counter_placed that is another event's ("whenever you win a coin flip": Chance Encounter)
        // was heard on EVERY counter (its own luck counter looped it): when no alias claims it, the state_trigger reader's event form decides
        const stEv = !P31F[tr.event] && rdCt0 && rdCt0.foreign && !aliasOf(rec) ? P31F.state_trigger.read(rec, src.def) : null;
        const rdX0 = P31F[tr.event] && !rec.keyword ? P31F[tr.event].read(rec, src.def) : stEv && stEv.hear && !stEv.unread ? stEv : null, rdX = rdX0 && !rdX0.foreign && !rdX0.unread ? rdX0 : null;   // an unread head keeps its old path (the lock keeps it unread: words:trigger:<event>)
        if (rdX) {
          const ev0 = P31F[tr.event] ? tr.event : 'state_trigger', R = P31F[ev0];
          const hear = ev0 === 'turn_ends' ? 'end_combat' : (ev0 === 'activates_ability' || ev0 === 'state_trigger') ? rdX.hear : ev0;   // P31g: a state_trigger head's own event (a 603.8 state: hear null, Game#stateTriggers)
          if (rdX.unread) { if (event === ev0 && evt.controller !== 'opp') this.skip(src.def.frontName || src.def.name, ev0 + ' trigger not read: ' + rdX.unread); continue; }
          if (event !== hear) continue;
          const own = evt.obj === src && evt.controller !== 'opp';
          if (!onBf && !(own && ((ev0 === 'exiled' && rdX.form === 'obj') || (ev0 === 'activates_ability' && rdX.self) || (ev0 === 'counter_removed' && rdX.zone === 'exile'))) && !(ev0 === 'state_trigger' && rec.gy && src.zone === 'graveyard') && !(src.emblem && src.zone === 'command')) continue;   // (T321: an emblem's / a delayed trigger's: from the command zone, Jaya's Phoenix)
          if (ev0 === 'turn_ends') { if (!R.fought(rdX, evt, src, this)) continue; }
          else if (!R.fits(this, rdX, evt, src, F, event)) continue;
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
          src.used = src.used || {};
          if (ev0 === 'token_created' && rdX.n !== 1) {   // "one or more" / "two or more": once per batch (603.2c), when that many of it fit
            const b = evt.tkBatch || { key: evt, objs: [evt.obj] };
            if (typeof rdX.n === 'number' && R.batchCount(this, rdX, evt) < rdX.n) continue;
            if (src.used['tk' + rec.idx] === b.key) continue; src.used['tk' + rec.idx] = b.key;
            if (rdX.first) { if (src.used['tkf' + rec.idx] === this.turnKey) continue; src.used['tkf' + rec.idx] = this.turnKey; }
          }
          if (ev0 === 'exiled' && rdX.form === 'cards') { const b = evt.exBatch || evt; if (src.used['ex' + rec.idx] === b) continue; src.used['ex' + rec.idx] = b; }
        }
        // P31e: a leaves-the-graveyard trigger decides from its reading only (read/trigger_leaves_graveyard.js): whose graveyard,
        // what kind of card, one or more (once per batch) or each card, during your turn, into exile.
        const rdGl = TGYL.EVENTS.has(tr.event) && !rec.keyword ? TGYL.read(rec, src.def) : null;
        if (rdGl) {
          if (event !== 'leaves_gy') continue;
          if (rdGl.unread) { if (evt.controller !== 'opp') this.skip(src.def.frontName || src.def.name, 'leaves-graveyard trigger not read: ' + rdGl.unread); continue; }
          if (!onBf && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;
          if (rec.gy && src.zone !== 'graveyard') continue;   // a graveyard ability (Erebos's Titan) works there only
          if (!TGYL.fits(this, rdGl, evt, src)) continue;
          if (rdGl.some) { src.used = src.used || {}; if (src.used['gl' + rec.idx] === evt.gyBatch) continue; src.used['gl' + rec.idx] = evt.gyBatch; }
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P47: a "transforms" / "is turned face up" trigger decides from its reading only (read/trigger_face.js): this object, the
        // creature it is attached to, or any permanent that fits; whose; which face it transforms into; "enters or …" hears both.
        const rdFc0 = TFACE.EVENTS.has(tr.event) && !rec.keyword ? TFACE.read(rec, src.def) : null, rdFc = rdFc0 && !rdFc0.alias ? rdFc0 : null;
        if (rdFc) {
          if (rdFc.unread) { if (TFACE.EVENTS.has(event)) this.skip(src.def.frontName || src.def.name, 'transform / face-up trigger not read: ' + rdFc.unread); continue; }
          if (!rdFc.hear.includes(event)) continue;
          if (!onBf && !(rec.gy && src.zone === 'graveyard')) continue;   // T313: a graveyard trigger (Deathmist Raptor) hears it from there
          if (!TFACE.fits(this, rdFc, evt, src, F)) continue;
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P27: a leaving trigger (dies, leaves the battlefield, put into a graveyard, sacrifice) decides from its reading only
        // (read/trigger_leave.js): what left, whose it was as it left (603.10a), from where to where, who sacrificed it, the batch.
        const event0 = event;
        const rdV0 = TLV.EVENTS.has(tr.event) && !rec.keyword ? TLV.read(rec, src.def) : null, rdV = rdV0 && !rdV0.kw ? rdV0 : null;
        if (rdV) {
          const event = event0 === 'put_into_graveyard' ? 'to_graveyard' : event0;    // (the card pass emits the data's event name)
          // T175: "… sacrifices a nontoken permanent or discards a permanent card" (Tergrid): the discard half (rd.orDiscard)
          const discHalf = rdV.orDiscard && event === 'discard' && !rdV.unread;
          if (discHalf) { if (!onBf || !evt.obj || !evt.obj.def || !evt.obj.def.isPermanent || (rdV.who === 'opp' ? evt.controller !== 'opp' : rdV.who === 'you' ? evt.controller === 'opp' : false)) continue; }
          else if (!LEAVE_EVTS.has(event) || !evt.obj) continue;
          if (rdV.unread) { this.skip(src.def.frontName || src.def.name, 'leaving trigger not read: ' + rdV.unread); continue; }
          if (rdV.delayed) continue;                                      // "when that creature dies this turn": effects.js whenDies
          if (rdV.later) continue;                                        // "whenever a creature dies this turn": only as armed (Game#armLater)
          if (!onBf && evt.obj !== src && !(rec.gy && src.zone === 'graveyard') && !src.emblem) continue;   // off the battlefield: only its own leaving (T16: an emblem's / a turn trigger's: any)
          if (!discHalf && !TLV.fits(this, rdV, evt, src, F, event)) continue;
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
          const batch = evt.batch;
          // "Whenever one or more … die": once for things leaving together (603.2c), unless the effect counts them.
          // (No batch, e.g. a mill: while one from this ability still waits to go on the stack.)
          if (rdV.n === 'some' && this.queue.some(q => q.src === src && q.rec === rec && (batch ? q.evt && q.evt.batch === batch : true))) continue;
          // "Whenever two or more … die": once, when that many of one batch fit.
          if (typeof rdV.n === 'number' && rdV.n > 1) {
            const evs = batch && batch.events ? batch.events.filter(x => x.event === event) : [{ obj: evt.obj, g: evt.controller === 'opp' && evt.opp ? evt.opp.game : this, to: evt.to, from: evt.from }];
            const n = evs.filter(x => TLV.fits(this, rdV, { obj: x.obj, controller: x.g === this ? 'you' : 'opp', opp: x.g === this ? null : { game: x.g }, to: x.to, from: x.from }, src, F, event)).length;
            if (n < rdV.n) continue;
            src.used = src.used || {}; if (batch && src.used['lb' + rec.idx] === batch) continue; src.used['lb' + rec.idx] = batch || evt;
          }
        }
        // P28: an attack trigger decides from its reading only (read/trigger_attack.js): who attacked, what, whom, alone, how many,
        // once per combat for "one or more" and player heads, each attacked player on its own.
        const rdA0 = TATK.EVENTS.has(tr.event) && !rec.keyword ? TATK.read(rec, src.def) : null, rdA = rdA0 && !rdA0.kw && !rdA0.legacy ? rdA0 : null;
        if (rdA) {
          if (rdA.unread) { if (event === tr.event) this.skip(src.def.frontName || src.def.name, 'attack trigger not read: ' + rdA.unread); continue; }
          if (!rdA.hear.includes(event)) continue;
          if (!onBf && !(src.zone === 'command' && isEminence(rec)) && !(src.emblem && event === 'attack') && !(rec.ex && src.zone === 'exile')) continue;   // (T178: an exile trigger, Senu)   // T30: a player's trigger for a while (Summon: Leviathan) hears attacks
          if (!TATK.fits(this, rdA, evt, src, F, event)) continue;
          if (tr.once_each_turn && !rdA.first && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P46: a mill / "put into your graveyard from your library" trigger and a scry / surveil trigger decide from their
        // reading only (read/mill.js trigger, read/scry.js trigger): what was heard, whose, what kind of card, once per event.
        const rdM0 = tr.event === 'mill' && !rec.keyword ? require('./read/trigger_mill').read(rec) : null, rdM = rdM0 && !rdM0.unread ? rdM0 : null;   // K5: an unread head keeps its old path (the lock: words:trigger:mill)
        if (rdM) {
          if (event !== rdM.hear || !evt.obj) continue;
          if (rdM.hear === 'to_graveyard' && (rdM.from === 'nonbf' ? evt.from === 'battlefield' : rdM.from !== 'any' && evt.from !== 'library')) continue;
          if (rdM.self && evt.obj !== src) continue;   // T229: "when this card is put into your graveyard from your library"
          if (rdM.sub && !((evt.obj.def && evt.obj.def.subLc) || []).includes(rdM.sub)) continue;   // T229: "a Lhurgoyf permanent card" 
          if (rdM.hear === 'to_graveyard' && evt.obj.isToken) continue;   // a token is not a card
          if (!onBf && !(rec.gy && src.zone === 'graveyard')) continue;
          if (rdM.whose === 'you' ? evt.controller === 'opp' : rdM.whose === 'opp' ? evt.controller !== 'opp' : false) continue;
          if (!RML.kindFits(rdM.kind, evt.obj)) continue;
          if (rdM.colour && !((evt.obj.def && evt.obj.def.colors) || []).includes(rdM.colour)) continue;   // T219 (read/trigger_mill.js colour: Compost)
          if (rdM.during === 'your_turn' && this.table && this.table.active !== this) continue;   // T14: "during your turn" (Crawling Infestation)
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
          if (rdM.some) { const b = evt.batch || evt; src.used = src.used || {}; if (src.used['mb' + rec.idx] === b) continue; src.used['mb' + rec.idx] = b; }
        }
        const rdSc = tr.event === 'scry_or_surveil' && !rec.keyword ? RSCT.trigger(rec) : null;
        if (rdSc) {
          if (event !== 'scry_or_surveil') continue;
          if (rdSc.unread) { this.skip(src.def.frontName || src.def.name, 'scry trigger not read: ' + rdSc.unread); continue; }
          if (evt.controller === 'opp' || !rdSc.kinds.includes(evt.kind)) continue;
          if (rdSc.bottom && !evt.bottom) continue;
          if (!onBf && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;   // T93: a graveyard trigger (Blood Operative, Council's Deliberation) hears it from the graveyard
          if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        }
        // P30: a damage trigger ("deals combat damage", "deals damage", "is dealt damage") is decided only from damage batches
        // (Game#_damageTriggers, damage-events.js over read/trigger_damage.js); an alias (Risona) is still heard here.
        if (DMG_EVENTS.has(tr.event) && !rec.keyword && !aliasOf(rec)) continue;
        const anyRd = rdE || rdC || rdS || rdL || rdT || rdD || rdV || rdA || rdM || rdSc || rdP || rdF || rdDi || rdMn || rdCt || rdGl || rdMo || rdPl || rdSl || rdCr || rdFc || rdX || rdEx;
        const alias = anyRd ? null : aliasOf(rec);
        if (anyRd) {}
        else if (alias) { if (alias !== event) continue; if (alias === 'leaves_gy') { src.used = src.used || {}; if (src.used['gl' + rec.idx] === evt.gyBatch) continue; src.used['gl' + rec.idx] = evt.gyBatch; } }   // P31e: once per batch
        else if (tr.event !== event && SAME_EVENT[tr.event] !== event && !(tr.event === 'main_phase' && event === 'postcombat_main' && /\bmain phases\b|each main phase/i.test(rec.a.text || '')) && !(gyEvt && konrad(rec, event))) continue;
        if (!anyRd) {
        // A copy of a spell is not cast (707.10): only a cast trigger read as "cast or copy" (P29) hears it.
        if (evt.copy && !CS.hearsCopy(rec, src.def)) continue;
        if (tr.controller_scope === 'you' && evt.controller !== 'you') continue;
        if (tr.controller_scope === 'opponent' && evt.controller !== 'opp') continue;
        // An opponent's draw / spell / permanent only counts for abilities that say so.
        if (evt.controller === 'opp' && tr.controller_scope !== 'opponent' && tr.controller_scope !== 'any' && tr.controller_scope !== 'each' && !(tr.subject && tr.subject.controller === 'opp')) continue;
        let sub = tr.subject;
        // "Whenever enchanted player draws / is attacked", "at the beginning of enchanted player's upkeep": that player's events only.
        // Tenuous Truce: "When you attack enchanted opponent or a planeswalker they control or when they attack you or a planeswalker
        // you control": you attacking that player (an attack on their planeswalker is an attack on them in attackPlan), or that
        // player attacking you.
        if (event === 'player_attacked' && rdA0 && rdA0.form === 'truce') {   // T25: read/trigger_attack.js
          const ep = src.enchantsPlayer;
          if (!ep || ep === this) continue;
          if (evt.controller === 'you' ? !(evt.opp && evt.opp.game === ep) : !(evt.opp && evt.opp.game === ep && evt.victim === this)) continue;
          sub = null;
        } else
        if (src.enchantsPlayer && /\b(whenever|when|at the beginning of) enchanted (?:player|opponent)'?s?\b|\battacking that player\b/i.test(rec.a.text || '')) {
          const who = event === 'player_attacked' ? (evt.controller === 'you' ? evt.opp && evt.opp.game : evt.victim) : evt.controller === 'you' ? this : evt.opp && evt.opp.game;
          if (who !== src.enchantsPlayer) continue;
          if (sub && sub.text) sub = Object.assign({}, sub, { text: null });
          if (sub && !sub.types && !sub.sub && !sub.or_self) sub = null;
        }
        let auraAimed = false;
        // Brinebound Gift: "whenever … enchanted creature becomes the target of an Aura spell": its host, aimed at by an Aura spell.
        if (event === 'becomes_target' && sub && /^(enchanted creature|this creature) becomes the target of an aura spell$/i.test(String(sub.text || '').trim())) {
          const who = /^enchanted/i.test(sub.text.trim()) ? src.attachedTo : src;
          if (!who || evt.obj !== who || !(evt.spell && evt.spell.def && evt.spell.def.isAura)) continue;
          sub = null; auraAimed = true;
        }
        if (event === 'discard' && !evt.cycled && /^when you cycle\b/i.test(rec.a.text || '')) continue;
        // "Whenever you activate a loyalty ability": loyalty abilities only (Game#activateLoyalty says which)
        if (event === 'activates_ability' && sub && /\bloyalty abilit/i.test(sub.text || '')) { if (!evt.loyalty) continue; sub = Object.assign({}, sub, { text: null }); }      // a cycling trigger, not any discard
        // "Whenever you put a lore counter on a Saga" (Sigurd): that kind of counter only — not the +1/+1 counter its own effect puts.
        if (event === 'counter_placed' && rec.a.trigger && rec.a.trigger.rdOnce && evt.first === false) continue;
        if (event === 'counter_placed' && evt.kind) {
          const m = /^(?:whenever|when)\b[^,]*?(\+1\/\+1|-1\/-1|\b[a-z]+) counters?\b/i.exec(String(rec.a.text || '').replace(/^[^—]*— /, ''));
          if (m && !/^(one|more|a|an|any|the|of|those|that|these|or)$/i.test(m[1]) && m[1].toLowerCase() !== String(evt.kind).toLowerCase()) continue;
        }
        const selfOnly = sub && sub.or_self && !sub.types && !sub.sub && !sub.text && !sub.token && !sub.power_cmp;
        if (!onBf && !(sub && sub.or_self && evt.obj === src) && !(src.zone === 'command' && isEminence(rec)) && !(rec.gy && src.zone === 'graveyard')) continue;      // off-battlefield: only "when ~ itself…"
        if (alias === 'to_graveyard' && sub && !F.matches(this, Object.assign({}, sub, { text: null, zone: null, controller: null }), evt.obj, src)) continue;
        // "When this artifact enters": its own arrival only, whatever types the subject lists (Contagion Engine).
        if (sub && sub.or_self && evt.obj && evt.obj !== src && (event === 'etb' || event === 'dies' || event === 'ltb') && /^when(?:ever)? this [a-z]+ (?:enters|dies|leaves|is put)\b/i.test(rec.a.text || '')) continue;
        if (alias === 'mutates' && evt.obj !== src) continue;                // "whenever this creature mutates": only itself
        // "When this creature is turned face up": only itself; "whenever a permanent you control is turned face up": any that fits.
        if (alias === 'turned_face_up' && sub && (sub.or_self ? evt.obj !== src : !F.matches(this, Object.assign({}, sub, { text: null }), evt.obj, src))) continue;
        if (evt.obj && !alias && !gyEvt && !auraAimed) {
          if (selfOnly || (!sub && OBJECT_EVENTS.has(event))) { if (evt.obj !== src) continue; }
          else if (sub && !F.matches(this, sub, evt.obj, src, evt.obj)) continue;
        }
        if (tr.once_each_turn && src.used && src.used['t' + rec.idx] === this.turnKey) continue;
        // "Whenever one or more creatures you control deal combat damage to a player": once per player per combat.
        // "Whenever one or more Goblins you control attack": once per combat, however many attack.
        if (event === 'attack' && /^whenever one or more\b/i.test(String(rec.a.text || '').replace(/^[^—]*— /, ''))) {
          // the attacking player's combat (another player's too: "Whenever one or more creatures attack", Roar of Resistance)
          const ag = evt.controller === 'opp' && evt.opp && evt.opp.game ? evt.opp.game : this;
          const k = 'oa' + rec.idx, v = ag.seat + ':' + (ag.combatsBegun || 0);     // one combat phase of that player (Game#combatPhase counts them)
          src.used = src.used || {};
          if (src.used[k] === v) continue;
          src.used[k] = v;
        }
        if (event === 'deal_combat_damage' && /^whenever one or more\b/i.test(String(rec.a.text || '').replace(/^[^—]*— /, ''))) {
          const k = 'om' + rec.idx, v = this.turnKey + ':' + (this.combat ? this.combat.index : 0) + ':' + (evt.opp ? evt.opp.i : '');
          src.used = src.used || {};
          if (src.used[k] === v) continue;
          src.used[k] = v;
        }
        // "Whenever one or more land cards are put into your graveyard from anywhere" (The Gitrog Monster): one trigger per
        // batch of simultaneous events (603.2c), i.e. while one from this ability is still waiting to go on the stack. Not when
        // the effect counts or names what happened ("that many", "those"): one instance would lose the others.
        if (event !== 'attack' && event !== 'deal_combat_damage' && ONE_OR_MORE.test(String(rec.a.text || '').replace(/^[^—]*— /, '')) && !BATCH_REFERS.test(String(rec.a.text || '').replace(/^[^,]*,/, '')) && this.queue.some(q => q.src === src && q.rec === rec)) continue;
        }
        // An ability that works from the graveyard ("return this card from your graveyard…") does not work anywhere else.
        if (rec.gy && src.zone !== 'graveyard') continue;
        if (rec.ex ? src.zone !== 'exile' : (src.zone === 'exile' && src !== extra && src.def.hasExTrigger)) continue;   // T178: only its exile triggers work there (Senu); a card that just left for exile still hears its own leaving
        if (rec.once) { if (rec.fired) continue; rec.fired = true; }     // T16: "when you next … this turn": it triggers only once (603.7c)
        this.queue.push({ src, rec, evt });
        if (rdCt) for (let i = TCTR.times(rdCt, evt); i > 1; i--) this.queue.push({ src, rec, evt });
        if (rdX && (P31F[tr.event] || P31F.state_trigger).times) for (let i = (P31F[tr.event] || P31F.state_trigger).times(rdX, evt); i > 1; i--) this.queue.push({ src, rec, evt });   // T227: "a time counter is removed": once per counter   // P31e: 'a +1/+1 counter is put': once per counter
        if (event === 'deal_combat_damage' && onBf && evt.opp && evt.obj) for (let i = (evt.controller !== 'opp' ? this.rules().cdmgTrigExtra || 0 : 0) + (this.rules().cdmgTrigExtraAny || 0); i > 0; i--) this.queue.push({ src, rec, evt });   // T191: Felix Five-Boots (read/extra_trigger.js cdmg_trigger_extra)
        if (onBf && this.rules().eventTrigExtra && this.rules().eventTrigExtra[event]) for (let i = this.rules().eventTrigExtra[event]; i > 0; i--) this.queue.push({ src, rec, evt });   // T326 (read/extra_trigger.js event_trigger_extra)
        if ((event === 'attack' || event === 'you_attack') && onBf) for (let i = (evt.controller !== 'opp' ? this.rules().attackTrigExtra || 0 : 0) + (this.rules().attackTrigExtraAny || 0); i > 0; i--) this.queue.push({ src, rec, evt });
        // T178: "Whenever a creature you control attacking causes a triggered ability of that creature to trigger" (Firebender
        // Ascension, read/trigger_attack.js watch): once for each trigger instance of your attacking creature its attack caused
        if (event === 'attack' && onBf && evt.controller !== 'opp' && evt.obj === src && this.isCreature(src) && !evt.watch) {
          const inst = this.queue.filter(q => q.src === src && q.rec === rec && q.evt === evt).length;
          for (const w of this.bf) if (!w.neutered && !w.phasedOut) for (const wr of w.def.triggers || []) {
            const v = wr.a && wr.a.trigger && wr.a.trigger.event === 'attack' && !wr.keyword ? TATK.read(wr, w.def) : null;
            if (v && v.watch === 'own_attack_trigger') for (let i = 0; i < inst; i++) this.queue.push({ src: w, rec: wr, evt: { event: 'attack', obj: src, controller: 'you', watch: { src, rec } } });
          }
        }
        // Veyran: an instant or sorcery you cast makes your permanents' triggers happen again.
        if (event === 'cast_spell' && onBf && CS.extraFits(this, evt)) for (let i = this.rules().spellTrigExtra || 0; i > 0; i--) this.queue.push({ src, rec, evt });
        // Harmonic Prodigy, Wizard's Staff, Delney: this source's triggers happen again.
        if ((onBf || src.zone === 'stack') && this.rules().srcTrigExtra) for (const x of this.rules().srcTrigExtra) {   // (P55d: a spell's own triggers, Echoes of Eternity; XT.srcFits)
          if (x.f || x.attached || x.selfOr) { if (XT.srcFits(this, x, src, F)) this.queue.push({ src, rec, evt }); continue; }   // P55d: read/extra_trigger.js
          if (!onBf || (x.another && x.src === src)) continue;
          if (F.matches(this, x.filter, src, x.src)) this.queue.push({ src, rec, evt });
        }
        // Panharmonicon and friends: a permanent entering makes the trigger happen again.
        if ((event === 'etb' || event === 'landfall') && evt.obj && onBf) {
          const mine = evt.controller !== 'opp', G = mine ? this : ((evt.opp && evt.opp.game) || evt.obj.home || this);
          for (const x of this.rules().triggerExtra) if (!x.dying && TE.extraFits(G, x, evt.obj, mine, F)) this.queue.push({ src, rec, evt });
        }
        // Gandalf the White: "… entering or leaving the battlefield causes …": a permanent leaving makes it happen again too.
        if ((event === 'dies' || event === 'ltb') && evt.obj && (onBf || src === evt.obj)) {
          const mine = evt.controller !== 'opp', G = mine ? this : ((evt.opp && evt.opp.game) || evt.obj.home || this);
          for (const x of this.rules().triggerExtra) if (x.leaving && TE.extraFits(G, x, evt.obj, mine, F)) this.queue.push({ src, rec, evt });
          // P27 Teysa Karlov: "If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time."
          if (event === 'dies' || (event === 'ltb' && evt.to === 'graveyard')) for (const x of this.rules().triggerExtra) if (x.dying && TLV.dyingFits(G, x, evt.obj, mine, F)) this.queue.push({ src, rec, evt });
        }
      }
    }
    // Triggers an Equipment, Aura or lord gives a creature in quotation marks: they are the creature's own.
    // "Whenever you gain life" / "whenever you cast a spell that shares a creature type with this creature",
    // given to creatures: each creature that has it triggers.
    if (evt.controller === 'you' || (event === 'cast_spell' && evt.controller === 'opp')) {   // (T282: a granted "whenever an opponent casts")
      const gts = this.grants('grantTriggers');
      for (const k of gts) {
        if (!k.holder || k.event !== event || k.src.neutered) continue;
        if (evt.controller === 'opp' && !k.cast) continue;
        if (evt.copy && !CS.hearsCopy(k.rec, k.src.def)) continue;
        const holders = k.attached ? (k.src.attachedTo && k.src.attachedTo.zone === 'battlefield' && this.bf.includes(k.src.attachedTo) ? [k.src.attachedTo] : []) : this.bf.filter(o => F.matches(k.g || this, k.filter, o, k.src));
        for (const h of holders) {
          if (this.lostSince(h, k.src.ts)) continue;
          if (k.cast) {   // a granted cast trigger (read/grant_ability.js): its head, the holder as the source; once each turn / during your turn per holder
            if (!CS.fits(this, CS.read(k.rec, h.def), evt, h, F)) continue;
            const tr = k.rec.a.trigger;
            if (tr.your_turn && this.table && this.table.active !== this) continue;
            if (tr.once_each_turn) { const u = h.used || (h.used = {}), key = 'gt:' + k.rec.idx, now = this.table ? this.table.turnId() : this.turnKey; if (u[key] === now) continue; u[key] = now; }
          }
          this.queue.push({ src: h, rec: k.rec, evt });
        }
      }
    }
    // A trigger the object gained on its own (a spell gave it, in quotation marks: Fake Your Own Death): this battlefield
    // stay of it only, and only while it lasts. "When this creature dies" fires from the graveyard, as the trigger looks back.
    if (evt.obj && evt.obj.gained && evt.obj.gained.length && (evt.obj.home || this) === this) {
      const now = this.table ? this.table.turnId() : this.turnKey;
      evt.obj.gained = evt.obj.gained.filter(k => k.until == null || k.until === now || (k.until.by && (k.until.by.turnSeq || 0) === k.until.seq));
      const ctrs = evt.obj.zone === 'battlefield' ? evt.obj.counters : evt.obj.lastCounters;   // (Mathas: "for as long as it has a bounty counter on it", as it last existed)
      for (const k of evt.obj.gained) if (k.event === event && k.entry === (evt.obj.bfEntries || 0) && !(k.ts && this.lostSince(evt.obj, k.ts)) && !(k.whileCtr && !((ctrs || {})[k.whileCtr] > 0))) this.queue.push({ src: evt.obj, rec: k.rec, evt });
    }
    // …and one about its controller's step ('That permanent gains "At the beginning of your end step, sacrifice this
    // permanent."', Terminal Velocity): each permanent of this player's that carries one.
    if ((event === 'end_step' || event === 'upkeep') && !evt.obj && evt.controller === 'you') {
      const now = this.table ? this.table.turnId() : this.turnKey;
      for (const o of this.bf) if (o.gained && o.gained.length) for (const k of o.gained) {
        if (k.event !== event || k.entry !== (o.bfEntries || 0) || (k.ts && this.lostSince(o, k.ts))) continue;
        if (!(k.until == null || k.until === now || (k.until.by && (k.until.by.turnSeq || 0) === k.until.seq))) continue;
        this.queue.push({ src: o, rec: k.rec, evt });
      }
    }
    // T282: a cast trigger a permanent gained from an effect (Great Hall of the Biblioplex's "becomes … with 'Whenever you cast
    // …'"): its controller's casts, read with that permanent as the source (read/trigger_cast_spell.js)
    if (event === 'cast_spell' && evt.controller === 'you') {
      const now = this.table ? this.table.turnId() : this.turnKey;
      for (const o of this.bf) if (o.gained && o.gained.length) for (const k of o.gained) {
        if (!k.cast || k.event !== event || k.entry !== (o.bfEntries || 0) || (k.ts && this.lostSince(o, k.ts))) continue;
        if (!(k.until == null || k.until === now || (k.until.by && (k.until.by.turnSeq || 0) === k.until.seq))) continue;
        if (evt.copy && !CS.hearsCopy(k.rec, o.def)) continue;
        if (!CS.fits(this, CS.read(k.rec, o.def), evt, o, F)) continue;
        this.queue.push({ src: o, rec: k.rec, evt });
      }
    }
    if (evt.obj && evt.controller === 'you' && evt.obj.home === this) {
      let gts = this.grants('grantTriggers');
      // T268: leaving the battlefield, it has the leave grants it had as it left (Game#snapLeaveGrants), not the ones here now
      const lg = GRANT_LEAVE.has(event) && evt.obj.zone !== 'battlefield' && evt.obj.lastGrantMove != null && evt.obj.lastGrantMove === (evt.objMoves != null ? evt.objMoves : evt.obj.moves) ? (evt.obj.lastGrantTrigs || []) : null;
      if (lg) gts = gts.filter(k => !GRANT_LEAVE.has(k.event)).concat(lg);
      for (const k of gts) {
        if (k.holder || k.watch || k.event !== event || k.src.neutered) continue;   // (watch: Game#watchGrantRecs)
        if (DMG_EVENTS.has(k.event)) continue;   // P30: Game#_damageTriggers
        if (k.tgt && !TBT.fits(this, k.tgt, evt, evt.obj, F)) continue;   // P24b: a granted "becomes the target of a spell …" head (by what, whose)
        // a granted counter trigger ("Whenever one or more counters are put on this creature for the first time each turn",
        // Danny Pink): its head is read/trigger_counter_placed.js's, the holder as the source
        if (TCTR.EVENTS.has(k.event)) { const rc = TCTR.read(k.rec, evt.obj.def); if (rc.unread || rc.foreign || !TCTR.fits(this, rc, evt, evt.obj, F, event)) continue; }
        { const tr = k.rec.a.trigger;   // P24b: "during your turn" / "This ability triggers only once each turn" (read/grant_ability.js), per holder
          if (tr.your_turn && this.table && this.table.active !== this) continue;
          if (tr.once_each_turn) { const u = evt.obj.used || (evt.obj.used = {}), key = 'gt:' + k.rec.idx, now = this.table ? this.table.turnId() : this.turnKey; if (u[key] === now) continue; u[key] = now; } }
        if (evt.copy && !CS.hearsCopy(k.rec, k.src.def)) continue;
        const on = lg && lg.includes(k) ? true : k.attached ? (k.src.attachedTo === evt.obj || (event === 'dies' && k.src.lastHost === evt.obj && k.src.lastHostKey === this.turnKey && k.src.lastHostEntry === (evt.obj.bfEntries || 0))) : F.matches(k.g || this, k.filter, evt.obj, k.src);
        if (on && !this.lostSince(evt.obj, k.src.ts)) this.queue.push({ src: evt.obj, rec: k.rec, evt });
      }
      // What a Role (any player's) attached to it says in quotation marks: Sorcerer's and Young Hero's "Whenever this
      // creature attacks" (roles.js). Young Hero's "if its toughness is 3 or less" is checked now and as it resolves.
      if (ROLES.anyMade()) for (const x of ROLES.rolesOn(this, evt.obj)) {
        const rec = x.def.roleGrant;
        if (!rec || x.neutered || rec.a.trigger.event !== event || (rec.check && !rec.check(this, { src: evt.obj }))) continue;
        this.queue.push({ src: evt.obj, rec, evt });
      }
    }
  }
  /**
   * Resolve what has triggered. In a goldfish that is first-in-first-out, at once. At a table
   * the triggers go on the shared stack and every player gets priority (table.js `run`).
   */
  flush() {
    if (this.table) return this.table.run();
    let n = 0;
    while (this.queue.length && !this.over) {
      if (++n > MAX_TRIGGERS_PER_FLUSH) { this.skip('(kernel)', 'trigger cap reached — possible infinite loop'); this.note('  (stopped: more than ' + MAX_TRIGGERS_PER_FLUSH + ' triggers in a row — a loop the sim does not resolve)'); this.queue.length = 0; break; }
      const q = this.queue.shift();
      // 701.28f: how often each waiting trigger's source had transformed when it triggered (the ones still waiting triggered
      // before this one resolves; effects.js transform_flip compares)
      if (q.tfAt == null && q.src) q.tfAt = q.src.tfCount || 0;
      for (const w of this.queue) if (w.tfAt == null && w.src) w.tfAt = w.src.tfCount || 0;
      const ctx = this._triggerCtx(q);
      if (ctx) { ctx.tfAt = q.tfAt; this._resolveTrigger(q, ctx); }
    }
    this.sba();
  }
  /** A trigger is about to go on the stack: check "only once each turn" and its "if" clause. Returns its context, or null. */
  /** D1b (DET2): the trigger's own "if" condition the engine asks as it triggers and resolves (603.4), or null when a head reader read it. */
  trigCond(rec) { return TMAIN.condOf(rec) !== undefined ? TMAIN.condOf(rec) : rec.a.trigger.rdCopyWatch || restatedCond(rec) || etbCondRead(rec) || castCondRead(rec) || stepCondRead(rec) || landCondRead(rec) || tgtCondRead(rec) || drawCondRead(rec) || tapCondRead(rec) || lifeCondRead(rec) || discCondRead(rec) || ctrCondRead(rec) || glCondRead(rec) || p31fCondRead(rec) || leaveCondRead(rec) || atkCondRead(rec) || faceCondRead(rec) ? null : rec.a.trigger.condition; }
  _triggerCtx(q) {
    // a "this turn" trigger about one object ("Whenever that creature deals combat damage this turn", P24 turn_trigger bound):
    // only that object's events
    if (q.rec && q.rec.bound && !(q.evt && q.rec.bound.has(q.evt.obj))) return null;
    if (q.rec && q.rec.boundOpp && !(q.evt && q.evt.opp && q.evt.opp.game === q.rec.boundOpp)) return null;   // T16: "… to that player" (Great Train Heist)
    const x = this._exertGate(q);
    if (x === false) return null;
    const { src, rec, evt } = x || q;
    const ctx = { src: rec.maker || src, evt, trigger: true, abilityText: rec.a.text || '', triggerRec: rec };   // (T265: rec.maker, effects.js turnWhen, 603.7d)
    // T72: "… an opponent controls destroys …, … that opponent …" (Karmic Justice): that opponent is the destroyer (read/trigger_leave.js byOpp)
    if (evt && evt.destroyedBy && rec.a.trigger && rec.a.trigger.rdLeave && rec.a.trigger.rdLeave.byOpp) ctx.evt = Object.assign({}, evt, { opp: this.opps.find(p => p.game === evt.destroyedBy) || evt.opp });
    // P31d: "whenever you discard one or more cards ... that many": the batch's count of that kind, as it is now (the whole batch)
    if (evt && evt.dBatch && rec.a.trigger.rdDiscard && rec.a.trigger.rdDiscard.some) ctx.evt = Object.assign({}, evt, { amount: TDIS.batchCount(rec.a.trigger.rdDiscard, evt) });
    // T194: "… for each card discarded this way" in that trigger (Captain Howler) is the batch's cards (filter.js reads ctx.discarded): it counted 0 before
    if (evt && evt.dBatch && rec.a.trigger.rdDiscard && rec.a.trigger.rdDiscard.some && Array.isArray(evt.dBatch.objs)) ctx.discarded = evt.dBatch.objs.slice();
    if (evt && evt.exBatch && rec.a.trigger.rdExl && rec.a.trigger.rdExl.form === 'cards') ctx.evt = Object.assign({}, evt, { amount: P31F.exiled.batchCount(this, rec.a.trigger.rdExl, evt) });   // T256: "that many" cards of the exile batch
    if (evt && evt.tkBatch && rec.a.trigger.rdTok && rec.a.trigger.rdTok.n !== 1) ctx.evt = Object.assign({}, evt, { amount: P31F.token_created.batchCount(this, rec.a.trigger.rdTok, evt) });   // P31f: "that many" tokens of the batch
    { const dt = rec.a.trigger.event === 'state_trigger' && rec.a.trigger.rdState ? P31F.state_trigger.diceTotal(rec.a.trigger.rdState, evt) : null; if (dt != null) { ctx.evt = Object.assign({}, evt, { amount: dt }); ctx.dice = [dt]; } }   // P31i: "one or more dice ... the result" = the roll's total
    // T287: "if you gained life this turn, … up to that many …" (Lathiel, the Bounteous Dawn): with no amount of its own event,
    // "that many" is the life the condition counts, the controller's life gained this turn
    { const c = rec.a.trigger && rec.a.trigger.condition, cr = c && c.text ? RB.read(c) : null;
      if (cr && cr.k === 'turn' && cr.what === 'gained' && !cr.neg && !(evt && evt.amount != null)) ctx.evt = Object.assign({}, evt, { amount: this.lifeGainTurn || 0 }); }
    if (evt && evt.monstrousX != null) ctx.x = evt.monstrousX;        // "when it becomes monstrous": X is the monstrosity X (701.37b)
    // T259: "When you next cast a spell with {X} in its mana cost this turn, … gain half X life" (Brass Infiniscope): a cast
    // trigger about a spell with {X} in its mana cost: X is that spell's X (107.3, the value chosen as it was cast)
    if (evt && evt.obj && rec.a.trigger.event === 'cast_spell' && ctx.x == null && evt.obj.zone === 'stack') { const rc = rec.a.trigger.rdCast; if (rc && !rc.unread && rc.adj && rc.adj.xCost) ctx.x = evt.obj.castX || 0; }
    if (evt && evt.cycled && evt.cycleX != null && evt.obj === src) ctx.x = evt.cycleX;   // P50: "when you cycle this card, … X" (Shark Typhoon): the X of its cycling cost
    { const cy = q.carry || rec.carry; if (cy) { ctx.carried = true; for (const k of Object.keys(cy)) if (ctx[k] === undefined) ctx[k] = cy[k]; } }   // a delayed trigger: what its maker knew (T16: a "whenever … this turn" one, on its record)
    // "Whenever you copy a spell" (read/copy_spell.js rdCopyWatch): its words are the event, queued only by copyStackSpell
    if (rec.a.trigger.rdCopyWatch && !(evt && evt.copyWatch)) return null;
    const tc = TMAIN.condOf(rec) !== undefined ? TMAIN.condOf(rec) : rec.a.trigger.rdCopyWatch || restatedCond(rec) || etbCondRead(rec) || castCondRead(rec) || stepCondRead(rec) || landCondRead(rec) || tgtCondRead(rec) || drawCondRead(rec) || tapCondRead(rec) || lifeCondRead(rec) || discCondRead(rec) || ctrCondRead(rec) || glCondRead(rec) || p31fCondRead(rec) || leaveCondRead(rec) || atkCondRead(rec) || faceCondRead(rec) ? null : rec.a.trigger.condition;
    src.used = src.used || {};
    const doOnce = doOnceEachTurn(rec);       // "Do this only once each turn": it triggers each time; doing it is counted on resolution
    const once = rec.a.trigger.once_each_turn && !castNth(rec) && !(rec.a.trigger.rdLife && rec.a.trigger.rdLife.first) && !(rec.a.trigger.rdStep && rec.a.trigger.rdStep.first) && !(rec.a.trigger.rdMain && !rec.a.trigger.rdMain.unread) && !(rec.a.trigger.rdTgt && rec.a.trigger.rdTgt.first) && !(rec.a.trigger.rdDraw && rec.a.trigger.rdDraw.nth);   // P31b: 'their second card each turn' counts per drawer   // P31 "first upkeep each turn": per table turn, in fits      // "their first … spell each turn" counts per caster (P29 nth)
    if (once && !doOnce && src.used['t' + rec.idx] === this.turnKey) return null;
    if (rec.check && !rec.check(this, ctx)) return null;       // a keyword's own "if"
    // P47: "…is turned face up, if it's a creature" (read/trigger_face.js ifCreature): checked again as it resolves (603.4)
    if (rec.a.trigger.rdFace && rec.a.trigger.rdFace.ifCreature && !rec.keyword && !(evt && evt.obj && evt.obj.zone === 'battlefield' && (evt.obj.home || this).isCreature(evt.obj))) return null;
    if (tc && !konrad(rec, 'creature_card_gy')) {      // Syr Konrad's "condition" is the rest of his trigger, read in _emit
      const r = F.condition(this, tc, ctx);
      if (r === null) { this.skip(src.def.frontName || src.def.name, 'trigger condition: ' + tc.text); return null; }
      if (!r) return null;
    }
    if (once && !doOnce) src.used['t' + rec.idx] = this.turnKey;
    return ctx;
  }
  /**
   * "You may exert this creature as it attacks. When you do, …" (rule 701.39). The AI exerts it when its pilot says the
   * bonus is worth the missed untap (pilot.exertWanted; not again this turn when the card says "if it hasn't been
   * exerted this turn"); the "when you do" trigger happens
   * only in a combat the creature was exerted in. Returns false (it does not trigger), a copy of the trigger with its
   * exert condition settled, or null for any other trigger. HumanGame asks the person instead (driver exertStep).
   */
  _exertGate(q) {
    // P55e: a trigger of an exert wording read/keyword.js leaves unread ("whenever you exert a creature"): a gap, nothing done
    if (q && q.src && q.src.def && q.rec && RKW.exertUnreadRec(q.src.def, q.rec)) { this.skip(q.src.def.name, 'exert not read: ' + String(q.rec.a.text || '').slice(0, 80)); return false; }
    if (!exertTrigger(q)) return null;
    const src = q.src, now = this.turnKey + ':' + (this.combat ? this.combat.index : 0);
    if (src.exertNow !== now) {
      if (src.exertNo === now) return false;
      if (src.exertedKey === this.turnKey && exertOncePerTurn(q)) return false;
      // the pilot's call (pilot.js exertWanted, ablation key exert): the bonus against the missed untap
      const plan = this.attackPlan && this.attackPlan.get ? this.attackPlan.get(src) : null;
      const target = plan && plan.game ? { life: plan.game.you.life } : null;
      if (this.pilot && this.pilot.exertWanted && !this.pilot.exertWanted(this, src, target, this.combat ? this.combat.attackers : [])) { src.exertNo = now; return false; }
      src.frozen = true; src.exerted = true; src.exertedKey = this.turnKey; src.exertNow = now;
      this.note(`    ${src.def.name} is exerted as it attacks`); this.dirty();
    }
    return exertSettled(q);
  }
  _resolveTrigger(q, ctx) {
    const x = this._exertGate(q);
    if (x === false) return;
    const { src, rec } = x || q;
    if (src && src.def) this.exercise(src.def);
    // An "if" clause is checked again as the ability resolves.
    const tc = TMAIN.condOf(rec) !== undefined ? TMAIN.condOf(rec) : rec.a.trigger.rdCopyWatch || restatedCond(rec) || etbCondRead(rec) || castCondRead(rec) || stepCondRead(rec) || landCondRead(rec) || tgtCondRead(rec) || drawCondRead(rec) || tapCondRead(rec) || lifeCondRead(rec) || discCondRead(rec) || ctrCondRead(rec) || glCondRead(rec) || p31fCondRead(rec) || leaveCondRead(rec) || atkCondRead(rec) || faceCondRead(rec) ? null : rec.a.trigger.condition;
    if (this.table && tc && !konrad(rec, 'creature_card_gy') && F.condition(this, tc, ctx) !== true) return;
    if (effects.fizzles(this, ctx)) { this.note(`  ↳ ${src.def.name}'s trigger fizzles (no legal target)`); return; }
    const rk = 'r' + rec.idx + ':' + this.turnKey;
    src.used = src.used || {};                                 // the source may have left the battlefield since
    ctx.resolveCount = src.used[rk] = (src.used[rk] || 0) + 1;
    if (this.opts.trace && !src.def.isToken) this.note(`  ↳ ${src.def.name} triggers (${rec.keyword ? rec.a.text.toLowerCase() : aliasOf(rec) || rec.a.trigger.event})`);
    if (aliasOf(rec) === 'leaves_gy' || rec.a.trigger.event === 'leaves_graveyard') this._gyLeft = false;
    if (!rec.delayed && !rec.granted) this.armLater(src, rec, ctx, 'pre');
    if (doOnceEachTurn(rec)) {
      if (src.used['t' + rec.idx] === this.turnKey) { this.note(`    ${src.def.name}: already done this turn`); return; }
      if (rec.run ? rec.run(this, ctx) : effects.run(this, rec.a.effects, ctx)) src.used['t' + rec.idx] = this.turnKey;
    }
    else if (rec.run) rec.run(this, ctx); else effects.run(this, rec.a.effects, ctx);
    if (!rec.delayed && !rec.granted) this.armLater(src, rec, ctx, 'post');   // "… this turn" triggers the ability makes (603.7c)
    this.sba();
  }
  /**
   * "Whenever this creature becomes the target of a spell [or ability]" (Goldspan Dragon): each permanent a spell, an
   * ability, a copy or a change of target now aims at, on its own side. `spell` is the spell object, or null for an ability.
   */
  becameTargets(objs, spell, ctx) {
    if (!spell && ctx && ctx.trigger && ctx.abilityText && !/\btargets?\b/i.test(ctx.abilityText.replace(/^[^,]*,/, ''))) return;
    if (objs && objs.length && ctx) WARD.trigger(this, objs, ctx);
    // P31e: a crime (701.?: targeting an opponent, anything an opponent controls, or a card in an opponent's graveyard), once
    // per spell or ability, on the player whose spell or ability it is (read/trigger_commits_crime.js)
    {
      let crime = (objs || []).some(x => x && !x.kind && x.def && ((x.zone === 'battlefield' && (x.home || this) !== this) || (x.zone === 'graveyard' && (x.home || this) !== this)));
      if (!crime && ctx && ctx.tpPick) for (const p of ctx.tpPick.values()) if (p && p.opp) crime = true;
      if (!crime && ctx && ctx.picked) for (const xs of ctx.picked.values()) for (const p of xs || []) if (p && ((p.player && p.player !== this) || (p.def && (p.home || this) !== this && (p.zone === 'battlefield' || p.zone === 'graveyard')))) crime = true;
      if (crime) this.crimeKey = this.table ? this.table.turnId() : this.turnKey;   // "as long as you've committed a crime this turn" (filter.js turn/crime)
      if (crime && this.listens('commits_crime')) this.emit('commits_crime', { controller: 'you', spell: spell || null });
    }       // ward (702.21): one trigger per instance, on the warded permanent's controller; sits on the same event as read/trigger_becomes_target.js
    if (!this.listens('becomes_target')) return;
    // A triggered ability whose words name no target has none (115.1): "that creature" is the event's object, picked for the
    // effect, not targeted (Willbreaker, Fractured Loyalty would otherwise set themselves off for ever).
    // P31b (read/trigger_becomes_target.js): each permanent and each player aimed at becomes the target, on its controller's
    // side (Table#forward gives the others the event as an opponent's); what aims at it and who controls that ride along, and
    // each object keeps this turn's list (TBT.firstFits: "for the first time each turn").
    const perms = [...new Set(objs || [])].filter(x => x && !x.kind && !x.player && x.zone === 'battlefield' && x.def);
    const players = new Set();
    if (ctx && ctx.tpPick) for (const p of ctx.tpPick.values()) { if (!p) continue; const h = p.self ? this : p.opp ? (p.opp.game || p.opp) : null; if (h && h.emit) players.add(h); }
    if (ctx && ctx.picked) for (const xs of ctx.picked.values()) for (const p of xs || []) if (p && p.player && p.player.emit) players.add(p.player);
    // a spell on the stack aimed at ("target creature spell": Surrak's "or a creature spell you control"), on its controller's side
    const spells = [];
    if (ctx && ctx.picked) for (const xs of ctx.picked.values()) for (const it of xs || []) if (it && it.kind === 'spell' && it.obj && it.obj.zone === 'stack' && !it.copy && it.obj.def && !spells.some(s => s.obj === it.obj)) spells.push({ obj: it.obj, h: it.g || it.obj.home || this });
    if (!perms.length && !players.size && !spells.length) return;
    const entry = { spell: spell || null, ability: spell ? null : ctx && ctx.trigger ? 'triggered' : 'activated', caster: this, copy: !!(spell && spell.isCopy), aimed: perms.concat([...players], spells.map(s => s.obj)) };
    const turn = this.table ? this.table.turnId() : this.turnKey;
    const logOf = x => { if (!x.tgtLog || x.tgtLog.turn !== turn) x.tgtLog = { turn, list: [] }; x.tgtLog.list.push(entry); return x.tgtLog.list; };
    for (const x of perms) { const h = x.home || this; h.emit('becomes_target', Object.assign({ obj: x, controller: 'you', itemCtx: ctx || null, entry, log: logOf(x) }, entry)); }
    for (const h of players) h.emit('becomes_target', Object.assign({ player: h, controller: 'you', itemCtx: ctx || null, entry, log: logOf(h) }, entry));
    for (const { obj: x, h } of spells) if (h.emit && h.listens && h.listens('becomes_target')) h.emit('becomes_target', Object.assign({ obj: x, controller: 'you', itemCtx: ctx || null, entry, log: logOf(x) }, entry));
  }
  /** The permanents an announced ctx aims at. */
  aimedBy(ctx) { return ctx && ctx.picked ? [...ctx.picked.values()].flat().filter(x => x && !x.kind) : []; }
  /** An activated ability: at a table it goes on the stack; in a goldfish it resolves at once. */
  _ability(src, label, effs, ctx) {
    const T = this.table;
    if (!T) { effects.run(this, effs, ctx); return; }
    effects.announce(this, effs, ctx);
    this.becameTargets(this.aimedBy(ctx), null, ctx);
    T.push({ kind: 'ability', g: this, src, label, effs, ctx, resolve: () => {
      if (effects.fizzles(this, ctx)) { this.note(`    ${label}'s ability fizzles (no legal target)`); return; }
      // P33g: "if this is the third time this ability has resolved this turn" (Inner-Flame Igniter): an activated ability's own
      // count (a trigger's is set in _resolveTrigger); per object (400.7: a new object after a zone change) and per ability
      if (ctx.activated && src && ctx.resolveCount == null && Array.isArray(effs)) { const k = (this.table ? this.table.turnId() : this.turnKey) + ':' + (src.moves || 0); src.resN = src.resN || new Map(); const r = src.resN.get(effs); const n = r && r.k === k ? r.n + 1 : 1; src.resN.set(effs, { k, n }); ctx.resolveCount = n; }
      effects.run(this, effs, ctx); this.sba();
    } });
  }

  // ── mana ──────────────────────────────────────────────────────────────────
  /**
   * Cascade: exile from the top until a nonland card with lesser mana value; cast it free (the pilot
   * declines only a card that would do nothing), then the rest go to the bottom in a random order.
   * "As you cascade, you may put a land card from among the exiled cards onto the battlefield tapped" (Averna).
   */
  /** Ripple N (702.60a): reveal the top N (may), cast the same-named ones free (may), the rest to the bottom in any order. */
  ripple(obj, n) {
    const lib = this.you.library;
    if (!lib.length) return;
    if (this.pilot.chooseMay && !this.pilot.chooseMay(this, { src: obj }, `ripple ${n}: reveal the top ${n} cards of your library`)) { this.note(`    ripple: ${obj.def.name}, does not reveal`); return; }
    const shown = lib.slice(0, n);
    this.revealed(shown, 'library'); this.note(`    ripple ${n}: reveals ${shown.map(o => o.def.name).join(', ') || 'nothing'}`);
    for (const c of shown) {
      if (c.def.name !== obj.def.name || c.zone !== 'library') continue;
      const info = this.castable(c, 'free');
      if (info && (!this.pilot.chooseMay || this.pilot.chooseMay(this, { src: c }, `cast ${c.def.name} without paying its mana cost`))) { this.note(`    ripple: casts ${c.def.name}`); this.cast(c, info); }
    }
    const rest = shown.filter(c => c.zone === 'library' && lib.includes(c));
    for (const c of rest) { lib.splice(lib.indexOf(c), 1); lib.push(c); }
  }
  cascade(obj) {
    const mv = obj.def.mv, exiled = [];
    let hit = null;
    while (this.you.library.length) {
      const c = this.you.library[0];
      this.move(c, 'exile'); exiled.push(c);
      if (!c.def.isLand && c.def.mv < mv) { hit = c; break; }
    }
    this.note(`    cascade: exiles ${exiled.length} card${exiled.length === 1 ? '' : 's'}${hit ? ', hits ' + hit.def.name : ', no hit'}`);
    // effect coverage: the card's own cascade text (read/exile.js hands it here, form 'by' cascade) is what just ran
    if (COV.COV.on && exiled.length) for (const k of ['triggers', 'statics']) for (const rec of obj.def[k] || []) if ((rec.a.effects || []).some(e => e.op === 'exile' && e.rd && e.rd.by === 'cascade')) for (const e of rec.a.effects) COV.paid(e, this);
    if (this.bf.some(o => /as you cascade, you may put a land card from among the exiled cards onto the battlefield tapped/i.test(o.def.text || ''))) {
      const land = exiled.find(c => c.def.isLand && c.zone === 'exile');
      if (land) { this.note(`    …puts ${land.def.name} onto the battlefield tapped`); this.move(land, 'battlefield', { tapped: true }); }
    }
    if (hit) {
      const info = this.castable(hit, 'free');
      if (info && (!this.pilot.castCascade || this.pilot.castCascade(this, hit))) { hit.castFree = true; this.cast(hit, info); }
    }
    const rest = exiled.filter(c => c.zone === 'exile');
    this.shuffle(rest);
    for (const c of rest) this.move(c, 'library', { bottom: true });
    this.flush();
  }
  /**
   * As Foretold (read/cost.js by 'free_once'): the source on this seat's battlefield, not yet used this turn, that lets obj
   * be cast for {0}: obj's mana value is at most the source's counters of its kind, and obj is the best such spell (the
   * highest mana value the pilot would cast, from hand or the command zone), so the once-a-turn use is not wasted.
   */
  /**
   * T37: the alternative costs permanents of ours give the spells we cast (read/cost.js by 'granted'; 118.9, 601.2b): Fist of
   * Suns' {W}{U}{B}{R}{G}, Demon of Fate's Design's life equal to the mana value (once during each of our turns, per source).
   * [{ src, cost, once }] for this card from the hand or the command zone (commander tax added, 903.8). Never forced: the
   * caster picks mode 'granted' (Game#castable) or not.
   */
  grantedAlts(obj) {
    const d = obj && obj.def;
    if (!d || d.isLand || (obj.zone !== 'hand' && obj.zone !== 'command')) return [];
    const out = [];
    for (const o of this.bf) for (const r of o.def.statics || []) {
      for (const e of (r.a && r.a.effects) || []) {
        // T326: "You may pay eight {E} rather than pay the mana cost for permanent spells you cast" (Nissa, Worldsoul Speaker)
        if (e && e.op === 'play_from_zone') { const ea = RC.energyAlt(r.a && r.a.text); if (!ea || !this.active(o, r) || (ea.perm && !d.isPermanent) || ((this.you.pcounters || {}).energy || 0) < ea.energy) continue;
          const cost = Object.assign(parseCost(''), { energy: ea.energy, raw: ea.energy + ' energy' }); if (obj.zone === 'command') { const n = this.commander2 ? obj.cmdCasts || 0 : this.you.commanderCasts; cost.generic += 2 * n; }
          out.push({ src: o, cost, once: false }); continue; }
        if (!e || e.op !== 'cost_reduction') continue;
        const rk = RC.read(e, r.a, o.def);
        if (!rk || rk.by !== 'granted' || !this.active(o, r)) continue;
        if (rk.kinds && !(rk.kinds.types.every(t => d.types.has(t)) && rk.kinds.subs.every(x => (d.subLc || []).includes(x) || (d.subLc || []).includes(x.replace(/s$/, '')) || !!d.changeling))) continue;
        if (rk.handOnly && obj.zone !== 'hand') continue;
        if (rk.once && (o.grantKey === this.turnKey || (this.table && this.table.active !== this))) continue;
        const cost = rk.life === 'mv' ? Object.assign(parseCost(''), { life: d.mv || 0 }) : parseCost(rk.mana);
        if (obj.zone === 'command') { const n = this.commander2 ? obj.cmdCasts || 0 : this.you.commanderCasts, tl = RC.taxLife(d); if (tl != null) cost.life = (cost.life || 0) + tl * n; else cost.generic += 2 * n; }   // (T214: Liesa)
        out.push({ src: o, cost, once: !!rk.once });
      }
    }
    return out;
  }
  freeOnceSrc(obj) {
    const d = obj.def;
    if (!d || d.isLand || d.noCost || !(d.mv > 0)) return null;
    // T248: from exile (Tlincalli Hunter): the first spell of its kind its controller casts from exile each turn, per source
    if (obj.zone === 'exile') {
      for (const o of this.bf) { const rk = freeOnce(o.def); if (rk && rk.from === 'exile' && o.freeOnceKey !== this.turnKey && (!rk.kind || (rk.kind === 'noncreature' ? !d.isCreature : d.types.has(rk.kind)))) return o; }
      return null;
    }
    if (obj.zone !== 'hand' && obj.zone !== 'command') return null;
    for (const o of this.bf) {
      const rk = freeOnce(o.def);
      if (!rk || rk.from || o.freeOnceKey === this.turnKey) continue;
      const x = (o.counters || {})[rk.counter] || 0;
      if (d.mv > x) continue;
      let best = null;
      for (const c of this.you.hand.concat(this.you.command)) {
        const cd = c.def;
        if (!cd || cd.isLand || cd.noCost || !(cd.mv > 0) || cd.mv > x) continue;
        if (cd.isPermanent && cd.isLegendary && this.bf.some(b => b.def.name === cd.name)) continue;
        if (c !== obj && this.pilot.wouldCast && !this.pilot.wouldCast(this, c)) continue;
        if (!best || cd.mv > best.def.mv) best = c;
      }
      if (best === obj || (best && best.def.mv === d.mv)) return o;
    }
    return null;
  }
  /**
   * Darksteel Monolith: once each turn, one colourless spell from hand for {0}. The pilot spends it on the
   * best one — the colourless spell in hand that saves the most mana and can be cast at all.
   */
  monolithPick() {
    let best = null;
    for (const o of this.you.hand) {
      const d = o.def;
      if (d.isLand || !isColourless(d) || d.noCost) continue;
      if (d.isPermanent && d.isLegendary && this.bf.some(x => x.def.name === d.name)) continue;
      if (this.pilot.wouldCast && !this.pilot.wouldCast(this, o)) continue;
      if (!best || d.mv > best.def.mv) best = o;
    }
    return best;
  }
  /**
   * "Cast this spell only during the declare blockers step on an opponent's turn" (Illusionist's Gambit), "only during
   * combat", "only during your turn": the parts this engine's table steps can tell. Text it can't read is not refused.
   */
  /** Sorcery timing for this player (307.1): their own turn, a main phase, the stack empty (a goldfish: its main phases). */
  sorceryOk() {
    const T = this.table;
    if (!T) return this.phase === 'main1' || this.phase === 'main2';
    return T.active === this && (this.phase === 'main1' || this.phase === 'main2') && !T.stack.length && !this.combat;
  }
  /** This turn at the table (an extra turn is a new one): "a later turn" (plot, warp). */
  turnMark() { const T = this.table; return T ? T.round + ':' + (T.active ? T.active.seat + ':' + (T.active.turnSeq || 0) : '-') : String(this.turnSeq || 0); }
  /** Mark a card in its owner's exile as plotted (702.170c-d) and let "when this card becomes plotted" trigger. */
  plot(obj, why) {
    const h = obj.home || this;
    obj.plotted = h.turnMark();
    h.note(`    ${obj.def.name} becomes plotted${why ? ' (' + why + ')' : ''}: its owner may cast it as a sorcery on a later turn without paying its mana cost`);
    h.emit('plotted', { obj });
  }
  /** "Cast this spell only during …" (read/restriction.js timingOf: r.rd.timing): the plain reason it can't be cast now, or null. */
  castTimingWhy(r, name) {
    const tm = r && (r.rd ? r.rd.timing : RS.timingOf(r.text || r));
    if (!tm) return null;
    if (tm.unread) return `${name || 'This spell'} has a casting time the engine does not read`;
    const T = this.table, ag = T ? T.active : (this.phase === 'opp' ? null : this), mine = ag === this;
    const ph = ag ? ag.phase : this.phase, inCombat = !!(ag && ph === 'combat' && ag.combat), step = T ? T.step : null;
    const blocked = !!(inCombat && ag.combat.blocked), declared = !!(inCombat && ag.combat.declared);
    const say = w => `${name || 'This spell'} can be cast only ${w}`;
    if (tm.notEarly && mine && this.turn <= tm.notEarly) return `${name || 'This spell'} can't be cast during your first ${tm.notEarly} turns of the game`;
    if (tm.turn === 'yours' && !mine) return say('during your turn');
    if (tm.turn === 'opp' && mine) return say("during an opponent's turn");
    switch (tm.when) {
      case 'combat': if (!inCombat) return say('during combat'); break;
      case 'before_blockers': if (!inCombat || blocked) return say('during combat before blockers are declared'); break;
      case 'after_blockers': if (!blocked) return say('during combat after blockers are declared'); break;
      case 'declare_blockers': if (!(inCombat && step === 'blockers')) return say('during the declare blockers step'); break;
      case 'declare_attackers': if (!(inCombat && step === 'attackers')) return say('during the declare attackers step'); break;
      case 'before_damage': if (!(['upkeep', 'draw', 'main1'].includes(ph) || (inCombat && step !== 'damage'))) return say('before the combat damage step'); break;
      case 'after_combat': if (!(['main2', 'end'].includes(ph) && ag && ag.combatsBegun)) return say('after combat'); break;
      case 'before_attackers': if (!(['upkeep', 'draw', 'main1'].includes(ph) || (ph === 'combat' && !declared))) return say('before attackers are declared'); break;
      case 'after_upkeep': if (['untap', 'upkeep'].includes(ph)) return say("during an opponent's turn after their upkeep step"); break;
      case 'turn_before_blockers': if (!(['upkeep', 'draw', 'main1'].includes(ph) || (ph === 'combat' && !blocked))) return say('before blockers are declared'); break;
      default: break;
    }
    if (tm.step === 'upkeep' && ph !== 'upkeep') return say(`during ${tm.turn === 'opp' ? "an opponent's" : 'your'} upkeep`);
    if (tm.step === 'end' && ph !== 'end') return say('during your end step');
    if (tm.attacked && !(inCombat && ag.combat.attackers.some(a => a.defending && a.defending.game === this))) return say("during the declare attackers step, and only if you've been attacked this step");
    return null;
  }
  castTimingOk(r) { return !this.castTimingWhy(r); }
  /** "Cast this spell only if …" / "You can't cast ~ unless …" (P44c, read/restriction.js onlyIfCard; fields only): why `obj`
   *  can't be cast now, or null. Decided before the spell is cast (ctx.beforeCast: "another spell this turn" counts others). */
  castOnlyIfWhy(r, obj, name) {
    const rd = RS.cardRead(r, obj.def), nm = name || obj.def.name;
    if (rd.form === 'by') return null;
    if (rd.form === 'tapped_target') return null;   // T155: Game#enchantOk keeps the Aura's hosts to tapped ones as it is cast
    if (rd.unread) return `${nm}: ${String(r.text || 'a casting restriction').replace(/\.$/, '').slice(0, 80)} (the engine does not check this)`;
    if (rd.form === 'targets') return this.allTargetsLegal(obj) ? null : `${nm} needs a legal choice for every one of its targets`;
    if (rd.form === 'timing') return this.castTimingWhy({ rd: { timing: rd.timing } }, nm);
    if (rd.form === 'cond') {
      const v = F.condition(this, { text: rd.when.branch }, { src: obj, beforeCast: true }) === true;
      return (rd.when.on ? v : !v) ? null : `${nm}: ${String(r.text || '').replace(/^[^—]*— /, '').replace(/\.$/, '')} — not now`;
    }
    return `${nm}: a casting restriction the engine does not read`;
  }
  /** Decimate: every "target X" of the spell has something on the battlefield it may point at (a different one each). */
  allTargetsLegal(obj) {
    const effs = (obj.def.statics || []).flatMap(r => (r.a && r.a.effects) || []).filter(e => e.target && e.target.object && !e.target.object.all && e.target.n_targets);
    const used = new Set(), all = this.bf.concat(this.foreignBf());
    for (const e of effs) {
      const f = Object.assign({}, e.target.object, { all: false });
      const ok = all.find(o => !used.has(o) && F.matches(o.home || this, Object.assign({}, f, { controller: null }), o, obj) && !((o.home && o.home !== this) && (this.hasKw(o, 'hexproof') || this.hasKw(o, 'shroud'))));
      if (!ok) return false;
      used.add(ok);
    }
    return true;
  }
  /**
   * Strive: what its extra targets could be — the first "any number of target" effect's candidates worth it.
   * T277: legal = every permanent the target words allow, any controller's (the person's count, 601.2c); without it the AI's
   * candidates worth it (its own for a counter / pump, the opponents' otherwise).
   */
  striveCands(obj, legal) {
    const e = (obj.def.statics || []).flatMap(r => (r.a && r.a.effects) || []).find(x => x.target && x.target.object && !x.target.object.all);
    // T29: damage to "any number of targets" (Fireball): each opponent and each creature or planeswalker an opponent controls
    // T184: strive over "any number of target opponents" (Call the Coppercoats): each living opponent
    if (!e && (obj.def.statics || []).some(r => ((r.a && r.a.effects) || []).some(x => x.target && x.target.who === 'target_opponent' && x.target.up_to && x.target.n_targets == null))) return this.livingOpps().map(p => ({ opp: p }));
    if (!e) { const d = (obj.def.statics || []).flatMap(r => (r.a && r.a.effects) || []).find(x => x.op === 'damage' && x.rd && x.rd.aim && x.rd.aim.n === 'any');
      return d ? (this.livingOpps ? this.livingOpps() : []).map(p => ({ opp: p })).concat(this.foreignBf().filter(o => this.isCreature(o) || o.def.types.has('planeswalker'))) : []; }
    const f = Object.assign({}, e.target.object, { controller: null, all: false });
    const mine = /^(put_counter|pump|grant_keyword|grant_ability|untap|regenerate|protect)$/.test(e.op) || e.target.object.controller === 'you';   // (T184: "target creatures you control", Twinflame)
    if (legal) { const ctl = e.target.object.controller; return (ctl === 'opp' ? [] : this.bf).concat(ctl === 'you' ? [] : this.foreignBf()).filter(o => F.matches(o.home || this, f, o, obj)); }
    let cs = (mine ? this.bf : this.foreignBf()).filter(o => F.matches(this, f, o, obj));
    if (/^double the number of \+1\/\+1 counters/i.test(String((e.n && e.n.formula) || '').trim())) cs = cs.filter(o => ((o.counters || {})['+1/+1'] || 0) > 0);
    return cs;
  }
  striveCost(d) { return striveCost(d); }
  /** The keywords of a damage source: a permanent's as they are now, anything else (a spell, a card that left) as printed. */
  srcKw(src) {
    if (!src || !src.def) return EMPTY_KW;
    if (src.zone === 'battlefield' && !src.oppOwned) return (src.home || this).chars(src).keywords;
    // T194: a spell's damage keywords its controller's statics give it ("Instant and sorcery spells you control have lifelink /
    // deathtouch": read/grant_keyword.js spell_kw; Radiant Scrollwielder, Pestilent Spirit, Soulfire Grand Master)
    if (src.zone === 'stack' && src.def.types && !src.def.isPermanent) { const h = src.home && src.home.you ? src.home : this, add = SPELL_DMG_KW.filter(k => !(src.def.keywords || EMPTY_KW).has(k) && h.spellKw(src, k));
      if (add.length) return new Set([...(src.def.keywords || EMPTY_KW).keys(), ...add]); }
    // T289: a damage keyword a cast trigger gave this spell or its copy ("those spells gain wither": effects spellGains)
    if (!src.def.isPermanent && src.gainedKws && (src.zone === 'stack' || src.isCopy)) { const add = [...src.gainedKws].filter(k => SPELL_GAINED_DMG_KW.includes(k)); if (add.length) return new Set([...(src.def.keywords || EMPTY_KW).keys(), ...add]); }
    return src.def.keywords || EMPTY_KW;
  }
  /**
   * Damage dealt to a creature by `src` (CR 120.3): prevention first (shieldCreature), then the result. Every
   * noncombat site calls this; combat (Table#duel) calls markDamage with what it worked out. Returns the damage dealt.
   */
  damageCreature(o, n, src, info) {
    if (!(n > 0) || !o || o.zone !== 'battlefield') return 0;
    if (!(info && info.noPrevent) && !(this.table && this.table.unpreventable(src && src.home, !!(info && info.combat), src))) {   // + Sunspine Lynx (Table#unpreventable)                                               // "this damage can't be prevented" (615.12)
      // Protection (702.16e): damage from a source of a quality it is protected from is prevented (the creature's text, Auras, Equipment, granted).
      if (src && src.def && (o.home || this) && require('./table').protectedFrom(o.home || this, o, src)) { this.note(`    damage from ${src.def.name} to ${o.def.name} is prevented (protection)`); return 0; }
    }
    // prevention shields and redirection (prevent.js: fields read by read/prevent_damage.js); unpreventable damage is still redirected
    n = PV.apply(this, n, src, { obj: o }, info || (info = {}));
    if (!(n > 0)) return 0;
    if (!(info && info.noPrevent) && !(this.table && this.table.unpreventable(src && src.home, !!(info && info.combat), src)) && this.shieldCounter(o, 'damage')) return 0;   // a shield counter (122.1c)
    this.noteDealt(src, o, null, n, false);
    this.noteDamage(o, src);
    const kw = this.srcKw(src);
    this.markDamage(o, n, { counters: kw.has('infect') || kw.has('wither'), deathtouch: kw.has('deathtouch'), by: (src && src.home) || this });
    // Lifelink (702.15b): damage dealt by the source makes its controller gain that much life, whatever it is dealt to.
    if (kw.has('lifelink') && src) (src.home && src.home.you ? src.home : this).linkGain(src, n, info && info.step);
    return n;
  }
  /**
   * Damage that is being dealt to a creature (after prevention): from a source with wither or infect it is that
   * many -1/-1 counters (120.3d, 702.80a, 702.90b), otherwise it is marked (120.3e). From a source with deathtouch
   * the creature is destroyed at the next state-based check (704.5h) whatever the amount. how.by: the Game of the source's
   * controller (the counters are put by them); default `this`, the Game this is called on.
   */
  markDamage(o, n, how) {
    if (!(n > 0) || !o || o.zone !== 'battlefield') return;
    const h = o.home || this;
    if (how && how.counters) h.addCounter(o, '-1/-1', n, { by: how.by || this }); else   // 122.6a: the source's controller puts them (Nest of Scarabs)
    o.damage = (o.damage || 0) + n;
    if (how && how.deathtouch) o.deathtouched = true;
    h.dirty();
  }
  /**
   * Damage to a noncreature planeswalker (loyalty counters) or battle (defense counters) from `src` (120.3c, 120.3h): it is
   * recorded as damage this turn (Game#noteDamage: "a planeswalker that was dealt damage this turn"), and a source with
   * lifelink gains its controller that much life (702.15b). Returns the damage dealt.
   */
  damagePermanent(o, n, src, info) {
    if (!(n > 0) || !o || o.zone !== 'battlefield' || !o.counters) return 0;
    const k = o.counters.loyalty != null ? 'loyalty' : o.counters.defense != null ? 'defense' : null;
    if (!k) return 0;
    if (!(info && info.noPrevent) && !(this.table && this.table.unpreventable(src && src.home, !!(info && info.combat), src))) {   // + Sunspine Lynx (Table#unpreventable)
      // protection (702.16e) prevents damage to any permanent, a planeswalker's too
      if (src && src.def && require('./table').protectedFrom(o.home || this, o, src)) { this.note(`    damage from ${src.def.name} to ${o.def.name} is prevented (protection)`); return 0; }
    }
    n = PV.apply(this, n, src, { obj: o }, info || (info = {}));
    if (!(n > 0)) return 0;
    if (!(info && info.noPrevent) && !(this.table && this.table.unpreventable(src && src.home, !!(info && info.combat), src)) && this.shieldCounter(o, 'damage')) return 0;   // a shield counter (122.1c)
    o.counters[k] = Math.max(0, o.counters[k] - n);
    this.noteDealt(src, o, null, n, false);
    this.noteDamage(o, src);
    if (src && this.srcKw(src).has('lifelink')) ((src.home && src.home.you) ? src.home : this).linkGain(src, n, info && info.step);
    (o.home || this).dirty();
    return n;
  }
  /** Damage to you from `src`: poison counters from a source with infect (120.3b), else life loss. Returns the amount. */
  damageYou(n, src, info) {
    // protection from everything (702.16e): no damage from any source; a life total that can't change still takes damage
    // (infect, lifelink, "was dealt damage" see it) but loses no life (loseLife).
    if (!(n > 0)) return 0;
    if (!(info && info.noPrevent) && !(this.table && this.table.unpreventable(src && src.home, !!(info && info.combat), src))) {   // + Sunspine Lynx (Table#unpreventable)                                               // "this damage can't be prevented" (615.12)
      if (this.you.protected || this.playerProtFrom(src)) return 0;
    }
    // prevention shields and redirection (prevent.js), whoever the source is
    n = PV.apply(this, n, src, { pl: this }, info || (info = {}));
    if (!(n > 0)) return 0;
    // a doubler of this player's ("…to a permanent or player": City on Fire) also doubles what its own sources deal to it
    if (info && info.damage && !info.noMod) n = this.modDamage(n, src, { self: true });
    n = PV.floor(this, n);                                                       // Worship: "…reduces it to 1 instead"
    if (!(n > 0)) return 0;
    this.noteDealt(src, null, this, n, false);
    hurt(this.you, this.dmgKey(), n);
    if (src) src.dealtKey = this.dmgKey();
    const kw = this.srcKw(src);
    if (kw.has('infect') || this.damageAsInfect()) { if (this.playerCounterBan()) return n; this.you.poison = (this.you.poison || 0) + n; this.dirty(); this.note(`    ${this.name} gets ${n} poison counter${n > 1 ? 's' : ''}`); const sc = (src && src.home) || this; sc.emit('player_counter', { player: this, kind: 'poison', amount: n, by: sc, controller: 'you' }); }
    else if (!this.dmgNoLoss()) this.loseLife(n);   // (T215: Archon of Coronation)
    if (kw.has('lifelink') && src) (src.home && src.home.you ? src.home : this).linkGain(src, n, info && info.step);
    return n;
  }
  /**
   * Damage dealt (CR 120), for the "deals damage" / "is dealt damage" triggers (damage-events.js): `to` an object, or `pl` a
   * player (a Game, or a goldfish opponent's record). Damage dealt at the same time is one batch (Game#dmgBatch); outside
   * one, each amount is its own event. Prevented damage never gets here.
   */
  noteDealt(src, to, pl, amount, combat, step) {
    if (!(amount > 0)) return;
    const T = this.table || this;
    const srcCtl = src && src.home && src.home.you ? src.home : this;
    // "red sources you controlled dealt N or more noncombat damage this turn" (Temple of Power): counted per controller, per turn
    if (!combat && src && src.def && (src.def.colors || []).includes('R')) { const k = this.table ? this.table.turnId() : this.turnKey; if (srcCtl.redNcKey !== k) { srcCtl.redNcKey = k; srcCtl.redNc = 0; } srcCtl.redNc += amount; }
    // "if a player was dealt 6 or more combat damage this turn" (Sidequest: Play Blitzball): combat damage each player took this turn
    if (combat && !to && pl) { const rr = pl.game ? pl.game.you : pl.you ? pl.you : pl, k = this.dmgKey(); if (rr && typeof rr === 'object') { if (rr.cmbKey !== k) { rr.cmbKey = k; rr.cmbN = 0; } rr.cmbN += amount; } }
    const r = { src: src || null, srcCtl, by: this, to: to || null, pl: to ? null : pl, amount, combat: !!combat, step: step || null, first: to ? to.hurtKey !== this.dmgKey() && !(T.dmgOpen || []).some(x => x.to === to) : true };
    // Excess damage (120.4a): what is beyond lethal damage for a creature (1 from a deathtouch source; the damage already
    // marked counts, this batch's earlier records too), beyond its loyalty for a planeswalker, beyond its defense for a battle;
    // for a permanent that is more than one of them, beyond the greatest. Worked out before the damage is marked.
    if (to && to.zone === 'battlefield') {
      const h = to.home || this, ch = h.chars(to), before = (T.dmgOpen || []).filter(x => x.to === to).reduce((n, x) => n + x.amount, 0);
      const needs = [];
      if (h.isCreature(to)) { const left = Math.max(0, ch.toughness - (to.damage || 0) - before); needs.push(to.deathtouched || !left ? 0 : this.srcKw(src).has('deathtouch') ? 1 : left); }
      if (to.def.isPlaneswalker && to.counters && to.counters.loyalty != null) needs.push(Math.max(0, to.counters.loyalty - before));
      if (to.def.types && to.def.types.has('battle') && to.counters && to.counters.defense != null) needs.push(Math.max(0, to.counters.defense - before));
      if (needs.length) r.excess = Math.max(0, amount - Math.max(...needs));
    }
    // P33d: "if N or more damage was dealt to it this turn" (the Zuberas), "if that creature was dealt excess damage this turn" (Maarika)
    if (to) { const k = this.dmgKey(); if (to.dmgAmtKey !== k) { to.dmgAmtKey = k; to.dmgAmt = 0; } to.dmgAmt += amount; if (r.excess > 0) to.excessKey = k; }
    // P30: "a creature … that dealt combat damage to you this turn" (Witch-king of Angmar): the players each source hit in combat this turn
    if (combat && src && !to && pl) { const k = this.table ? this.table.turnId() : this.turnKey; if (!src.cdmgTo || src.cdmgTo.key !== k) src.cdmgTo = { key: k, to: new Set() }; src.cdmgTo.to.add(pl); }
    // T228: "if an opponent was dealt combat damage by a legendary creature this turn" (Blitzball): kept on the player hit
    if (combat && src && !to && pl && src.def && src.def.isLegendary) (pl.game || pl).legCdmgKey = this.table ? this.table.turnId() : this.turnKey;
    // P13b: "a creature that dealt damage to you this turn" (Spear of Heliod): any damage to a player, this turn
    if (src && !to && pl) { const k = this.table ? this.table.turnId() : this.turnKey; if (!src.dmgTo || src.dmgTo.key !== k) src.dmgTo = { key: k, to: new Set() }; src.dmgTo.to.add(pl); }
    // T326: "the greatest amount of damage dealt by a source to a permanent or player this turn" (Impact Resonance; read/amount.js
    // maxDmgTurn): each record is one source's damage to one recipient at one time, never added up across the turn
    { const k = this.table ? this.table.turnId() : this.turnKey; if (!T.maxDmg || T.maxDmg.key !== k) T.maxDmg = { key: k, n: 0 }; if (amount > T.maxDmg.n) T.maxDmg.n = amount; }
    if (T.dmgOpen) T.dmgOpen.push(r); else this.dispatchDamage([r]);
  }
  /** T66: which event a life loss belongs to (603.2c, "whenever one or more opponents lose life" triggers once per event): the
   *  damage being dealt at the same time (Game#dmgBatch), else the effect resolving now (effects.js runList: Table#effSeq);
   *  null = an event of its own. */
  lifeBatch() { const T = this.table || this; if (T.dmgOpen) return T.dmgOpen; return T.resolving && T.effSeq ? 'e' + T.effSeq : null; }
  /** Run fn as one damage event: what it deals is dealt at the same time (one OPS call; one combat damage step). */
  dmgBatch(fn) {
    const T = this.table || this;
    if (T.dmgOpen) return fn();
    T.dmgOpen = [];
    let b;
    try { return fn(); } finally {
      b = T.dmgOpen; T.dmgOpen = null;
      if (T.linkOpen) { const m = T.linkOpen; T.linkOpen = null; for (const byStep of m.values()) for (const e of byStep.values()) e.h.gainLife(e.n); }   // lifelink: one gain per source and event
      if (b.length) this.dispatchDamage(b);
      if (T.sbaWanted && !T.resolveOpen) { T.sbaWanted = false; if (this.table) { for (const h of this.table.games) if (!h.eliminated) h.sba(); this.table.settle(); } else this.sba(); }
    }
  }
  /** A batch of damage records: every seat's "deals damage" / "is dealt damage" triggers that it sets off are queued. */
  dispatchDamage(batch) {
    if (!batch || !batch.length) return;
    const T = this.table, games = T ? T.games : [this];
    const steps = [...new Set(batch.map(r => r.step || ''))].sort((a, b) => (a === 'first' ? -1 : 0) - (b === 'first' ? -1 : 0));
    for (const st of steps) {
      const b = batch.filter(r => (r.step || '') === st);
      for (const h of games) if (!h.eliminated && !h.over) h._damageTriggers(b);
    }
  }
  _damageTriggers(b) {
    const c = this._refresh();
    const isDmg = ev => DMG_EVENTS.has(ev);
    for (const src of c.trig) {
      if (src.phasedOut) continue;
      for (const rec of src.def.triggers) {
        const ev = rec.a.trigger && rec.a.trigger.event;
        if (!isDmg(ev) || rec.keyword || aliasOf(rec) || !this.active(src, rec)) continue;   // an alias (Risona: combat_damage_to_you) is heard by _emit
        if (rec.gy ? src.zone !== 'graveyard' : src.zone !== 'battlefield' && !src.emblem) continue;   // (an emblem: the command zone, P24)
        { const sp0 = DE.spec(rec, src.def); if (sp0 && sp0.later) continue; }   // "… this turn": only as armed (Game#armLater)
        for (const evt of DE.instances(this, src, rec, b)) {
          evt.event = ev;
          this.queue.push({ src, rec, evt });
          // T191: Felix Five-Boots: a creature (you control) dealing combat damage to a player set this trigger off (603.2d)
          if (this.bf.includes(src) && (evt.records || []).some(r => r.combat && !r.to && r.pl && r.src && this.isCreature(r.src))) {
            const mine = evt.records.some(r => r.combat && !r.to && r.pl && r.srcCtl === this && r.src && this.isCreature(r.src));
            for (let i = (mine ? this.rules().cdmgTrigExtra || 0 : 0) + (this.rules().cdmgTrigExtraAny || 0); i > 0; i--) this.queue.push({ src, rec, evt });
          }
          // Harmonic Prodigy, Wizard's Staff, Delney: this source's triggers happen again.
          if (this.rules().srcTrigExtra) for (const x of this.rules().srcTrigExtra) {
            if (x.f || x.attached || x.selfOr) { if (XT.srcFits(this, x, src, F)) this.queue.push({ src, rec, evt }); continue; }   // P55d: read/extra_trigger.js
            if (x.another && x.src === src) continue;
            if (F.matches(this, x.filter, src, x.src)) this.queue.push({ src, rec, evt });
          }
        }
      }
    }
    // Delayed "whenever … deals combat damage … this turn / this combat" triggers an ability or spell made (Game#armLater)
    for (const d of this.laterTrigs('dmg')) for (const evt of DE.instances(this, d.src, d.rec, b)) {
      if (d.bound && !(evt.obj && d.bound.has(evt.obj) && d.bound.get(evt.obj) === (evt.obj.moves || 0))) continue;
      evt.event = d.rec.a.trigger.event; this.queue.push({ src: d.src, rec: d.rec, evt, carry: d.carry || undefined });
    }
    // Tamiyo's +1 (effects.js isDrawWatch): a delayed trigger of ours watching up to two creatures, until our next turn.
    if (this.dmgWatch && this.dmgWatch.length) {
      const T = this.table;
      this.dmgWatch = this.dmgWatch.filter(w => (this.turnSeq || 0) <= (w.seq || 0));   // "until your next turn": gone once our next turn has begun
      for (const w of this.dmgWatch) {
        const seen = new Set();
        for (const r of b) if (r.combat && r.amount > 0 && r.src && w.objs.has(r.src) && w.objs.get(r.src) === (r.src.moves || 0) && !seen.has(r.src)) {
          seen.add(r.src);
          this.queue.push({ src: w.src, rec: w.rec, evt: { obj: r.src, amount: r.amount, controller: 'you', event: 'delayed' } });
        }
      }
    }
    // Triggers an Equipment, Aura or lord gives in quotation marks ("equipped creature has 'whenever this creature deals damage …'").
    for (const k of this.grants('grantTriggers')) {
      if (k.holder || !isDmg(k.event) || k.src.neutered) continue;
      const holders = k.attached ? (k.src.attachedTo && k.src.attachedTo.zone === 'battlefield' && this.bf.includes(k.src.attachedTo) ? [k.src.attachedTo] : []) : this.bf.filter(o => F.matches(this, k.filter, o, k.src));
      for (const h of holders) if (!this.lostSince(h, k.src.ts)) for (const evt of DE.instances(this, h, k.rec, b)) { evt.event = k.event; this.queue.push({ src: h, rec: k.rec, evt }); }
    }
    // …and one a spell gave it in quotation marks, for a while (Arm with Aether: 'creatures you control gain "Whenever this
    // creature deals damage to an opponent, …" until end of turn'). "deals combat damage" is heard by _emit (obj.gained).
    const now = this.table ? this.table.turnId() : this.turnKey;
    for (const o of this.bf) if (o.gained && o.gained.length) for (const k of o.gained) {
      if (!isDmg(k.event) || k.event === 'deal_combat_damage' || k.entry !== (o.bfEntries || 0) || (k.ts && this.lostSince(o, k.ts))) continue;
      if (!(k.until == null || k.until === now || (k.until.by && (k.until.by.turnSeq || 0) === k.until.seq))) continue;
      for (const evt of DE.instances(this, o, k.rec, b)) { evt.event = k.event; this.queue.push({ src: o, rec: k.rec, evt }); }
    }
  }
  /**
   * Blockers are declared (509.1, 509.3): every seat's "blocks" / "becomes blocked" triggers that the declaration sets off
   * (block-events.js), and the keyword triggers flanking (702.25a), bushido (702.45a), rampage (702.23a), one per instance.
   * info = { ag: the attacking player's Game, pairs: [{ att, b, dg }] } — the declared blocks only (509.4).
   */
  dispatchBlocks(info) {
    if (!info || !info.pairs.length) return;
    if (info.ag.combat) info.ag.combat.blockPairs = info.pairs;
    // P13b: who blocked whom this turn, on each creature ("blocked or was blocked by …", filter.js)
    { const k = this.table ? this.table.turnId() : this.turnKey; const add = (a, b) => { if (!a.blkWith || a.blkWith.key !== k) a.blkWith = { key: k, set: new Set() }; a.blkWith.set.add(b); };
      for (const p of info.pairs) if (p.att && p.b) { add(p.att, p.b); add(p.b, p.att); p.att.blockedKey = k; p.b.blockingKey = k; } }   // P33g: "if it was blocked this turn", "attacked or blocked this turn"
    for (const h of this.table ? this.table.games : [this]) if (!h.eliminated && !h.over) h._blockTriggers(info);
  }
  _blockTriggers(info) {
    const c = this._refresh();
    const isBlk = ev => ev === 'block' || ev === 'becomes_blocked';
    for (const src of c.trig) {
      if (src.phasedOut || (src.zone !== 'battlefield' && !(src.emblem && src.zone === 'command'))) continue;   // (T305: a player's turn trigger kept as an emblem, Benefactor's Draught)
      for (const rec of src.def.triggers) {
        const ev = rec.a.trigger && rec.a.trigger.event;
        if (!isBlk(ev) || rec.keyword || aliasOf(rec) || !this.active(src, rec)) continue;
        for (const evt of BE.instances(this, src, rec, info)) {
          evt.event = ev;
          this.queue.push({ src, rec, evt });
          if (this.rules().srcTrigExtra) for (const x of this.rules().srcTrigExtra) {
            if (x.f || x.attached || x.selfOr) { if (XT.srcFits(this, x, src, F)) this.queue.push({ src, rec, evt }); continue; }   // P55d: read/extra_trigger.js
            if (x.another && x.src === src) continue;
            if (F.matches(this, x.filter, src, x.src)) this.queue.push({ src, rec, evt });
          }
        }
      }
    }
    // Triggers an Equipment, Aura or lord gives in quotation marks ("equipped creature has 'whenever this creature blocks …'").
    for (const k of this.grants('grantTriggers')) {
      if (!isBlk(k.event) || k.src.neutered) continue;
      const holders = k.attached ? (k.src.attachedTo && k.src.attachedTo.zone === 'battlefield' && this.bf.includes(k.src.attachedTo) ? [k.src.attachedTo] : []) : this.bf.filter(o => F.matches(this, k.filter, o, k.src));
      for (const h of holders) if (!this.lostSince(h, k.src.ts)) for (const evt of BE.instances(this, h, k.rec, info)) { evt.event = k.event; this.queue.push({ src: h, rec: k.rec, evt }); }
    }
    // Keyword triggers of this player's creatures.
    const mineNow = o => o.zone === 'battlefield' && this.bf.includes(o);
    const seen = new Set();
    for (const p of info.pairs) {
      // Flanking (702.25a): "Whenever a creature without flanking blocks this creature, the blocking creature gets -1/-1 until
      // end of turn." Each instance triggers (702.25b); a blocker with flanking does not set it off.
      if (mineNow(p.att) && this.hasKw(p.att, 'flanking') && !(p.dg.hasKw(p.b, 'flanking')))
        for (let i = this.kwInstances(p.att, 'flanking'); i > 0; i--) this.queue.push({ src: p.att, rec: FLANKING_REC, evt: { obj: p.att, other: p.b, controller: 'you', event: 'becomes_blocked' } });
      // Bushido N (702.45a): "Whenever this creature blocks or becomes blocked, it gets +N/+N until end of turn." Once a combat.
      // Rampage N (702.23a): "Whenever this creature becomes blocked, it gets +N/+N until end of turn for each creature
      // blocking it beyond the first." Once a combat; counted as it resolves (702.23b).
      for (const [o, ev] of [[p.att, 'becomes_blocked'], [p.b, 'block']]) {
        if (seen.has(o) || !mineNow(o)) continue;
        seen.add(o);
        for (const n of this.kwParams(o, 'bushido')) this.queue.push({ src: o, rec: BUSHIDO_REC, evt: { obj: o, n, controller: 'you', event: ev } });
        if (o === p.att) for (const n of this.kwParams(o, 'rampage')) this.queue.push({ src: o, rec: RAMPAGE_REC, evt: { obj: o, n, controller: 'you', event: ev, ag: info.ag } });
      }
    }
  }
  /** The N of each instance of a numbered keyword (bushido 2): the printed one read, a granted one null (recorded as a gap). */
  /**
   * The keyword triggers `o` has from GRANTED annihilator / extort / evolve instances (one record set per instance beyond a
   * printed one): cards.js keywordTriggerRecs. Null when none. Only looked at while some grant of those keywords exists.
   */
  kwTrigRecs(o) {
    if (o.zone !== 'battlefield' || o.neutered) return null;
    let out = null;
    for (const k of KW_TRIG) {
      if (!this.hasKw(o, k)) continue;
      const own = o.def.keywords.has(k) ? 1 : 0;
      const vals = k === 'annihilator' || k === 'renown' || k === 'frenzy' ? this.kwParams(o, k).slice(own) : new Array(Math.max(0, this.kwInstances(o, k) - own)).fill(null);
      for (const v of vals) (out = out || []).push(...keywordTriggerRecs(k, v));
    }
    return out;
  }
  /**
   * Does a static of this player's give the spell `obj` (about to be cast from where it is) keyword `kw`? "Creature spells
   * you cast have convoke" (Dazzling Theater), "Noncreature spells you cast from exile have convoke" (Party Thrasher),
   * "Nonartifact spells you cast have improvise" (Inspiring Statuary): read/grant_keyword.js form 'spell_kw'.
   */
  /** Has this card suspend (printed, or gained in exile: Suspend, Epochrasite, Jhoira)? */
  hasSuspend(o) { return !!(o && (o.gainedSuspend || (o.def.keywords && o.def.keywords.has('suspend')))); }
  /** Is it suspended (702.62b): in exile, with suspend and a time counter on it? */
  suspendedNow(o) { return !!(o && o.zone === 'exile' && this.hasSuspend(o) && o.counters && o.counters.time > 0); }
  /** Each suspended card this player owns triggers at their upkeep (702.62a). */
  suspendUpkeep() { for (const o of this.you.exile.slice()) if (this.suspendedNow(o)) this.queueDelayed(o, `${o.def.name} (suspend): remove a time counter`, { run: () => this.suspendTick(o) }); }
  /** Suspend's upkeep trigger resolving: a time counter off; the last one off triggers the cast (702.62a). */
  suspendTick(o) {
    if (!this.suspendedNow(o)) return;
    o.counters.time--; this.note(`    ${o.def.name}: a time counter is removed (${o.counters.time} left)`);
    if (o.counters.time === 0) this.queueDelayed(o, `${o.def.name} (suspend): the last time counter is removed`, { run: () => this.suspendCast(o) });
  }
  /** "When the last time counter is removed from this card, if it's exiled, you may play it without paying its mana cost if
   *  able. If you cast a creature spell this way, it gains haste until you lose control of the spell or the permanent it
   *  becomes" (702.62a). The person is asked (human.js castSuspended). */
  suspendCast(o) {
    if (o.zone !== 'exile') return;
    const info = this.castable(o, 'free');
    if (!info) { this.note(`    ${o.def.name} can't be cast now: it stays in exile`); return; }
    if (this.pilot.castSuspended && !this.pilot.castSuspended(this, o)) { this.note(`    ${o.def.name} stays in exile`); return; }
    this.note(`${o.def.name} comes off suspend`);
    if (o.def.isCreature) o.suspendHaste = this;
    o.gainedSuspend = false;
    this.cast(o, info);
  }
  spellKw(obj, kw, from) { return this.spellKwCount(obj, kw, from, true) > 0; }
  /** How many of this player's statics give the spell `obj` keyword `kw` (each is an instance: 702.85c cascade). `from` = the
   *  zone it is cast from (default: where it is now). */
  spellKwCount(obj, kw, from, one) {
    let n = 0;
    for (const src of this.bf) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD_GK.read(e, rec.a, src.def);
      if (rd.form !== 'spell_kw' || rd.kw !== kw || src.neutered || src.blank || !this.active(src, rec)) continue;
      if (!this.spellFits(obj, rd.spell, from)) continue;
      n += rd.times || 1;   // ("have "Cascade, cascade."": two instances, Zhulodok)
      if (one) return n;
    }
    return n;
  }
  /** T67: the number of each instance of a numbered keyword this player's statics give the spell `obj` ("Spells you cast have
   *  ripple 4", Thrumming Stone: [4]). */
  spellKwParams(obj, kw, from) {
    const out = [];
    for (const src of this.bf) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD_GK.read(e, rec.a, src.def);
      if (rd.form !== 'spell_kw' || rd.kw !== kw || !(rd.n > 0) || src.neutered || src.blank || !this.active(src, rec)) continue;
      if (this.spellFits(obj, rd.spell, from)) out.push(rd.n);
    }
    return out;
  }
  /** T326: the optional cost `kind` the spell `obj` has: its own (def.opt) or one a static gives it ("Creature spells you cast
   *  gain offspring {2} as you cast them", Zinnia: read/grant_keyword.js form 'spell_kw' with `cost`), or null. */
  optSpec(obj, kind) {
    const d = obj.def; if (d.opt && d.opt[kind]) return d.opt[kind];
    for (const src of this.bf) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD_GK.read(e, rec.a, src.def);
      if (rd.form !== 'spell_kw' || rd.kw !== kind || !rd.cost || src.neutered || src.blank || !this.active(src, rec) || !this.spellFits(obj, rd.spell)) continue;
      return rd.optCost || (rd.optCost = require('./cards').parseOptCost(rd.cost));
    }
    return null;
  }
  /** Does the spell `obj` (cast from `from`) fit a spell grant's `spell` ({ type, non, sub, commander, mvMin, from, first })? */
  spellFits(obj, sp, from) {
    const d = obj.def, ty = t => t.split(' and ').some(x => d.types.has(x) || (x === 'legendary' && d.supertypes && d.supertypes.has('legendary'))), z = from || obj.zone;
    if (sp.all && !sp.all.every(t => d.types.has(t))) return false;
    if ((sp.type && !ty(sp.type)) || (sp.non && ty(sp.non)) || (sp.from && z !== sp.from) || (sp.notFrom && z === sp.notFrom)) return false;
    if (sp.sub && !(d.subLc || []).includes(sp.sub)) return false;
    if (sp.commander && !obj.isCommander) return false;
    if (sp.multi && !((d.colors || []).length > 1)) return false;
    if (sp.colorless && (d.colors || []).length) return false;
    if (sp.colors && !sp.colors.some(c => (d.colors || []).includes(c))) return false;   // T133: "each red or green … spell" (Wort)
    if (sp.legendary && !(d.supertypes && d.supertypes.has('legendary'))) return false;
    if (sp.nonLegendary && d.supertypes && d.supertypes.has('legendary')) return false;
    if (sp.historic && !(d.types.has('artifact') || (d.supertypes && d.supertypes.has('legendary')) || (d.subLc || []).includes('saga'))) return false;   // T326: historic (700.6, Peri Brown)
    // T133: "the first instant or sorcery spell you cast each turn": no other spell of that kind cast before it this turn
    if (sp.firstKind) { const base = Object.assign({}, sp, { firstKind: false }); if ((this.you.castLog || []).some(c => c.obj !== obj && c.def && this.spellFits({ def: c.def, zone: c.from }, base, c.from))) return false; }
    if (sp.mvMin != null && !((d.mv || 0) >= sp.mvMin)) return false;
    // T180: "the first spell you cast each turn that mana from a Treasure was spent to cast": this one was paid with a Treasure's
    // mana (obj.paidWith, Game#cast) and no earlier spell this turn was
    if (sp.treasureFirst) { const tr = o => !!(o && (o.paidWith || []).some(s => s && s.def && (s.def.subLc || []).includes('treasure'))); if (!tr(obj) || (this.you.castLog || []).some(c => c.obj && c.obj !== obj && tr(c.obj))) return false; }
    // "the first spell you cast [from exile] each turn": this one (already counted in this turn's casts) is the first
    if (sp.first && (this.you.castLog || []).filter(c => (!sp.from || c.from === sp.from) && (!sp.notFrom || c.from !== sp.notFrom)).length !== 1) return false;
    return true;
  }
  /** The spell grants an ability gave for this turn ("the next spell you cast this turn has cascade": g.spellNext, used up by
   *  the first spell that fits; "as you cast spells from your hand this turn, they gain cascade": g.spellTurn). */
  spellGrantsNow(obj, kw, from, peek) {
    const now = this.table ? this.table.turnId() : this.turnKey;
    this.spellNext = (this.spellNext || []).filter(x => x.key === now); this.spellTurn = (this.spellTurn || []).filter(x => x.key === now);
    let n = this.spellTurn.filter(x => x.kw === kw && this.spellFits(obj, x.spell, from)).length;
    // `peek`: counted for a cost without being used up (the spell is cast later, Game#castSpell uses it up)
    for (const x of this.spellNext.slice()) if (x.kw === kw && this.spellFits(obj, x.spell, from)) { n++; if (!peek) this.spellNext.splice(this.spellNext.indexOf(x), 1); }
    return n;
  }
  /**
   * May this player cast `def` as though it had flash, by a permission an ability gave: "You may cast spells this turn as
   * though they had flash" (Alchemist's Refuge), "Until your next turn, you may cast sorcery spells …" (Teferi): g.flashTurn
   * (read/grant_keyword.js 'flash_turn'). A static's permission is read by live/legal.js instantSpell.
   */
  flashOk(def, obj, noMore) {
    if (!def) return false;
    if (!noMore && RC.flashMore(def) && (!obj || obj.zone === 'hand' || obj.zone === 'command')) return true;   // T214: "as though it had flash if you pay {2} more" (Game#spellCost adds it)
    const t = f => !f.type || (f.type === 'creature' ? def.isCreature : f.type === 'noncreature' ? !def.isCreature : def.types.has(f.type) || (def.subLc || []).includes(f.type));
    const now = this.table ? this.table.turnId() : this.turnKey;
    if ((this.flashTurn || []).some(f => (f.seq != null ? f.seq === (this.turnSeq || 0) : f.key === now) && t(f))) return true;
    // T129: the same filed as the card's cast_timing entry (read/restriction.js timingCard form 'flash_if')
    for (const r of def.restrictions || []) { if (r.kind !== 'cast_timing') continue; const rd = RS.cardRead(r, def); if (!rd || rd.form !== 'flash_if') continue;
      if (rd.flashTarget === 'commander') { if (obj && this.enchantHosts(obj).some(o => o.isCommander)) return true; continue; }   // T175 (Timely Ward)
      if (rd.flashX != null) return true;   // T221 (Silver Scrutiny): X is capped as it is cast (Game#castable)
      let ok = null; try { ok = F.condition(this, { text: rd.flashCond }, { src: obj || null }); } catch (_) { ok = null; }
      if (ok === true) return true; if (ok === null) this.skip(def.name, 'flash condition: ' + rd.flashCond); }
    // the card's own "You may cast this spell as though it had flash [if …]" (read/grant_keyword.js 'self_flash')
    for (const r of def.statics || []) for (const e of (r.a && r.a.effects) || []) {
      const rd = e.op === 'grant_keyword' && e.rd && e.rd.form === 'self_flash' ? e.rd : null;
      if (!rd) continue;
      if (!rd.cond) return true;
      let ok = null; try { ok = F.condition(this, { text: rd.cond }, { src: obj || null }); } catch (_) { ok = null; }
      if (ok === true) return true;
      if (ok === null) this.skip(def.name, 'flash condition: ' + rd.cond);
    }
    // T114: "If you cast a spell this way, you may cast it as though it had flash" (Elsha of the Infinite): the top card of the
    // library, cast by that standing permission (read/play_from_zone.js st.flashRider)
    if (obj && obj.zone === 'library' && this.you.library[0] === obj && this.rules().castFrom.some(k => k.zone === 'library' && k.flashRider && k.test(def) && (!k.objTest || k.objTest(obj, this, k.src)) && !(k.when && F.condition(this, k.when, { src: k.src }) !== true))) return true;
    // a permanent's "You may cast [creature] spells as though they had flash" ('cast_flash'): ours, or anyone's for "any player"
    const perms = this.bf.map(o => [o, true]).concat(this.table ? this.foreignBf().map(o => [o, false]) : []);
    for (const [o, mine] of perms) for (const r of o.def.statics || []) for (const e of (r.a && r.a.effects) || []) {
      // (or filed as a granted ability: read/grant_ability.js st 'cast_flash', spellTypes any of several words)
      const rd = e.op === 'grant_keyword' && e.rd && e.rd.form === 'cast_flash' ? e.rd : e.op === 'grant_ability' && e.rd && !e.rd.unread && e.rd.st && e.rd.st.kind === 'cast_flash' ? e.rd.st : null;
      if (!rd || !(mine || rd.anyPlayer) || !this.active(o, r)) continue;
      // T211: a condition on the permission ("During each opponent's end step, …": Final-Word Phantom) holds only while it is true
      // (before, the permission was on at all times); an unread one gives no permission and the lock keeps the card unverified
      if (e.condition && e.condition.text && !e.rdCond && !(e.rd && e.rd.condRead) && F.condition(o.home || this, e.condition, { src: o }) !== true) continue;
      const fit = w => (w === 'creature' ? def.isCreature : w === 'legendary' ? !!def.isLegendary : w === 'noncreature' ? !def.isCreature : w === 'colorless' ? !(def.colors || []).length : w === 'historic' ? !!def.isLegendary || def.types.has('artifact') || (def.subLc || []).includes('saga') : def.types.has(w) || (def.subLc || []).includes(w));
      const ws = rd.spellTypes || (rd.spellType ? [rd.spellType] : null), w = ws ? ws[0] : null;
      if (ws && !ws.some(fit)) continue;
      if (rd.colour && !(def.colors || []).includes(rd.colour)) continue;   // T169: "green creature spells" (read/grant_keyword.js rd.colour)
      if (rd.enchant && !new RegExp('\\benchant ' + rd.enchant + '\\b', 'i').test(def.text || '')) continue;
      // T121: "Any player may cast creature spells with mana value 3 or less without paying their mana costs and as though they
      // had flash" (read/grant_ability.js st.mvMax, st.withLock): one permission, so only a spell cast that free way (the
      // table rule Game#spellCost applies to a card cast from hand or the command zone)
      if (rd.mvMax != null && !((def.mv || 0) <= rd.mvMax)) continue;
      if (rd.withLock && !(obj && (obj.zone === 'hand' || obj.zone === 'command') && this.table && this.table.locked(this, rd.withLock))) continue;
      if (rd.youOwn && obj && obj.home && obj.home !== this) continue;   // P1b: "cards you own" (Teferi, Mage of Zhalfir): not a card of another's cast from exile
      if (rd.firstEachTurn && (this.castKinds || {})[(w || 'spell') + ':' + now]) continue;
      return true;
    }
    return false;
  }
  /** Could a sorcery be cast now: this player's main phase, an empty stack (307.1)? */
  sorceryTime() { const T = this.table; return T ? T.active === this && (this.phase === 'main1' || this.phase === 'main2') && T.stack.length === 0 && !this.combat : (this.phase === 'main1' || this.phase === 'main2'); }
  /**
   * A spell is being cast (Game#cast, before it goes on the stack): what its flash permissions need recorded. A "next
   * spell" permission is used up by a spell that needed it; "the first creature spell each turn" is counted; a card cast
   * with its own flash when a sorcery could not be is sacrificed at the next cleanup step (Necromancy: `sacLate`).
   */
  noteFlashCast(obj) {
    const def = obj.def, now = this.table ? this.table.turnId() : this.turnKey, late = !this.sorceryTime();
    const native = def.types.has('instant') || RKW.hasFlash(def);
    if (late && !native && this.flashTurn) {
      const t = f => !f.type || (f.type === 'creature' ? def.isCreature : f.type === 'noncreature' ? !def.isCreature : def.types.has(f.type) || (def.subLc || []).includes(f.type));
      const live = f => (f.seq != null ? f.seq === (this.turnSeq || 0) : f.key === now) && t(f);
      if (!this.flashTurn.some(f => live(f) && !f.next)) { const i = this.flashTurn.findIndex(f => live(f) && f.next); if (i >= 0) { this.flashTurn.splice(i, 1); this.note(`    (the "next spell … as though it had flash" is used)`); } }
    }
    if (late && !native && (def.statics || []).some(r => ((r.a && r.a.effects) || []).some(e => e.rd && e.rd.form === 'self_flash' && e.rd.sacLate))) obj.sacAtCleanup = now;
    this.castKinds = this.castKinds || {};
    for (const k of ['spell', def.isCreature ? 'creature' : 'noncreature'].concat([...def.types])) this.castKinds[k + ':' + now] = true;
    for (const c of def.colors || []) this.castKinds['colour:' + c + ':' + now] = true;      // "if an opponent has cast a blue or black spell this turn" (filter.condition)
  }
  /** Cleanup step: a permanent cast "any time a sorcery couldn't have been cast" with its own flash is sacrificed (Necromancy). */
  sacLateFlash() {
    for (const o of this.bf.slice()) if (o.sacAtCleanup) { o.sacAtCleanup = null; this.note(`${o.def.name} was cast when a sorcery could not be: it is sacrificed (cleanup step)`); this.sacrifice ? this.sacrifice(o) : this.move(o, 'graveyard'); }
  }
  /** A Vehicle's crew number: its own, or a granted one (Kotori: "Vehicles you control have crew 2"), the lowest (any one may be used). */
  crewOf(o) {
    const own = o.def.crew || null, h = o.home || this;
    const gr = o.zone === 'battlefield' && h.hasKw(o, 'crew') ? ((h.chars(o).kwParam || {}).crew || []) : [];
    const all = (own ? [own] : []).concat(gr.filter(n => n > 0));
    return all.length ? Math.min(...all) : null;
  }
  /** Is any annihilator / extort / evolve granted now (a static of this player's, or a grant until end of turn)? */
  kwTrigAny() {
    const c = this._refresh();
    if (c.kwTrig == null) c.kwTrig = this.continuous().some(ce => ce.e.op === 'grant_keyword' && KW_TRIG.has(String(ce.e.keyword || '').toLowerCase()) && !offPermanent(RD_GK.read(ce.e, ce.rec && ce.rec.a, ce.src.def)))
      || this.bf.some(o => (o.mods || []).some(m => KW_TRIG.has(m.kw)));
    return c.kwTrig;
  }
  /** P1b: the X of a granted "<keyword> X, where X is …" (read/grant_keyword.js rd.nX), counted now. */
  kwX(o, x) {
    if (x === 'counters') return (o.counters && o.counters['+1/+1']) || 0;
    if (x === 'attacking') { const a = this.table ? this.table.active : this; return ((a && a.combat && a.combat.attackers) || []).filter(c => c.attacking && c.zone === 'battlefield').length; }
    return null;
  }
  kwParams(o, k) {
    const n = this.kwInstances(o, k);
    if (!n || !this.hasKw(o, k)) return [];
    const out = [];
    const rk = o.def.keywords.has(k) && !o.neutered && RD_KW_K4.DONE.includes(k) ? RD_KW_K4.kw(o.def, k) : null;   // K4: the printed number as read/keyword.js read it
    if (o.def.keywords.has(k) && !o.neutered && k === 'bushido') { const r = RKW.kw(o.def, k); out.push(r && r.n ? r.param : null); }   // K1: read/keyword.js
    else if (o.def.keywords.has(k) && !o.neutered && KW_NUM_READ.has(k)) { const r = RKW.kw(o.def, k); for (let i = 0; i < (r ? r.n || 1 : 0); i++) out.push(r.param); }   // K8: read/keyword.js (an unread wording: none, kwInstances recorded the gap)
    else if (rk && (rk.param != null || rk.x)) { const v = rk.param != null ? rk.param : F.quantity(this, { kind: 'variable', formula: rk.x }, { src: o, g: this }); out.push(Number.isFinite(v) ? v : null); }
    else if (o.def.keywords.has(k) && !o.neutered && RD_KW_K4.DONE.includes(k)) out.push(null);   // an unread printed instance: a gap below
    else if (o.def.keywords.has(k) && !o.neutered) { const v = parseInt(o.def.keywords.get(k), 10) || parseInt((new RegExp('\\b' + k + ' (\\d+)', 'i').exec(o.def.text || '') || [])[1], 10); out.push(Number.isFinite(v) ? v : null); }
    // granted instances carry their number (read/grant_keyword.js rd.n: Eldrazi Conscription's "annihilator 2")
    for (const v of ((this.chars(o).kwParam || {})[k] || [])) if (out.length < n) out.push(typeof v === 'number' ? v : v && v.x ? this.kwX(o, v.x) : null);
    while (out.length < n) out.push(null);
    for (const v of out) if (v == null) this.skip(o.def.name, k + ': the number of a granted or unread instance is not read');
    return out.filter(v => v != null);
  }
  /** The creatures blocking attacker `att` now: declared blockers still on the battlefield and still blocking (509.1h, 506.4). */
  blockersOf(att) {
    const ag = att.home || this, pairs = (ag.combat && ag.combat.blockPairs) || [];
    return pairs.filter(p => p.att === att && p.b.zone === 'battlefield' && !!p.b.blocking).map(p => p.b);
  }
  /** 508.5a: the player an attacking creature attacks (or whose planeswalker it attacks), as it became an attacker this turn. */
  noteDefending(o) { const p = this.attackPlan && this.attackPlan.get(o); o.defending = p && p.game ? { game: p.game, turn: this.dmgKey() } : null; }
  /**
   * Enlist (702.154a, c): as the attackers are declared, each attacker with enlist (once per instance) may tap an untapped
   * creature its controller controls that was not chosen to attack and has haste or has been theirs since the turn
   * began; no creature is enlisted twice. The pilot chooses (the person is asked: human.js chooseEnlist). "When you do"
   * is a reflexive trigger (ENLIST_REC).
   */
  enlist(attackers) {
    const used = new Set();
    for (const o of attackers) {
      if (o.zone !== 'battlefield' || !this.hasKw(o, 'enlist')) continue;
      for (let i = this.kwInstances(o, 'enlist'); i > 0; i--) {
        const cands = this.bf.filter(c => c !== o && !c.attacking && !c.tapped && !used.has(c) && this.isCreature(c) && (!c.sick || this.hasKw(c, 'haste')));
        if (!cands.length || !this.pilot.chooseEnlist) break;
        const c = this.pilot.chooseEnlist(this, o, cands);
        if (!c || !cands.includes(c)) break;
        used.add(c); c.tapped = true; this.tappedNow([c]); this.dirty();
        o.enlistedKey = this.turnKey + ':' + (this.combat ? this.combat.index : 0);   // (Aradesh: "if it enlisted a creature this combat")
        this.note(`    ${o.def.name} enlists ${c.def.name} (tapped)`);
        this.queue.push({ src: o, rec: ENLIST_REC, evt: { obj: o, controller: 'you', event: 'attack', enlisted: c } });
      }
    }
  }
  /**
   * Umbra armor (702.89a): "If enchanted permanent would be destroyed, instead remove all damage marked on it and destroy
   * this Aura." Returns true when one of its Auras replaced the destruction. With a regeneration shield as well, the
   * permanent's controller chooses which replacement applies (616.1): pilot.chooseUmbra (null = regenerate).
   */
  umbraSave(obj, canRegen) {
    const auras = [];
    for (const h of this.table ? this.table.games : [this]) for (const a of h.bf) if (a.attachedTo === obj && a.zone === 'battlefield' && (h.hasKw(a, 'umbra armor') || h.hasKw(a, 'totem armor'))) auras.push(a);
    if (!auras.length) return false;
    const ctl = obj.home && obj.home.pilot ? obj.home : this;                     // the enchanted permanent's controller chooses (616.1)
    const pick = auras.length === 1 && !canRegen ? auras[0] : (ctl.pilot.chooseUmbra ? ctl.pilot.chooseUmbra(ctl, obj, auras, canRegen) : auras[0]);
    if (!pick) return false;
    obj.damage = 0; obj.deathtouched = false; this.dirty();
    this.note(`    ${pick.def.name}'s umbra armor: ${obj.def.name} is not destroyed; ${pick.def.name} is destroyed instead`);
    (pick.home || this).destroy(pick);
    return true;
  }
  /** Was an opponent of this player dealt damage this turn (bloodthirst, 702.54a)? Combat or not, by any source. */
  oppDamagedThisTurn() { return this.oppDamageThisTurn() > 0; }
  /** The damage dealt to this player's opponents this turn (bloodthirst X, 702.54c). */
  /** T6: the noncombat damage dealt to this player's opponents this turn, by any source (Chandra's Incinerator). */
  oppNcDamageThisTurn() { const k = this.dmgKey(); return this.livingOpps().reduce((s, p) => { const r = p.game ? p.game.you : p; return s + (r.ncHurtKey === k ? r.ncHurtN || 0 : 0); }, 0); }
  oppDamageThisTurn() { const k = this.dmgKey(); return this.livingOpps().reduce((s, p) => { const r = p.game ? p.game.you : p; return s + (r.hurtKey === k ? r.hurtN || 0 : 0); }, 0); }
  /** The key of "this turn" for the facts below (a Table's turn; a lone Game's own). */
  dmgKey() { return this.table ? this.table.turnId() : this.turnKey; }
  /**
   * `src` dealt damage to the creature `o` that got through prevention (Game#damageCreature, Table#duel). Records the facts
   * "was dealt damage this turn" (o.hurtKey), "dealt damage by <src> this turn" (o.hurtBy) and "dealt damage this
   * turn" (src.dealtKey), which outlive the damage itself and the object's death, and end with the turn.
   */
  noteDamage(o, src) {
    const key = this.dmgKey();
    if (o) { if (o.hurtKey !== key) { o.hurtKey = key; o.hurtBy = []; } if (src) o.hurtBy.push({ src, entry: src.bfEntries || 0 }); }
    if (src) src.dealtKey = key;
    if (src && o && o !== src) src.hitCrKey = key;   // "dealt damage to another creature this turn" (Wolverine)
  }
  /** Noncombat damage `n` to the creature `o` after the prevention that applies (prevent.js). */
  shieldCreature(o, n) { return PV.apply(this, n, null, { obj: o }, {}); }
  /** Is all [combat] damage to `o` prevented by a standing shield (prevent.js)? */
  staticShield(o, combat) { return !!o && o.zone === 'battlefield' && PV.full(this, null, { obj: o }, !!combat) ? o : null; }
  /** Modified: it has a counter, an Equipment, or an Aura its controller controls attached. */
  isModified(o) {
    if (Object.values(o.counters || {}).some(v => v > 0)) return true;
    return this.bf.some(x => x.attachedTo === o && (x.def.isEquipment || x.def.isAura));
  }
  /** May `o` attack player `p`? A vow (Promise of Loyalty) bars the player who made it while the counter stays. */
  mayAttackAt(o, p, w) {
    { const ban = this.attackBansOf(o); if (ban && p && ban.includes(p.game || p)) return false; }   // Chaos Dragon, Call for Aid
    // Weathered Sentinels: with defender, only a player who attacked this player during their last turn.
    if (p && this.hasKw(o, 'defender') && !this._rdFlag('defAttack') && RS.rdr(o.def).defAttackers && !this.attackedMeLast(p)) return false;
    const v = o.vowAgainst;
    if (v && p && p.game === v.by && ((o.counters || {})[v.counter] || 0) > 0) return false;
    const gb = this.gambitNow(o);
    if (gb && p && p.game === gb.by) return false;
    if (p && this.attackBar && this.attackBar.some(b => b.by === p.game && b.turn === this.turnKey)) return false;   // Sandswirl Wanderglyph
    if (p && this.vowBar && this.vowBar.some(b => b.by === p.game && (b.by.turnSeq || 0) === b.seq)) return false;   // T160: Orzhov Advokist, until that player's next turn
    // A Vow (Vow of Duty): an Aura of that player's on it says it can't attack them.
    if (p && p.game && p.game.bf.some(x => x.attachedTo === o && x.def.isAura && !x.neutered && RS.rdr(x.def).vow)) return false;
    if (p && p.game && p.game.bf.some(x => x.attachedTo === o && !x.def.isAura && !x.neutered && !x.phased && RS.rdr(x.def).vowEquip)) return false;   // T33: Assault Suit
    if (p && this.cardAttackWhy(o, p)) return false;                           // P44d: "can't attack unless defending player controls an Island" …
    if (p && this.lockAttackWhy(o, p, w)) return false;                        // P54h: "Creatures with flying can't attack you"
    return true;
  }
  /**
   * P54h: why `o` can't attack player `p` (an opp entry; `w`: the planeswalker of theirs it attacks, if any) by a "<creatures>
   * can't attack you [or planeswalkers you control]" lock of p's (read/restriction.js lock no_attack_you, fields only): the
   * card's name and words, or ''.
   */
  lockAttackWhy(o, p, w) {
    const T = this.table, vg = p && (p.game || null);
    if (!T || !T.locked || !vg) return '';
    if (w && w.def && w.def.types.has('battle')) return '';   // T113: attacking a battle it protects is not attacking that player or a planeswalker of theirs
    for (const x of T.locked(this, 'no_attack_cast') || []) if (x.s !== this && this.castsThisTurn() >= 1) return `${x.o.def.name}: you cast a spell this turn, so you can't attack with creatures`;   // T326 (Angelic Arbiter)
    for (const x of T.locked(this, 'no_attack_you') || []) {
      if (x.s !== vg || (w && !x.l.pw) || (x.l.monarch && !(x.s.you && x.s.you.monarch))) continue;
      if (RS.fitsSpec(x.l.spec, this, o, null, null, { src: x.o, s: x.s })) return `${x.o.def.name}: ${x.l.words}`;
    }
    return '';
  }
  /** P44d: the table whose rule helpers (Table#cardRules / ruleOn) read the card-level rules; a lone Game gets a stand-in. */
  _rulesT() {
    if (this.table) return this.table;
    const TB = require('./table').Table, me = this;
    return { games: [me], turnId: () => me.turnKey, cardRules: TB.prototype.cardRules, ruleOn: TB.prototype.ruleOn };
  }
  /** P44d: who owns `o` (a stolen or borrowed permanent: its owner's seat). */
  ownerSeat(o) { return o && o.stolen && o.stolen.from ? o.stolen.from : this; }
  /**
   * P44d: why `o` can't attack the defending player `p` (an opp entry) by the cards' own printed attack rules (508.1c,
   * read/restriction.js atkCard: rd.atk, fields only): the rule's words, or ''. With no `p`: why it can attack no one.
   */
  cardAttackWhy(o, p) {
    const T = this._rulesT(), rules = T.cardRules(o, 'atk');
    if (!rules.length) return '';
    if (!p) {
      const opps = this.table ? this.livingOpps() : [null];
      let why = '';
      for (const q of opps) { const w = this.cardAttackWhy(o, q || { game: null, none: true }); if (!w) return ''; why = why || w; }
      return why;
    }
    const vg = p.game || null;
    for (const { x, text } of rules) {
      if (!T.ruleOn(x, o, this, vg)) continue;
      if (x.never) return text;
      if (x.notOwner && vg && this.ownerSeat(o) === vg) return text;
      if (x.notAgain && vg && o.attackedAt && o.attackedAt.turn === T.turnId() && o.attackedAt.seats.includes(vg.seat)) return text;
      if (x.notLast && (o.attackSeqs || []).includes((this.turnSeq || 0) - 1)) return text;
      if (x.notExtra && this.extraTurnNow) return text;
    }
    return '';
  }
  /**
   * P44d: the whole attack declaration (508.1c): "can't attack alone", "unless at least two other creatures attack", "unless a
   * creature with greater power also attacks", "unless a black or green creature also attacks". The first attacker whose rule
   * `all` breaks: { o, why }, or null.
   */
  attackAllBad(all) {
    const T = this._rulesT();
    for (const o of all) for (const { x, text } of T.cardRules(o, 'atk')) {
      if (!T.ruleOn(x, o, this, null)) continue;
      const others = all.filter(a => a !== o);
      if (x.alone && !others.length) return { o, why: `${o.def.name}: ${text}` };
      if (x.onlyAlone && others.length) return { o, why: `${o.def.name}: ${text}` };   // T49: can only attack alone (Master of Cruelties, Errantry)
      if (x.others && others.length < x.others) return { o, why: `${o.def.name}: ${text}` };
      if (x.greater && !others.some(a => this.chars(a).power > this.chars(o).power)) return { o, why: `${o.def.name}: ${text}` };
      if (x.also && !others.some(a => RS.fitsSpec(x.also, this, a, this, o))) return { o, why: `${o.def.name}: ${text}` };
    }
    return null;
  }
  /** P44d: attackers whose declaration rules are broken leave the declaration, one at a time, until it is legal. */
  pruneAttackers(attackers) {
    let out = attackers.slice();
    for (let guard = 0; guard < 30 && out.length; guard++) {
      const bad = this.attackAllBad(out);
      if (!bad) break;
      this.note(`    ${bad.o.def.name} does not attack: ${bad.why}`);
      out = out.filter(o => o !== bad.o);
      if (this.attackPlan) this.attackPlan.delete(bad.o);
      if (this.walkerPlan) this.walkerPlan.delete(bad.o);
    }
    return out;
  }
  /** P44d: the attack requirements printed on cards (read/restriction.js mustCard: rd.must) that bind `o` now. */
  cardMust(o) {
    const T = this._rulesT(), out = T.cardRules(o, 'must').filter(({ x }) => T.ruleOn(x, o, this, null)).map(r => r.x);
    for (const h of T.games) for (const s of h.bf) if (!s.neutered) for (const r of s.def.restrictions || []) {
      const rd = RS.cardRead(r, s.def); if (rd && !rd.unread && rd.must && rd.must.who === 'all') out.push(rd.must);
    }
    return out;
  }
  /** Why `o` can't attack now, in plain words (the person's attack prompt), or null. */
  /** The players `o` can't attack this turn: its own ban (Chaos Dragon, o.attackBan) and its controller's (Call for Aid, g.attackBanTurn), or null. */
  attackBansOf(o) {
    const a = o.attackBan && o.attackBan.key === this.turnKey ? o.attackBan.games : [], b = this.attackBanTurn && this.attackBanTurn.key === this.turnKey ? this.attackBanTurn.games : [];
    return a.length || b.length ? a.concat(b) : null;
  }
  /** The opponent an attacker attacks: the pilot's pick, unless that player is one it can't attack this combat (Chaos Dragon, o.attackBan). */
  defenderFor(o, dmg) {
    const d = this.pilot.chooseDefender(this, o, dmg), ban = this.attackBansOf(o);
    if (!ban || !d || !ban.includes(d.game || d)) return d;
    return this.livingOpps().find(x => !ban.includes(x.game || x)) || d;
  }
  cantAttackWhy(o) {
    if (!this.isCreature(o)) return 'not a creature';
    { const ban = this.attackBansOf(o); if (ban && this.livingOpps().every(x => ban.includes(x.game || x))) return "it can't attack those players this combat"; }
    if (o.tapped) return 'tapped';
    if (o.sick && !this.hasKw(o, 'haste')) return 'summoning sick';
    if (this.hasKw(o, 'defender') && !this.defenderMayAttack(o)) return 'it has defender';
    if (this.hasKw(o, 'cant_attack')) return "it can't attack";
    if (o.pacified) return `${o.pacified.def ? o.pacified.def.name : 'an Aura'} stops it`;
    { const w = this.cardAttackWhy(o); if (w) return w; }                     // P44d: its own printed rules (read/restriction.js atkCard)
    if (this.table) {                                                           // P54h: every player it could attack (and their planeswalkers) is barred by a lock
      const opps = this.livingOpps(); let why = '';
      for (const q of opps) { const w = this.lockAttackWhy(o, q); if (!w) { why = ''; break; } const pw = (q.game ? q.game.bf : []).find(x => this.attackable(x)); if (pw && !this.lockAttackWhy(o, q, pw)) { why = ''; break; } why = why || w; }
      if (opps.length && why) return why;
    }
    return null;
  }
  /** How many spells this player has cast this turn (any player's turn) that fit `ok(def)`. */
  castsThisTurn(ok) { const k = this.table ? this.table.turnId() : this.turnKey; const l = this.turnCastLog && this.turnCastLog.key === k ? this.turnCastLog.list : []; return ok ? l.filter(ok).length : l.length; }
  /** P54g: the player `o` must attack now if able (effects.js form attack_at: o.attackAt), as an opp entry, or null. */
  attackAtNow(o) {
    const a = o && o.attackAt, T = this.table;
    if (!a || !T) return null;
    if (a.until) { const u = a.until, n = u.turnSeq || 0; if (u.dead || n > a.endSeq || (n === a.endSeq && T.active !== u)) return null; }   // T302: until the end of u's next turn
    else if (a.key !== T.turnId() || (a.combat != null && (this.combatsBegun || 0) !== a.combat)) return null;
    const p = this.livingOpps().find(q => q.game === a.game);
    return p && this.mayAttackAt(o, p) ? p : null;
  }
  /** T326 (Gideon Jura +2): the planeswalker this player's creatures must attack this turn if able ({ walker, p: its controller's opp entry }), or null. */
  walkerReqNow() {
    const T = this.table; if (!T || T.active !== this) return null;
    for (const x of this.walkerReq || []) if (x.seq === (this.turnSeq || 0) && x.walker.zone === 'battlefield' && !x.walker.phasedOut) {
      const w = x.walker, wg = w.home || T.games.find(h => h.bf.includes(w)), p = wg && this.livingOpps().find(q => q.game === wg);
      if (p && this.attackable(w)) return { walker: w, p };
    }
    return null;
  }
  /** Must `o` attack this combat if able? (goad, Illusionist's Gambit, Bident of Thassa, Trench Behemoth, "attacks each combat if able") */
  /** T326: the seat whose permanent says "Other creatures with the same name as this creature are goaded" (def.goadsSameName)
   *  goads creature `o` (701.15: by that permanent's controller), or null. */
  sameNameGoader(o) {
    const T = this.table;
    if (!T || !o || o.zone !== 'battlefield' || !this.isCreature(o)) return null;
    return T.games.find(h => h !== this && !h.eliminated && h.bf.some(x => x !== o && x.zone === 'battlefield' && !x.phasedOut && !x.neutered && x.def.goadsSameName && x.def.name === o.def.name)) || null;
  }
  mustAttackNow(o) {
    const T = this.table;
    if (T && (T.mustAttackRules || []).some(x => x.key === T.turnId() && x.seats.has(this.seat))) return true;
    if (o.goad && o.goad.by !== this && (o.goad.forever || !o.goad.aura || o.goad.aura.zone === 'battlefield')) return true;
    // "Equipped creature … is goaded" (read/goad.js host form): goaded by the Equipment's controller while it is attached
    if (T && T.games.some(h => h !== this && h.bf.some(x => x.attachedTo === o && x.def.goadsHost === 'equipped'))) return true;
    if (this.sameNameGoader(o)) return true;                                   // T326 Mocking Doppelganger
    if (this.gambitNow(o) || (o.mustAttackAfter != null && this.combatsBegun > o.mustAttackAfter)) return true;
    if (this.attackAtNow(o)) return true;                                       // P54g: "attacks that player / you ... if able"
    { const wr = this.walkerReqNow(); if (wr && this.isCreature(o) && this.mayAttackAt(o, wr.p, wr.walker)) return true; }   // T326 Gideon Jura
    if (this.cardMust(o).some(x => !x.ifOther)) return true;                   // P44d: "attacks each combat if able" printed (read/restriction.js mustCard)
    return this.hasKw(o, 'must_attack');
  }
  /** May this planeswalker be attacked? (The Aetherspark: not while it is attached to a creature.) */
  /** T113 (310.11a): the opponent who protects battle `o` as it enters (asked of its controller), or none with no opponent. */
  chooseProtectorFor(o) {
    if (!this.table) return;
    const opps = this.livingOpps().filter(p => p.game && !p.game.eliminated);
    if (!opps.length) return;
    const pick = opps.length === 1 ? opps[0] : (this.pilot.chooseProtector && this.pilot.chooseProtector(this, o, opps)) || opps[0];
    o.protector = (opps.includes(pick) ? pick : opps[0]).game;
    this.note(`    ${o.def.name}: ${o.protector.name} protects it`);
  }
  /** T113: is battle `o` attacked in the combat now (some table seat's walkerPlan holds it)? */
  battleAttacked(o) { return !!this.table && this.table.games.some(h => h.combat && h.walkerPlan && [...h.walkerPlan.values()].includes(o)); }
  /** T113 (310.8b, 508.1b): may this player's creatures attack battle `o`? Any player but its protector, while it has defense. */
  attackableBattle(o) { return !!(o && o.zone === 'battlefield' && o.def.types.has('battle') && o.protector && o.protector !== this && !o.protector.eliminated && o.counters && o.counters.defense > 0); }
  /** T113: the battles this player may attack, with the opp entry of each one's protector (the defending player, 506.2): [{ b, p }]. */
  battlesToAttack() {
    if (!this.table) return [];
    const out = [];
    for (const p of this.livingOpps()) for (const h of this.table.games) if (!h.eliminated) for (const b of h.bf) if (b.protector === p.game && this.attackableBattle(b)) out.push({ b, p });
    return out;
  }
  attackable(w) { return !!(w && w.def.isPlaneswalker && w.counters && w.counters.loyalty > 0 && !(RS.rdr(w.def).noAttackAttached && w.attachedTo && !w.neutered)); }
  /** Illusionist's Gambit: this combat, the creature attacks if able, and not the player who cast it. */
  gambitNow(o) { const gb = o.gambit; return gb && gb.turn === this.turnKey && this.combat && this.combat.index === gb.idx ? gb : null; }
  /** Attackers aimed at a player they may not attack go at another they may, or stay home. */
  fixAttackTargets(attackers) {
    if (!this.attackPlan) return attackers;
    return attackers.filter(o => {
      const p = this.attackPlan.get(o);
      if (!p || this.mayAttackAt(o, p, this.walkerPlan && this.walkerPlan.get(o))) return true;
      const alt = this.livingOpps().filter(q => this.mayAttackAt(o, q)).sort((a, b) => a.life - b.life)[0];
      if (alt) { this.attackPlan.set(o, alt); if (this.walkerPlan) this.walkerPlan.delete(o); return true; }
      this.attackPlan.delete(o); if (this.walkerPlan) this.walkerPlan.delete(o);
      this.note(`    ${o.def.name} can't attack ${p.name || p.game.name} (${this.cardAttackWhy(o, p) || this.lockAttackWhy(o, p) || 'vow'})`);
      return false;
    });
  }
  /** Goad: the creature attacks each combat if able, and a player other than the one who goaded it if able. */
  goad(o, by, forever) { o.goad = { by, forever: !!forever }; this.dirty(); }
  forceGoaded(attackers) {
    const T = this.table, mustAll = !!T && (T.mustAttackRules || []).some(x => x.key === T.turnId() && x.seats.has(this.seat));
    const must = () => mustAll;   // Bident of Thassa: this player's creatures attack this turn if able (effects restriction)
    // Trench Behemoth's landfall: "attacks during its controller's next combat phase if able" — the first combat phase begun after it was chosen.
    const nextCombat = o => o.mustAttackAfter != null && this.combatsBegun > o.mustAttackAfter;
    const able = o => this.isCreature(o) && !o.tapped
      && (!o.sick || this.hasKw(o, 'haste')) && (!this.hasKw(o, 'defender') || this.defenderMayAttack(o)) && !o.pacified && !this.hasKw(o, 'cant_attack') && !this.cardAttackWhy(o) && !(this.table && this.cantAttackWhy(o));   // P54h: a lock on every player beats the requirement (101.2)
    const goaded = this.bf.filter(o => (this.mustAttackNow(o) || must(o) || nextCombat(o)) && able(o));
    // 508.1d: "Each opponent must attack with at least one creature each combat if able" (Seeker of Slaanesh, rd.mustOne): with
    // nothing declared or required, one creature that can attack does; which one is this player's choice.
    if (!attackers.length && !goaded.length) {
      const by = this.livingOpps().map(p => p.game).filter(Boolean).flatMap(h => h.bf.filter(s => !s.neutered && (s.def.restrictions || []).some(r => { const rd = RS.cardRead(r, s.def); return rd && !rd.unread && rd.mustOne; })))[0];
      const cands = by ? this.bf.filter(o => able(o) && this.livingOpps().some(p => this.mayAttackAt(o, p))) : [];
      const o = cands.length && (cands.length === 1 ? cands[0] : this.pilot.chooseForcedAttacker ? this.pilot.chooseForcedAttacker(this, cands, by) : cands[0]);
      if (o && cands.includes(o)) { goaded.push(o); this.note(`    ${by.def.name}: ${this.name} must attack with at least one creature`); }
    }
    // Ekundu Cyclops: "If a creature you control attacks, this creature also attacks if able" (P44d, rd.must.ifOther).
    if (attackers.length) for (const o of this.bf) if (!goaded.includes(o) && !attackers.includes(o) && this.cardMust(o).some(x => x.ifOther) && !this.cantAttackWhy(o)) goaded.push(o);
    // Encore: each token copy attacks the opponent it was made for, if able.
    const enc = this.bf.filter(o => o.encoreAt && o.encoreKey === this.turnKey && !o.encoreAt.dead && this.isCreature(o) && !o.tapped && !o.pacified);
    // That combat phase is the one it had to attack in, if able, whether or not it could (it is then spent).
    const spent = this.bf.filter(nextCombat);
    for (const o of spent) o.mustAttackAfter = null;
    if (!goaded.length && !enc.length) return attackers;
    const out = attackers.slice();
    this.attackPlan = this.attackPlan || new Map();
    for (const o of enc) { if (!out.includes(o)) out.push(o); this.attackPlan.set(o, o.encoreAt); }
    for (const o of goaded) {
      { const at = this.attackAtNow(o); if (at) { if (!out.includes(o)) out.push(o); this.attackPlan.set(o, at); if (this.walkerPlan) this.walkerPlan.delete(o); continue; } }   // P54g: that player
      { const wr = this.walkerReqNow(); if (wr && this.mayAttackAt(o, wr.p, wr.walker)) { if (!out.includes(o)) out.push(o); this.attackPlan.set(o, wr.p); this.walkerPlan = this.walkerPlan || new Map(); this.walkerPlan.set(o, wr.walker); continue; } }   // T326: Gideon Jura
      const gb = this.gambitNow(o), eq = (T && T.games.find(h => h !== this && h.bf.some(x => x.attachedTo === o && x.def.goadsHost === 'equipped'))) || this.sameNameGoader(o);   // (T326: or a same-name goad)
      const gd = o.goad && o.goad.by !== this ? o.goad : eq ? { by: eq } : null, by = gb ? gb.by : gd ? gd.by : null;
      const living = this.livingOpps(), others = living.filter(p => p.game !== by);
      if (gb && !others.length) continue;                    // a Gambit creature with no one else to attack stays home
      const cands = others.length ? others : living;
      const dflt = cands.slice().sort((a, b) => a.life - b.life)[0];
      // whom it attacks is its controller's choice (the person is asked when there is more than one)
      const pick = dflt && cands.length > 1 && !gb && this.pilot.chooseForcedDefender ? this.pilot.chooseForcedDefender(this, o, cands, dflt) || dflt : dflt;
      if (!pick) continue;
      if (!out.includes(o)) out.push(o);
      const cur = this.attackPlan.get(o);
      if (!cur || cur.dead || (cur.game === by && others.length)) { this.attackPlan.set(o, pick); if (this.walkerPlan) this.walkerPlan.delete(o); }
    }
    if (out.length > attackers.length) this.note(`    forced: ${out.length - attackers.length} creature${out.length - attackers.length > 1 ? 's' : ''} must attack`);
    return out;
  }
  /** Mutate: the best non-Human creature you own to merge with (the commander counts). */
  mutateHost(obj) { return this.mutateHosts(obj)[0] || null; }
  /** K6b: the creatures a mutating spell may target (702.140a): non-Human creatures with the same owner (ours, on our battlefield). */
  mutateHosts(obj) {
    if (obj.def.isHuman || F.hasSub(this, obj, 'human')) return [];
    const ok = o => o !== obj && o.zone === 'battlefield' && this.isCreature(o) && !F.hasSub(this, o, 'human') && !(o.home && o.home !== this) && !o.stolen;
    return this.bf.filter(ok);
  }
  /**
   * A mutating creature spell resolves: if its target is still a non-Human creature, the two merge into
   * one permanent with the characteristics of the card on top and the abilities of both. The bigger card
   * goes on top. Returns false when the target is gone (then it enters as a creature on its own).
   */
  mutate(obj) {
    const host = obj.mutateOnto; obj.mutateOnto = null;
    if (!host || host.zone !== 'battlefield' || !this.isCreature(host) || F.hasSub(this, host, 'human')) { this.note(`    ${obj.def.name}'s mutate target is gone; it enters on its own`); return false; }
    const under = host.def, card = obj.def;
    const onTop = !!this.pilot.chooseMutateOnTop(this, obj, host);   // K6b: over or under, the controller's choice (702.140c)
    const top = onTop ? card : under, bottom = onTop ? under : card;
    const merged = Object.create(top);
    for (const k of ['statics', 'triggers', 'activated', 'manaAbilities', 'replacements', 'loyaltyAbilities']) merged[k] = (top[k] || []).concat((bottom[k] || []).filter(r => !(top[k] || []).includes(r)));
    merged.keywords = new Map([...(bottom.keywords || []), ...(top.keywords || [])]);
    merged.text = (top.text || '') + '\n' + (bottom.text || '');
    merged.mutatedFrom = [top, bottom];
    if (!host.ownDef) host.ownDef = host.def;
    host.def = merged;
    this._remove(obj); obj.zone = 'merged';
    (host.merged = host.merged || []).push(obj);
    this.dirty();
    this.note(`    ${card.name} mutates onto ${under.name} (${top.name} on top)`);
    this.emit('mutates', { obj: host });
    return true;
  }
  /**
   * The extra cost of a mana ability, paid when its mana is used: "Remove three +1/+1 counters from it",
   * "Remove a charge counter from this land", "Tap an untapped creature you control", "Tap two untapped
   * Foods you control". Returns a payer, false when it cannot be paid now, null when unreadable.
   */
  /**
   * T263: a mana ability whose amount is set by the choice its cost makes (605.1a: still a mana ability; 602.2b: the choice is made
   * as the cost is paid): "Remove any number of charge / storage counters …: Add … for each counter removed this way" (the Mana
   * Batteries, Mage-Ring Network) and "Exile a creature you control: Add X …, where X is 1 plus the exiled creature's mana value"
   * (Food Chain). A list of choices { ctx, extra, what } (Game#sources makes an option of each, the planner tries the least first;
   * the person names one, legal.js tapForMana), false when none can be paid now, null when this is not such a cost.
   */
  manaVary(obj, cost, rec) {
    const rd = RA.read(rec.a, obj.def);
    if (rd.unread || rd.t.onceTurn) return null;
    const need = manaNeeds(rec.a), parts = (rd.parts || []).filter(p => p.k !== 'none');
    if (rd.counter && rd.counter.any && !rd.counter.x && !rd.counter.from && !rd.counter.energy && !parts.length && need.has('counters_removed') && rd.counter.kind) {
      const kind = rd.counter.kind, have = Math.min(MAX_MANA_PER_SOURCE, ((obj.counters || {})[kind] || 0)), out = [];
      for (let k = 0; k <= have; k++) out.push({ ctx: { removedCounters: k }, what: k + ' ' + kind + ' counter' + (k === 1 ? '' : 's'),
        extra: () => { const m = Math.min(k, (obj.counters || {})[kind] || 0); if (m) { obj.counters[kind] -= m; this.dirty(); this.note(`    ${obj.def.name}: removes ${m} ${kind} counter${m === 1 ? '' : 's'} for mana`); } } });
      return out;
    }
    // T319: "{1}, Remove X storage counters from this land: Add X mana in any combination of {B} and/or {R}" (the storage lands),
    // "{T}, Remove X +1/+1 counters from this creature: Add X mana of any one color" (Haruspex): X is the number of counters the cost
    // removes (107.3: the controller chooses X as the cost is paid), one option per X from 1 to the counters there
    if (rd.counter && rd.counter.x && !rd.counter.any && !rd.counter.from && !rd.counter.energy && !parts.length && need.has('x_paid') && rd.counter.kind) {
      const kind = rd.counter.kind, have = Math.min(MAX_MANA_PER_SOURCE, ((obj.counters || {})[kind] || 0)), out = [];
      if (!have) return false;
      for (let k = 1; k <= have; k++) out.push({ ctx: { x: k, removedCounters: k }, what: 'X = ' + k + ' (' + k + ' ' + kind + ' counter' + (k === 1 ? '' : 's') + ')',
        extra: () => { const m = Math.min(k, (obj.counters || {})[kind] || 0); if (m) { obj.counters[kind] -= m; this.dirty(); this.note(`    ${obj.def.name}: removes ${m} ${kind} counter${m === 1 ? '' : 's'} for mana`); } if (m < k) this.skip(obj.def.name, 'mana ability: fewer ' + kind + ' counters than X'); } });
      return out;
    }
    // T342: "{T}, Pay 2 life, Tap X untapped tokens you control: Add X mana in any combination of colors" (Hazel of the Rootbloom):
    // X is chosen as the cost is paid (107.3, 601.2f): one option per X from 1 to the untapped tokens there; which tokens are tapped
    // is the controller's choice as the cost is paid (pilot / human chooseTapCost). Tapping them is not a {T} cost (302.6: a token
    // that came under your control this turn may be tapped for it).
    if (!rd.counter && parts.length === 1 && parts[0].k === 'tap_others' && parts[0].x && need.has('x_paid')) {
      const p = parts[0], cands0 = () => this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && !o.tapped && (o.home || this) === this && o !== obj && RA.fits(this, F, p.f, o));
      const have = Math.min(MAX_MANA_PER_SOURCE, cands0().length), out = [];
      if (!have) return false;
      // (tapOthers: a permanent this payment taps or sacrifices as a mana source of its own is not one of them: mana.js planPayment
      //  checks enough are left; Game#pay names the sources it uses in _payObjs)
      const all0 = cands0();
      for (let k = 1; k <= have; k++) out.push({ ctx: { x: k }, tapOthers: { k, objs: all0 }, what: 'X = ' + k + ' (tap ' + k + ' untapped ' + (p.f && p.f.token ? 'token' : 'permanent') + (k === 1 ? '' : 's') + ')',
        extra: () => { const cs = cands0().filter(o => !(this._payObjs && this._payObjs.has(o))); const worth = o => (o.def.manaAbilities.length ? 4 : 0) + (this.isCreature(o) ? 2 + Math.max(0, this.chars(o).power || 0) / 10 : 0);   // (the AI: tokens that make no mana and are no creature first)
          const picks = cs.length > k && this.pilot.chooseTapCost ? (this.pilot.chooseTapCost(this, cs, k, obj, obj.def.name) || []).filter(o => cs.includes(o)).slice(0, k) : cs.slice().sort((a, b) => worth(a) - worth(b)).slice(0, k);
          for (const o of picks) o.tapped = true; this.dirty();
          this.note(`    ${obj.def.name}: taps ${picks.map(o => o.def.name).join(', ') || 'nothing'} for mana (X = ${k})`);
          if (picks.length < k) this.skip(obj.def.name, 'mana ability: fewer than X untapped tokens to tap'); } });
      return out;
    }
    if (!rd.counter && parts.length === 1 && parts[0].k === 'exile_own' && parts[0].n === 1 && need.has('exiledWay')) {
      const p = parts[0], cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || this) === this && RA.fits(this, F, p.f, o) && (!p.another || o !== obj) && (this.isHuman || (o !== obj && !o.isCommander)));
      if (!cands.length) return false;
      return this.varyBy(obj, cands, o => ({ exiledWay: [o] }), o => { if (o.zone === 'battlefield') { this.note(`    ${obj.def.name}: exiles ${o.def.name} for mana`); this.move(o, 'exile'); } else this.skip(obj.def.name, 'mana ability: ' + o.def.name + ' is gone'); });
    }
    return null;
  }
  /** T263: one choice per mana value among `cands` (the AI's: the least worth of each; Game#sources tries the smallest first). */
  varyBy(obj, cands, ctxOf, pay) {
    const by = new Map();
    const worth = o => (o.isToken ? -1 : 0) + (o.def.manaAbilities.length ? 3 : 0) + (o.isCommander ? 50 : 0);
    for (const o of cands) { const k = o.def.mv || 0, b = by.get(k); if (!b || worth(o) < worth(b)) by.set(k, o); }
    return [...by.keys()].sort((a, b) => a - b).slice(0, 12).map(k => { const o = by.get(k); return { ctx: ctxOf(o), what: o.def.name, obj: o, extra: () => pay(o) }; });
  }
  manaExtra(obj, cost, rec) {
    const rd = RA.read(rec.a, obj.def);
    if (rd.unread) return null;
    const once = rd.t.onceTurn;
    if (once && obj.manaOnceKey === this.turnKey) return false;
    const mark = () => { if (once) obj.manaOnceKey = this.turnKey; };
    const pays = [];
    // "Pay {E}{E}{E}" written as removing counters (Conversion Apparatus): energy, kept on the player.
    if (rd.counter) {
      if (rd.counter.x || rd.counter.any || rd.counter.from) return null;  // "Remove X storage counters: Add X mana": not a plain source
      const rc = this.counterPay(obj, rd.counter);
      if (!rc) return false;
      pays.push(rc.energy ? () => { this.you.pcounters.energy -= rc.energy; } : () => { obj.counters[rc.kind] -= rc.n; this.dirty(); });
    }
    for (const p of rd.parts) {
      if (p.k === 'none') continue;
      // "{T}, Mill a card: Add {C}" (Millikin): while the library is deep enough.
      if (p.k === 'mill') { if (this.you.library.length < 15) return false; pays.push(() => { for (const c of this.you.library.slice(0, p.n)) this.move(c, 'graveyard'); }); continue; }
      if (p.k === 'energy') { if (((this.you.pcounters || {}).energy || 0) < p.n) return false; pays.push(() => { this.you.pcounters.energy -= p.n; }); continue; }
      if (p.k === 'kwact') { const KA = require('./kwaction'); if (!KA.can(this, p)) return false; pays.push(() => { KA.perform(this, p, obj); }); continue; }   // T10: '{T}, Forage: Add …' (Thornvault Forager)
      // T8: "Put a -0/-1 counter on this creature: Add {G}" (Wall of Roots): the counter is the cost (no {T}: usable while
      // tapped or summoning sick, 302.6); the AI does not pay one its creature would die of (a person may: it is legal)
      if (p.k === 'counter_self' && /^[+-]\d+\/[+-]\d+$/.test(p.kind)) {
        const dt = +p.kind.split('/')[1];
        if (dt < 0 && !this.isHuman && this.isCreature(obj) && this.chars(obj).toughness - (obj.damage || 0) + dt <= 0) return false;
        pays.push(() => { this.addCounter(obj, p.kind, 1); this.dirty(); });
        continue;
      }
      // T241: "Exile a card from your graveyard: Add {C}." (Titans' Nest): cards of that kind other than the source, chosen as the
      // mana is used (the pilot's chooseExileFromGraveyard, as Game#activate's gy_exile)
      if (p.k === 'gy_exile' && !p.x && !p.self && p.n > 0) {
        const cands = () => this.you.graveyard.filter(o => o !== obj && gyKindOk(p.kind, o));
        if (cands().length < p.n) return false;
        pays.push(() => { const cs = cands(), picks = (this.pilot.chooseExileFromGraveyard(this, cs, p.n) || []).filter(o => cs.includes(o)).slice(0, p.n);
          for (const o of cs) { if (picks.length >= p.n) break; if (!picks.includes(o)) picks.push(o); }
          this.note(`    ${obj.def.name}: exiles ${picks.map(o => o.def.name).join(', ')} from the graveyard for mana`); for (const o of picks) this.move(o, 'exile'); });
        continue;
      }
      if (p.k === 'tap_others') {
        // "Tap an untapped creature you control" / "Tap two untapped Foods you control": tapping as a cost (not {T}) ignores summoning
        // sickness; the AI keeps its other mana sources out of it.
        const ok = o => o !== obj && !o.tapped && !o.phasedOut && RA.fits(this, F, p.f, o) && !o.def.manaAbilities.length && !o.def.tokenMana;
        if (this.bf.filter(ok).length < p.n) return false;
        pays.push(() => { const pick = this.bf.filter(ok).sort((a, b) => (this.isCreature(a) ? this.chars(a).power : -1) - (this.isCreature(b) ? this.chars(b).power : -1)).slice(0, p.n); for (const o of pick) o.tapped = true; this.dirty(); this.tappedNow(pick); });
        continue;
      }
      return null;
    }
    if (!pays.length) return null;
    return () => { for (const f of pays) f(); mark(); };
  }
  /**
   * Prowl: its own ("Prowl {2}{R}") or granted ("Dinosaur spells you cast have prowl {2}{R}", Hunting Velociraptor),
   * once a creature sharing a creature type with it dealt combat damage to a player this turn. The cost, or null.
   */
  prowlCost(obj) {
    if (obj.zone !== 'hand' || this.prowlKey !== this.turnKey) return null;
    const d = obj.def;
    if (!d.subLc.some(s => this.prowlSubs.has(s))) return null;
    const own = d.keywords.get('prowl');
    if (own && /\{/.test(own)) return own;
    for (const k of this.rules().grantProwl) if (d.subLc.includes(k.sub)) return k.cost;   // T18: read/grant_ability.js grant_prowl
    // (a permanent whose data holds no static record for the sentence, only its words: read from them, as before T18)
    for (const o of this.bf) {
      if (o.neutered || o.phasedOut) continue;
      const m = /\b([a-z]+) spells you cast have prowl (\{[^ .]+)/i.exec(o.def.text || '');
      if (m && d.subLc.includes(m[1].toLowerCase().replace(/s$/, ''))) return m[2];
    }
    return null;
  }
  /** Behold: from hand the least useful matching card; on the battlefield (when it must be exiled) only a token or a spare one. */
  beholdPick(bc, obj, pay) {
    const is = o => o !== obj && (F.hasSub(this, o, bc.sub) || o.def.types.has(bc.sub));
    // POOLA: the person chooses among every way (701.66a: a <quality> permanent they control, or a <quality> card from their hand);
    // asked only as the cost is paid (pay), never while legality is checked
    if (this.isHuman && this.pilot.chooseBehold) {
      const cands = this.you.hand.filter(is).concat(this.bf.filter(is));
      if (!pay || cands.length < 2) return cands[0] || null;
      return this.pilot.chooseBehold(this, cands, obj, bc) || cands[0];
    }
    const hand = this.you.hand.filter(is);
    if (hand.length) return this.pilot.chooseDiscard(this, 1, obj, { only: is })[0] || hand[0];
    const bf = this.bf.filter(o => is(o) && !o.isCommander && (!bc.exile || o.isToken || o.def.mv <= 2)).sort((a, b) => (a.isToken ? 0 : 1) - (b.isToken ? 0 : 1) || a.def.mv - b.def.mv);
    return bf[0] || null;
  }
  // Rad counters, at the beginning of the precombat main phase: mill that many; for each nonland card milled,
  // lose 1 life and a rad counter.
  radStep() {
    const pc = this.you.pcounters;
    if (!pc || !(pc.rad > 0) || this.over) return;
    const before = this.you.graveyard.length; this.mill(pc.rad);
    const nonland = this.you.graveyard.slice(before).filter(o => !o.def.isLand).length;
    this.note(`  rad: mill ${pc.rad}, ${nonland} nonland — lose ${nonland} life`);
    // T221: "You gain life rather than lose life from radiation" (Strong, the Brutish Thespian; read/replacement.js radGain)
    const gain = this.bf.some(o => !o.neutered && !o.phasedOut && o.def.rdReps && o.def.rdReps.radGain);
    if (nonland) { pc.rad -= nonland; if (gain) { this.note(`    gains life rather than loses it (radiation)`); this.gainLife(nonland); } else this.loseLife(nonland); this.emit('rad_lost', { amount: nonland }); }
  }
  // Life this player lost this turn (whoever's turn it is), for "if you didn't lose life this turn".
  /** P31c: which life-gain / life-loss event of this player's this turn this is (1 = the first; read/trigger_life.js "for the first time"). */
  lifeNth(kind) { const k = this.table ? this.table.turnId() : this.turnKey, m = this.lifeEvts && this.lifeEvts.k === k ? this.lifeEvts : (this.lifeEvts = { k, gain: 0, loss: 0 }); return ++m[kind]; }
  markLoss(n) { const k = this.table ? this.table.turnId() : this.turnKey; if (this.lossKey !== k) { this.lossKey = k; this.lossTurn = 0; } this.lossTurn += n; }
  lostThisTurn() { return this.lossKey === (this.table ? this.table.turnId() : this.turnKey) ? this.lossTurn : 0; }
  // A land on the battlefield, counting nontoken creatures under Ashaya's "are Forest lands" static.
  isLandObj(o) { return o.def.isLand || (!o.isToken && o.def.isCreature && o.zone === 'battlefield' && !!this.rules().creatureForests); }
  landCount() { return this.bf.filter(o => this.isLandObj(o)).length; }
  canTapForCost(obj) { return !obj.tapped && (!obj.def.isCreature || !obj.sick || this.hasKw(obj, 'haste') || this._hasteActs()); }
  /** The combat damage a creature assigns: its power, or its toughness under "Each creature you control assigns combat damage equal to its toughness rather than its power" (Felothar, Doran). */
  combatPower(o) {
    if (o.noCombatDmg && o.noCombatDmg === this.dmgKey()) return 0;               // "assigns no combat damage this turn"
    if (this._byT === undefined) { const y = this.you; this._byT = [].concat(y.library, y.hand, y.battlefield, y.command, y.graveyard, y.exile).some(x => RS.rdr(x.def).anyByToughness); }
    const ch = this.chars(o);
    if (this.hasKw(o, 'by_toughness')) return ch.toughness;   // granted until end of turn (Streetwise Negotiator's backup)
    if (!this._byT) return RS.rdr(o.def).selfByToughness ? ch.toughness : ch.power;
    if (ch.toughness > ch.power && this._rdFlag('byToughnessGt')) return ch.toughness;   // T218 (Ancient Lumberknot)
    return this._rdFlag('byToughness') || RS.rdr(o.def).selfByToughness ? ch.toughness : ch.power;
  }
  /** Creatures that may attack despite defender: "Creatures you control can attack as though they didn't have defender". */
  /** Elvish Refueler: during this player's turn, before any exhaust ability was activated this turn, exhaust abilities may be activated again. */
  exhaustAgainNow() { return (!this.table || this.table.active === this) && this.exhaustKey !== this.turnKey && this.bf.some(x => !x.neutered && !x.faceDown && RS.rdr(x.def).exhaustAgain); }
  /** May defenders attack? (a defAttack card) `o`: Weathered Sentinels may, at a player who attacked this player during their last turn. */
  defenderMayAttack(o) { return this._rdFlag('defAttack') || !!(o && this.hasKw(o, 'defender_ok')) || !!(o && !o.neutered && RS.rdr(o.def).defAttackers && this.livingOpps().some(p => this.attackedMeLast(p))); }
  /** Did opponent p attack this player during p's last turn? (Game#combatPhase records it) */
  attackedMeLast(p) { return !!(p && p.game && this.attackedByTurn && this.attackedByTurn[p.game.seat] === p.game.turnSeq); }
  /** A permanent of this player's whose printed rules (read/restriction.js def.rdr) have this field set. Cached per board. */
  _rdFlag(key) { const c = this._refresh(), k = 'rd:' + key; if (c[k] == null) c[k] = this.bf.some(o => !o.neutered && !!RS.rdr(o.def)[key]); return c[k]; }
  /** Is a permanent with this text on the battlefield (any seat for "each creature" texts is not needed: yours)? Cached per board. */
  // `own`: the permanent's own rules only, not text quoted in it (Tamiyo, Field Researcher's emblem "You may cast spells from your hand
  // without paying their mana costs." is the emblem's, from her −7; Omniscience's is its own).
  /** "You have no maximum hand size": a permanent of this player's that says so (its own words, not a quoted emblem or
   *  granted ability: Wrenn and Seven), or an emblem. Read as it applies, so it ends when the permanent leaves. */
  noMaxHand() { return this._rdFlag('noMaxHand') || this.grants('grantNoMax').some(k => k.src.attachedTo && !k.src.neutered && this.bf.includes(k.src.attachedTo)) || !!this.noMaxGame || (this.noMaxUntil != null && (this.turnSeq || 0) <= this.noMaxUntil) || (this.emblems || []).some(em => RS.emblemNoMax(em.text)) || (this.table ? this.table.games.filter(h => !h.eliminated) : [this]).some(h => h._rdFlag('noMaxHandAll')); }   // "Players have no maximum hand size": any player's permanent
  _rulesText(key, re, own) { const c = this._refresh(); if (c[key] == null) c[key] = this.bf.some(o => { const d = o.def; d._rt = d._rt || {}; if (d._rt[key] == null) d._rt[key] = re.test(own ? String(d.text || '').replace(/["“][^"”]*["”]/g, '') : (d.text || '')); return d._rt[key]; }); return c[key]; }
  /** "You may activate abilities of creatures you control as though those creatures had haste" (Shang-Chi, Tyvar). */
  _hasteActs() { const c = this._refresh(); if (c.hasteActs == null) c.hasteActs = this.bf.some(o => (o.def._hasteAct != null ? o.def._hasteAct : (o.def._hasteAct = /you may activate abilities of creatures you control as though those creatures had haste/i.test(o.def.text || '')))); return c.hasteActs; }
  /**
   * Mana rules on every seat's permanents (cards.js manaBonus: Utopia Sprawl, Mirari's Wake, Mana Flare, Crypt Ghast, Vorinclex),
   * as [{ src, home, sp }], with a signature so a seat's mana sources are worked out again when one of them changes.
   */
  manaBonuses() {
    const T = this.table, holder = T || this, tid = T ? T.turnId() : this.turnKey;
    const temp = (holder.tempManaBonus || []).filter(x => x.until === tid);      // High Tide: this turn's (effects runList)
    const key = (T ? T.epoch : this.epoch) + '|' + (temp.length ? tid + ':' + temp.length : '');
    if (holder._manaBonus && holder._manaBonus.key === key) return holder._manaBonus;
    const list = [];
    for (const h of T ? T.games.filter(x => !x.eliminated) : [this]) for (const o of h.bf) for (const sp of o.def.manaBonus || []) list.push({ src: o, home: h, sp });
    temp.forEach((x, i) => list.push({ src: { id: 'temp' + i, zone: 'battlefield', def: { name: x.name } }, home: x.home, sp: x.sp }));
    const sig = list.map(x => x.home.seat + ':' + x.src.id + ':' + (x.src.attachedTo ? x.src.attachedTo.id : '') + ':' + (x.src.chosenColor || '')).join(',');
    return (holder._manaBonus = { key, list, sig });
  }
  /**
   * What the game knows for the units an add_mana effect of `obj` makes (read/add_mana.js units()): the deck's identity, the
   * permanent's chosen colour, the colours of what it exiled, its own colours, the colours among what rd.among names, and the
   * colours / types the lands rd.whose controls could produce (106.7: a land whose own mana depends on such lands adds none).
   */
  manaEnv(obj, rd) {
    const env = { identity: this.identity };
    if (!rd) return env;
    const cols = o => (o && o.def && o.def.colors || []).join('');
    if (rd.colours === 'chosen') env.chosen = obj && obj.chosenColor || null;
    else if (rd.colours === 'noted') env.noted = obj && obj.notedMana || null;   // T76: Jeweled Amulet's last noted type
    else if (rd.colours === 'imprinted') {
      const ex = obj ? (this.table ? this.table.games : [this]).flatMap(h => h.you.exile).filter(o => o.exiledWith === obj || obj.imprinted === o) : [];
      if (obj && obj.imprinted && !ex.includes(obj.imprinted)) ex.push(obj.imprinted);
      env.imprinted = ex.map(cols).join('');
    } else if (rd.colours === 'own_colours') env.own = obj ? (this.chars(obj).colors || obj.def.colors || []).join('') : '';
    else if (rd.colours === 'among' || rd.colours === 'each_among') {
      const am = rd.among || {};
      const pool = am.zone === 'graveyard' ? this.you.graveyard : this.bf;
      env.among = pool.filter(o => (!am.legendary || o.def.isLegendary) && (!am.types || am.types.some(t => (t === 'creature' && am.zone !== 'graveyard') ? this.isCreature(o) : o.def.types.has(t)))
        && (!am.mono || (o.def.colors || []).filter(c => /[WUBRG]/.test(c)).length === 1)).map(cols).join('');
    } else if (rd.colours === 'could_produce') {
      const homes = rd.whose === 'opp' ? (this.table ? this.table.games.filter(h => h !== this && !h.eliminated) : []) : [this];
      const lands = homes.flatMap(h => h.bf.filter(o => h.isLandObj(o) && (rd.of !== 'basic' || (o.def.supertypes && o.def.supertypes.has('basic'))) && (rd.of !== 'gate' || o.def.subLc.includes('gate'))).map(o => [h, o]));
      env.could = [...new Set(lands.flatMap(([h, o]) => h.landProduces(o)).join('').split(''))].join('');
    }
    return env;
  }
  /** The colours / types land `o` could produce (106.7), not counting abilities that themselves ask what lands could produce. */
  landProduces(o) {
    const d = o.def, out = new Set(d.intrinsicMana || []);
    for (const rec of d.manaAbilities || []) for (const e of rec.a.effects || []) {
      if (!e || e.op !== 'add_mana') continue;
      const k = RM.kindOf(e, rec.a.text);
      if (k === 'could_produce' || k === 'unread') continue;
      const u = RM.units(e.rd, 1, this.manaEnv(o, e.rd)) || [];
      for (const x of u) for (const c of x) out.add(c);
    }
    return [...out];
  }
  /** The units add_mana effect `e` of `obj` makes, `n` times (read/add_mana.js units()). Null = unread. */
  manaUnits(obj, e, n, words) {
    RM.kindOf(e, words);
    return RM.units(e.rd, n, this.manaEnv(obj, e.rd));
  }
  /** The mana the rules add when `obj` is tapped for `units` (triggered mana abilities: straight into the pool), and whether it is kept from untapping. */
  manaBonusFor(obj, units) {
    const out = [], from = [];
    let same = 0;
    let freeze = false;
    const land = this.isLandObj(obj), basic = obj.def.supertypes && obj.def.supertypes.has('basic');
    for (const { src, home, sp } of this.manaBonuses().list) {
      if (src.zone !== 'battlefield') continue;
      if (sp.attached) { if (src.attachedTo !== obj) continue; }
      else {
        if (!sp.permanent && !land) continue;
        // T14 (read/add_mana.js bonusHead): a nonland permanent (Kinnan), a creature, an artifact token (Roxanne), a snow land
        if (sp.what === 'nonland' && land) continue;
        if (sp.what === 'creature' && !this.isCreature(obj)) continue;
        if (sp.what === 'artifact_token' && !(obj.isToken && obj.def.types && obj.def.types.has('artifact'))) continue;
        if (sp.snow && !(obj.def.supertypes && obj.def.supertypes.has('snow'))) continue;
        if (sp.sub && !obj.def.subLc.includes(sp.sub)) continue;
        if (sp.basic && !basic) continue;
        if (sp.whose === 'you' ? home !== this : sp.whose === 'opp' ? home === this : false) continue;
      }
      if (sp.monarch && !home.you.monarch) continue;                       // Regal Behemoth: "while you're the monarch"
      if (sp.forC && !units.some(u => u === 'C')) continue;                 // Forsaken Monument: "for {C}
      if (sp.sameName && !(src.imprinted && src.imprinted.def.name === obj.def.name)) continue;     // Extraplanar Lens
      if (sp.freeze) { freeze = true; continue; }
      const col = src.chosenColor;
      if (sp.ofChosen && !(col && units.some(u => u.includes(col)))) continue;
      let add;
      if (sp.kind === 'same') { same += sp.n; from.push(src.def.name); continue; }      // of the type the land made on this tap: filled in by the caller
      else if (sp.kind === 'chosen') add = Array(sp.n).fill(col || (this.identity && this.identity.length ? this.identity : 'C'));     // no colour on record (put in play by a test or an effect): any of theirs
      else if (sp.kind === 'any') add = Array(sp.n).fill(sp.anyColour ? RM.ANY : (this.identity && this.identity.length ? this.identity : 'C'));
      else add = sp.units.slice();
      out.push(...add); from.push(src.def.name);
    }
    return { units: out, same, from, freeze };
  }
  sources() {
    // T76: a mana ability that counts cards in hand (read/add_mana.js revealHand) is rebuilt when the hand changes
    const revealsHand = d => { if (!Object.prototype.hasOwnProperty.call(d, '_rvh')) Object.defineProperty(d, '_rvh', { value: (d.manaAbilities || []).some(r => r && r.a && !!(RM.ability(r.a) || {}).revealHand), enumerable: false, configurable: true }); return d._rvh; };
    LAY.fresh(this);
    const c = this._refresh();
    const mb = this.manaBonuses();
    // An ability that reads another player's lands (Exotic Orchard: rd.whose 'opp') is read again when any seat's board changes.
    // T342: an ability that doubles the pool (read/add_mana.js 'double_pool') is rebuilt when the pool changes
    const doublesPool = d => { if (!Object.prototype.hasOwnProperty.call(d, '_dbp')) Object.defineProperty(d, '_dbp', { value: (d.manaAbilities || []).some(r => r && r.a && (r.a.effects || []).some(e => e && e.rd && e.rd.colours === 'double_pool')), enumerable: false, configurable: true }); return d._dbp; };
    let sig = (this.bf.some(o => doublesPool(o.def)) ? '|P' + this.you.pool.map(String).join(',') : '') + mb.sig + (this.table && this.bf.some(o => o.def.manaReadsOpp) ? '|' + this.table.epoch : '') + this.you.hand.filter(o => o.def.handMana && o.def.handMana.length).map(o => '|h' + o.id).join('') + (this.bf.some(o => revealsHand(o.def)) ? '|H' + this.you.hand.map(o => o.id).join(',') : '');
    // T238: land mana replacements from any player's permanent (Table#locksOn land_mana)
    const landMana = this.table ? this.table.locksOn(this).filter(x => x.l.kind === 'land_mana').map(x => x.l) : [];
    if (landMana.length || (c.sourcesSig && /\|lm/.test(c.sourcesSig))) sig += '|lm' + landMana.map(l => l.unit + l.min + (l.amount ? 'a' : '')).join(',');
    if (c.sources && c.sourcesSig === sig) return c.sources;
    c.sourcesSig = sig;
    const out = c.sources = [];
    const rules = this.rules();
    // "If you tap a permanent for mana, it produces twice / three times as much" (Mana Reflection, Nyxbloom Ancient).
    const multAll = this.bf.reduce((m, o) => m * (o.def.manaMult || 1), 1);
    const multB = this.bf.reduce((m, o) => m * (o.def.manaMultBasic || 1), 1);   // basic lands only (Virtue of Strength)
    for (const obj of this.bf) {
      const d = obj.def;
      if (this.table && this.table.cantActivateWhy(this, obj)) continue;   // its mana abilities can't be activated either (605.1a; T119: a Treasure under Collector Ouphe too)
      if (d.tokenMana) {
        // Goldspan Dragon: Treasures have "…: Add two mana of any one color": both of one colour, chosen as it is made
        // (`linked`, as a land with a choice of colours: planPay tries each colour)
        const dbl = rules.treasureDouble && /treasure/i.test(d.name), id = RM.ANY;     // "one mana of any color": any of the five
        const linked = dbl && id.length > 1 ? { colours: id, build: c => [c, c] } : null;
        out.push({ id: obj.id, obj, units: dbl ? (linked ? linked.build(id[0]) : [id, id]) : [id], oneShot: true, linked });
        continue;
      }
      // Imprisoned in the Moon: "a colorless land with '{T}: Add {C}'" and nothing else.
      if (obj.neutered && obj.neutered.land) { if (!obj.tapped) out.push({ id: obj.id, obj, units: ['C'] }); continue; }
      // A land set to a basic land type until end of turn (Moonbow Illusionist, 305.7): only that type's mana ability.
      { const lt = obj.mods && obj.mods.find(m => m.landType); if (lt && d.isLand) { const u = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' }[lt.landType]; if (u && !obj.tapped) out.push({ id: obj.id, obj, units: [u] }); continue; } }
      const gm = this.grants('grantMana');
      const grants = gm.length ? gm.filter(k => (k.attached ? k.src.attachedTo === obj && (!k.attWhile || F.matches(this, k.attWhile, obj, k.src)) : F.matches(k.g || this, k.filter, obj, k.src)) && !this.lostSince(obj, k.src.ts)) : [];
      const typed = d.isLand ? rules.landUnits : (rules.creatureForests && d.isCreature && !obj.isToken && obj.zone === 'battlefield') ? (this.canTapForCost(obj) ? ['G', ...rules.landUnits] : []) : [];
      const manaRecs = (d.inherits || obj.gainedMana || this.inheritSources(obj).length ? this.manaRecs(obj) : d.manaAbilities).filter(rec => !RKW.maxSpeedOff(this, d, rec));   // K6b: max speed (702.178a)
      if (!manaRecs.length && !d.intrinsicMana.length && !grants.length && !typed.length) continue;
      const options = [];
      let oneShot = false;
      for (const u of typed) if (!obj.tapped) options.push({ units: [u], input: 0, life: 0 });
      for (const k of grants) {
        if (k.tap && !this.canTapForCost(obj)) continue;
        // a granted "{T}, Sacrifice this artifact: Add one mana of any color" (Ninja Pizza's Foods, Lotus Ring's creature): an
        // option with a sacrifice (oneShot: Game#pay sacrifices the permanent), tried after the permanent's free ones, as a
        // printed one is
        if (k.own) { const u = RM.units({ colours: 'own_colours' }, k.n, this.manaEnv(obj, { colours: 'own_colours' })); if (u && u.length) options.push({ units: u, input: 0, life: 0, sac: !!k.sac }); if (k.sac) oneShot = true; continue; }
        const opt = { units: (k.any ? Array(k.n).fill(k.anyColour ? RM.ANY : this.identity) : k.units), input: 0, life: k.life || 0, sac: !!k.sac };
        if (k.sac) oneShot = true;
        if (k.only) opt.only = spendOnly(k.only, obj);                    // the granted ability's spend restriction (Nexos)
        if (k.oneColour) opt.oneColour = true;                             // "… mana of any one color" (all of one colour)
        if (k.rad) opt.extra = () => this.givePlayerCounter('rad', k.rad, { by: this });   // "You get two rad counters." on use
        options.push(opt);
      }
      for (const u of d.intrinsicMana) if (this.canTapForCost(obj)) options.push({ units: [u], input: 0, life: 0 });   // 302.6: a land that is a creature taps for mana only once it isn't summoning sick
      for (const rec of manaRecs) {
        let cost = rec.a.cost || {};
        // T104: the data lost a printed {T} ("{T}: Add {C}." with an empty cost, Boreal Druid): the text's cost is the cost
        if (!cost.tap && /^\{T\}(?::|,)/.test(String(rec.a.text || '').trim())) cost = Object.assign({}, cost, { tap: true });
        if (!rec.granted && !this.active(obj, rec)) continue;
        const mc = cost.mana ? parseCost(cost.mana) : null;
        // "{1}, {T}: Add {B}{R}" (Signets) is a source with an input; anything stranger is left unused.
        // Removing counters or tapping other untapped permanents is paid when the mana is used (`extra`).
        let extra = null;
        // T263: an amount the cost's own choice sets (manaVary: "Remove any number of charge counters … for each counter removed this
        // way", "Exile a creature you control: … the exiled creature's mana value"): one option per choice, each paying its own choice
        let vary = null;
        if (cost.other || cost.remove_counter) {
          vary = this.manaVary(obj, cost, rec);
          if (vary === false) continue;
          if (vary) extra = vary[0].extra;
        }
        if (!vary && (cost.other || cost.remove_counter)) {
          extra = this.manaExtra(obj, cost, rec);
          if (extra === false) continue;
          if (!extra) { this.skip(d.name, 'mana ability with an extra cost (unused)'); continue; }
        }
        // T104: "{1}: Add one mana of any color. Activate only once each turn." (Three Tree Mascot): no {T}, a mana input, once a turn
        const onceNoTap = !cost.tap && !cost.discard && !cost.sacrifice && !cost.life && !cost.other && !cost.remove_counter && mc && !mc.x && !mc.life && mc.mv > 0 && RA.read(rec.a, d).t.onceTurn;
        // T104: "Discard a card: Add {B}." (Skirge Familiar): one card from hand, chosen as the mana is used (pilot.chooseDiscard; the
        // person is asked). Planned only with a second card in hand (the spell being paid for may still be there as costs are planned).
        const discardOne = cost.discard === 1 && !cost.tap && !mc && !cost.life && !cost.sacrifice && !cost.other && !cost.remove_counter && !cost.untap_symbol;
        if (discardOne && !extra) {
          if (this.you.hand.length < 2) continue;
          extra = () => { const [c] = this.pilot.chooseDiscard(this, 1, null, { purpose: 'cost' }) || []; if (c && c.zone === 'hand') { this.note(`    ${d.name}: discards ${c.def.name} for mana`); this.discard(c); } else this.skip(d.name, 'mana ability: no card to discard'); };
        }
        // T235: "{2}: Add one mana of any color." (Energy Refractor, Prismite): no {T}, only mana paid: offered once a payment (noTap,
        // as Treasonous Ogre's life), and as a filter (it makes no more than it costs), used when nothing else pays
        const plain = mc && !mc.x && !mc.life && !cost.discard && !cost.sacrifice && !cost.life && !cost.other && !cost.remove_counter;
        const manaOnly = plain && !cost.tap && !cost.untap_symbol && mc.mv > 0 && !onceNoTap;
        if (manaOnly && !extra) extra = () => this.note(`    ${d.name}: pays ${cost.mana} for mana`);
        // T235: "{2}, {Q}: Add one mana of any color." (Pili-Pala; {Q} 107.6): untapping it is the cost, so it must be tapped, and a
        // creature waits out summoning sickness (302.6), as Game#activate's untap_self
        const untapQ = plain && !cost.tap && cost.untap_symbol;
        if (untapQ) {
          if (!obj.tapped || (this.isCreature(obj) && obj.sick && !this.hasKw(obj, 'haste') && !this._hasteActs())) continue;
          extra = () => { obj.tapped = false; this.dirty(); this.untappedNow([obj]); this.note(`    ${d.name}: untaps ({Q}) for mana`); };
        }
        if ((cost.discard && !discardOne) || (cost.untap_symbol && !untapQ) || (mc && (mc.x || mc.life)) || (mc && mc.mv > 0 && !cost.tap && !onceNoTap && !manaOnly && !untapQ && !vary)) { this.skip(d.name, 'mana ability with an extra cost (unused)'); continue; }
        const input = mc ? mc.generic : 0, inputPips = mc ? mc.pips : [];
        if (cost.life && (this.you.life <= 12 + cost.life || (this.table && this.table.costBanWhy(this, 'life', true)))) continue;
        let sac = cost.sacrifice;
        if (sac && (sac.types || sac.sub) && !/^this\b/i.test(sac.text || '') && !/\bsacrifice this\b/i.test(rec.a.text || '')) {
          // T23: "Sacrifice an artifact: Add {C}{C}" (Krark-Clan Ironworks), "{T}, Sacrifice a Food: Add one mana of any color" (Gilded
          // Goose), "{T}, Sacrifice a Forest: Add three mana …" (Orcish Lumberjack): a permanent of that kind is the cost, chosen as the
          // mana is used (the AI: pilot.chooseSacrifice, never its commander or the source itself; the person: asked). A creature or
          // "permanent" outlet stays sacOutlets()' (the sacrifice engine).
          if (extra || !require('./read/words_only').sacFodder(rec.a)) continue;
          const fod = () => this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && F.matches(this, Object.assign({}, sac, { controller: null }), o, obj) && (this.isHuman || (o !== obj && !o.isCommander)));
          if (!fod().length) continue;
          const kind = String(sac.text || [].concat(sac.sub || [], sac.types || []).join(' ')).replace(/^an? /i, '');
          // T263: "Add an amount of {B} equal to the sacrificed artifact's mana value" (Priest of Yawgmoth): one option per mana value
          // among the permanents it may sacrifice, each sacrificing its own (ctx.sacrificed)
          if (manaNeeds(rec.a).has('sacrificed')) { vary = this.varyBy(obj, fod(), o => ({ sacrificed: o }), o => { if (o.zone === 'battlefield') { this.note(`    ${d.name}: sacrifices ${o.def.name}`); this.sacrifice(o); } else this.skip(d.name, 'mana ability: ' + o.def.name + ' is gone'); }); extra = vary[0].extra; sac = null; }
          else extra = () => { const cs = fod(); const [o] = cs.length ? this.pilot.chooseSacrifice(this, cs, 1, obj) || [] : []; if (o) { this.note(`    ${d.name}: sacrifices ${o.def.name}`); this.sacrifice(o); } else this.skip(d.name, 'mana ability: no ' + kind + ' left to sacrifice'); };
          sac = null;
        }
        // "{0}: Add X mana … Activate only during your turn and only once each turn." (Vivi Ornitier): no tap, once a turn.
        if (!cost.tap && !sac && !extra && (rec.a.activation_limit === 'once_each_turn' || onceNoTap) && (!mc || mc.mv === 0 || onceNoTap)) {
          if (obj.manaOnceKey === this.turnKey) continue;
          if (RA.read(rec.a, d).t.yourTurn && (this.table ? this.table.active !== this : this.phase === 'opp')) continue;
          extra = () => { obj.manaOnceKey = this.turnKey; this.note(`    ${d.name}: mana, once this turn`); };
        }
        // T104: "Pay 3 life: Add {R}." (Treasonous Ogre): no {T}; the life is the option's (paid by Game#pay, 119.4), used once a payment
        if (!cost.tap && !sac && !extra && cost.life > 0 && !mc && !cost.discard && !cost.other && !cost.remove_counter) extra = () => this.note(`    ${d.name}: pays ${cost.life} life for mana`);
        if (!cost.tap && !sac && !extra) { if (!d.isLand) { this.skip(d.name, 'mana ability with no tap cost (unused)'); continue; } }
        if ((cost.tap || (!extra && !sac)) && !this.canTapForCost(obj)) continue;   // ("Sacrifice this land: Add {B}" with no {T}, Rain of Filth: tapped or not)
        const rm = RM.ability(rec.a) || {};
        for (const vv of vary || [null]) {
        if (vv) extra = vv.extra;
        let units = [];
        let ok = true, only = rm.only ? spendOnly(rm.only, obj) : null, pain = 0, doublePool = false, oneCol = false, perColour = null; const hurts = []; let modeAlts = null;
        if (rm.only && rm.only.unread) this.skip(d.name, 'spend restriction not read: ' + rm.only.unread);
        for (let e of rec.a.effects) {
          // "{T}: Add {G} or {W}" written as a choice of modes: one mana of either.
          if (e.op === 'modal' && e.modes && (e.modes.options || []).length && e.modes.options.every(o => o.length === 1 && o[0].op === 'add_mana')) {
            const each = e.modes.options.map(o => this.manaUnits(obj, o[0], F.quantity(this, o[0].n, { src: obj }, 1), rec.a.text));
            if (each.every(u => u && u.length === 1)) { units.push([...new Set(each.map(u => u[0]).join('').split(''))].join('')); continue; }
            // T119: "{W/U}, {T}: Add {W}{W}, {W}{U}, or {U}{U}" (filter lands): modes of the same size are each an option of their own
            // (`modeAlts`: alts the payment planner tries), not only the first
            if (!modeAlts && each.length > 1 && each.every(u => u && u.length > 1 && u.length === each[0].length)) { modeAlts = { at: units.length, k: each[0].length, rest: each.slice(1) }; units = units.concat(each[0]); continue; }
            if (each[0]) { units = units.concat(each.slice().sort((x, y) => y.length - x.length)[0]); continue; }
          }
          // "{T}: Add {C}. If Gemstone Caverns has a luck counter on it, instead add one mana of any color.": with the
          // counter, the branch's mana replaces what came before it.
          if (e.op === 'branch' && e.condition && (e.sub || []).length && e.sub.every(x => x.op === 'add_mana')) {
            const cm = RB.flow(e.condition, 35);
            if (cm && (!cm[1] || cm[1].toLowerCase() === String(d.name).toLowerCase())) {
              if (((obj.counters || {})[cm[2].toLowerCase()] || 0) > 0) {
                const alt = [];
                for (const x of e.sub) { const u = this.manaUnits(obj, x, F.quantity(this, x.n, { src: obj }, RM.count(x, rec.a.text)), rec.a.text); if (u) alt.push(...u); }
                if (alt.length) units = alt;
              }
              continue;
            }
          }
          // (P9c) "If you control an Urza's Mine and an Urza's Power-Plant, add {C}{C}{C} instead" (read/add_mana.js rm.branches):
          // a true condition's mana replaces (instead) or adds to what came before; an unread one is a gap and adds nothing.
          { const br = (rm.branches || []).find(b => b.e === e);
            if (br) {
              const r = F.condition(this, e.condition, { src: obj });
              if (r === null) this.skip(d.name, 'mana condition: ' + (e.condition.text || ''));
              if (r === true) {
                const alt = [];
                for (const x of e.sub) { const u = this.manaUnits(obj, x, F.quantity(this, x.n, { src: obj }, RM.count(x, rec.a.text)), rec.a.text); if (!u) { this.skip(d.name, 'mana type: ' + ((x.rd && x.rd.unread) || x.mana)); continue; } if (u.length > 1 && RM.oneColour(x, rec.a.text)) oneCol = true; alt.push(...u); }
                if (alt.length) units = br.instead ? alt : units.concat(alt);
              }
              continue;
            } }
          // Riders are not mana: "Spend this mana only to cast…" limits it (read with the ability: a.rdMana.only); a painland's
          // damage is not paid here.
          if (e.op === 'lose_life' && RM.painDamage(e, rec.a)) e = RM.painDamage(e, rec.a);   // T241: "This land deals 1 damage to you" filed as lose_life (Cabal Pit)
          if (e.op !== 'add_mana') { if (e.op === 'damage') { hurts.push(e); if (e.rd ? e.rd.to === 'you' : e.target && e.target.who === 'you') pain += F.quantity(this, e.n, { src: obj }, 0) || 0; } continue; }
          const ctx = Object.assign({ src: obj }, vv && vv.ctx);
          // "If this creature has a +1/+1 counter on it, add three mana of that type instead" (Incubation Druid): a later add
          // with a condition replaces (rd.instead) or adds to what came before; a false one is passed over.
          if (e.condition && !(e.rd && e.rd.condRead)) { const r = F.condition(this, e.condition, ctx); if (r !== true) { if (r === null) this.skip(d.name, 'mana condition: ' + e.condition.text); if (r === false && units.length) continue; ok = false; break; } }
          // T76: "Reveal any number of artifact cards in your hand. Add {C}{C} for each card revealed this way." (read/add_mana.js
          // revealHand): the mana for every matching card in hand; they are revealed as the mana is made
          if (rm.revealHand) { const shown = RM.revealHandCards(rm.revealHand, this.you.hand); if (!shown.length) { ok = false; break; } for (const _ of shown) units = units.concat(rm.revealHand.units);
            const names = shown.map(o => o.def.name).join(', '); extra = () => this.note(`    ${d.name}: reveals ${names}`); continue; }
          // T342: "Double the amount of each type of unspent mana you have" (Doubling Cube; 701.10f): one more of each unit in
          // the pool, of the same type and with no restriction (106.6: a restriction is not part of the type). Its input is paid
          // by other sources (mana.js planPayment doublePool), so the pool it doubles is the pool as it is now.
          if (e.rd && e.rd.colours === 'double_pool') { const pu = this.you.pool.map(x => String(x).split(M.NO_GENERIC).join('')).filter(Boolean); if (!pu.length) { ok = false; break; } units = units.concat(pu); doublePool = true; continue; }
          let n = RM.kindOf(e, rec.a.text) === 'each_among' ? 1 : F.quantity(this, e.n, ctx, RM.count(e, rec.a.text));     // "for each colour among …": the colours are the count
          if (n > MAX_MANA_PER_SOURCE) { n = MAX_MANA_PER_SOURCE; this.skip(d.name, 'mana from one source capped at ' + MAX_MANA_PER_SOURCE); }                  // more than any turn can spend
          if (n == null || !Number.isFinite(n)) { this.skip(d.name, 'mana amount: ' + ((e.n && e.n.formula) || e.text || '')); ok = false; break; }
          const u = this.manaUnits(obj, e, n, rec.a.text);
          if (!u) { this.skip(d.name, 'mana type: ' + ((e.rd && e.rd.unread) || e.mana)); ok = false; break; }
          if (u.length > 1 && RM.oneColour(e, rec.a.text)) oneCol = true;       // "three mana of any one color": all one colour
          // "Choose a color. Add … equal to your devotion to that color" (Nykthos): how much depends on the colour named.
          if (e.rd && e.rd.colours === 'choose' && e.n && e.n.kind !== 'fixed') {
            perColour = {};
            for (const c of 'WUBRG') { const k = Math.min(MAX_MANA_PER_SOURCE, F.quantity(this, e.n, { src: obj, chosenColor: c }, 1) || 0); if (k > 0) perColour[c] = Array(k).fill(c); }
            const best = Object.keys(perColour).sort((a, b) => perColour[b].length - perColour[a].length)[0];
            units = units.concat(best ? perColour[best] : []); continue;
          }
          units = e.rd && e.rd.instead && e.condition ? u : units.concat(u);
        }
        // (P9c) a filter that makes no more than it costs ("{2}, {T}, Sacrifice this artifact: Add {U}{B}", Cascading Cataracts):
        // offered only as an alternative (`filter`), used when nothing else pays
        // T235: one that makes LESS than it costs ("{1}, {T}: Add one mana of any color", Celestial Prism) is a filter too: it turns
        // generic mana into a colour, which is worth it only when nothing else pays (the planner pays its input from other sources)
        if (!ok || !units.length) continue;
        // ...but not one whose "when you spend this mana" rider is not played (Opal Palace, Study Hall: words:add_mana, D10b)
        if (units.length <= input + inputPips.length && rm.rider && !rm.grant) continue;
        if (rm.unreadRider) this.skip(d.name, 'mana ability: ' + rm.unreadRider);
        if (rm.noGeneric) units = units.map(u => (u.includes(M.NO_GENERIC) ? u : u + M.NO_GENERIC));   // T40 (read/add_mana.js rd.noGeneric)
        const opt0 = { abilText: rec.a.text || null, units, filter: units.length <= input + inputPips.length, sac: !!sac, riders: (rm.riders || []).length ? rm.riders : null, oneColour: oneCol, perColour, input, inputPips, life: (cost.life || 0) + pain, pain, hurts: hurts.length ? hurts : null, only, grant: rm.grant || null, extra: extra || null, noTap: !!extra && !cost.tap, freeze: !!rm.freeze, gainedRec: rec.granted && /^gained:mana:/.test(String(rec.idx || '')) ? rec : null, vary: vv ? rec : null, varyWhat: vv ? vv.what : null, tapOthers: (vv && vv.tapOthers) || null };   // (T342 tapOthers)
        // T157: "Sacrifice this artifact: Add {R}" with no {T} and nothing else to pay (the Ramos artifacts): its own source beside the tap (below)
        if (sac && !cost.tap && !mc && !extra && !cost.life && !cost.discard && !cost.other && !cost.remove_counter && !cost.untap_symbol && !opt0.riders && !opt0.filter) opt0.sacOnly = true;
        if (doublePool) opt0.doublePool = true;   // T342
        options.push(opt0);
        if (modeAlts) for (const u of modeAlts.rest) options.push(Object.assign({}, opt0, { units: units.slice(0, modeAlts.at).concat(u, units.slice(modeAlts.at + modeAlts.k)) }));
        if (sac) oneShot = true;
        }
      }
      if (!options.length) continue;
      { const ml = manaLifeOf(d);   // T45: "Mana abilities of this land cost an additional 1 life to activate" (Thran Portal)
        if (ml) { if (this.you.life <= 12 + ml || (this.table && this.table.costBanWhy(this, 'life', true))) continue; for (const o of options) o.life = (o.life || 0) + ml; } }
      const choose = (opts, noAlts) => {
        if (!opts.length) return null;
        const every = opts;
        if (!noAlts) {
          opts = opts.filter(o => !o.filter);
          if (!opts.length) return { id: obj.id, obj, units: [], input: 0, inputPips: [], life: 0, oneShot: false, alts: every.map(o => choose([o], true)) };
        }
        let pick, raw = null;
        if (opts.every(o => o.units.length === 1 && !o.input && !o.extra && !o.riders && !o.freeze && (!o.sac || opts.length === 1) && (o.life || 0) === (o.pain || 0))) {   // (T58: a freezing ability is its own option: Cinder Marsh's {C} first, {B} or {R} as the alt)
          // one mana of any of these colours; "{T}: Add {U} or {B}. This artifact deals 1 damage to you" (painlands, Talismans):
          // the damage only when a colour only that ability makes is spent (Game#pay reads what each unit paid)
          const freeOpts = opts.filter(o => !o.pain), sore = opts.filter(o => o.pain);
          pick = { units: [[...new Set(opts.map(o => o.units[0]).join('').split(''))].join('')], input: 0, life: freeOpts.length ? 0 : Math.min(...sore.map(o => o.pain)), gainedRec: opts.length === 1 ? opts[0].gainedRec || null : null,
            painOpts: sore.length ? sore.map(o => ({ colours: o.units[0], hurts: o.hurts, pain: o.pain })) : null, freeColours: freeOpts.map(o => o.units[0]).join(''), sac: opts.length === 1 && opts[0].sac, only: opts.length === 1 ? opts[0].only || null : null, grant: opts.length === 1 ? opts[0].grant || null : null };
        }   // (one option only: then the mana is that ability's)
        else {
          const net = o => o.units.length - o.input - (o.inputPips || []).length;
          // A land that taps for one mana with no strings is kept simple; the filter ability is used only when it nets more.
          // (P9c) ties: the ability that costs nothing more (no sacrifice, no counter or energy paid) first
          const more = o => (o.sac ? 2 : 0) + (o.extra ? 1 : 0);
          raw = pick = opts.slice().sort((a, b) => (a.vary ? 1 : 0) - (b.vary ? 1 : 0) || (a.vary && b.vary ? net(a) - net(b) : net(b) - net(a)) || a.life - b.life || (a.input + (a.inputPips || []).length) - (b.input + (b.inputPips || []).length) || more(a) - more(b))[0];
        }
        if (rules.lantern && d.isLand && pick.units.length === 1) pick = { units: [RM.ANY], input: pick.input, inputPips: pick.inputPips, life: pick.life, pain: pick.pain, hurts: pick.hurts };
        // Tapped for mana: Mana Reflection / Nyxbloom multiply what it makes; Utopia Sprawl, Mirari's Wake, Mana Flare… add theirs.
        let bonus = null, linked = null;
        const mult = multAll * (d.isLand && d.supertypes && d.supertypes.has('basic') ? multB : 1);
        if (!pick.input && !pick.sac && !pick.noTap && pick.units.length) {
          const made = pick.units;
          bonus = this.manaBonusFor(obj, made);
          const other = bonus.units, same = bonus.same;
          // What the land makes on this tap, multiplied (Mana Reflection) and with "one mana of any type that land produced" (Mirari's Wake):
          // all of the one type it made. A land with a choice ({W} or {U}) is one colour per tap: `linked` builds the units for a colour.
          const build = made1 => [].concat(...Array(mult).fill(made1), Array(same).fill(made1[0]), other);
          if ((mult > 1 || same) && made.length === 1 && made[0].length > 1) linked = { colours: made[0], build: c => build([c]) };
          pick = Object.assign({}, pick, { units: linked ? build([made[0][0]]) : [].concat(...Array(mult).fill(made), same ? Array(same).fill(made.length === 1 ? made[0] : [...new Set(made.join('').split(''))].join('')) : [], other) });
        }
        // "Add three mana of any one color" (Gilded Lotus; Lion's Eye Diamond's sacrifice): one colour for all of it, chosen as it
        // is tapped. `linked`, as a land with a choice: planPay tries each colour.
        if (!linked && pick.perColour && Object.keys(pick.perColour).length) {
          const per = pick.perColour, cs = Object.keys(per).join('');
          linked = { colours: cs, build: c => (per[c] || []).slice(), most: Object.keys(per).sort((a, b) => per[b].length - per[a].length)[0] };
        } else if (!linked && pick.oneColour && pick.units.length > 1) {
          const base = pick.units.find(u => u.length > 1);
          if (base && pick.units.filter(u => u === base).length > 1) { const all = pick.units.slice(); linked = { colours: base, build: c => all.map(u => (u === base ? c : u)) }; pick = Object.assign({}, pick, { units: linked.build(base[0]) }); }
        }
        const entry = { id: obj.id, obj, units: pick.units, input: pick.input, inputPips: pick.inputPips || [], life: pick.life, pain: pick.painOpts ? pick.life : pick.pain || 0, hurts: pick.hurts || null, painOpts: pick.painOpts || null, freeColours: pick.freeColours || '', oneShot: !!pick.sac, extra: pick.extra || null, noTap: !!pick.noTap, gainedRec: pick.gainedRec || null,
          bonusFrom: bonus && bonus.from.length ? bonus.from : null, freeze: !!(bonus && bonus.freeze) || !!pick.freeze, mult: mult > 1 && !pick.input && !pick.sac && !pick.noTap ? mult : 1, linked, riders: pick.riders || null, only: pick.only || null, grant: pick.grant || null, doublePool: !!pick.doublePool, abilText: pick.abilText || null };   // T342: doublePool; T122: the restriction / rider its mana carries (mana.js tagUnit)
        // (P9c) The permanent's other mana abilities, one per tap like this one (605.1a: each is its own ability): offered as
        // alternatives (`alts`) the payment planner tries when the first does not pay (Game#_planPay, legal.js payPlan), each
        // with its own costs (life, a counter, a sacrifice: oneShot) and riders. The person names one by its colour
        // (legal.js tapForMana) or by its ability.
        if (!noAlts) { const alts = every.filter(o => (raw ? o !== raw : o.filter)).map(o => choose([o], true)).filter(Boolean); if (alts.length) entry.alts = alts; }
        if (pick.varyWhat) entry.varyWhat = pick.varyWhat;   // T263: the choice its cost makes (legal.js names it)
        if (pick.tapOthers) entry.tapOthers = pick.tapOthers;   // T342: the permanents its cost taps (mana.js planPayment)
        { const vs = every.filter(o => o.vary); if (vs.length > 1) entry.varyMax = Math.max(...vs.map(o => o.units.length - (o.input || 0) - (o.inputPips || []).length)); }   // T263 (Game#available)
        return entry;
      };
      // T238: a land's mana replaced (read/restriction.js land_mana: Damping Sphere's {C} for two or more, Contamination's {B}):
      // on each way the land is tapped for mana, before a multiplier (616.1: the land's controller orders them)
      if (landMana.length && this.isLandObj(obj)) for (let i = 0; i < options.length; i++) {
        let o = options[i];
        if (o.noTap || !(o.units || []).length) continue;
        for (const l of landMana) if (o.units.length >= l.min) o = Object.assign({}, o, { units: l.amount ? [l.unit] : o.units.map(() => l.unit), perColour: undefined, oneColour: false });
        options[i] = o;
      }
      // T157 (Ramos artifacts): "{T}: Add one mana of any color" and "Sacrifice this artifact: Add {R}" are two abilities, and the
      // second has no {T}: one payment may tap the artifact for its first and then sacrifice it for its second (605.3a, 601.2g).
      // The sacrifice is its own source (id '<id>:sac', `after`: Game#pay sacrifices it once the tap is done); only while the
      // artifact is untapped and something else taps it (when tapped, the sacrifice is the permanent's only option, as before).
      { const sacOnly = options.filter(o => o.sacOnly && !o.only), rest = options.filter(o => !o.sacOnly);
        if (sacOnly.length && rest.length && !obj.tapped && !rest.some(o => o.sac) && sacOnly.every(o => !o.modeAlt)) {
          options.splice(0, options.length, ...rest);
          const se = choose(sacOnly, true);
          if (se) out.push(Object.assign(se, { id: obj.id + ':sac', oneShot: true, after: obj.id }));
        } }
      // Mana with a spending restriction is offered only for spells it may pay for (`sourcesFor`).
      const free = choose(options.filter(o => !o.only)), limited = options.filter(o => o.only);
      if (!limited.length) { out.push(free); continue; }
      const entry = free || { id: obj.id, obj, units: [], input: 0, inputPips: [], life: 0, oneShot: false };
      // (T263: a varying ability's choices with one restriction are planned together: the first is tried, the others are its alts)
      entry.limited = limited.map(o => ({ only: o.only, pick: choose((free ? options.filter(x => !x.only) : []).concat(o.vary ? limited.filter(x => x.vary === o.vary) : [o])), own: choose([o], true) }));   // T122 own: that ability alone (tapped into the pool by the person: legal.js tapForMana)
      out.push(entry);
    }
    // (P11b) "Exile this card from your hand: Add {R}" (Simian Spirit Guide, read/activated.js rd.handExile): a mana ability that
    // works from the hand; used last (oneShot), the card exiled as its mana is used (handCard: never sacrificed or tapped).
    for (const obj of this.you.hand) for (const rec of obj.def.handMana || []) {
      if (this.table && this.table.cantActivateWhy(this, obj)) continue;
      const u = (rec.a.effects || []).length === 1 && rec.a.effects[0].op === 'add_mana' ? this.manaUnits(obj, rec.a.effects[0], F.quantity(this, rec.a.effects[0].n, { src: obj }, 1), rec.a.text) : null;
      if (!u || !u.length) { this.skip(obj.def.name, 'mana ability from the hand: its mana is not read'); continue; }
      out.push({ id: obj.id, obj, units: u, input: 0, inputPips: [], life: 0, oneShot: true, handCard: true, noTap: true, extra: () => { if (obj.zone === 'hand') { this.note(`    exiles ${obj.def.name} from hand for mana`); this.move(obj, 'exile'); } } });
    }
    // A land that makes one colour of a choice, with its extra mana of that type: by default the colour the other sources make least.
    for (let i = 0; i < out.length; i++) {
      const s = out[i];
      if (!s || !s.linked) continue;
      const have = c => out.reduce((n, x) => n + (x === s ? 0 : x.units.filter(u => u.includes(c)).length), 0);
      const c = s.linked.most || s.linked.colours.split('').sort((a, b) => have(a) - have(b))[0];
      out[i] = Object.assign({}, s, { units: s.linked.build(c) });
    }
    return out;
  }
  /** A source whose tap is one colour of a choice (see `linked` in sources()) made of colour `c`, or itself. */
  linkedAs(s, c) { return s.linked && s.linked.colours.includes(c) ? Object.assign({}, s, { units: s.linked.build(c) }) : s; }
  /** Mana sources usable for `spendOn` (a spell being cast), or for anything else when it is null. */
  sourcesFor(spendOn) {
    let all = this.sources();
    if (this._reserve) all = all.filter(s => !this._reserve.has(s.obj));     // kept for a cost of the spell (bargain's sacrifice)
    if (!all.some(s => s.limited)) return all;
    const out = [];
    for (const s of all) {
      if (!s.limited) { out.push(s); continue; }
      const ok = spendOn ? s.limited.find(l => l.only(this, spendOn)) : null;
      if (ok) out.push(ok.pick && ok.pick !== s ? Object.assign(ok.pick, { limitedPick: true }) : ok.pick); else if (s.units.length) out.push(s);
    }
    return out;
  }
  /** T122: which floating units (mana.js tagUnit) may pay for `spendOn` (a spell, or { abilityOf, rec }): a unit with a spending
   *  restriction only where it allows (106.6); null spendOn (a tax, "unless … pays", any other cost): never. */
  poolOk(spendOn) { return u => !!(spendOn && u && u.only && u.only(this, spendOn)); }
  spendOnly(sp, src) { return spendOnly(sp, src); }
  poolFor(spendOn) { const ok = this.poolOk(spendOn); return this.you.pool.filter(u => !(u && u.only) || ok(u)); }
  available(spendOn) { let n = this.poolFor(spendOn || null).length; for (const s of this.sourcesFor(spendOn || null)) n += Math.max(s.units.length - (s.input || 0) - (s.inputPips || []).length, s.varyMax || 0); return n; }   // (T263 varyMax: the most a varying ability's choices make)
  /**
   * Phyrexian mana (107.4f, 601.2h): each Phyrexian pip is paid with one mana of its colour or with 2 life, the payer's
   * choice. `plan(c)` plans a candidate cost (truthy = payable). Returns the cost as paid (phyWay: the first k pips with
   * mana), or null when no way pays it. Life can be paid only up to the life total (119.4); the AI keeps 1 (as before).
   * The AI: pilot.choosePhyrexian(g, obj, cost, ks) picks k among the ways that pay; a pilot without it (the person's seat
   * as actions are listed) takes the fewest mana, and the driver asks the person as they cast or activate.
   */
  /** T105: "For each {B} in a cost, you may pay 2 life rather than pay that mana" (read/cost.js by 'life_pip') on a permanent of
   *  ours: each plain pip of that colour in `cost` becomes a Phyrexian pip (mana or 2 life: phyChoice). Changes `cost`. */
  lifePips(cost) {
    const cs = new Set();
    for (const o of this.bf) { if (o.neutered || o.faceDown || o.phasedOut) continue; for (const r of o.def.statics || []) for (const e of r.a.effects || []) if (e.op === 'cost_reduction') { const rd = RC.read(e, r.a, o.def); if (rd.by === 'life_pip') cs.add(rd.colour); } }
    if (!cs.size) return cost;
    for (let i = cost.pips.length - 1; i >= 0; i--) if (cs.has(cost.pips[i])) { const p = cost.pips.splice(i, 1)[0]; (cost.phy = cost.phy || []).push(p); cost.life = (cost.life || 0) + 2; }
    return cost;
  }
  phyChoice(cost, obj, plan) {
    const n = (cost.phy || []).length;
    if (!n) return cost;
    const ways = [];
    for (let k = 0; k <= n; k++) { const c = phyWay(cost, k); if (c.life && (c.life >= this.you.life + (this.isHuman ? 1 : 0) || this.lifeFrozen())) continue; if (plan(c)) ways.push([k, c]); }
    if (!ways.length) return null;
    const ks = ways.map(w => w[0]);
    const k = this.pilot.choosePhyrexian ? this.pilot.choosePhyrexian(this, obj, cost, ks) : ks[0];
    return (ways.find(w => w[0] === k) || ways[0])[1];
  }
  planPay(cost, spendOn) {
    // A spell whose effect depends on the mana spent on it (adamant, "if {G} was spent"): a payment that meets it, when one does.
    // (The person's seat chooses the sources in legal.js payPlan, and the colours as they are spent: not forced here.)
    if (spendOn && spendOn.def && !this.pilot.asksSpendColour && spentNeeds(spendOn.def).length) for (const c2 of costsFor(spendOn.def, cost)) { const q = this._planPay(c2, spendOn); if (q) return q; }
    return this._planPay(cost, spendOn);
  }
  _planPay(cost, spendOn) {
    const src = this.sourcesFor(spendOn || null);
    return Game.planUsed(this._planLinked(cost, src, spendOn) || this.planAlts(cost, src, s2 => this._planLinked(cost, s2, spendOn)), src);
  }
  /** T157: the sources a plan was made from that differ from Game#sources' own entry (sourcesFor's restricted-mana pick: Throne of
   *  Makindi's "{T}, Remove a charge counter: Add two mana … only for kicked spells" beside its "{T}: Add {C}"), so Game#pay uses
   *  the ability the plan counted (its costs and mana), not the permanent's unrestricted one. */
  static planUsed(plan, src) {
    if (!plan || !plan.tap) return plan;
    const used = src.filter(s => s && s.limitedPick && plan.tap.includes(s.id));
    if (used.length) plan.used = new Map(used.map(s => [s.id, s]));
    return plan;
  }
  /**
   * (P9c) A payment that uses a permanent's other mana ability (a source's `alts`, Game#sources): when `plan(src)` pays with no
   * source changed, null; else each source's alternatives one at a time, then every mix while that is few enough to try. The
   * plan names the abilities it chose (`plan.alt`: source id -> the alternative), read by Game#pay.
   */
  planAlts(cost, src, plan) {
    const withAlts = src.filter(s => s.alts && s.alts.length);
    if (!withAlts.length) return null;
    const done = (q, pick) => { if (q) q.alt = new Map([...pick].map(([s, a]) => [s.id, a])); return q; };
    for (const s of withAlts) for (const a of s.alts) { const pick = new Map([[s, a]]); const q = plan(src.map(x => (x === s ? a : x))); if (q) return done(q, pick); }
    if (withAlts.length < 2 || withAlts.reduce((n, s) => n * (s.alts.length + 1), 1) > 256) return null;
    const pick = new Map();
    const go = i => {
      if (i === withAlts.length) return pick.size > 1 ? plan(src.map(x => pick.get(x) || x)) : null;
      for (const a of [null].concat(withAlts[i].alts)) { if (a) pick.set(withAlts[i], a); else pick.delete(withAlts[i]); const q = go(i + 1); if (q) return q; }
      pick.delete(withAlts[i]);
      return null;
    };
    const q = go(0);
    return q ? done(q, pick) : null;
  }
  _planLinked(cost, src, spendOn) {
    const ok = this.poolOk(spendOn || null);
    const p = planPayment(cost, this.you.pool, src, ok);
    if (p || !src.some(s => s.linked)) return p;
    // Lands whose extra mana is "of the type it produced": one colour per tap. Try each colour the cost asks for, for all of them,
    // then one land at a time.
    const want = [...new Set(cost.pips.join('').split('').filter(c => /[WUBRG]/.test(c)))];
    for (const c of want) { const q = planPayment(cost, this.you.pool, src.map(s => this.linkedAs(s, c)), ok); if (q) return q; }
    const linked = src.filter(s => s.linked);
    for (const c of want) for (const l of linked) { const q = planPayment(cost, this.you.pool, src.map(s => (s === l ? this.linkedAs(s, c) : s)), ok); if (q) return q; }
    // …then every way of giving each such source its own colour (two Treasures under Goldspan Dragon paying {R}{R}{G}{G},
    // Gilded Lotus beside Lotus Field), while that is few enough to try.
    if (want.length > 1 && linked.length > 1 && Math.pow(want.length, linked.length) <= 4096) {
      const pick = new Map();
      const go = i => {
        if (i === linked.length) return planPayment(cost, this.you.pool, src.map(s => (pick.has(s) ? this.linkedAs(s, pick.get(s)) : s)), ok);
        for (const c of want) { pick.set(linked[i], c); const q = go(i + 1); if (q) return q; }
        return null;
      };
      return go(0);
    }
    return null;
  }
  /**
   * The mana a spell was cast with, as it is paid: one colour per unit ('G', 'C' …). A unit that could be more than one
   * colour (a dual land's, floating mana tapped without naming one, Treasure) is the colour its payer spends it as: when the
   * spell cares (spentNeeds), the pilot chooses (the person is asked; the AI picks what meets its spell's condition), else
   * the first it could be. Floating mana tapped ahead (legal.js tapForMana) also names its sources in obj.paidWith.
   */
  settleSpent(obj, plan, cost) {
    const units = plan.spentUnits || [], needs = spentNeeds(obj.def), out = [];
    // The person's seat: any colour of a unit is theirs to choose as long as the spent mana still pays the cost.
    const free = this.pilot.asksSpendColour && cost && needs.length;
    const pays = (i, c) => !!planPayment({ generic: cost.generic, pips: cost.pips }, units.map((x, j) => (j === i ? c : j < i ? out[j] : x.u)), [], () => true);   // (already spent: its restriction was met)
    const taken = this._takeFloat(plan);
    for (const f of taken) if (f.obj && obj.paidWith && !obj.paidWith.includes(f.obj)) obj.paidWith.push(f.obj);
    for (const [i, x] of units.entries()) {
      let opts = free ? [...x.u].filter(c => pays(i, c)) : (x.pip && x.pip !== 'C' ? [...x.u].filter(c => x.pip.includes(c)) : [...x.u]);
      if (!opts.length) opts = [...x.u];
      opts = [...new Set(opts.filter(c => c === 'C' || 'WUBRG'.includes(c)))];
      const c = opts.length > 1 && needs.length && this.pilot.chooseSpendColour ? this.pilot.chooseSpendColour(this, obj, opts, needs, out.slice(), x) || opts[0] : opts[0];
      out.push(c);
    }
    // P29: the units a snow source made ("if {S} of any of that spell's colors was spent to cast it", Boreal Outrider)
    { const snow = id => { const s = id != null && this.bf.find(o => o.id === id); return !!(s && s.def.supertypes && s.def.supertypes.has('snow')); };
      obj.spentSnow = units.map((x, i) => (snow(x.src) || (x.src == null && x.u && x.u.snow) ? out[i] : null)).filter(Boolean); }   // T122: floating snow mana too
    // T16: what each unit came from, as it was spent ("if three or more mana from creatures was spent to cast it", Inga and
    // Esika): floating mana by the source legal.js recorded for it
    { const fl = taken.slice(); obj.spentKinds = units.map(x => { let s = x.src != null ? this.bf.find(o => o.id === x.src) : null; if (!s && x.src == null) { const k = fl.findIndex(f => f.u === x.u); if (k >= 0) s = fl.splice(k, 1)[0].obj || null; }
      return s && s.def ? { creature: s.zone === 'battlefield' ? this.isCreature(s) : !!s.def.isCreature, artifact: s.def.types.has('artifact') } : null; }); }
    return out;
  }
  /** The floating mana a payment spends, matched to where it was tapped from (legal.js tapForMana): those records, removed. */
  _takeFloat(plan) {
    if (plan._float) return plan._float;
    const float = this.you.floatSrc || [], got = [];
    for (const x of plan.spentUnits || []) if (x.src == null) { const k = float.findIndex(f => f.u === x.u); if (k >= 0) got.push(float.splice(k, 1)[0]); }
    return (plan._float = got);
  }
  pay(plan) {
    this._takeFloat(plan);
    const byId = new Map(this.sources().map(s => [s.id, s]));
    for (const s of this.sources()) if (s.limited && !s.units.length) byId.set(s.id, s.limited[0].pick);
    if (plan.used) for (const [id, s] of plan.used) byId.set(id, s);    // T157: the restricted-mana ability the plan counted (Game.planUsed)
    if (plan.alt) for (const [id, a] of plan.alt) byId.set(id, a);      // (P9c) another mana ability of the permanent (planAlts)
    let life = 0; const hurt = [], riders = [];
    // T157: a sacrifice source split off a permanent that is also tapped in this payment ('<id>:sac') is used after that tap
    const order = plan.tap.filter(id => !(byId.get(id) || {}).after).concat(plan.tap.filter(id => (byId.get(id) || {}).after));
    this._payObjs = new Set(order.map(id => (byId.get(id) || {}).obj).filter(Boolean));
    // T342: which mana ability of which permanent made the mana spent (a trigger split from one of them: trigger.spentFrom)
    plan.paidAbil = order.map(id => byId.get(id)).filter(s => s && s.obj).map(s => ({ obj: s.obj, text: s.abilText || null })).concat((plan._float || []).filter(f => f && f.obj).map(f => ({ obj: f.obj, text: f.text || null })));   // T342: the sources this payment uses (a "tap X untapped tokens" cost leaves them)
    for (const id of order) { const s = byId.get(id); if (!s) continue; life += (s.life || 0) - (s.pain || 0); if (s.hurts) hurt.push({ e: s.hurts, src: s.obj });
      if (s.painOpts) {
        // what the one unit it made paid: generic (or a colour a painless ability makes) takes no damage
        const sp = (plan.spentUnits || []).filter(u => u.src === s.id), pip = sp.length ? sp[0].pip : null;
        const pays = cs => pip == null || [...String(pip)].some(c => cs.includes(c));
        if (!(s.freeColours && pays(s.freeColours))) { const o = s.painOpts.find(x => pays(x.colours)) || s.painOpts[0]; hurt.push({ e: o.hurts, src: s.obj }); }
      } if (s.extra) s.extra(); if (s.riders) riders.push(s); if (s.oneShot && !s.handCard) this.sacrifice(s.obj); else if (s.handCard) { /* exiled from hand by its extra */ } else if (!s.noTap) { s.obj.tapped = true; this.tappedNow(s.obj); this.manaTapped(s); } }
    this._payObjs = null;
    if (life) this.loseLife(life, { pay: true });
    // "This land deals 1 damage to you" (painlands, Ancient Tomb, the Talismans): damage, dealt as the mana ability resolves (605.3)
    for (const h of hurt) effects.run(this, h.e, { src: h.src, abilityText: '' });
    this.you.pool = plan.poolAfter;
    this.manaRiders(riders);
    this.dirty();
  }
  /** (P9c) What else the mana abilities just used do as they resolve (read/add_mana.js rm.riders): "You gain 2 life", a counter, a draw. */
  manaRiders(list) {
    for (const s of list) { this.note(`    ${s.obj.def.name}: ${s.riders.map(e => e.op.replace(/_/g, ' ')).join(', ')} with its mana`); effects.run(this, s.riders, { src: s.obj, abilityText: '' }); }
  }
  /** After a source with extra mana from the rules is tapped: say where the mana came from; Vorinclex keeps the land from untapping. */
  manaTapped(s) {
    if (s.bonusFrom) this.note(`    ${s.bonusFrom.join(', ')}: more mana as ${s.obj.def.name} is tapped`);
    if (s.freeze && !s.obj.frozen) { s.obj.frozen = true; this.note(`    ${s.obj.def.name} doesn't untap during its controller's next untap step`); }
    // "Whenever you tap this land for mana, target opponent creates a 1/1 Spirit" (Forbidden Orchard), Manabarbs, War's Toll:
    // a trigger that adds no mana is an ordinary triggered ability (605.1b), on the stack when a player next gets priority.
    // (Those that add mana are the source's manaBonus, cards.js; an unread one is flagged by Game#audit.)
    if (s.obj) this.noteActTypes(s.obj, true, s.input || 0);   // T37: a mana ability activated (Tezzeret's first ability each turn)
    if (s.obj && this.listens('tapped_for_mana')) this.emit('tapped_for_mana', { obj: s.obj, controller: 'you' });
    // a mana ability the permanent gained itself (Urza's Saga's "{T}: Add {C}") produced this mana: coverage sees its effect run
    if (COV.COV.on && s.gainedRec) for (const e of s.gainedRec.a.effects || []) COV.paid(e, this);
  }
  /** There is one monarch at the table. */
  becomeMonarch() {
    if (this.you.monarch) return;
    for (const p of this.opps || []) if (p.game) p.game.you.monarch = false;
    this.you.monarch = true;
    this.note('    you become the monarch');
    // T123: "… until an opponent becomes the monarch" (Palace Jailer, read/exile.js until 'monarch_opp'): back under the owner's control
    if (this.table && this.table.monarchReturns) { const due = this.table.monarchReturns.filter(r => r.by !== this); this.table.monarchReturns = this.table.monarchReturns.filter(r => r.by === this);
      for (const r of due) for (const { o, h, to } of r.taken) if (o.zone === 'exile' && !h.eliminated) { h.move(o, to || (o.def.isPermanent ? 'battlefield' : 'hand')); h.note(`    ${o.def.name} returns (an opponent of ${r.by.name} became the monarch)`); } }
    this.emit('becomes_monarch', { controller: 'you' });   // P31i: "whenever you / an opponent become(s) the monarch" (forwarded)
  }
  /** Waterbend, earthbend, firebend or airbend: counted per turn, and an event of its own. */
  bend(kind) {
    if (this.bendKey !== this.turnKey) { this.bendKey = this.turnKey; this.bends = new Set(); }
    this.bends.add(kind);
    this.emit('bend', { kind, controller: 'you' });
  }
  bentAll() { return this.bendKey === this.turnKey && this.bends.size >= 4; }
  /** Permanents that may be tapped to help pay a waterbend cost: idle artifacts, and creatures with nothing else to do. */
  waterHelpers(except) {
    const src = new Set(this.sources().map(s => s.obj));
    const late = this.phase === 'main2' || this.phase === 'end' || !(this.table ? this.table.active === this : true);
    return this.bf.filter(o => o !== except && !o.tapped && !src.has(o) && ((o.def.types.has('artifact') && !this.isCreature(o)) || (this.isCreature(o) && (late ? (this.table && this.table.active !== this ? false : true) : o.sick && !this.hasKw(o, 'haste')))))
      .sort((a, b) => (this.isCreature(a) ? 1 : 0) - (this.isCreature(b) ? 1 : 0));
  }
  /** Pay a waterbend cost of N, tapping helpers for what mana does not cover. Returns true when paid. */
  payWaterbend(n) {
    const help = this.waterHelpers(null);
    for (let k = 0; k <= Math.min(help.length, n); k++) {
      const plan = this.planPay(parseCost('{' + (n - k) + '}'));
      if (!plan) continue;
      this.pay(plan); for (const o of help.slice(0, k)) o.tapped = true;
      this.dirty(); this.bend('water');
      return true;
    }
    return false;
  }
  emptyPool() {
    if (!this.you.pool.length) { if (this.you.floatSrc && this.you.floatSrc.length) this.you.floatSrc = []; return; }
    // "You don't lose unspent green mana as steps and phases end" (Fangorn, Omnath), and THIS mana kept until end of turn
    // (Rousing Refrain, Sakura-Tribe Springcaller: you.keepUnits, from OPS.add_mana). "If you would lose unspent mana, that
    // mana becomes colorless instead" (Kruphix: rules().manaInto): what would be lost stays, as that colour.
    const R0 = this.rules(), keep = R0.manaPersists;
    const own = (this.you.keepUnits || []).filter(k => k.key === this.turnKey).map(k => k.u);
    this.you.keepUnits = (this.you.keepUnits || []).filter(k => k.key === this.turnKey);
    const kept = [], lost = [];
    for (const u of this.you.pool) {
      const i = own.indexOf(u);
      if (i >= 0) { own.splice(i, 1); kept.push(u); continue; }
      const turn = this.persistTurn && this.persistTurn.key === this.turnKey ? this.persistTurn.colors : null;     // a spell's "you don't lose … mana" with no add of its own
      if ((keep && (keep === 'all' || [...String(u)].every(c => keep.includes(c)))) || (turn && (turn === 'all' || [...String(u)].every(c => turn.includes(c))))) kept.push(u); else lost.push(u);
    }
    if (R0.manaInto) for (const u of lost) kept.push(R0.manaInto);
    this.you.pool = kept; this.dirty();
    if (this.you.floatSrc) { const left = kept.slice(); this.you.floatSrc = this.you.floatSrc.filter(f => { const k = left.indexOf(f.u); if (k < 0) return false; left.splice(k, 1); return true; }); }
  }

  // ── casting ───────────────────────────────────────────────────────────────
  spellCost(obj, mode) {
    const d = obj.def;
    let base = d.cost;
    if (mode === 'flashback' || mode === 'escape' || ALT_MODES.has(mode)) { const alt = d.alternative.find(a => a.name === mode), eg = !alt && mode === 'escape' ? this.escapeGrant(obj) : null; base = !alt && mode === 'flashback' && this.hasFlashback(obj) ? (obj.fbGrantCost && obj.fbGrant === (this.table ? this.table.turnId() : this.turnKey) ? parseCost(obj.fbGrantCost) : d.cost) : eg ? (eg.mana ? parseCost(eg.mana) : d.cost) : parseCost(alt && alt.cost);
      // P50: a printed flashback / madness / foretell cost is read/keyword.js's (mana; the other parts: Game#castable / #cast); unread: never cast this way
      if (alt && K2_ALT.has(mode)) { const kc = RKW.k2Cost(d, mode); if (kc) base = parseCost(kc.mana); }
      if (alt && P50_ALT.has(mode) && d.keywords.has(mode)) { const ac = RKW.altCost(d, mode); if (ac) base = parseCost(ac.mana);
        if (ac && ac.cut === 'commanderMv') { const mv = Math.max(0, ...[this.commander, this.commander2].filter(c => c && (c.zone === 'battlefield' || c.zone === 'command')).map(c => c.def.mv || 0)); base = Object.assign({}, base, { generic: Math.max(0, base.generic - mv), pips: base.pips.slice() }); } } }   // (unread: Game#castable refuses)   // granted flashback / escape: its mana cost or the grant's   // granted flashback: its mana cost
    if (mode === 'miracle' && !d.alternative.some(a => a.name === 'miracle')) { const mg = this.miracleGrant(obj); if (mg && mg.cost) base = parseCost(mg.cost); else if (mg) { base = cloneCost(d.cost); base.generic = Math.max(0, base.generic - mg.cut); } }   // T114: its mana cost reduced by {N}
    if (mode === 'mutate') { const ru = RKW.kw(d, 'mutate'); if (ru && ru.cost) base = parseCost(ru.cost); }   // K6b: the cost read/keyword.js reads
    if (mode === 'mayhem') { const rm = RKW.kw(d, 'mayhem'); base = rm && rm.cost ? parseCost(rm.cost) : this.grantedMayhem() ? cloneCost(d.cost) : parseCost(rm && rm.cost); }   // T67: granted (Green Goblin): its mana cost
    if (RETURN_ALT.has(mode)) { const rr = RKW.kw(d, mode); base = parseCost(rr && !rr.unread && rr.cost); }   // POOLA   // K6b: the cost read/keyword.js reads
    if (mode === 'gyextra' && d.castSelfMana) base = parseCost(d.castSelfMana);   // T326: paid rather than its mana cost (Scourge of Nel Toth)
    if (mode === 'free') base = obj.paidAs || parseCost('');                    // a cost the game names (a prepared spell, sneak): taxes and reductions below still apply
    if (mode === 'harmonize' || mode === 'freerunning') base = parseCost(d[mode] || '');      // K7b: paid rather than its mana cost
    if (mode === 'impending') base = parseCost((d.impending && d.impending.cost) || '');
    if (mode === 'prowl') base = parseCost(this.prowlCost(obj));
    // Aluren: any player may cast creature spells with mana value 3 or less without paying their mana costs (commander tax is still owed).
    if ((mode === 'hand' || mode === 'command' || mode == null) && d.isCreature && d.mv <= 3 && this.table && this.table.locked(this, 'aluren')) base = parseCost('');
    // Darksteel Monolith: once each turn, {0} for a colourless spell cast from hand — kept for one worth it.
    if ((mode === 'hand' || mode == null) && obj.zone === 'hand' && this.monolithKey !== this.turnKey && isColourless(d) && this.bf.some(o => monolith(o.def)) && this.monolithPick() === obj) base = parseCost('');
    // As Foretold (read/cost.js by 'free_once'): once each turn per source, {0} for a spell with mana value up to its counters
    if ((mode === 'hand' || mode === 'command' || mode == null || (mode === 'exile' && !obj.playFree && !obj.playLife)) && this.freeOnceSrc(obj)) base = parseCost('');
    // Dracogenesis / Rooftop Storm: spells of a kind for nothing, cast from hand or the command zone (commander tax is still owed)
    if ((mode === 'hand' || mode === 'command' || mode == null) && this.bf.some(o => o.def.statics.some(r => (r.a.effects || []).some(e => { if (e.op !== 'cost_reduction') return false; const rk = RC.read(e, r.a, o.def); return rk.scope === 'omni' && rk.kinds && rk.kinds.types.every(t => d.types.has(t)) && rk.kinds.subs.every(x => (d.subLc || []).includes(x) || (d.subLc || []).includes(x.replace(/s$/, '')) || !!d.changeling); }) && this.active(o, r)))) base = parseCost('');
    if ((mode === 'hand' || mode == null) && obj.zone === 'hand' && (this.bf.some(o => o.def.statics.some(r => (r.a.effects || []).some(e => e.op === 'cost_reduction' && RC.read(e, r.a, o.def).scope === 'omni' && !RC.read(e, r.a, o.def).kinds) && this.active(o, r))) || (this.bf.length && this._rulesText('omni', /\byou may cast spells from your hand without paying their mana costs\b/i, true)) || (this.emblems || []).some(em => /^you may cast spells from your hand without paying their mana costs/i.test(em.text || '')))) base = parseCost('');   // Omniscience, Tamiyo's emblem
    // T259: "the next … spell you cast this turn can be cast without paying its mana cost" (read/cost.js turnCutWords free):
    // instead of its mana cost only (118.9a: not with another alternative cost); used up as it is cast (Game#cast)
    if (base === d.cost && mode !== 'free' && this.turnCutsFor(obj).some(t => t.free)) base = parseCost('');
    if (mode === 'exile' && obj.airbent) base = parseCost('{2}');
    if (mode === 'exile' && (obj.playFree || obj.playLife)) base = parseCost('');
    if (mode === 'exile' && obj.playLess && base && !obj.playFree) { base = cloneCost(base); base.generic = Math.max(0, base.generic - obj.playLess); }   // T248: "Spells you cast this way cost {2} less" (Urianger Augurelt; generic only, 601.2f)
    if (mode === 'exile' && obj.playMore && base) { base = cloneCost(base); base.generic += obj.playMore; }   // "A spell cast this way costs {2} more to cast" (Elite Spellbinder)                     // "you may play that card without paying its mana cost" (Urza; X is 0, 107.3b)                  // airbent: its owner may cast it for {2}
    if (obj.anyMana && base && base.pips && base.pips.length) { base = cloneCost(base); base.generic += base.pips.length; base.pips = []; }   // "mana of any type can be spent to cast it"
    const cost = cloneCost(base);
    if (COMMAND_MODES.has(mode) && obj.zone === 'command') { const n = this.commander2 ? obj.cmdCasts || 0 : this.you.commanderCasts, tl = RC.taxLife(d); if (tl != null) cost.life = (cost.life || 0) + tl * n; else cost.generic += 2 * n; }   // 903.8: per commander (T214: Liesa pays the tax in life)
    let cut = 0;
    const pipCut = [];
    const ctx = { src: null, spell: obj };   // (T222: the spell whose cost this is: "that spell" / "they" in a reduction's amount)
    // Reductions are read once (read/cost.js, e.rd): scope 'spells' (another permanent's, for the spells it names), 'self'
    // ("this spell costs"), 'affinity' (the keyword below), 'ability' (Game#abilityCut / read/activated.js). An unread one
    // is a gap, never a guess; one that is another way to cast or an ability's (Bolas's Citadel, Training Grounds) is
    // left to that path.
    for (const src of this._refresh().statics) for (const rec of src.def.statics) for (const e of rec.a.effects || []) {
      if (e.op !== 'cost_reduction') continue;
      const rd = RC.read(e, rec.a, src.def);
      if (rd.scope && rd.scope !== 'spells') continue;
      if (!this.active(src, rec)) continue;
      if (rd.unread) { if (/^(?:cost reduction|coloured|first|reduction by)/.test(rd.unread)) this.skip(src.def.name, rd.unread); continue; }
      if (rd.cond) { ctx.src = src; const r = F.condition(this, rd.cond, ctx); if (r !== true) { if (r === null) this.skip(src.def.name, 'cost reduction condition: ' + String(rd.cond.text).slice(0, 80)); continue; } }
      if (rd.nth && (this.you.spellsThisTurn || 0) !== rd.nth - 1) continue;   // "the second spell you cast each turn" (read/cost.js nth)
      if (rd.firstX && (!(d.cost && d.cost.x) || (this.you.castLog || []).some(c => c.obj !== obj && c.def && c.def.cost && c.def.cost.x))) continue;   // T326 (Zimone): the first spell with {X} each turn
      if (rd.hadEnter && !this.bf.some(o => o !== src && o.enteredTurn === this.turn && (!this.table || this.table.active === this) && this.isCreature(o) && F.hasSub(this, o, rd.hadEnter))) continue;
      if (!F.matches(this, rd.filter, obj, src)) continue;
      ctx.src = src;
      // "…cost {U} less" / "{1}{U} less": the coloured part comes off the coloured requirement (601.2f), never the generic.
      if (rd.cut) { cut += rd.cut.generic; pipCut.push(...rd.cut.pips); continue; }
      let amt = e.n ? F.quantity(this, e.n, ctx, 1) : (e.mana ? parseCost(e.mana).generic : 1);
      if (amt == null || !Number.isFinite(amt)) { this.skip(src.def.name, 'cost reduction amount: ' + String(e.text || rec.a.text || '').slice(0, 160)); continue; }
      cut += amt;
    }
    obj.targetIfCut = null;
    if (obj._tgtCost) { obj.targetIf = null; obj._tgtCost = false; }   // (a target cost figured last time, below)
    for (const rec of d.statics) for (const e of rec.a.effects || []) {
      if (e.op !== 'cost_reduction') continue;
      const rd = RC.read(e, rec.a, d);
      if (rd.scope !== 'self' && !(rd.unread && /this spell costs/i.test((e.text || '') + ' ' + (rec.a.text || '')))) continue;
      if (rd.unread) { this.skip(d.name, rd.unread); continue; }
      // "…if it targets a tapped creature": while an opponent's such creature is there; the spell then must target one
      if (rd.targetIf && rd.targetIf.stackPower != null) {   // T37 (Not of This World): a stack item that targets a creature of ours with power N or more
        const N = rd.targetIf.stackPower, mineBig = o => o && o.zone === 'battlefield' && (o.home || this) === this && this.isCreature(o) && this.chars(o).power >= N;
        const stack = x => !!x && x !== obj && effects.itemTargets(x).objs.some(mineBig);
        const any = !!this.table && this.table.stack.some(x => x.obj !== obj && stack(x));
        obj.targetIf = any && !obj.payFull ? { fits: () => true, stack } : null; if (!any || obj.payFull) continue;
        obj.targetIfCut = rd.cut ? { generic: rd.cut.generic, pips: rd.cut.pips.slice() } : null;
      } else
      if (rd.targetIf) { const aim = typeof rd.targetIf === 'object' ? rd.targetIf.aim : null;   // "if it targets a legendary creature" (Price of Fame): anyone's
        const fits = aim ? (o => RC.aimFits(aim, o, this, obj, this)) : (o => this.isCreature(o) && (rd.targetIf === 'tapped' ? o.tapped : !!o.attacking)); const any = (aim ? this.bf.concat(this.foreignBf()) : this.foreignBf()).some(o => o.zone === 'battlefield' && fits(o)); obj.targetIf = any && !obj.payFull ? { fits, perm: !!aim && !(aim.types.length === 1 && aim.types[0] === 'creature') } : null; if (!any) continue;   // (T57: an aim at any permanent kind: filter.js lets noncreatures through)
        // the cut is a choice (601.2f): paid in full, any target will do (Game#_castable fullCost; the person: driver castIntent)
        if (obj.payFull) continue; obj.targetIfCut = rd.cut ? { generic: rd.cut.generic, pips: rd.cut.pips.slice() } : null; }   // (set each time its cost is figured: a later cast without one clears it)
      // "…if <condition>": only when the condition can be read and holds.
      if (rd.cond) { const r = F.condition(this, rd.cond, { src: obj }); if (r !== true) { if (r === null) this.skip(d.name, 'cost reduction condition: ' + String(rd.cond.text).slice(0, 80)); continue; } }
      if (rd.cut) { cut += rd.cut.generic; pipCut.push(...rd.cut.pips); continue; }
      let amt = rd.sacWay ? (obj.sacAny || []).length : rd.party ? F.partySize(this) : rd.allAttackers ? this.bf.concat(this.foreignBf()).filter(o => o.attacking && (o.home || this).isCreature(o)).length : F.quantity(this, e.n, { src: obj }, 1);
      if (amt == null || !Number.isFinite(amt)) { this.skip(d.name, 'cost reduction amount: ' + String(e.text || rec.a.text || '').slice(0, 160)); continue; }
      if (rd.targetIf && obj.targetIf) obj.targetIfCut = { generic: amt * (rd.per || 1), pips: [] };
      cut += amt * (rd.per || 1);
    }
    // "The next spell you cast this turn costs {1} less" / "Artifact spells you cast this turn cost {1} less" (effects.js
    // cost_reduction, turnCuts): this turn's, of the spell's kind; a "next" one is used up as the spell is cast (Game#cast)
    for (const tc of this.turnCutsFor(obj)) cut += tc.n;
    // Costs that follow what the spell targets (read/cost.js scope 'target': Terror of the Peaks, Esior, Killian, Strong Back):
    // a cut holds while a permanent it names is there, and the spell must then target one; a tax is not charged, and the
    // spell may not target what it names, unless the controller pays it. Both are the full-cost choice of targetIf (601.2f).
    if (this.table && RC.aimsAtPermanents(d)) {
      const need = [], avoid = [], full = { generic: 0, pips: [], life: 0 };
      const everyBf = this.bf.concat(this.foreignBf());
      for (const h of this.table.games) {
        if (h.eliminated) continue;
        for (const o of h.bf) for (const tr of targetCostRecs(o.def)) {
          const rd = tr.rd;
          if (rd.ability) continue;   // (T188: an activated ability's tax, Game#abilityTargetTax)
          if (rd.who === 'opp' ? h === this : h !== this) continue;
          if (rd.kind && !(d.types.has(rd.kind) || (d.subLc || []).includes(rd.kind))) continue;
          if (!h.active(o, tr.rec)) continue;
          const fits = x => RC.aimFits(rd.aim, x, h, o, h);
          if (!everyBf.some(fits)) continue;
          if (rd.who === 'opp') { avoid.push(fits); full.generic += rd.n || 0; full.life += rd.life || 0; }
          else { need.push(fits); full.generic += rd.n; if (!obj.payFull) cut += rd.n; }
        }
      }
      if ((need.length || avoid.length) && !obj.payFull) {
        const was = obj.targetIf, wasCut = obj.targetIfCut;
        obj.targetIf = { fits: x => (!was || was.fits(x)) && need.every(f => f(x)) && !avoid.some(f => f(x)), perm: true, tax: avoid.length > 0 };
        obj.targetIfCut = { generic: full.generic + ((wasCut && wasCut.generic) || 0), pips: ((wasCut && wasCut.pips) || []).slice(), life: full.life };
        obj._tgtCost = true;
      }
    }
    // Undaunted (702.125a): {1} less for each opponent, per instance: printed, a static's, a "next spell" grant (Võx).
    { const n = (d.keywords.has('undaunted') ? 1 : 0) + this.spellKwCount(obj, 'undaunted', obj.zone) + this.spellGrantsNow(obj, 'undaunted', obj.zone, true) + (obj.playUndaunted && obj.zone === 'exile' ? 1 : 0);   // (T326: Durnan's permission)
      if (n) cut += n * (this.table ? this.livingOpps().length : 1); }
    // Affinity for <something>: one less for each you control.
    // P51b: the words are read/keyword.js's (rd.of); generic mana only (702.41a), once per instance; unread: a gap, no cut
    if (d.keywords.has('affinity')) {
      const ra = RKW.kw(d, 'affinity');
      if (ra) cut += (ra.n || 1) * this.bf.filter(o => RKW.affinityCounts(this, F, o, ra)).length;
      else this.skip(d.name, 'affinity: wording not read');
    }
    // T187: a March's cut held in its own additional-cost line (no static cost_reduction for it): {N} for each card picked
    if (obj.sacAny && obj.sacAny.length) for (const ac of d.additional || []) { const ard = RC.additional(ac, d); if (ard.exileHand && ard.ownCut) cut += obj.sacAny.length * ard.per; }
    // T214: "You may cast this spell as though it had flash if you pay {2} more to cast it": an increase when it is cast at a
    // time a sorcery could not be and nothing else lets it (read/cost.js flashMore)
    { const fm = (mode == null || mode === 'hand' || mode === 'command') && RC.flashMore(d);
      if (fm && !this.sorceryTime() && !d.types.has('instant') && !RKW.hasFlash(d) && !this.flashOk(d, obj, true)) { const fc = parseCost(fm); cost.generic += fc.generic; cost.pips.push(...fc.pips); } }
    // Cost increases go on before reductions, and any reduction left for X applies once its amount is chosen (601.2f).
    const generic = cost.generic + (this.table ? this.table.spellTax(this, obj) : 0) - cut;
    if (this.table) cost.pips.push(...this.table.spellTaxPips(this, obj));   // T57: coloured taxes (the Leeches)
    cost.generic = cost.x ? generic : Math.max(0, generic);
    // T238: a floor on the total cost (Trinisphere), after every increase and reduction (601.2f); Game#_castable sets it again
    // once X and the optional costs are in (cost.floorAdd: what the floor added)
    if (this.table && !cost.x) this.applyFloor(cost, obj, 0);
    // each coloured symbol off one pip of that colour (a hybrid pip that can be paid with it), if there is one; else nothing
    for (const p of pipCut) { let i = cost.pips.indexOf(p); if (i < 0) i = cost.pips.findIndex(x => x.length > 1 && x.includes(p)); if (i >= 0) cost.pips.splice(i, 1); }
    // "You may spend mana as though it were mana of any color [to cast <kind> spells]" (609.4b; read/spend_any.js): after the
    // cuts, each coloured symbol may be paid with any mana ({C} too for "mana of any type")
    { const sa = this.spendAnyFor('cast', d, obj); if (sa) return SA.widen(cost, sa.anyType); }
    return cost;
  }
  /**
   * T1: the "spend mana as though it were mana of any color / of any type" rule that covers this cost, or null: a static of a
   * permanent this player controls ("You may …", Chromatic Orrery, Vizier of the Menagerie, Oath of Nissa) or of any player's
   * ("Players may …", Mycosynth Lattice). how 'cast' (def: the spell) or 'activate' (obj: the permanent whose ability it is).
   * { anyType } when one applies (any type wins over any colour).
   */
  spendAnyFor(how, def, obj, abRec) {
    const seats = this.table ? this.table.games.filter(h => !h.eliminated) : [this];
    let out = null;
    for (const h of seats) for (const o of h.bf) {
      if (o.phasedOut || o.neutered || o.blank) continue;
      const list = o.def._spendAny || (o.def._spendAny = spendAnyRecs(o.def));
      for (const { rec, sp } of list) {
        if (sp.who === 'you' && h !== this) continue;
        if (!h.active(o, rec)) continue;
        if (!SA.fits(sp, how, def, obj, this, o, abRec)) continue;
        if (!out || sp.anyType) out = { anyType: !!sp.anyType, src: o };
      }
    }
    return out;
  }
  /** Can `obj` be cast now? Returns { cost, plan, x, mode } or null. */
  /**
   * Spree: each mode's added cost ("+ {2} — Mill four cards…"), in the order of the modes — from the mode's own text, else
   * from the card's lines that start "+ {…} —" (the data often keeps only the effect's words on the mode). null for a
   * mode whose cost cannot be read.
   */
  spreeCosts(d, e) {
    const opts = (e && e.modes && e.modes.options) || [];
    const lines = String(d.text || '').split(/\n+/).map(l => /^\+\s*((?:\{[^}]+\})+)\s*[—-]/.exec(l.trim())).filter(Boolean).map(m => m[1]);
    if (!lines.length && d.keywords && d.keywords.has('tiered')) lines.push(...(require('./read/modal').tierCosts(d.text) || []));   // tiered "• Fire — {0} — …" (702.183)
    return opts.map((o, i) => {
      const m = /^\+\s*((?:\{[^}]+\})+)\s*[—-]/.exec(String((o[0] && o[0].text) || '').trim());
      const raw = m ? m[1] : lines.length === opts.length ? lines[i] : null;
      return raw ? parseCost(raw.toUpperCase()) : null;
    });
  }
  castable(obj, mode) {
    // T342: the way it is cast, for spending restrictions that name it ("pay a disturb cost", "foretell a card": spendOnly)
    const pm = obj ? obj.planMode : undefined; if (obj) obj.planMode = mode || null;
    try { return this._castableM(obj, mode); } finally { if (obj) obj.planMode = pm; }
  }
  _castableM(obj, mode) {
    if (this._inCastable) return this._castable(obj, mode);
    this._inCastable = true;
    try {
      const r = this._castable(obj, mode);
      // A modal instant or sorcery none of whose modes can be chosen (each needs a target that is not there) cannot be cast (601.2c).
      // A legendary instant or sorcery: only while you control a legendary creature or planeswalker (205.4e).
      if (r && obj.def && obj.def.isLegendary && obj.def.types && (obj.def.types.has('instant') || obj.def.types.has('sorcery'))
        && !this.bf.some(o => (o.home || this) === this && o.def.isLegendary && (this.isCreature(o) || o.def.types.has('planeswalker')))) return null;
      if (r && obj.def && !obj.def.isPermanent && !obj.def.isLand && !this.modesStartable(obj.def.statics.flatMap(x => (x.a && x.a.effects) || []), obj, obj.def.text, true)) return null;
      // An instant or sorcery with a target it must choose can be cast only while a legal one is there (601.2c: "destroy
      // target tapped creature" with nothing tapped is not cast). Overload has no targets (702.96b).
      // Narrowed to the plain shape: a top-level targeted effect whose target is one permanent on the battlefield, its words
      // naming no X, spell, ability, player, graveyard or "or" (those have their own checks or are chosen with X/modes).
      if (r && obj.def && !obj.def.isPermanent && !obj.def.isLand && r.mode !== 'overload' && mode !== 'overload' && !obj.isCopy && !obj.def.fuseDef && !obj.def.backDef) {
        const plain = obj.def.statics.flatMap(x => (x.a && x.a.effects) || []).filter(e => e && e.op !== 'modal' && e.op !== 'branch' && !e.condition && e.target && e.target.n_targets && !e.target.up_to && e.target.object
          && !e.target.object.zone && !e.target.object.all && /^(?:any|opp|you)?$/.test(String(e.target.who || '')) && (e.target.object.types || []).length && e.target.object.types.every(t => /^(?:creature|artifact|enchantment|land|planeswalker|permanent)$/.test(t))
          && /\btarget\b/i.test(String(e.text || '')) && !/\bX\b|\bspells?\b|\babilit|\bplayer|\bopponent\b|\bgraveyard|\bor\b|\bany target\b/i.test(String(e.text || '') + ' ' + String(e.target.object.text || '')));
        if (plain.length && !this.targetsAvailable(plain, obj)) return null;
      }
      // T326 (Runic Repetition, read/bounce.js exile_target): a face-up card of its controller's in exile to target (601.2c)
      if (r && obj.def && !obj.def.isPermanent && !obj.def.isLand) {
        const ex = obj.def.statics.flatMap(x => (x.a && x.a.effects) || []).filter(e => e && e.op === 'bounce' && !e.condition && e.rd && e.rd.form === 'exile_target');
        if (ex.length && !ex.every(e => this.you.exile.some(o => !o.faceDown && (!e.rd.kw || !!(o.def.keywords && o.def.keywords.has && o.def.keywords.has(e.rd.kw)))))) return null;
      }
      return r;
    } finally { this._inCastable = false; this._reserve = null; }
  }
  /**
   * Can a spell or ability with these effects be started as far as its modes go? False only when it is modal ("choose
   * one —"), it must choose at least one mode, and no mode can be chosen now (effects.legalModes: every mode needs a
   * target that is not there). 601.2c, 602.2b.
   */
  modesStartable(effs, obj, text, spell) {
    for (const e of effs || []) {
      if (!e || e.op !== 'modal' || !e.modes || !Array.isArray(e.modes.options) || !e.modes.options.length) continue;
      if (/\bchoose up to\b|\bany number\b|\byour choice of\b/i.test(String(e.text || '') + ' ' + String(text || ''))) continue;      // no mode at all is a legal choice
      const legal = effects.legalModes(this, e, { src: obj, abilityText: text || '', spell: false, asSpell: !!spell });
      if (legal && !legal.length) return false;
    }
    return true;
  }
  _castable(obj, mode) {
    // Prototype (718.3): cast with its prototype mana cost, colour, power and toughness. Disturb (702.146): from the
    // graveyard, transformed, for its disturb cost. Costed as that face (taxes, reductions, payment: the engine's own).
    // Fuse (702.102): both halves of a split card from the hand, as one spell. Awaken (702.113): for its awaken cost, with
    // a land of ours to target (601.2c).
    if ((mode === 'prototype' || mode === 'disturb' || mode === 'fuse' || mode === 'awaken') && !obj._formCast) {
      const face = mode === 'prototype' ? protoFace(obj) : mode === 'disturb' ? disturbFace(obj) : mode === 'fuse' ? (obj.zone === 'hand' && !obj.frontDef && obj.def.fuseDef) : (!obj.frontDef && obj.def.awakenDef);
      if (!face) return null;
      if (mode === 'awaken' && !this.bf.some(o => this.isLandObj(o) && !this.hasKw(o, 'shroud'))) return null;
      if (mode === 'fuse' && !this.targetsAvailable(face.statics.flatMap(r => r.a.effects || []), obj)) return null;   // each half's targets (601.2c)
      const keep = obj.def; obj.def = face; obj._formCast = true;
      let r;
      try { r = this.castable(obj, mode); } finally { obj.def = keep; obj._formCast = false; }
      return r ? Object.assign(r, { mode }) : null;
    }
    if (mode === 'back') {                                       // the other face of a modal double-faced card
      if (!obj.def.backDef || obj.frontDef) return null;
      const front = obj.def;
      // T66: aftermath (702.127a): that half only from its owner's graveyard, and exiled as it leaves the stack
      const after = !!(front.backDef.keywords && front.backDef.keywords.has('aftermath'));
      if (after && (obj.zone !== 'graveyard' || !this.you.graveyard.includes(obj))) return null;
      obj.def = front.backDef;
      const r = this.castable(obj, 'hand');
      obj.def = front;
      return r ? Object.assign(r, { mode: 'back' }, after ? { exileAfter: true } : {}) : null;
    }
    // Morph / megamorph / disguise: face down from hand for {3}, as a 2/2 creature spell with no name or mana cost.
    if (mode === 'facedown') {
      const m = obj.zone === 'hand' && morphOf(obj.def);
      if (!m || (this.table && this.table.cantCast(this, obj))) return null;
      const cost = parseCost('{3}');
      if (this.table) cost.generic += this.table.spellTax(this, obj);
      obj.planFaceDown = true;   // T157: "spend this mana only to cast face-down spells" (spendOnly n.faceDown)
      const plan = this.planPay(cost, obj);
      obj.planFaceDown = false;
      return plan ? { cost, plan, x: 0, mode, delve: 0, convoke: [], kicks: 0, spree: null, buyback: false, morph: m.kind } : null;
    }
    // Foretell: during your turn, {2} (Ranar: the first each turn for {0}) exiles it face down from hand.
    if (mode === 'foretell_exile') {
      if (obj.zone !== 'hand' || !obj.def.alternative.some(a => a.name === 'foretell') || (obj.def.keywords.has('foretell') && !RKW.kw(obj.def, 'foretell')) || (this.table && this.table.active !== this)) return null;
      const cost = parseCost(this.foretellKey !== this.turnKey && this.bf.some(o => !o.neutered && !o.phasedOut && /the first card you foretell each turn costs \{0\} to foretell/i.test(o.def.text || '')) ? '{0}' : '{2}');
      const plan = this.planPay(cost, obj);   // T342: mana spendable only to foretell (obj.planMode 'foretell_exile': spendOnly)
      return plan ? { cost, plan, x: 0, mode, delve: 0, convoke: [], kicks: 0, spree: null, buyback: false } : null;
    }
    // Plot (702.170a): a special action of the card's owner from hand, as a sorcery (own turn, main phase, empty stack):
    // pay the plot cost and exile it face up; it becomes plotted. Not a spell: no tax, no "cast" triggers.
    if (mode === 'plot_exile') {
      if (obj.zone !== 'hand' || !obj.def.plot || !this.sorceryOk()) return null;
      const cost = parseCost(obj.def.plot);
      const plan = this.planPay(cost);
      return plan ? { cost, plan, x: 0, mode, delve: 0, convoke: [], kicks: 0, spree: null, buyback: false } : null;
    }
    // A plotted card (702.170d): its owner may cast it from exile without paying its mana cost, as a sorcery, on any turn
    // after the one it became plotted (whatever the card's type: an instant too).
    if (mode === 'plot') {
      if (obj.zone !== 'exile' || !obj.plotted || obj.plotted === this.turnMark() || !this.you.exile.includes(obj) || obj.stolen || !this.sorceryOk()) return null;
      const r = this.castable(obj, 'free');
      return r ? Object.assign(r, { plotCast: true }) : null;
    }
    const d = obj.def;
    if (d.isLand) return null;
    // "If you control a commander, you may cast this spell without paying its mana cost" (Deflecting Swat): an alternative
    // cost of nothing (118.9), from the hand, only while its condition holds. A condition not read is not offered.
    if (mode === 'free_condition') {
      const alt = d.alternative.find(a => a.name === 'free_condition');
      if (!alt || obj.zone !== 'hand' || !/without paying (?:its|this spell['’]?s) mana cost|\bpay \{0\} rather than pay/i.test(alt.text || '') || !(alt.condition && alt.condition.text)) return null;
      if (F.condition(this, { text: /^if\b/i.test(String(alt.condition.text).trim()) || RC.alternative(alt, d).unread || require('./read/branch').isRead(alt.condition) ? alt.condition.text : 'If ' + String(alt.condition.text).trim() }, { src: obj }) !== true) return null;   // (T214: the data's condition without its "If")
      const r = this.castable(obj, 'free');
      return r ? Object.assign(r, { mode: 'free_condition' }) : null;
    }
    // T37: an alternative cost given by a permanent of ours (Game#grantedAlts): the spell cast for that cost instead of its
    // mana cost; taxes and reductions still apply (601.2f), X is 0 (107.3b)
    if (mode === 'granted') {
      for (const gr of this.grantedAlts(obj)) {
        const was = obj.paidAs; obj.paidAs = gr.cost;
        let r;
        try { r = this.castable(obj, 'free'); } finally { obj.paidAs = was; }
        if (r) return Object.assign(r, { mode: 'granted', grant: gr });
      }
      return null;
    }
    const exileEffect = this.table && effects.creatureExileEffect(d);
    if (exileEffect && exileEffect.n?.kind !== 'x' && !effects.exileCreatureTargets(this, obj, true).length) return null;
    if (ALT_MODES.has(mode) && !d.alternative.some(a => a.name === mode) && !(mode === 'miracle' && this.miracleGrant(obj))) return null;   // T114: a granted miracle
    // An evoke cost that is not mana ("Evoke—Exile a white card from your hand": read/cost.js) is paid by the seat that
    // chooses what to exile (legal.js substInfo / pilot.js pitchCast): never cast for nothing.
    if (mode === 'evoke' && this._pitchEvoke !== obj && d.alternative.some(a => a.name === 'evoke' && RC.alternative(a, d).kind !== 'mode')) return null;
    if (mode === 'bestow') {
      // Bestow: an Aura spell with enchant creature, so a creature of theirs to target (601.2c). Only a bestow cost that
      // is mana alone is read ("Bestow—{R}, Collect evidence 6" is not: never cast for it).
      if (!d.bestowDef || d.bestowed || obj.frontDef) return null;
      const alt = d.alternative.find(a => a.name === 'bestow');
      if (!/^bestow\s*[—–-]?\s*(?:\{[^}]+\})+\.?$/i.test(String(alt.text || '').replace(/\s*\(.*$/, '').trim() || 'bestow ' + alt.cost) || !/^(?:\{[^}]+\})+$/.test(String(alt.cost || '').trim())) { this.skip(d.name, 'bestow cost not read (never cast for it): ' + String(alt.text || alt.cost || '').replace(/\s*\(.*$/, '')); return null; }
      if (!bestowHosts(this, obj).length) return null;
    }
    if (RETURN_ALT.has(mode)) { const rr = RKW.kw(d, mode); if (!rr || rr.unread || rr.notPrinted || !rr.cost || !(rr.zone === 'graveyard' ? obj.zone === 'graveyard' && this.you.graveyard.includes(obj) : obj.zone === 'hand' || obj.zone === 'command') || !this.optPartsOk({ parts: rr.parts }, obj)) return null; }   // POOLA: web-slinging / beam me up
    if (mode === 'flashback' && !this.hasFlashback(obj)) return null;                               // its own flashback, or one granted this turn
    if (P50_ALT.has(mode) && d.keywords.has(mode) && d.alternative.some(a => a.name === mode) && !RKW.altCost(d, mode)) { this.skip(d.name, mode + ' cost not read (never cast this way)'); return null; }   // P50
    // P50: the parts of a flashback / madness cost that are not mana ("Flashback—Sacrifice a creature", "{1}{G}, Pay 3 life"): payable now
    { const ap = (mode === 'flashback' || mode === 'madness') && d.keywords.has(mode) && d.alternative.some(a => a.name === mode) ? RKW.altCost(d, mode) : K2_ALT.has(mode) ? RKW.k2Cost(d, mode) : null; if (ap && ap.parts.length && !this.optPartsOk({ parts: ap.parts }, obj)) return null; }   // (K2: "Blitz—{2}{R}{R}, Discard a card")
    if (mode === 'foretell' && !(obj.zone === 'exile' && obj.foretold && obj.foretold !== this.turnKey)) return null;   // cast on a later turn
    if (mode === 'prowl' && !this.prowlCost(obj)) return null;
    // Harmonize (702.180a): from its owner's graveyard. Freerunning (702.173a): once a player was dealt combat damage this
    // turn by an Assassin or a commander of ours. Impending (702.176a): any time it could be cast. (K7b)
    if (mode === 'harmonize' && !(d.harmonize && obj.zone === 'graveyard' && this.you.graveyard.includes(obj))) return null;
    if (mode === 'freerunning' && !(d.freerunning && this.freerunOk() && (obj.zone === 'hand' || obj.zone === 'command'))) return null;
    if (mode === 'impending' && !(d.impending && (obj.zone === 'hand' || obj.zone === 'command'))) return null;
    if (mode === 'spectacle' && !(this.table ? this.livingOpps().some(p => p.game && p.game.lostThisTurn() > 0) : this.oppLossTurn > 0)) return null;   // (K8b, 702.137a: an opponent lost life this turn, whatever made them)
    if (mode === 'surge' && !((this.you.spellsThisTurn || 0) > 0)) return null;   // (POOLA, 702.117a: you cast another spell this turn; no teammates in this format)
    if (mode === 'mutate' && obj.zone === 'graveyard' && !(d.castSelfVia === 'mutate' && this.you.graveyard.includes(obj))) return null;   // T214: from the graveyard only by its own line (Brokkos)
    if (mode === 'mutate' && (!this.mutateHost(obj) || !(RKW.kw(d, 'mutate') && RKW.kw(d, 'mutate').cost))) return null;   // mutate: onto a non-Human creature you own; K6b: its cost read (read/keyword.js)
    // Escape: from the graveyard, for the escape cost and exiling N other cards from the graveyard.
    let escapeN = 0;
    if (mode === 'escape') { escapeN = escapeExile(d); if (escapeN == null) { const eg = this.escapeGrant(obj); if (eg) escapeN = eg.n; } if (obj.zone !== 'graveyard' || escapeN == null || this.you.graveyard.filter(o => o !== obj).length < escapeN) return null; }
    // An Aura spell targets what it will enchant (303.4a, 601.2c): with no legal object it can't be cast. "Enchant opponent"
    // (Tenuous Truce): an opponent it can target. An enchant line not read (rdKw.enchant.unread: Game#audit records it): never cast.
    if (d.isAura && mode !== 'bestow' && d.keywords.has('enchant')) {
      const en = RKW.enchantOf(d);
      if (!en) return null;
      if (en.player) { if (en.opp && this.table && !this.targetableOpps().length) return null; }
      else if (!this.enchantHosts(obj).length) return null;
    }
    // "Copy target creature spell you control" (Double Major): a spell of that kind of ours on the stack to target (601.2c).
    if (!d.isPermanent && this.table) { const ca = effects.copySpellAim(d);   // (read/copy_spell.js: what it may copy, whose)
      if (ca && !effects.copyAimOnStack(this, ca, obj)) return null;
      // "Counter target creature spell" (Essence Scatter): such a spell or ability on the stack to target (601.2c); a modal
      // one's counter mode is checked with its modes (legalModes)
      // (several counters: "counter target creature spell … if the gift was promised, instead counter target spell" (Long
      // River's Pull): any one of them with something to aim at will do)
      // (T72: "counter that spell" is no target of its own; Invert Polarity's target is its gain_control's, form 'spell')
      const css = [], walkC = es => { for (const e of es || []) if (e) { if ((e.op === 'counter_spell' && !(e.rd && e.rd.form === 'that')) || (e.op === 'gain_control' && e.rd && e.rd.form === 'spell')) css.push(e); else if (e.op === 'branch') walkC(e.sub); } };
      for (const r of d.statics) walkC(r.a.effects);
      if (css.length && !css.some(e => this.targetsAvailable([e], obj))) return null; }
    if (d.noCost && mode !== 'flashback' && mode !== 'suspend' && mode !== 'free') { if (!d.alternative.some(a => a.name === 'suspend') && !d.splice) this.skip(d.name, 'no mana cost (special cast only) — never cast'); return null; }
    if (d.isPermanent && d.isLegendary && this.bf.some(o => o.def.name === d.name)) return null;
    for (const r of d.restrictions) if (r.kind === 'cast_only_if' && this.castOnlyIfWhy(r, obj)) return null;   // P44c: read/restriction.js onlyIfCard
    for (const r of d.restrictions) if (r.kind === 'cast_timing' && !this.castTimingOk(r)) return null;
    for (const r of d.restrictions) if (r.kind === 'other' && obj.zone !== 'stack') { const rd = RS.cardRead(r, d); if (rd && rd.form === 'only_from' && !rd.zones.includes(obj.zone)) return null; }   // T214 (Haakon)
    if (this.table && this.table.cantCast(this, obj)) return null;
    if (!obj.sacAnyFixed) obj.sacAny = this.sacAnyPicks(obj, mode);   // T39: read/cost.js sac_any (the picks are made with the cost)
    const cost = this.spellCost(obj, mode);
    if (cost.life - 2 * (cost.phy || []).length >= this.you.life && cost.life) return null;
    if (cost.life - 2 * (cost.phy || []).length > 0 && this.table && this.table.costBanWhy(this, 'life')) return null;   // P54b: Karn's Sylex
    if (cost.life - 2 * (cost.phy || []).length > 0 && this.lifeFrozen()) return null;        // 119.8     // Phyrexian pips: phyChoice below
    let orMana = null;
    for (const grp of addlGroups(d)) {
      // "Sacrifice a creature or discard a card" (Bone Shards): a choice of one, castable when either can be paid.
      if (grp.length > 1) {
        // life or mana: paid in life when it can be; the mana way is planned beside it (cast chooses), else it is the cost
        const pm = grp.find(ac => ac.kind === 'pay_mana');
        if (pm) {
          const mc = parseCost(pm.mana);
          if (grp.some(ac => ac.kind !== 'pay_mana' && this.addlPayable(ac, obj))) orMana = { ac: pm, mc };
          else if (mode !== 'free') { cost.generic += mc.generic; cost.pips.push(...mc.pips); }
          continue;
        }
        if (!grp.some(ac => this.addlPayable(ac, obj))) return null; continue;
      }
      const ac = grp[0], ard = RC.additional(ac, d);
      // (read/cost.js: what is paid here; kicker, gift, spree, buyback, strive and the optional ones are paid on their own paths)
      if (ard.pay === 'none' || ard.pay === 'group') continue;
      const n = ard.half ? addlHalf(this, ard, obj) : ard.n || ac.n || 1;
      if (ard.pay === 'sacrifice' && ard.half) { if (n === 0) continue; }   // T214: nothing to sacrifice: half of none
      if (ard.pay === 'sacrifice') { if (F.select(this, ac.what || {}, obj).filter(o => o !== obj && !(this.table && this.isCreature(o) && this.table.costBanWhy(this, 'sac'))).length < n) return null; }   // P54b: Angel of Jubilation
      else if (ard.pay === 'exile_gy') { if (this.gyCostCands(ard, obj).length < n) return null; }
      else if (ard.pay === 'return_hand') { if (this.returnCostCands(ard, obj).length < n) return null; }
      else if (ard.pay === 'discard') { if (this.you.hand.filter(o => o !== obj && addlDiscardOk(ard, o)).length < n) return null; }   // (T214: "discard a land card": ard.only)
      else if (ard.pay === 'cost_x') { if (!this.isHuman && this.costXCands(ard, obj).length < 1) return null; }   // T135: X may be 0 (the AI never casts it for nothing)
      else if (ard.pay === 'pay_life') { if (this.you.life <= n || (this.table && this.table.costBanWhy(this, 'life'))) return null; }
      else if (ard.pay === 'tap_untapped') { if (this.tapCostPicks(ac, obj).length < n) return null; }
      else if (ard.pay === 'reveal') {                                                              // "reveal a Dinosaur card from your hand [or pay {1}]"
        const rc = revealCost(ac);
        if (!this.you.hand.some(o => o !== obj && rc.ok(o))) { if (rc.orPay == null) return null; cost.generic += rc.orPay; }
      }
      else if (ard.pay === 'behold') { if (!this.beholdPick(beholdCost(ac), obj)) return null; }       // "behold an Elf [and exile it]"
      else { this.skip(d.name, 'additional cost not modelled (never cast): ' + (ard.unread || ac.text || ac.kind)); return null; }
    }
    // Buyback (702.27), entwine (702.42), replicate (702.56): optional costs paid as it is cast (K2). The pilot decides
    // (pilot.wantsOptional); the person's seat is asked in the live driver (castIntent), from this info.
    const spareNow = () => this.available(obj) - cost.generic - cost.pips.length;
    let buyback = null, entwine = null, replicate = 0, replicateCost = null, offspring = null, squad = 0, squadCost = null, escalate = 0;
    if (mode !== 'free' && d.opt) {
      const want = (kind, spec, max) => (this.pilot.wantsOptional ? this.pilot.wantsOptional(this, obj, kind, spec, max) : 0);
      const bb = d.opt.buyback;
      if (bb && spareNow() >= optMv(bb) && this.optPartsOk(bb, obj) && want('buyback', bb, 1)) { addCost(cost, bb.mana); buyback = bb.mana; }
      const en = d.opt.entwine;
      if (en && spareNow() >= optMv(en) && this.optPartsOk(en, obj) && this.entwineTargetsOk(obj) && want('entwine', en, 1)) { addCost(cost, en.mana); entwine = en.mana; }
      const rp = this.replicateSpec(obj);
      if (rp) {
        const per = optMv(rp);
        let max = per > 0 ? Math.floor(Math.max(0, spareNow()) / per) : 6;
        while (max > 0 && !this.optPartsOk(rp, obj, max)) max--;
        replicate = Math.max(0, Math.min(max, want('replicate', rp, max) | 0));
        if (replicate) { for (let i = 0; i < replicate; i++) addCost(cost, rp.mana); replicateCost = rp.mana; }
      }
      // Escalate (702.120a): its cost once for each mode chosen beyond the first. How many modes is decided now, with the cost
      // (601.2b, 601.2f); which ones as the modes are chosen (effects.js pickModes, exactly 1 + escalate of them).
      const es = d.opt.escalate, esE = es && RMODAL.escalates(d);
      if (es && esE) {
        const per = optMv(es);
        let max = esE.modes.options.length - 1;
        if (per > 0) max = Math.min(max, Math.floor(Math.max(0, spareNow()) / per));
        while (max > 0 && !this.optPartsOk(es, obj, max)) max--;
        escalate = Math.max(0, Math.min(max, want('escalate', es, max) | 0));
        for (let i = 0; i < escalate; i++) addCost(cost, es.mana);
      }
      // Offspring (702.175a, K7c): once; squad (702.157a): any number of times. Additional costs: also when cast without
      // paying its mana cost (601.2f), but this block is skipped for 'free' — the AI pays them from spare mana only.
      const os = d.opt.offspring;
      if (os && spareNow() >= optMv(os) && this.optPartsOk(os, obj) && want('offspring', os, 1)) { addCost(cost, os.mana); offspring = os.mana; }
      const sq = d.opt.squad;
      if (sq) {
        const per = optMv(sq);
        let max = per > 0 ? Math.floor(Math.max(0, spareNow()) / per) : 4;
        while (max > 0 && !this.optPartsOk(sq, obj, max)) max--;
        squad = Math.max(0, Math.min(max, want('squad', sq, max) | 0));
        if (squad) { for (let i = 0; i < squad; i++) addCost(cost, sq.mana); squadCost = sq.mana; }
      }
    }
    // T326: an offspring cost a static gives it (Game#optSpec; its own is d.opt's, above)
    if (mode !== 'free' && !offspring && !(d.opt && d.opt.offspring)) { const os = this.optSpec(obj, 'offspring');
      if (os && spareNow() >= optMv(os) && this.optPartsOk(os, obj) && this.pilot.wantsOptional && this.pilot.wantsOptional(this, obj, 'offspring', os, 1)) { addCost(cost, os.mana); offspring = os.mana; } }
    // Bargain (702.166): an optional additional cost, also when cast without paying its mana cost; "costs {N} less if it's
    // bargained" taken off here. The AI: pilot.wantsOptional('bargain'); the person: driver castIntent.
    // The permanent to sacrifice is chosen now and kept out of the mana plan (a Treasure is not both).
    let bargain = false, bargainPick = null;
    if (d.opt && d.opt.bargain && this.pilot.wantsOptional && this.optPartsOk(d.opt.bargain, obj) && this.pilot.wantsOptional(this, obj, 'bargain', d.opt.bargain, 1)) {
      const cands = F.select(this, d.opt.bargain.parts[0].what, obj).filter(o => o !== obj);
      bargainPick = (this.pilot.chooseSacrifice(this, cands, 1, obj) || []).find(o => cands.includes(o)) || null;
      if (bargainPick) { bargain = true; this._reserve = new Set([bargainPick]); if (d.bargainCut) cost.generic = Math.max(0, cost.generic - d.bargainCut); }
    }
    // Splice (702.47, K3): cards in hand with splice onto this kind of spell, each revealed and its splice cost added (also
    // when the spell is cast without paying its mana cost: the splice cost is an additional cost). The AI's choice is
    // pilot.wantsOptional('splice', …, card); the person is asked in the live driver (castIntent).
    let splice = [];
    if (this.pilot.wantsOptional) for (const o of this.spliceCands(obj)) {
      const sp = o.def.splice.cost, trial = splice.concat(o);
      if (spareNow() >= optMv(sp) && this.optPartsOk(mergeParts(trial.map(x => x.def.splice.cost)), obj) && this.pilot.wantsOptional(this, obj, 'splice', sp, 1, o)) { addCost(cost, sp.mana); splice.push(o); }
    }
    // Casualty N (702.153): the creature to sacrifice (pilot.chooseCasualty; the person: castIntent).
    // Conspire (702.78a, K8b): two untapped creatures of ours sharing a color with the spell, tapped as it is cast (pilot.chooseConspire)
    let conspire = null;
    if (this.hasConspire(obj, d) && this.pilot.chooseConspire) { const cands = this.conspireCands(obj, d); if (cands.length >= 2) { const pk = this.pilot.chooseConspire(this, obj, cands); if (pk && pk.length === 2 && pk[0] !== pk[1] && pk.every(c => cands.includes(c))) { conspire = pk; this._reserve = new Set([...(this._reserve || []), ...pk]); } } }
    let casualty = null;
    if (this.casualtyOf(obj, d) && this.pilot.chooseCasualty) { const cands = this.casualtyCands(obj, d); if (cands.length) { const c = this.pilot.chooseCasualty(this, obj, cands); if (c && cands.includes(c)) casualty = c; } }
    // Strive: "costs {1}{G} more to cast for each target beyond the first" — as many targets as are worth it and the mana pays.
    let strive = 0;
    { const sv = striveCost(d); if (sv && mode !== 'free') { const each = sv.generic + sv.pips.length, spare = this.available(obj) - cost.generic - cost.pips.length;
      strive = Math.max(0, Math.min(this.striveCands(obj).length - 1, each ? Math.floor(spare / each) : 0));
      for (let i = 0; i < strive; i++) { cost.generic += sv.generic; cost.pips.push(...sv.pips); } } }
    // Spree: each chosen mode adds its own cost. The pilot picks the modes worth their price that the mana allows.
    let spree = null;
    if ((d.keywords.has('spree') || d.keywords.has('tiered')) && mode !== 'free') {
      const m = d.abilities.flatMap(a => a.effects || []).find(e => e.op === 'modal' && e.modes && e.modes.options);
      if (!m) { this.skip(d.name, 'spree without modes (never cast)'); return null; }
      const spare = this.available(obj) - cost.generic - cost.pips.length;
      // tiered (702.183): exactly one mode and its cost (rd.cost 'tiered')
      spree = this.pilot.chooseSpree ? this.pilot.chooseSpree(this, obj, m, spare, d.keywords.has('tiered') ? { one: true } : undefined) : null;
      if (spree && d.keywords.has('tiered') && spree.picks.length !== 1) return null;
      if (!spree || !spree.picks.length) return null;
      cost.generic += spree.cost.generic; cost.pips.push(...spree.cost.pips);
    }
    // Harmonize (702.180a-b): up to one untapped creature of ours is chosen now and tapped as the cost is paid; the total
    // cost (X included) is reduced by generic mana equal to its power (taken off below). The AI: pilot.chooseHarmonize;
    // the person: castIntent. The creature is kept out of the mana plan.
    let harmonizeTap = null, harmonizePow = 0;
    if (mode === 'harmonize') {
      const cands = this.harmonizeCands(obj);
      // (a pilot with no rule of its own, the person's: the greatest power, so the action is offered when it can be paid
      // that way; the person picks the creature, or none, in the live driver's castIntent)
      const pick = this.pilot.chooseHarmonize ? this.pilot.chooseHarmonize(this, obj, cands, cost) : cands.slice().sort((p, q) => this.chars(q).power - this.chars(p).power)[0];
      if (pick && cands.includes(pick)) { harmonizeTap = pick; harmonizePow = Math.max(0, this.chars(pick).power); this._reserve = new Set([...(this._reserve || []), pick]); }
    }
    let x = 0;
    if (cost.x) {
      const spare = this.available(obj) - cost.generic - cost.pips.length + harmonizePow;
      x = Math.floor(spare / cost.x);
      // (X may be 0 by the rules; the AI never casts an X spell for nothing. The person's seat sets xMin 0: human.js.)
      // ("X can't be 0", read/restriction.js xMinOf: the person's seat too.)
      const xLo = Math.max(this.xMin != null ? this.xMin : 1, RS.xMinOf(d));
      if (x < xLo) return null;
      // "Exile X target creatures": no more X than there are creatures worth pointing it at.
      if (exileEffect?.n?.kind === 'x') {
        x = Math.min(x, effects.exileCreatureTargets(this, obj, !!this.isHuman).length);
        if (x < xLo) return null;
      }
      // "Sacrifice X Zombies, then …" (Empty the Laboratory): no more X than there are of them to sacrifice.
      { const sx = (d.abilities || []).flatMap(a => a.effects || []).find(e => e && e.op === 'sacrifice_forced' && e.n && e.n.kind === 'x' && e.target && e.target.who === 'you' && e.target.object);
        if (sx && !this.isHuman) { x = Math.min(x, F.select(this, sx.target.object, obj).length); if (x < xLo) return null; } }
      // T93: a mana-value cap (Lavinia's mv_lands lock) counts X as chosen (202.3e): no more X than keeps the spell under it.
      { const cap = this.table && this.table.mvCap ? this.table.mvCap(this, obj) : Infinity;
        if (cap < Infinity) { x = Math.min(x, Math.floor((cap - (d.mv || 0)) / cost.x)); if (x < xLo) return null; } }
      // T168: "X can't be greater than the number of players in the game" (read/restriction.js xMaxOf)
      { const xm = RS.xMaxOf(d, this); if (xm < Infinity) { x = Math.min(x, xm); if (x < xLo) return null; } }
      // T326: "exile X cards from your graveyard" as an additional cost (read/cost.js cost_x manaX): no more X than cards there
      for (const ac of d.additional || []) { const r = ac && ac.kind === 'exile_from_graveyard' ? RC.additional(ac, d) : null; if (r && r.manaX) { x = Math.min(x, this.costXCands(r, obj).length); if (x < xLo) return null; } }
      // T221: "You may cast this spell as though it had flash if X is 3 or less" (Silver Scrutiny): when only that lets it be cast now
      { const fx = RS.flashXOf(d); if (fx != null && !this.sorceryOk() && !d.types.has('instant') && !RKW.hasFlash(d) && !(this.flashTurn || []).some(f => (f.seq != null ? f.seq === (this.turnSeq || 0) : f.key === (this.table ? this.table.turnId() : this.turnKey)))) { x = Math.min(x, fx); if (x < xLo) return null; } }
      // T155: "Spend only black mana on X" (read/restriction.js xColourOf): X is paid with that colour's pips, as much X as they pay
      const xc = RS.xColourOf(d);
      if (xc) {
        const base = { generic: cost.generic, pips: cost.pips.slice() }, pays = k => this.planPay(Object.assign({}, cost, base, { pips: base.pips.concat(Array(k * cost.x).fill(xc)) }), obj);
        while (x >= xLo && !pays(x)) x--;
        if (x < xLo) return null;
        for (let i = 0; i < x * cost.x; i++) cost.pips.push(xc);
      } else
      cost.generic = Math.max(0, cost.generic + x * cost.x);
    }
    // Multikicker: as many kicks as the spare mana pays for; a card that is nothing unkicked waits for one.
    let kicks = 0, kickX = 0;
    // T157: "Spend this mana only to cast kicked spells" (spendOnly n.kicked): the spell is marked kicked only once cast
    // (obj.kicked), so the plan's own kick count is on obj.planKicks while it is planned: 1 as the kick is weighed, then what was chosen
    obj.planKicks = 1;
    const mk = d.keywords.has('multikicker') ? (RKW.kw(d, 'multikicker') || {}).cost : null;   // P50: read/keyword.js
    if (mk && mode !== 'free') {
      const kc = parseCost(mk), per = kc.generic + kc.pips.length;
      if (per > 0) {
        kicks = Math.max(0, Math.floor((this.available(obj) - cost.generic - cost.pips.length) / per));
        if (!kicks && d.mv === 0) return null;
        if (kicks > 2 && this.you.hand.some(o => o !== obj && !o.def.isLand)) kicks = 2;      // leave mana for the rest of the hand
        cost.generic += kicks * kc.generic; for (let i = 0; i < kicks; i++) cost.pips.push(...kc.pips);
      }
    }
    // Kicker (one optional extra cost): paid when the spare mana allows it. (Offspring and squad: K7c, with the K2 costs above.)
    let kickCost = null;
    if (!kicks && mode !== 'free' && !this.noKick && (d.additional.length || d.keywords.has('kicker'))) {
      // P50: the kicker cost is read/keyword.js's (mana; two kicker costs, or one that is not mana, unread: not offered)
      const kr = d.keywords.has('kicker') ? RKW.kw(d, 'kicker') : null, kl = !kr && d.rdKw && d.rdKw.kicker && d.rdKw.kicker.legacy;
      const km = kr && !(kr.parts || []).length ? [kr.cost] : kl ? [kl] : null;
      if (km) {
        const kc = parseCost(km[0]), spare = this.available(obj) - cost.generic - cost.pips.length;
        // Kicker {X} (Thieving Skydiver): X as large as the best target it reaches — an opponent's artifact.
        if (kc.x) {
          const room = spare - kc.generic - kc.pips.length;
          const best = this.foreignBf().filter(o => o.def.types.has('artifact') && o.def.mv <= room).reduce((m, o) => Math.max(m, o.def.mv), -1);
          if (best >= 1) { kc.generic += best; kc.x = 0; kickX = best; } else kc.generic = Infinity;
        }
        if (spare >= kc.generic + kc.pips.length) { cost.generic += kc.generic; cost.pips.push(...kc.pips); kicks = 1; kickCost = kc; }
      }
    }
    obj.planKicks = kicks;
    // Harmonize (702.180a-b): up to one untapped creature of ours is chosen now and tapped as the cost is paid; the total
    // cost is reduced by generic mana equal to its power. The AI: pilot.chooseHarmonize; the person: castIntent.
    let harmonizeCut = 0;
    if (harmonizeTap) { harmonizeCut = Math.min(cost.generic, harmonizePow); cost.generic -= harmonizeCut; }
    // T238: the floor (Trinisphere) on the total cost now that X, the additional and optional costs and the reductions are in
    // (601.2f); delve, improvise and convoke below only pay it
    if (this.table) this.applyFloor(cost, obj, 0);
    // Delve: exile cards from the graveyard for generic. Convoke: tap creatures that are not going to attack.
    let delve = 0, convoke = [];
    // retrace (702.81a, K6): from the graveyard only, a card with read retrace (read/keyword.js), discarding a land card as well
    if (mode === 'retrace' && (obj.zone !== 'graveyard' || !this.gyKw(obj, 'retrace') || !this.you.hand.some(o => o.def.isLand))) return null;
    if (mode === 'jumpstart' && (obj.zone !== 'graveyard' || !this.gyKw(obj, 'jump-start') || !this.you.hand.some(o => o !== obj))) return null;   // (its own or granted: Game#gyKw)   // jump-start (702.133a, read/keyword.js): discard a card as well
    if (mode === 'mayhem' && !this.mayhemOk(obj)) return null;   // K6b: mayhem (702.191a)
    if (mode === 'gyextra' && !this.gyExtraOk(obj)) return null;   // T108: "cast this card from your graveyard by <costs> in addition …"
    // P51b: printed delve / improvise / convoke pay as the keyword says; a line read/keyword.js leaves unread is about what
    // paid (Soulflayer, Ancient Imperiosaur), so the payment keeps its play (KEEP_PLAY_KW) and the card stays unverified
    const kwOn = k => d.keywords.has(k);
    let delvePicks = null, improvised = [], convokePips = [];
    const payKw = { delve: false, improvise: false, convoke: false };   // which of them this spell has (the person's castIntent asks)
    if (kwOn('delve') || this.spellKw(obj, 'delve')) {
      payKw.delve = true;
      // the AI exiles noncreature cards first (a creature card may come back); never the spell itself (702.66a)
      const gy = this.you.graveyard.filter(o => o !== obj);
      delve = Math.min(cost.generic, gy.length); cost.generic -= delve;
      delvePicks = gy.slice().sort((a, b) => (a.def.isCreature ? 1 : 0) - (b.def.isCreature ? 1 : 0)).slice(0, delve);
    }
    // Improvise: tap artifacts that are not making mana to pay for generic mana.
    payKw.improvise = kwOn('improvise') || this.spellKw(obj, 'improvise') || !!this.spellGrantsNow(obj, 'improvise', obj.zone, true);
    if (cost.generic > 0 && payKw.improvise) {
      const mana = new Set(this.sources().map(s => s.obj));
      const idle = this.bf.filter(o => o.def.types.has('artifact') && !o.tapped && (this.isHuman || (!mana.has(o) && !(this.isCreature(o) && !o.sick && this.phase === 'main1'))));
      improvised = idle.slice(0, cost.generic); convoke = convoke.concat(improvised); cost.generic -= improvised.length;
    }
    if ((kwOn('convoke') || this.spellKw(obj, 'convoke') || this.spellGrantsNow(obj, 'convoke', obj.zone, true)) && !payKw.convoke) payKw.convoke = true;   // P1b: a "next spell" convoke grant too
    if (payKw.convoke) {
      // (the AI keeps its attackers and mana creatures; the person's seat may tap any untapped creature: castIntent asks which)
      const idle = this.bf.filter(o => this.isCreature(o) && !o.tapped && !improvised.includes(o) && (this.isHuman || ((this.phase === 'main2' || (o.sick && !this.hasKw(o, 'haste'))) && !this.sources().some(s => s.obj === o))));
      // (creatures of a colour the spell's coloured symbols need are kept for those, below)
      const paysPip = o => cost.pips.some(p => String(p).split('').some(ch => (o.def.colors || []).includes(ch)));
      idle.sort((a, b) => (paysPip(a) ? 1 : 0) - (paysPip(b) ? 1 : 0));
      const cv0 = convoke.slice(), g0 = cost.generic, p0 = cost.pips.slice();
      const cv = idle.slice(0, cost.generic); convoke = convoke.concat(cv); cost.generic -= cv.length;
      // 702.51a: a creature tapped for convoke pays {1} or one mana of its colour; with the mana left short, coloured
      // symbols too (each by an idle creature of that colour not already tapped for it).
      if (!this.planPay(cost, obj)) for (let i = cost.pips.length - 1; i >= 0; i--) {
        const p = cost.pips[i], c = idle.find(o => !convoke.includes(o) && String(p).split('').some(ch => (o.def.colors || []).includes(ch)));
        if (c) { convoke.push(c); convokePips.push(cost.pips.splice(i, 1)[0]); if (this.planPay(cost, obj)) break; }
      }
      // T94: still short because a creature of a needed colour went to {1} while the mana could pay that {1} (Stoke the Flames
      // with one red creature and a mana elf): coloured symbols first, then {1} from the creatures left
      if (!this.planPay(cost, obj)) {
        const cv2 = cv0.slice(), pips = p0.slice(), cp2 = [];
        for (let i = pips.length - 1; i >= 0; i--) { const c = idle.find(o => !cv2.includes(o) && String(pips[i]).split('').some(ch => (o.def.colors || []).includes(ch))); if (c) { cv2.push(c); cp2.push(pips.splice(i, 1)[0]); } }
        const c2 = Object.assign({}, cost, { pips, generic: g0 });
        const rest = idle.filter(o => !cv2.includes(o));
        while (c2.generic > 0 && rest.length && !this.planPay(c2, obj)) { cv2.push(rest.shift()); c2.generic--; }
        if (this.planPay(c2, obj)) { convoke = cv2; convokePips = cp2; cost.pips = c2.pips; cost.generic = c2.generic; }
      }
    }
    this.lifePips(cost);   // T105 (K'rrik)
    if (cost.phy && cost.phy.length) { const c2 = this.phyChoice(cost, obj, c => this.planPay(c, obj)); if (!c2) return null; Object.assign(cost, c2); }
    let plan = this.planPay(cost, obj);
    // Twobrid ({2/W}): each symbol its colour or {2} (107.4e); the colour while it pays, else {2} for as many as it takes.
    for (let k = 1; !plan && cost.two && k <= cost.two.length; k++) { const c2 = twoWay(cost, k), p2 = this.planPay(c2, obj); if (p2) { Object.assign(cost, c2); plan = p2; } }
    if (!plan && squadCost) { for (let i = 0; i < squad; i++) subCost(cost, squadCost); squad = 0; squadCost = null; plan = this.planPay(cost, obj); }
    if (!plan && offspring) { subCost(cost, offspring); offspring = null; plan = this.planPay(cost, obj); }
    if (!plan && kickCost) { cost.generic -= kickCost.generic; for (const p of kickCost.pips) cost.pips.splice(cost.pips.indexOf(p), 1); kicks = 0; kickX = 0; kickCost = null; obj.planKicks = 0; plan = this.planPay(cost, obj); }
    if (!plan && replicateCost) { for (let i = 0; i < replicate; i++) subCost(cost, replicateCost); replicate = 0; replicateCost = null; plan = this.planPay(cost, obj); }
    if (!plan && entwine) { subCost(cost, entwine); entwine = null; plan = this.planPay(cost, obj); }
    while (!plan && escalate) { subCost(cost, d.opt.escalate.mana); escalate--; plan = this.planPay(cost, obj); }
    if (!plan && buyback) { subCost(cost, buyback); buyback = null; plan = this.planPay(cost, obj); }
    while (!plan && splice.length) { subCost(cost, splice.pop().def.splice.cost.mana); plan = this.planPay(cost, obj); }
    // T238: an optional cost dropped above may leave the total under the floor again (what delve / convoke paid still counts)
    if (plan && this.table && cost.floorAdd != null && this.applyFloor(cost, obj, delve + convoke.length)) plan = this.planPay(cost, obj);
    // T32: the Defilers' "you may pay 2 life" (601.2f-h): each one takes one pip of its colour off a permanent spell of that colour.
    // The AI pays when the spell can't be paid otherwise, or with life to spare (20 or more), never down to 10 or less; the person's
    // seat takes it here only when the mana can't pay without it, and the live driver (castIntent) asks (info.defiler undoes it).
    const defiler = [];
    if (mode !== 'free') for (const of of this.defilerOffers(obj)) {
      const i = Game.pipFor(cost.pips, of.colour); if (i < 0) continue;
      const life = (cost.life || 0) + of.life;
      if (this.lifeFrozen() || (this.table && this.table.costBanWhy(this, 'life')) || this.you.life < life || (!this.isHuman && this.you.life - life <= 10)) continue;
      if (plan && (this.isHuman || this.you.life < 20)) continue;
      const c2 = cloneCost(cost); c2.pips.splice(i, 1); c2.life = life;
      const p2 = this.planPay(c2, obj);
      if (p2) { cost.pips = c2.pips; cost.life = c2.life; plan = p2; defiler.push(of); }
    }
    if (!plan) return null;
    // "costs {N} less if it targets a tapped creature": the cut is a choice; paid in full, any creature may be targeted
    // (spellCost targetIf). The AI's: pilot.wantsOptional 'full_cost'; the person's: asked in the driver (castIntent).
    let fullCost = false;
    if (obj.targetIf && obj.targetIfCut && mode !== 'free' && this.pilot.wantsOptional && this.pilot.wantsOptional(this, obj, 'full_cost', obj.targetIfCut, 1)) {
      const c2 = cloneCost(cost); c2.generic += obj.targetIfCut.generic; c2.pips.push(...obj.targetIfCut.pips); if (obj.targetIfCut.life) c2.life = (c2.life || 0) + obj.targetIfCut.life;
      const p2 = this.planPay(c2, obj);
      if (p2 && (!c2.life || this.you.life >= c2.life)) { cost.generic = c2.generic; cost.pips = c2.pips; if (c2.life) cost.life = c2.life; plan = p2; fullCost = true; }
    }
    let lifeOr = null;
    if (orMana && mode !== 'free') {
      const cost2 = Object.assign({}, cost, { generic: cost.generic + orMana.mc.generic, pips: cost.pips.concat(orMana.mc.pips) });
      const plan2 = this.planPay(cost2, obj);
      if (plan2) lifeOr = { ac: orMana.ac, cost: cost2, plan: plan2 };
    }
    return { defiler, cost, plan, x, mode, delve, delvePicks, convoke, improvised, convokePips, payKw, kicks, kickX, spree, buyback: !!buyback, fullCost, entwine: !!entwine, escalate, replicate, squad, offspring: !!offspring, strive, lifeOr, splice, casualty, conspire, bargain, bargainPick, harmonizeTap, harmonizeCut };
  }
  /** T32: the Defilers that offer `obj` a pip cut for life (read/cost.js defilerOf): { src, colour, life } per one this player controls,
   *  for a permanent spell of its colour. */
  defilerOffers(obj) {
    const d = obj.def, out = [];
    if (!d.isPermanent || d.isLand) return out;
    for (const src of this.bf) { if (src.neutered || src.phasedOut) continue;
      for (const rec of src.def.statics) { if (!(rec.a.effects || []).some(e => e.op === 'cost_reduction')) continue;
        const df = RC.defilerOf(rec.a.text || ''); if (!df || !(d.colors || []).includes(df.colour) || !this.active(src, rec)) continue;
        out.push({ src, colour: df.colour, life: df.life }); } }
    return out;
  }
  /** The pip a cut of colour `c` takes: that colour's, else a hybrid / Phyrexian one that colour can pay; -1 if none. */
  static pipFor(pips, c) { let i = pips.indexOf(c); if (i < 0) i = pips.findIndex(x => String(x).length > 1 && String(x).includes(c)); return i; }
  /** Freerunning (702.173a): was a player dealt combat damage this turn by an Assassin creature or a commander under our control? */
  freerunOk() { return this.freerunKey === this.turnKey; }
  /** Harmonize (702.180a): the untapped creatures we control that could be tapped for it (summoning sickness does not matter). */
  harmonizeCands(obj) { return this.bf.filter(o => o !== obj && o.zone === 'battlefield' && !o.tapped && this.isCreature(o)); }
  /** Can the parts of an optional cost other than mana be paid `times` times for `obj`? (Life: 119.4, a total at least the payment.) */
  optPartsOk(spec, obj, times) {
    const k = times || 1;
    for (const p of spec.parts) {
      const n = p.n * k;
      if (p.kind === 'life' && this.you.life < n) return false;
      if (p.kind === 'energy' && ((this.you.pcounters || {}).energy || 0) < n) return false;
      if (p.kind === 'sacrifice' && F.select(this, p.what, obj).filter(o => o !== obj && o.zone === 'battlefield').length < n) return false;
      if (p.kind === 'discard' && this.you.hand.filter(o => o !== obj).length < n) return false;
      if (p.kind === 'tap' && this.tapCostPicks({ what: p.what }, obj).length < n) return false;
      if (p.kind === 'return' && F.select(this, p.what, obj).filter(o => o !== obj && o.zone === 'battlefield').length < n) return false;
      if (p.kind === 'exile_gy' && this.you.graveyard.filter(o => o !== obj).length < n) return false;
      if (p.kind === 'opp_life' && !(this.table ? this.livingOpps().length : (this.opps || []).length)) return false;
    }
    return true;
  }
  /** optPartsOk for several optional costs paid together (splice cards): the same kind of part summed. */
  optPartsOkAll(specs, obj) { return this.optPartsOk(mergeParts(specs), obj); }
  /**
   * Cards in this player's hand that can be spliced onto `obj` as it is cast (702.47a): a card with splice onto Arcane
   * (an Arcane spell) or onto instant or sorcery (an instant or sorcery spell), not the spell itself, its cost's other parts
   * payable, and a legal target for each target its text needs (601.2c: the spliced text is part of the spell).
   */
  spliceCands(obj, def) {
    const d = def || obj.def;
    if (obj.isCopy || !(d.types.has('instant') || d.types.has('sorcery'))) return [];
    const arcane = d.subLc.includes('arcane');
    return this.you.hand.filter(o => o !== obj && o.def.splice && (o.def.splice.onto === 'arcane' ? arcane : true) && this.optPartsOk(o.def.splice.cost, obj)
      && this.targetsAvailable(o.def.statics.flatMap(r => r.a.effects || []), obj));
  }
  /** K8b: untapped creatures this player could tap for `obj`'s conspire (702.78a: sharing a color with the spell). */
  /** Conspire printed, or granted by a static of this player's ("Each noncreature spell you cast has conspire": Raiding Schemes,
   *  Wort, Rassilon; read/grant_keyword.js spell_kw). T133. */
  hasConspire(obj, d) { return !!RKW.kw(d || obj.def, 'conspire') || this.spellKw(Object.assign(Object.create(Object.getPrototypeOf(obj)), obj, { def: d || obj.def }), 'conspire'); }
  conspireCands(obj, def) {
    const cols = ((def || obj.def).colors || []).filter(c => /^[WUBRG]$/.test(c));
    if (obj.isCopy || !cols.length) return [];
    return this.bf.filter(o => o !== obj && o.zone === 'battlefield' && !o.tapped && this.isCreature(o) && (this.chars(o).colors || o.def.colors || []).some(c => cols.includes(c)));
  }
  /** Creatures this player could sacrifice for `obj`'s casualty (702.153a: power N or greater; Casualty X: any, X its power). */
  /** Casualty printed (def.casualty), or granted by a static of this player's ("The first instant or sorcery spell you cast
   *  each turn has casualty 2": Anhelo, Ashad; read/grant_keyword.js spell_kw, rd.n): { n } (the largest N). T133. */
  casualtyOf(obj, def) {
    const d = def || obj.def;
    if (d.casualty) return d.casualty;
    if (!obj || obj.isCopy) return null;
    const ns = this.spellKwParams(Object.assign(Object.create(Object.getPrototypeOf(obj)), obj, { def: d }), 'casualty');
    return ns.length ? { n: Math.max(...ns) } : null;
  }
  casualtyCands(obj, def) {
    const c = this.casualtyOf(obj, def);
    if (!c || obj.isCopy) return [];
    return this.bf.filter(o => o !== obj && o.zone === 'battlefield' && this.isCreature(o) && (c.n === 'X' ? this.chars(o).power >= 0 : this.chars(o).power >= c.n));
  }
  /** Pay the parts of an optional cost other than mana, `times` times; the choices are the pilot's (the person is asked). */
  payOptParts(spec, obj, times, label) {
    for (let i = 0; i < (times || 1); i++) for (const p of spec.parts) {
      if (p.kind === 'life') { this.note(`    ${label}: pays ${p.n} life`); this.loseLife(p.n, { pay: true }); }
      else if (p.kind === 'energy') { const pc = this.you.pcounters = this.you.pcounters || {}; pc.energy = (pc.energy || 0) - p.n; this.note(`    ${label}: pays ${p.n} energy`); }
      else if (p.kind === 'sacrifice') { const c = F.select(this, p.what, obj).filter(o => o !== obj && o.zone === 'battlefield'); for (const o of (this.pilot.chooseSacrifice(this, c, p.n) || []).filter(o => c.includes(o)).slice(0, p.n)) { this.note(`    ${label}: sacrifices ${o.def.name}`); this.sacrifice(o); } }
      else if (p.kind === 'discard') {
        const hand = this.you.hand.filter(o => o !== obj);
        const picks = p.random ? (() => { const h = hand.slice(), out = []; for (let j = 0; j < p.n && h.length; j++) out.push(h.splice(Math.floor(this.rng() * h.length), 1)[0]); return out; })() : (this.pilot.chooseDiscard(this, p.n, obj) || []).filter(o => hand.includes(o)).slice(0, p.n);
        for (const o of picks) this.note(`    ${label}: discards ${o.def.name}${p.random ? ' at random' : ''}`);
        this.discardAll(picks);
      } else if (p.kind === 'tap') {
        const cands = this.tapCostPicks({ what: p.what }, obj);
        const tp = cands.length > p.n && this.pilot.chooseTapCost ? (this.pilot.chooseTapCost(this, cands, p.n, obj, label) || []).filter(o => cands.includes(o)).slice(0, p.n) : cands.slice(0, p.n);
        for (const o of cands) if (tp.length < p.n && !tp.includes(o)) tp.push(o);
        for (const o of tp) { o.tapped = true; this.note(`    ${label}: taps ${o.def.name}`); } this.dirty(); this.tappedNow(tp);
      }
      else if (p.kind === 'return') {
        const c = F.select(this, p.what, obj).filter(o => o !== obj && o.zone === 'battlefield');
        const picks = (this.pilot.chooseBounceCost ? this.pilot.chooseBounceCost(this, c, p.n, obj, label) || [] : []).filter(o => c.includes(o)).slice(0, p.n);
        for (const o of c.slice().sort((a, b) => (a.def.mv || 0) - (b.def.mv || 0))) if (picks.length < p.n && !picks.includes(o)) picks.push(o);
        obj.returnedFor = picks.map(o => ({ def: o.def }));   // T145: "the mana value of the returned creature" (web-slinging: filter.js)
        for (const o of picks) { this.note(`    ${label}: returns ${o.def.name} to its owner's hand`); this.move(o, 'hand'); }
      }
      else if (p.kind === 'exile_gy') {
        const cands = this.you.graveyard.filter(o => o !== obj);
        const picks = (this.pilot.chooseExileFromGraveyard(this, cands, p.n) || []).filter(o => cands.includes(o)).slice(0, p.n);
        for (const o of cands) { if (picks.length >= p.n) break; if (!picks.includes(o)) picks.push(o); }
        this.note(`    ${label}: exiles ${picks.map(o => o.def.name).join(', ')} from the graveyard`);
        for (const o of picks) this.move(o, 'exile');
      }
      else if (p.kind === 'opp_life') {
        const opps = this.table ? this.livingOpps() : [];
        const who = opps.length > 1 && this.pilot.chooseLifeGiftOpp ? this.pilot.chooseLifeGiftOpp(this, opps, p.n, label) || opps[0] : opps[0];
        if (who && who.game) { this.note(`    ${label}: ${who.game.name || 'an opponent'} gains ${p.n} life`); who.game.gainLife(p.n); }
      }
    }
  }
  /**
   * The replicate cost of this spell: its own, else one a permanent gives it (Hatchery Sliver: "Each Sliver spell you cast
   * has replicate. The replicate cost is equal to its mana cost."). Only one instance is paid (several instances are
   * flagged: Game#audit).
   */
  replicateSpec(obj) {
    const d = obj.def;
    if (d.opt && d.opt.replicate) return d.opt.replicate;
    if (d.subLc.includes('sliver') && this.bf.some(o => /each sliver spell you cast has replicate\. the replicate cost is equal to its mana cost/i.test(o.def.text || ''))) return { mana: Object.assign({}, d.cost, { pips: d.cost.pips.slice() }), parts: [], text: 'its mana cost' };
    // T133: "Each instant and sorcery spell you cast has replicate. The replicate cost is equal to its mana cost" (Djinn
    // Illuminatus, Ian Chesterton): read/grant_keyword.js spell_kw; one replicate cost whatever the number of grants (702.56b)
    if (d.cost && this.spellKw(obj, 'replicate')) return { mana: Object.assign({}, d.cost, { pips: d.cost.pips.slice() }), parts: [], text: 'its mana cost' };
    return null;
  }
  /** Entwine: every mode is chosen, so each mode's targets must be there (601.2c). */
  entwineTargetsOk(obj) {
    const m = obj.def.statics.flatMap(r => r.a.effects || []).find(e => e.op === 'modal' && e.modes && e.modes.options);
    if (!m) return false;
    return m.modes.options.every(opt => this.targetsAvailable(opt, obj));
  }
  /** Has every targeted effect in this list at least one legal target now (permanents on the battlefield, cards in graveyards; players always)? `o2.notSelf`: `obj` itself is not one ("another target"). */
  targetsAvailable(list, obj, o2) {
    for (const e of list || []) {
      // RF3: an effect whose own condition is "When you do" begins a reflexive trigger (603.12): its targets (and those of the
      // rest of the ability) are chosen when that trigger goes on the stack, not now
      if (e.op !== 'branch' && (e.rdReflex || (e.condition && (RB.isReflexive(e.condition) || RB.reflexPay(e.condition))))) break;
      if (e.op === 'branch' && (RB.reflexPayEff(e) || RB.reflexAct(e))) continue;
      if (e.op === 'branch' && e.sub && !e.condition && !this.targetsAvailable(e.sub, obj, o2)) return false;
      // "Counter target noncreature spell" / "… activated or triggered ability" (read/counter_spell.js e.rd): a spell or
      // ability on the stack its reading allows, other than this one (601.2c); "up to one" needs none.
      if (e.op === 'counter_spell' && e.rd && e.rd.form === 'target') {
        if (e.rd.upTo || !this.table) continue;
        if (!this.table.stack.some(it => it.obj !== obj && (it.kind !== 'spell' || (it.obj && it.obj.zone === 'stack')) && effects.counterFits(e, it, this))) return false;
        continue;
      }
      // T72: "gain control of target spell" (read/gain_control.js form 'spell'): a spell on the stack other than this one
      if (e.op === 'gain_control' && e.rd && e.rd.form === 'spell') {
        if (!this.table) continue;
        if (!this.table.stack.some(it => it.kind === 'spell' && it.obj && it.obj !== obj && it.obj.zone === 'stack' && (e.rd.kind !== 'noncreature' || !it.obj.def.types.has('creature')))) return false;
        continue;
      }
      // T323: a fight read/fight.js read whole (Triangle of War: the data's object is the whole sentence "target creature you
      // control fights target creature an opponent controls"): its own targets, not the object's words (filter.js can't read those)
      if (e.op === 'fight' && e.rd && !e.rd.unread && e.rd.mutual && e.rd.vs && !e.rd.upTo && !e.rd.may) {
        const cr = (h, o) => o.zone === 'battlefield' && h.isCreature(o) && !h.hasKw(o, 'shroud') && (h === this || !(h.hasKw(o, 'hexproof') && !(this.table && this.table.hexOk(this, o))));
        const mine = this.bf.filter(o => cr(this, o)), theirs = this.foreignBf().filter(o => cr(o.home || this, o));
        if (e.rd.who === 'target_own' && !mine.length) return false;
        if ((e.rd.vs === 'opp' || e.rd.vs === 'not_yours') && !theirs.length) return false;
        if (e.rd.who === 'target_own' || e.rd.who === 'target_any') continue;
      }
      const f = e.target && e.target.object;
      if (!f || !e.target.n_targets || e.target.up_to || f.all || f.or_self || !/\btarget\b/i.test(String(e.text || (o2 && o2.words) || f.text || 'target'))) continue;
      const tys = f.types || [];
      if (tys.length && tys.every(t => t === 'player' || t === 'opponent' || t === 'planeswalker') && tys.some(t => t !== 'planeswalker')) continue;   // "target player or planeswalker": a player is always there
      if (/\b(any target|target player or|or player)\b/i.test(String(e.text || f.text || ''))) continue;
      if (e.target.who === 'target_player' || e.target.who === 'target_opponent' || /\btarget (?:player|opponent)'s (?:graveyard|library|hand)\b/i.test(String(e.text || f.text || ''))) continue;   // the target is a player ("exile target player's graveyard")
      const any = Object.assign({}, f, { controller: null });
      const own = f.controller === 'you', theirs = f.controller === 'opp';
      if (f.zone === 'graveyard' || e.zone_from === 'graveyard') {
        const gys = own ? [this.you.graveyard] : [this.you.graveyard].concat(this.table ? this.livingOpps().map(p => p.game.you.graveyard) : []);
        if (!gys.flat().some(o => o !== obj && (() => { try { return F.matches(this, Object.assign({}, any, { zone: null }), o, obj); } catch (_) { return false; } })())) return false;
        continue;
      }
      // "target spell" (Hullbreaker Horror's "return target spell you don't control"): a spell on the stack other than this
      // one; "you don't control" / an opponent's: someone else's. Which kinds of spell it may be is left to the pick itself.
      if (f.zone === 'stack' || ((f.types || []).length && f.types.every(t => /^(?:spell|instant|sorcery|creature|noncreature|artifact|enchantment|planeswalker)$/i.test(t)) && f.types.some(t => /^spell$/i.test(t)) && /\btarget\b[^.]*\bspell\b/i.test(String(e.text || f.text || '')))) {
        if (!this.table) continue;
        const notMine = theirs || /you don'?t control/i.test(String(e.text || f.text || ''));
        if (!this.table.stack.some(it => it.kind === 'spell' && it.obj && it.obj !== obj && it.obj.zone === 'stack' && !(notMine && it.g === this))) return false;
        continue;
      }
      if (f.zone && f.zone !== 'battlefield') continue;
      const pool = own ? this.bf : theirs ? this.foreignBf() : this.bf.concat(this.foreignBf());
      const ok = pool.some(o => { if (o2 && o2.notSelf && o === obj) return false; const h = o.home || this;      // notSelf: "another target …"
        // T116: protection from the spell's / source's quality stops it, its controller's own too (702.16b); one whose quality is not known: opponents'
        const TB = require('./table'), pq = obj && obj.def ? TB.protTexts(h, o).length > 0 : false;
        if (pq && TB.protectedFrom(h, o, obj)) return false;
        if (h.hasKw(o, 'shroud') || (h !== this && ((h.hasKw(o, 'hexproof') && !(this.table && this.table.hexOk(this, o))) || (h.hasKw(o, 'protection') && !pq)))) return false; try { return F.matches(this, any, o, obj); } catch (_) { return false; } });
      if (!ok) return false;
    }
    return true;
  }
  /**
   * T108: "You may cast this card from your graveyard by <costs> in addition to paying its other costs" (read/cost.js castSelf
   * extra, def.castSelfExtra): from our own graveyard only, and every extra cost payable now (601.2b, 119.4).
   */
  gyExtraOk(obj, given) {   // (T112: given = the parts of a permanent's grant, read/play_from_zone.js st.extra)
    const parts = given || (obj && obj.def.castSelfExtra);
    if (!parts || obj.zone !== 'graveyard' || obj.stolen) return false;
    let life = 0, discard = 0, exile = 0;
    for (const p of parts) {
      if (p.k === 'life') life += p.n;
      else if (p.k === 'discard') discard += p.n;
      else if (p.k === 'sac') { if (this.gyExtraSacCands(p, obj).length < p.n) return false; }
      else if (p.k === 'gy_exile') { exile += p.n; if (this.gyCostCands({ types: p.types }, obj).length < p.n) return false; }
      else if (p.k === 'counters') { if (!this.counterPay(obj, p.rc)) return false; }
      else { this.skip(obj.def.name, 'cast from the graveyard: cost not modelled: ' + p.k); return false; }
    }
    if (exile && this.you.graveyard.filter(o => o !== obj).length < exile) return false;
    if (life && (this.you.life < life || this.lifeFrozen() || (this.table && this.table.costBanWhy(this, 'life')))) return false;
    if (discard && this.you.hand.length < discard) return false;
    return true;
  }
  /** T108: what may be sacrificed for a gyextra "sacrificing an artifact or creature" part. */
  gyExtraSacCands(p, obj) {
    return this.bf.filter(o => o !== obj && o.zone === 'battlefield' && !o.phasedOut && RA.fits(this, F, p.f, o)
      && !(this.table && this.isCreature(o) && this.table.costBanWhy(this, 'sac')));
  }
  /** T108: pay the gyextra costs as the spell is cast (601.2h); the controller chooses (the person is asked by the twins). */
  payGyExtra(obj, given) {
    const d = obj.def;
    for (const p of given || d.castSelfExtra || []) {
      if (p.k === 'life') { this.loseLife(p.n, { pay: true }); this.note(`    ${d.name}: pays ${p.n} life to cast it from the graveyard`); }
      else if (p.k === 'discard') { const ds = (this.pilot.chooseDiscard(this, p.n, obj) || []).slice(0, p.n); for (const o of ds) this.discard(o); obj.discardedFor = ds; }
      else if (p.k === 'sac') { const cands = this.gyExtraSacCands(p, obj), ps = (this.pilot.chooseSacrifice(this, cands, p.n, obj) || []).filter(o => cands.includes(o)).slice(0, p.n); for (const o of cands) { if (ps.length >= p.n) break; if (!ps.includes(o)) ps.push(o); } for (const o of ps) { obj.sacrificedFor = o; this.sacrifice(o); } }
      else if (p.k === 'gy_exile') {
        const cands = this.gyCostCands({ types: p.types }, obj), picks = (this.pilot.chooseExileFromGraveyard(this, cands, p.n) || []).filter(o => cands.includes(o)).slice(0, p.n);
        for (const o of cands) { if (picks.length >= p.n) break; if (!picks.includes(o)) picks.push(o); }
        this.note(`    ${d.name}: exiles ${picks.map(o => o.def.name).join(', ')} from the graveyard to cast it`); for (const o of picks) this.move(o, 'exile'); obj.exiledFor = picks;
      }
      else if (p.k === 'counters') {
        const rc = this.counterPay(obj, p.rc); if (!rc) continue;
        const ok = k => rc.kinds ? rc.kinds.includes(k) : rc.kind === 'any' || k === rc.kind;
        let plan = (this.pilot.chooseCostCounters ? this.pilot.chooseCostCounters(this, rc, obj) : null) || [];
        plan = plan.filter(([o, k, m]) => rc.cands.includes(o) && o.zone === 'battlefield' && ok(k) && m > 0 && ((o.counters || {})[k] || 0) >= m);
        if (plan.reduce((s, q) => s + q[2], 0) !== rc.n) plan = RA.counterPlan(rc);
        for (const [o, k, m] of plan) { o.counters[k] -= m; this.note(`    removes ${m} ${k} counter${m === 1 ? '' : 's'} from ${o.def.name}`); }
        if (plan.length) this.dirty();
      }
    }
  }
  /** Graveyard cards that may pay "exile a creature card from your graveyard" (read/cost.js rd.types). */
  /** T135: what may pay one of an X cost line (read/cost.js cost_x): cards in hand, our graveyard's cards, our permanents. */
  costXCands(rd, obj) {
    if (rd.verb === 'discard') return this.you.hand.filter(o => o !== obj);
    if (rd.verb === 'exile_gy') return this.gyCostCands(rd, obj);
    const fits = o => o !== obj && o.zone === 'battlefield' && (!rd.types || rd.types.some(t => (t === 'creature' ? this.isCreature(o) : o.def.types.has(t)))) && (!rd.sub || F.hasSub(this, o, rd.sub));
    if (rd.verb === 'return') return this.bf.filter(fits);
    if (rd.verb === 'sacrifice') return this.bf.filter(o => fits(o) && !(this.table && this.isCreature(o) && this.table.costBanWhy(this, 'sac')));
    return [];
  }
  /** T135: X chosen as the spell is cast (601.2b: by its controller; the person is asked), then that many paid (601.2h). */
  payCostX(rd, obj, info) {
    const cands = this.costXCands(rd, obj), max = cands.length, name = obj.def.name;
    const dflt = rd.verb === 'exile_gy' ? max : Math.min(max, rd.verb === 'sacrifice' ? 1 : 2);
    // T326: X is the mana cost's, already chosen (Game#castable caps it at the cards there): exactly that many
    let n = rd.manaX ? +info.x || 0 : this.pilot.chooseSpellCostX ? +this.pilot.chooseSpellCostX(this, obj, rd.verb, max, dflt) : dflt;
    n = Math.max(0, Math.min(max, Number.isFinite(n) ? n : dflt));
    let picks = [];
    if (n && rd.verb === 'discard' && rd.random) { const h = cands.slice(); for (let j = 0; j < n; j++) picks.push(h.splice(Math.floor(this.rng() * h.length), 1)[0]); }
    else if (n && rd.verb === 'discard') picks = (this.pilot.chooseDiscard(this, n, obj, { only: o => cands.includes(o) }) || []);
    else if (n && rd.verb === 'exile_gy') picks = this.pilot.chooseExileFromGraveyard(this, cands, n) || [];
    else if (n && rd.verb === 'return') picks = (this.pilot.chooseReturnOwn ? this.pilot.chooseReturnOwn(this, cands, n, obj) : null) || [];
    else if (n && rd.verb === 'sacrifice') picks = this.pilot.chooseSacrifice(this, cands, n, obj) || [];
    picks = picks.filter((o, i) => cands.includes(o) && picks.indexOf(o) === i).slice(0, n);
    for (const o of cands) { if (picks.length >= n) break; if (!picks.includes(o)) picks.push(o); }
    const verb = { discard: rd.random ? 'discards at random' : 'discards', exile_gy: 'exiles from the graveyard', return: 'returns to hand', sacrifice: 'sacrifices' }[rd.verb];
    this.note(`    ${name}: ${verb} ${n} as its additional cost (X=${n})${picks.length ? ': ' + picks.map(o => o.def.name).join(', ') : ''}`);
    for (const o of picks) { if (rd.verb === 'discard') this.discard(o); else if (rd.verb === 'exile_gy') this.move(o, 'exile'); else if (rd.verb === 'return') this.move(o, 'hand'); else this.sacrifice(o); }
    if (rd.verb === 'sacrifice') obj.sacrificedFor = picks[picks.length - 1] || null;
    if (rd.verb === 'discard') obj.discardedFor = picks.slice();
    if (rd.verb === 'exile_gy') obj.exiledFor = picks.slice();
    if (rd.manaX) return;
    info.x = n; info.xChosen = true;
  }
  gyCostCands(rd, obj) { return this.you.graveyard.filter(o => o !== obj && (!rd.types || rd.types.some(t => o.def.types.has(t)))); }
  /** Permanents of ours that may pay "return a land you control to its owner's hand" (Deprive). */
  returnCostCands(rd, obj) { return this.bf.filter(o => o !== obj && o.zone === 'battlefield' && (!rd.types || rd.types.some(t => (t === 'creature' ? this.isCreature(o) : o.def.types.has(t))))); }
  /** Can one simple additional cost (sacrifice, discard, pay life, tap) be paid for `obj`? */
  addlPayable(ac, obj) {
    const n = ac.n || 1;
    if (ac.kind === 'sacrifice') return F.select(this, ac.what || {}, obj).filter(o => o !== obj && !(this.table && this.isCreature(o) && this.table.costBanWhy(this, 'sac'))).length >= n;   // P54b: Angel of Jubilation
    if (ac.kind === 'discard') return this.you.hand.filter(o => o !== obj).length >= n;
    if (ac.kind === 'pay_life') return this.you.life > n && !this.lifeFrozen() && !(this.table && this.table.costBanWhy(this, 'life'));
    if (ac.kind === 'tap_untapped') return this.tapCostPicks(ac, obj).length >= n;
    if (ac.kind === 'pay_mana') return true;          // planned with the spell's own mana (castable: lifeOr)
    return false;
  }
  /** Of costs joined by "or", the one that costs least: a token or a cheap creature to sacrifice, a spare land to discard. */
  addlCheapest(list, obj) {
    const lands = this.bf.filter(o => o.def.isLand).length;
    const price = ac => {
      if (ac.kind === 'sacrifice') return Math.min(...F.select(this, ac.what || {}, obj).filter(o => o !== obj).map(o => (o.isToken ? 0 : o.isCommander ? 50 : (o.def.mv || 0) + 1)));
      if (ac.kind === 'discard') return Math.min(...this.you.hand.filter(o => o !== obj).map(o => (o.def.isLand ? (lands >= 5 ? 0 : 4) : (o.def.mv || 0) + 1)));
      if (ac.kind === 'pay_life') return (ac.n || 1) / 2;
      if (ac.kind === 'pay_mana') { const c = parseCost(ac.mana); return c.generic + c.pips.length; }
      return 1;
    };
    return list.slice().sort((a, b) => price(a) - price(b))[0] || null;
  }
  /** Untapped permanents that can be tapped for "As an additional cost, tap an untapped Vampire you control". */
  tapCostPicks(ac, obj) {
    const what = Object.assign({}, ac.what || {}, { tapped: undefined });
    return F.select(this, what, obj).filter(o => o !== obj && !o.tapped && o.zone === 'battlefield' && !this.sources().some(s => s.obj === o))
      .sort((a, b) => (this.isCreature(a) ? this.chars(a).power : 0) - (this.isCreature(b) ? this.chars(b).power : 0));
  }
  cast(obj, info, opts) {
    if (info.mode === 'faceup') return this.payFaceUp(info.opt);          // turning a face-down permanent up is not a spell
    // T39: the person chooses what to sacrifice for a sac_any line (read/cost.js); the cost and payment are figured again
    if (this.isHuman && obj.sacAny && this.pilot.chooseSacAny) {
      const cands = this.sacAnyCands(obj) || [], max = obj.sacAny.length;
      const exH = (obj.def.additional || []).some(x => RC.additional(x, obj.def).exileHand);   // T187: exile from hand (the March cycle)
      const tpA = (obj.def.additional || []).some(x => RC.additional(x, obj.def).tapAny);   // T214: tap any number (Explosive Singularity)
      const picks = max ? ((exH && this.pilot.chooseExileHandAny ? this.pilot.chooseExileHandAny(this, cands, obj) : tpA && this.pilot.chooseTapAny ? this.pilot.chooseTapAny(this, cands, obj) : this.pilot.chooseSacAny(this, cands, obj)) || []).filter(o => cands.includes(o)).slice(0, max) : [];
      obj.sacAny = picks; obj.sacAnyFixed = true;
      let again = null; try { again = this.castable(obj, info.mode); } finally { obj.sacAnyFixed = false; }
      if (!again) { this.note(`    ${obj.def.name}: not enough sacrificed to pay for it`); obj.sacAny = null; return; }
      info = Object.assign({}, info, { plan: again.plan, cost: again.cost });
      obj.sacAny = picks;
    }
    if (info.fullCost) obj.targetIf = null;   // paid in full: any target (spellCost targetIf)
    this.noteFlashCast(obj);
    // T183: another player's graveyard card cast with a permission to cast from any graveyard (Game#castFromOptions anyGy): held
    // on its owner's side with a stand-in in this player's exile (Game#borrow), cast from the graveyard
    let foreignGy = false;
    if (obj.home && obj.home !== this && obj.zone === 'graveyard' && obj.home.you.graveyard.includes(obj)) {
      const h = obj.home, p = this.borrow(h, obj, 'quiet'); if (!p) return;
      this.note(`    ${obj.def.name} from ${h.name}'s graveyard`); obj = p; foreignGy = true;
    }
    const castFrom = foreignGy ? 'graveyard' : obj.zone;   // hand, graveyard, library, exile, command — "whenever you cast a spell from your graveyard" cares
    if (info.mode === 'granted' && info.grant && info.grant.cost.energy) { const pc = this.you.pcounters = this.you.pcounters || {}; pc.energy = Math.max(0, (pc.energy || 0) - info.grant.cost.energy); }   // T326 (Nissa, Worldsoul Speaker)
    if (info.mode === 'granted' && info.grant) { if (info.grant.once) info.grant.src.grantKey = this.turnKey; this.note(`    ${info.grant.src.def.name}: ${obj.def.name} cast for ${info.grant.cost.life ? info.grant.cost.life + ' life' : info.grant.cost.raw || 'its other cost'} rather than its mana cost`); }
    const realName = obj.def.name;
    if (info.mode === 'facedown') this.putFaceDown(obj, info.morph);
    if (castFrom === 'hand' && (info.mode === 'hand' || info.mode == null) && info.cost.generic + info.cost.pips.length === 0 && obj.def.mv > 0 && this.monolithKey !== this.turnKey && isColourless(obj.def) && this.bf.some(o => monolith(o.def))) { this.monolithKey = this.turnKey; this.note(`    Darksteel Monolith: ${obj.def.name} for {0}`); }
    else if (((castFrom === 'hand' || castFrom === 'command') && ['hand', 'command', null, undefined].includes(info.mode)) || (castFrom === 'exile' && info.mode === 'exile' && info.cost.generic + info.cost.pips.length === 0)) { const fo = this.freeOnceSrc(obj); if (fo) { fo.freeOnceKey = this.turnKey; this.note(`    ${fo.def.name}: ${obj.def.name} for {0} rather than its mana cost`); } }
    if (info.mode === 'foretell_exile') {
      this.pay(info.plan);
      this.note(`foretell ${obj.def.name} (exiled face down for {${info.cost.generic}})`);
      this.move(obj, 'exile'); obj.foretold = this.turnKey; this.foretellKey = this.turnKey;
      this.emit('exiled_from_hand', { obj }); this.emit('foretold', { obj });
      this.flush();
      return;
    }
    if (info.mode === 'plot_exile') {
      this.pay(info.plan);
      this.note(`plot ${obj.def.name} (pays ${obj.def.plot} and exiles it face up from hand)`);
      this.move(obj, 'exile');
      this.emit('exiled_from_hand', { obj });
      if (obj.zone === 'exile') this.plot(obj, 'plot');
      this.flush();
      return;
    }
    // Suspend: pay the suspend cost and exile it with time counters; it is cast for free when the last one comes off.
    if (info.mode === 'suspend') {
      // N from read/keyword.js (def.rdKw.suspend.param); an unread "Suspend X" is not suspended
      const kr = obj.def.rdKw && obj.def.rdKw.suspend, n = kr && kr.param;
      if (!n) { this.skip(obj.def.name, 'suspend: ' + ((kr && kr.unread) || 'no time counters read')); return; }
      this.pay(info.plan);
      this.note(`suspend ${obj.def.name} (${n} time counters)`);
      this.move(obj, 'exile'); obj.counters = Object.assign({}, obj.counters, { time: n });
      this.flush();
      return;
    }
    if (info.mode === 'back' && obj.def.backDef) { obj.frontDef = obj.def; obj.def = obj.def.backDef; }
    // Bestow: an Aura spell. Prototype: the prototyped card. Disturb: cast transformed, its back face up.
    else if (info.mode === 'bestow' && obj.def.bestowDef) obj.def = obj.def.bestowDef;
    else if (info.mode === 'prototype' && obj.def.protoDef) obj.def = obj.def.protoDef;
    else if (info.mode === 'disturb' && obj.def.backDef) { obj.frontDef = obj.def; obj.def = obj.def.backDef; }
    else if (info.transformed && obj.def.backDef) { obj.frontDef = obj.def; obj.def = obj.def.backDef; }   // T106: a defeated Siege cast transformed (310.11b)
    else if (info.mode === 'fuse' && obj.def.fuseDef) obj.def = obj.def.fuseDef;          // both halves as one spell (702.102)
    else if (info.mode === 'awaken' && obj.def.awakenDef) obj.def = obj.def.awakenDef;    // the awaken clause is part of the spell (702.113)
    // Splice (702.47b): the spliced cards are revealed and stay in hand; their rules text is added to the spell after its
    // own (a fresh copy of each, so its targets are chosen on their own), for as long as the spell is on the stack.
    obj.splicedWith = null;
    if (info.splice && info.splice.length) {
      const sp = [...new Set(info.splice)].filter(o => o !== obj && o.zone === 'hand' && this.you.hand.includes(o) && o.def.splice);
      if (sp.length) { obj.def = splicedDef(obj.def, sp.map(o => o.def)); obj.splicedWith = sp; }
    }
    const d = obj.def;
    // "pay 5 life or pay {2}": which one, before the mana is paid (castable planned both ways)
    let addlPick = null;
    { const grp = addlGroups(d).find(gr => gr.some(ac => ac.kind === 'pay_mana'));
      if (grp && info.mode !== 'free') {
        const ok = grp.filter(ac => (ac.kind === 'pay_mana' ? !!info.lifeOr : this.addlPayable(ac, obj)));
        const dflt = this.addlCheapest(ok, obj);
        addlPick = ok.length > 1 && this.pilot.chooseAdditionalCost ? this.pilot.chooseAdditionalCost(this, obj, ok, dflt) || dflt : dflt || grp.find(ac => ac.kind === 'pay_mana');
        if (addlPick && addlPick.kind === 'pay_mana' && info.lifeOr) info = Object.assign({}, info, { cost: info.lifeOr.cost, plan: info.lifeOr.plan });
        if (addlPick) this.note(`    ${d.name}: pays ${addlPick.kind === 'pay_mana' ? addlPick.mana : addlPick.kind === 'pay_life' ? addlPick.n + ' life' : String(addlPick.alt || addlPick.kind).replace(/_/g, ' ')} as its additional cost`);
      } else if (grp) {                                     // T27: cast without paying its mana cost: the additional cost is still paid (601.2f), a way that is not mana
        const ok = grp.filter(ac => ac.kind !== 'pay_mana' && this.addlPayable(ac, obj)), dflt = this.addlCheapest(ok, obj);
        addlPick = ok.length > 1 && this.pilot.chooseAdditionalCost ? this.pilot.chooseAdditionalCost(this, obj, ok, dflt) || dflt : dflt;
        if (!addlPick) this.skip(d.name, 'additional cost with a mana way, cast without paying its mana cost: the mana way not paid');
      } }
    let pre = null;
    const exileEffect = this.table && effects.creatureExileEffect(d);
    if (exileEffect) {
      pre = { src: obj, x: info.x, spell: true, want: opts?.target || null, aim: opts?.aim || null };
      this.wantTarget = pre.want;
      try { for (const rec of d.statics) effects.announce(this, rec.a.effects, pre); }
      finally { this.wantTarget = null; }
      const n = exileEffect.n?.kind === 'x' ? info.x || 0 : 1;
      const targets = pre.picked.get(exileEffect) || [];
      if (targets.length !== n || new Set(targets).size !== n) return false;
    }
    // T342: a mana ability whose mana sets off a trigger as it is spent (Sunken Palace), activated first if the pilot wants it
    if (info.mode !== 'free' && info.plan && info.cost && !obj.castCopy) info = this.spentRiderFirst(obj, info, 'cast', obj);
    const spent = info.cost.generic + info.cost.pips.length;
    // Which permanents' mana paid for it ("when that mana is spent to cast…", "if mana from a Treasure was spent").
    { const byId = new Map(this.sources().map(s => [s.id, s.obj])); obj.paidWith = info.plan.tap.map(id => byId.get(id)).filter(Boolean);
      // T185: how many units of mana from Treasures paid for it ("for each mana from a Treasure spent to cast them", Kalain)
      const isT = o => !!(o && o.def && (o.def.subLc || []).includes('treasure'));
      obj.treasureMana = ((info.plan && info.plan.spentUnits) || []).filter(x => isT(x.src != null ? byId.get(x.src) : x.u && x.u.from)).length; }
    // A rider on the mana itself: "If that mana is spent on a creature spell, it gains haste" (read/add_mana.js ability().grant).
    obj.manaKw = null;
    // T122: the rider comes with the mana that carries it (the unit's grant: a source's mana ability, or floating mana tapped
    // from it ahead), not with every ability of a permanent that paid (Cavern of Souls' {C} makes nothing uncounterable)
    const grants = new Map();
    for (const x of (info.plan && info.plan.spentUnits) || []) if (x.grant && !grants.has(x.grant)) { const from = x.src != null ? this.bf.find(o => o.id === x.src) : x.u && x.u.from; grants.set(x.grant, from && from.def ? from.def.name : 'its'); }
    obj.cmdCounterMana = null;
    // T241: "If that mana is spent on a (multicolored) creature spell, that creature enters with an additional +1/+1 counter" (Guildmages'
    // Forum, Biophagus): each unit spent on it is its own rider; the counters join what it enters with (castCounters, 122.6)
    { let n = 0, nm = null; for (const x of (info.plan && info.plan.spentUnits) || []) { const gr = x.grant; if (!gr || gr.kw !== 'enter_counter' || obj.castCopy || !obj.def.types.has('creature') || (gr.multi && this.colorCount(obj) < 2)) continue; n++; if (!nm) { const from = x.src != null ? this.bf.find(o => o.id === x.src) : x.u && x.u.from; nm = from && from.def ? from.def.name : 'its'; } }
      if (n) { const c = Object.assign({}, obj.castCounters && obj.castCounters.key === this.turnKey ? obj.castCounters.c : null); c['+1/+1'] = (c['+1/+1'] || 0) + n; obj.castCounters = { key: this.turnKey, c, src: nm + "'s mana" }; } }
    for (const [gr, nm] of grants) { const src = { def: { name: nm } }; if (gr && gr.kw === 'enter_counter') continue; if (gr && gr.commander) { if (gr.kw === 'cmd_counters' && obj.isCommander && !obj.castCopy) obj.cmdCounterMana = { counter: gr.counter, src: nm }; continue; } if (gr && (gr.any || obj.def.types.has(gr.on) || (gr.on2 && obj.def.types.has(gr.on2))) && (!gr.sub || (obj.def.subLc || []).includes(gr.sub))) { if (gr.kw === 'uncounterable') { obj.uncounterable = true; this.note(`    ${obj.def.name} can't be countered (${src.def.name}'s mana)`); } else (obj.manaKw = obj.manaKw || []).push(gr.kw); } }   // T23 two types / uncounterable; T25 a subtype
    obj.spentAs = info.mode === 'free' && !obj.paidAs ? [] : this.settleSpent(obj, info.plan, info.cost);     // "if {G} was spent to cast this spell" (filter.js)
    obj.phyLife = info.mode === 'free' && !obj.paidAs ? 0 : ((info.cost && info.cost.phy) || []).length;   // Phyrexian symbols paid with life (compleated, 702.150a)
    this.notePlayFrom(castFrom, true);
    obj.castFrom = castFrom; obj.castMode = info.mode || 'hand'; obj.gainedKws = null; obj.gainedKwN = null;   // (T24: what a cast trigger gave the last cast: effects spellGains)
    if ((info.mode === 'warp' || info.liveMode === 'warp') && !obj.castCopy) { if (this.table) this.table.warped = this.table.turnId(); else this.warped = this.turnKey; }   // P53c void: a spell was warped this turn
    obj.castInMain = (!this.table || this.table.active === this) && /^main/.test(this.phase || '');   // addendum (filter.js)
    obj.altPaid = info.liveMode === 'alt' && info.altCost && !obj.castCopy ? info.altCost.toLowerCase() : null;   // T174: "If the {1}{B} cost was paid" (filter.js alt_paid)
    this.exercise(d);
    if (info.mode === 'mutate') { const hs = this.mutateHosts(obj); obj.mutateOnto = hs.length ? this.pilot.chooseMutateHost(this, hs, obj) || hs[0] : null; if (obj.mutateOnto) this.note(`    mutating onto ${obj.mutateOnto.def.name}`); }   // K6b: the target is the controller's choice (702.140a)
    // A cost paid in place of the mana cost that is not mana (the AI's: pilot.js pitchCast; the person's is paid by the
    // live driver before this): each part is paid now, as the spell is cast.
    for (const { part, objs } of info.substPay || []) for (const o of objs) {
      if (part.kind === 'opp_gain') { if (o && o.game && !o.game.eliminated) { this.note(`${o.game.name} gains ${part.life} life instead of a mana cost being paid`); o.game.gainLife(part.life); } continue; }   // T29 (Invigorate)
      if (part.kind === 'sacrifice' && o.zone === 'battlefield') { this.note(`sacrifice ${o.def.name} instead of paying a mana cost`); this.sacrifice(o); }
      else if (part.kind === 'exile' && o.zone === 'hand') { this.note(`exile ${o.def.name} from hand instead of paying a mana cost`); this.move(o, 'exile'); }
      else if (part.kind === 'return' && o.zone === 'battlefield') { this.note(`return ${o.def.name} to hand instead of paying a mana cost`); this.move(o, 'hand'); }
      else if (part.kind === 'discard' && o.zone === 'hand') { this.note(`discard ${o.def.name} instead of paying a mana cost`); this.discard(o); }
      else if (part.kind === 'tap' && o.zone === 'battlefield') { o.tapped = true; this.dirty(); if (this.tappedNow) this.tappedNow([o]); this.note(`tap ${o.def.name} instead of paying a mana cost`); }
    }
    this.pay(info.plan);
    obj.paidAbil = info.plan.paidAbil || [];   // T342 (read/trigger_cast_spell.js spentText)
    if (info.cost.life) this.loseLife(info.cost.life, { pay: true });
    // Harmonize (702.180b): the creature chosen is tapped as the total cost is paid. Harmonize and flashback (702.34a): if
    // that cost was paid, the card is exiled instead of going anywhere else any time it would leave the stack (Game#move).
    obj.stackExile = info.mode === 'harmonize' || info.mode === 'flashback' || info.mode === 'beam me up';   // beam me up: "Then exile this spell" (POOLA)
    if (RETURN_ALT.has(info.mode) && !obj.isCopy) { const rr = RKW.kw(d, info.mode); if (rr && rr.parts) this.payOptParts({ parts: rr.parts }, obj, 1, `${d.name} (${info.mode})`); }
    if (info.mode === 'harmonize' && info.harmonizeTap) {
      const t = info.harmonizeTap;
      if (t.zone === 'battlefield' && this.bf.includes(t) && !t.tapped) { t.tapped = true; this.dirty(); this.note(`    ${obj.def.name} (harmonize): taps ${t.def.name}, {${info.harmonizeCut || 0}} less`); this.tappedNow([t]); }
    }
    // Optional costs (K2): the parts other than mana, paid with the rest of the cost (601.2h).
    obj.buyback = !!info.buyback; obj.entwined = !!info.entwine; obj.replicated = info.replicate || 0;
    // Bargain: the permanent chosen with the cost (castable / the person's castIntent), else the pilot's pick now.
    obj.bargained = false; obj.addPaid = false;
    if (info.bargain && d.opt && d.opt.bargain) {
      const pick = info.bargainPick && info.bargainPick.zone === 'battlefield' && this.bf.includes(info.bargainPick) ? info.bargainPick : null;
      if (pick) { this.note(`    ${d.name} (bargain): sacrifices ${pick.def.name}`); this.sacrifice(pick); obj.bargained = true; }
      else if (this.optPartsOk(d.opt.bargain, obj)) { this.payOptParts(d.opt.bargain, obj, 1, `${d.name} (bargain)`); obj.bargained = true; }
    }
    if (info.buyback && d.opt && d.opt.buyback) this.payOptParts(d.opt.buyback, obj, 1, `${d.name} (buyback)`);
    { const ap = (info.mode === 'flashback' || info.mode === 'madness') && d.keywords.has(info.mode) && d.alternative.some(a => a.name === info.mode) ? RKW.altCost(d, info.mode) : K2_ALT.has(info.mode) && !obj.isCopy ? RKW.k2Cost(obj.frontDef || d, info.mode) : null; if (ap && ap.parts.length) this.payOptParts({ parts: ap.parts }, obj, 1, `${d.name} (${info.mode})`); }   // P50
    if (info.entwine && d.opt && d.opt.entwine) this.payOptParts(d.opt.entwine, obj, 1, `${d.name} (entwine)`);
    obj.escalated = info.escalate || 0;
    if (info.escalate && d.opt && d.opt.escalate) this.payOptParts(d.opt.escalate, obj, info.escalate, `${d.name} (escalate)`);
    if (info.replicate) { const rp = this.replicateSpec(obj); if (rp) this.payOptParts(rp, obj, info.replicate, `${d.name} (replicate)`); }
    { const os = info.offspring && this.optSpec(obj, 'offspring'); if (os) this.payOptParts(os, obj, 1, `${d.name} (offspring)`); }
    if (info.squad && d.opt && d.opt.squad) this.payOptParts(d.opt.squad, obj, info.squad, `${d.name} (squad)`);
    for (const o of obj.splicedWith || []) { this.note(`    reveals ${o.def.name} from hand and splices it onto ${d.name} (${o.def.splice.cost.text}); it stays in hand`); this.payOptParts(o.def.splice.cost, obj, 1, `${o.def.name} (splice)`); }
    // Casualty (702.153a): the creature is sacrificed as a cost (its power checked now: power N or greater).
    obj.casualtyPaid = false; obj.casualtyX = 0; obj.sacCopies = 0;
    // Conspire (702.78a, K8b): the two creatures are tapped as the cost is paid
    obj.conspired = 0;
    if (info.conspire && this.hasConspire(obj, d)) {
      const tp = info.conspire.filter(o => o.zone === 'battlefield' && !o.tapped && this.isCreature(o));
      if (tp.length === 2) { for (const o of tp) o.tapped = true; this.dirty(); this.tappedNow(tp); obj.conspired = (RKW.kw(d, 'conspire') || {}).n || 1; this.note(`    conspire: taps ${tp.map(o => o.def.name).join(' and ')}`); }
    }
    const casu = info.casualty ? this.casualtyOf(obj, d) : null;
    if (info.casualty && casu) {
      const c = info.casualty, pw = c.zone === 'battlefield' && (c.home || this) === this && this.isCreature(c) ? this.chars(c).power : -1;
      if (pw >= (casu.n === 'X' ? 0 : casu.n)) {
        this.note(`    casualty ${casu.n === 'X' ? 'X (X=' + pw + ')' : casu.n}: sacrifices ${c.def.name} (power ${pw})`);
        this.sacrifice(c); obj.casualtyPaid = true; obj.casualtyX = pw;
      }
    }
    if (info.mode === 'escape') {   // exile N other cards from the graveyard; the permanent "escaped" (Uro)
      const n = escapeExile(d) != null ? escapeExile(d) : ((info.escapeGrant || this.escapeGrant(obj) || {}).n || 0), cands = this.you.graveyard.filter(o => o !== obj);
      const picks = (this.pilot.chooseExileFromGraveyard(this, cands, n) || []).filter(o => cands.includes(o)).slice(0, n);
      for (const o of cands) { if (picks.length >= n) break; if (!picks.includes(o)) picks.push(o); }
      this.note(`    escape: exiles ${picks.map(o => o.def.name).join(', ')}`);
      for (const o of picks) this.move(o, 'exile');
      obj.escaped = true;
    }
    // Delve (702.66a): the cards castable (or the person) chose; Soulflayer-style "exiled with its delve" reads obj.delved
    if (info.delve) {
      const picks = (info.delvePicks || this.you.graveyard.filter(o => o !== obj).sort((a, b) => (a.def.isCreature ? 1 : 0) - (b.def.isCreature ? 1 : 0))).filter(o => o.zone === 'graveyard' && o !== obj).slice(0, info.delve);
      if (picks.length < info.delve) this.skip(d.name, 'delve: fewer cards in the graveyard than chosen');
      obj.delved = picks.slice();
      for (const o of picks) this.move(o, 'exile');
    } else obj.delved = null;
    if (info.convoke && info.convoke.length) { for (const o of info.convoke) o.tapped = true; this.dirty(); this.tappedNow(info.convoke); }
    // "each creature that convoked this spell" (Lethal Scheme): convoke's creatures, not improvise's artifacts (702.126a)
    { const cv = (info.convoke || []).filter(o => !(info.improvised || []).includes(o)); obj.convokedWith = cv.length ? cv : null; }
    this.castNames.add(d.name);
    // T101: "the greatest power among creatures you controlled as you cast this spell" (Lifestream's Blessing): the creatures'
    // values as the spell is cast (read/amount.js among 'castCreatures', filter.js quantity), not as it resolves
    obj.castCreatures = /\bcreatures you controlled as you cast this spell\b/i.test(d.text || '') ? this.bf.filter(o => o !== obj && this.isCreature(o)).map(o => { const ch = this.chars(o); return { power: ch.power, toughness: ch.toughness, mv: o.def.mv || 0 }; }) : null;
    // Gift: "You may promise an opponent a gift as you cast this spell" — the pilot (or the person) decides here.
    obj.gift = false;
    { const gi = (d.additional || []).find(ac => /^gift\b/i.test(ac.text || ''));
      obj.giftTo = null;
      if (gi && this.table && this.livingOpps().length) {
        obj.gift = !!(this.pilot.chooseGift && this.pilot.chooseGift(this, obj, opts || {}));
        // 702.174a: the additional cost is choosing an opponent
        if (obj.gift) { const opps = this.livingOpps(); obj.giftTo = opps.length > 1 && this.pilot.chooseGiftOpp ? this.pilot.chooseGiftOpp(this, opps, obj) || opps[0] : opps[0]; this.note(`    ${d.name}: promises ${obj.giftTo.game ? obj.giftTo.game.name : 'an opponent'} a gift`); }
      } }
    for (const grp of addlGroups(d)) {
      let ac = grp[0];
      if (grp.some(x => x.kind === 'pay_mana')) {
        if (!addlPick || addlPick.kind === 'pay_mana' || !grp.includes(addlPick)) continue;
        if (addlPick.kind === 'pay_life' && !addlPick.alt) { this.loseLife(addlPick.n, { pay: true }); continue; }
        ac = addlPick;                                    // T27: "sacrifice a creature or pay {4}": the way that is not mana, paid below
      } else if (grp.length > 1) {
        const ok = grp.filter(x => this.addlPayable(x, obj));
        const dflt = this.addlCheapest(ok, obj);
        ac = ok.length > 1 && this.pilot.chooseAdditionalCost ? this.pilot.chooseAdditionalCost(this, obj, ok, dflt) || dflt : dflt;
        if (!ac) continue;
        this.note(`    ${d.name}: pays ${String(ac.kind).replace(/_/g, ' ')} as its additional cost`);
      }
      const ard = RC.additional(ac, d);
      if (ard.kind === 'sac_any' && ard.exileHand) { const ps = (obj.sacAny || []).filter(o => o.zone === 'hand' && this.you.hand.includes(o)); for (const o of ps) this.move(o, 'exile'); if (ps.length) this.note(`    ${d.name}: exiles ${ps.map(o => o.def.name).join(', ')} from hand as its additional cost`); continue; }   // T187
      if (ard.kind === 'sac_any' && ard.tapAny) { const ps = (obj.sacAny || []).filter(o => o.zone === 'battlefield' && !o.tapped); for (const o of ps) o.tapped = true; if (ps.length) { this.dirty(); this.tappedNow(ps); this.note(`    ${d.name}: taps ${ps.map(o => o.def.name).join(', ')} as its additional cost`); } continue; }   // T214
      if (ard.kind === 'sac_any') { const ps = (obj.sacAny || []).filter(o => o.zone === 'battlefield'); for (const o of ps) this.sacrifice(o); if (ard.copyEach) obj.sacCopies = ps.filter(o => o.zone !== 'battlefield').length; if (ps.length) this.note(`    ${d.name}: sacrifices ${ps.length} as its additional cost`); continue; }   // T39
      // T246: an optional keyword-action cost (read/cost.js 'opt_kw'): done now if the controller wants and can (601.2b/h)
      if (ard.kind === 'opt_kw') {
        const KA = require('./kwaction'), want = this.pilot.wantsOptional ? this.pilot.wantsOptional(this, obj, 'opt_kw', ard, 1) : 0;
        if (ard.act === 'blight') { const cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && this.isCreature(o)); if (want && cands.length) { this.payBlight(obj, { n: ard.n, cands }); obj.addPaid = true; } }
        else if (want && KA.can(this, { act: 'evidence', n: ard.n }, obj) && KA.perform(this, { act: 'evidence', n: ard.n }, obj)) obj.addPaid = true;
        continue;
      }
      if (ard.pay === 'none') continue;
      const n = ard.half ? addlHalf(this, ard, obj) : ard.n || ac.n || 1;
      if (ard.pay === 'exile_gy') { const cands = this.gyCostCands(ard, obj), picks = (this.pilot.chooseExileFromGraveyard(this, cands, n) || []).filter(o => cands.includes(o)).slice(0, n); for (const o of cands) { if (picks.length >= n) break; if (!picks.includes(o)) picks.push(o); } this.note(`    ${d.name}: exiles ${picks.map(o => o.def.name).join(', ')} from the graveyard as its additional cost`); for (const o of picks) this.move(o, 'exile'); obj.exiledFor = picks; continue; }
      if (ard.pay === 'return_hand') { const cands = this.returnCostCands(ard, obj), pick = cands.length > 1 && this.pilot.chooseReturnLand ? this.pilot.chooseReturnLand(this, cands, obj) : cands[0]; if (pick) { this.note(`    ${d.name}: returns ${pick.def.name} to hand as its additional cost`); this.move(pick, 'hand'); } continue; }
      if (ard.pay === 'sacrifice') for (const o of this.pilot.chooseSacrifice(this, F.select(this, ac.what || {}, obj).filter(o => o !== obj), n)) { obj.sacrificedFor = o; this.sacrifice(o); }
      else if (ard.pay === 'discard' && ard.random) { obj.discardedFor = []; const h = this.you.hand.filter(o => o !== obj); for (let j = 0; j < n && h.length; j++) { const o = h.splice(Math.floor(this.rng() * h.length), 1)[0]; this.note(`    ${d.name}: discards ${o.def.name} at random as its additional cost`); this.discard(o); obj.discardedFor.push(o); } }   // T135
      else if (ard.pay === 'discard') { obj.discardedFor = []; for (const o of this.pilot.chooseDiscard(this, n, obj, ard.only ? { only: o => addlDiscardOk(ard, o) } : undefined)) { this.discard(o); obj.discardedFor.push(o); } }
      else if (ard.pay === 'cost_x') this.payCostX(ard, obj, info);
      else if (ard.pay === 'pay_life') { if (ac.n != null) this.loseLife(n, { pay: true }); }   // "pay X life" (n null): paid as X below
      else if (ard.pay === 'tap_untapped') { const tp = this.tapCostPicks(ac, obj).slice(0, n); for (const o of tp) o.tapped = true; this.dirty(); this.tappedNow(tp); }
      else if (ard.pay === 'reveal') {
        const rc = revealCost(ac), shown = this.you.hand.filter(o => o !== obj && rc.ok(o)).sort((a, b) => (b.def.basePower || 0) - (a.def.basePower || 0))[0];
        if (shown) { obj.revealed = shown; this.note(`    reveals ${shown.def.name}`); }
      }
      else if (ard.pay === 'behold') {
        const bc = beholdCost(ac), pick = this.beholdPick(bc, obj, true);
        if (pick) { this.note(`    beholds ${pick.def.name}${bc.exile ? ' and exiles it' : ''}`); if (bc.exile) { this.move(pick, 'exile'); obj.beheld = pick; } else obj.revealed = pick; }
      }
    }
    obj.spreePicks = info.spree ? info.spree.picks : null;
    obj.striveTargets = striveCost(d) ? 1 + (info.strive || 0) : null;
    if (info.mode === 'retrace') { const land = this.pilot.chooseDiscard(this, 1, obj, { only: o => o.def.isLand }); for (const o of land) this.discard(o); }
    if (info.mode === 'jumpstart') { for (const o of this.pilot.chooseDiscard(this, 1, obj)) this.discard(o); info.exileAfter = true; }
    if (info.mode === 'gyextra') this.payGyExtra(obj);   // T108
    // T112: a permanent's grant "you may cast a <kind> spell from your graveyard by <costs> in addition …" (Game#castFromOptions
    // marks the card as it is chosen; the costs are paid here, after the mana, 601.2g-h)
    { const px = obj.gyExtraGrant; obj.gyExtraGrant = null; if (px && castFrom === 'graveyard') { if (this.gyExtraOk(obj, px.parts)) { this.note(`    ${px.src.def.name}: casting ${d.name} from the graveyard`); this.payGyExtra(obj, px.parts); } else this.skip(px.src.def.name, 'cast from the graveyard: the extra costs could not be paid as ' + d.name + ' was cast'); } }
    if (info.mode === 'command' || (COMMAND_MODES.has(info.mode) && castFrom === 'command')) { this.you.commanderCasts++; obj.cmdCasts = (obj.cmdCasts || 0) + 1; if (this.stats.commanderTurn == null) this.stats.commanderTurn = this.turn; }
    // T183: Opal Palace's mana paid for your commander (read/add_mana.js grant 'cmd_counters'): it enters with that many more counters
    if (obj.cmdCounterMana) { const cm = obj.cmdCounterMana; obj.cmdCounterMana = null; const n = this.commander2 ? obj.cmdCasts || 0 : this.you.commanderCasts; if (n > 0) { const c = Object.assign({}, obj.castCounters && obj.castCounters.key === this.turnKey ? obj.castCounters.c : null); c[cm.counter] = (c[cm.counter] || 0) + n; obj.castCounters = { key: this.turnKey, c, src: cm.src }; } }
    obj.kicked = info.kicks || 0; obj.squadPaid = d.opt && d.opt.squad ? info.squad || 0 : 0; obj.offspringPaid = !!(info.offspring && this.optSpec(obj, 'offspring')); obj.castFromHand = castFrom === 'hand'; obj.xPaid = info.kickX || info.x || 0; if (castFrom === 'exile') obj.exileCasts = (obj.exileCasts || 0) + 1;   // ("until this card is cast from exile": effects.js mana_target)
    if (info.mode === 'facedown') this.note(`cast ${realName} face down (${info.morph}) for ${spent}`); else
    // effect coverage: "Kicker {G} (You may pay an additional {G} as you cast this spell.)" — that line is done here, when the kicker is paid
    if (COV.COV.on && info.kicks > 0) for (const rec of d.statics) if (/^kicker\b/i.test(String(rec.a.text || '').trim())) for (const e of rec.a.effects || []) if (e.op === 'cost_increase') COV.paid(e, this);
    this.note(`cast ${d.name}${info.x ? ' (X=' + info.x + ')' : ''}${info.kicks ? ' (kicked ' + info.kicks + '×)' : ''}${info.buyback ? ' with buyback (' + d.opt.buyback.text + ')' : ''}${info.entwine ? ' entwined (' + d.opt.entwine.text + ': all modes)' : ''}${info.replicate ? ' paying its replicate cost ' + info.replicate + '×' : ''}${obj.offspringPaid ? ' paying its offspring cost' : ''}${obj.squadPaid ? ' paying its squad cost ' + obj.squadPaid + '×' : ''}${obj.splicedWith ? ' with ' + obj.splicedWith.map(o => o.def.name).join(' and ') + ' spliced onto it' : ''}${obj.casualtyPaid ? ' (casualty paid)' : ''}${info.mode === 'fuse' ? ' fused (both halves)' : info.mode === 'awaken' ? ' for its awaken cost' : info.mode === 'free' ? (obj.paidAs ? '' : ' without paying its mana cost') : info.mode === 'overload' ? ' with overload' : info.mode === 'bestow' ? ' for its bestow cost (an Aura spell)' : info.mode === 'prototype' ? ' prototyped (' + d.basePower + '/' + d.baseToughness + ')' : info.mode === 'disturb' ? ' with disturb, from the graveyard (transformed)' : info.mode === 'gyextra' ? ' from the graveyard (paying its extra costs)' : info.mode !== 'hand' && info.mode !== 'back' ? ' from ' + info.mode : ''} for ${spent}`);
    this.turnCasts++; this.turnMana += spent; this.you.spellsThisTurn++; this.you.spellsThisGame = (this.you.spellsThisGame || 0) + 1;   // (T225: "the first spell you've cast this game", Once Upon a Time)
    if (d.isCreature) this.you.creatureSpellsThisTurn = (this.you.creatureSpellsThisTurn || 0) + 1;
    if (d.types.has('instant') || d.types.has('sorcery')) this.you.instSorcSpellsThisTurn = (this.you.instSorcSpellsThisTurn || 0) + 1;
    // this turn's spells, in order ("the first multicolored spell each turn", "the first instant spell … you've cast this turn")
    { const cn = this.you.castNames = this.you.castNames || {}, k = String(d.name).toLowerCase(); cn[k] = (cn[k] || 0) + 1; }   // T2: spells cast this game by name (never reset; "you've cast another spell named … this game")
    (this.you.castLog = this.you.castLog || []).push({ name: d.name, types: [...d.types], legendary: !!d.isLegendary, colors: (d.colors || []).length, subs: (d.subLc || []).slice(), from: castFrom,
      mv: (d.mv || 0) + (d.cost && d.cost.x ? d.cost.x * (info.x || 0) : 0) });   // T6: its mana value on the stack (202.3e: X as chosen) and the spell ("the total mana value of other spells you've cast this turn")
    { const L = this.you.castLog, e = L[L.length - 1]; Object.defineProperty(e, 'def', { value: d, enumerable: false }); Object.defineProperty(e, 'obj', { value: obj, enumerable: false }); e.kicked = obj.kicked || 0; e.castX = obj.castX || 0; e.turn = this.table ? this.table.turnId() : this.turnKey; e.seq = this.table ? (this.table.castSeq = (this.table.castSeq || 0) + 1) : L.length; }   /* T222: the table's cast order (Sentinel Tower) */   // P29: "your first … spell each turn" fits the spell itself (read/trigger_cast_spell.js)
    // every turn's spells, whoever's turn it is ("can't cast more than one spell each turn": Rule of Law, Table#cantCastWhy)
    { const k = this.table ? this.table.turnId() : this.turnKey; if (!this.turnCastLog || this.turnCastLog.key !== k) this.turnCastLog = { key: k, list: [] }; this.turnCastLog.list.push(d); }
    // "As an additional cost, pay X life" (Toxic Deluge): enough to kill the largest creature an opponent has, while keeping a cushion.
    // An X already chosen (a person's, a test's) is paid as it stands (119.4: no more than the life you have).
    if (this.table && /additional cost[^.]*pay x life/i.test(d.text || '')) {
      let x = Math.min(info.x || 0, Math.max(0, this.you.life));
      if (!info.x) {
        const ts = this.foreignBf().filter(o => o.home.isCreature(o)).map(o => o.home.chars(o).toughness - (o.damage || 0)).sort((a, b) => b - a);
        const cap = Math.max(0, this.you.life - 8);
        x = this.pilot.chooseLifeX ? this.pilot.chooseLifeX(this, obj, Math.min(cap, ts.find(t => t <= cap) || 0)) : Math.min(cap, ts.find(t => t <= cap) || 0);
      }
      if (x > 0) { info.x = x; this.loseLife(x, { pay: true }); this.note(`    pays ${x} life (X=${x})`); }
    }
    obj.manaSpent = info.cost ? info.cost.generic + info.cost.pips.length : 0; obj.paidX = info.x || 0;
    // A spell cast from hand for no mana under "You may cast spells from your hand without paying their mana costs" (Tamiyo's
    // emblem): the emblem's ability was used (effect coverage; nothing else reads this).
    if (COV.COV.on && info.mode === 'hand' && obj.manaSpent === 0 && (d.mv || 0) > 0) for (const em of this.emblems || []) if (em.effects && /^you may cast spells from your hand without paying their mana costs/i.test(em.text || '')) for (const x of em.effects) COV.paid(x, this);
    obj.castX = info.x && info.cost && d.cost.x ? info.x * d.cost.x : 0;      // a spell's X counts toward its mana value on the stack
    this.move(obj, 'stack');
    this.audit(obj);
    // Targets are chosen as the spell is cast, before anything triggers on the cast ("…that targets only Zada").
    if (this.table) {
      if (!pre) {
        pre = { src: obj, x: info.x, spell: true, want: (opts && opts.target) || null, aim: (opts && opts.aim) || null };
        if (!d.isPermanent && info.mode !== 'overload') { this.wantTarget = pre.want; for (const rec of d.statics) effects.announce(this, rec.a.effects, pre); this.wantTarget = null; }
        // An Aura spell targets what it will enchant: a permanent, a player, or a card in a graveyard.
        else if (d.isAura) {
          // T175: cast as though it had flash only because it targets a commander (Timely Ward): then only a commander
          const T = this.table, slow = !(T.active === this && (this.phase === 'main1' || this.phase === 'main2') && !T.stack.length && !this.combat);
          if (slow && !d.types.has('instant') && !RKW.hasFlash(d) && (d.restrictions || []).some(r => r.kind === 'cast_timing' && (RS.cardRead(r, d) || {}).flashTarget === 'commander') && !(this.flashTurn || []).some(f => (f.seq != null ? f.seq === (this.turnSeq || 0) : f.key === T.turnId()))) obj.flashOnly = 'commander';
          try { this._auraTarget(obj, pre); } finally { obj.flashOnly = null; }
        }
      }
      this.casting = { obj, ctx: pre };
    }
    if (info.mode === 'exile' && obj.playLife) { obj.playLife = false; if (d.mv) { this.note(`    pay ${d.mv} life`); this.loseLife(d.mv, { pay: true }); } }   // Valgavoth: life rather than its mana cost
    if (info.mode === 'exile' && obj.playExileAfter) { info.exileAfter = true; obj.playExileAfter = false; }   // T194: the permission's own rider (effects.js grant)
    if (info.mode === 'exile') obj.playableUntil = 0;                         // the permission is used up: it cannot be cast from exile again
    if (info.mode === 'exile' && obj.playGroup && obj.playGroup.slots) {
      // T177 (Aminatou's Augury): "for each nonland card type, you may cast a spell of that type": the spell uses up one of its
      // types still unused (its caster's choice); a card of the group none of whose types is left can no longer be cast
      const grp = obj.playGroup, sl = grp.slots, mine = [...d.types].filter(t => sl.has(t));
      const others = this.you.exile.filter(o => o !== obj && o.playGroup === grp && o.playableUntil > 0);
      const t = mine.length > 1 && this.pilot.chooseSlotType ? this.pilot.chooseSlotType(this, obj, mine, others, sl) : mine[0];
      if (t) { sl.delete(t); this.note(`    cast as the ${t} spell`); }
      for (const o of others) if (![...o.def.types].some(x => sl.has(x))) o.playableUntil = 0;
      obj.playGroup = null;
    }
    else if (info.mode === 'exile' && obj.playGroup) { for (const o of this.you.exile) if (o.playGroup === obj.playGroup) o.playableUntil = 0; obj.playGroup = null; }   // "a creature spell from among them": one
    if (d.types.has('instant')) { if (this._instKey !== this.turnKey) { this._instKey = this.turnKey; this._instN = 0; } this._instN++; }
    const aimed = pre && pre.picked ? [...pre.picked.values()].flat().filter(x => x && !x.kind) : [];
    // Expend N (702.?, OTJ/BLB): the total mana spent to CAST spells this turn; the event carries [before, after] so "whenever
    // you expend 4" fires once, on the spell that spends the fourth mana (read/trigger_cast_spell.js rd.expend).
    if (this.expendKey !== this.turnKey) { this.expendKey = this.turnKey; this.expendSpent = 0; }
    const expend = [this.expendSpent, (this.expendSpent += obj.manaSpent || 0)];
    // T181: "when you next cast a <type> spell this turn, that creature enters with N additional counters" (read/put_counter.js
    // next_cast; effects.js put_counter): the first such spell this turn takes every waiting one; it enters with them (_entered)
    if (this.nextCastCounters && this.nextCastCounters.length) {
      const CS = require('./read/trigger_cast_spell'), wf = w => { const f = CS.readSpellWords(w); return !f.unread && CS.spellFits(this, f, obj, null, F); };   // (T259: "a Bird creature spell")
      const fits = w => w.key === this.turnKey && (w.type === 'permanent' ? d.isPermanent : w.type === 'noncreature' ? !d.types.has('creature') : d.types.has(w.type)) && (!w.words || wf(w.words));
      const take = this.nextCastCounters.filter(fits); this.nextCastCounters = this.nextCastCounters.filter(w => w.key === this.turnKey && !take.includes(w));
      if (take.length) { const c = Object.assign({}, obj.castCounters && obj.castCounters.key === this.turnKey ? obj.castCounters.c : {}); for (const w of take) c[w.kind] = (c[w.kind] || 0) + w.n; obj.castCounters = { key: this.turnKey, c, src: take.map(w => w.src).join(', ') }; }
    }
    this.emit('cast_spell', { obj, index: this.you.spellsThisTurn, from: castFrom, targets: aimed, nTargets: pre ? effects.targetCount({ ctx: pre }) : aimed.length, castLog: this.you.castLog.slice(), expend });   // (T289 nTargets: a player counted, 115.7a)
    // Volo's Journal: "Whenever you cast a creature spell, note one of its creature types that hasn't been noted" — kept on the Journal.
    // A triggered ability: it goes on the stack above the spell and the type is chosen as it resolves.
    if (d.isCreature) for (const j of this.bf) if (/note one of its creature types that hasn'?t been noted for/i.test(j.def.text || '')) {
      if (!d.subLc.some(t => !(j.noted || []).includes(t))) continue;
      const noteIt = () => {
        const fresh = d.subLc.filter(t => !(j.noted || []).includes(t));
        if (!fresh.length) return;
        const t = fresh.length > 1 && this.pilot.chooseNoteType ? this.pilot.chooseNoteType(this, j, fresh) : fresh[0];
        (j.noted = j.noted || []).push(t); this.note(`    ${j.def.name} notes ${t} (${j.noted.length})`);
      };
      if (this.table) this.table.stack.push({ kind: 'ability', trigger: true, g: this, src: j, label: j.def.name, effs: [], ctx: { src: j, trigger: true }, resolve: noteIt });
      else noteIt();
    }
    this.becameTargets(aimed, obj, pre);
    // Cascade (once per instance — Maelstrom Wanderer's "Cascade, cascade" is two).
    // (and every grant: "Sliver spells you cast have cascade", "the next spell you cast this turn has cascade": each an instance)
    { const used = this.turnCutsFor(obj).filter(t => t.next); if (used.length) this.turnCuts = this.turnCuts.filter(t => !used.includes(t)); }   // a "next spell" cut is used up
    this.spellGrantsNow(obj, 'undaunted', castFrom); this.spellGrantsNow(obj, 'improvise', castFrom); this.spellGrantsNow(obj, 'convoke', castFrom);   // a "next spell" undaunted / improvise grant is used up by the spell it helped (the cost peeked)
    // Ripple N (702.60a, POOLA): as it is cast (like cascade here, at once): its controller may reveal the top N cards, may
    // cast any with the same name without paying their mana costs, and puts the rest on the bottom (Game#ripple).
    { const rr = !info.copy ? RKW.kw(d, 'ripple') : null; if (rr && rr.param > 0) for (let i = 0; i < (rr.n || 1) && !this.over; i++) this.ripple(obj, rr.param); }
    if (!info.copy) for (const n of this.spellKwParams(obj, 'ripple', castFrom)) if (!this.over) this.ripple(obj, n);   // T67: "Spells you cast have ripple 4" (Thrumming Stone; 702.60b each instance)
    { const n = cascadeCount(d) + this.spellKwCount(obj, 'cascade', castFrom) + this.spellGrantsNow(obj, 'cascade', castFrom); for (let i = 0; i < n && !this.over; i++) this.cascade(obj); }
    if (castFrom === 'exile') this.emit('play_from_exile', { obj });
    this.casting = null;
    // (prowess: a keyword trigger on the stack, cards.js keywordTriggers, P52)
    if (this.table) {
      // The spell goes on the stack with its targets chosen; everyone gets priority before it resolves.
      const ctx = pre;
      const effs = d.isPermanent ? [] : d.statics.flatMap(rec => rec.a.effects || []);
      const item = { kind: 'spell', g: this, obj, info, effs, ctx, aim: ctx.aim, resolve: () => this._resolveSpell(obj, info, ctx) };
      this.table.push(item);
      // Replicate (702.56a): "When you cast this spell, copy it for each time you paid its replicate cost" — a triggered
      // ability on the stack above the spell; the copies are not cast, and each may have new targets.
      if (info.replicate > 0) { const n = info.replicate; this.queueDelayed(obj, `Replicate — copy ${d.name} for each time its replicate cost was paid (${n})`, { run: () => effects.copyStackSpell(this, item, n, 'replicate') }); }
      // Casualty (702.153a): "When you cast this spell, if a casualty cost was paid for it, copy it. If the spell has any
      // targets, you may choose new targets for the copy." — a triggered ability above the spell; the copy is not cast.
      // Storm on a permanent spell (702.40a; Amphibian Downpour): "When you cast this spell, copy it for each spell cast
      // before it this turn" — every player's spells; a trigger above the spell; the copies are not cast, each may have a
      // new target and becomes a token. An instant or sorcery with storm (Grapeshot, Brain Freeze, Flusterstorm; or
      // by Ral's emblem "Instant and sorcery spells you cast have storm") is copied the same way: each copy is its own
      // spell on the stack, with its own targets, and can be countered by itself.
      // Each instance triggers (702.40b): printed or the emblem's, a static's (Prismari), a "next spell" grant (Storm, Force of Nature).
      { const k = (RKW.kw(d, 'storm') || this.stormByEmblem(d) ? 1 : 0) + this.spellKwCount(obj, 'storm', castFrom) + this.spellGrantsNow(obj, 'storm', castFrom);
        const n = k ? this.table.games.reduce((c, h) => c + (h.eliminated ? 0 : h.you.spellsThisTurn || 0), 0) - 1 : 0;
        if (n > 0) for (let i = 0; i < k; i++) this.queueDelayed(obj, `Storm — copy ${d.name} for each spell cast before it this turn (${n})`, { run: () => effects.copyStackSpell(this, item, n, 'storm') }); }
      // Gravestorm (702.69a, T10): "When you cast this spell, copy it for each permanent that was put into a graveyard from the
      // battlefield this turn" (any player's, tokens too): a trigger above the spell; the number is counted as it resolves.
      { const k = RKW.kw(d, 'gravestorm') ? RKW.kw(d, 'gravestorm').n || 1 : 0;
        for (let i = 0; i < k; i++) this.queueDelayed(obj, `Gravestorm — copy ${d.name} for each permanent put into a graveyard from the battlefield this turn`, { run: () => { const n = this.table.games.reduce((c, h) => c + h.turnLog('gyBf').length, 0); if (n > 0) effects.copyStackSpell(this, item, n, 'gravestorm'); else this.note(`    gravestorm: no permanent was put into a graveyard from the battlefield this turn`); } }); }
      // Demonstrate (702.144a, POOLA): "When you cast this spell, you may copy it. If you do, choose an opponent to also copy
      // it." A trigger above the spell; the controller decides (pilot.chooseMay; the person is asked) and names the opponent
      // (pilot.chooseDemonstrateOpp), who gets a copy of their own (copies are not cast; each may have new targets).
      // T326: each instance triggers, a static's too ("Creature spells you cast have demonstrate", Silverquill Lecturer)
      if (!info.copy) for (let i = 0, k = (RKW.kw(d, 'demonstrate') ? 1 : 0) + this.spellKwCount(obj, 'demonstrate', castFrom); i < k; i++) this.queueDelayed(obj, `Demonstrate — you may copy ${d.name}; an opponent also copies it`, { run: () => {
        if (this.pilot.chooseMay && !this.pilot.chooseMay(this, { src: obj }, `demonstrate: copy ${d.name} (an opponent you choose also copies it)`)) { this.note(`    demonstrate: ${this.name} does not copy ${d.name}`); return; }
        effects.copyStackSpell(this, item, 1, 'demonstrate');
        const opps = (this.opps || []).filter(p => !p.dead && p.game && !p.game.eliminated);
        const p = opps.length ? (this.pilot.chooseDemonstrateOpp ? this.pilot.chooseDemonstrateOpp(this, obj, opps) : opps[0]) || opps[0] : null;
        if (p) { this.note(`    demonstrate: ${p.game.name} also copies ${d.name}`); effects.copyStackSpell(p.game, item, 1, 'demonstrate'); }
      } });
      // Conspire (702.78a): "When you do, copy it and you may choose a new target for the copy" (a trigger above the spell)
      if (obj.conspired) this.queueDelayed(obj, `Conspire — copy ${d.name}`, { run: () => effects.copyStackSpell(this, item, 1, 'conspire') });
      if (obj.sacCopies) { const n = obj.sacCopies; this.queueDelayed(obj, `${d.name} — copy it for each creature sacrificed (${n})`, { run: () => effects.copyStackSpell(this, item, n, 'sacrificed') }); }   // T187
      if (obj.casualtyPaid) { const X = obj.casualtyX; this.queueDelayed(obj, `Casualty — copy ${d.name}`, { run: () => effects.copyStackSpell(this, item, 1, 'casualty', (d.casualty || {}).obx ? { tokenDef: td => casualtyXDef(td, X) } : null) }); }
      this.flush();
      return;
    }
    this.flush();
    if (this.over) return;
    if (obj.casualtyPaid) { if (d.isPermanent) this.createToken((d.casualty || {}).obx ? casualtyXDef(copyFace(d), obj.casualtyX) : copyFace(d), {}); else { const sh = this.newObj(copyFace(d), 'gone'); sh.isCopy = true; for (const rec of d.statics) effects.run(this, rec.a.effects, { src: sh, x: info.x, spell: true }); } }
    if (info.replicate > 0) for (let i = 0; i < info.replicate && !this.over; i++) { if (d.isPermanent) { this.createToken(copyFace(d), {}); continue; } const sh = this.newObj(copyFace(d), 'gone'); sh.isCopy = true; for (const rec of d.statics) effects.run(this, rec.a.effects, { src: sh, x: info.x, spell: true }); }
    this._resolveSpell(obj, info, { src: obj, x: info.x, spell: true });
    this.flush();
  }
  /** The creatures a bestow Aura spell of this player's may target (castable 'bestow'; pilot / human chooseAuraHost). */
  bestowHosts(obj) { return bestowHosts(this, obj); }
  /** An Aura spell's target, chosen as it is cast (kept on the spell's ctx: `auraPick`, and in picked/tpPick for the stack). */
  /**
   * Can Aura `aura` (this player's) enchant `o` under its enchant line (read/keyword.js rdKw.enchant)? A permanent or, for
   * "Enchant creature card in a graveyard", a card in a graveyard. Cast, it targets (303.4a): shroud, hexproof, hexproof from
   * and protection stop it; put onto the battlefield any other way (303.4f: `opts.untargeted`, or this.auraUntargeted while a
   * pilot chooses for such a move) only the enchant line counts. null when the line is a player one or not read.
   */
  enchantOk(aura, o, opts) {
    const rd = RKW.enchantOf(aura.def);
    if (!rd || rd.player) return null;
    const untargeted = opts ? !!opts.untargeted : !!this.auraUntargeted;
    if (rd.card) return RKW.enchantCardFits(aura, o, rd) && (o.home || this).you.graveyard.includes(o);
    if (!RKW.enchantFits(this, aura, o, rd)) return false;
    if (require('./read/attach').cantEnchant(this, aura, o)) return false;   // "can't be enchanted by other Auras" (P25)
    if (untargeted) return true;
    const h = o.home || this;
    if (h.hasKw(o, 'shroud')) return false;
    // T155: "You can't choose an untapped permanent as this spell's target as you cast it" (Dream Leash): as it is cast only
    // (opts absent); on resolution (opts.untargeted false, _auraLegal) the untapped host stays legal
    if (!opts && !o.tapped && RS.tappedTargetOnly(aura.def)) return false;
    return effects.legalTarget(this, o, { src: aura });
  }
  /** Every permanent (or graveyard card) Aura `aura` may enchant now; [] for a player line or an unread one. */
  enchantHosts(aura, opts) {
    const rd = RKW.enchantOf(aura.def);
    if (!rd || rd.player) return [];
    if (rd.card) return [this].concat(this.table ? this.livingOpps().map(p => p.game).filter(Boolean) : []).flatMap(h => h.you.graveyard).filter(o => this.enchantOk(aura, o, opts));
    return this.bf.concat(this.foreignBf()).filter(o => this.enchantOk(aura, o, opts) && (aura.flashOnly !== 'commander' || o.isCommander));
  }
  _auraTarget(obj, pre) {
    const d = obj.def;
    if (enchantsPlayer(d)) {
      let who = (this.pilot.choosePlayerForAura ? this.pilot.choosePlayerForAura(this, obj) : this) || this;
      if (enchantsOpp(d) && who === this) { const p = this.targetableOpps()[0]; who = p ? p.game : this; }   // "Enchant opponent": never its controller
      pre.auraPick = { player: who };
      const opp = who !== this && this.opps ? this.opps.find(p => p.game === who) : null;
      (pre.tpPick = new Map()).set(AURA_KEY, who === this ? { self: true } : opp ? { opp } : null);
      return;
    }
    this.wantTarget = pre.want;
    let host;
    try { host = this.pilot.chooseAuraHost(this, obj) || null; } finally { this.wantTarget = null; }
    // only an object the enchant line allows and the spell can target (303.4a)
    if (!d.bestowed && RKW.enchantOf(d)) { const hs = this.enchantHosts(obj); if (!hs.includes(host)) host = hs[0] || null; }
    pre.auraPick = { host };
    if (host) effects.pin(this, pre, AURA_KEY, [host]);
  }
  /** Is the Aura spell's target still legal as it resolves? (A card in a graveyard: still there.) */
  _auraLegal(obj, pick, ctx) {
    if (pick.player) return pick.player === this ? !this.eliminated : !pick.player.eliminated;
    const h = pick.host;
    if (!h) return true;                           // it had no target: as before (nothing to enchant)
    // A card in a graveyard is a legal thing to enchant only for an Aura that says so (Animate Dead); for any other, a
    // target that has gone to a graveyard is gone (608.2b).
    if (h.zone === 'graveyard') return RKW.enchantCardFits(obj, h) === true && effects.legalTarget(this, h, ctx) && (h.home || this).you.graveyard.includes(h);
    if (!effects.legalTarget(this, h, ctx)) return false;
    if (obj.def.bestowed) { const hh = h.home || this; return hh.isCreature(h) && !hh.hasKw(h, 'shroud'); }
    return this.enchantOk(obj, h, { untargeted: false }) === true;
  }
  /**
   * An Aura that has just entered from the stack (a spell, or the token a copy of an Aura spell became) is attached to what
   * it was aimed at (`ctx.auraPick`, chosen as it went on the stack): a player, a card in a graveyard, a permanent.
   */
  _auraLand(obj, ctx) {
    const d = obj.def;
    if (d.isAura && enchantsPlayer(d)) {
      // "Enchant player" (curses, Paradox Haze): the Aura is attached to a player, chosen as it resolves.
      const who = ctx && ctx.auraPick ? ctx.auraPick.player : this.pilot.choosePlayerForAura ? this.pilot.choosePlayerForAura(this, obj) : this;
      obj.enchantsPlayer = who || this;
      if (this.table) this.table.curses = true;
      this.note(`    ${d.name} enchants ${obj.enchantsPlayer === this ? 'its controller' : obj.enchantsPlayer.name || 'an opponent'}`);
    } else if (d.isAura) {
      // not cast (no auraPick): chosen as it enters, not targeted (303.4f), from what its enchant line allows
      const host = ctx && ctx.auraPick ? ctx.auraPick.host : this.auraHostUntargeted(obj);
      if (host && host.zone === 'graveyard') obj.enchantsCard = host;       // Animate Dead: the card it was cast at
      else if (host && host.home && host.home !== this && d.goadsHost === 'enchanted') {
        host.home.goad(host, this); host.goad.aura = obj; obj.goads = host;
        obj.attachedTo = host; obj.ts = BLANK.stamp(this); host.home.dirty(); this.dirty();   // T111: attached for real (303.4): its +1/+1, deathtouch and "when enchanted creature dies" (Ghoulish Impetus) never applied
        this.note(`    ${d.name} enchants ${host.home.name}'s ${host.def.name}: it is goaded`);
      } else if (host && host.zone === 'battlefield' && d.rdShape && d.rdShape.some(x => x.rd.scope.k === 'host')) {
        obj.attachedTo = host; obj.ts = BLANK.stamp(this); (host.home || this).dirty(); this.dirty();
        LAY.sync(this);
        this.note(`    ${d.name} enchants ${host.home && host.home !== this ? host.home.name + "'s " : ''}${(host.shape ? host.shape.def0 : host.def).name}`);
      } else if (host && host.home && host.home !== this) {
        // An Aura that shuts an opponent's creature down (Pacifism): it sits here, the creature can no longer attack or block.
        const tx = (d.text || '').replace(/\([^)]*\)/g, ''), pt = /\b(\d+)\/(\d+)\b/.exec(tx);   // (reminder text is not the card's rule: Convenient Target's "(It has menace and can't block.)")
        const still = /can'?t attack(?! you\b)|can'?t block|doesn'?t untap/i.test(tx), blank = /loses all (other )?(?:card types and )?abilities/i.test(tx);   // only an Aura whose words gave no shape gets here (Fresh Start: the loss is a restriction beside its -5/-0); a shape (read/change_type.js) is attached for real above
        const moon = /enchanted permanent is a colou?rless land with "\{t\}: add \{c\}" and loses all other card types and abilities/i.test(tx);   // Imprisoned in the Moon, when its words were not read as a shape
        // Neither "can't attack or block" nor "loses all abilities" (Cryoshatter: "gets -5/-0", "when enchanted creature
        // becomes tapped or is dealt damage, destroy it"): attached for real; its static reaches across (attachedAway).
        if (!still && !blank && !moon) { obj.attachedTo = host; host.home.dirty(); this.dirty(); this.note(`    ${d.name} enchants ${host.home.name}'s ${host.def.name}`); }
        else {
        obj.pacifies = host;
        if (still) host.pacified = obj;
        if (blank) host.neutered = { aura: obj, p: pt ? +pt[1] : null, t: pt ? +pt[2] : null, land: moon };
        // Only blanked (Fresh Start: "gets -5/-0 and loses all abilities"): attached for real too, so its own static reaches across.
        if (blank && !still && !moon) obj.attachedTo = host;
        if (moon) { host.notCreature = true; host.pacified = obj; }
        // (P25) an Aura on an opponent's permanent IS attached to it (303.4, 701.3): what it enchants, what 704.5m and
        // "attached to" read; the pacify / neuter marks above stay as the restriction's own record
        if (!moon) obj.attachedTo = host;
        if (!still && !blank) host.pacified = obj;
        host.home.dirty();
        this.note(`    ${d.name} enchants ${host.home.name}'s ${host.def.name}: ${[still ? 'it can no longer attack or block' : '', blank ? 'it loses all abilities' + (pt ? ' and is ' + pt[0] : '') : ''].filter(Boolean).join('; ') || 'it can no longer attack or block'}`);
        }
      } else if (host) obj.attachedTo = host;
    }
  }
  /** An Aura entering without being cast (303.4f): its controller chooses an object its enchant line allows; nothing targets it. */
  auraHostUntargeted(obj) {
    const was = this.auraUntargeted; this.auraUntargeted = true;
    try {
      const pick = this.pilot.chooseAuraHost(this, obj) || null;
      if (!pick || !RKW.enchantOf(obj.def)) return pick;   // (the pilot chooses among the legal ones; none: it is not attached)
      const hs = this.enchantHosts(obj, { untargeted: true });
      return hs.includes(pick) ? pick : hs[0] || null;
    } finally { this.auraUntargeted = was; }
  }
  /** Ral, Storm Conduit's emblem: "Instant and sorcery spells you cast have storm." */
  stormByEmblem(d) { return (d.types.has('instant') || d.types.has('sorcery')) && (this.emblems || []).some(em => /^instant and sorcery spells you cast have storm/i.test(em.text || '')); }
  /**
   * A copy of an Aura spell (storm, replicate…; 707.10): its controller may choose a new target for it (the original's
   * otherwise); it resolves into an Aura token attached to that target (608.3f, 303.4a) — or, its target gone, into nothing.
   */
  auraCopyTarget(item, shadow, cctx, spread) {
    const d = shadow.def, ic = item.ctx || {};
    if (enchantsPlayer(d)) { cctx.auraPick = ic.auraPick || null; if (ic.tpPick) cctx.tpPick = new Map(ic.tpPick); return; }
    const sp0 = this.spreadTargets; this.spreadTargets = spread;
    let host;
    try { host = this.pilot.chooseAuraHost(this, shadow) || (ic.auraPick && ic.auraPick.host) || null; } finally { this.spreadTargets = sp0; }
    cctx.auraPick = { host };
    if (host) { effects.pin(this, cctx, AURA_KEY, [host]); spread.add(host); }
  }
  auraCopyResolve(shadow, cctx) {
    const d = shadow.def;
    if (cctx.auraPick && !this._auraLegal(shadow, cctx.auraPick, cctx)) { this.note(`    the copy of ${d.name} fizzles (no legal target)`); return null; }
    const host = cctx.auraPick && cctx.auraPick.host;
    if (!enchantsPlayer(d) && !host) { this.note(`    the copy of ${d.name} has nothing to enchant`); return null; }
    this.note(`    the copy of ${d.name} becomes a token`);
    const tok = this.createToken(d, {});
    if (tok) this._auraLand(tok, cctx);
    return tok;
  }
  _resolveSpell(obj, info, ctx) {
    const d = obj.def;
    // Ascend on an instant or sorcery (702.131a): as it resolves, ten or more permanents give the city's blessing, whether or
    // not the spell then asks about it (a later permanent's "if you have the city's blessing" sees it too).
    if (!d.isPermanent && RKW.kw(d, 'ascend') && !this.you.blessing && this.bf.filter(o => !o.phasedOut).length >= 10) { this.you.blessing = true; this.note(`    ${this.name} gets the city's blessing`); }
    // An Aura spell whose target is gone does not resolve (rule 608.3b): it goes to its owner's graveyard.
    if (d.isAura && ctx && ctx.auraPick && !this._auraLegal(obj, ctx.auraPick, ctx)) {
      // Bestow (702.103e): not countered — it stops being bestowed and resolves as an enchantment creature spell.
      if (d.bestowed) { obj.def = d.formBase; this.note(`    ${d.name}: its target is gone, so it resolves as a creature (bestow)`); return this._resolveSpell(obj, info, Object.assign({}, ctx, { auraPick: null })); }
      this.note(`    ${d.name} fizzles (no legal target)`);
      if (obj.zone === 'stack') this.move(obj, 'graveyard');
      return;
    }
    if (info.mode === 'mutate' && this.mutate(obj)) return;
    if (d.isPermanent) {
      // An Aura spell enters attached to its target (303.4a): our own creature or land here (an opponent's: below).
      const into = d.isAura && !enchantsPlayer(d) && ctx && ctx.auraPick && ctx.auraPick.host && ctx.auraPick.host.zone === 'battlefield' && (ctx.auraPick.host.home || this) === this ? ctx.auraPick.host : null;
      // Impending (702.176a): its impending cost was paid, so it enters with N time counters (and is not a creature while
      // it has one: Game#isCreature; the end step trigger: cards.js keywordTriggers).
      const imp = info.mode === 'impending' && d.impending;
      obj.impending = !!imp;
      if (imp) this.note(`    ${d.name} enters with ${imp.n} time counter${imp.n === 1 ? '' : 's'} (impending): not a creature until the last is removed`);
      const gifted = obj.gift && obj.giftTo ? obj.giftTo : null;
      const sneak = obj.sneakArrive; obj.sneakArrive = null;
      obj.sneakPaid = !!sneak;   // (Leonardo: "if his sneak cost was paid")
      obj.wasCast = true;                // it was cast: its enters triggers see that as it enters (a Room's cast door, 709.5h)
      this.move(obj, 'battlefield', { x: info.x, attachTo: into, withCounters: imp ? { time: imp.n } : undefined, tapped: !!sneak });
      obj.wasCast = true; obj.sneakPaid = !!sneak;
      // Sneak: tapped and attacking (the player or planeswalker the returned creature attacked), if still in that combat
      if (sneak && obj.zone === 'battlefield' && this.combat && sneak.key === this.turnKey) { obj.attacking = true; obj.ninjutsuKey = this.turnKey; this.combat.attackers.push(obj); if (sneak.at && this.attackPlan) { this.attackPlan.set(obj, sneak.at); this.noteDefending(obj); } }
      // 702.174b: "When this permanent enters, if its gift cost was paid, [effect]."
      if (gifted && (d.gift || (d.formBase && d.formBase.gift))) { obj.giftTo = gifted; obj.gift = true; this.queueDelayed(obj, `${d.name} — when this permanent enters, if its gift cost was paid: the gift`, { run: () => { if (obj.giftTo === gifted) GIFT.give(this, obj); } }); }
      // Evoke: sacrificed as it enters. Dash: haste, back to hand at end of turn. Blitz: haste, sacrificed at end of turn, a card when it dies.
      // 702.74a: "When this permanent enters, if its evoke cost was paid, its controller sacrifices it": a trigger, on the stack
      // beside its own enters triggers (its controller orders them; a flicker in response keeps it, P51)
      if (info.mode === 'evoke') { const mv = obj.moves || 0; this.queueDelayed(obj, `${d.name} — evoked: its controller sacrifices it`, { run: () => { if (obj.zone === 'battlefield' && (obj.moves || 0) === mv) this.sacrifice(obj); } }); }
      // K2: dash (702.109a) and blitz (702.152a): it gains haste (while it stays this object, 400.7); the end-step trigger
      // returns / sacrifices only that object. Blitz also gives "When this creature dies, draw a card": whenever it dies
      // (in combat too), its controller draws (Game#_emit dies, obj.blitzMoves), not only when the end step sacrifices it.
      // K4: warp (702.185a): "if this spell's warp cost was paid, exile the permanent this spell becomes at the beginning of the
      // next end step" (a delayed trigger, the stack); its owner may cast it from exile after this turn (obj.warpedAt: legal.js
      // for the person, Game#castFromOptions for the AI).
      else if ((info.mode === 'warp' || info.liveMode === 'warp') && !obj.castCopy) {
        const mv = obj.moves || 0;
        ((this.table && this.table.active) || this).endStep.push(this.delayed(() => {
          if (obj.zone !== 'battlefield' || (obj.moves || 0) !== mv) return;
          this.note(`${d.name} is exiled (warp); it may be cast from exile on a later turn`);
          const h = obj.home || this; h.move(obj, 'exile');
          if (obj.zone === 'exile') obj.warpedAt = h.turnMark();
        }, obj, 'Warp — exile it at the beginning of the next end step'));
      }
      else if (info.mode === 'dash' || info.mode === 'blitz') {
        const mv = obj.moves || 0, dash = info.mode === 'dash';
        if (obj.zone === 'battlefield') { this.addMod(obj, { kw: 'haste', [info.mode]: true }); obj.sick = false; if (!dash) obj.blitzMoves = mv; }
        this.endStep.push(this.delayed(() => { if (obj.zone !== 'battlefield' || (obj.moves || 0) !== mv) return; if (dash) { this.note(`${d.name} returns to hand (dash)`); this.move(obj, 'hand'); } else this.sacrifice(obj); }, obj, dash ? 'Dash — return it to its owner\'s hand at the beginning of the next end step' : 'Blitz — sacrifice it at the beginning of the next end step'));
      }
      // T326 (Strago and Relm, effects.js cast_now castGains): a spell cast this way that gained haste and "At the beginning of the end
      // step, sacrifice this creature" keeps both as the permanent it becomes (the object that left the stack, one zone change on)
      if (obj.castGains) { const gn = obj.castGains; obj.castGains = null;
        if (obj.zone === 'battlefield' && (obj.moves || 0) === gn.mv + 1) {
          if (gn.haste) { this.addMod(obj, { kw: 'haste' }); this.note(`    ${d.name} has haste`); }
          if (gn.sacEnd) { const mv = obj.moves || 0; ((this.table && this.table.active) || this).endStep.push(this.delayed(() => { if (obj.zone === 'battlefield' && (obj.moves || 0) === mv && !obj.neutered) (obj.home || this).sacrifice(obj); }, obj, 'At the beginning of the end step, sacrifice this creature')); }
        } }
      if (d.isAura) this._auraLand(obj, ctx);
    } else {
      // Storm: once more for each spell cast before it this turn.
      // Storm counts every player's spells this turn; a storm counterspell's copies aim at the same spell (Flusterstorm).
      // (At a table storm is a trigger as the spell is cast: Game#cast. Without a table there is no stack: it is repeated here.)
      const storm = !this.table && (!!RKW.kw(d, 'storm') || this.stormByEmblem(d));
      const times = storm ? Math.max(1, this.table ? this.table.games.reduce((n, h) => n + (h.eliminated ? 0 : h.you.spellsThisTurn || 0), 0) : this.you.spellsThisTurn) : 1;
      const over = info.mode === 'overload';
      const fizzled = !over && effects.fizzles(this, ctx);
      if (!fizzled) this.armLater(obj, null, ctx, 'pre');
      // P22b: the spell's "if a creature [dealt damage this way / that creature] would die this turn, exile it instead" (614.1a,
      // 611.2a: made as the spell resolves, before its damage can kill; read/replacement.js die_exile). 'all': every creature
      // this turn (Game#move exileInstead); 'that' / 'this_way': each creature the spell deals damage to (effects.js dealOne)
      if (!fizzled && d.rdReps && d.rdReps.spellDie) for (const w of d.rdReps.spellDie) {
        if (w.who === 'all') { const key = this.dmgKey(); for (const h of this.table ? this.table.games.filter(x => !x.eliminated && !(w.opp && x === this)) : [this]) (h.exileInstead = h.exileInstead || []).push({ key, what: 'creature', caught: [] }); this.note(`    this turn, creatures${w.opp ? " this player's opponents control" : ''} that would die are exiled instead`); }
        else ctx.dieExile = true;
      }
      if (!fizzled && d.rdReps && d.rdReps.enterExileTurn && this.table) { this.table.enterExileTurn = { key: this.table.turnId(), nontoken: d.rdReps.enterExileTurn.nontoken, src: obj }; this.note('    this turn, creatures that would enter without being cast are exiled instead'); }   // T92 (Hallowed Moonlight)
      if (!fizzled && d.rdReps && d.rdReps.gyTurn) { this.gyTurnKey = this.table ? this.table.turnId() : this.turnKey; this.gyTurnBy = obj; this.note(`    this turn, cards that would go to ${this.name}'s graveyard are exiled instead`); }   // T2 (read/replacement.js gy_turn)
      if (fizzled) this.note(`    ${d.name} fizzles (no legal target)`);
      else for (let i = 0; i < times && !this.over; i++) {
        if (obj.gift && obj.giftTo) GIFT.give(this, obj);           // 702.174j: the gift first, then the spell's other abilities
        for (const rec of d.statics) effects.run(this, over ? overloaded(rec.a.effects) : rec.a.effects, i && !(rec.a.effects || []).some(e => e.op === 'counter_spell') ? { src: obj, x: info.x, spell: true } : ctx);
      }
      if (!fizzled && !this.over) this.armLater(obj, null, ctx, 'post');   // "whenever … this turn" triggers the spell makes (603.7c; Surge to Victory)
      if (obj.frontDef) { obj.def = obj.frontDef; obj.frontDef = null; }
      // An adventure that resolved: the card waits in exile, and its creature half may be cast from there.
      // T146: an Omen spell (the back half's subtype) is shuffled into its owner's library instead of going on an adventure.
      if (info.mode === 'back' && obj.def.layout === 'adventure' && obj.zone === 'stack' && !fizzled && d !== obj.def && [].concat(d.subtypes || []).includes('Omen')) { this.move(obj, 'library'); this.shuffle(this.you.library); this.note(`    ${d.name} is shuffled into ${this.name}'s library (Omen)`); }
      if (info.mode === 'back' && obj.def.layout === 'adventure' && obj.zone === 'stack' && !fizzled) { this.note(`    ${obj.def.name} goes on an adventure (castable from exile)`); this.move(obj, 'exile'); obj.onAdventure = true; }
      // Paradigm: exile it; from the next turn on, a free copy at the start of each first main phase.
      const paradigm = d.keywords.has('paradigm') && !fizzled;
      if (paradigm) { this.paradigms = this.paradigms || new Map(); if (!this.paradigms.has(d.name)) this.paradigms.set(d.name, { obj, def: d, from: this.turnSeq }); }
      // Cipher (702.99a): "Then you may exile this spell card encoded on a creature you control" — as it resolves, after
      // its effects; only the card itself (a copy is not a card). The creature: pilot.chooseCipherHost (the person is asked).
      if (d.cipher && !fizzled && obj.zone === 'stack' && !obj.isCopy && !obj.castCopy && !this.over) {
        const cands = this.bf.filter(o => o.zone === 'battlefield' && this.isCreature(o));
        const host = cands.length && this.pilot.chooseCipherHost ? this.pilot.chooseCipherHost(this, obj, cands) : null;
        if (host && cands.includes(host)) { this.move(obj, 'exile'); if (obj.zone === 'exile') this.encode(obj, host); }
      }
      // Rebound (702.88a): cast from the hand and resolving (not countered, not fizzled), it is exiled instead of going to the
      // graveyard; at the beginning of its owner's next upkeep a delayed trigger (on the stack) lets them cast it from exile
      // without paying its mana cost (pilot.mayCast: the person is asked). Not cast (declined, or no legal way): it stays in
      // exile (702.88a). Printed (read/keyword.js rdKw.rebound) or granted ("spells you cast from your hand have rebound":
      // read/grant_keyword.js spell_kw); instances are redundant (702.88b). A copy is not cast from a hand.
      const rebound = !fizzled && obj.castFrom === 'hand' && obj.zone === 'stack' && !obj.isCopy && !obj.castCopy && (!!RKW.kw(d, 'rebound') || !!(obj.gainedKws && obj.gainedKws.has('rebound')) || this.spellKwCount(obj, 'rebound', 'hand', true) > 0);
      if (rebound) { this.move(obj, 'exile'); this.note(`    ${d.name} is exiled (rebound)`); (this.atUpkeep = this.atUpkeep || []).push(this.delayed(() => { if (obj.zone !== 'exile') return; const ri = this.castable(obj, 'free'); if (!ri || !this.targetsAvailable(d.statics.flatMap(r => (r.a && r.a.effects) || []), obj)) { this.note(`${d.name} cannot be cast (rebound): it stays in exile`); return; }   /* 601.2c: no legal target, no cast */ if (this.pilot.mayCast ? this.pilot.mayCast(this, obj, 'free') : this.pilot.priority(this, obj) > 0) { this.note(`${d.name} rebounds`); obj.castFree = true; this.cast(obj, ri); } else this.note(`${d.name} is not cast (rebound): it stays in exile`); }, obj, 'Rebound — at the beginning of your next upkeep, you may cast it from exile')); }
      // Epic (702.50a, POOLA): for the rest of the game its controller can't cast spells (Table#cantCastWhy); at the beginning of
      // each of their upkeeps, a copy of the spell, except for its epic ability (a copy has none here: isCopy), its targets new.
      if (!fizzled && !obj.isCopy && !this.over && RKW.kw(d, 'epic')) { this.epicLock = true; (this.epics = this.epics || []).push({ obj, x: info.x, kicked: obj.kicked }); this.note(`    epic: ${this.name} can't cast spells for the rest of the game`); }
      // Buyback (702.27a): to its owner's hand as it resolves — not when it is countered or fizzles, and not cast with
      // flashback / jump-start, whose "exile it instead if it would leave the stack" applies to any zone (702.34a).
      if (info.buyback && obj.zone === 'stack' && !fizzled && info.mode !== 'flashback' && info.mode !== 'escape' && !info.exileAfter && !ctx.selfExile) { this.note(`    ${d.name} returns to hand (buyback)`); this.move(obj, 'hand'); }
      // Feather: exiled as it resolves, back to hand at the beginning of the next end step.
      // (T288: featherBack = { back, ctr }: "with a dream counter on it", no return (Goliath Daydreamer))
      if (obj.featherBack && !obj.featherBack.back && obj.zone === 'stack' && !fizzled && info.mode !== 'flashback') { const fb = obj.featherBack; obj.featherBack = false; this.move(obj, 'exile'); if (obj.zone === 'exile') { if (fb.ctr) obj.counters = Object.assign({}, obj.counters, { [fb.ctr]: ((obj.counters || {})[fb.ctr] || 0) + 1 }); this.note(`    ${d.name} is exiled${fb.ctr ? ' with a ' + fb.ctr + ' counter on it' : ''}`); } }
      if (obj.featherBack && obj.zone === 'stack' && !fizzled && info.mode !== 'flashback') { obj.featherBack = false; this.move(obj, 'exile'); if (obj.zone === 'exile') { this.note(`    ${d.name} is exiled; it returns to hand at the end step`); this.endStep.push(this.delayed(() => { if (obj.zone === 'exile') this.move(obj, 'hand'); }, obj, 'Return it to its owner\'s hand at the beginning of the next end step')); } }
      if (obj.zone === 'stack' && ctx.selfTuck && !fizzled) {   // (T2: read/tuck.js pos: shuffled in, or Nth from the top: Approach of the Second Sun)
        const tp = ctx.selfTuck.pos, nth = ctx.selfTuck.nth;
        if (tp === 'nth' && nth > 0) { this.move(obj, 'library', { fromTop: nth - 1 }); this.note(`    ${d.name} goes into ${this.name}'s library ${nth === 2 ? 'second' : nth === 3 ? 'third' : nth + 'th'} from the top`); }
        else if (tp === 'top' || tp === 'bottom') this.move(obj, 'library', tp === 'bottom' ? { bottom: true } : {});
        else { this.move(obj, 'library'); this.shuffle(this.you.library); }
      }
      if (obj.zone === 'stack' && ctx.selfHand && !fizzled && info.mode !== 'flashback' && !info.exileAfter && !ctx.selfExile) { this.note(`    ${d.name} returns to its owner's hand`); this.move(obj, 'hand'); }   // T117: effects.js bounce of the resolving spell itself
      // (K2: an escaped instant or sorcery goes to its owner's graveyard like any other, 702.138a: escape has no exile clause)
      if (obj.zone === 'stack') this.move(obj, paradigm || info.mode === 'flashback' || info.mode === 'beam me up' || info.exileAfter || ctx.selfExile ? 'exile' : 'graveyard');
      if (ctx.selfExileTime && !fizzled && obj.zone === 'exile' && !obj.isCopy) { obj.counters = Object.assign({}, obj.counters); obj.counters.time = (obj.counters.time || 0) + ctx.selfExileTime; this.note(`    ${d.name} is exiled with ${ctx.selfExileTime} time counter${ctx.selfExileTime === 1 ? '' : 's'}`); }   // T196 (read/exile.js self_spell time)
      // Haunt on an instant or sorcery (702.55a): "When this spell card is put into a graveyard after resolving, exile it haunting target creature."
      if (!fizzled && !obj.isCopy && !obj.castCopy && d.keywords.has('haunt') && obj.zone === 'graveyard') this.queue.push({ src: obj, rec: HAUNT_REC, evt: { card: obj, at: obj.moves } });   // a card played from exile (impulse draw) goes to the graveyard like any other
    }
  }
  /** Haunt (702.55a, POOLA): "exile it haunting target creature" (any creature that can be targeted). The AI haunts an
   *  opponent's creature most likely to die (least toughness), else its own; the person chooses (pilot.chooseHaunt). */
  haunt(card) {
    if (card.zone !== 'graveyard') return;
    const T = this.table ? this.table.games.filter(h => !h.eliminated) : [this];
    const cands = T.flatMap(h => h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && h.isCreature(o) && !h.hasKw(o, 'shroud') && !(h !== this && h.hasKw(o, 'hexproof')) && !h.hasKw(o, 'protection')));
    if (!cands.length) { this.note(`    haunt: no creature to haunt (${card.def.name} stays in the graveyard)`); return; }
    const tough = o => (o.home || this).chars(o).toughness;
    const pick = this.pilot.chooseHaunt ? this.pilot.chooseHaunt(this, card, cands) : cands.slice().sort((a, b) => ((a.home || this) === this ? 1 : 0) - ((b.home || this) === this ? 1 : 0) || tough(a) - tough(b))[0];
    if (!pick || !cands.includes(pick)) return;
    this.move(card, 'exile'); if (card.zone !== 'exile') return;
    card.haunts = { o: pick, entry: pick.bfEntries || 0 };
    this.note(`    ${card.def.name} is exiled haunting ${pick.home && pick.home !== this ? pick.home.name + "'s " : ''}${pick.def.name}`);
  }
  hauntDies(obj) {
    if (obj.def && obj.def.keywords && obj.def.keywords.has('haunt') && !obj.isToken) this.queue.push({ src: obj, rec: HAUNT_REC, evt: { card: obj, at: obj.moves } });
    const TL = require('./read/trigger_leave');
    for (const h of this.table ? this.table.games : [this]) for (const c of h.you.exile) {
      if (!c.haunts || c.haunts.o !== obj || c.haunts.entry !== (obj.bfEntries || 0)) continue;
      c.haunts = null;
      // the data files "When this creature enters or the creature it haunts dies" as a dies record, or only as the etb one
      // (Blind Hunter): one record per printed line, the dies one first
      const recs = (c.def.triggers || []).filter(rec => rec.a && rec.a.trigger && !rec.keyword && /\bthe creature (?:it|this card) haunts dies\b/i.test(String(rec.a.text || '')) && (rec.a.trigger.event !== 'dies' || TL.read(rec, c.def).haunt));
      const seen = new Set();
      for (const rec of recs.sort((x, y) => (y.a.trigger.event === 'dies') - (x.a.trigger.event === 'dies'))) { if (seen.has(rec.a.text)) continue; seen.add(rec.a.text); h.queue.push({ src: c, rec, evt: { obj } }); }
    }
  }
  /**
   * Cipher (702.99): `card` (in exile) is encoded on `host`. The creature has "Whenever this creature deals combat damage to a
   * player, its controller may cast a copy of the encoded card without paying its mana cost" for as long as the card stays
   * encoded: it ends when the creature leaves the battlefield (a new object, 400.7) or the card leaves exile.
   */
  encode(card, host) {
    card.encodedOn = { host, moves: host.moves || 0 }; card.encodedMoves = card.moves || 0;
    (host.encoded = host.encoded || []).push(card);
    this.note(`    ${card.def.name} is exiled encoded on ${host.home && host.home !== this ? (host.home.name + "'s ") : ''}${host.def.name} (cipher)`);
    this.dirty();
  }
  /** The cards still encoded on `host` (cipher). */
  encodedOn(host) {
    return (host.encoded || []).filter(c => c.zone === 'exile' && c.encodedOn && c.encodedOn.host === host && c.encodedOn.moves === (host.moves || 0) && c.encodedMoves === (c.moves || 0) && host.zone === 'battlefield');
  }
  /**
   * Cast a copy of a card (707.12: the copy is made in the card's zone and cast from there; "whenever you cast" triggers
   * hear it; once it leaves the stack it ceases to exist). Free: without paying its mana cost. Returns true if cast.
   */
  castCopyOf(card, why, opts) {
    const cp = this.newObj(copyFace(card.def), card.zone === 'exile' ? 'exile' : 'gone');
    cp.isCopy = false; cp.castCopy = true; cp.copyOf = card;
    const info = this.castable(cp, 'free');
    if (!info) { this.note(`    ${card.def.name}: the copy cannot be cast (${why})`); return false; }
    const want = opts && opts.must ? true : this.pilot.mayCast ? this.pilot.mayCast(this, cp, 'free') : this.pilot.priority(this, cp) > 0;
    if (!want) { this.note(`    ${card.def.name}: the copy is not cast (${why})`); return false; }
    this.note(`    casts a copy of ${card.def.name} (${why})`);
    this.cast(cp, info);
    return true;
  }
  /** Paradigm (702.192a): a copy of the spell as it resolved, made in exile, cast without paying its mana cost if the player wants. */
  castParadigm(p) {
    if (this.over) return false;
    const cp = this.newObj(copyFace(p.def || p.obj.def), 'exile');
    cp.isCopy = false; cp.castCopy = true; cp.copyOf = p.obj;
    const info = this.castable(cp, 'free');
    if (!info) { this._remove(cp); cp.zone = 'gone'; this.note(`    ${cp.def.name}: the paradigm copy cannot be cast`); return false; }
    const want = this.pilot.mayCast ? this.pilot.mayCast(this, cp, 'free') : this.pilot.priority(this, cp) > 0;
    if (!want) { this._remove(cp); cp.zone = 'gone'; this.note(`    ${cp.def.name}: the paradigm copy is not cast`); return false; }
    this.note(`    casts a copy of ${cp.def.name} (paradigm)`);
    this.cast(cp, info);
    return true;
  }
  /**
   * T39: "As an additional cost to cast this spell, you may sacrifice any number of …" with a cut for each one sacrificed
   * (read/cost.js sac_any, Rottenmouth Viper): what would be sacrificed. The AI gives fodder (pilot chooseSacAny) and never
   * more than the generic mana it saves; the person's seat is costed with every candidate (the most it could save) and asked
   * as it is cast (Game#cast). Null when the card has no such line.
   */
  sacAnyCands(obj) {
    const d = obj.def, ac = (d.additional || []).find(x => RC.additional(x, d).kind === 'sac_any');
    if (!ac) return null;
    const rd = RC.additional(ac, d);
    if (rd.exileHand) return this.you.hand.filter(o => o !== obj && (o.def.colors || []).includes(rd.colour));   // T187 (the March cycle)
    if (rd.tapAny) return this.bf.filter(o => o !== obj && o.zone === 'battlefield' && !o.phasedOut && !o.tapped && (o.home || this) === this && rd.types.some(t => (t === 'creature' ? this.isCreature(o) : o.def.types.has(t))));   // T214 (Explosive Singularity)
    return this.bf.filter(o => o !== obj && o.zone === 'battlefield' && !o.phasedOut && (!rd.nonland || !this.isLandObj(o)) && (!rd.types || rd.types.some(t => (t === 'creature' ? this.isCreature(o) : o.def.types.has(t)))) && !(this.table && this.isCreature(o) && this.table.costBanWhy(this, 'sac')));
  }
  sacAnyPicks(obj, mode) {
    const cands = this.sacAnyCands(obj);
    if (!cands) return null;
    obj.sacAny = []; const c0 = this.spellCost(obj, mode);
    let per = 1; for (const rec of obj.def.statics) for (const e of rec.a.effects || []) if (e.op === 'cost_reduction') { const rd = RC.read(e, rec.a, obj.def); if (rd.sacWay) per = rd.per || 1; }
    { const ac = (obj.def.additional || []).find(x => RC.additional(x, obj.def).exileHand); if (ac) per = RC.additional(ac, obj.def).per || per; }
    const cpE = (obj.def.additional || []).some(x => RC.additional(x, obj.def).copyEach);   // T187: no cut, a copy each
    const cap = c0.x || cpE ? cands.length : Math.ceil((c0.generic || 0) / per);   // (T187: with an {X} the cut goes on to X: 601.2f)
    const exH = (obj.def.additional || []).some(x => RC.additional(x, obj.def).exileHand), tpA = (obj.def.additional || []).some(x => RC.additional(x, obj.def).tapAny), pick = exH ? this.pilot.chooseExileHandAny : tpA ? this.pilot.chooseTapAny : this.pilot.chooseSacAny;
    const picks = this.isHuman ? cands.slice() : (pick ? pick.call(this.pilot, this, cands, obj) || [] : []).filter(o => cands.includes(o));
    return picks.slice(0, cap);
  }
  /** A prepared creature casts a copy of the spell it carries, and stops being prepared. */
  castPrepared(obj) {
    const pd = obj.def.prepDef;
    // A copy of the spell is CAST (a spell on the stack: its targets are chosen now, "whenever you cast" hears it, it can be
    // countered); the copy ceases to exist when it leaves the stack (Game#move, castCopy). Its cost is the prepared spell's
    // with whatever raises or lowers the cost of spells (601.2f), paid as it is cast.
    const cp = this.newObj(copyFace(pd), 'gone');
    cp.isCopy = false; cp.castCopy = true; cp.copyOf = obj; cp.preparedOn = obj; cp.paidAs = pd.cost;
    const info = this.castable(cp, 'free');
    if (!info) { this.note(`    ${pd.name}: the copy cannot be cast`); return false; }
    obj.prepared = false; this.dirty();
    this.note(`cast ${pd.name} (prepared on ${obj.def.name})`);
    this.cast(cp, info);
    return true;
  }
  /**
   * What a spell costs when it is cast for a cost the game names in place of its mana cost (a prepared spell's, a sneak
   * cost): that cost, then cost increases and reductions as for any spell (601.2f).
   */
  namedCost(obj, base) { const was = obj.paidAs; obj.paidAs = base; try { return this.spellCost(obj, 'free'); } finally { obj.paidAs = was; } }
  /** The cost to cast the spell a prepared creature carries, as it stands now. */
  preparedCost(obj) {
    const face = copyFace(obj.def.prepDef);
    if (!obj._prep || obj._prep.def !== face) { obj._prep = this.newObj(face, 'gone'); obj._prep.castCopy = true; }
    return this.namedCost(obj._prep, obj.def.prepDef.cost);
  }
  /**
   * Lands this player may play from the graveyard now: every one under a standing permission (Crucible of Worlds; one a
   * turn for Muldrotha), and those a narrower one allows (Kagha: a land milled this turn, sharing its once a turn).
   */
  /** P15b: the top card of the library when a standing permission lets this player play it as a land ("you may play lands
   * from the top of your library"; "historic lands" only those: Crystal Skull), else null. */
  topLand() {
    const r = this.rules(), top = this.you.library[0];
    if (!top || !top.def.isLand) return null;
    return r.landsFromTop || (r.topLandTests || []).some(f => f(top.def)) || (r.topLandWhen || []).some(k => (!k.landTest || k.landTest(top.def)) && F.condition(this, k.when, { src: k.src }) === true) ? top : null;   // T20: "as long as …" (st.when)
  }
  gyLands() {
    const r = this.rules(), out = new Set();
    if (r.landsFromGraveyard && (r.gyLandFree || this.gyLandKey !== this.turnKey)) for (const o of this.you.graveyard) if (o.def.isLand) out.add(o);
    for (const k of r.gyLandPerms || []) {
      if (k.yourTurn && this.phase === 'opp') continue;
      if (k.once && (k.src.used || {})['cf' + k.id] === this.turnKey) continue;
      for (const o of this.you.graveyard) if (o.def.isLand && (!k.objTest || k.objTest(o, this))) out.add(o);
    }
    if (this.gyAllTurn != null && this.gyAllTurn === (this.table ? this.table.turnId() : this.turnKey)) for (const o of this.you.graveyard) if (o.def.isLand) out.add(o);   // P15e: Yawgmoth's Will
    // P15b: "You may play that card this turn" on a land put into the graveyard (Tablet of Discovery)
    for (const o of this.you.graveyard) if (o.gyPlayLand && o.gyCastUntil >= this.turnSeq && (!o.gyCastTurn || !this.table || o.gyCastTurn === this.table.turnId())) out.add(o);
    return [...out];
  }
  /** The zones this player played a card from this turn (a land played or a spell cast): Visions of Phyrexia, Spider-Man 2099. */
  notePlayFrom(z, cast) { const k = this.dmgKey(); if (!this.playFrom || this.playFrom.k !== k) this.playFrom = { k, zones: new Set(), cast: new Set() }; this.playFrom.zones.add(z); if (cast) this.playFrom.cast.add(z); }
  playLand(obj, opts) {
    // A modal double-faced card played as its land face.
    if (opts && opts.back && obj.def.backDef) { obj.frontDef = obj.def; obj.def = obj.def.backDef; }
    this.note(`play ${obj.def.name}${obj.zone !== 'hand' ? ' from ' + obj.zone : ''}`);
    this.notePlayFrom(obj.zone);
    if (obj.zone === 'graveyard' && obj.gyPlayLand && obj.gyCastUntil >= this.turnSeq) obj.gyCastUntil = 0;   // its own permission (Tablet of Discovery): no standing one used
    else if (obj.zone === 'graveyard') {
      const r = this.rules();
      if (r.landsFromGraveyard && (r.gyLandFree || this.gyLandKey !== this.turnKey)) this.gyLandKey = this.turnKey;
      else { const k = (r.gyLandPerms || []).find(x => (!x.objTest || x.objTest(obj, this)) && (x.src.used || {})['cf' + x.id] !== this.turnKey); if (k) { k.src.used = k.src.used || {}; k.src.used['cf' + k.id] = this.turnKey; if (k.gainRec) obj.castGain = { key: this.turnKey, rec: k.gainRec, src: k.src.def.name }; } }
    }
    const fromExile = obj.zone === 'exile';
    if (fromExile && obj.playGroup) { for (const o of this.you.exile) if (o !== obj && o.playGroup === obj.playGroup) o.playableUntil = 0; obj.playGroup = null; }   // T80: "play one of those cards": a land played ends the rest too
    this.you.landsPlayed++;
    this.move(obj, 'battlefield', { played: true });
    if (fromExile) this.emit('play_from_exile', { obj });
    // a land with two or more card types played (Dryad Arbor, an artifact land): "whenever you play a card with two or more card
    // types" (Rendmaw; read/trigger_cast_spell.js rd.playCard) hears it
    if (['artifact', 'creature', 'enchantment', 'land'].filter(t => obj.def.types.has(t)).length >= 2 && this.listens('cast_spell')) this.emit('play_card', { obj });
    this.flush();
  }

  // ── activated abilities ───────────────────────────────────────────────────
  /**
   * Why an activated ability's timing forbids it now (P11, read/activated.js rd.t): a plain reason, or null when it may be
   * activated. 602.5b/d: "Activate only as a sorcery" = your turn, a main phase, the stack empty; "only during your turn";
   * an upkeep or a combat step; "only once each turn" / "only once"; boast (only if it attacked this turn).
   */
  actTimingWhy(obj, rec, rd) {
    const t = rd.t, T = this.table, name = obj.def.name;
    const active = T ? T.active : (this.phase === 'opp' ? null : this);
    const mine = active === this;
    const ag = T ? T.active : this, inCombat = !!(ag && ag.phase === 'combat' && ag.combat);
    if (t.sorcery && T && !(mine && (this.phase === 'main1' || this.phase === 'main2') && T.stack.length === 0 && !this.combat) && !this.equipFlashNow(rec)) return `${name}'s ability can be activated only as a sorcery: in your own main phase with an empty stack`;
    if (t.yourTurn && !mine) return `${name}'s ability can be activated only during your turn`;
    if (t.oppTurn && mine) return `${name}'s ability can be activated only during an opponent's turn`;
    if (t.step === 'upkeep' && T && !(T.step === 'upkeep' && (t.stepOf === 'any' || (t.stepOf === 'you') === mine))) return `${name}'s ability can be activated only during ${t.stepOf === 'you' ? 'your' : t.stepOf === 'opp' ? "an opponent's" : 'an'} upkeep`;
    if (t.step === 'declare_blockers' && T && !(inCombat && T.step === 'blockers')) return `${name}'s ability can be activated only during the declare blockers step`;
    if (t.step === 'declare_attackers' && T && !(inCombat && T.step === 'attackers')) return `${name}'s ability can be activated only during the declare attackers step`;
    if (t.combat && T && !inCombat) return `${name}'s ability can be activated only during combat`;
    if (t.afterBlockers && T && !(inCombat && ag.combat.blocked)) return `${name}'s ability can be activated only after blockers are declared`;
    if (t.beforeBlockers && T && inCombat && ag.combat.blocked) return `${name}'s ability can be activated only before blockers are declared`;
    if (t.beforeAttackers && T && (ag && ((ag.phase === 'combat' && ag.combat && ag.combat.declared) || ag.phase === 'main2' || ag.phase === 'end' || (ag.combatsBegun && ag.phase !== 'combat' && !['untap', 'upkeep', 'draw', 'main1'].includes(ag.phase))))) return `${name}'s ability can be activated only before attackers are declared`;
    if (rd.boast && obj.attackedKey !== this.turnKey) return `${name}'s boast ability can be activated only if it attacked this turn`;
    obj.used = obj.used || {};
    if (t.once && obj.used['once' + rec.idx]) return `${name}'s ability can be activated only once`;
    if (t.onceTurn) {
      // Birgi: "Creatures you control can boast twice during each of your turns rather than once."
      const twice = rd.boast && this.isCreature(obj) && this.bf.some(o => !o.neutered && RA.boastTwice(o.def));
      if (twice ? (obj.used['n' + rec.idx + ':' + this.turnKey] || 0) >= 2 : obj.used['a' + rec.idx] === this.turnKey) return `${name}'s ability can be activated only once each turn`;
    }
    if (rd.exhaust && obj.exhausted && obj.exhausted[rec.idx] === (obj.moves || 0) && !this.exhaustAgainNow()) return `${name}'s exhaust ability has been activated already`;
    if (rd.powerup && obj.poweredUp && obj.poweredUp[rec.idx] === (obj.moves || 0)) return `${name}'s power-up ability has been activated already`;   // K4: once per object (400.7)
    return null;
  }
  /** A remove-counter cost (rd.counter) against this permanent: { kind, n } to remove, { energy } , or null when it can't be paid. */
  counterPay(obj, rc, x) {
    if (!rc) return null;
    if (rc.from) {
      // (P11b) "Remove a counter from a creature you control", "…two +1/+1 counters from among artifacts you control": the
      // permanents of yours that have such counters (rd.counter.from); "a" / "another" takes them all from one, "among" from any.
      const ok = k => rc.kinds ? rc.kinds.includes(k) : rc.kind === 'any' || k === rc.kind;
      const per = o => Object.entries(o.counters || {}).filter(([k, n]) => n > 0 && ok(k)).reduce((s, [, n]) => s + n, 0);
      const cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (!rc.from.another || o !== obj) && RA.fits(this, F, rc.from.f, o) && per(o) > 0);
      const most = rc.from.among ? cands.reduce((s, o) => s + per(o), 0) : Math.max(0, ...cands.map(per));
      const n = rc.x || rc.oneOrMore ? (x > 0 ? x : most) : rc.n;   // T324: "one or more": the AI all of them; the person picks (activate)
      if (!(n >= 1) || n > most) return null;
      return { from: rc.from, n, kind: rc.kind, kinds: rc.kinds || null, oneOrMore: !!rc.oneOrMore, xFrom: !!rc.x, most, cands: rc.from.among ? cands : cands.filter(o => per(o) >= n) };
    }
    if (rc.energy) { const pc = this.you.pcounters || {}; return (pc.energy || 0) >= rc.energy ? { energy: rc.energy } : null; }
    const cs = obj.counters || {};
    if (rc.x || rc.any || rc.all) { const have = cs[rc.kind] || 0, n = rc.all ? have : Math.max(0, x || 0); return n <= have ? { kind: rc.kind, n } : null; }
    let kind = rc.kind;
    if (kind === 'any') { kind = Object.keys(cs).filter(k => cs[k] >= rc.n).sort((a, b) => cs[b] - cs[a])[0]; if (!kind) return null; }
    return (cs[kind] || 0) >= rc.n ? { kind, n: rc.n } : null;
  }
  /** P54b: the reason a table rule makes this ability's life or creature-sacrifice cost unpayable, or null. */
  costBan(obj, a, c, rd) {
    const T = this.table; if (!T) return null; const mana = isManaAbility(a);
    if (c.life && T.costBanWhy(this, 'life', mana)) return T.costBanWhy(this, 'life', mana);
    const sacC = c.sacrifice && (((rd && rd.sacSelf) && this.isCreature(obj)) || ((c.sacrifice.types || []).includes('creature')));
    if (sacC && T.costBanWhy(this, 'sac', mana)) return T.costBanWhy(this, 'sac', mana);
    return null;
  }
  /** Can this ability be activated now? Returns { plan, x } or null. Every cost and timing word is read in read/activated.js (rd). */
  activatable(obj, rec) {
    const a = rec.a; let c = a.cost || {};
    const rd = RA.read(a, obj.def);
    // T158 (602.2): another player's permanent: only an ability any player may activate (read/any_activate.js; the activating
    // player pays and controls it); "but only during their draw step": the activating player's own draw step.
    const anyAct = RAA.of(a, obj.def);
    if (obj.zone === 'battlefield' && !rec.granted && !this.bf.includes(obj) && !anyAct) return null;
    if (anyAct && anyAct.oppsOnly && (this.bf.includes(obj) || obj.home === this)) return null;   // T162: "Only your opponents may activate this ability" (Soul Ransom)
    if (anyAct && anyAct.drawStep && !(this.table ? this.table.active === this && this.table.step === 'draw' : this.phase === 'draw')) return null;
    if (rd.elsewhere && rd.elsewhere !== 'equip' && !(rd.elsewhere === 'level' && rec.levelUp)) return null;   // crew, turning face up, …: their own paths (a Class's "Level N" is paid here)
    if (this.table && this.table.splitSecond() && !isManaAbility(a)) return null;                   // 702.61a
    if (this.table && this.table.cantActivateWhy(this, obj, a)) return null;                          // Linvala, Karn, Cursed Totem, Grand Abolisher
    if (obj.zone !== 'battlefield' || (!rec.granted && !this.active(obj, rec))) return null;
    if (a.onlyAttached && !(obj.attachedTo && obj.attachedTo.zone === 'battlefield')) return null;   // K8b reconfigure's unattach (702.151a): only while attached
    if (RKW.maxSpeedOff(this, obj.def, rec)) return null;   // K6b: a max speed ability exists only while its controller's speed is 4 (702.178a)
    if (rd.unread) { this.skip(obj.def.name, 'ability cost not modelled: ' + rd.unread); return null; }
    if (!isManaAbility(a) && !this.modesStartable(a.effects, obj, a.text)) return null;            // a modal ability with no mode that can be chosen (602.2b)
    // "Remove target attacking creature you control from combat" (Reconnaissance): no legal target outside combat.
    if (rd.aimAttacking && !(rd.aimAttacking.own ? this.bf : this.bf.concat(this.foreignBf())).some(o => o.attacking && this.isCreature(o))) return null;
    // "Equip commander {3}" (Commander's Plate): only while a commander is there to wear it; "Equip legendary creature {3}" likewise.
    // P38c: an equip ability (702.6a) only with a creature of ours it may go on — its qualifier read in read/keyword.js
    // (rdKw.equip: "Equip legendary creature", "Equip commander", "Equip Halfling", "Equip creature token"); an equip
    // wording that is not read is never activated (Game#audit records it).
    if (rd.equip && (a.effects || []).some(e => e.op === 'attach')) {
      const q = RKW.equipQualOf(obj.def, a.text);
      if (!q) return null;
      if (!this.bf.some(o => o !== obj && o !== obj.attachedTo && RKW.equipHost(this, q, o))) return null;
    }
    // "Counter target noncreature spell" / "…target red instant or sorcery spell": no such spell on the stack, no activation.
    { const cs = (a.effects || []).find(e => e.op === 'counter_spell' && e.rd && e.rd.form === 'target' && e.rd.spells && !e.rd.abilities);   // (read/counter_spell.js: a counter of spells only needs a spell to aim at)
      if (cs && this.table && !rd.parts.some(p => p.k === 'discard_mv_x' || p.k === 'energy_x') && !this.table.stack.some(it => it.kind === 'spell' && it.obj && it.obj.zone === 'stack' && effects.counterFits(cs, it, this))) return null; }
    // T59: "Prevent all damage that would be dealt by target instant or sorcery spell" (Hidden Retreat): a spell to aim at (601.2c)
    { const pv = (a.effects || []).find(e => e.op === 'prevent_damage' && e.rd && e.rd.from && e.rd.from.target && e.rd.from.spell);
      if (pv && this.table && !this.table.stack.some(it => it.kind === 'spell' && it.obj && it.obj !== obj && (!pv.rd.from.types || pv.rd.from.types.some(x => it.obj.def.types.has(x))))) return null; }
    // "Copy target instant or sorcery spell you control" (Twinning Staff): such a spell of ours on the stack to target (602.2b, 601.2c).
    { const ca = this.table && effects.copySpellAim({ statics: [{ a }], name: obj.def.name });
      if (ca && !effects.copyAimOnStack(this, ca, obj)) return null; }
    // An activated ability with a target ("Destroy target black creature", "Another target creature with power 2 or less …"): with no
    // creature that could be its target there is no activation (601.2c). T143: the data's trailing note on the target's words
    // ("attacking creature with flying (damage dealt by it)", Songstitcher) is not a quality of the creature.
    { const te = (a.effects || []).find(e => e.target && e.target.n_targets && e.target.object && e.target.who === 'any' && (e.target.object.types || []).length === 1 && e.target.object.types[0] === 'creature' && !e.target.object.all && !e.target.object.zone
        && !(e.op === 'fight' && e.rd && !e.rd.unread && e.rd.mutual && e.rd.vs));   // (T323: a fight read whole: Game#targetsAvailable asks its own targets)
      if (te && this.table && !this.bf.concat(this.foreignBf()).some(o => (o.home || this).isCreature(o) && (!te.target.object.other || o !== obj) && F.matches(this, Object.assign({}, te.target.object, { controller: null, other: false }, te.rd && te.rd.blockReq === 'tgt2' ? { text: null } : typeof te.target.object.text === 'string' && /\s*\([^)]*\)$/.test(te.target.object.text) ? { text: te.target.object.text.replace(/\s*\([^)]*\)$/, '') } : {}), o, obj) && effects.legalTarget(this, o, { src: obj }))) return null; }   // P54i: the data's 'blocks a second target creature' is the requirement, not a filter
    if (this.actTimingWhy(obj, rec, rd)) return null;
    let tapOther = null, extra = null, tapCands = null;
    const X = o => { extra = Object.assign(extra || {}, o); };
    if (rec.levelUp) { if ((obj.level || 1) !== rec.levelUp - 1) return null; }
    // Craft (702.167, k7d.js): exile this and the materials; a legal set must exist now.
    else if (rec.craft) {
      const cands = K7D.craftCands(this, obj, rec.craft), dflt = K7D.craftDefault(this, rec.craft, cands);
      if (!dflt) return null;
      X({ craftSpec: rec.craft, craftCands: cands, craftDflt: dflt });
    }
    if (rd.sacN) c = Object.assign({}, c, { sacrifice: null });             // "Sacrifice two artifacts": the words' count, not the data's one
    for (const p of rd.parts) switch (p.k) {
      case 'none': case 'boast': case 'exhaust': case 'waterbend': case 'sac_distinct': break;   // timing (actTimingWhy) or below
      case 'tap_others': {
        // "Tap an untapped creature you control" (Springleaf Drum), "Tap another creature you control" (station), "Tap two
        // untapped Elves you control" (Lathril). Tapping for a cost other than {T} ignores summoning sickness (302.6); the
        // source itself counts unless the cost says "another"/"other" or taps it with {T} as well.
        const all = this.bf.filter(o => !o.tapped && !o.phasedOut && o.zone === 'battlefield' && (o !== obj || (!p.another && !c.tap)) && RA.fits(this, F, p.f, o));
        // (P11b) "Tap X untapped artifacts you control": X chosen below (the AI: those that are no mana source; the person: up to all)
        if (p.x) { const spare = this.isHuman ? all : all.filter(o => o !== obj && !o.def.manaAbilities.length && !o.def.tokenMana); X({ tapX: { all, cands: spare, dflt: spare.length } }); break; }
        let cands = all;
        if (rd.station && !this.isHuman) {
          // The AI stations (K7d): not past its highest striation; before combat only with creatures that would not attack
          // (summoning-sick, defender); after combat with any; one creature a turn per permanent (policy, not a rule).
          const top = Math.max(0, ...((obj.def.stationTiers || []).map(t => t.n)));
          if (top && K7D.charged(obj, top)) return null;
          if (obj.used && obj.used['a' + rec.idx] === this.turnKey) return null;
          cands = all.filter(o => this.chars(o).power > 0 && (this.phase === 'main2' || o.sick || this.hasKw(o, 'defender')));
        }
        // AI order: the ones doing the least otherwise (summoning-sick first, then the weakest; station: the strongest).
        const pw = o => this.isCreature(o) ? this.chars(o).power : -1;
        cands = cands.slice().sort((x, y) => (y.sick ? 1 : 0) - (x.sick ? 1 : 0) || (rd.station ? pw(y) - pw(x) : pw(x) - pw(y)));
        if (cands.length < p.n) return null;
        tapOther = [].concat(tapOther || [], cands.slice(0, p.n)); tapCands = { n: p.n, cands: all };
        if (p.n === 1 && !Array.isArray(tapCands.cands)) tapCands.cands = all;
        break;
      }
      // (P11b) "Tap enchanted creature" (Veteran's Voice, Earthlore): the permanent this Aura enchants, untapped (tapping for a cost other
      // than {T} ignores summoning sickness, 302.6)
      case 'tap_host': { const h = obj.attachedTo; if (!h || h.zone !== 'battlefield' || h.tapped || h.phasedOut) return null; X({ tapHost: h }); break; }
      case 'untap_others': {
        // "Untap a tapped creature you control" / "Untap two tapped creatures you control" (Halo Fountain): that many of your
        // tapped permanents of that kind (not this one) are untapped as the cost is paid (601.2h, 602.2b). Fewer, and it can't be activated.
        const cands = this.bf.filter(o => o !== obj && o.tapped && !o.phasedOut && RA.fits(this, F, p.f, o)).sort((x, y) => this.chars(y).power - this.chars(x).power);
        if (cands.length < p.n) return null;
        X({ untapOthers: cands.slice(0, p.n), untapCands: { n: p.n, cands } });
        break;
      }
      case 'craft_art': {
        // Craft with artifact: this and one other artifact (a card from the graveyard first, else the least of yours in play).
        const gy = this.you.graveyard.filter(o => o.def.types.has('artifact')).sort((x, y) => x.def.mv - y.def.mv)[0];
        const bf = this.bf.filter(o => o !== obj && o.def.types.has('artifact') && !o.isToken).sort((x, y) => x.def.mv - y.def.mv)[0] || this.bf.find(o => o !== obj && o.def.types.has('artifact'));
        if (!gy && !bf) return null;
        X(gy ? { exileSelf: true, exileCard: gy, craft: true } : { exileSelf: true, exileMat: bf, craft: true });
        break;
      }
      case 'exert': X({ exert: true }); break;
      case 'counter_self':
        // "Put a -1/-1 counter on this creature: Untap this creature." (Devoted Druid): not when it would die of it (AI).
        if (p.kind === '-1/-1') { const ch = this.chars(obj); if (!this.isHuman && ch.toughness - (obj.damage || 0) <= 1 && !(this.pilot.willDie && this.pilot.willDie(this, obj))) return null; X({ counterSelf: true }); }
        else X({ counterSelfKind: p.kind });
        break;
      case 'exile_self': X({ exileSelf: true }); break;
      case 'return_self': X({ returnSelf: true }); break;
      case 'bottom_self': X({ bottomSelf: true }); break;   // T215 (Timestream Navigator)
      // "Sacrifice this creature" named in the words: the data also carries it as the sacrifice itself; with a second thing
      // named (Kyscu Drake: "…and a creature named Spitting Drake") this one is paid in addition to it.
      case 'sac_self': if (p.paidHere || (c.sacrifice && !rd.sacSelf)) X({ sacSelfToo: true }); break;
      // a granted ability's cost that names the permanent giving it ("{T}, Sacrifice Blazing Torch: …", "Unattach Heartseeker")
      case 'sac_granter': case 'unattach_granter': case 'exile_granter': { const gr = rec.granter; if (!gr || gr.zone !== 'battlefield' || (p.k === 'unattach_granter' && gr.attachedTo !== obj)) return null; X(p.k === 'sac_granter' ? { sacGranter: gr } : p.k === 'exile_granter' ? { exileGranter: gr } : { unattachGranter: gr }); break; }
      case 'sac_n': {
        const cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && RA.fits(this, F, p.f, o) && !((c.tap || p.f.other) && o === obj));
        if (cands.length < p.n) return null;
        // FIX5: several pieces ("a Swamp and a Forest", "this creature and another green creature"): each its own group, paid
        // with different permanents (118.3): a way to pay them all must exist now
        const groups = ((extra && extra.sacNs) || []).concat([{ n: p.n, cands }]);
        if (!sacGroupsPlan(groups)) return null;
        X({ sacN: groups[0], sacNs: groups });
        break;
      }
      case 'discard_hand': X({ discardHand: true }); break;      // paid with any hand, an empty one too (nothing is discarded)
      // "Discard a card at random" (Amok, Pyromancy): the game's rng picks the card as the cost is paid; with no card in hand the
      // cost cannot be paid (602.2b, 118.3).
      case 'discard_random': if (!this.you.hand.length) return null; X({ discardRandom: true }); break;
      case 'discard_kind': {
        // "Discard a land card" / "Discard a creature card" / "Discard two cards" (Lluwen, Survival of the Fittest).
        const only = o => RA.cardWordsOk(p.words, o);
        if (this.you.hand.filter(only).length < p.n) return null;
        X({ discardN: p.n, discardOnly: p.words.length ? only : null });
        break;
      }
      case 'gy_exile': {
        // "Exile N cards from your graveyard" (of a kind; "…and this creature"; X, chosen as it is activated).
        const cands = this.you.graveyard.filter(o => o !== obj && gyKindOk(p.kind, o));
        if (!p.x && cands.length < p.n) return null;
        X({ gyExile: { n: p.n, x: !!p.x, kind: p.kind, cands }, exileSelf: p.self || (extra && extra.exileSelf) });
        break;
      }
      case 'exile_card': {
        const words = p.words;
        const ok = o => words.every(w => w === 'nonland' ? !o.def.isLand : w === 'instant' || w === 'sorcery' ? (words.includes('instant') && o.def.types.has('instant')) || (words.includes('sorcery') && o.def.types.has('sorcery')) : o.def.types.has(w) || o.def.subLc.includes(w));
        const cands = this.you[p.zone].filter(o => o !== obj && ok(o));
        if (!cands.length) return null;
        // Jhoira: "exile a nonland card from your hand: put four time counters on it; it gains suspend" — a big spell cast later for free.
        const sus = p.zone === 'hand' && (a.effects || []).some(e => e.op === 'put_counter' && /time/i.test(e.counter_kind || ''));
        if (sus) {
          const lands = this.bf.filter(o => o.def.isLand).length;
          const big = cands.filter(o => !o.def.isLand && o.def.mv >= Math.max(4, lands + 2)).sort((x, y) => y.def.mv - x.def.mv)[0];
          if (!big && !this.isHuman) return null;
          X({ exileCard: big || cands[0], suspendIt: true });
        } else {
          const pick = p.zone === 'hand' ? this.pilot.chooseDiscard(this, 1, null, { only: ok })[0] : this.pilot.chooseExileFromGraveyard(this, cands, 1)[0];
          if (!pick) return null;
          if (p.zone === 'hand' && !this.isHuman && !this.pilot.wantsDiscard(this, 1)) return null;   // a card the hand needs is not exiled for this
          X({ exileCard: pick });
        }
        break;
      }
      // T324: "Exile an artifact card with mana value X from your graveyard" (Osgir): the mana values there are the X that can be
      // paid (the AI the largest it can afford; with {X} in the mana cost the same X, below)
      case 'gy_mv_x': {
        const mvs = [...new Set(this.you.graveyard.filter(o => o !== obj && gyKindOk(p.kind, o)).map(o => o.def.mv || 0))].sort((p1, p2) => p2 - p1);
        if (!mvs.length) return null;
        X({ gyMvX: { mvs, kind: p.kind, st: { x: mvs[0] } } }); break;
      }
      // T324: "Exile two creature cards from a single graveyard" (Night Soil): some one player's graveyard holds n of that kind
      case 'gy_exile_single': {
        const gys = (this.table ? this.table.games : [this]).map(h => ({ h, cands: h.you.graveyard.filter(o => o !== obj && gyKindOk(p.kind, o)) })).filter(x => x.cands.length >= p.n);
        if (!gys.length) return null;
        X({ gyExileSingle: { n: p.n, kind: p.kind, gys } }); break;
      }
      // T344: "Reveal the player you chose" (Stalking Leonin): this permanent's choice; none made, no activation
      case 'reveal_choice': { const v = obj[p.key]; if (v == null || (p.key === 'chosenPlayer' && v !== this && !(v.game || v.you))) return null; X({ revealChoice: p.key }); break; }
      // T324: "Put a creature card exiled with this permanent into its owner's graveyard" (Shelob): a card this permanent exiled
      case 'exiled_to_gy': {
        const cands = (this.table ? this.table.games : [this]).flatMap(h => h.you.exile.filter(o => o.zone === 'exile' && o.exiledWith === obj && !o.viaExiledWith && gyKindOk(p.kind, o)));
        if (!cands.length) return null;
        X({ exiledToGy: { kind: p.kind } }); break;
      }
      // (P11c) "Exile the top [creature] card of your graveyard": the card put there last (of that kind); none, no activation
      case 'kwact': if (!require('./kwaction').can(this, p)) return null; X({ kwact: p }); break;   // T10: forage / collect evidence N as a cost
      case 'gy_top': { const top = this.you.graveyard.filter(o => o !== obj && gyKindOk(p.kind, o)).pop(); if (!top) return null; X({ exileCard: top }); break; }
      case 'exile_top': if (this.you.library.length < p.n) return null; X({ exileTop: p.n }); break;
      case 'mill': if (this.you.library.length < p.n) return null; X({ mill: p.n }); break;
      case 'energy': if (((this.you.pcounters || {}).energy || 0) < p.n) return null; X({ energy: p.n }); break;
      case 'life': if (this.you.life < p.n || this.lifeFrozen() || (!this.isHuman && this.you.life <= p.n)) return null; X({ life: p.n }); break;
      // (P11b) "Pay half your life, rounded up": the amount as it is paid (119.4: always payable; 119.8: not while life can't change)
      case 'life_half': {
        const n = Math.ceil(Math.max(0, this.you.life) / 2);
        if ((n > 0 && this.lifeFrozen()) || (this.table && this.table.costBanWhy(this, 'life', isManaAbility(a))) || (!this.isHuman && this.you.life - n < 10)) return null;
        X({ lifeHalf: true }); break;
      }
      // (P11b) grandeur: "Discard another card named <this>" (a card in hand with this permanent's name)
      case 'discard_named': { const only = o => o !== obj && o.def.name === obj.def.name; if (!this.you.hand.some(only)) return null; X({ discardN: 1, discardOnly: only }); break; }
      // (P11b) "Put a card from your hand on top of your library": any card in hand
      case 'hand_top': if (this.you.hand.length < p.n || (!this.isHuman && this.pilot.wantsDiscard && !this.pilot.wantsDiscard(this, p.n))) return null; X({ handTop: p.n }); break;
      // (P11b) "Exile a creature you control" (The Soul Stone, Altar of Bhaal): a permanent of yours of that kind, exiled as the cost is paid
      case 'exile_own': {
        const cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (!p.another || o !== obj) && RA.fits(this, F, p.f, o));
        if (cands.length < p.n || (!this.isHuman && !cands.some(o => o !== obj && !o.isCommander))) return null;
        X({ exileOwn: { n: p.n, cands } }); break;
      }
      // T15: blight N as a cost: N -1/-1 counters on a creature you control (the controller picks as it is paid; the AI only
      // one that survives them)
      case 'blight': {
        const cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && this.isCreature(o));
        const ok = this.isHuman ? cands : cands.filter(o => this.chars(o).toughness - (o.damage || 0) > p.n);
        if (!ok.length) return null;
        X({ blight: { n: p.n, cands } }); break;
      }
      // T15: "Pay X {E}" — X no more than the energy you have; the AI takes the largest X that leaves a legal target ("with mana
      // value X"); the person is asked as it is paid (activate)
      case 'energy_x': {
        const E = Math.max(0, (this.you.pcounters || {}).energy || 0);
        let dflt = E;
        if (/\bmana value x\b/i.test(a.text || '')) { const was = this._runX; dflt = null; try { for (let k = E; k >= 0; k--) { this._runX = k; if (this.targetsAvailable(a.effects || [], obj, { words: a.text || '' })) { dflt = k; break; } } } finally { this._runX = was; } }
        if (dflt == null || (!this.isHuman && dflt < 1)) return null;
        X({ energyX: { max: E, dflt } }); break;
      }
      case 'life_x': X({ lifeX: true }); break;
      case 'discard_mv_x': {
        // T15: the mana values in hand are the X that can be paid; the AI takes the largest that leaves a legal target ("target
        // spell with mana value X"); with {X} in the mana cost the same X (below)
        const mvs = [...new Set(this.you.hand.filter(o => o !== obj).map(o => o.def.mv || 0))].sort((p1, p2) => p2 - p1);
        if (!mvs.length) return null;
        let dflt = mvs[0];
        if (/\bwith mana value x\b/i.test(String(a.text || '').split(':').slice(1).join(':'))) { const was = this._runX; dflt = null; try { for (const k of mvs) { this._runX = k; if (this.targetsAvailable(a.effects || [], obj, { words: a.text || '' })) { dflt = k; break; } } } finally { this._runX = was; } }
        if (dflt == null) return null;
        const st = { x: dflt };
        X({ discardMvX: { mvs, st }, discardN: 1, discardOnly: o => o !== obj && (o.def.mv || 0) === st.x }); break;
      }                                                 // with {X} in the mana cost: the same X (below)
      case 'discard_x': {
        const hand = this.you.hand.filter(o => o !== obj);
        if (!hand.length) return null;
        X({ discardX: { max: hand.length, dflt: hand.length } }); break;
      }
      case 'process_opp': {   // T54: a card an opponent owns in exile (the real card: not a stand-in of Game#syncExiledWith)
        const cands = this.table ? this.table.games.filter(h => h !== this).flatMap(h => h.you.exile.filter(o => o.zone === 'exile' && !o.viaExiledWith)) : [];
        if (!cands.length) return null;
        X({ processOpp: cands }); break;
      }
      case 'reveal_x': {   // T54: "Reveal X <colour> cards from your hand" (X may be 0)
        const cands = this.you.hand.filter(o => o !== obj && (o.def.colors || []).includes(p.colour));
        X({ revealX: { colour: p.colour, max: cands.length, dflt: cands.length } }); break;
      }
      case 'life_identity': { const n = (this.identity || '').replace(/C/g, '').length; if (this.you.life < n || (!this.isHuman && this.you.life <= n + 10)) return null; X({ life: n }); break; }
      case 'return_own': {
        // "Return a land you control to its owner's hand" (Meloku), "Return a Forest you control …" (Quirion Ranger), "…an Elf" (Wirewood Symbiote).
        const cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && RA.fits(this, F, p.f, o));
        if (cands.length < p.n) return null;
        X({ returnOwn: { n: p.n, cands, f: p.f } });
        break;
      }
      case 'sac_x': {
        // "Sacrifice X artifacts: Return target creature card with power X or less from your graveyard" (Ruthless Technomancer):
        // X is the power of the creature worth bringing back (never 0), paid with that many.
        const kind = p.kind;
        // (T138: a subtype too, "Sacrifice X Clues" (Lonis, Cryptozoologist); and X is the creature card's power only for an
        // ability that returns one: otherwise any X from 1 to the number it can sacrifice, the AI's default all of them)
        // (T263 oneOrMore, "Sacrifice one or more artifacts", Radiant Lotus: this one too when it is of that kind; the AI's default one)
        const cands = this.bf.filter(o => (o !== obj || p.oneOrMore) && o.zone === 'battlefield' && !o.phasedOut && (kind === 'permanent' || (kind === 'creature' ? this.isCreature(o) : kind === 'land' ? o.def.isLand : o.def.types.has(kind) || F.hasSub(this, o, kind))));
        if (!(a.effects || []).some(e => e && (e.op === 'reanimate' || e.op === 'return_from_gy'))) {
          if (!cands.length) return null;
          X({ sacX: cands, sacKind: kind, sacXDflt: p.oneOrMore ? 1 : cands.length, sacXMax: cands.length, sacWay: !!p.oneOrMore }); c = Object.assign({}, c, { sacrifice: null }); break;
        }
        const fits = this.you.graveyard.filter(o => o.def.isCreature && Math.max(1, o.def.basePower || 0) <= cands.length).sort((x, y) => (y.def.mv - x.def.mv) || ((x.def.basePower || 0) - (y.def.basePower || 0)));
        if (!fits.length) return null;
        X({ sacX: cands, sacKind: kind, sacXDflt: Math.max(1, fits[0].def.basePower || 0), sacXMax: cands.length });
        c = Object.assign({}, c, { sacrifice: null });
        break;
      }
      case 'exile_art_x': {
        // "Exile one or more other artifacts you control with total mana value X" (Fabrication Foundry): X is what was exiled; the
        // ability needs a target with mana value X or less for some choice (602.2b), so an artifact card that the exile can reach.
        const cands = this.bf.filter(o => o !== obj && o.zone === 'battlefield' && o.def.types.has('artifact'));
        const most = cands.reduce((n, o) => n + (o.def.mv || 0), 0);
        if (!cands.length || !this.you.graveyard.some(o => o.def.types.has('artifact') && (o.def.mv || 0) <= most)) return null;
        X({ exileArtX: { cands } });
        break;
      }
      case 'untap_self':
        // {Q} (107.6): untap this permanent as a cost. It must be tapped; a creature's {Q} waits out summoning sickness like {T} (302.6).
        if (!obj.tapped || (this.isCreature(obj) && obj.sick && !this.hasKw(obj, 'haste') && !this._hasteActs())) return null;
        X({ untapSelf: true });
        break;
      default: this.skip(obj.def.name, 'ability cost not modelled: ' + p.k); return null;
    }
    // An ability that targets a card in a graveyard ("exile target land card from a graveyard") with none there: no activation (602.2b).
    // (a filter that reads X — "mana value X or less", X set by the cost (Fabrication Foundry) — is checked with its cost instead)
    if ((a.effects || []).some(e => e.target && e.target.n_targets && e.target.object && !e.target.object.all && (e.target.object.zone === 'graveyard' || (e.zone_from === 'graveyard' && !(e.rd && e.rd.whenDies))) && RA.saysTarget(e) && !/\bX\b/.test(JSON.stringify(e.target.object))) && !this.targetsAvailable(a.effects, obj)) return null;
    // A cost that costs a card or a land is never paid for an ability with no legal target (602.2b: targets are chosen first; none, no activation).
    if (extra && (extra.blight || extra.discardRandom || extra.returnOwn || extra.sacN || extra.exileTop || extra.exileOwn || extra.handTop || extra.lifeHalf || (extra.discardN && extra.discardOnly))) {
      { // T15: an X chosen by the cost (energy, a discarded card's mana value) is the X the targets are checked with
        const px = extra && (extra.discardMvX ? extra.discardMvX.st.x : extra.energyX ? extra.energyX.dflt : null), was = this._runX;
        if (px != null) this._runX = px;
        // T326: an {X} in the mana cost is not chosen yet: any card that X could be (Tameshi's "mana value X or less", filter.js _xOpen)
        const xo = this._xOpen; if (px == null && /\{x\}/i.test(String(c.mana || ''))) this._xOpen = this.available({ abilityOf: obj, rec });
        try { if (!this.targetsAvailable(a.effects, obj)) return null; } finally { this._runX = was; this._xOpen = xo; } }
      if ((a.effects || []).some(e => e.op === 'counter_spell') && !(this.table && this.table.stack.some(it => it.kind === 'spell' && it.obj !== obj))) return null;
    }
    // "Activate only if you have no cards in hand" / "…if you created a token this turn" (the condition reader, read/branch.js).
    if (this.activationCondition(obj, a) === false) return null;
    // A free ability: once a turn for the AI (a loop guard, not a rule); one with a real cost (a -1/-1 counter: Devoted Druid) as often as it is paid.
    const empty = !c.mana && !c.tap && !c.sacrifice && !c.discard && !c.life && !c.remove_counter && !rd.counter && !tapOther && !(extra && Object.keys(extra).length);
    obj.used = obj.used || {};
    if (empty && !this.isHuman && obj.used['a' + rec.idx] === this.turnKey) return null;
    if ((obj.used['n' + rec.idx + ':' + this.turnKey] || 0) >= 40) return null;
    if (c.tap && !this.canTapForCost(obj)) return null;
    let x = 0;
    // Remove counters (rd.counter): from this permanent; X / "any number of" chosen as it is activated.
    let rc = null;
    if ((c.remove_counter && !rd.parts.some(p => p.fromRc)) || rd.counter) {   // (T15: or read from the cost's words, rd.counter; T324: not "X energy", the energy_x piece)
      const spec = rd.counter;
      if (spec && spec.from) { rc = this.counterPay(obj, spec); if (!rc) return null; if (spec.x) x = rc.n; }   // (P11b) from other permanents of yours
      else if (spec && (spec.x || spec.any)) {
        const have = ((obj.counters || {})[spec.kind] || 0);
        let n = have;
        if (this.pilot.chooseCostX) n = this.pilot.chooseCostX(this, obj, a, have, { kind: 'counters', counter: spec.kind, min: spec.x ? 1 : 0 });
        if (!(n >= (spec.x ? 1 : 0)) || n > have) return null;
        if (spec.x) x = n;
        rc = { kind: spec.kind, n, any: !!spec.any && !this.pilot.chooseCostX, have };   // T15: "any number of": how many is chosen as it is paid (activate)
      } else { rc = this.counterPay(obj, spec); if (!rc) return null; }
    }
    if (c.discard && !(extra && extra.discardN) && this.you.hand.length < c.discard) return null;
    if (this.table && this.costBan(obj, a, c, rd)) return null;                                     // P54b: Karn's Sylex, Angel of Jubilation
    if (c.life && (this.you.life < c.life || (!this.isHuman && this.you.life <= c.life) || this.lifeFrozen())) return null;        // 119.4; 119.8: no life to pay while your life total can't change
    let sac = null;
    { const sd = rd.parts.find(p => p.k === 'sac_distinct');
      if (sd) {
        // "Sacrifice three artifact tokens with different names" (Transmutation Font): n permanents, no two with the same name.
        const cands = this.bf.filter(o => o.isToken && o.zone === 'battlefield' && (!sd.type || o.def.types.has(sd.type)) && !(c.tap && o === obj));
        if (new Set(cands.map(o => o.def.name)).size < sd.n) return null;
        X({ sacDistinct: { n: sd.n, cands } });
      } else if (c.sacrifice) {
        if (rd.sacSelf) sac = [obj];
        else { const cands = F.select(this, c.sacrifice, obj); if (!cands.length) return null; sac = cands; }
      } }
    let cost = parseCost(c.mana);
    if (rd.equip && (a.effects || []).some(e => e.op === 'attach')) {
      const fr = this.equipFreeNow(); if (fr) { cost.generic = 0; cost.pips = []; X({ forge: fr }); }
      else cost.generic = Math.max(0, cost.generic - this.abilityCut('equip', obj));
    }
    // T312: "Boast / Exhaust abilities you activate cost {1} less" (read/activated.js othersCuts) were read and never taken off
    if (rd.boast || rd.exhaust) cost.generic = Math.max(0, cost.generic - this.abilityCut(rd.boast ? 'boast' : 'exhaust', obj));
    // K4 power-up: "Reduce the cost by its mana cost if it entered this turn": its generic part off the generic, each coloured
    // or hybrid symbol off one equal symbol (a symbol the cost lacks reduces nothing, 118.7c)
    if (rd.powerup && obj.zone === 'battlefield' && obj.enteredTid === (this.table ? this.table.turnId() : this.turnKey)) {
      const mc = obj.def.cost || { generic: 0, pips: [] };
      cost.generic = Math.max(0, cost.generic - (mc.generic || 0));
      for (const p of mc.pips || []) { const i = cost.pips.indexOf(p); if (i >= 0) cost.pips.splice(i, 1); }
    }
    // "This ability costs {1} less to activate …" (rd.cut): for each …, if …, during your turn, for each colour of its target.
    if (rd.cut) {
      if (rd.cut.colours) {
        // Dragonfire Blade: the target is chosen as it is activated, so the cost is that creature's. Here: the most colourful one
        // (the person picks at a live table: driver activateIntent, with equipBase).
        const att = (a.effects || []).find(e => e.op === 'attach'), f = att && att.target && att.target.object;
        const hosts = this.bf.filter(o => o !== obj && o !== obj.attachedTo && this.isCreature(o) && (!f || F.matches(this, Object.assign({}, f, { controller: null }), o, obj)));
        if (!hosts.length) return null;
        const best = hosts.slice().sort((p, q) => this.colorCount(q) - this.colorCount(p))[0];
        X({ equipBase: cloneCost(cost), equipHosts: hosts, equipHost: best });
        cost.generic = Math.max(0, cost.generic - rd.cut.n * this.colorCount(best));
      } else cost.generic = Math.max(0, cost.generic - this.abilityCutOf(obj, rd.cut));
    }
    // T319: "This ability costs {1} more to activate for each card in your hand" (Loreseeker's Stone; read/activated.js moreOf):
    // the hand as the cost is figured (601.2f via 602.2b)
    if (rd.more && rd.more.hand) cost.generic += rd.more.n * this.you.hand.length;
    // "Equip abilities you activate that target this creature cost {2} less" (read/cost.js equip_target): the cost follows the
    // creature chosen as the target, as with Dragonfire Blade above (Game#equipHostCost). The AI's host: the cheapest to equip
    // (ties: the pilot's order); the person picks at a live table (driver activateIntent, with equipBase).
    if (rd.equip && (a.effects || []).some(e => e.op === 'attach') && this.equipTargetCuts().length) {
      const base = (extra && extra.equipBase) || cloneCost(cost);
      const att = (a.effects || []).find(e => e.op === 'attach'), f = att && att.target && att.target.object;
      const hosts = (extra && extra.equipHosts) || this.bf.filter(o => o !== obj && o !== obj.attachedTo && this.isCreature(o) && (!f || F.matches(this, Object.assign({}, f, { controller: null }), o, obj)));
      if (!hosts.length) return null;
      const mv = h => { const k = this.equipHostCost(base, rd, h); return k.generic + k.pips.length; };
      const best = hosts.slice().sort((p, q) => mv(p) - mv(q))[0];
      X({ equipBase: base, equipHosts: hosts, equipHost: best });
      cost.generic = this.equipHostCost(base, rd, best).generic;
    }
    { const gc = this.groupAbilityCut(obj, 1, isManaAbility(a)); if (gc && cost.generic + cost.pips.length > 1) cost.generic = Math.max(0, cost.generic - Math.min(gc, cost.generic + cost.pips.length - 1)); }   // (Training Grounds: never below one mana)
    { const g0 = this.groupAbilityCut(obj, 0); if (g0) cost.generic = Math.max(0, cost.generic - g0); }   // (Blossoming Tortoise: no floor, generic only)
    const gyX = extra && extra.gyExile && extra.gyExile.x ? extra.gyExile : null;    // "Exile X cards from your graveyard"
    if (cost.x) {
      x = Math.floor((this.available({ abilityOf: obj, rec }) - cost.generic - cost.pips.length - (c.tap && this.sourcesFor(null).some(s => s.obj === obj) ? 1 : 0)) / cost.x);
      if (gyX) x = Math.min(x, gyX.cands.length);
      if (gyX && this.pilot.chooseGyX) x = this.pilot.chooseGyX(this, obj, a, x, gyX);
      if (extra && extra.discardMvX) { const fit = extra.discardMvX.mvs.filter(k => k <= x && k >= 1); x = fit.length ? fit[0] : 0; extra.discardMvX.st.x = x; extra.discardMvX.fixed = true; }   // T15: {X} and a discarded card of mana value X (Knollspine)
      if (extra && extra.gyMvX) { const fit = extra.gyMvX.mvs.filter(k => k <= x); if (!fit.length) return null; x = fit[0]; extra.gyMvX.st.x = x; }   // T324: {X} and an exiled card of mana value X (Osgir)
      if (extra && extra.lifeX) x = this.lifeFrozen() ? 0 : Math.min(x, this.isHuman ? this.you.life : this.you.life - 10);   // T15: "Pay X life" (119.4)
      // (T27: X may be 0 (107.3; Steel Hellkite's X=0 takes the tokens): the person's seat may choose it; the AI never activates for nothing)
      if (x < (gyX && !this.pilot.chooseGyX ? 0 : this.isHuman ? 0 : 1)) return null; cost.generic += x * cost.x;
    }
    else if (gyX) { x = gyX.cands.length; if (this.pilot.chooseGyX) { x = this.pilot.chooseGyX(this, obj, a, x, gyX); if (!(x >= 1)) return null; } }
    // (P11b) "Tap X untapped …": with an {X} in the mana cost too (Necron Overlord) the same X, no more than there are to tap
    { const tx = extra && extra.tapX;
      if (tx) {
        if (cost.x) { const less = Math.max(0, x - tx.cands.length); if (less) { cost.generic -= less * cost.x; x -= less; } if (x < 1) return null; }
        else if (!gyX) x = tx.dflt;
        if (x > tx.all.length) return null;
        if (!this.isHuman && x < 1) return null;           // (the AI: an ability for X = 0 is not worth it)
        if (x > 0) { tapOther = [].concat(tapOther || [], tx.cands.slice(0, x)); tapCands = { n: x, cands: tx.all }; }
      } }
    // T188: "Abilities your opponents activate that target a Merfolk you control cost {2} more" (Kopala; read/cost.js scope
    // 'target' ability): the tax is paid, or the ability may not target what it names (601.2f; Game#activate obj.abTargetAvoid).
    // The AI pays only when no other target is left; the person is asked (driver activateIntent)
    { const tt = this.abilityTargetTax(obj, a);
      if (tt) { const was = obj.abTargetAvoid; let free = false;
        obj.abTargetAvoid = tt.fits; try { free = this.targetsAvailable(a.effects || [], obj, { words: a.text || '' }); } finally { obj.abTargetAvoid = was; }
        if (!free) cost.generic += tt.n;
        X({ abTax: { n: tt.n, fits: tt.fits, paid: !free, free } }); } }
    // T238: "Activated abilities cost {2} more to activate unless they're mana abilities" (Suppression Field), Tithe Taker's
    // during its controller's turn (Table#actTax; 601.2f via 602.2b)
    { const at = this.table ? this.table.actTax(this, a) : 0; if (at) { cost = cloneCost(cost); cost.generic += at; X({ actTax: at }); } }
    // "You may spend mana as though it were mana of any color [to activate abilities of creatures you control]" (read/spend_any.js)
    { const sa = this.spendAnyFor('activate', obj.def, obj, rec); if (sa) cost = SA.widen(cost, sa.anyType); }
    // Tapping the source for its own ability removes it as a mana source.
    const srcs = c.tap ? this.sourcesFor({ abilityOf: obj, rec }).filter(s => s.obj !== obj) : this.sourcesFor({ abilityOf: obj, rec });
    // T122: floating mana restricted to this ability's kind pays it (poolOk); a source that makes one colour of a choice
    // (Shang-Chi's "two mana of any one color", Gilded Lotus) is tried in each colour, as for a spell (_planLinked)
    const aOn = { abilityOf: obj, rec };
    cost = cloneCost(cost); this.lifePips(cost);   // T105 (K'rrik)
    if (cost.phy && cost.phy.length) { cost = this.phyChoice(cost, obj, k => this._planLinked(k, srcs, aOn)); if (!cost) return null; }
    if (cost.life && c.life && cost.life + c.life >= this.you.life + (this.isHuman ? 1 : 0)) return null;
    let plan = this._planLinked(cost, srcs, aOn);
    // Waterbend: artifacts and creatures may be tapped to help, each paying for {1}.
    if (!plan && rd.waterbend && cost.generic > 0) {
      const help = this.waterHelpers(obj);
      for (let k = 1; k <= Math.min(help.length, cost.generic) && !plan; k++) {
        const less = cloneCost(cost); less.generic -= k;
        plan = this._planLinked(less, srcs, aOn);
        if (plan) tapOther = [].concat(tapOther || [], help.slice(0, k));
      }
    }
    if (!plan) return null;
    return { plan, x, sac, cost, tapOther, tapCands, extra, rc, selfSac: !!sac && sac.length === 1 && sac[0] === obj && rd.sacSelf };
  }
  /** rd.cut's amount now: {N} times the count ("for each …"), or {N} when its condition holds ("if …", "during your turn"). */
  abilityCutOf(obj, cut) {
    if (cut.power) return obj.zone === 'battlefield' && this.isCreature(obj) ? Math.max(0, this.chars(obj).power) : 0;   // T42: "where X is this creature's power"
    if (cut.landNames) return new Set(this.bf.filter(o => o.zone === 'battlefield' && this.isLandObj(o)).map(o => o.def.name)).size;   // T126: differently named lands you control
    if (cut.yourTurn) return (this.table ? this.table.active === this : this.phase !== 'opp') ? cut.n : 0;
    if (!cut.each && !cut.cond) return cut.n;
    if (cut.pc) return cut.n * ((this.you.pcounters || {})[cut.pc] || 0);
    if (cut.selfCtr) return cut.n * ((obj.counters || {})[cut.selfCtr] || 0);   // T324: "for each pressure counter on this artifact"
    if (cut.f) return cut.n * this.bf.filter(o => (!cut.other || o !== obj) && RA.fits(this, F, cut.f, o)).length;
    const e = cut.eff;
    if (!e) return 0;
    if (cut.cond) { const r = e.condition ? F.condition(this, e.condition, { src: obj }) : F.condition(this, { text: cut.cond }, { src: obj }); if (r === null) this.skip(obj.def.name, 'ability cost reduction not read: ' + cut.cond); return r ? cut.n : 0; }
    const q = F.quantity(this, e.n || e.amount, { src: obj, abilityText: e.text || '' }, null);
    if (q == null) { this.skip(obj.def.name, 'ability cost reduction not read: ' + cut.each); return 0; }
    return q;
  }
  /** The lands this player controls (tapped or not): what "Return a land you control to its owner's hand" can return. */
  returnLandCands() { return this.bf.filter(o => o.zone === 'battlefield' && this.isLandObj(o)); }
  activate(obj, rec, info) {
    this.exercise(obj.def);
    this.noteActTypes(obj, false, 0);   // T37 (Tezzeret's first ability each turn)
    if (obj.zone === 'graveyard') this.gyActKey = this.dmgKey();   // Laboratory Drudge: an ability of a card in a graveyard activated this turn
    const a = rec.a, c = a.cost || {}, rd = RA.read(a, obj.def);
    obj.used = obj.used || {};
    obj.used['a' + rec.idx] = this.turnKey;
    if (rd.t.once) obj.used['once' + rec.idx] = true;
    const nk = 'n' + rec.idx + ':' + this.turnKey; obj.used[nk] = (obj.used[nk] || 0) + 1;
    const spent = info.cost.generic + info.cost.pips.length;
    this.note(`activate ${obj.def.name}: ${(a.text || '').slice(0, 90)}`);
    if (info.plan && info.cost) info = this.spentRiderFirst(obj, info, 'activate', { abilityOf: obj, rec });   // T342
    this.pay(info.plan);
    this.turnMana += spent;
    // T76: "Note the type of mana spent to pay this activation cost" (Jeweled Amulet; read/add_mana.js notesMana): the type of the
    // mana that paid it (a unit that could be more than one colour: the first it could be), for "this artifact's last noted type"
    if (RM.notesMana(a.text)) { const u = ((info.plan && info.plan.spentUnits) || [])[0]; const c0 = u ? [...String(u.u)].find(ch => 'WUBRGC'.includes(ch)) : null; if (c0) { obj.notedMana = c0; this.note(`    ${obj.def.name}: notes {${c0}}`); } else this.skip(obj.def.name, 'no mana type to note'); }
    if (c.tap) { obj.tapped = true; this.dirty(); this.tappedNow(obj); }
    if (info.extra && info.extra.untapSelf && obj.tapped) { obj.tapped = false; this.dirty(); this.untappedNow([obj]); }     // {Q}
    // (the creatures tapped to pay, and their power as they were tapped: Station's "charge counters equal to its power")
    const costTapped = info.tapOther ? [].concat(info.tapOther).map(o => ({ obj: o, power: this.isCreature(o) ? Math.max(0, this.chars(o).power) : 0 })) : null;
    if (info.tapOther) { for (const o of [].concat(info.tapOther)) o.tapped = true; this.dirty(); this.tappedNow([].concat(info.tapOther)); }
    if (info.extra && info.extra.tapHost && info.extra.tapHost.zone === 'battlefield' && !info.extra.tapHost.tapped) { const h = info.extra.tapHost; h.tapped = true; this.note(`    taps ${h.def.name} (enchanted) to pay`); this.dirty(); this.tappedNow([h]); }
    if (info.extra && info.extra.untapOthers) {
      const un = info.extra.untapOthers.filter(o => o.zone === 'battlefield' && o.tapped);
      for (const o of un) o.tapped = false;
      this.note(`    untaps ${un.map(o => o.def.name).join(', ')} to pay`); this.dirty(); this.untappedNow(un);
    }
    if (c.life) this.loseLife(c.life, { pay: true });
    if (info.cost && info.cost.life) { this.note(`    pays ${info.cost.life} life (Phyrexian mana)`); this.loseLife(info.cost.life, { pay: true }); }
    const ex0 = info.extra;
    let costDiscarded = null, costReturned = null;
    // "Exile N cards from your graveyard": the cards the pilot (the person) picks, exiled for real as the ability is activated.
    if (ex0 && ex0.gyExile) {
      const gy = ex0.gyExile, n = gy.x ? Math.max(0, info.x || 0) : gy.n, cands = gy.cands.filter(o => o.zone === 'graveyard');
      if (gy.x) info.xChosen = true;   // T279: X chosen as the cost is paid ("Exile X artifact cards from your graveyard: … -X/-X", Winter, Cursed Rider)
      const picks = n ? (this.pilot.chooseExileFromGraveyard(this, cands, n) || []).filter(o => cands.includes(o)).slice(0, n) : [];
      for (const o of cands) { if (picks.length >= n) break; if (!picks.includes(o)) picks.push(o); }
      if (picks.length) this.note(`    exile ${picks.map(o => o.def.name).join(', ')} from the graveyard`);
      for (const o of picks) this.move(o, 'exile');
    }
    if (ex0 && ex0.discardHand) this.discardAll(this.you.hand.slice());
    if (ex0 && ex0.discardRandom) {
      // Not a choice: the game's rng picks from the hand as the cost is paid; the card is a real discard (madness, "whenever you
      // discard") and the ability reads it (ctx.discarded: Pyromancy's mana value, Stormscale Anarch's colours).
      const hand = this.you.hand;
      if (hand.length) { const o = hand[Math.floor(this.rng() * hand.length)]; this.note(`    ${obj.def.name}: discards ${o.def.name} at random`); this.discard(o); costDiscarded = o; }
    } else if (ex0 && ex0.discardN) { const ds = this.pilot.chooseDiscard(this, ex0.discardN, null, ex0.discardOnly ? { only: ex0.discardOnly } : undefined); this.discardAll(ds); costDiscarded = [].concat(ds || []); }   // P35e: "the discarded card's mana value" (ctx.discarded)
    else if (c.discard) { const ds = this.pilot.chooseDiscard(this, c.discard); this.discardAll(ds); costDiscarded = [].concat(ds || []); }
    if (info.rc) {
      if (info.rc.energy) { this.you.pcounters.energy -= info.rc.energy; this.note(`    pays ${info.rc.energy} energy`); }
      else if (info.rc.from) {
        // (P11b) the counters the controller picks among its permanents (pilot.chooseCostCounters; the person is asked)
        const rc = info.rc, ok = k => rc.kinds ? rc.kinds.includes(k) : rc.kind === 'any' || k === rc.kind;
        // T324: "Remove one or more … counters from among …" (Ooze Flux): the person picks how many (602.2b), at least one
        // and "Remove X counters from an artifact or creature you control" (Moxite Refinery): X chosen as it is paid, the X of the effect
        if ((rc.oneOrMore || rc.xFrom) && this.isHuman && rc.most > 1 && this.pilot.chooseNumber) { const k = +this.pilot.chooseNumber(this, obj, 1, rc.most); if (Number.isFinite(k) && k >= 1 && k <= rc.most) { rc.n = k; if (rc.xFrom) info.x = k; } }
        let plan = (this.pilot.chooseCostCounters ? this.pilot.chooseCostCounters(this, rc, obj) : null) || [];
        plan = plan.filter(([o, k, m]) => rc.cands.includes(o) && o.zone === 'battlefield' && ok(k) && m > 0 && ((o.counters || {})[k] || 0) >= m);
        const got = plan.reduce((s, p) => s + p[2], 0);
        if (got !== rc.n || (!rc.from.among && new Set(plan.map(p => p[0])).size > 1)) plan = RA.counterPlan(rc);   // (a pick that does not pay it: the default)
        for (const [o, k, m] of plan) { o.counters[k] -= m; this.note(`    removes ${m} ${k} counter${m === 1 ? '' : 's'} from ${o.def.name}`); }
        if (plan.length) this.dirty();
      }
      else {
        // T15: "Remove any number of storage counters" (602.2b: the number is chosen as the cost is paid): the controller's choice
        if (info.rc.any && this.pilot.chooseCountersRemoved) { const k = +this.pilot.chooseCountersRemoved(this, obj, info.rc.kind, info.rc.have, a); if (Number.isFinite(k) && k >= 0 && k <= ((obj.counters || {})[info.rc.kind] || 0)) info.rc.n = k; }
        if (info.rc.n) { obj.counters[info.rc.kind] -= info.rc.n; this.note(`    removes ${info.rc.n} ${info.rc.kind} counter${info.rc.n === 1 ? '' : 's'} from ${obj.def.name}`); this.dirty(); }
      }
    }
    if (ex0 && ex0.energy) { this.you.pcounters.energy -= ex0.energy; this.note(`    pays ${ex0.energy} energy`); }
    if (ex0 && ex0.exileTop) { const top = this.you.library.slice(0, ex0.exileTop); this.note(`    exiles the top ${top.length === 1 ? 'card' : top.length + ' cards'} of the library`); for (const o of top) this.move(o, 'exile'); }
    if (ex0 && ex0.mill) for (const o of this.you.library.slice(0, ex0.mill)) this.move(o, 'graveyard');
    if (ex0 && ex0.counterSelfKind) this.addCounter(obj, ex0.counterSelfKind, 1, { cost: true, by: this });
    for (let k = 0; ex0 && ex0.returnOwn && k < ex0.returnOwn.n; k++) {
      // The person (or the AI) picks what is returned as the cost is paid: any of that kind they control, tapped or not, including
      // one tapped for this very cost. It goes to its OWNER's hand (a stolen one goes home); what it was is remembered for the ability.
      const cands = ex0.returnOwn.cands.filter(o => o.zone === 'battlefield' && o.home === this);
      const pick = cands.length > 1 && this.pilot.chooseReturnLand ? this.pilot.chooseReturnLand(this, cands, obj) : cands[0];
      const land = cands.includes(pick) ? pick : cands[0];
      if (land) {
        // "had a nonbasic land type" (Wonderscape Sage), as the land was on the battlefield: a printed subtype of a land that is no creature is a
        // land type; of a land creature (Dryad Arbor) only the known nonbasic land types count; so do added ones.
        const BASIC = ['plains', 'island', 'swamp', 'mountain', 'forest'], KNOWN = ['cave', 'desert', 'gate', 'lair', 'locus', 'mine', 'power-plant', 'sphere', 'tower', 'town', "urza's"];
        const known = w => KNOWN.includes(w) || w.startsWith("urza's");
        const printed = land.def.subLc.filter(w => !BASIC.includes(w) && (land.def.isCreature ? known(w) : true));
        const added = F.subsOf(this, land).filter(w => !land.def.subLc.includes(w) && known(w));
        costReturned = { obj: land, nonbasic: printed.length + added.length > 0, name: land.def.name };
        this.note(`    ${obj.def.name}: returns ${land.def.name} to its owner's hand`);
        this.move(land, 'hand');
      }
    }
    if (rd.powerup) (obj.poweredUp = obj.poweredUp || {})[rec.idx] = obj.moves || 0;   // K4
    if (rd.exhaust) { (obj.exhausted = obj.exhausted || {})[rec.idx] = obj.moves || 0;   /* K4: per object (400.7) */ this.exhaustKey = this.turnKey; }
    const ex = info.extra;
    if (ex && ex.forge) this.note(`    equip for {0} (${ex.forge})`);
    if (rd.equip) { this.forgeTid = this.table ? this.table.turnId() : this.turnKey; if (this.phase !== 'opp' && (!this.table || this.table.active === this)) this.forgeKey = this.turnKey; }   // only the first equip each turn / each of your turns is free
    if (ex && ex.exert) { obj.frozen = true; obj.exerted = true; obj.exertedKey = this.turnKey; this.note(`    ${obj.def.name} is exerted`); }
    if (ex && ex.counterSelf) this.addCounter(obj, '-1/-1', 1, { cost: true, by: this });
    if (ex && ex.exileCard && (ex.exileCard.zone === 'graveyard' || ex.exileCard.zone === 'hand')) { this.note(`    exile ${ex.exileCard.def.name}`); this.move(ex.exileCard, 'exile'); }
    if (ex && ex.kwact && !require('./kwaction').perform(this, ex.kwact, obj)) this.skip(obj.def.name, 'cost not paid: ' + (ex.kwact.act === 'forage' ? 'forage' : 'collect evidence ' + ex.kwact.n));   // T10
    if (ex && ex.life) this.loseLife(ex.life, { pay: true });
    if (ex && ex.lifeHalf) { const n = Math.ceil(Math.max(0, this.you.life) / 2); this.note(`    pays half their life (${n})`); if (n) this.loseLife(n, { pay: true }); }
    // (P11b) "Exile a creature you control" / "Put a card from your hand on top of your library": the controller picks (pilot.chooseCostCards)
    let costExiled, sacWay;
    if (ex && ex.exileOwn) {
      const live = ex.exileOwn.cands.filter(o => o.zone === 'battlefield' && (o.home || this) === this), n = ex.exileOwn.n;
      const picks = ((this.pilot.chooseCostCards ? this.pilot.chooseCostCards(this, live, n, obj, 'exile') : null) || []).filter(o => live.includes(o)).slice(0, n);
      for (const o of live) { if (picks.length >= n) break; if (!picks.includes(o)) picks.push(o); }
      for (const o of picks) { this.note(`    exiles ${o.def.name} to pay`); this.move(o, 'exile'); }
      costExiled = picks;   // T263: "the exiled creature's mana value" (Food Chain: ctx.exiledWay)
    }
    if (ex && ex.processOpp) {   // T54: "Put a card an opponent owns from exile into that player's graveyard"
      const live = this.table ? this.table.games.filter(h => h !== this).flatMap(h => h.you.exile.filter(o => o.zone === 'exile' && !o.viaExiledWith)) : [];
      const pick = ((this.pilot.chooseCostCards ? this.pilot.chooseCostCards(this, live, 1, obj, 'process') : null) || []).find(o => live.includes(o)) || live[0];
      const h = pick && this.table.games.find(x => x.you.exile.includes(pick));
      if (h) { this.note(`    puts ${pick.exiledFaceDown ? 'a face-down card' : pick.def.name} from exile into ${h.name || 'its owner'}'s graveyard`); h.move(pick, 'graveyard'); }
      else this.skip(obj.def.name, 'cost not paid: no card an opponent owns in exile');
    }
    if (ex && ex.gyExileSingle) {   // T324: n cards of that kind from one player's graveyard (the AI: an opponent's with the most)
      const sp = ex.gyExileSingle, games = this.table ? this.table.games : [this];
      const live = games.map(h => ({ h, cands: h.you.graveyard.filter(o => o !== obj && o.zone === 'graveyard' && gyKindOk(sp.kind, o)) })).filter(x => x.cands.length >= sp.n);
      const best = live.slice().sort((a, b) => (a.h === this ? 1 : 0) - (b.h === this ? 1 : 0) || b.cands.length - a.cands.length)[0];
      let picks = best ? ((this.pilot.chooseCostCards ? this.pilot.chooseCostCards(this, this.isHuman ? live.flatMap(x => x.cands) : best.cands, sp.n, obj, 'gy_single', sp.n) : null) || []) : [];
      const from = picks.length && live.find(x => picks.every(o => x.cands.includes(o)));
      if (!from || picks.length !== sp.n) picks = best ? best.cands.slice(0, sp.n) : [];
      if (picks.length === sp.n) { this.note(`    exiles ${picks.map(o => o.def.name).join(', ')} from a graveyard`); for (const o of picks) (games.find(h => h.you.graveyard.includes(o)) || this).move(o, 'exile'); costExiled = picks; }
      else this.skip(obj.def.name, 'cost not paid: no graveyard with ' + sp.n + ' such cards');
    }
    if (ex && ex.revealChoice) {   // T344: the choice is shown to every player (a secret one is secret no longer)
      const k = ex.revealChoice, v = obj[k], CW = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
      if (obj.secret) obj.secret[k] = false;
      this.note(`    ${obj.def.name}: reveals ${k === 'chosenPlayer' ? (v === this ? this.name : v.game ? v.game.name : v.name) : k === 'chosenColor' ? CW[v] || v : v} (its secret choice)`);
    }
    if (ex && ex.exiledToGy) {   // T324: a card exiled with this permanent goes to its owner's graveyard
      const games = this.table ? this.table.games : [this];
      const live = games.flatMap(h => h.you.exile.filter(o => o.zone === 'exile' && o.exiledWith === obj && !o.viaExiledWith && gyKindOk(ex.exiledToGy.kind, o)));
      const pick = ((this.pilot.chooseCostCards ? this.pilot.chooseCostCards(this, live, 1, obj, 'exiled_gy') : null) || []).find(o => live.includes(o)) || live[0];
      const h = pick && games.find(x => x.you.exile.includes(pick));
      if (h) { this.note(`    puts ${pick.def.name} from exile into its owner's graveyard`); h.move(pick, 'graveyard'); }
      else this.skip(obj.def.name, 'cost not paid: no card exiled with it');
    }
    if (ex && ex.blight) this.payBlight(obj, ex.blight);
    if (ex && ex.handTop) {
      const hand = this.you.hand.filter(o => o !== obj), n = ex.handTop;
      const picks = ((this.pilot.chooseCostCards ? this.pilot.chooseCostCards(this, hand, n, obj, 'top') : null) || []).filter(o => hand.includes(o)).slice(0, n);
      for (const o of hand) { if (picks.length >= n) break; if (!picks.includes(o)) picks.push(o); }
      for (const o of picks) { this.note(`    puts a card from hand on top of the library`); this.move(o, 'library'); }
    }
    if (ex && ex.exileMat && ex.exileMat.zone === 'battlefield') { this.note(`    exile ${ex.exileMat.def.name}`); this.move(ex.exileMat, 'exile'); }
    if (ex && ex.exileSelf) { this.move(obj, 'exile'); }
    if (rd.waterbend) this.bend('water');
    if (ex && ex.bottomSelf && obj.zone === 'battlefield') { this.note(`    puts ${obj.def.name} on the bottom of its owner's library`); this.move(obj, 'library', { bottom: true }); }   // T215
    if (ex && ex.returnSelf && obj.zone === 'battlefield') { this.note(`    returns ${obj.def.name} to its owner's hand`); this.move(obj, 'hand'); }
    if (ex && ex.sacN) {
      // each group in turn (FIX5: "Sacrifice a Swamp and a Forest" asks for each); a permanent paid for one is not offered for the next
      sacGroupsPay(this, ex.sacNs || [ex.sacN], obj);
    }
    let sacd = null;
    // T15: an X paid in energy or cards, chosen now (602.2b); "Pay X life" with the mana's X
    if (info.extra && info.extra.energyX) {
      const ex = info.extra.energyX, have = Math.max(0, (this.you.pcounters || {}).energy || 0);
      let n = this.pilot.chooseEnergyX ? +this.pilot.chooseEnergyX(this, obj, Math.min(ex.max, have), ex.dflt) : ex.dflt;
      n = Math.max(0, Math.min(have, Number.isFinite(n) ? n : ex.dflt));
      this.you.pcounters.energy = have - n; info.x = n; info.xChosen = true;
      this.note(`    pays ${n} energy (X=${n})`);
    }
    if (info.extra && info.extra.discardX) {
      const ex = info.extra.discardX, hand = this.you.hand.filter(o => o !== obj);
      let n = this.pilot.chooseDiscardX ? +this.pilot.chooseDiscardX(this, obj, Math.min(ex.max, hand.length), ex.dflt) : ex.dflt;
      n = Math.max(0, Math.min(hand.length, Number.isFinite(n) ? n : ex.dflt));
      const picks = n ? ((this.pilot.chooseDiscard(this, n, null, { only: o => hand.includes(o) }) || []).filter(o => hand.includes(o))) : [];
      for (const o of hand) { if (picks.length >= n) break; if (!picks.includes(o)) picks.push(o); }
      for (const o of picks.slice(0, n)) this.discard(o);
      info.x = n; info.xChosen = true;
      this.note(`    discards ${n} card${n === 1 ? '' : 's'} (X=${n})`);
    }
    if (info.extra && info.extra.revealX) {   // T54: X cards of the colour from hand, revealed (they stay in hand)
      const ex = info.extra.revealX, cands = this.you.hand.filter(o => o !== obj && (o.def.colors || []).includes(ex.colour));
      let n = this.pilot.chooseRevealX ? +this.pilot.chooseRevealX(this, obj, cands.length, Math.min(ex.dflt, cands.length)) : ex.dflt;
      n = Math.max(0, Math.min(cands.length, Number.isFinite(n) ? n : 0));
      info.x = n; info.xChosen = true;
      this.note(`    reveals ${n} card${n === 1 ? '' : 's'} from hand (X=${n})${n ? ': ' + cands.slice(0, n).map(o => o.def.name).join(', ') : ''}`);
    }
    if (info.extra && info.extra.discardMvX) {
      const dm = info.extra.discardMvX;
      if (!dm.fixed) { let n = this.pilot.chooseDiscardMvX ? +this.pilot.chooseDiscardMvX(this, obj, dm.mvs, dm.st.x) : dm.st.x; if (!dm.mvs.includes(n)) n = dm.st.x; dm.st.x = n; info.x = n; info.xChosen = true; }
    }
    if (info.extra && info.extra.gyMvX) {   // T324: the card of mana value X exiled from the graveyard (the person picks among them)
      const gm = info.extra.gyMvX, xv = info.x != null && info.xChosen !== false && Number.isFinite(+info.x) ? +info.x : gm.st.x;
      const cands = this.you.graveyard.filter(o => o !== obj && gyKindOk(gm.kind, o) && (o.def.mv || 0) === xv);
      const pick = cands.length ? ((this.pilot.chooseExileFromGraveyard(this, cands, 1) || []).find(o => cands.includes(o)) || cands[0]) : null;
      if (pick) { this.note(`    exiles ${pick.def.name} from the graveyard (X=${xv})`); this.move(pick, 'exile'); costExiled = [pick]; info.x = xv; }
      else this.skip(obj.def.name, 'cost not paid: no card of mana value ' + xv + ' in the graveyard');
    }
    if (info.extra && info.extra.lifeX && info.x > 0) this.loseLife(info.x, { pay: true });
    if (info.extra && info.extra.sacX) {
      const ex = info.extra, n = this.pilot.chooseSacX ? this.pilot.chooseSacX(this, obj, ex) : ex.sacXDflt;
      info.x = Math.max(1, Math.min(ex.sacXMax, n || ex.sacXDflt)); info.xChosen = true;   // (T138: X is chosen as the cost is paid)
      const gone = this.pilot.chooseSacrifice(this, ex.sacX.filter(o => o.zone === 'battlefield'), info.x, obj);
      for (const o of gone) this.sacrifice(o);
      this.note(`    sacrifices ${gone.length} ${ex.sacKind}${gone.length === 1 ? '' : 's'}${ex.sacWay ? '' : ' (X=' + info.x + ')'}`);
      if (ex.sacWay) { sacWay = gone.slice(); info.x = undefined; info.xChosen = false; }   // T263: no X in its words; "for each artifact sacrificed this way" (ctx.removedAll)
    }
    if (ex && ex.sacSelfToo) this.sacrifice(obj);
    if (ex && ex.sacGranter && ex.sacGranter.zone === 'battlefield') (ex.sacGranter.home || this).sacrifice(ex.sacGranter);
    if (ex && ex.exileGranter && ex.exileGranter.zone === 'battlefield') { (ex.exileGranter.home || this).move(ex.exileGranter, 'exile'); this.note(`    ${ex.exileGranter.def.name} is exiled (cost)`); }
    if (ex && ex.unattachGranter) { ex.unattachGranter.attachedTo = null; this.note(`    ${ex.unattachGranter.def.name} is unattached`); this.dirty(); }
    if (info.sac) for (const o of (info.selfSac ? [obj] : this.pilot.chooseSacrifice(this, info.sac, 1, obj))) { sacd = o; this.sacrifice(o); }
    if (ex0 && ex0.craftSpec) {
      // Craft: the materials (the person picks: human.js chooseCraft), then this permanent, exiled as the cost (702.167a);
      // the cards exiled are what "the exiled cards used to craft it" means (702.167c).
      const live = ex0.craftCands.filter(o => o.zone === 'battlefield' || o.zone === 'graveyard');
      let pick = (this.pilot.chooseCraft ? this.pilot.chooseCraft(this, obj, ex0.craftSpec, live, ex0.craftDflt.filter(o => live.includes(o))) : null) || [];
      pick = pick.filter(o => live.includes(o));
      if (!K7D.craftOk(this, ex0.craftSpec, pick)) pick = K7D.craftDefault(this, ex0.craftSpec, live) || [];
      this.note(`    craft: exiles ${obj.def.name} and ${pick.map(o => o.def.name).join(', ')}`);
      for (const o of pick) this.move(o, 'exile');
      this.move(obj, 'exile');
      obj.craftedWith = pick.slice();
    }
    if (ex0 && ex0.exileArtX) {
      const live = ex0.exileArtX.cands.filter(o => o.zone === 'battlefield');
      let pick = (this.pilot.chooseExileArtX ? this.pilot.chooseExileArtX(this, live, obj) : null) || [];
      pick = pick.filter(o => live.includes(o));
      if (!pick.length) pick = live.slice(0, 1);
      info.x = pick.reduce((n, o) => n + (o.def.mv || 0), 0);
      this.note(`    exiles ${pick.map(o => o.def.name).join(', ')} (total mana value X = ${info.x})`);
      for (const o of pick) this.move(o, 'exile');
    }
    if (ex0 && ex0.sacDistinct) {
      const { n, cands } = ex0.sacDistinct, live = cands.filter(o => o.zone === 'battlefield');
      let pick = (this.pilot.chooseSacDistinct ? this.pilot.chooseSacDistinct(this, live, n, obj) : null) || [];
      pick = pick.filter(o => live.includes(o));
      if (pick.length !== n || new Set(pick.map(o => o.def.name)).size !== n) { pick = []; for (const o of live) if (pick.length < n && !pick.some(p => p.def.name === o.def.name)) pick.push(o); }
      this.note(`    sacrifices ${pick.map(o => o.def.name).join(', ')}`);
      for (const o of pick) this.sacrifice(o);
    }
    if (ex && ex.suspendIt && ex.exileCard.zone === 'exile') {
      const tc = (a.effects || []).find(e => e.op === 'put_counter' && /time/i.test(e.counter_kind || ''));
      const n = Math.max(1, F.quantity(this, tc.n, { src: obj }, 4) || 4), card = ex.exileCard;
      card.counters = Object.assign({}, card.counters, { time: n }); card.gainedSuspend = true;
      this.note(`    ${card.def.name} is suspended (${n} time counters)`);
      this.flush();
      return;
    }
    this.actEvent(obj, rd.exhaust ? 'exhaust' : rd.boast ? 'boast' : null, a, info.plan && info.plan.paidAbil);   // P31f: "whenever you activate an ability" (602.2i: after the costs are paid)
    const avoidNow = ex && ex.abTax && !ex.abTax.paid ? ex.abTax.fits : null;   // T188 (Kopala): not paid, those may not be targeted
    if (avoidNow) obj.abTargetAvoid = avoidNow;
    try {
    this._ability(obj, obj.def.name, a.effects, { src: obj, x: info.x, xChosen: !!info.xChosen, activated: true, removedCounters: info.rc && !info.rc.energy && (!info.rc.from || info.rc.oneOrMore) ? info.rc.n : undefined, abilityText: a.text || '', sacrificed: sacd, costTapped,
      equipText: rd.equip ? (a.text || 'Equip') : null,   // P38c: an equip ability (read/activated.js rd.equip): effects.js attach reads its qualifier (rdKw.equip)
      equipHost: (ex && ex.equipHost) || info.equipHost || null, discarded: costDiscarded ? [].concat(costDiscarded) : undefined, returnedLand: costReturned, exiledWay: costExiled, removedAll: sacWay, sacrificedAll: sacWay });
    } finally { if (avoidNow) delete obj.abTargetAvoid; }
    if (rec.outlast) this.emit('outlast', { obj, controller: 'you' });   // "Whenever you activate this creature's outlast ability" (K7c)
    this.flush();
  }

  /**
   * Another player's card that this player may play: it stays exiled on its owner's side, and a
   * stand-in for it sits in this player's exile. Cast or played, it works as this player's; when
   * it would go to a graveyard, hand or library it goes to its owner's.
   */
  borrow(h, card, zone) {
    if (h === this) { if (card.zone !== 'exile') this.move(card, 'exile'); return card; }
    if (h.eliminated) return null;
    if (card.zone !== 'exile') { if (zone === 'quiet') { h._remove(card); card.zone = 'exile'; h.you.exile.push(card); } else h.move(card, 'exile'); }
    if (card.zone !== 'exile') return null;                               // a commander went to the command zone instead
    const n = this.newObj(card.frontDef || card.def, 'gone');
    n.stolen = { from: h, card, held: true }; n.zone = 'exile'; this.you.exile.push(n);
    return n;
  }
  /**
   * P15c: cards in another player's exile that this player may play because they were exiled with one of this player's
   * permanents ("you may play cards exiled with Valgavoth", Nightveil Specter): each gets one stand-in in this player's exile
   * (Game#borrow), which carries the mark so Game#exilePlayable reads the standing permission. Call before looking at exile.
   */
  syncExiledWith() {
    if (!this.table) return;
    const ks = this.rules().castFrom.filter(k => k.zone === 'exile_with'), kc = this.rules().castFrom.filter(k => k.zone === 'exile_counter' && !k.ownOnly);
    // T20: "you may play cards you don't own with stash counters on them from exile" (Tinybones): any other player's exiled card with that counter
    if (kc.length) for (const h of this.table.games) if (h !== this) for (const c of h.you.exile.slice()) {
      if (!kc.some(k => ((c.counters || {})[k.counter] || 0) > 0) || this.you.exile.some(x => x.stolen && x.stolen.card === c)) continue;
      this.borrow(h, c, 'quiet');
    }
    if (!ks.length) return;
    for (const h of this.table.games) if (h !== this) for (const c of h.you.exile.slice()) {
      if (!c.exiledWith || !ks.some(k => k.src === c.exiledWith)) continue;
      if (this.you.exile.some(x => x.stolen && x.stolen.card === c)) continue;
      const n = this.borrow(h, c, 'quiet'); if (n) n.viaExiledWith = c.exiledWith;   // not exiledWith: "cards exiled with it" effects find the real card
    }
  }
  /** Standing permissions to cast from the graveyard or the top of the library (Muldrotha, Conspicuous Snoop, Bolas's Citadel, Squee). */
  castFromOptions() {
    const out = [], r = this.rules();
    const top = this.you.library[0];
    for (const k of r.castFrom) {
      const src = k.src; src.used = src.used || {};
      if (k.yourTurn && this.phase === 'opp') continue;
      if (k.zone === 'exile_with' || k.zone === 'exile_counter') continue;   // Game#exilePlayable offers those
      if (k.when && F.condition(this, k.when, { src: k.src }) !== true) continue;   // T20: "as long as you've cast a spell this turn" (Fortune Teller's Talent)
      const pool = k.zone === 'library' ? (top ? [top] : []) : k.zone === 'hand' ? this.you.hand : k.zone === 'hand_top' ? this.you.hand.concat(top ? [top] : []) : this.you.graveyard;   // (T177: 'hand' / 'hand_top' free once a turn)
      for (const o of pool) {
        if (o.def.isLand || !k.test(o.def) || (k.objTest && !k.objTest(o, this, k.src))) continue;
        const keys = k.perType ? [...o.def.types].filter(t => PERMANENT_TYPE_SET.has(t)).map(t => 'cf' + k.id + ':' + t) : k.once ? ['cf' + k.id] : [];
        const key = keys.find(x => src.used[x] !== this.turnKey);
        if (keys.length && !key) continue;
        const info = this.castable(o, k.life || k.free ? 'free' : 'hand');
        if (!info) continue;
        if (k.exileAfter) info.exileAfter = true;                          // "If a spell cast this way would be put into your graveyard, exile it instead" (Kess)
        if (k.life && (this.isHuman ? this.you.life < (o.def.mv || 0) : this.you.life <= o.def.mv + 8)) continue;   // (T29: the person may pay down to 0, 119.4; the AI keeps a margin)
        if (k.extra && !this.gyExtraOk(o, k.extra)) continue;              // T112: "by <costs> in addition to paying its other costs": payable now
        out.push({ obj: o, info, extra: k.extra || null, mark: () => { if (k.extra) o.gyExtraGrant = { parts: k.extra, src: k.src }; if (key) src.used[key] = this.turnKey; if (k.hasteEot && o.def.isCreature) o.castHasteKey = this.turnKey; if (k.entersTapped) o.castTappedKey = this.turnKey; if (k.gainRec) o.castGain = { key: this.turnKey, rec: k.gainRec, src: src.def.name }; if (k.castCounters && (!k.castCountersType || o.def.types.has(k.castCountersType))) o.castCounters = { key: this.turnKey, c: k.castCounters, src: src.def.name }; if (k.life && o.def.mv) { this.note(`    pay ${o.def.mv} life (${src.def.name})`); this.loseLife(o.def.mv, { pay: true }); } } });
      }
    }
    // "You may cast target Zombie creature card from your graveyard this turn" (Zul Ashur): that card, this turn, for its cost.
    for (const o of this.you.graveyard) {
      if (!(o.gyCastUntil >= this.turnSeq) || (o.gyCastTurn && this.table && o.gyCastTurn !== this.table.turnId())) continue;   // "this turn"
      const info = this.castable(o, 'hand');
      if (info && o.gyExileAfter) info.exileAfter = true;
      if (info) out.push({ obj: o, info, mark: () => { o.gyCastUntil = 0; } });
    }
    // "You may cast a creature spell from your graveyard this turn" (Chainer, Nightmare Adept): one card that fits, this turn
    const now = this.table ? this.table.turnId() : this.turnKey;
    for (const p of this.gyOneTurn || []) {
      if (p.used || p.seq !== this.turnSeq || p.key !== now) continue;
      const gys = p.anyGy && this.table ? this.table.games.filter(h => !h.eliminated).flatMap(h => h.you.graveyard) : this.you.graveyard;   // T183: "from any graveyard"
      for (const o of gys) {
        if (o.def.isLand || out.some(x => x.obj === o) || (p.objs ? !p.objs.includes(o) : p.kinds ? !p.kinds.some(w => o.def.types.has(w) || o.def.subLc.includes(w)) : !F.matches(this, p.f, o, p.src))) continue;
        const info = this.castable(o, 'hand');
        if (info && p.exileAfter) info.exileAfter = true;
        if (info) out.push({ obj: o, info, mark: () => { if (!p.many) p.used = true; } });   // P15e: "Zombie spells" (many): any number
      }
    }
    // P15e: "Until end of turn, you may play lands and cast spells from your graveyard" (Yawgmoth's Will): every spell there
    if (this.gyAllTurn != null && this.gyAllTurn === (this.table ? this.table.turnId() : this.turnKey)) for (const o of this.you.graveyard) {
      if (o.def.isLand || out.some(x => x.obj === o)) continue;
      const info = this.castable(o, 'hand');
      if (info) out.push({ obj: o, info, mark: null });
    }
    // P15e: "you may cast it from your graveyard as an Adventure until the end of your next turn" (Mosswood Dreadknight)
    for (const o of this.you.graveyard) {
      if (!(o.gyAdvUntil >= (this.turnSeq || 0)) || o.def.layout !== 'adventure') continue;
      const bk = o.def.backDef; if (!bk || !(this.sorceryOk() || bk.types.has('instant') || bk.keywords.has('flash'))) continue;   // as its type allows
      const info = this.castable(o, 'back');
      if (info) out.push({ obj: o, info, mark: null });
    }
    // T214: "You may cast this card from your graveyard using its mutate ability" (Brokkos)
    for (const o of this.you.graveyard) { if (o.def.castSelfVia !== 'mutate') continue; const info = this.castable(o, 'mutate'); if (info) out.push({ obj: o, info, mark: null }); }
    // "You may cast this card from your graveyard (or from exile)."
    for (const o of this.you.graveyard.concat(this.you.exile)) {
      if (!this.castSelfOk(o)) continue;
      const info = this.castable(o, 'hand');
      if (info) out.push({ obj: o, info, mark: null });
    }
    return out;
  }

  /** T57: may this card be cast from where it is by its own "You may cast this card from your graveyard [or from exile] [if …]"? */
  castSelfOk(o) {
    if (!o || !o.def.castSelfFrom || !o.def.castSelfFrom.includes(o.zone) || o.stolen) return false;
    if (!o.def.castSelfCond) return true;
    const r = F.condition(this, o.def.castSelfCond, { src: o });
    if (r === null) this.skip(o.def.name, 'condition: ' + o.def.castSelfCond.text);
    return r === true;
  }
  /**
   * What stays tapped in this player's untap step: "This artifact doesn't untap during your untap step" (Mana Vault,
   * Basalt Monolith), "Enchanted creature doesn't untap during its controller's untap step", and table-wide locks such
   * as Intruder Alarm's "Creatures don't untap during their controllers' untap steps" from any seat.
   */
  _untapLocks() {
    const glob = [];
    for (const g of this.table ? this.table.games.filter(x => !x.eliminated) : [this]) for (const src of g.bf) {
      const d = src.def;
      const w = RS.rdr(d).untapGlobal;
      if (w && !src.neutered && !src.faceDown) glob.push(w);
    }
    // P44c: the card-level rules (def.restrictions cant_untap, read/restriction.js untapCard -> rd.untap; fields only).
    const card = [];
    for (const h of this.table ? this.table.games.filter(x => !x.eliminated) : [this]) for (const src of h.bf) {
      if (src.neutered || src.faceDown) continue;
      for (const r of src.def.restrictions || []) if (r.kind === 'cant_untap') { const rd = RS.cardRead(r, src.def); if (rd.untap) card.push({ src, h, x: rd.untap }); }
    }
    const cardHeld = o => card.some(({ src, h, x }) => {
      if (x.who === 'self' ? o !== src : x.who === 'enchanted' ? src.attachedTo !== o : !((x.kinds || []).some(k => k === 'permanent' || (k === 'creature' ? this.isCreature(o) : k === 'land' ? o.def.isLand : o.def.types.has(k))) && (!x.colour || (o.def.colors || []).includes(x.colour)))) return false;
      const c = x.when; if (!c) return true;
      const v = c.counter ? ((src.counters || {})[c.counter] || 0) > 0 : F.condition(h, { text: c.branch }, { src }) === true;
      return c.on ? v : !v;
    });
    const kindOk = (w, o) => w.split(' and ').some(k => { const neg = /^non/.test(k); const t = k.replace(/^non/, ''); const is = t === 'permanents' || (t === 'creatures' && this.isCreature(o)) || (t === 'artifacts' && o.def.types.has('artifact')) || (t === 'lands' && o.def.isLand); return neg ? !is : is; });
    return o => {
      const d = o.def;
      if (cardHeld(o)) return true;
      if (RS.rdr(d).untapSelf && !o.faceDown && !o.neutered) return true;
      if (o.untapLock && o.untapLock.src && (o.untapLock.while ? o.untapLock.while() : o.untapLock.src.zone === 'battlefield')) return true;   // v7 cant_untap "for as long as you control …"
      // Claustrophobia is usually another player's Aura: look on every battlefield.
      for (const h of this.table ? this.table.games : [this]) for (const a of h.bf) if (a.attachedTo === o && !a.neutered && RS.rdr(a.def).untapEnchanted) return true;
      return glob.some(w => kindOk(w, o));
    };
  }
  /** Another player's untap step: "Untap all permanents you control during each other player's untap step" and its narrower kin. */
  /**
   * "Untap all permanents you control during each other player's untap step" (Seedborn Muse, Unwinding Clock, Murkfiend Liege,
   * Bender's Waterskin): read once by read/untap.js (def.rdUntapSteps: { who 'others' | 'opps', what 'self' | 'attached' |
   * a filter, cond }); called from the active player's untap step for every other seat (502.3: untapping is not a trigger).
   */
  _othersUntap(active) {
    for (const src of this.bf.slice()) {
      const steps = src.def.rdUntapSteps;
      if (!steps || src.neutered || src.phasedOut) continue;
      for (const st of steps) {
        if (st.who === 'opps' && active && active === this) continue;
        if (st.cond && F.condition(this, st.cond, { src, obj: src }) !== true) continue;
        const un = [];
        if (st.what === 'self' || st.what === 'attached') { const o = st.what === 'attached' ? src.attachedTo : src; if (o && o.zone === 'battlefield' && o.tapped) { o.tapped = false; un.push(o); } }
        else for (const o of this.bf) if (o.tapped && F.matches(this, Object.assign({}, st.what, { controller: null }), o, src)) { o.tapped = false; un.push(o); }
        if (!un.length) continue;
        this.dirty(); this.untappedNow(un);
        this.note(`${src.def.name}: untap ${un.length} permanent${un.length === 1 ? '' : 's'} during another player's untap step`);
      }
    }
  }
  /**
   * T123 (502.3): "Players can't untap more than <N> <kind> during their untap steps" (Static Orb, Winter Orb, Smoke, Mungha
   * Wurm; read/restriction.js rdr.untapCaps, fields only): of the permanents about to untap, this player chooses which N of
   * that kind untap (pilot.chooseUntapCapped); the rest stay tapped. "As long as this artifact is untapped": the source's
   * state as the step begins. Returns the Set held tapped.
   */
  _untapCapHeld(cands) {
    const out = new Set();
    for (const h of this.table ? this.table.games.filter(x => !x.eliminated) : [this]) for (const src of h.bf) {
      if (src.neutered || src.faceDown || src.phasedOut) continue;
      for (const c of RS.rdr(src.def).untapCaps || []) {
        if (c.whileUntapped && src.tapped) continue;
        if (c.who === 'opps' ? h === this : c.who === 'you' ? h !== this : false) continue;
        const fit = cands.filter(o => !out.has(o) && (c.kind === 'permanent' || (c.kind === 'creature' ? this.isCreature(o) : c.kind === 'land' ? (o.def.isLand || (this.isLandObj && this.isLandObj(o))) : o.def.types.has(c.kind))) && !(c.nonbasic && o.def.supertypes && o.def.supertypes.has('basic')));
        if (fit.length <= c.n) continue;
        const pick = new Set(((this.pilot && this.pilot.chooseUntapCapped && this.pilot.chooseUntapCapped(this, fit, c.n, src)) || fit.slice(0, c.n)).filter(o => fit.includes(o)).slice(0, c.n));
        for (const o of fit) if (!pick.has(o)) out.add(o);
        this.note(`    ${src.def.name}: ${this.name} untaps only ${c.n} ${c.kind}${c.n === 1 ? '' : 's'}`);
      }
    }
    return out;
  }
  /**
   * The untap step (502.3): other players' "untap during each other player's untap step" first (Game#_othersUntap), then
   * this player's permanents untap, except a frozen one ("doesn't untap during its controller's next untap step": it
   * thaws instead) or one a lock holds; a stun counter is removed instead of untapping (Game#untappedNow).
   */
  untapStep() {
    if (this.table) for (const p of this.opps) if (!p.dead && p.game !== this) p.game._othersUntap(this);
    const held0 = this._untapLocks();
    // P54d: "You may choose not to untap this <permanent> during your untap step" (read/restriction.js printed mayNotUntap): the controller chooses
    const kept = new Set(this.bf.filter(o => o.tapped && !o.frozen && !held0(o) && !o.neutered && !o.faceDown && RS.rdr(o.def).mayNotUntap && this.pilot && this.pilot.chooseKeepTapped && this.pilot.chooseKeepTapped(this, o)));
    for (const o of kept) this.note(`    ${o.def.name} stays tapped (its controller chose not to untap it)`);
    const capHeld = this._untapCapHeld(this.bf.filter(o => o.tapped && !o.frozen && !held0(o) && !kept.has(o)));
    const held = o => held0(o) || kept.has(o) || capHeld.has(o);
    const was = this.bf.filter(o => o.tapped && !o.frozen && !held(o));
    for (const o of this.bf) { if (o.frozen) { o.frozen = typeof o.frozen === 'number' && o.frozen > 1 ? o.frozen - 1 : false; o.exerted = false; } else if (!(o.tapped && held(o))) o.tapped = false; o.sick = false; }   // (T291: a number = untap steps left, "next two untap steps")
    this.endNextTurnMods();
    this.dirty();
    this.untappedNow(was, { untapStep: true });   // P31c: "becomes untapped during your untap step"
  }
  /**
   * Permanents of this player's phase out, and the Auras and Equipment attached to them with them (indirectly, 702.26g):
   * this player's own in this.phased, another player's waiting on this player's next untap step (phasedWith).
   */
  phaseOutWith(list) {
    const all = list.filter(o => o.zone === 'battlefield' && o.home === this);
    for (let i = 0; i < all.length; i++) for (const x of this.bf) if (x.attachedTo === all[i] && !all.includes(x)) all.push(x);
    for (const o of all) { this.note(`    ${o.def.name} phases out`); this.phaseOut(o, true); }
    if (this.table) for (const h of this.table.games) if (h !== this) for (const x of h.bf.slice()) if (x.attachedTo && all.includes(x.attachedTo)) { h.note(`    ${x.def.name} phases out with ${x.attachedTo.def.name}`); h.phaseOut(x, true); x.phasedWith = this; }
    return all.length > 0;
  }
  /**
   * P26f: the phasing event of this player's untap step (702.26a, 502.1): all phased-out permanents that phased out under this
   * player's control phase in (what phased out with them comes back with them, 702.26g: Game#phaseIn) while the permanents
   * with phasing (`phasing`, listed before) phase out. One that phased out "until <source> leaves the battlefield" waits for
   * that (Game#phaseInLeft). Control that ended while it was phased out (702.26f) gives it back as it phases in.
   */
  untapPhasing(phasing) {
    const waits = o => (o.phasedWith && o.phasedWith !== this) || (o.phaseUntil && o.phaseUntil.src && o.phaseUntil.src.zone === 'battlefield') || (o.attachedTo && o.attachedTo.zone === 'phased');
    for (const o of (this.phased || []).slice()) if (o.zone === 'phased' && !waits(o)) this.phaseIn(o);
    if (phasing.length) this.phaseOutWith(phasing);
  }
  /** One of this player's phased-out permanents phases in (702.26c): back as it was, with no enters-triggers; what phased out with it comes back with it. */
  phaseIn(o) {
    if (o.zone !== 'phased') return false;
    if (this.phased) { const i = this.phased.indexOf(o); if (i >= 0) this.phased.splice(i, 1); }
    o.zone = 'battlefield'; o.phasedWith = null; this.you.battlefield.push(o); this.note(`${o.def.name} phases in`);
    if (o.phaseUntil && o.phaseUntil.tapIn) o.tapped = true;
    o.phaseUntil = null;
    for (const h of this.table ? this.table.games : [this]) if (h.phased) for (const x of h.phased.slice()) if (x.attachedTo === o && x.zone === 'phased') {
      h.phased.splice(h.phased.indexOf(x), 1); x.phasedWith = null; x.zone = 'battlefield'; h.you.battlefield.push(x); h.note(`${x.def.name} phases in with ${o.def.name}`); h.dirty();
    }
    if (o.stolen && o.stolen.lapsed) { o.stolen.lapsed = false; o.stolen.back(); }   // control ended while it was phased out (702.26f)
    this.dirty(); if (this.table) this.table.crossDirty = true;
    return true;
  }
  /** "Phases out until <source> leaves the battlefield" (Oubliette, The Moment): it phases in as the source leaves (a state check). */
  phaseInLeft() {
    let any = false;
    for (const o of (this.phased || []).slice()) if (o.zone === 'phased' && o.phaseUntil && o.phaseUntil.src && o.phaseUntil.src.zone !== 'battlefield') any = this.phaseIn(o) || any;
    return any;
  }
  /** One permanent phases out: treated as though it does not exist until this player's next untap step. No leaves- or enters-triggers. */
  phaseOut(o, quiet) {
    if (o.zone !== 'battlefield' || o.home !== this) return false;
    if (!quiet) this.note(`    ${o.def.name} phases out`);
    this._remove(o); o.zone = 'phased'; (this.phased = this.phased || []).push(o);
    if (this.combat && this.combat.attackers) this.combat.attackers = this.combat.attackers.filter(x => x !== o);
    this.dirty(); if (this.table) this.table.crossDirty = true;
    return true;
  }

  // ── control changes ───────────────────────────────────────────────────────
  /** Take another player's permanent. It joins this battlefield as it is (no enters-triggers); `temp` gives it back at end of turn. */
  takeControl(o, opts) {
    const h = o.home;
    // a permanent another player already took (Emberwilde Djinn passing from seat to seat): the newest control effect wins
    // (613.7): it goes back to its owner's side, then to this player (or stays with the owner, if that is this player)
    if (h && h !== this && o.zone === 'battlefield' && o.stolen && o.stolen.back && o.stolen.from && !o.stolen.from.eliminated) {
      const owner = o.stolen.from, card = o.stolen.card; o.stolen.back();
      if (!card || card.zone !== 'battlefield') return null;
      return owner === this ? card : this.takeControl(card, opts);
    }
    if (!h || h === this || o.zone !== 'battlefield' || o.stolen) return null;
    this.note(`    gain control of ${h.name}'s ${o.def.name}${opts.temp ? ' until end of turn' : ''}`);
    h._remove(o); o.zone = 'limbo';
    h.dirty();
    const n = this.newObj(o.def, 'gone');
    // Auras and Equipment stay attached to the permanent under its new controller (a change of control is not a zone change);
    // the state-based check then asks whether each may still be (704.5m "Enchant creature you control", 704.5n).
    const reattach = (from, to) => { for (const hh of this.table ? this.table.games : [h, this]) for (const x of hh.bf) if (x.attachedTo === from) { x.attachedTo = to; hh.dirty(); } };
    n.stolen = { from: h, card: o }; n.isToken = o.isToken; n.counters = o.counters ? Object.assign({}, o.counters) : null;
    n.damage = o.damage; n.tapped = opts.untap ? false : o.tapped; n.sick = !opts.haste; n.enteredTurn = this.turn;
    n.enteredBy = o.enteredBy != null ? o.enteredBy : h.seat;   // T310: it entered under its earlier controller (a change of control is no entering)
    if (opts.haste) n.mods = (n.mods || []).concat({ kw: 'haste', until: 'eot' });
    n.zone = 'battlefield'; this.you.battlefield.push(n); this.dirty();
    reattach(o, n);
    // the same permanent under another controller: cards encoded on it stay encoded (cipher, 702.99)
    const recode = (from, to) => { const cs = h.encodedOn.call({}, from); if (!cs.length) return; for (const c of cs) c.encodedOn = { host: to, moves: to.moves || 0 }; to.encoded = cs.slice(); from.encoded = null; };
    if (o.encoded) { const was = o.zone; o.zone = 'battlefield'; try { recode(o, n); } finally { o.zone = was; } }
    // T183: delayed triggers linked to this permanent ("when that token leaves the battlefield", "when that creature dies this turn") follow it: same permanent
    if (o.whenLeaves) { n.whenLeaves = o.whenLeaves; o.whenLeaves = null; } if (o.whenDies) { n.whenDies = o.whenDies; o.whenDies = null; }
    if (this.table) this.table.crossDirty = true;
    // P25: how long it lasts (613.1b): until end of turn, or while a condition holds (the source stays / stays tapped /
    // the Aura stays attached), checked by Game#sba (Game#controlEnds); the end gives it back (_giveBack)
    if (opts.while) n.stolen.while = opts.while;
    n.stolen.back = () => {
      if (n.zone === 'phased' && n.stolen) { n.stolen.lapsed = true; return; }   // P26f: ends while phased out: back to its owner as it phases in (702.26f, Game#phaseIn)
      if (n.zone !== 'battlefield' || !n.stolen) return;
      if (n.encoded && !h.eliminated) { o.zone = 'battlefield'; recode(n, o); o.zone = 'limbo'; }
      this._remove(n); n.zone = 'gone'; n.stolen = null; this.dirty();
      if (!h.eliminated) { if (n.whenLeaves) { o.whenLeaves = n.whenLeaves; n.whenLeaves = null; } if (n.whenDies) { o.whenDies = n.whenDies; n.whenDies = null; } o.zone = 'battlefield'; o.tapped = n.tapped; o.damage = n.damage || 0; o.counters = n.counters; o.sick = true; o.enteredTurn = h.turn; h.you.battlefield.push(o); h.dirty(); reattach(n, o); this.note(`${o.def.name} goes back to ${h.name}`); }
      else for (const hh of this.table ? this.table.games : [this]) for (const x of hh.bf) if (x.attachedTo === n) { x.attachedTo = null; hh.dirty(); }
      if (this.table) this.table.crossDirty = true;
    };
    // T326: "When you lose control of the creature, tap it" (Ray of Command, read/gain_control.js tapOnLose): as it goes back
    if (opts.tapOnLose) { const back0 = n.stolen.back; n.stolen.back = () => { const held = n.zone === 'battlefield' && !!n.stolen; back0(); if (held && !n.stolen && o.zone === 'battlefield' && !o.tapped) { o.tapped = true; h.dirty(); this.note(`    ${o.def.name} is tapped as ${this.name} loses control of it`); } }; }
    if (opts.temp) ((this.table && this.table.active) || this).endStep.push(() => { if (n.stolen) { n.damage = 0; n.stolen.back(); } });   // the end of this turn, whoever's it is
    return n;
  }
  /** A control effect with a duration ends (its condition no longer holds): the permanent goes back to its owner's control. */
  _giveBack(n) { if (n && n.stolen && n.stolen.back) n.stolen.back(); }
  /**
   * P25: control-changing effects whose duration is a condition (Game#takeControl opts.while), and Auras that say "You
   * control enchanted <permanent>" (read/gain_control.js def.rdSteal): for as long as the Aura is attached.
   */
  controlEnds() {
    let changed = false;
    for (const n of this.bf.slice()) if (n.stolen && n.stolen.while && !n.stolen.while()) { this._giveBack(n); changed = true; }
    // P33b: an effect that lasts "for as long as you control ~ / ~ remains tapped" (effects.js DUR_OPS) ends when that stops
    for (const o of this.bf) if (o.mods && o.mods.some(m => m.while && !m.while())) { this.expireMods(o, m => m.while && !m.while()); this.dirty(); changed = true; }
    for (const a of this.bf.slice()) {
      if (!a.def.rdSteal || a.zone !== 'battlefield' || !a.attachedTo || a.attachedTo.zone !== 'battlefield' || a.attachedTo.kind) continue;
      const host = a.attachedTo, hh = host.home || this;
      if (hh === this || host.stolen) continue;
      const n = this.takeControl(host, { while: () => a.zone === 'battlefield' && a.attachedTo === n && (a.home || this) === this });
      if (n) changed = true;
    }
    return changed;
  }

  // ── Rooms ─────────────────────────────────────────────────────────────────
  /** Locked doors that could be unlocked now (sorcery speed, for the locked half's mana cost). */
  unlockOptions() {
    const out = [];
    for (const obj of this.bf) {
      if (!obj.def.isRoom || obj.unlocked) continue;
      // A clone of a Room keeps its own card in frontDef (Clever Impersonator): it is not a door to unlock here.
      if (obj.frontDef && !obj.frontDef.isRoom) continue;
      const locked = obj.frontDef ? obj.frontDef : obj.def.backDef;
      if (!locked) continue;
      // T200: "Unlock costs you pay cost {N} less" (read/cost.js scope 'unlock'): off the door's generic mana
      let cut = 0; for (const s of this.bf) for (const r of s.def.statics || []) for (const e of (r.a.effects || [])) if (e.op === 'cost_reduction') { const rk = RC.read(e, r.a, s.def); if (rk && rk.scope === 'unlock') cut += rk.generic || 0; }
      const cost = cut ? Object.assign({}, locked.cost, { generic: Math.max(0, (locked.cost.generic || 0) - cut) }) : locked.cost;
      const plan = this.planPay(cost, { unlockOf: obj });   // T157: mana spendable only to unlock a door
      if (plan) out.push({ obj, locked, plan, cost });
    }
    return out;
  }
  unlock(o) {
    const { obj, locked } = o, front = obj.frontDef || obj.def;
    this.note(`unlock ${locked.name} (${front.name})`);
    const cost = o.cost || locked.cost; this.pay(o.plan); this.turnMana += cost.generic + cost.pips.length;
    obj.frontDef = front; obj.def = front.bothDef; obj.unlocked = true; this.dirty();
    this.emit('room_unlocked', { obj, controller: 'you' });   // P53c: "whenever you fully unlock a Room" (eerie; 709.5: its last door)
    // "When you unlock this door": the newly opened half's own enters-triggers.
    for (const rec of obj.def.triggers) {
      const tr = rec.a.trigger;
      if (tr.event === 'etb' && tr.subject && tr.subject.or_self && locked.triggers.some(r => r.a.text === rec.a.text)) this._ability(obj, locked.name, rec.a.effects, { src: obj, abilityText: rec.a.text || '' });
    }
    this.flush();
  }

  // ── sagas ─────────────────────────────────────────────────────────────────
  /** A lore counter goes on a Saga (as it enters, and after its controller's draw step); the chapter it reaches triggers. */
  _lore(obj) {
    if (obj.zone !== 'battlefield' || this.over) return;
    const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
    const chapters = obj.def.triggers.filter(r => r.a.trigger.event === 'saga_chapter').map(r => ({ r, at: chapterNums(r) }));
    if (!chapters.length) return;
    for (const c of chapters) if (!c.at.length) this.skip(obj.def.name, 'saga chapter not read: ' + String(c.r.a.text || '').slice(0, 80));   // P53
    const cs = obj.counters = obj.counters || {};
    const n = cs.lore = (cs.lore || 0) + 1; this.dirty();
    const last = Math.max(...chapters.flatMap(c => c.at));
    for (const c of chapters) if (c.at.includes(n)) {
      this.note(`${obj.def.name} — chapter ${ROMAN[n]}`);
      this._ability(obj, obj.def.name, c.r.a.effects, { src: obj, abilityText: c.r.a.text || '', sagaChapter: obj });
    }
    this.flush();
    // Sacrificed once the last chapter has left the stack (here: by the end of the turn at the latest).
    if (n >= last) this.endStep.push(() => { if (obj.zone === 'battlefield' && obj.def.triggers.some(r => r.a.trigger.event === 'saga_chapter') && (obj.counters || {}).lore >= last) { this.note(`${obj.def.name} is sacrificed (last chapter)`); this.sacrifice(obj); } });
  }

  // ── sacrifice outlets ─────────────────────────────────────────────────────
  /** Abilities, mana or not, whose cost is sacrificing a creature other than the source ("Sacrifice a creature: add {C}{C}"). */
  sacOutlets() {
    const out = [];
    for (const obj of this.bf) for (const rec of obj.def.manaAbilities.concat(obj.def.activated)) {
      const c = rec.a.cost || {}, f = c.sacrifice;
      if (!f || c.other || c.discard || c.remove_counter || c.untap_symbol || c.life || !this.active(obj, rec)) continue;
      const rd = RA.read(rec.a, obj.def);
      if (rd.unread || rd.sacSelf || rd.t.sorcery || rd.t.onceTurn || rd.t.conds.length || this.actTimingWhy(obj, rec, rd)) continue;
      const types = (f.types || []).map(t => String(t).toLowerCase());
      if (types.length && !types.includes('creature') && !types.includes('permanent')) continue;
      if (c.tap && !this.canTapForCost(obj)) continue;
      const cost = parseCost(c.mana);
      if (cost.x) continue;
      out.push({ obj, rec, cost, mana: obj.def.manaAbilities.includes(rec), filter: f });
    }
    return out;
  }
  useSacOutlet(o, fodder) {
    const { obj, rec } = o, c = rec.a.cost || {};
    if (fodder.zone !== 'battlefield' || obj.zone !== 'battlefield' || !F.matches(this, Object.assign({}, o.filter, { controller: null }), fodder, obj)) return false;
    const plan = o.cost.mv ? this.planPay(o.cost, { abilityOf: obj, rec }) : null;   // T122: an ability's cost
    if (o.cost.mv && !plan) return false;
    this.note(`activate ${obj.def.name}, sacrificing ${fodder.def.name}: ${(rec.a.text || '').slice(0, 70)}`);
    if (plan) { this.pay(plan); this.turnMana += o.cost.generic + o.cost.pips.length; }
    if (c.tap) { obj.tapped = true; this.dirty(); }
    this.sacrifice(fodder);
    if (o.mana) require('./effects').run(this, rec.a.effects, { src: obj, abilityText: rec.a.text || '', sacrificed: fodder });   // (T263: "the sacrificed creature's mana value", Soldevi Adnate)
    else this._ability(obj, obj.def.name, rec.a.effects, { src: obj, activated: true, abilityText: rec.a.text || '', sacrificed: fodder });
    this.flush();
    return true;
  }

  // ── planeswalkers ─────────────────────────────────────────────────────────
  /** T18: the turn a loyalty activation counts in (606.3): this seat's own turn key, or another player's turn (only reachable with
   *  Teferi, Temporal Archmage's emblem, Game#instantLoyalty) by the table's turn. */
  loyKey() { return this.table && this.table.active && this.table.active !== this ? 'at:' + this.table.turnId() : this.turnKey; }
  /** T18: "You may activate loyalty abilities of planeswalkers you control on any player's turn any time you could cast an
   *  instant" (an emblem's words, read by read/grant_ability.js instantLoyalty): legal.js offers them at instant speed. */
  instantLoyalty(obj) { const v = obj && obj.def && !obj.neutered ? RS.rdr(obj.def).selfInstantLoyalty : null; return (this.emblems || []).some(em => GA.instantLoyalty(em.text)) || (v === 'entered' ? obj.enteredTid === (this.table ? this.table.turnId() : this.turnKey) : !!v); }   // T32: Teferi, Master of Time (its own); T201 'entered': The Wandering Emperor, the turn it entered   // T32: Teferi, Master of Time (its own)
  /** Loyalty abilities this planeswalker could use now (one per turn, at sorcery speed). */
  /** T133: the loyalty abilities this planeswalker has now: its printed ones and those an Aura on it gives ('Enchanted planeswalker
   *  has "[+1]: …"', read/grant_ability.js grant_loyalty; the planeswalker's controller activates them, 113.6). One record per
   *  Aura, kept on it so a legal action's record stays the same object. */
  loyaltyAbilitiesOf(obj) {
    const d = obj.def, extra = [];
    if (obj.zone === 'battlefield' && (this.grants('grantLoyalty') || []).length) for (const k of this.grants('grantLoyalty')) {
      if (k.src.attachedTo !== obj || this.lostSince(obj, k.src.ts)) continue;
      const cache = k.src._glRecs || (k.src._glRecs = new Map());
      if (!cache.has(k.idx)) cache.set(k.idx, { a: k.a, loyalty: k.loyalty, idx: k.idx, granted: true, granter: k.src });
      extra.push(cache.get(k.idx));
    }
    return extra.length ? d.loyaltyAbilities.concat(extra) : d.loyaltyAbilities;
  }
  loyaltyOptions(obj) {
    const d = obj.def, all = this.loyaltyAbilitiesOf(obj);
    if (!all.length || obj.zone !== 'battlefield' || (this.table && this.table.splitSecond())) return [];
    if (this.table && this.table.cantActivateWhy(this, obj, all[0].a)) return [];   // P54b: Deadlock Trap on a planeswalker
    obj.used = obj.used || {};
    // 606.3: once a turn; twice with Oath of Teferi / Urza Assembles the Titans (T18: read/restriction.js pwTwice, form pw_twice); The
    // Chain Veil's "as though none … have been activated" adds one (obj.used.pwMore)
    const lk = this.loyKey();
    if (obj.used.pw === lk) {
      const n = obj.used.pwN && obj.used.pwN.key === lk ? obj.used.pwN.n : 1;
      const allow = 1 + ((this.pwTwiceKey === lk || this.bf.some(o => !o.neutered && !o.phasedOut && RS.rdr(o.def).pwTwice)) ? 1 : 0) + (obj.used.pwMore && obj.used.pwMore.key === lk ? obj.used.pwMore.n : 0);
      if (n >= allow) return [];
    }
    const have = (obj.counters || {}).loyalty || 0;
    const out = [];
    // T238: a tax on activated abilities (Table#actTax: Tithe Taker, Suppression Field) is mana a loyalty ability costs too (606.4,
    // 601.2f): only one the mana pays is offered; Game#activateLoyalty pays it
    const lt = this.table ? this.table.actTax(this, all[0].a) : 0;
    if (lt && !this.planPay(parseCost('{' + lt + '}'), obj)) return [];
    for (const rec of all) {
      // T21: "−X": any X from 0 to its loyalty (606.4: a cost of removing more counters than it has can't be paid); "+X" is none printed
      if (!Number.isFinite(rec.loyalty)) { if (rec.loyaltyX !== -1) { this.skip(d.frontName || d.name, 'loyalty ability with an X cost'); continue; } if (rec.a.cost && rec.a.cost.sacrifice && !this.loyaltyFodder(obj, rec)) continue; out.push(rec); continue; }
      // "−2: Sacrifice an artifact. If you do, …": needs something to sacrifice that is worth less than what comes back.
      if (rec.a.cost && rec.a.cost.sacrifice && !this.loyaltyFodder(obj, rec)) continue;
      if (have + rec.loyalty >= 0) out.push(rec);
    }
    return out;
  }
  /** The permanent a loyalty ability's sacrifice cost would take: the cheapest match, and only when the trade is worth it. */
  loyaltyFodder(obj, rec) {
    const f = Object.assign({}, rec.a.cost.sacrifice, { controller: null });
    const worth = o => (o.isToken ? -1 : o.def.mv) + (o.def.manaAbilities.length ? 3 : 0);     // a mana rock is worth more than its cost
    const fodder = this.bf.filter(o => o !== obj && F.matches(this, f, o, obj)).sort((a, b) => worth(a) - worth(b))[0];
    if (!fodder) return null;
    const flat = l => (l || []).flatMap(e => (e.sub ? flat(e.sub) : [e]));
    const back = flat(rec.a.effects).find(e => (e.op === 'reanimate' || e.op === 'return_from_gy') && e.target && e.target.object);
    if (back) {
      const bf = Object.assign({}, back.target.object, { zone: null, controller: null });
      if (!this.you.graveyard.some(c => F.matches(this, bf, c, obj) && c.def.mv >= worth(fodder) + 2)) return null;
    }
    return fodder;
  }
  /** P31f: an ability was activated (read/trigger_activates_ability.js): its source, its kind, a mana ability, {T} in its cost;
   *  T342: paidAbil, the mana abilities whose mana paid for it (Game#pay plan.paidAbil). */
  actEvent(obj, kind, a, paidAbil) {
    const effs = (a && a.effects) || [];
    this.emit('activates_ability', { obj, kind: kind || null, mana: effs.length > 0 && effs.every(e => e.op === 'add_mana'), tap: !!(a && a.cost && a.cost.tap), controller: 'you', paidAbil: paidAbil || [] });
  }
  /**
   * T342: a mana ability whose mana sets off a trigger as it is spent ("{1}{U}, {T}, Exile seven cards from your graveyard: Add
   * {U}. When you spend this mana to cast a spell or activate an ability, copy that spell or ability", Sunken Palace: cards.js
   * splitSpentRider files the triggers with trigger.spentFrom). It makes less than it costs, so Game#sources offers it only as a
   * filter and the planner never picks it for its trigger: before a spell (kind 'cast') or an ability ('activate') is paid for,
   * the pilot may activate it first (605.3a: a mana ability may be activated before paying, 601.2g / 602.2b); its mana floats
   * with its ability's name (floatSrc) and the payment spends the floating mana first (mana.js planOnce). The person is asked
   * (human.js chooseSpendRider). Options: those whose own costs and then the payment can both be paid.
   */
  spentRiderOptions(on, cost, kind) {
    if (!cost || cost.generic + cost.pips.length === 0) return [];
    const ev = kind === 'cast' ? 'cast_spell' : 'activates_ability', out = [], srcs = this.sources();
    const readOk = r => { try { return ev === 'cast_spell' ? !require('./read/trigger_cast_spell').read(r).unread : !P31F.activates_ability.read(r).unread; } catch (_) { return false; } };
    for (const s of srcs) {
      const recs = ((s.obj.def && s.obj.def.triggers) || []).filter(r => r.a && r.a.trigger && r.a.trigger.event === ev && r.a.trigger.spentFrom && readOk(r));
      if (!recs.length) continue;
      for (const alt of [s].concat(s.alts || [])) {
        if (!alt || !alt.abilText || !(alt.units || []).length || !recs.some(r => r.a.trigger.spentFrom === alt.abilText)) continue;
        const others = srcs.filter(x => x.obj !== s.obj);
        const inPlan = planPayment({ generic: alt.input || 0, pips: (alt.inputPips || []).slice() }, this.you.pool, others);
        if (!inPlan || !planPayment(cost, inPlan.poolAfter.concat(alt.units), others.filter(x => !inPlan.tap.includes(x.id)))) continue;
        out.push({ obj: s.obj, alt, kind });
      }
    }
    return out;
  }
  /** T342: activate the mana ability of a spentRiderOptions option: its costs, then its mana floating (Game#spentRiderOptions). */
  activateSpentRider(r) {
    const { obj, alt } = r;
    if (!obj || obj.zone !== 'battlefield' || obj.tapped) return false;
    const ic = { generic: alt.input || 0, pips: (alt.inputPips || []).slice() };
    obj.tapped = true; this.dirty();   // {T} (so no payment of its own cost taps it for mana)
    const pl = ic.generic + ic.pips.length ? (this.livePlan ? this.livePlan(ic, null, null) : this.planPay(ic)) : null;
    if (ic.generic + ic.pips.length && !pl) { obj.tapped = false; this.dirty(); return false; }
    this.note(`activate ${obj.def.name}: ${alt.abilText}`);
    if (pl) this.pay(pl);
    if (alt.life) this.loseLife(alt.life, { pay: true });
    if (alt.extra) alt.extra();
    this.tappedNow(obj); this.manaTapped(alt);
    const units = alt.units.map(u => M.tagUnit(u, M.srcRec(alt)));
    this.you.pool = this.you.pool.concat(units);
    this.you.floatSrc = (this.you.floatSrc || []).concat(units.map(u => ({ u, obj, text: alt.abilText })));
    if (alt.riders) this.manaRiders([alt]);
    this.dirty();
    return true;
  }
  /** T342: before paying `info` (a spell's or an ability's), the pilot's pick of spentRiderOptions, activated; the plan made again. */
  spentRiderFirst(on, info, kind, spendOn) {
    if (!this.pilot.chooseSpendRider) return info;
    const opts = this.spentRiderOptions(on, info.cost, kind);
    if (!opts.length) return info;
    const pick = this.pilot.chooseSpendRider(this, opts, on, kind, info.cost);
    if (!pick || !opts.includes(pick)) return info;
    const before = info.plan;
    if (!this.activateSpentRider(pick)) return info;
    const np = this.livePlan ? this.livePlan(info.cost, null, spendOn) : this.planPay(info.cost, spendOn);
    if (!np) { this.skip(pick.obj.def.name, 'spent-mana ability activated, then no payment found (' + kind + ')'); return Object.assign({}, info, { plan: before }); }
    return Object.assign({}, info, { plan: np });
  }
  activateLoyalty(obj, rec, opts) {
    this.exercise(obj.def);
    // T21: "−X": X chosen as the cost is paid (601.2b, 602.2b), 0 to the loyalty it has; the effects read it as the paid X (ctx.x)
    let xLoy = null;
    if (rec.loyaltyX === -1) { const have = Math.max(0, (obj.counters || {}).loyalty || 0); let n = opts && opts.x != null ? +opts.x : this.pilot.chooseLoyaltyX ? +this.pilot.chooseLoyaltyX(this, obj, rec, have) : have; n = Math.max(0, Math.min(have, Number.isFinite(n) ? Math.floor(n) : 0)); xLoy = n; rec = Object.assign({}, rec, { loyalty: -n }); }
    // T238: the tax on activated abilities (Table#actTax), paid with the loyalty cost (Game#loyaltyOptions offered only what it pays)
    { const lt = this.table ? this.table.actTax(this, rec.a) : 0;
      if (lt) { const pl = this.planPay(parseCost('{' + lt + '}'), obj); if (!pl) { this.skip(obj.def.name, 'loyalty ability tax of {' + lt + '} not payable'); return; } this.pay(pl); this.note(`    pays {${lt}} more to activate (a tax on activated abilities)`); } }
    const lk = this.loyKey();
    obj.used = obj.used || {}; if (obj.used.pw === lk) obj.used.pw2 = lk; obj.used.pw = lk; this.loyaltyKey = this.turnKey;
    obj.used.pwN = obj.used.pwN && obj.used.pwN.key === lk ? { key: lk, n: obj.used.pwN.n + 1 } : { key: lk, n: 1 };   // T18: activations this turn (loyaltyOptions)
    const c = obj.counters = obj.counters || {};
    // a +N cost puts loyalty counters as a cost (counter replacements that say "an effect" do not apply: Doubling Season);
    // a -N cost removes them
    if (rec.loyalty > 0) this.putCounters(obj, { loyalty: rec.loyalty }, { cost: true, by: this }); else c.loyalty = (c.loyalty || 0) + rec.loyalty;
    this.dirty();
    this.note(`${obj.def.name} (loyalty ${c.loyalty}): ${(rec.a.text || '').slice(0, 90)}`);
    // "Whenever you activate a loyalty ability" (Ajani Unrelenting): it triggers as the ability is activated
    // (T321: it waits until the ability is on the stack, 602.2i / 603.3: the flush after _ability puts it above the ability, so
    // "copy that ability" (Jaya's Phoenix) finds it there)
    this.emit('activates_ability', { obj, loyalty: true, kind: 'loyalty', controller: 'you' });
    const ctx = { src: obj, activated: true, loyalty: true, abilityText: rec.a.text || '' };
    if (xLoy != null) { ctx.x = xLoy; ctx.xChosen = true; this.note(`    X = ${xLoy}`); }
    if (rec.a.cost && rec.a.cost.sacrifice) {
      let fodder = this.loyaltyFodder(obj, rec);
      // T34: the person chooses what they sacrifice (any creature the words allow, not only the AI's cheapest)
      if (fodder && this.isHuman && this.pilot.chooseSacrifice) { const f = Object.assign({}, rec.a.cost.sacrifice, { controller: null }), cands = this.bf.filter(o => o !== obj && F.matches(this, f, o, obj)); if (cands.length > 1) { const pick = [].concat(this.pilot.chooseSacrifice(this, cands, 1, obj) || [])[0]; if (cands.includes(pick)) fodder = pick; } }
      if (fodder) { this.sacrifice(fodder); ctx.mayPay = { paid: true }; ctx.sacrificed = fodder; }
    }
    this._ability(obj, obj.def.name, rec.a.effects, ctx);
    this.flush();
  }

  // ── abilities used from other zones ───────────────────────────────────────
  /** "Discard this card: …" (cycling and its variants, channel). Returns { plan, cost } or null. */
  /** "Ninjutsu / equip abilities you activate cost {1} less": the total cut for that kind of ability. */
  /** "Activated abilities of creatures [you control] cost {N} less" (read/cost.js by 'group'): the cut for this object's ability, any seat's. */
  /** T37: the permanent types (artifact, creature, land, …) of ours with an activated ability activated this turn, mana abilities included. */
  actTypesNow() {
    const now = this.table ? this.table.turnId() : this.turnKey;
    if (!this.actTypes || this.actTypes.key !== now) this.actTypes = { key: now, types: new Set() };
    return this.actTypes.types;
  }
  /** T37: an ability of `obj` was activated: its types go into actTypesNow (a first-ability cut, if any, is used up). */
  noteActTypes(obj, isMana, generic) {
    if (!obj || !obj.def || obj.zone !== 'battlefield') return;
    const set = this.actTypesNow(), ts = ['artifact', 'creature', 'land', 'planeswalker', 'enchantment'].filter(t => (t === 'creature' ? this.isCreature(obj) : t === 'land' ? this.isLandObj(obj) : obj.def.types.has(t)));
    // a mana ability with generic mana in its cost that is the first of its type this turn: its cost was not cut (a gap, never silent)
    if (isMana && generic > 0 && ts.some(t => !set.has(t)) && this.bf.some(o => !o.neutered && o.def.statics.some(r => (r.a.effects || []).some(e => { if (e.op !== 'cost_reduction') return false; const rd = RC.read(e, r.a, o.def); return rd.first && rd.types.some(t => ts.includes(t) && !set.has(t)); }))))
      this.skip(obj.def.name, 'the first activated ability each turn cost cut not applied to a mana ability');
    for (const t of ts) set.add(t);
  }
  groupAbilityCut(obj, floor, isMana, gyOnly) {
    // the cuts of this floor (1: "can't reduce the mana in that cost to less than one mana"; 0: none) that fit this permanent
    let n = 0;
    // T159 'gycard': an ability of a card in its controller's graveyard (Convergence of Dominion), only from
    // Game#graveyardActivatable (gyOnly); rd.cond: the static's "As long as ..." checked on its own controller
    const fits = t => (gyOnly ? t === 'gycard' && obj.zone === 'graveyard' : t === 'any' ? true : t === 'gycard' ? false : t === 'creature' ? this.isCreature(obj) : t === 'land' ? this.isLandObj(obj) : /^sub:/.test(t) ? F.hasSub(this, obj, t.slice(4)) : obj.def.types.has(t));   // T36 'any': Zirda   // T247 'sub:food': Sam, Loyal Attendant
    for (const h of this.table ? this.table.games.filter(x => !x.eliminated) : [this]) for (const o of h.bf) {
      if (o.neutered) continue;
      for (const r of o.def.statics) for (const e of r.a.effects || []) {
        if (e.op !== 'cost_reduction') continue;
        const rd = RC.read(e, r.a, o.def);
        if (rd.first && (h !== this || isMana || (rd.types || []).some(t => this.actTypesNow().has(t)))) continue;   // T37: Tezzeret's first ability each turn (not a mana ability's cost: Game#manaTapped says so)
        if (rd.by === 'group' && (rd.attached ? o.attachedTo === obj : true) && (!rd.token || !!obj.isToken) && (!rd.mine || h === this) && (rd.floor || 0) === (floor == null ? 1 : floor) && (rd.types || ['creature']).some(fits) && !(isMana && (rd.types || []).includes('any')) && (!rd.cond || F.condition(h, e.condition, { src: o }) === true)) n += rd.n === 'power' ? Math.max(0, h.chars(o).power) : rd.n;   // T145: token / attached / X = its power   // T36: Zirda's 'that aren't mana abilities'
      }
    }
    return n;
  }
  /** This turn's spell cost cuts that fit this card (read/cost.js scope 'turn'). */
  turnCutsFor(obj) {
    if (!this.turnCuts || !this.turnCuts.length) return [];
    const now = this.table ? this.table.turnId() : this.turnKey, d = obj.def;
    this.turnCuts = this.turnCuts.filter(t => t.turn === now);
    const ty = d.types || new Set(), fits = k => !k || (k === 'noncreature' ? !ty.has('creature') : k === 'instant or sorcery' ? ty.has('instant') || ty.has('sorcery') : ty.has(k));
    const CS = require('./read/trigger_cast_spell');   // T107: spell words ("historic", "black or red") and "from exile"
    const wordsFit = w => { if (!w) return true; const f = CS.readSpellWords(w); return !f.unread && CS.spellFits(this, f, obj, null, F); };
    return this.turnCuts.filter(t => fits(t.kind) && wordsFit(t.words) && (!t.fromExile || obj.zone === 'exile'));
  }
  /** The equip cuts that follow the target (read/cost.js equip_target) on our permanents: [{ o, host, n }]. */
  equipTargetCuts() {
    const out = [];
    for (const o of this.bf) if (!o.neutered) for (const rec of o.def.statics) for (const e of rec.a.effects || []) {
      if (e.op !== 'cost_reduction') continue;
      const rd = RC.read(e, rec.a, o.def);
      if (rd.by === 'equip_target' && this.active(o, rec)) out.push({ o, host: rd.host, n: rd.n });
    }
    return out;
  }
  /** An equip ability's cost when `h` is its target: base, less Dragonfire Blade's colours and the cuts that name h. */
  /**
   * T238: raise `cost` to the table's floor on a spell's total cost (Table#spellFloor, Trinisphere; 601.2f: after every increase
   * and reduction). `paid` mana already paid another way (delve, convoke) still counts toward the total. What the floor added
   * before is taken off first, so it can be applied again as the cost changes; true when the cost changed.
   */
  applyFloor(cost, obj, paid) {
    const fl = this.table ? this.table.spellFloor(this, obj) : 0;
    const was = cost.floorAdd || 0;
    if (!fl && !was) return false;
    cost.generic -= was;
    const total = cost.generic + cost.pips.length + (cost.phy || []).length + (paid || 0);
    cost.floorAdd = Math.max(0, fl - total);
    cost.generic += cost.floorAdd;
    return cost.floorAdd !== was;
  }
  /** T188: the taxes opponents' permanents put on this seat's activated ability by what it targets (read/cost.js scope 'target',
   *  ability: Kopala): { n, fits } while a permanent one names is on the battlefield and the ability targets a permanent. */
  abilityTargetTax(obj, a) {
    if (!this.table || !/\btarget (?!players?\b|opponents?\b|spells?\b|cards?\b|activated|triggered|abilit)/i.test(String((a && a.text) || '').replace(/\([^)]*\)/g, ''))) return null;
    const avoid = []; let n = 0; const everyBf = this.bf.concat(this.foreignBf());
    for (const h of this.table.games) {
      if (h === this || h.eliminated) continue;
      for (const o of h.bf) for (const tr of targetCostRecs(o.def)) {
        const rd = tr.rd;
        if (!rd.ability || rd.who !== 'opp' || !h.active(o, tr.rec)) continue;
        const fits = x => RC.aimFits(rd.aim, x, h, o, h);
        if (!everyBf.some(fits)) continue;
        avoid.push(fits); n += rd.n || 0;
      }
    }
    return avoid.length ? { n, fits: x => avoid.some(f => f(x)) } : null;
  }
  equipHostCost(base, rd, h) {
    const k = cloneCost(base);
    const n = (rd && rd.cut && rd.cut.colours ? rd.cut.n * this.colorCount(h) : 0)
      + this.equipTargetCuts().filter(c => (c.host === 'self' ? c.o === h : c.o.attachedTo === h)).reduce((s, c) => s + c.n, 0);
    k.generic = Math.max(0, k.generic - n);
    return k;
  }
  /** T24: "[During your turn, ]you may activate equip abilities any time you could cast an instant" (Forge Anew, Leonin Shikari:
   *  read/restriction.js rdr.equipFlash 'turn' / 'any'): an equip ability `rec` at instant speed now. */
  equipFlashNow(rec) {
    if (!rec || !rec.a || !/^equip\b/i.test(String(rec.a.text || '').replace(/^[^—.]{0,40} — /, '').trim())) return false;
    const mine = this.table ? this.table.active === this : this.phase !== 'opp';
    return this.bf.some(o => { if (o.neutered || o.phasedOut) return false; const f = RS.rdr(o.def).equipFlash; return f === 'any' || (f === 'turn' && mine); });
  }
  /** T18: a permanent of ours that lets the first equip ability of the turn ("each turn") or of our turn ("during each of your
   *  turns") cost {0} (read/cost.js by 'equip_free'), if this equip would be that first one: its name, else null. */
  equipFreeNow() {
    const tid = this.table ? this.table.turnId() : this.turnKey, mine = this.phase !== 'opp' && (!this.table || this.table.active === this);
    for (const o of this.bf) if (!o.neutered && !o.phasedOut) for (const rec of o.def.statics) for (const e of rec.a.effects || []) {
      if (e.op !== 'cost_reduction') continue;
      const rd = RC.read(e, rec.a, o.def);
      if (rd.by !== 'equip_free' || !this.active(o, rec)) continue;
      if (rd.cond) { const c = F.condition(this, e.condition, { src: o }); if (c == null) { this.skip(o.def.name, 'equip for {0}: condition not read: ' + e.condition.text); continue; } if (!c) continue; }
      if (rd.each ? this.forgeTid !== tid : mine && this.forgeKey !== this.turnKey) return o.def.name;
    }
    return null;
  }
  /** T326: a permanent of yours lets the first card you cycle this turn be cycled for {0} (read/cost.js 'cycle_free'). */
  cycleFreeNow() {
    const tk = this.table ? this.table.turnId() : this.turnKey;
    if (this.dTurn && this.dTurn.key === tk && this.dTurn.cycles > 0) return false;
    for (const o of this.bf) if (!o.neutered && !o.phasedOut) for (const rec of o.def.statics) for (const e of rec.a.effects || []) {
      if (e.op !== 'cost_reduction' || !this.active(o, rec)) continue;
      if (RC.read(e, rec.a, o.def).by === 'cycle_free') return true;
    }
    return false;
  }
  abilityCut(kind, obj) {
    let n = 0;
    for (const o of this.bf) if (!o.neutered) for (const k of RA.othersCuts(o.def)) if (k.kind === kind && !(k.other && o === obj)) n += k.per ? k.n * (F.quantity(this, k.per, { src: o, g: this }, 0) || 0) : k.n;   // (T201 k.other: "of other Equipment"; T312 k.per: for each permanent counted)
    return n;
  }
  handActivatable(obj, rec) {
    if (obj.zone !== 'hand' || (this.table && this.table.splitSecond())) return null;         // split second (702.61a)
    if (this.table && this.table.zoneActBanWhy(this, obj)) return null;   // T155: a player's activation ban (Abeyance)
    if (RKW.maxSpeedOff(this, obj.def, rec)) return null;   // K6b: max speed (702.178b)
    const rd = RA.read(rec.a, obj.def);
    if (rd.unread) { this.skip(obj.def.name, 'ability cost not modelled: ' + rd.unread); return null; }
    if (this.actTimingWhy(obj, rec, rd)) return null;
    if (this.activationCondition(obj, rec.a) === false) return null;
    if (!this.targetsAvailable(rec.a.effects || [], obj, { words: rec.a.text || '' })) return null;   // K6: no legal target, can't be activated (602.2b, 601.2c: bloodrush with no attacking creature)
    // P50: "Cycling—Pay 2 life" (Street Wraith): the life is paid with the rest of the cost (119.4: no more than you have)
    if (rec.cycInst && rec.cycInst.cost.life && (this.you.life < rec.cycInst.cost.life || this.lifeFrozen())) return null;
    // T326: "Cycling—Sacrifice a land" (Edge of Autumn): something to sacrifice (read/cost.js gerund parts, paid by payGyExtra)
    if (rec.cycInst && rec.cycInst.cost.parts && !rec.cycInst.cost.parts.every(p => p.k === 'sac' && this.gyExtraSacCands(p, obj).length >= p.n)) return null;
    const cost = parseCost((rec.a.cost || {}).mana);
    if (cost.phy.length) { this.skip(obj.def.name, 'Phyrexian mana in an ability activated from the hand is not paid'); return null; }
    // Channel: "This ability costs {1} less to activate for each legendary creature you control" (Sokenzan, Eiganjo…): rd.cut.
    // Cycling: "Cycling abilities you activate cost {1} less" (Fluctuator) — the other card's static, abilityCut.
    if (rd.cut) cost.generic = Math.max(0, cost.generic - this.abilityCutOf(obj, rd.cut));
    if (rd.cycling) cost.generic = Math.max(0, cost.generic - this.abilityCut('cycling'));
    // T326: {0} rather than the cycling cost, for the first card cycled this turn (Gavi): a may; only a cost of mana alone
    if (rd.cycling && !(rec.cycInst && (rec.cycInst.cost.life || rec.cycInst.cost.parts)) && this.cycleFreeNow()) { cost.generic = 0; cost.pips = []; cost.x = 0; }
    // "Channel — {X}{G}{G}, Discard this card" (Arashi): X as large as the mana allows, at least 1, as on the battlefield.
    let x = 0;
    const on = { abilityOf: obj, rec };   // T122: mana restricted to abilities pays this one (a hand ability is an ability)
    if (cost.x) { x = Math.floor((this.available(on) - cost.generic - cost.pips.length) / cost.x); if (x < 1) return null; cost.generic += x * cost.x; }
    const plan = this.planPay(cost, on);
    return plan ? { plan, cost, x } : null;
  }
  activateFromHand(obj, rec, info) {
    const rdh = RA.read(rec.a, obj.def); obj.used = obj.used || {}; obj.used['a' + rec.idx] = this.turnKey;
    if (rdh.t.once) obj.used['once' + rec.idx] = true;
    this.note(`${rdh.handStay ? 'activate' : rdh.handExile ? 'exile' : 'discard'} ${obj.def.name}${rdh.handStay ? ' from hand' : ''} for its ability: ${(rec.a.text || '').slice(0, 70)}`);
    this.pay(info.plan); this.turnMana += info.cost.generic + info.cost.pips.length;
    if (rec.cycInst && rec.cycInst.cost.life) this.loseLife(rec.cycInst.cost.life, { pay: true });   // P50
    if (rec.cycInst && rec.cycInst.cost.parts) this.payGyExtra(obj, rec.cycInst.cost.parts);   // T326: the sacrifice (602.2b: paid with the cost)
    // (P11b) "Exile this card from your hand" (Glamorous Outlaw): exiled, not discarded (no discard event)
    // P15d: "{4}: Put this card from your hand onto the battlefield" (Talon Gates of Madara): it stays in hand; the effect moves it
    if (rdh.handReveal) this.note(`    reveals ${obj.def.name} from hand`);   // T15: forecast (702.57a): revealed, kept in hand
    if (rdh.handStay) { this.actEvent(obj, null, rec.a); this._ability(obj, obj.def.name, rec.a.effects, { src: obj, x: info.x || 0, activated: true, abilityText: rec.a.text || '' }); this.flush(); return; }
    if (rdh.handExile) { this.move(obj, 'exile'); this.actEvent(obj, null, rec.a); this._ability(obj, obj.def.name, rec.a.effects, { src: obj, x: info.x || 0, activated: true, abilityText: rec.a.text || '' }); this.flush(); return; }
    this.move(obj, 'graveyard');
    { const tk = this.table ? this.table.turnId() : this.turnKey; if (!this.dTurn || this.dTurn.key !== tk) this.dTurn = { key: tk, batches: 0, cycles: 0 };
      const cyc = !!rdh.cycling;   // P31d: cycling (702.29) is the discard that "cycle" triggers hear; channel and the like are plain discards
      this.emit('discard', { obj, cycled: cyc, cycNth: cyc ? ++this.dTurn.cycles : 0, cycleX: cyc ? info.x || 0 : null, dBatch: { objs: [obj], nth: ++this.dTurn.batches } }); }
    this.actEvent(obj, rdh.cycling ? 'cycling' : null, rec.a);   // P31f
    this._ability(obj, obj.def.name, rec.a.effects, { src: obj, x: info.x || 0, activated: true, abilityText: rec.a.text || '' });
    this.flush();
  }
  /**
   * "Activate only if … (602.5b): true when every such condition holds or there is none, false when one does not. The words are
   * read in read/activated.js (rd.t.conds) and each condition by the condition reader (filter.condition). A condition the engine
   * cannot read is NOT allowed through: the ability cannot be activated and the card is flagged (Game#skip).
   */
  activationCondition(obj, a) {
    const rd = RA.read(a, obj.def);
    for (const cond of rd.t.conds) {
      const r = F.condition(this, { text: 'Activate only ' + cond }, { src: obj });
      if (r === null) { this.skip(obj.def.name, 'activation condition not read: Activate only ' + cond); return false; }
      if (!r) return false;
    }
    return true;
  }
  graveyardActivatable(obj, rec) {
    const rd = RA.read(rec.a, obj.def);
    if (obj.zone !== (rd.zone === 'command' ? 'command' : 'graveyard') || (this.table && this.table.splitSecond())) return null;    // split second (702.61a)
    if (rd.zone === 'command' && obj.home !== undefined && obj.stolen) return null;
    if (this.table && this.table.zoneActBanWhy(this, obj)) return null;   // T150: Ashes of the Abhorrent (lock actsFrom)
    if (RKW.maxSpeedOff(this, obj.def, rec)) return null;   // K6b: max speed, from the graveyard too (702.178b)
    if (rd.unread) { this.skip(obj.def.name, 'ability cost not modelled: ' + rd.unread); return null; }
    // "Activate only as a sorcery" (Renew, Kheru Goldkeeper), "only during your upkeep", "only once each turn": as on the battlefield.
    if (this.actTimingWhy(obj, rec, rd)) return null;
    if (this.activationCondition(obj, rec.a) === false) return null;
    const cost = parseCost((rec.a.cost || {}).mana);
    if (cost.x) return null;
    // T159: "activated abilities of cards in your graveyard cost {2} less" (Convergence of Dominion; never below one mana when it says so)
    if (obj.zone === 'graveyard') { const g1 = this.groupAbilityCut(obj, 1, false, true); if (g1 && cost.generic + cost.pips.length > 1) cost.generic = Math.max(0, cost.generic - Math.min(g1, cost.generic + cost.pips.length - 1));
      const g0 = this.groupAbilityCut(obj, 0, false, true); if (g0) cost.generic = Math.max(0, cost.generic - g0); }
    if (cost.phy.length) { this.skip(obj.def.name, 'Phyrexian mana in an ability activated from the graveyard is not paid'); return null; }
    const exileCands = rec.gyExileKinds ? this.you.graveyard.filter(o => o !== obj && rec.gyExileKinds.some(k => o.def.types.has(k))) : null;
    if (exileCands && !exileCands.length) return null;                 // nothing to exile for the cost: it cannot be activated
    // P19: a cost paid from the battlefield by an ability that works from the graveyard: "Sacrifice a land" (Earthquake Dragon),
    // "Return two lands you control to their owner's hand" (Multani)
    const c = rec.a.cost || {};
    let sacCands = null, retOwn = null;
    let sacNs = null;
    // FIX5: "Sacrifice a Swamp and a Forest" (Jarad): read/activated.js sac_n groups, each paid with a different permanent
    if (rd.sacN) { sacNs = rd.parts.filter(p => p.k === 'sac_n').map(p => ({ n: p.n, cands: this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && RA.fits(this, F, p.f, o)) })); if (!sacGroupsPlan(sacNs)) return null; }
    else if (c.sacrifice && !rd.sacSelf) { sacCands = F.select(this, c.sacrifice, obj).filter(o => o.zone === 'battlefield' && o !== obj); if (!sacCands.length) return null; }
    { const ro = (rd.parts || []).find(p => p.k === 'return_own'); if (ro) { const cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && RA.fits(this, F, ro.f, o)); if (cands.length < ro.n) return null; retOwn = { n: ro.n, cands }; } }
    // T15: "{1}{W}, Blight 2: Return this card from your graveyard to your hand" (Evershrike's Gift): a creature of yours pays
    let blight = null;
    { const bp = (rd.parts || []).find(p => p.k === 'blight'); if (bp) { const cands = this.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && this.isCreature(o)); if (!(this.isHuman ? cands : cands.filter(o => this.chars(o).toughness - (o.damage || 0) > bp.n)).length) return null; blight = { n: bp.n, cands }; } }
    // T198: a target card in a graveyard (Sandman's "and target land card"): none there, it can't be activated (602.2b), as on the battlefield
    { const a = rec.a; if ((a.effects || []).some(e => e.target && e.target.n_targets && !e.target.up_to && e.target.object && !e.target.object.all && (e.target.object.zone === 'graveyard' || (e.zone_from === 'graveyard' && !(e.rd && e.rd.whenDies))) && RA.saysTarget(e) && !/\bX\b/.test(JSON.stringify(e.target.object))) && !this.targetsAvailable(a.effects, obj)) return null; }
    // T291: "Tap three untapped Clerics you control: Return this card from your graveyard to your hand" (Gangrenous Goliath): untapped
    // permanents of yours that fit (tapping for a cost other than {T} ignores summoning sickness, 302.6)
    let tapOther = null;
    for (const p of (rd.parts || []).filter(x => x.k === 'tap_others')) {
      if (p.x) { this.skip(obj.def.name, 'ability cost not modelled from the graveyard: tap X'); return null; }
      const cands = this.bf.filter(o => !o.tapped && !o.phasedOut && o.zone === 'battlefield' && !(tapOther || []).includes(o) && RA.fits(this, F, p.f, o));
      if (cands.length < p.n) return null;
      const pw = o => this.isCreature(o) ? this.chars(o).power : -1;
      tapOther = (tapOther || []).concat(cands.slice().sort((x, y) => (y.sick ? 1 : 0) - (x.sick ? 1 : 0) || pw(x) - pw(y)).slice(0, p.n));
    }
    const plan = this.planPay(cost, { abilityOf: obj, rec });   // T122: an ability's cost (restricted floating mana that may pay it)
    return plan ? { plan, cost, exileCands, sacCands, sacNs, retOwn, blight, tapOther } : null;
  }
  /** T15: blight N as a cost: the controller puts N -1/-1 counters on a creature it controls (picked as the cost is paid). */
  payBlight(obj, b) {
    const live = b.cands.filter(o => o.zone === 'battlefield' && (o.home || this) === this && this.isCreature(o)), n = b.n;
    const pick = ((this.pilot.chooseCostCards ? this.pilot.chooseCostCards(this, live, 1, obj, 'blight', n) : null) || []).find(o => live.includes(o)) || live[0];
    if (pick) { this.note(`    blights ${n}: ${n} -1/-1 counter${n === 1 ? '' : 's'} on ${pick.def.name}`); this.addCounter(pick, '-1/-1', n); this.dirty(); }
    else this.skip(obj.def.name, 'cost not paid: blight ' + n);
  }
  activateFromGraveyard(obj, rec, info) {
    { const rdg = RA.read(rec.a, obj.def); obj.used = obj.used || {}; obj.used['a' + rec.idx] = this.turnKey; if (rdg.t.once) obj.used['once' + rec.idx] = true; }
    const where = RA.read(rec.a, obj.def).zone === 'command' ? 'command zone' : 'graveyard';
    this.note(`${rec.gyKeep ? 'activate' : 'exile'} ${obj.def.name} ${rec.gyKeep ? 'in' : 'from'} the ${where}: ${(rec.a.text || '').slice(0, 70)}`);
    this.pay(info.plan); this.turnMana += info.cost.generic + info.cost.pips.length;
    if (!rec.gyKeep) this.move(obj, 'exile');
    if (info.sacNs) sacGroupsPay(this, info.sacNs, obj);
    if (info.blight) this.payBlight(obj, info.blight);
    if (info.tapOther) { const ts = info.tapOther.filter(o => o.zone === 'battlefield' && !o.tapped); for (const o of ts) o.tapped = true; this.dirty(); if (ts.length) { this.note(`    tap ${ts.map(o => o.def.name).join(', ')}`); this.tappedNow(ts); } }   // T291
    if (info.sacCands) { const cands = info.sacCands.filter(o => o.zone === 'battlefield'); const o = (this.pilot.chooseSacrifice(this, cands, 1, obj) || []).find(x => cands.includes(x)) || cands[0]; if (o) this.sacrifice(o); }
    for (let k = 0; info.retOwn && k < info.retOwn.n; k++) {
      const cands = info.retOwn.cands.filter(o => o.zone === 'battlefield' && (o.home || this) === this);
      const pick = cands.length > 1 && this.pilot.chooseReturnLand ? this.pilot.chooseReturnLand(this, cands, obj) : cands[0];
      const o = cands.includes(pick) ? pick : cands[0];
      if (o) { this.note(`    return ${o.def.name} to its owner's hand`); this.move(o, 'hand'); }
    }
    if (info.exileCands) {      // "Exile an instant or sorcery card from your graveyard" (the cost): the pilot (the person) picks one
      const cands = info.exileCands.filter(o => o.zone === 'graveyard' && o !== obj);
      const pick = (this.pilot.chooseExileFromGraveyard(this, cands, 1) || []).find(o => cands.includes(o)) || cands[0];
      if (pick) { this.note(`    exile ${pick.def.name} from the graveyard`); this.move(pick, 'exile'); }
    }
    this.actEvent(obj, null, rec.a);   // P31f
    this._ability(obj, obj.def.name, rec.a.effects, { src: obj, activated: true, abilityText: rec.a.text || '' });
    this.flush();
  }

  /** Unearth and encore, from the graveyard at sorcery speed. Returns { obj, kind, cost, plan } options. */
  graveyardKeywordOptions() {
    const out = [];
    // T305: encore granted to creature cards in your graveyard (read/grant_ability.js gy_encore: Sliver Gravemother, Wire Surgeons)
    const grantEnc = (this.rules().gyEncore || []).filter(k => !(k.src && k.src.neutered));
    const OUTLAWS = ['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'];
    const encFor = d => { for (const k of grantEnc) if (k.words.every(w => (w === 'outlaw' ? OUTLAWS.some(x => (d.subLc || []).includes(x)) : d.types.has(w) || (d.subLc || []).includes(w)))) return k.cost === 'mv' ? '{' + Math.max(0, d.mv) + '}' : d.noCost || !d.cost ? null : d.cost; return null; };
    for (const obj of this.you.graveyard) for (const kind of ['unearth', 'encore', 'eternalize', 'embalm']) {
      if (this.table && this.table.zoneActBanWhy(this, obj)) break;   // T150: activated abilities of cards in graveyards (lock actsFrom)
      let p = obj.def.keywords.get(kind);
      let energy = 0;
      if (kind === 'unearth' && obj.def.keywords.has('unearth')) { const ur = RKW.kw(obj.def, 'unearth'); p = ur ? ur.cost : null; if (ur && ur.energy) { energy = ur.energy; if (((this.you.pcounters || {}).energy || 0) < energy) continue; } }   // (T326: "Pay eight {E}", Salvation Colossus)   // P50: its printed cost, read/keyword.js (unread: never)
      let parts = null;
      if (kind === 'eternalize' && obj.def.keywords.has('eternalize')) { const er = RKW.kw(obj.def, 'eternalize'); p = er ? er.cost : null; parts = er ? er.parts : null; if (parts && parts.length && !this.optPartsOk({ parts }, obj)) continue; }   // K6: read/keyword.js (unread: never)
      if ((kind === 'encore' || kind === 'embalm') && obj.def.keywords.has(kind)) { const kc = RKW.k2Cost(obj.def, kind); if (kc) p = kc.mana; }   // K2: its printed cost, read/keyword.js (unread: the data's; the lock keeps the card out)
      if (!p && kind === 'unearth') p = this.unearthGrant(obj);
      let pc = null;
      if (!p && kind === 'encore' && grantEnc.length && obj.def.isCreature) { p = encFor(obj.def); if (p && typeof p === 'object') { pc = p; p = '{'; } }   // (its mana cost, already parsed)
      if (!p || !(obj.def.isCreature || (kind === 'unearth' && obj.def.isPermanent)) || !/\{/.test(p)) continue;   // (T133: unearth returns any permanent card, 702.84a)
      const cost = pc || parseCost(p), plan = cost.x ? null : this.planPay(cost);
      if (plan) out.push(Object.assign({ obj, kind, cost, plan }, parts && parts.length ? { parts } : {}, energy ? { energy } : {}));
    }
    return out;
  }
  useGraveyardKeyword(o) {
    const obj = o.obj, d = obj.def;
    if (obj.zone !== 'graveyard') return false;
    if (o.energy) { const pc = this.you.pcounters = this.you.pcounters || {}; if ((pc.energy || 0) < o.energy) return false; pc.energy -= o.energy; this.note(`    pays ${o.energy} energy`); this.dirty(); }   // T326 (Salvation Colossus)
    this.pay(o.plan); this.turnMana += o.cost.generic + o.cost.pips.length;
    this.actEvent(obj, o.kind, null);   // P31f: unearth / encore / eternalize / embalm are activated abilities (702.84a, 702.128a, 702.141a)
    if (o.kind === 'unearth') {
      // P50: unearth is an activated ability (702.84a): on the stack; as it resolves the card returns (if it is still in the
      // graveyard), gains haste, and is exiled at the beginning of the next end step or if it would leave the battlefield.
      const back = () => {
        if (obj.zone !== 'graveyard' || !this.you.graveyard.includes(obj)) { this.note(`    unearth: ${d.name} is no longer in the graveyard`); return; }
        this.note('unearth ' + d.name + ': back with haste, exiled at the end step');
        this.move(obj, 'battlefield'); if (obj.zone !== 'battlefield') return;
        this.addMod(obj, { kw: 'haste', unearth: true }); obj.unearthed = true;
        this.endStep.push(this.delayed(() => { if (obj.zone === 'battlefield' && obj.unearthed) { this.note(d.name + ' is exiled (unearth)'); this.move(obj, 'exile'); } }, obj, 'Unearth — exile it at the beginning of the next end step'));
      };
      this.note(`activate unearth of ${d.name}`);
      if (this.table) this.table.push({ kind: 'ability', g: this, src: obj, label: d.name + ' (unearth)', effs: [], ctx: {}, resolve: back }); else back();
      this.flush();
    } else if (o.kind === 'eternalize') {
      // K6: eternalize (702.129a) is an activated ability: the card is exiled as part of its cost (with the cost's other parts,
      // read/keyword.js rdKw.eternalize.parts: Sunscourge Champion's discard); as it resolves, a token copy, except it's black,
      // 4/4, has no mana cost and is a Zombie in addition to its other types (707.9b).
      const parts = o.parts || [];
      if (parts.length) this.payOptParts({ parts }, obj, 1, `${d.name} (eternalize)`);
      this.move(obj, 'exile');
      this.note(`activate eternalize of ${d.name}`);
      const make = () => {
        if (!d._zombie) d._zombie = {};
        if (!d._zombie.eternalize) {
          const z = d._zombie.eternalize = Object.assign(Object.create(Object.getPrototypeOf(d)), d, { colors: ['B'], subtypes: d.subtypes.includes('Zombie') ? d.subtypes : d.subtypes.concat('Zombie'), subLc: d.subLc.includes('zombie') ? d.subLc : d.subLc.concat('zombie'), cost: parseCost(''), mv: 0, isToken: true, _zombie: null });
          z.basePower = 4; z.baseToughness = 4;
        }
        this.note(`eternalize ${d.name}: a 4/4 black Zombie token copy`);
        this.createToken(d._zombie.eternalize, {});
      };
      if (this.table) this.table.push({ kind: 'ability', g: this, src: obj, label: d.name + ' (eternalize)', effs: [], ctx: {}, resolve: make }); else make();
      this.flush();
    } else {
      // K2: embalm (702.128a), eternalize (702.129a) and encore (702.141a) are activated abilities: the card is exiled as the
      // cost, the ability goes on the stack and makes its tokens as it resolves.
      this.move(obj, 'exile');
      const make = () => {
        if (o.kind === 'eternalize' || o.kind === 'embalm') {
          // A token copy, except it's a black 4/4 (eternalize) or white (embalm) Zombie with no mana cost.
          const et = o.kind === 'eternalize';
          this.note(`${o.kind} ${d.name}: a ${et ? '4/4 black' : 'white'} Zombie token copy`);
          if (!d._zombie) d._zombie = {};
          if (!d._zombie[o.kind]) {
            const z = d._zombie[o.kind] = Object.assign(Object.create(Object.getPrototypeOf(d)), d, { colors: [et ? 'B' : 'W'], subtypes: d.subtypes.includes('Zombie') ? d.subtypes : d.subtypes.concat('Zombie'), subLc: d.subLc.includes('zombie') ? d.subLc : d.subLc.concat('zombie'), mv: 0, isToken: true, _zombie: null });
            if (et) { z.basePower = 4; z.baseToughness = 4; }
          }
          this.createToken(d._zombie[o.kind], {});
          return;
        }
        // encore: for each opponent, a token copy that attacks that opponent this turn if able; they gain haste; sacrifice them
        // at the beginning of the next end step
        const foes = this.table ? this.livingOpps() : [], n = this.table ? foes.length : 1;
        this.note('encore ' + d.name + ': a token copy for each opponent (' + n + '), with haste, sacrificed at the end step');
        const made = [];
        for (let i = 0; i < n; i++) { const t = this.createToken(d, {}); if (t) { this.addMod(t, { kw: 'haste', encore: true }); t.sick = false; t.encoreAt = foes[i] || null; t.encoreKey = this.turnKey; made.push(t); } }   // each attacks its own opponent this turn
        const mvs = made.map(t => t.moves || 0);
        this.endStep.push(this.delayed(() => { made.forEach((t, i) => { if (t.zone === 'battlefield' && (t.moves || 0) === mvs[i]) this.sacrifice(t); }); }, obj, 'Encore — sacrifice them at the beginning of the next end step'));
      };
      this.note(`activate ${o.kind} of ${d.name}`);
      if (this.table) this.table.push({ kind: 'ability', g: this, src: obj, label: d.name + ' (' + o.kind + ')', effs: [], ctx: {}, resolve: make }); else make();
    }
    this.flush();
    return true;
  }

  // ── ninjutsu, crew, transform ─────────────────────────────────────────────
  /** Ninjas that could swap in for an unblocked attacker right now. */
  /** K6b: may `obj` be cast with mayhem now (702.191a): a card in our graveyard, with a read mayhem cost, discarded this turn. */
  mayhemOk(obj) {
    if (!obj || obj.zone !== 'graveyard' || !this.you.graveyard.includes(obj) || obj.def.isLand) return false;
    const r = RKW.kw(obj.def, 'mayhem');
    return (!!(r && r.cost) || this.grantedMayhem()) && obj.discardKey === (this.table ? this.table.turnId() : this.turnKey);
  }
  /**
   * T114: the hand abilities `obj` (a card in this player's hand) has: its own, and the cycling a static gives it ("Each land
   * card in your hand has cycling {R}": only its controller's hand; "Each Sliver card in each player's hand has slivercycling
   * {3}": every player's, from any seat's permanent). read/grant_keyword.js 'hand_cycling'; read/keyword.js cyclingRecords
   * builds the ability from the keyword line.
   */
  handAbilitiesOf(obj) {
    const own = obj.def.handAbilities || [];
    if (obj.zone !== 'hand') return own;
    const out = own.slice(), seats = this.table ? this.table.games.filter(h => !h.eliminated) : [this];
    for (const h of seats) for (const src of h.bf) if (!src.neutered && !src.blank && !src.phasedOut) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD_GK.read(e, rec.a, src.def);
      if (rd.form !== 'hand_cycling' || (h !== this && !rd.allHands) || !h.active(src, rec) || !cardWordFits(obj.def, rd.cardWord)) continue;
      const stub = { name: obj.def.name, keywords: new Map([[rd.kw, rd.line.replace(/^\S+\s+/, '')]]), text: rd.line, handAbilities: [], activated: [], triggers: [], statics: [] };
      RKW.cyclingRecords(stub);
      for (const r of stub.handAbilities) out.push(Object.assign({}, r, { idx: 'g' + r.idx + ':' + src.id + ':' + rec.idx, granted: true, from: src.def.name }));
    }
    return out;
  }
  /** T114: "Each enchantment card in your hand has miracle. Its miracle cost is equal to its mana cost reduced by {4}." (Aminatou,
   *  Veil Piercer; read/grant_keyword.js 'hand_miracle'): { cut, src } for a card of this player's in hand (or being cast from
   *  there for it), else null. */
  miracleGrant(obj) {
    if (!obj || !(obj.zone === 'hand' || obj.zone === 'stack') || (obj.home && obj.home !== this)) return null;
    for (const src of this.bf) if (!src.neutered && !src.blank && !src.phasedOut) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD_GK.read(e, rec.a, src.def);
      if (rd.form === 'hand_miracle' && this.active(src, rec) && cardWordFits(obj.def, rd.cardWord)) return { cut: rd.cut, cost: rd.cost || null, src };   // T121: a fixed miracle cost ("has miracle {2}")
    }
    return null;
  }
  /** T67: does a static of this player's give each nonland card in their graveyard mayhem for its mana cost (Green Goblin)? */
  grantedMayhem() {
    for (const src of this.bf) if (!src.neutered && !src.blank) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op === 'grant_keyword' && RD_GK.read(e, rec.a, src.def).form === 'gy_mayhem' && this.active(src, rec)) return true;
    }
    return false;
  }
  ninjutsuOptions() {
    if (!this.combat || !this.combat.attackers.length || (this.table && this.table.splitSecond())) return [];
    const cands = this.you.hand.filter(o => o.def.ninjutsu);
    // T67: "Each creature card in your hand has ninjutsu {2}{U}{B}" (Satoru Umezawa; read/grant_keyword.js form 'hand_ninjutsu'):
    // one more ninjutsu ability for each creature card in hand (a card with its own has both: each is offered)
    const granted = [];
    for (const src of this.bf) if (!src.neutered && !src.blank) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue; const rd = RD_GK.read(e, rec.a, src.def);
      if (rd.form === 'hand_ninjutsu' && rd.cost && this.active(src, rec)) granted.push(parseCost(rd.cost));
    }
    const extra = [];
    if (granted.length) for (const o of this.you.hand) if (o.def.isCreature) for (const gc of granted) extra.push({ obj: o, base: gc });
    if (this.commander && this.commander.zone === 'command' && this.commander.def.ninjutsu && this.commander.def.ninjutsu.commander) cands.push(this.commander);
    // Ninja Teen at level 3: creature cards in your graveyard have sneak, castable from there.
    const gyS = this.bf.find(o => o.def.gySneak && !o.neutered && (o.level || 1) >= 3);
    if (gyS) for (const o of this.you.graveyard) if (o.def.isCreature) cands.push(o);
    const out = [];
    for (const it of cands.map(obj => ({ obj })).concat(extra)) {
      const obj = it.obj;
      if (obj.def.isLegendary && this.bf.some(o => o.def.name === obj.def.name)) continue;
      const base = it.base || (obj.zone === 'graveyard' ? gyS.def.gySneak.cost : obj.def.ninjutsu.cost);
      const sneak = !it.base && (obj.zone === 'graveyard' || !!obj.def.ninjutsu.sneak);
      // Sneak casts the card (a spell: what taxes or cheapens spells applies); ninjutsu is an activated ability.
      let cost;
      if (sneak) cost = this.namedCost(obj, base); else { cost = cloneCost(base); cost.generic = Math.max(0, cost.generic - this.abilityCut('ninjutsu')); }
      const plan = this.planPay(cost, sneak ? obj : { abilityOf: obj, rec: null });   // T122: sneak casts the spell; ninjutsu is an ability
      if (plan) out.push({ obj, plan, cost, base, sneak });
    }
    return out;
  }
  ninjutsu(ninja, returning, opt) {
    if (!this.combat || this.combat.attackers.indexOf(returning) < 0) return false;
    this.note(`${opt && opt.sneak ? 'sneak' : 'ninjutsu'}: ${ninja.def.name} swaps in for ${returning.def.name}`);
    if (!(opt && opt.sneak)) { this.pay(opt.plan); this.turnMana += opt.cost.generic + opt.cost.pips.length; this.actEvent(ninja, 'ninjutsu', null); }   // P31f: ninjutsu is an activated ability (702.49a)   // a sneak cost is paid as the spell is cast, below
    const at = this.attackPlan && this.attackPlan.get(returning);
    this.move(returning, 'hand');
    const arrive = () => {
      if (!this.combat || (ninja.zone !== 'hand' && ninja.zone !== 'command' && !(opt && opt.sneak && ninja.zone === 'graveyard'))) return;
      this.move(ninja, 'battlefield', { tapped: true });
      if (ninja.zone === 'battlefield') { ninja.attacking = true; ninja.ninjutsuKey = this.turnKey; this.combat.attackers.push(ninja); if (at && this.attackPlan) { this.attackPlan.set(ninja, at); this.noteDefending(ninja); } }
      if (ninja.isCommander && this.stats.commanderTurn == null) this.stats.commanderTurn = this.turn;
      this.dirty();
    };
    // Sneak casts it: "whenever you cast" sees it (a spell on the stack, then onto the battlefield attacking).
    // Sneak (702.190) CASTS it (its sneak cost, paid above, instead of its mana cost): a spell on the stack that can be
    // countered and that "whenever you cast" hears; it resolves onto the battlefield tapped and attacking (_resolveSpell).
    if (opt && opt.sneak) {
      ninja.paidAs = opt.base || opt.cost;
      const info = this.castable(ninja, 'free');
      if (!info) { ninja.paidAs = null; this.note(`    ${ninja.def.name} cannot be cast`); this.dirty(); this.flush(); return true; }
      ninja.sneakArrive = { at, key: this.turnKey };
      this.cast(ninja, info);
      ninja.paidAs = null;
      this.dirty(); this.flush();
      return true;
    }
    if (this.table) this.table.push({ kind: 'ability', g: this, src: ninja, label: ninja.def.name + (opt && opt.sneak ? ' (sneak)' : ' (ninjutsu)'), effs: [], ctx: {}, resolve: arrive }); else arrive();
    this.dirty(); this.flush();
    return true;
  }
  /** Crew a Vehicle: tap creatures with enough total power; it is a creature until end of turn. */
  /** The power a creature crews with: its power (not below 0), plus "crews Vehicles as though its power were N greater" (read/pump.js rd.crewBonus). */
  crewPower(o) {
    if (this.hasKw(o, 'cant_crew')) return 0;                                            // P54g: it can't crew (Game#crew refuses it)
    let n = Math.max(0, RS.rdr(o.def).crewByToughness && !o.neutered ? this.chars(o).toughness : this.chars(o).power);   // Giant Ox
    for (const rec of o.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (e.op === 'pump' && !o.neutered) { const rd = PUMP.of(e, rec.a.text); if (rd.crewBonus) n += rd.crewBonus; }
    return n;
  }
  crew(vehicle, crewers) {
    const need = this.crewOf(vehicle);
    if (this.table && this.table.splitSecond()) return false;                                // crew is an activated ability (702.61a)
    // P51: crew may be activated again while crewed (a "becomes crewed" trigger each time), except "Activate only once each
    // turn" (read/keyword.js rdKw.crew.once); the crewers are untapped creatures you control, summoning sick or not (702.122a)
    const rk = RKW.kw(vehicle.def, 'crew');
    if (!need || vehicle.zone !== 'battlefield' || (rk && rk.once && vehicle.crewActKey === this.turnKey)) return false;
    if (crewers.some(o => this.hasKw(o, 'cant_crew'))) return false;                  // P54g: "can't ... crew Vehicles" (Revoke Privileges)
    if (!crewers.length || crewers.some(o => o.tapped || !this.isCreature(o) || (o.home || this) !== this) || crewers.reduce((s, o) => s + this.crewPower(o), 0) < need) return false;
    for (const o of crewers) o.tapped = true;
    this.tappedNow(crewers);
    vehicle.crewActKey = this.turnKey;
    if (vehicle.crewersKey !== this.turnKey) { vehicle.crewersKey = this.turnKey; vehicle.crewersTurn = []; }   // T226: "each creature that crewed it this turn" (filter.js)
    for (const o of crewers) if (!vehicle.crewersTurn.includes(o)) vehicle.crewersTurn.push(o);
    this.note(`crew ${vehicle.def.name} with ${summarise(crewers.map(o => o.def.name))}`);
    // an activated ability: on the stack; as it resolves the Vehicle becomes an artifact creature until end of turn and
    // "becomes crewed" (read/keyword.js crewedTriggers)
    const moves = vehicle.moves || 0;
    const done = () => {
      if (vehicle.zone !== 'battlefield' || (vehicle.moves || 0) !== moves) return;
      vehicle.crewedKey = this.turnKey; vehicle.crewedBy = crewers.slice();
      this.dirty();
      this.emit('becomes_crewed', { obj: vehicle, crewers: crewers.slice(), controller: 'you' });
    };
    if (this.table) { this.table.push({ kind: 'ability', g: this, src: vehicle, label: vehicle.def.name + ' (crew)', effs: [], ctx: {}, resolve: done }); this.flush(); }
    else { done(); this.flush(); }
    return true;
  }
  /** P28: Saddle N (702.171): tap other untapped creatures you control with total power N or more; it becomes saddled until end
   *  of turn (or until it leaves the battlefield). Only as a sorcery: your main phase, the stack empty. */
  saddleOf(o) { const r = o && o.zone === 'battlefield' && o.def.keywords && this.hasKw(o, 'saddle') ? RD_KW_K4.kw(o.def, 'saddle') : null, n = r ? r.param : NaN; return o && o.zone === 'battlefield' && n > 0 ? n : null; }   // K4: read/keyword.js rd.param
  isSaddled(o) { return !!o && o.saddledKey === this.turnKeyOf() && o.saddledMoves === (o.moves || 0); }
  turnKeyOf() { return this.table ? this.table.turnId() : this.turnKey; }
  saddle(mount, riders) {
    const need = this.saddleOf(mount);
    if (!need || (mount.home || this) !== this || this.isSaddled(mount)) return false;
    if (this.table && (this.table.active !== this || this.table.stack.length || this.table.splitSecond())) return false;
    if (!/^main/.test(this.phase || '')) return false;
    if (!riders.length || riders.some(o => o === mount || o.tapped || !this.isCreature(o) || (o.home || this) !== this) || riders.reduce((n, o) => n + this.crewPower(o), 0) < need) return false;
    for (const o of riders) o.tapped = true;
    this.tappedNow(riders);
    mount.saddledKey = this.turnKeyOf(); mount.saddledMoves = mount.moves || 0; mount.saddledBy = riders.slice();
    this.dirty();
    this.note(`saddle ${mount.def.name} with ${summarise(riders.map(o => o.def.name))}`);
    return true;
  }
  /** Turn a double-faced permanent over. */
  transform(obj) {
    if (obj.zone !== 'battlefield') return false;
    // Immerwolf: "Non-Human Werewolves you control can't transform." (read/restriction.js noTransform)
    const h = obj.home || this;
    if (h.bf.some(x => !x.neutered && !x.faceDown && (n => n && obj.def.subLc.includes(n.sub) && !(n.nonHuman && obj.def.subLc.includes('human')))(RS.rdr(x.def).noTransform))) return false;
    if (obj.flipped) return false;                                // a flip card has one face: nothing to turn to (712.1)
    if (obj.transformLock) return false;                          // 701.28: it can't transform (an effect says so)
    if (this.hasKw(obj, 'cant_transform')) return false;          // P54g: "can't attack, block, or transform" (Bound by Moonsilver)
    const shaped = LAY.lift(this, obj);                           // its real face turns; the effects on it go on applying (712.8)
    if (obj.frontDef) { obj.def = obj.frontDef; obj.frontDef = null; }
    else if (obj.def.backDef) { obj.frontDef = obj.def; obj.def = obj.def.backDef; }
    else if (obj.isToken && obj.def.subLc.includes('incubator') && !this.isCreature(obj)) {
      // P47: an Incubator token is double-faced (111.10j); "transform target Incubator token" turns it to its back face, a 0/0
      // Phyrexian artifact creature with its counters (the token's own ability does the same: effects.js incubate_flip)
      if (shaped) LAY.sync(this);
      return effects.OPS.incubate_flip(this, {}, { src: obj });
    }
    else { if (shaped) LAY.sync(this); return false; }
    obj.tfCount = (obj.tfCount || 0) + 1;
    obj.ts = BLANK.stamp(this);                                   // 613.7g: a new timestamp each time it transforms
    this.dirty();
    LAY.sync(this);
    this.note(`    transforms into ${obj.def.frontName && obj.shape ? obj.shape.def0.name : obj.def.name}`);
    // T39: "As this creature transforms into <this face>, …" (read/replacement.js form as_transform): done as it turns up
    for (const rec of obj.def.replacements || []) if (rec && rec.a && RR.read(rec, obj.def).form === 'as_transform') effects.run(h, rec.a.effects, { src: obj, ability: rec.a, abilityText: rec.a.text });
    this.audit(obj);
    this.emit('transforms', { obj });
    // "Whenever this creature enters or transforms into Huntmaster of the Fells": the face now up has an enters trigger that
    // says it fires on this too (read/transform_flip.js: trigger.rdOrTransforms)
    for (const rec of obj.def.triggers || []) if (rec.a && rec.a.trigger && rec.a.trigger.rdOrTransforms && !(obj.blank)) h.queue.push({ src: obj, rec, evt: { obj, controller: 'you', event: 'transforms' } });
    return true;
  }
  /**
   * 710: a flip card's permanent turns to its other half: that half's name, text, types and size; its colour and mana
   * cost stay the card's (710.1c). One way only (710.4): a flipped permanent stays flipped until it leaves the battlefield.
   */
  flip(obj) {
    if (obj.zone !== 'battlefield' || obj.flipped || obj.faceDown || obj.frontDef) return false;
    const base = obj.shape ? obj.shape.def0 : obj.def;
    if (!base.flipDef) return false;
    LAY.lift(this, obj);
    obj.frontDef = obj.def; obj.def = base.flipDef; obj.flipped = true;
    this.dirty(); LAY.sync(this);
    this.note(`    flips: ${obj.def.name}`);
    this.audit(obj);
    return true;
  }
  // ── face-down permanents: morph, megamorph, disguise, manifest, cloak ───────
  /**
   * Put a card face down: it is a nameless, colourless 2/2 creature with no abilities (with ward {2} for
   * disguise and cloak) until it is turned face up. `how` is 'morph', 'megamorph', 'disguise', 'manifest' or 'cloak'.
   */
  putFaceDown(obj, how) {
    if (obj.faceDown) return;
    LAY.lift(this, obj);
    obj.faceDown = { def: obj.def, how };
    // Yedora, Grave Gardener: face down, "It's a Forest land" (a nameless land that taps for {G}, not a 2/2).
    obj.def = how === 'forest' ? faceDownForestDef() : faceDownDef(how === 'disguise' || how === 'cloak');
    this.dirty();
  }
  /** Morph / megamorph / disguise on a card: { kind, cost } (the cost to turn it face up), or null. */
  morphInfo(def) { return morphOf(def); }
  /** What turning this face-down permanent face up costs: { kind, cost }, or null when it cannot be. */
  faceUpCost(obj) {
    const fd = obj.faceDown;
    if (!fd || obj.zone !== 'battlefield') return null;
    if (this.faceUpBanned(obj)) return null;
    const m = morphOf(fd.def);
    if (m) return m;
    // A manifested or cloaked creature card: for its mana cost.
    if ((fd.how === 'manifest' || fd.how === 'cloak') && fd.def.isCreature && !fd.def.noCost) {
      const cost = fd.def.cost.x ? Object.assign({}, fd.def.cost, { x: 0 }) : fd.def.cost; // 107.3g: X is zero off the stack.
      return { kind: fd.how, cost };
    }
    return null;
  }
  /** Face-down permanents that could be turned face up now, with the payment. */
  faceUpOptions() {
    const out = [];
    for (const o of this.bf) {
      if (!o.faceDown) continue;
      const u = this.faceUpCost(o);
      const plan = u && this.planPay(u.cost, { faceUpOf: o, kind: u.kind });   // T157: mana spendable only to turn it face up
      if (plan) out.push({ obj: o, kind: u.kind, cost: u.cost, plan });
    }
    return out;
  }
  /**
   * Turn a face-down permanent face up (a special action: no stack, and it does not enter again). Megamorph
   * adds a +1/+1 counter; "as this is turned face up" replacements apply; "when this is turned face up" triggers.
   */
  /** T36: a static "can't be turned face up" on any permanent (read/restriction.js rd.form 'faceup_ban'): Unable to Scream on
   *  the face-down creature it enchants, Karlov Watchdog on its opponents' permanents during its controller's turn. */
  faceUpBanned(obj) {
    const T = this.table, games = T ? T.games.filter(h => !h.eliminated) : [this];
    for (const h of games) for (const o of h.bf) {
      if (o.neutered || o.faceDown || !(o.def.statics || []).length) continue;
      for (const rec of o.def.statics) { const a = rec.a || rec;
        for (const e of a.effects || []) { if (!e || e.op !== 'restriction') continue;
          const rd = RS.of(e, a, 'static'), f = rd && rd.form === 'faceup_ban' && rd.faceUp; if (!f) continue;
          if (f.enchanted && o.attachedTo === obj) return true;
          if (f.opps && (obj.home || this) !== h && (!f.yourTurn || (T && T.active === h))) return true; } }
    }
    return false;
  }
  turnFaceUp(obj, how) {
    if (!obj.faceDown || obj.zone !== 'battlefield') return false;
    if (this.faceUpBanned(obj)) { this.note(`    it can't be turned face up`); return false; }
    const real = obj.faceDown.def;
    obj.faceDown = null; obj.def = real; obj.turnedUpKey = this.turnKey;
    this.dirty();
    if (this.table && crossDef(real)) this.table.crossDirty = true;
    this.note(`    ${real.name} is turned face up${how ? ' (' + how + ')' : ''}`);
    this.exercise(real); this.audit(obj);
    if (how === 'megamorph') this.addCounter(obj, '+1/+1', 1);
    for (const rec of real.replacements) if (faceUpReplacement(rec)) effects.run(this, rec.a.effects, { src: obj, abilityText: rec.a.text || '' });
    this.emit('turned_face_up', { obj });
    return true;
  }
  /** Pay to turn a face-down permanent face up. */
  payFaceUp(opt) {
    if (!opt.obj.faceDown || opt.obj.zone !== 'battlefield') return false;
    this.note(`turn ${opt.obj.faceDown.def.name} face up for ${opt.cost.generic + opt.cost.pips.length} (${opt.kind})`);
    this.pay(opt.plan); this.turnMana += opt.cost.generic + opt.cost.pips.length;
    this.turnFaceUp(opt.obj, opt.kind);
    this.flush();
    return true;
  }
  /** Manifest / cloak: put a card (the top of the library unless given) onto the battlefield face down. */
  manifest(card, cloak) {
    card = card || this.you.library[0];
    if (!card || this.bf.length >= MAX_PERMANENTS) return null;
    this.putFaceDown(card, cloak ? 'cloak' : 'manifest');
    this.note(`    ${cloak ? 'cloak' : 'manifest'} a card (a face-down 2/2)`);
    this.move(card, 'battlefield');
    return card.zone === 'battlefield' ? card : null;
  }
  /** Cycling: pay, discard this card, draw. */
  cycle(obj, cost, plan) {
    this.note(`cycle ${obj.def.name}`);
    this.pay(plan); this.turnMana += cost.generic + cost.pips.length;
    this.actEvent(obj, 'cycling', null);   // P31f: cycling is an activated ability (702.29a)
    this.discard(obj, { cycled: true });   // P31d: a cycle (702.29a), which "when you cycle" triggers hear
    if (this.table) this.table.push({ kind: 'ability', g: this, src: obj, label: obj.def.name + ' (cycling)', effs: [], ctx: {}, resolve: () => this.draw(1) }); else this.draw(1);
    this.flush();
  }

  // ── turn structure ────────────────────────────────────────────────────────
  setup() {
    this.shuffle(this.you.library);
    let mull = 0;
    for (;;) {
      this.draw(7, { silent: true });
      if (mull >= 3 || this.pilot.keepHand(this, this.you.hand, mull)) break;
      mull++;
      for (const c of this.you.hand.slice()) this.move(c, 'library');
      this.shuffle(this.you.library);
    }
    // London mulligan; the first one is free in multiplayer.
    const bottom = Math.max(0, mull - 1);
    if (bottom) for (const c of this.pilot.chooseBottom(this, bottom)) this.move(c, 'library', { bottom: true });
    this.stats.mulligans = mull;
    this.note(`keep ${this.you.hand.length} (${mull} mulligan${mull === 1 ? '' : 's'}): ${this.you.hand.map(c => c.def.name).join(', ')}`);
  }
  /**
   * "If this card is in your opening hand [and you're not the starting player], you may begin the game with it on the
   * battlefield [with a luck counter on it. If you do, exile a card from your hand.]" (Gemstone Caverns, the Leylines):
   * after mulligans, before the first turn. The pilot says whether (pilot.beginWithWanted; the person, at a live table).
   */
  openingHandActions(starting) {
    for (const o of this.you.hand.slice()) {
      const oh = o.def.rdReps && o.def.rdReps.openingHand;   // read/replacement.js 'opening_hand'
      if (!oh || o.zone !== 'hand') continue;
      if (oh.notStarting && starting) continue;
      const exileOne = !!oh.exileOne;
      if (exileOne && this.you.hand.length < 2) continue;
      const m = [null, null, oh.counter ? 1 : null, oh.counter];
      if (this.pilot.beginWithWanted && !this.pilot.beginWithWanted(this, o, exileOne)) continue;
      this.move(o, 'battlefield', m[2] ? { withCounters: { [m[3].toLowerCase()]: 1 } } : {});
      o.sick = false;
      this.note(`${o.def.name} begins the game on the battlefield${m[2] ? ' with a ' + m[3].toLowerCase() + ' counter' : ''}`);
      if (exileOne) {
        const x = this.pilot.chooseDiscard(this, 1, o, { only: () => true, purpose: 'exile' })[0];
        if (x) { this.move(x, 'exile'); this.note(`    exiles ${x.def.name} from hand`); }
      }
    }
    this.flush();
  }
  play() {
    this.setup();
    this.openingHandActions(true);
    for (this.turn = 1; this.turn <= this.opts.maxTurns && !this.over; this.turn++) {
      if (!this.skipsTurn()) this.yourTurn(false);
      while (this.you.extraTurns > 0 && !this.over) { this.you.extraTurns--; if (!this.skipsTurn()) this.yourTurn(true); }
      for (const opp of this.opps) { if (this.over) break; if (!opp.dead) this.oppTurn(opp); }
      if (this.over) break;
    }
    if (!this.over) this.turn = this.opts.maxTurns;
    return this;
  }
  _phase(p) { this.emptyPool(); this.phase = p; if (this.table && this.table.active === this) this.table.step = p; }
  /**
   * "Until your next turn" (611.2b) ends as this player's turn begins: what this player made (mod.by), on any player's
   * permanent, and older ones on its own permanents with no maker recorded. Undone as they end (a colour: Game#expireMods).
   */
  endNextTurnMods() {
    if (this.youHexproof === 'next') this.youHexproof = null;            // "until your next turn" (Blossoming Calm)
    if (this.youShroud === 'next') this.youShroud = null;
    for (const o of this.bf) this.expireMods(o, m => m.until === 'next_turn' && (!m.by || m.by === this));
    LAY.endNextTurn(this);
    require('./copy-fx').endNextTurn(this);                       // T234: "becomes a copy … until your next turn" (Shapesharer)
    for (const p of this.livingOpps ? this.livingOpps() : []) for (const o of (p.game && p.game.bf) || []) if (o.mods && o.mods.some(m => m.until === 'next_turn' && m.by === this)) { this.expireMods(o, m => m.until === 'next_turn' && m.by === this); (o.home || this).dirty(); }
    this.dirty();
  }
  yourTurn(extra) {
    // "End the turn" (723.1, T68): Table#run throws once the spell or ability that said it has resolved; the turn goes
    // straight to its cleanup step (no end step: its triggers do not happen, a "next end step" waits for the next one).
    const T0 = this.table; if (T0) T0.inTurn = (T0.inTurn || 0) + 1;
    try { this._turnSteps(extra); } catch (err) { if (!err || !err.endTurn) throw err; this._endTheTurn(err); }
    finally { if (T0) T0.inTurn--; }
    if (!this.over) {
      this.cleanupHand();
      this.sacLateFlash();
      for (const o of this.bf) { if (!keepsDamage(o)) o.damage = 0; this.expireMods(o, m => m.until === 'eot'); }
      require('./copy-fx').endTurn(this);                         // T234: a copy until end of turn (Cursed Mirror; 707.2 with a duration)
      LAY.endTurn(this);                                           // "until end of turn" shapes end with the turn (514.2)
      for (const o of this.you.exile.slice()) if (o.playableUntil && o.playableUntil <= this.turnSeq) o.playableUntil = 0;
      this.dirty(); this.flush();
    }
    this.emptyPool();
    this._endTurnStats();
  }
  /**
   * 723.1a-b: every object on the stack is exiled (the one that ended the turn too), state-based actions are checked, no
   * triggered ability is put on the stack; the phase or step being played stops (combat with it).
   */
  _endTheTurn(err) {
    const T = this.table, it = err.item;
    if (T) {
      const items = T.stack.slice(); if (it && !items.includes(it)) items.push(it);
      T.stack.length = 0; T.holder = null; T.fights = null;
      for (const x of items) if (x.kind === 'spell' && !x.copy && x.obj && x.obj.zone === 'stack') x.g.move(x.obj, 'exile');   // (the resolving one: ctx.selfExile)
      for (const h of T.games) h.queue.length = 0;
      for (const h of T.games) if (!h.eliminated) { h.combat = null; h.dirty(); h.sba(); }
      for (const h of T.living()) if (h.you.life <= 0) T.eliminate(h, 'life total reached 0');
      for (const h of T.games) h.queue.length = 0;
    }
    this.combat = null; this.phaseQ = null;
    this.note(`    the turn ends${err.endTurn && err.endTurn.by ? ' (' + err.endTurn.by.name + ')' : ''}: the stack is exiled`);
    this._phase('end');
  }
  /**
   * T326 "End the combat phase." (Mandate of Peace): every object on the stack is exiled (the one that ended it too), all
   * attackers and blockers are removed from combat, and the turn goes on to its second main phase (the end of combat step is
   * not played: no "at end of combat" trigger).
   */
  _endTheCombat(err) {
    const T = this.table, it = err.item;
    if (T) {
      const items = T.stack.slice(); if (it && !items.includes(it)) items.push(it);
      T.stack.length = 0; T.holder = null; T.fights = null;
      for (const x of items) if (x.kind === 'spell' && !x.copy && x.obj && x.obj.zone === 'stack') x.g.move(x.obj, 'exile');
    }
    for (const h of (T ? T.games : [this])) { for (const o of h.bf) { o.attacking = false; if (o.blocking) o.blocking = null; if (o.blockingAtts) o.blockingAtts = null; } h.combat = null; h.dirty(); }
    this.note(`    the combat phase ends${err.endCombat && err.endCombat.by ? ' (' + err.endCombat.by.name + ')' : ''}: the stack is exiled`);
    if (T) for (const h of T.games) if (!h.eliminated) h.sba();
  }
  _turnSteps(extra) {
    this.turnSeq = (this.turnSeq || 0) + 1; this.turnKey = 'y' + this.turnSeq; this.extraTurnNow = !!extra;
    this.turnDamage = 0; this.turnCasts = 0; this.turnMana = 0;
    this._phase('untap');
    this.note(`── Turn ${this.turn}${extra ? ' (extra turn)' : ''} ──`);
    this.you.landsPlayed = 0; this.you.spellsThisTurn = 0; this.you.creatureSpellsThisTurn = 0; this.you.instSorcSpellsThisTurn = 0; this.you.castLog = []; this.extraCombats = 0;
    this.you.drawnThisTurn = 0; this.diedThisTurn = 0; this.attackedThisTurn = false; this.castNames = new Set();
    this.oppLossTurn = 0; this.tokensThisTurn = 0; this.lifeGainTurn = 0;
    // Phasing (702.26a, 502.2): each permanent with phasing phases out as the phased-out ones phase in, at once (so one
    // that phases in now does not phase straight out). Printed or granted (Cloak of Invisibility, Teferi's Curse, Shimmer).
    const phasing = this.bf.filter(o => !o.neutered && this.hasKw(o, 'phasing'));
    // P26f: 502.1 then 502.3: phasing first (702.26a), then the untap step untaps what phased in too; skipping the untap
    // step skips the phasing event (702.26m)
    const skipUntap = this.skipsStep('untap');      // (asked once: a "skips their next untap step" is used up by asking)
    if (skipUntap) this.note('untap step skipped'); else { this.untapPhasing(phasing); this.untapStep(); }
    if (this.shielded) { this.shielded = false; this.note('permanents phase back in'); }
    this.emit('turn_begins'); this.flush();
    this._phase('upkeep');
    const skipUp = this.skipsStep('upkeep');
    if (skipUp) this.note('upkeep step skipped'); else this.emit('upkeep');
    this._upkeepTriggers();
    if (this.emblems) for (const em of this.emblems) { const m = /at the beginning of your upkeep, this emblem deals (\d+) damage to you/i.exec(em.text || ''); if (m) { this.note(`emblem (${em.from}): ${m[1]} damage`); this.loseLife(+m[1]); } }
    if (this.atUpkeep && this.atUpkeep.length) this.runAt(this.atUpkeep);        // "…at the beginning of the next upkeep"
    if (this.table && this.table.nextUpkeep.length) this.runAt(this.table.nextUpkeep);
    this.flush();
    this._phase('draw');
    // "Skip your draw step."
    if (this.skipsStep('draw')) this.note('draw step skipped');
    else { this.emit('draw_step'); this.draw(1, { drawStep: true }); }
    this.flush();
    if (this.over) return;
    this.phaseQ = ['combat', 'main2'];                                           // the phases after main 1 (500.8); extra ones go in as main 1 makes them
    this._phase('main1');
    this.runAtMain(false);                                                       // "…at the beginning of your next main phase" (Mana Drain)
    this.radStep();
    this._mainNth = 1; this.emit('precombat_main'); this.flush();
    for (const o of this.bf.filter(x => x.def.subtypes.includes('Saga'))) this._lore(o);
    // Paradigm (702.192a, T4): a delayed trigger at the beginning of each of your precombat main phases after the first time a
    // spell with that name resolved: create a copy of it in exile; you may CAST the copy without paying its mana cost (a spell
    // on the stack: targets chosen as it is cast, can be countered, "whenever you cast" hears it; Game#castParadigm).
    if (this.paradigms) for (const [name, p] of this.paradigms) {
      if (p.from === this.turnSeq || this.over) continue;
      this.queueDelayed(p.obj, `Paradigm (${name}): at the beginning of your precombat main phase, create a copy of ${name} in exile; you may cast it without paying its mana cost`, { run: () => this.castParadigm(p) });
    }
    if (this.paradigms) this.flush();
    this.pilot.mainPhase(this); this.flush();
    if (this.pilot.saddle && !this.over) { this.pilot.saddle(this); this.flush(); }   // P28: Saddle, as a sorcery, before combat
    if (this.skipNext && this.skipNext.all_combat > 0 && this.skipNext.allCombatNot !== this.turnKey) { this.skipNext.all_combat--; this.noCombatKey = this.turnKey; }
    // The phases after the first main phase (500.8): additional phases go in right after the phase that made them
    // (Game#addPhases), the most recently made first; an additional main phase is a postcombat main phase (505.1a).
    let ci = 0, n = 0;
    while (this.phaseQ.length && !this.over && n++ < 30) {
      const ph = this.phaseQ.shift();
      if (ph === 'combat') { if (ci >= 8) continue; if (this.skipsCombat()) { this.note('combat phase skipped'); continue; } try { this.combatPhase(ci++); } catch (err) { if (!err || !err.endCombat) throw err; this._endTheCombat(err); } }
      else if (ph === 'beginning') this.beginningPhase();                         // T15: Sphinx of the Second Sun (500.8)
      else if (ph === 'upkeep') { this._phase('upkeep'); this.note('additional upkeep step'); this.emit('upkeep'); this._upkeepTriggers(); this.flush(); }   // Obeka (500.8)
      else { this._phase('main2'); if (ph === 'main2') this.runAtMain(true); this.emit('postcombat_main', { mainNth: (this._mainNth = (this._mainNth || 1) + 1) }); this.flush(); this.pilot.mainPhase(this); this.flush(); }
    }
    this.phaseQ = null;
    if (!this.over) {
      this._phase('end'); require('./copy-fx').endStep(this); this.emit('end_step'); this.flush();   // (T234: a copy "until the next end step" ends as it begins)
      if (this.you.monarch && !this.over) { this.note('    monarch: draw a card'); this.draw(1); this.flush(); }
      this.runAt(this.endStep);
      this.flush();
    }
  }
  _endTurnStats() {
    const t = this.turn - 1, s = this.stats;
    s.damageByTurn[t] = (s.damageByTurn[t] || 0) + this.turnDamage;
    s.castByTurn[t] = (s.castByTurn[t] || 0) + this.turnCasts;
    s.manaSpentByTurn[t] = (s.manaSpentByTurn[t] || 0) + this.turnMana;
    if (this.opts.trace && !this.table) this.note(`   end of turn: opponents at ${this.opps.map(o => (o.dead ? 'dead' : o.life)).join(' / ')} · ${this.bf.filter(o => o.def.isCreature).length} creatures · ${this.you.hand.length} in hand`);
  }
  oppTurn(opp) {
    this.turnKey = 'o' + opp.i + ':' + this.turn;
    this._phase('opp');
    const ai = this.opponent;
    this.actingOpp = opp;
    opp.drawnTurn = 0; opp.spellsTurn = 0; opp.mana = opp.lands;
    this.you.drawnThisTurn = 0; this.diedThisTurn = 0; this.attackedThisTurn = false; this.oppLossTurn = 0; this.tokensThisTurn = 0; this.lifeGainTurn = 0;
    this.emit('turn_begins', { controller: 'opp', opp });
    this.emit('upkeep', { controller: 'opp', opp });
    this.emit('draw_step', { controller: 'opp', opp });
    this.flush();
    this.oppDraw(opp, 1, { drawStep: true });
    this.flush();
    // A typical opponent's turn: a land most turns, then spells off a normal curve.
    if (ai && !opp.dead && !this.over) {
      if (opp.hand > 0 && ai.playsLand(this, opp)) {
        opp.lands++; opp.mana++; opp.hand--;
        this.emit('landfall', { controller: 'opp', opp, obj: this.phantom('land', opp) }); this.flush();
      }
      for (let guard = 0; guard < 6 && opp.hand > 0 && !opp.dead && !this.over; guard++) {
        const sp = ai.nextSpell(this, opp);
        if (!sp) break;
        opp.mana -= sp.cost; opp.hand--; opp.spellsTurn++;
        const obj = this.phantom(sp.type, opp);
        this.emit('cast_spell', { controller: 'opp', opp, obj, index: opp.spellsTurn });
        if (this.queue.length) this.note(`opponent ${opp.i + 1} casts ${/^[aeiou]/.test(sp.type) ? 'an' : 'a'} ${sp.type} spell`);
        this.flush();
        if (sp.type === 'creature' && !this.over) {
          opp.creatures++;
          this.emit('etb', { controller: 'opp', opp, obj });
          if (this.queue.length) this.note(`opponent ${opp.i + 1}'s creature enters`);
          this.flush();
        }
      }
    }
    if (!this.over) { this.emit('end_step', { controller: 'opp', opp }); this.flush(); }
    this.actingOpp = null;
  }
  /**
   * Skipping (500.11, 614.10): a one-shot "skips their next <step>" (this.skipNext, read/skip_step.js 'next') is used up by the
   * first such step; a permanent's "skip your draw step" / "players skip their untap steps" (def.skipStatic) skips every one.
   */
  skipsStep(step) {
    if (this.skipNext && this.skipNext[step] > 0) { this.skipNext[step]--; return true; }
    for (const h of this.table ? this.table.games : [this]) for (const o of h.bf) for (const r of (!o.neutered && o.def.skipStatic) || []) if (r.step === step && (r.who === 'all' || h === this)) return true;
    return false;
  }
  /** Is this combat phase skipped? (the next one, the next one this turn, or every one of this turn) */
  skipsCombat() {
    if (this.noCombatKey === this.turnKey) return true;
    const k = this.table ? this.table.turnId() : this.turnKey;
    if (this.skipNext && this.skipNext.combat_now === k) { this.skipNext.combat_now = null; return true; }
    if (this.skipNext && this.skipNext.combat > 0) { this.skipNext.combat--; return true; }
    return false;
  }
  /** "Skip your next turn" (500.11): used up by the next turn this player would take. */
  skipsTurn() { if (this.skipNext && this.skipNext.turn > 0) { this.skipNext.turn--; this.note('turn skipped'); return true; } return false; }
  /**
   * Additional phases (500.8, read/extra_combat.js): `phases` ('combat' / 'main') go in right after the current phase
   * (where 'after_first_combat': after the turn's first combat phase; 'after_main2': after the second main phase).
   */
  /** The upkeep's own triggered abilities beyond Game#emit('upkeep'): the initiative's venture (725.2), suspend (702.62a). */
  _upkeepTriggers() {
    if (this.epics && this.epics.length) for (const ep of this.epics) (this.atUpkeep = this.atUpkeep || []).push(this.delayed(() => { effects.copyStackSpell(this, { obj: ep.obj, ctx: { x: ep.x } }, 1, 'epic', { noTwin: true }); }, ep.obj, `Epic — copy ${ep.obj.def.name}`));   // POOLA
    if ((this.table ? this.table.initiative === this : this.initiative) && !this.over) { this.note('  the initiative: venture into Undercity'); effects.venture(this, 'Undercity', { src: this.you.command[0] || this.bf[0] }); }
    // Suspended cards (702.62a): "at the beginning of your upkeep, if this card is suspended, remove a time counter from it",
    // a triggered ability of each suspended card you own (Game#suspendTick)
    this.suspendUpkeep();
  }
  addPhases(phases, where) {
    const q = this.phaseQ;
    if (!q) return false;
    let at = 0;
    if (where === 'after_first_combat' && this.phase !== 'combat') { at = q.indexOf('combat') + 1; if (at === 0) return false; }
    else if (where === 'after_main2' && this.phase !== 'main2') { at = q.indexOf('main2') + 1; if (at === 0) return false; }
    q.splice(at, 0, ...phases);
    return true;
  }
  /** T15: an additional beginning phase (500.8, 501.1): its untap, upkeep and draw steps, as at the start of a turn. */
  beginningPhase() {
    this.note('additional beginning phase');
    this._phase('untap');
    const phasing = this.bf.filter(o => !o.neutered && this.hasKw(o, 'phasing'));
    if (this.skipsStep('untap')) this.note('untap step skipped'); else { this.untapPhasing(phasing); this.untapStep(); }
    this.flush();
    this._phase('upkeep');
    if (this.skipsStep('upkeep')) this.note('upkeep step skipped'); else this.emit('upkeep');
    this._upkeepTriggers();
    if (this.atUpkeep && this.atUpkeep.length) this.runAt(this.atUpkeep);
    if (this.table && this.table.nextUpkeep.length) this.runAt(this.table.nextUpkeep);
    this.flush();
    if (this.over) return;
    this._phase('draw');
    if (this.skipsStep('draw')) this.note('draw step skipped');
    else { this.emit('draw_step'); this.draw(1, { drawStep: true }); }
    this.flush();
  }
  combatPhase(index) {
    this._phase('combat');
    this.combatsBegun = (this.combatsBegun || 0) + 1;                        // "attacks during its controller's next combat phase if able" counts these
    this.combat = { attackers: [], index };
    // (an additional combat untaps nothing by itself: the cards that give one say what they untap, e.g. Combat
    // Celebrant "untap all other creatures you control", and that is in their effects)
    this.emit('begin_combat'); this.flush();
    // Full Throttle: "At the beginning of each combat this turn, untap all creatures that attacked this turn" — a delayed
    // triggered ability (603.7): it goes on the stack at the beginning of each combat this turn.
    for (const x of (this.eachCombat || []).filter(x => x.turn === this.turnKey)) { this.queueDelayed(x.ctx.src, `${x.ctx.src ? x.ctx.src.def.name + ' — a' : 'A'}t the beginning of each combat this turn, ${String(x.e.text || '').replace(/^at the beginning of each combat this turn,\s*/i, '')}`, { effects: [x.e], carry: Object.assign({}, x.ctx) }); this.flush(); }
    if (this.over) { this.combat = null; return; }
    if (this.pilot.crew) this.pilot.crew(this);
    let attackers = this.pilot.chooseAttackers(this).filter(o => o && o.zone === 'battlefield');   // (T272: a scripted pilot may name a creature that has died)
    // P44d: a creature that can't attack (508.1a/c: tapped, sick, defender, Pacifism, its printed "can't attack …") is never declared.
    attackers = attackers.filter(o => { const w = this.cantAttackWhy(o); if (w) this.note(`    ${o.def.name} can't attack (${w})`); return !w; });
    if (this.table && attackers.length > 1 && this.table.locked(this, 'one_attacker')) {
      // "No more than one creature can attack each combat": send the biggest.
      attackers = attackers.slice().sort((a, b) => this.chars(b).power - this.chars(a).power).slice(0, 1);
      this.note(`    (only one creature may attack: ${this.table.locked(this, 'one_attacker')[0].o.def.name})`);
    }
    if (this.table) attackers = this.forceGoaded(attackers);
    // P55e (508.1b): each attacker's player is chosen as it is declared, not when damage is dealt: an attacker the pilot left
    // without one gets it now, so attack triggers ("whenever a creature attacks you", "the player it's attacking") see it
    if (this.table && attackers.length) { this.attackPlan = this.attackPlan || new Map(); for (const o of attackers) if (!this.attackPlan.get(o)) { const d = this.defenderFor(o, Math.max(0, this.combatPower(o))); const p = d && (d.game ? d : this.livingOpps().find(q => q.game === d)); if (p) this.attackPlan.set(o, p); } }
    if (this.table) attackers = this.fixAttackTargets(attackers);
    if (this.table) attackers = this.table.capAttackers(this, attackers);     // P54g: "no more than N creatures can attack [you]"
    attackers = this.pruneAttackers(attackers);                                // P44d: "can't attack alone" … (508.1c)
    if (this.table && attackers.length) attackers = this.table.payAttackTax(this, attackers);
    if (attackers.length) {
      for (const o of attackers) { o.attacking = true; o.attacksTurn = (o.attackedKey === this.turnKey ? o.attacksTurn || 0 : 0) + 1; o.attackedKey = this.turnKey; if (this.table) o.foughtTurn = this.table.turnId(); o.attackSeqs = (o.attackSeqs || []).concat(this.turnSeq).slice(-3); if (this.table) { const k = this.table.turnId(), pl = this.attackPlan && this.attackPlan.get(o); if (!o.attackedAt || o.attackedAt.turn !== k) o.attackedAt = { turn: k, seats: [] }; if (pl && pl.game) o.attackedAt.seats.push(pl.game.seat); } if (!this.hasKw(o, 'vigilance')) o.tapped = true; }
      this.tappedNow(attackers.filter(o => o.tapped), { declared: true });
      this.combat.attackers = attackers.slice(); this.combat.declared = attackers.slice();   // 506.5: tokens put onto the battlefield attacking were not declared
      for (const o of attackers) this.noteDefending(o);
      for (const o of attackers) if (o.defending && o.defending.game) (o.defending.game.attackedByTurn = o.defending.game.attackedByTurn || {})[this.seat] = this.turnSeq;
      this.enlist(attackers);
      // Myriad (702.116a): a trigger per instance, queued with the other attack triggers below (MYRIAD_REC).
      this.dirty();
      this.note(`attack with ${summarise(attackers.map(o => o.def.name))}`);
      this.attackedThisTurn = true;
      if (attackers.some(o => o.isToken)) this.attackedTokenKey = this.turnKey;   // T20: "during any turn you attacked with a token" (Neyali)
      this.attackersList = (this.attackersKey === this.turnKey ? this.attackersList || [] : []).concat(attackers);   // (Avengers Assemble!, Deepway Navigator: which creatures)
      this.attackersTurn = (this.attackersKey === this.turnKey ? this.attackersTurn : 0) + attackers.length; this.attackersKey = this.turnKey;
      // Battle cry (702.91), mentor (702.134), training (702.149): "whenever this creature attacks" — each declared attacker,
      // once per instance. Queued before the cards' own attack triggers, so they resolve after them (Hero of Bladehold's
      // tokens, put onto the battlefield attacking, get battle cry's +1/+0).
      for (const o of this.combat.declared) {
        if (o.zone !== 'battlefield') continue;
        for (let i = this.kwInstances(o, 'battle cry'); i > 0; i--) this.queue.push({ src: o, rec: BATTLE_CRY_REC, evt: { obj: o, controller: 'you', event: 'attack' } });
        for (let i = this.kwInstances(o, 'mentor'); i > 0; i--) this.queue.push({ src: o, rec: MENTOR_REC, evt: { obj: o, controller: 'you', event: 'attack' } });
        if (this.table && this.attackPlan) for (let i = this.kwInstances(o, 'myriad'); i > 0; i--) this.queue.push({ src: o, rec: MYRIAD_REC, evt: { obj: o, controller: 'you', event: 'attack', opp: this.attackPlan.get(o) } });
        K7C.attacks(this, o);                                                    // mobilize (k7c.js)
        // training: "whenever this creature and at least one other creature with power greater than this creature's power attack"
        if (this.combat.declared.some(x => x !== o && x.zone === 'battlefield' && this.chars(x).power > this.chars(o).power))
          for (let i = this.kwInstances(o, 'training'); i > 0; i--) this.queue.push({ src: o, rec: TRAINING_REC, evt: { obj: o, controller: 'you', event: 'attack' } });
      }
      // 508.4: only the creatures declared as attackers "attack" (not myriad's tokens, put onto the battlefield attacking)
      for (const o of this.combat.declared) if (o.zone === 'battlefield') this.emit('attack', { obj: o, opp: (this.attackPlan && this.attackPlan.get(o)) || undefined });
      // Exalted (702.83a/b): "Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn",
      // once for each instance of exalted among the permanents you control.
      if (this.combat.declared.length === 1) { const lone = this.combat.declared[0];
        for (const o of this.bf) for (let i = this.kwInstances(o, 'exalted'); i > 0; i--) this.queue.push({ src: o, rec: EXALTED_REC, evt: { obj: lone, controller: 'you', event: 'attack' } }); }
      // The Ring, level 2: whenever your Ring-bearer attacks, draw a card, then discard a card.
      if (this.ringLevel >= 2 && this.ringBearer && attackers.includes(this.ringBearer)) { this.note('    the Ring: draw, then discard'); this.draw(1); for (const o of this.pilot.chooseDiscard(this, 1, null)) this.discard(o); }
      // Firebending N: whenever this creature attacks, add N {R} that lasts until end of combat. Each instance, printed or
      // granted with its N (Fire Nation Palace "gains firebending 4", Sozin's Comet), on its own (Game#kwParams).
      for (const o of attackers) {
        if (!this.hasKw(o, 'firebending')) continue;
        // K4: a triggered ability (702.189a): one trigger per instance on the stack; the mana is added as it resolves
        for (const n of this.kwParams(o, 'firebending')) this.queue.push({ src: o, rec: FIREBEND_REC, evt: { obj: o, n, controller: 'you', event: 'attack' } });
      }
      this.emit('you_attack', { amount: attackers.length, attackers: attackers.slice() });   // (attackers: "those creatures", Game#armLater)
      this.emit('player_attacks', { amount: attackers.length, controller: 'you' });
      // Each player attacked this combat ("whenever enchanted player is attacked").
      if (this.table && this.attackPlan) { const seen = new Set(); for (const o of this.combat.declared) { const p = this.attackPlan.get(o); if (p && !p.dead && !seen.has(p)) { seen.add(p); this.emit('player_attacked', { opp: p, controller: 'you' }); } } }
      // Declare-attackers step: attack triggers resolve and every player gets priority
      // (at a real table: removal on an attacker, a flash blocker).
      if (this.table) this.table.step = 'attackers';
      this.flush();
      // Free flips of face-down attackers (Kaust, Eyes of the Glade), before blockers are declared.
      if (this.pilot.combatFlips && !this.over && this.bf.some(o => o.faceDown && o.attacking)) { this.pilot.combatFlips(this); this.flush(); }
      // Nothing blocks in a goldfish, so every attacker is unblocked: ninjas may swap in.
      if (!this.table && this.pilot.ninjutsu && !this.over) this.pilot.ninjutsu(this);
      // Damage. The pilot points each attacker at an opponent; at a real table that player may block.
      const hits = [];
      const assign = this.table ? this.combat.attackers.filter(o => o.zone === 'battlefield').map(o => [o, this.defenderFor(o, Math.max(0, this.combatPower(o)))]) : null;
      const blocks = this.table ? this.table.declareBlocks(this, assign) : null;
      // 509.1h / 509.2: each attacking creature no creature blocks is unblocked — "whenever this creature attacks and isn't
      // blocked" (Necrite, Floral Spuzzem) triggers as blockers are declared.
      if (!this.over) for (const o of this.combat.attackers) if (o.zone === 'battlefield' && o.attacking && !(blocks && blocks.has(o))) {
        const opp = (this.attackPlan && this.attackPlan.get(o)) || undefined;
        this.emit('unblocked', { obj: o, opp });
        // T180: the defending player hears it too, as an opponent's attacker attacking them (read/trigger_attack.js whose 'opp' at
        // 'you': "Whenever one or more creatures an opponent controls attack you and aren't blocked", Coveted Jewel); not a
        // planeswalker's controller (the attacker attacks the planeswalker)
        const D = opp && opp.game;
        if (this.table && D && D !== this && !D.eliminated && !(this.walkerPlan && this.walkerPlan.get(o))) D.emit('unblocked', { obj: o, controller: 'opp', opp: D.opps.find(p => p.game === this), victim: D, fwd: true });
      }
      if (!blocks && !this.over) this.flush();
      if (blocks && !this.over) {
        // Afflict N (702.130a): "Whenever this creature becomes blocked, defending player loses N life."
        for (const [o, b] of blocks) {
          // each instance triggers (702.130b): the printed ones (read/keyword.js) and granted ones (Lost Monarch of Ifnir's
          // "Other Zombies you control have afflict 3": Game#kwParams, read/grant_keyword.js rd.n)
          if (o.zone !== 'battlefield' || !this.hasKw(o, 'afflict')) continue;
          const r = !o.neutered && RKW.kw(o.def, 'afflict'), ns = [];
          if (r) for (let i = 0; i < r.n; i++) ns.push(r.param);
          const gr = (this.chars(o).kwParam || {}).afflict || [];
          for (const v of gr) if (typeof v === 'number') ns.push(v); else this.skip(o.def.name, 'afflict: the number of a granted instance is not read');
          for (const n of ns) if (n > 0) this.queue.push({ src: o, rec: AFFLICT_REC, evt: { obj: o, controller: 'you', event: 'becomes_blocked', n, dg: b.dg } });
        }
        // Declare-blockers step: priority again (combat tricks), then ninjas swap in for unblocked attackers.
        this.combat.blocked = new Set(blocks.keys());
        this.combat.blockMap = blocks;   // (removal from combat, 506.4: effects.js removeFromCombat)
        // "Whenever … blocks / becomes blocked", flanking, bushido, rampage (509.3): block-events.js.
        this.dispatchBlocks({ ag: this, pairs: [...blocks].flatMap(([att, b]) => b.blockers.map(x => ({ att, b: x, dg: b.dg }))) });
        this.table.fights = { ag: this, assign, blocks };
        this.table.step = 'blockers';
        this.flush();
        if (this.pilot.ninjutsu && !this.over) this.pilot.ninjutsu(this);
        this.table.fights = null;
        // The Ring, level 3: whatever blocks your Ring-bearer is sacrificed at end of combat.
        const rb = this.ringLevel >= 3 && this.ringBearer && blocks.get(this.ringBearer);
        if (rb) this.afterCombat.push(() => { for (const b of rb.blockers) if (b.zone === 'battlefield') { rb.dg.note(`    ${b.def.name} is sacrificed (it blocked the Ring-bearer)`); rb.dg.sacrifice(b); } });
      }
      // One combat damage step is one damage event (Game#dmgBatch); a first-strike step's records are marked 'first'.
      // First strike and double strike (510.4, 702.7b, 702.4b): if an attacking or blocking creature has either as combat damage
      // begins, there are two combat damage steps with priority between them; the second is dealt by those that had neither as
      // the first step began and those that have double strike now (a creature can lose or gain them in between).
      const fsk = x => { const k = (x.home || this).chars(x).keywords; return k.has('first strike') || k.has('double strike'); };
      const blockersNow = () => blocks ? [...blocks.values()].flatMap(b => b.blockers.filter(x => x.zone === 'battlefield')) : [];
      const combatants = () => this.combat.attackers.filter(o => o.zone === 'battlefield').concat(blockersNow());
      const twoSteps = !!this.table && combatants().some(fsk);
      if (twoSteps) this.combat.firstSet = new Set(combatants().filter(fsk));
      const damageStep = only => {
      const hits = [];
      this.dmgBatch(() => { for (const o of this.combat.attackers.slice()) {
        if (this.over || o.zone !== 'battlefield') continue;
        const ch = this.chars(o);
        // this step's hitter (unblocked): in the first step a first or double striker, in the second one that had neither as the
        // first step began or has double strike now; with one step, everyone (a double striker deals it twice: no first step only off the table)
        const hitsNow = only === 'first' ? fsk(o) : only === 'regular' ? (!this.combat.firstSet.has(o) || ch.keywords.has('double strike')) : true;
        let dmg = Math.max(0, this.combatPower(o)) * (!only && ch.keywords.has('double strike') ? 2 : 1);
        const toxic = ch.keywords.has('toxic') ? this.toxicTotal(o) : null;   // lost toxic (Old Way Phyrexian): none
        const opp = this.defenderFor(o, dmg);
        if (!opp) continue;   // (T100: one attacker with no player must not stop the others' damage)
        // The damage of each combat damage step (510.4): a double striker unblocked deals it twice, each its own event.
        let parts;
        if (blocks && blocks.has(o)) { this.table.lastFight = null; this.table.fight(this, o, blocks.get(o), only); parts = (this.table.lastFight && this.table.lastFight.throughSteps) || []; if (!parts.length) continue; }
        else if (dmg > 0 && this.table && opp.game && this.table.prevents(this, o, opp.game, null)) { this.note(`    ${o.def.name}'s combat damage is prevented`); continue; }
        else if (only) { if (!hitsNow) continue; parts = [[dmg, only]]; }
        else { const p = dmg / (ch.keywords.has('double strike') ? 2 : 1); parts = ch.keywords.has('double strike') ? [[p, 'first'], [p, 'regular']] : [[p, ch.keywords.has('first strike') ? 'first' : 'regular']]; }
        // Sent at a planeswalker rather than its controller: the damage comes off its loyalty.
        // T113: sent at a battle, the damage removes its defense counters (120.3h); a battle that has left combat is dealt none (506.4).
        const walker = dmg > 0 && this.walkerPlan && this.walkerPlan.get(o);
        const ck = walker && walker.def.types.has('battle') ? 'defense' : 'loyalty';
        if (walker && ck === 'defense' && !(walker.zone === 'battlefield' && walker.counters && walker.counters.defense > 0)) continue;
        if (walker && walker.zone === 'battlefield' && walker.home && walker.counters && walker.counters[ck] > 0) {
          for (const [n0, step] of parts) {
            if (!(walker.zone === 'battlefield' && walker.counters[ck] > 0) || !(n0 > 0)) continue;
            const n = this.modDamage(PV.apply(this, n0, o, { obj: walker }, { combat: true }), o, { combat: true, perm: true, obj: walker });
            if (!(n > 0)) continue;
            if ((walker.home || this).shieldCounter(walker, 'damage')) continue;       // a shield counter (122.1c)
            this.noteDealt(o, walker, null, n, true, step);
            walker.counters[ck] -= n; this.noteDamage(walker, o);
            this.note(`    ${o.def.name} hits ${walker.home.name}'s ${walker.def.name} for ${n} (${ck} ${Math.max(0, walker.counters[ck])})`);
            walker.home.dirty(); walker.home.sba();
            if (ch.keywords.has('lifelink')) this.linkGain(o, n, step);
          }
          continue;
        }
        for (const [n0, step] of parts) {
          if (!(n0 > 0) || opp.dead) continue;
          // infect, lifelink: Game#damageOpp reads them from the source; toxic only if damage was dealt (702.164c)
          // T326: "If ~ would deal combat damage to a player, instead put that many +1/+1 counters on ~ and that player mills that
          // many cards" (Szadek; read/replacement.js def.rdReps.dmgToCounters, 614.1a): no damage is dealt (no lifelink, no trigger)
          { const dc = !o.neutered && o.def.rdReps && o.def.rdReps.dmgToCounters;
            if (dc && opp.game) { this.note(`    ${o.def.name}: instead of ${n0} combat damage, ${n0} ${dc.kind} counters and ${opp.game.name} mills ${n0}`); this.addCounter(o, dc.kind, n0); if (dc.mill) opp.game.mill(n0); continue; } }
          const n = this.damageOpp(opp, n0, { combat: true, damage: true, src: o, commander: o.isCommander, step });
          if (!(n > 0)) continue;
          if (toxic && !opp.dead && !(opp.game && opp.game.playerCounterBan())) { opp.poison += parseInt(toxic, 10) || 1; this.emit('player_counter', { player: opp.game, kind: 'poison', amount: parseInt(toxic, 10) || 1, by: this, controller: 'you' }); this.checkOpp(opp); }
          hits.push([o, n, opp]);
          // Freerunning (702.173a): a player was dealt combat damage this turn by an Assassin creature or a commander we control.
          if (F.hasSub(this, o, 'assassin') || o.isCommander || (o.stolen && o.stolen.card && o.stolen.card.isCommander)) this.freerunKey = this.turnKey;
        }
      } });
      if (this.table) { this.table.step = 'damage'; this.table.settle(); }
      // Combat damage to the monarch takes the crown.
      for (const [, , opp] of hits) if (opp && opp.game && opp.game.you.monarch && !this.you.monarch) this.becomeMonarch();   // (also in damageOpp: a hit that did not pass through it)
      for (const [o, amount, opp] of hits) this.emit('deal_combat_damage', { obj: o, amount, opp });
      // Poisonous N (702.70a): "Whenever this creature deals combat damage to a player, that player gets N poison counters."
      // One trigger per instance (printed or granted: Virulent Sliver, Snake Cult Initiation), each with its own N.
      for (const [o, , opp] of hits) for (const n of this.kwParams(o, 'poisonous')) for (let i = 1 + (this.rules().cdmgTrigExtra || 0) + (this.rules().cdmgTrigExtraAny || 0); i > 0; i--) this.queue.push({ src: o, rec: POISONOUS_REC, evt: { obj: o, n, opp, controller: 'you', event: 'deal_combat_damage' } });   // (T191: Felix doubles it too)
      // "Whenever combat damage is dealt to you" (Risona): each player hit, once for this damage step
      { const hitG = [...new Set(hits.map(h => h[2] && h[2].game).filter(Boolean))];
        for (const v of hitG) if (!v.eliminated) { const me = v.opps.find(p => p.game === this); v.emit('combat_damage_to_you', { controller: 'opp', opp: me, victim: v, fwd: true, amount: hits.filter(h => h[2] && h[2].game === v).reduce((n, h) => n + h[1], 0) }); } }
      // Prowl: the creature types that dealt combat damage to a player this turn.
      if (hits.length) { if (this.prowlKey !== this.turnKey) { this.prowlKey = this.turnKey; this.prowlSubs = new Set(); } for (const [o] of hits) for (const s of F.subsOf(this, o)) this.prowlSubs.add(s); }
      // The Ring, level 4: whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life.
      if (this.ringLevel >= 4 && this.ringBearer && hits.some(([o]) => o === this.ringBearer)) { this.note('    the Ring: each opponent loses 3 life'); for (const p of this.livingOpps()) this.loseLifeOpp(p, 3); }
      this.flush();
      };
      if (twoSteps) { damageStep('first'); if (!this.over && this.combat) damageStep('regular'); }   // each step settles (triggers, priority) in damageStep
      else damageStep(null);
    }
    // Decayed: sacrificed at end of combat once it has attacked.
    for (const h of (this.table ? this.table.games : [this])) for (const o of h.bf) if (o.noCombatDmgEoc) { o.noCombatDmg = null; o.noCombatDmgEoc = false; }   // T97: "assigns no combat damage this combat" ends with the combat (511.3)
    { const fought = (this.table ? this.table.games : [this]).flatMap(h => h.bf.filter(o => o.attacking || (o.blocking && o.blocking === this.turnKey))); this.emit('end_combat', { controller: 'you', fought }); this.flush(); }   // P31f: "at end of combat" (511.1; read/trigger_turn_ends.js)
    for (const o of this.bf.slice()) if (o.attacking && this.hasKw(o, 'decayed')) { this.note(`    ${o.def.name} is sacrificed (decayed)`); this.sacrifice(o); }
    for (const o of this.bf) o.attacking = false;
    this.combat = null; this.dirty();
    if (this.afterCombat.length) { this.runAt(this.afterCombat); this.flush(); }
  }
}

// "Spend this mana only to cast …": which spells (and abilities) the mana may pay for, from the reader's fields
// (read/add_mana.js spend(): sp.cast / sp.ability, each a noun { any, types, notTypes, subs, colorless, multi, mono,
// legendary, chosen, mvMin, orX, ofColour, join }). `src` is the mana's source (its chosen type / colour). An ability's
// payment passes { abilityOf: source }.
/** T263: the cost records a mana ability's amount reads (read/amount.js): 'sacrificed', 'exiledWay', 'counters_removed'. */
function manaNeeds(a) {
  const out = new Set(), RAM = require('./read/amount');
  for (const e of (a && a.effects) || []) { if (!e || e.op !== 'add_mana' || !e.n || typeof e.n !== 'object') continue; let r = null; try { r = RAM.read(e.n); } catch (_) { r = null; }
    if (!r || r.unread) continue; if (r.what === 'stat' && (r.of === 'sacrificed' || r.of === 'exiledWay')) out.add(r.of); if (r.what === 'carry' && r.step === 'counters_removed') out.add('counters_removed'); if (r.what === 'x' && r.from === 'paid') out.add('x_paid'); }
  return out;
}
/** T342: a card with no abilities (113.1; a keyword is an ability): no ability records and no keywords. */
const noAbilities = d => !!d && !(d.abilities || []).some(Boolean) && !(d.keywords && d.keywords.size);
function spendOnly(sp, src) {
  if (!sp || typeof sp !== 'object') return () => false;
  const fits = (g, d, n, perm) => {
    // where it is cast from (the spell is still in that zone as its costs are planned) and whose it is
    if (n.from && !perm) { const z = n.__o && n.__o.zone; if (n.from === 'not_hand' ? z === 'hand' : z !== n.from) return false; }
    if (n.notOwn && n.__o && (n.__o.owner ? n.__o.owner === g : !n.__o.stolen && !n.__o.borrowed)) return false;
    if (n.xCost && !(d.cost && d.cost.x)) return false;
    // (T342: flashback / foretell also as the card's alternative cost record; flashback granted to it this turn: Game#hasFlashback)
    if (n.kw && !d.keywords.has(n.kw) && !((n.kw === 'flashback' || n.kw === 'foretell') && ((d.alternative || []).some(a => a && a.name === n.kw) || (n.kw === 'flashback' && n.__o && g.hasFlashback && g.hasFlashback(n.__o))))) return false;
    // T342: the way it is cast as the payment is planned (Game#castable / driver: obj.planMode): "pay a disturb cost" (702.146a)
    if (n.disturb && !(n.__o && n.__o.planMode === 'disturb')) return false;
    // T342: "pay a cost that contains {C}" (Cultivator Drone): the spell's mana cost has {C}
    if (n.cCost && !(d.cost && (d.cost.pips || []).some(p => p === 'C'))) return false;
    // T342: "your commander" (Queen's Diamond; 903.3: a commander you own)
    if (n.commander) return !!(n.__o && n.__o.isCommander && (!n.__o.owner || n.__o.owner === g));
    // T342: "with no abilities" (Jasmine Boreal; 113.1: keywords are abilities too)
    if (n.noAbil && !noAbilities(d)) return false;
    if (n.noX && d.cost && d.cost.x) return false;   // T241 (Titans' Nest)
    if (n.colored && !(d.colors || []).some(c => /[WUBRG]/.test(c))) return false;
    if (n.faceDown) return !!(n.__o && n.__o.planFaceDown);   // T157: a face-down spell is a 2/2 creature with nothing else (708.2)
    if (n.kicked && !(n.__o && (n.__o.planKicks != null ? n.__o.planKicks : n.__o.kicked) > 0)) return false;   // T157: kicked as this payment is planned (Game#castable)
    if (n.any && n.nColours == null && !n.xCost && !n.kw && !n.colored && !n.chosen && !n.legendary && !n.colorless && !n.multi && !n.mono && !n.types.length && !n.subs.length && !n.notTypes.length) return true;
    const cols = (d.colors || []).filter(c => /[WUBRG]/.test(c));
    if (n.colorless && cols.length) return false;
    if (n.multi && cols.length < 2) return false;
    if (n.mono && cols.length !== 1) return false;
    if (n.nColours != null && cols.length !== n.nColours) return false;   // T342: "with exactly three colors" (105.2)
    if (n.ofColour && !(src && src.chosenColor && cols.length === 1 && cols[0] === src.chosenColor)) return false;
    if (n.legendary && !d.isLegendary) return false;
    if (n.notTypes.some(w => d.types.has(w))) return false;
    const subs = perm ? F.subsOf(g, perm) : (d.subLc || []);
    const tribe = (src && src.chosenType) || g.chosenType;
    if (n.chosen && !(tribe && subs.includes(String(tribe).toLowerCase()))) return false;
    if (n.mvMin != null && !(d.mv >= n.mvMin || (n.orX && d.cost && d.cost.x))) return false;
    const ty = n.types.map(w => d.types.has(w)), sb = n.subs.map(w => subs.includes(w));
    if (n.join === 'or') return !(ty.length + sb.length) || ty.concat(sb).some(Boolean);
    return ty.every(Boolean) && (!sb.length || sb.some(Boolean));
  };
  return (g, o) => {
    // T157: turning a face-down permanent face up / unlocking a door (special actions: Game#faceUpOptions, #unlockOptions)
    if (o && o.faceUpOf) return (sp.faceUp || []).some(f => !f.kinds || f.kinds.includes(o.kind));
    if (o && o.unlockOf) return !!sp.unlock;
    // T342: foretelling (a special action, 702.143a: no spell is cast) and a cumulative upkeep payment (702.24a)
    if (o && o.planMode === 'foretell_exile') return !!sp.foretell;
    if (o && o.upkeepOf) return !!(sp.upkeep && sp.upkeep === o.kind);
    if (o && o.abilityOf) {
      const a = o.abilityOf, r = o.rec;
      // T8: "activate an equip ability" (Freya Crescent), "costs that contain {X}" (Elementalist's Palette): the ability itself
      // decides, so a payment that does not name it ({ abilityOf } alone) is not one of them
      return sp.ability.some(n => n.powerup ? !!(r && r.a && RA.read(r.a, a.def).powerup) : n.cCost ? !!(r && r.a && /\{c\}/i.test(String((r.a.cost && r.a.cost.mana) || ''))) : n.levelUp ? !!(r && r.levelUp) : n.equip ? !!(r && r.a && RA.read(r.a, a.def).equip) : n.xAbility ? !!(r && r.a && /\{x\}/i.test(String((r.a.cost && r.a.cost.mana) || '')))
        : n.any && !n.chosen && !n.colorless && !n.types.length && !n.subs.length ? true : fits(g, a.def, n, a.zone === 'battlefield' ? a : null));
    }
    if (!o || !o.def) return false;
    return sp.cast.some(n => fits(g, o.def, Object.assign({}, n, { __o: o }), null));
  };
}

// A static's filter that names every player's permanents: "creatures your opponents control", "all creatures", and "Attacking
// creatures get +1/+0" (Crescendo of War: no controller named, so everyone's).
function everyones(f) { return !!f && (f.controller === 'opp' || f.controller === 'any' || (!!f.all && !f.controller && !f.or_self)); }
// Does this card carry a static that reaches other players' permanents?
function crossDef(def) {
  if (def._cross !== undefined) return def._cross;
  return (def._cross = def.statics.some(rec => { const a = rec.a; return (a.effects || []).some(e => { const f = a.applies_to || (e.target && e.target.object); return everyones(f) && (e.op === 'pump' || e.op === 'grant_keyword' || !!R.restrictionKeywords(e, a) || (e.op === 'grant_ability' && e.granted && e.granted.kind === 'static')); }); }));
}

// A commander ability that also works from the command zone.
/** "can't attack or block unless you have the city's blessing": the restriction holds while the rest is false. */
const unlessCond = c => { const m = c && /^unless (.+)$/i.exec(String(c.text || '').trim()); if (!m) return c; return c._neg || (c._neg = { text: c.text, negate: { text: 'as long as ' + m[1] } }); };
/** Escape: how many other graveyard cards the cost exiles ("Exile five other cards from your graveyard"), or null. */
/** The prototyped form a card in hand (or a commander) may be cast as, or null. */
const protoFace = obj => (obj.def.protoDef && !obj.def.prototyped && !obj.frontDef && (obj.zone === 'hand' || obj.zone === 'command') ? obj.def.protoDef : null);
/** A card in the graveyard with disturb: its back face, costed at the disturb cost (a mana cost alone), or null. */
/** K2: a disturb back face this engine would play wrongly is read/keyword.js's (disturbFaceUnread). */
const disturbUnread = back => RKW.disturbFaceUnread(back);
function disturbFace(obj) {
  const d = obj.def, back = d.backDef, alt = (d.alternative || []).find(a => a.name === 'disturb');
  const kc = RKW.k2Cost(d, 'disturb'), cost = kc ? kc.mana : String(alt && alt.cost || '').trim();   // K2: read/keyword.js (unread: the data's, the lock keeps the card out)
  if (obj.zone !== 'graveyard' || obj.frontDef || !back || !alt || disturbUnread(back) || d.layout !== 'transform' || !/^(?:\{[^}]+\})+$/.test(cost)) return null;
  return back._disturbCast || (back._disturbCast = Object.assign(Object.create(back), { cost: parseCost(cost), mv: back.mv, noCost: false }));
}
/**
 * The creatures a bestowed Aura may be cast onto (702.103b: an Aura spell with enchant creature, so it targets, 303.4a): any
 * creature on the battlefield, whoever controls it, that the spell can target (shroud, hexproof, protection: legalTarget).
 */
/** T114: does a card fit the one word a hand grant names ("each land card", "each Sliver card", "each enchantment card")? */
function cardWordFits(d, w) {
  if (Array.isArray(w)) return w.some(x => cardWordFits(d, x));   // T121: "each instant and sorcery card": any of the words
  if (!d || !w) return false;
  if (w === 'nonland') return !d.isLand;
  if (w === 'historic') return !!d.isLegendary || !!(d.types && d.types.has('artifact')) || (d.subLc || []).includes('saga');   // T121: Jo Grant (700.6)
  if (d.types && d.types.has(w)) return true;
  return (d.subLc || []).includes(w) || (d.keywords && d.keywords.has('changeling') && !['land', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'creature'].includes(w));
}
const bestowHosts = (g, obj) => g.bf.concat(g.foreignBf()).filter(o => { const h = o.home || g; return o !== obj && o.zone === 'battlefield' && !o.phasedOut && h.isCreature(o) && !h.hasKw(o, 'shroud') && effects.legalTarget(g, o, { src: obj }); });
const escapeExile = d => { const a = (d.alternative || []).find(x => x.name === 'escape'); if (!a) return null; const kc = RKW.k2Cost(d, 'escape'); if (kc) return kc.exileN; /* K2: read/keyword.js (unread: the old reading, the lock keeps the card out) */ const m = /exile (\w+) other cards? from your graveyard/i.exec(a.cost || a.text || ''); if (!m) return null; const W = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 }; return W[m[1].toLowerCase()] || +m[1] || null; };
/** "As this enchantment enters, choose Mardu or Jeskai." with "• Mardu — …" abilities: the names, lower case, or null. */
const namedModes = d => require('./read/choose').namedModes(d);
const RCH = require('./read/choose');   // P48: read/choose.js reads the words
const isGyStatic = rec => (rec.a.effects || []).some(e => !!RB.flow(e.condition, 36));
const isEminence = rec => !!rec.emblem || /in the command zone/i.test(((rec.a.trigger && rec.a.trigger.condition && rec.a.trigger.condition.text) || '') + ' ' + (rec.a.effects || []).map(e => (e.condition && e.condition.text) || '').join(' '));

/** An attack trigger that is the "when you do" of "you may exert this creature as it attacks" (Game._exertGate). */
// P55e: read/keyword.js reads the exert line once (rdKw.exert: attack, once, rec); this reads its fields only.
function exertTrigger(q) {
  const rec = q && q.rec, src = q && q.src, tr = rec && rec.a && rec.a.trigger;
  if (!tr || tr.event !== 'attack' || !src || !src.def) return false;
  return RKW.exertRec(src.def, rec);
}
/** "If this creature hasn't been exerted this turn, you may exert it as it attacks" (Combat Celebrant): rdKw.exert.once. */
const exertOncePerTurn = q => { const r = RKW.kw(q.src.def, 'exert'); return !!(r && r.once); };
/** The trigger without its "you may exert …" / "if it hasn't been exerted" condition: that was settled as it attacked. */
const exertSettled = q => Object.assign({}, q, { rec: Object.assign({}, q.rec, { a: Object.assign({}, q.rec.a, { trigger: Object.assign({}, q.rec.a.trigger, { condition: null }) }) }) });

// Triggers whose timing lives in their condition text rather than their event.
// Syr Konrad's other two halves: a creature card reaching any graveyard from off the battlefield, or leaving yours.
// Darksteel Monolith's "once each turn, … {0} rather than … for a colorless spell" (read/cost.js by 'monolith').
const monolith = d => (d._monolith == null ? (d._monolith = (d.statics || []).some(r => (r.a.effects || []).some(e => e.op === 'cost_reduction' && RC.read(e, r.a, d).by === 'monolith'))) : d._monolith);
// As Foretold's "once each turn, {0} … mana value X or less, where X is the number of <kind> counters on this" (by 'free_once').
const freeOnce = d => { if (d._freeOnce === undefined) { d._freeOnce = null; for (const r of d.statics || []) for (const e of r.a.effects || []) { if (e.op !== 'cost_reduction') continue; const rk = RC.read(e, r.a, d); if (rk && rk.by === 'free_once') d._freeOnce = rk; } } return d._freeOnce; };
// "reveal a colorless creature card from your hand", "reveal a Dinosaur card from your hand or pay {1}".
const COLOUR_WORD = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
// "Behold a/an <type> [and exile it]": choose a <type> you control or reveal a <type> card from your hand.
function beholdCost(ac) {
  if (ac._behold !== undefined) return ac._behold;
  const m = /^(?:as an additional cost to cast this spell, )?behold (?:a|an) ([a-z]+)( and exile it)?\.?$/i.exec(String(ac.text || '').trim());
  return (ac._behold = m ? { sub: m[1].toLowerCase(), exile: !!m[2] } : null);
}
/** Additional costs in groups: entries that share one "X or Y" text are a choice of one (Bone Shards), the rest stand alone. */
/** The statics of a card that are a read "spend mana as though it were mana of any color" rule: [{ rec, sp }] (read/spend_any.js). */
/** A permanent's statics that change what spells cost by what they target (read/cost.js scope 'target'), cached on the def. */
function targetCostRecs(d) {
  if (!d) return [];
  if (Object.prototype.hasOwnProperty.call(d, '_tgtCostRecs')) return d._tgtCostRecs;
  const out = [];
  // (T213: a tax the card grants to a group, filed inside the grant: read/cost.js marks the grant rdBy 'cost_increase')
  for (const rec of d.statics || []) for (const e of ((rec.a && rec.a.effects) || []).flatMap(x => (x && x.op === 'grant_ability' && x.rdBy === 'cost_increase' ? x.sub || [] : [x]))) {
    if (!e || (e.op !== 'cost_increase' && e.op !== 'cost_reduction')) continue;
    const rd = RC.read(e, rec.a, d);
    if (rd && rd.scope === 'target') out.push({ rec, rd });
  }
  Object.defineProperty(d, '_tgtCostRecs', { value: out, enumerable: false, configurable: true });
  return out;
}
function spendAnyRecs(d) {
  const out = [];
  for (const rec of d.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
    if (!e || !['grant_ability', 'restriction', 'cost_reduction'].includes(e.op)) continue;
    const sp = SA.read(e.text || rec.a.text);
    if (sp && !sp.unread) { out.push({ rec, sp }); break; }
  }
  return out;
}
function striveCost(d) {
  if (d._strive !== undefined) return d._strive;
  const c = require('./read/ability_word').striveOf(d);   // P53c: the strive cost, read once (additional, the static line, or the keyword's parameter)
  return (d._strive = c ? parseCost(c) : null);
}
/**
 * Cards whose keyword now works (K2) but another sentence was seen doing nothing or the wrong thing when every mode was
 * run (entwined): blocked with the reason until that part is modelled.
 */
// K7: cards without a plot cost whose "it becomes plotted" is modelled (effects.js plotted()).
const PLOT_READ = new Set(['Make Your Own Luck']);   // P41: read/grant_keyword.js 'plotted'
const K2_WRONG = {
  // K7d: found while verifying craft
  'Visage of Dread // Dread Osseosaur': '"You choose an artifact or creature card from it. That player discards that card": the opponent discards a card of their own choice, of any type',
  // C1 (card-pass tables built from the card's text): parts that now run in the card pass but do the wrong thing (kernel scenarios)
  'Firion, Wild Rose Warrior': '"Whenever a nontoken Equipment you control enters, create a token that\'s a copy of it …": no token is made',
  'Sokenzan, Crucible of Defiance': '"Create two 1/1 colorless Spirit creature tokens. They gain haste until end of turn.": the Spirits do not gain haste',
  'Echoing Assault': '"Create a token that\'s a copy of that creature, except it\'s 1/1": a full-size copy is made as well as a 1/1 one',
  // K7b (harmonize cards): sentences other than harmonize that the kernel does not play right
  'Winternight Stories': '"Then discard two cards unless you discard a creature card": the choice is made as the spell is cast (a mode), before the three cards are drawn; it is the player\'s choice on resolution, after drawing',
  'Viewpoint Synchronization': '"Search your library for up to three basic land cards … Put two of them onto the battlefield tapped and the other into your hand": six lands are found (three to hand, then two to the battlefield, then one more to hand)',
  'Petty Larceny': '"You may play those cards for as long as they remain exiled, and mana of any type can be spent to cast them": the two cards exiled from the opponent\'s library are never offered to its caster',
  'Overpowering Attack': '"If it\'s your main phase, there is an additional combat phase after this phase, followed by an additional main phase": none is given in the second main phase (only before combat)',
  'Glacial Dragonhunt': '"When you discard a nonland card this way, … deals 3 damage to target creature": a reflexive trigger, its target chosen after the discard; here the target is chosen as the spell is cast',
  // K7 (bargain cards): sentences other than bargain that the kernel does not play right
  'Farsight Ritual': '"Look at the top four (bargained: eight) cards … Put two of them into your hand": the top two are drawn, with no choice among those looked at, so bargaining changes nothing',
  'Back for Seconds': '"If this spell was bargained, you may put one of those cards with mana value 4 or less onto the battlefield instead": the other returned card does not reach the hand (bargained, Hill Giant and Serra Angel targeted: only the Giant came back)',
  'Thunderous Debut': '"You may reveal up to two creature cards … If this spell was bargained, put the revealed cards onto the battlefield": one creature is searched for, not up to two revealed from the top twenty',
  "Kellan's Lightblades": '"Deals 3 damage to target attacking or blocking creature. If this spell was bargained, destroy that creature instead": not verified (in a kernel scenario aimed at an attacking creature neither happened)',
  // Kernel scenarios (scripts/sim-playtest-sonnet-b-test.js) check every sentence of these three, but the card pass cannot yet reach one part, so by the coverage rule they stay flagged
  'Subira, Tulzidi Caravanner': 'every sentence is checked by a kernel scenario, but the card pass never reaches the "draw a card" part (needs a creature that deals combat damage to a player), so it is not proved to run there',
  'Unyaro Griffin': 'every sentence is checked by a kernel scenario, but the card pass has no red instant or sorcery on the stack to counter, so the counter part is not proved to run there',
  'Kyscu Drake': 'every sentence is checked by a kernel scenario, but the card pass has no Spitting Drake to put the +1/+1 counter on, so the counter part is not proved to run there',
  // Cards whose "Exile ... from your graveyard" cost the kernel now pays, but whose other sentences have no scenario yet: kept flagged
  // ('Winter, Cursed Rider': its exhaust X (the cost's exile, -X/-X to every seat's other nonartifact creatures, once) is played by
  // scripts/sim-part-t279-test.js and its ward by sim-playtest-w1-test.js: T279)
  'Bone Dragon': 'its graveyard-exile cost is paid for real now, but no scenario has checked the rest of this card, so it stays flagged until one does',
  'Scrapheap Scrounger': 'its graveyard-exile cost is paid for real now, but no scenario has checked the rest of this card, so it stays flagged until one does',
  'Ludevic, Necrogenius': 'its graveyard-exile cost is paid for real now, but no scenario has checked the rest of this card, so it stays flagged until one does',
  'Salvage Titan': 'its graveyard-exile cost is paid for real now, but no scenario has checked the rest of this card, so it stays flagged until one does',
  'Despoiler of Souls': 'its graveyard-exile cost is paid for real now, but no scenario has checked the rest of this card, so it stays flagged until one does',
  'Drudge Spell': 'its graveyard-exile cost is paid for real now, but no scenario has checked the rest of this card, so it stays flagged until one does',
  'Cryptwailing': 'its graveyard-exile cost is paid for real now, but no scenario has checked the rest of this card, so it stays flagged until one does',
  'Gallia, Tragic Host': 'its graveyard-exile cost is paid for real now, but no scenario has checked the rest of this card, so it stays flagged until one does',
  // Sonnet B (exile-from-graveyard / discard-hand / sacrifice costs): sentences other than the cost that the kernel does not play right
  'Psychic Frog': '"Whenever this creature deals combat damage to a player or planeswalker, draw a card": damage to a planeswalker draws nothing (no combat-damage event is emitted for it)',
  'Rubble Rouser': '"{T}, Exile a card from your graveyard: Add {R}. When you do, this creature deals 1 damage to each opponent": a mana ability with a reflexive trigger is not modelled (here it uses the stack and cannot pay a cost as it is paid)',
  "Sigarda, Heron's Grace": '"You and Humans you control have hexproof": hexproof for the player is not modelled (opponents can still target you)',
  'Blinding Beam': 'mode 2: "creatures don\'t untap during target player\'s next untap step" freezes that player\'s non-creature permanents too',
  "Abuna's Chant": 'mode 2: "prevent the next 5 damage that would be dealt to target creature this turn" has no target and does nothing',
  'Plunge into Darkness': 'mode 2: "look at that many cards … put one into your hand and exile the rest" does not exile the rest',
  'Twisted Reflection': 'mode 2: switching a creature\'s power and toughness is not modelled',
  'Beck // Call': 'Beck: "whenever a creature enters this turn, you may draw a card" does nothing',
  'Give // Take': 'Take: "remove all +1/+1 counters from target creature you control. Draw that many cards" removes one and draws none',
  'Catch // Release': 'Release: each player sacrifices only one permanent, not one of each type',
  // K3 (splice, cipher, casualty cards): sentences other than the keyword that play wrong, found in kernel scenarios
  'Through the Breach': '"You may put a creature card from your hand onto the battlefield. That creature gains haste. Sacrifice that creature at the beginning of the next end step": haste and the sacrifice land on other permanents (an opponent\'s land was sacrificed)',
  'Shifting Borders': '"Exchange control of two target lands": the same land can be both targets and only one changes control (no exchange)',
  'Psychic Puppetry': '"You may tap or untap target permanent": tap or untap is chosen as it is cast and doing neither is not offered',
  'Hidden Strings': '"You may tap or untap target permanent, then … another target permanent": both may be the same permanent, tap or untap is chosen as it is cast and doing neither is not offered',
  'Blessed Breath': '"Target creature you control gains protection from the color of your choice": no colour is chosen; protection only stops opponents targeting it (its damage, blocking and colour parts are not modelled)',
};
/** Mana units in an optional cost's mana part. */
const optMv = spec => spec.mana.generic + spec.mana.pips.length;
/** Add / take away a cost's mana (generic and pips) once. */
function addCost(cost, c) { cost.generic += c.generic; cost.pips.push(...c.pips); }
/** The parts other than mana of several optional costs, as one spec (the same kind of part summed): optPartsOk checks them together. */
function mergeParts(specs) {
  const parts = [];
  for (const sp of specs) for (const p of sp.parts) { const k = parts.find(q => q.kind === p.kind && JSON.stringify(q.what || null) === JSON.stringify(p.what || null)); if (k) k.n += p.n; else parts.push(Object.assign({}, p)); }
  return { parts };
}
/** A spell with splice cards' text added (702.47b): the cards' rules text after its own, each a fresh copy (its own targets); keywords too (Lifening Elemental's lifelink). */
function splicedDef(base, adds) {
  const statics = base.statics.slice(), keywords = new Map(base.keywords);
  for (const a of adds) { for (const r of a.statics) statics.push(cloneIR(r)); for (const [k, v] of a.keywords) if (k !== 'splice' && !keywords.has(k)) keywords.set(k, v); }
  return Object.assign(Object.create(base), { statics, keywords, text: [base.text].concat(adds.map(a => a.text)).join('\n'), spliced: adds.map(a => a.name), formBase: base.formBase || base });
}
/** Casualty X's copy (Ob Nixilis): "The copy isn't legendary and has starting loyalty X" (copy exceptions, 707.9b). */
function casualtyXDef(d, X) {
  return Object.assign(Object.create(d), { isLegendary: false, supertypes: new Set([...(d.supertypes || [])].filter(s => s !== 'legendary')), loyalty: String(X), casualtyLoyalty: X });
}
function subCost(cost, c) { cost.generic -= c.generic; for (const p of c.pips) { const i = cost.pips.indexOf(p); if (i >= 0) cost.pips.splice(i, 1); } }
/** T214: "sacrifice half the lands you control, rounded up" (read/cost.js rd.half): how many, counted as it is cast. */
function addlHalf(g, ard, obj) {
  const k = ard.half, mine = g.bf.filter(o => o !== obj && o.zone === 'battlefield' && (o.home || g) === g && (k === 'permanent' || (k === 'land' ? g.isLandObj(o) : k === 'creature' ? g.isCreature(o) : o.def.types.has(k))));
  return Math.ceil(mine.length / 2);
}
/** T214: a card that may be discarded for an additional cost "discard a <kind> card" (read/cost.js rd.only). */
function addlDiscardOk(ard, o) {
  const k = ard && ard.only; if (!k) return true;
  return k === 'nonland' ? !o.def.isLand : k === 'land' ? !!o.def.isLand : k === 'creature' ? !!o.def.isCreature : o.def.types.has(k);
}
function addlGroups(d) {
  if (d._addlGroups) return d._addlGroups;
  const out = [], byText = new Map();
  for (const ac of d.additional || []) {
    const t = String(ac.text || '').trim().toLowerCase();
    // "pay 5 life or pay {2}" (Redirect Lightning) as one cost: a choice of the two
    const lm = /^(?:as an additional cost to cast this spell, )?pay (\d+) life or pay ((?:\{[^}]+\})+)\.?$/.exec(t) || /^(?:as an additional cost to cast this spell, )?pay ((?:\{[^}]+\})+) or pay (\d+) life\.?$/.exec(t);
    if (lm) { const life = /^\d+$/.test(lm[1]) ? +lm[1] : +lm[2], mana = /^\d+$/.test(lm[1]) ? lm[2] : lm[1]; out.push([{ kind: 'pay_life', n: life, text: ac.text }, { kind: 'pay_mana', mana: mana.toUpperCase(), text: ac.text }]); continue; }
    const shared = t && /\bor\b/.test(t) && (d.additional || []).filter(x => String(x.text || '').trim().toLowerCase() === t).length > 1;
    if (shared && byText.has(t)) { byText.get(t).push(ac); continue; }
    const g = [ac]; if (shared) byText.set(t, g); out.push(g);
  }
  Object.defineProperty(d, '_addlGroups', { value: out, enumerable: false, configurable: true });
  return out;
}
function revealCost(ac) {
  if (ac._reveal !== undefined) return ac._reveal;
  const m = /^(?:as an additional cost to cast this spell, )?reveal (?:a|an) ([a-z ]+?) card from your hand(?: or pay \{(\d+)\})?\.?$/i.exec(String(ac.text || '').trim());
  if (!m) return (ac._reveal = null);
  const words = m[1].toLowerCase().split(/\s+/), TYPES = ['creature', 'artifact', 'enchantment', 'land', 'instant', 'sorcery', 'planeswalker'];
  const ok = o => words.every(w => w === 'colorless' ? !(o.def.colors || []).length : COLOUR_WORD[w] ? (o.def.colors || []).includes(COLOUR_WORD[w]) : TYPES.includes(w) ? o.def.types.has(w) : o.def.subLc.includes(w));
  return (ac._reveal = { ok, orPay: m[2] != null ? +m[2] : null });
}
// Cascade instances: the keyword, or a "Cascade, cascade" line.
const cascadeCount = d => {
  if (d._cascade != null) return d._cascade;
  const line = String(d.text || '').split('\n').find(l => /^cascade\b/i.test(l.trim()));
  return (d._cascade = line ? (line.match(/\bcascade\b/gi) || []).length : d.keywords.has('cascade') ? 1 : 0);
};
const isColourless = d => !d.isLand && !(d.cost && d.cost.pips && d.cost.pips.some(p => /[WUBRG]/.test(String(p))));
function konrad(rec, event) {
  if (rec._konrad == null) { const t = rec.a.text || ''; rec._konrad = (/creature card is put into a graveyard from anywhere other than the battlefield/i.test(t) ? 1 : 0) + (/creature card leaves your graveyard/i.test(t) ? 2 : 0); }
  return event === 'creature_card_gy' ? !!(rec._konrad & 1) : !!(rec._konrad & 2);
}
// Trigger events the extraction names one way and the kernel emits another (vocabulary p13).
// Exalted's trigger (Game#combatPhase queues it with the lone attacker as the event's object).
const EXALTED_REC = { a: { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you' }, effects: [], text: 'Exalted' }, idx: 'exalted', keyword: true,
  run: (g, ctx) => { const o = ctx.evt && ctx.evt.obj; if (!o || o.zone !== 'battlefield' || (o.home || g) !== g) return; g.addMod(o, { p: 1, t: 1, until: 'eot' }); g.note(`    ${o.def.name} gets +1/+1 (exalted)`); } };
// Miracle (702.94a, K6): "When you reveal this card this way, you may cast it by paying [cost] rather than its mana cost."
// Cast as the trigger resolves (608.2g: timing permissions do not apply), only while the card is still in its owner's hand.
const MIRACLE_REC = { a: { kind: 'triggered', trigger: { event: 'draw', controller_scope: 'you' }, effects: [], text: 'Miracle' }, idx: 'miracle', keyword: true,
  run: (g, ctx) => {
    const c = ctx.src;
    if (!c || c.zone !== 'hand' || !g.you.hand.includes(c) || c.miracleKey !== g.turnKey) { g.note('    miracle: the card is no longer revealed in hand'); return; }
    c.miracleKey = null;
    const mi = g.castable(c, 'miracle');
    if (!mi) { g.note(`    miracle: ${c.def.name} cannot be cast now`); return; }
    if (g.pilot.mayCast && !g.pilot.mayCast(g, c, 'miracle')) { g.note(`    miracle: ${c.def.name} is not cast`); return; }
    g.cast(c, mi);
  } };
// Battle cry (702.91a): "Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn."
const RAVENOUS_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Ravenous — when this creature enters, if X is 5 or more, draw a card' }, idx: 'ravenous', keyword: true,
  check: (g, ctx) => (ctx.src.ravenousX || 0) >= 5,
  run: (g, ctx) => { if ((ctx.src.ravenousX || 0) >= 5) g.draw(1); } };
const BATTLE_CRY_REC = { a: { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you' }, effects: [], text: 'Battle cry' }, idx: 'battle cry', keyword: true,
  run: (g, ctx) => {
    const s = ctx.src, got = [];
    for (const o of (g.combat ? g.combat.attackers : [])) if (o !== s && o.zone === 'battlefield' && o.attacking && g.isCreature(o)) { g.addMod(o, { p: 1, t: 0, until: 'eot' }); got.push(o.def.name); }
    if (got.length) g.note(`    battle cry: ${got.join(', ')} get${got.length === 1 ? 's' : ''} +1/+0`);
  } };
// Living weapon (702.92a): the Germ is made and this Equipment attached to it as the trigger resolves; if the Equipment has
// left the battlefield by then, the Germ is still made (and dies as a 0/0, 704.5f).
const JOB_SELECT_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Job select' }, idx: 'job select', keyword: true,
  run: (g, ctx) => {
    const obj = ctx.src;
    const t = g.createToken(tokenDef({ name: 'Hero', types: 'Creature — Hero', pt: '1/1', colors: [] }), { tapped: false });
    if (t && obj.zone === 'battlefield') { obj.attachedTo = t; g.note(`    job select: a Hero token carries ${obj.def.name}`); }
    else if (t) g.note(`    job select: a Hero token (${obj.def.name} is gone)`);
    g.dirty();
  } };
const LIVING_WEAPON_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Living weapon' }, idx: 'living weapon', keyword: true,
  run: (g, ctx) => {
    const obj = ctx.src;
    const t = g.createToken(tokenDef({ name: 'Phyrexian Germ', types: 'Creature — Phyrexian Germ', pt: '0/0', colors: ['B'] }), { tapped: false });
    if (t && obj.zone === 'battlefield') { obj.attachedTo = t; g.note(`    living weapon: a Germ token carries ${obj.def.name}`); }
    else if (t) g.note(`    living weapon: a Germ token (${obj.def.name} is gone)`);
    g.dirty();
  } };
// Myriad (702.116a): "Whenever this creature attacks, for each opponent other than defending player, you may create a token
// that's a copy of this creature that's tapped and attacking that player or a planeswalker they control. Exile the tokens at
// end of combat." The defending player is the one it was declared attacking (or the controller of the planeswalker it
// attacks: noteDefending). Its controller is asked once per opponent (chooseMay; the AI always makes them). The copies attack
// the player (a planeswalker of theirs is not offered: a gap in the note).
const MYRIAD_REC = { a: { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you' }, effects: [], text: 'Myriad' }, idx: 'myriad', keyword: true,
  run: (g, ctx) => {
    const o = ctx.src, ev = ctx.evt || {}, at = ev.opp, made = [];
    const def0 = o.zone === 'battlefield' ? (o.frontDef || LAY.own(o)) : (o.lki && o.lki.def) || o.frontDef || o.def;   // 707.2: copiable values, last known if it left
    const defending = (o.defending && o.defending.game) || (at && at.game) || null;
    for (const p of g.livingOpps()) {
      if (p === at || (defending && p.game === defending)) continue;
      if (g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'create a token copy of ' + o.def.name + ' attacking ' + (p.name || (p.game && p.game.name) || 'that player'))) continue;
      const t = g.createToken(def0, { tapped: true });
      if (!t) break;
      t.attacking = true; t.attackedKey = g.turnKey; if (g.combat) g.combat.attackers.push(t); if (g.attackPlan) g.attackPlan.set(t, p); g.noteDefending(t); made.push(t);
    }
    if (made.length) { g.note(`    myriad: ${made.length} token cop${made.length > 1 ? 'ies' : 'y'} of ${o.def.name} attack the other opponents`); g.afterCombat.push(() => { for (const t of made) if (t.zone === 'battlefield' && !(t.home || g).trigTokenSafe(t, true)) g.move(t, 'exile'); }); }   // T36: myriad's exile is a triggered ability (The Master, Multiplied)
    g.dirty();
  } };
// Mentor (702.134a): "Whenever this creature attacks, put a +1/+1 counter on target attacking creature with lesser power."
// The target is chosen as it goes on the stack (effects.js OPS.mentor); with none it is not put on the stack (603.3d).
const MENTOR_REC = { a: { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you' }, effects: [{ op: 'mentor', text: 'put a +1/+1 counter on target attacking creature with lesser power' }], text: 'Mentor' },
  idx: 'mentor', keyword: true, check: (g, ctx) => require('./effects').mentorTargets(g, ctx.src).length > 0 };
// Afflict N (702.130a): the defending player (the one whose creatures blocked it) loses N life.
/** Afflict N's number: the keyword's parameter, else the printed "Afflict N". */
function afflictN(d) { const r = RKW.kw(d, 'afflict'); return r ? r.param * (r.n || 1) : 0; }   // K5: read/keyword.js (702.130b: each instance triggers; one trigger for the sum)
/** Damage dealt to a player (its record `r`) this turn `k`: the fact and the total (bloodthirst). */
function hurt(r, k, n) { if (r.hurtKey !== k) { r.hurtKey = k; r.hurtN = 0; } r.hurtN += n; }
/**
 * The chapter numbers of a Saga's chapter ability: from its condition ("I, II"), else from the "II — …" its text starts
 * with (The Cruelty of Gix's data has no condition: its chapters never triggered before KM1).
 */
function chapterNums(r) { return require('./read/trigger_saga_chapter').chapters(r); }   // P53: read once (rec.a.trigger.rdSaga)
/** A Saga's final chapter number (714.2b). */
function sagaLast(d) { return require('./read/trigger_saga_chapter').last(d) || 1; }
/**
 * Exploit (702.110): as it resolves, its controller may sacrifice a creature (pilot.chooseExploit; the person is asked). The
 * creature with exploit "exploits" that creature (702.110b): 'exploits' { obj, other, otherPower, otherToughness }, the
 * exploited creature's last known power and toughness kept for "if the exploited creature had power 3 or greater". If the
 * creature with exploit is no longer on the battlefield (the same object) as this resolves, a creature may still be
 * sacrificed but nothing exploits it, so no "when this creature exploits" ability triggers.
 */
const EXPLOIT_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Exploit — when this creature enters, you may sacrifice a creature' }, idx: 'exploit', keyword: true,
  run: (g, ctx) => {
    const src = ctx.src, on = !!src && src.zone === 'battlefield' && !g.isForeign(src) && (src.bfEntries || 0) === ctx.evt.entries;
    const cands = g.bf.filter(o => g.isCreature(o));
    if (!cands.length) return;
    const pick = g.pilot.chooseExploit ? g.pilot.chooseExploit(g, src, cands) : null;
    if (!pick || !cands.includes(pick)) { g.note(`    exploit: ${src.def.name} — no creature sacrificed`); return; }
    const ch = g.chars(pick), lki = { otherPower: ch.power, otherToughness: ch.toughness };
    if (!g.sacrifice(pick)) return;
    if (on) g.emit('exploits', Object.assign({ obj: src, other: pick, controller: 'you' }, lki));
  } };
const FLANKING_REC = { a: { kind: 'triggered', trigger: { event: 'becomes_blocked', controller_scope: 'you' }, effects: [], text: 'Flanking' }, idx: 'flanking', keyword: true,
  run: (g, ctx) => { const b = ctx.evt && ctx.evt.other; if (!b || b.zone !== 'battlefield') return; (b.home || g).addMod(b, { p: -1, t: -1, until: 'eot' }); (b.home || g).dirty(); g.note(`    flanking: ${b.def.name} gets -1/-1`); (b.home || g).sba(); } };
const CHAMPION_BACK_REC = { a: { kind: 'triggered', trigger: { event: 'ltb', controller_scope: 'you' }, effects: [], text: 'Champion — the exiled card returns' }, idx: 'champion', keyword: true,
  run: (g, ctx) => { const c = ctx.evt.c; if (!c || c.card.zone !== 'exile' || c.card.moves !== c.at) return; const h = c.card.home || g; h.note(`    champion: ${c.card.def.name} returns to the battlefield`); h.move(c.card, 'battlefield'); } };
/** K4: Firebending N (702.189a): "Whenever this creature attacks, add N {R}. Until end of combat, you don't lose this mana as
 *  steps and phases end." (combat steps never empty the pool here: Game#_phase empties it as main 2 begins); 702.189b: the
 *  player firebends as it resolves (Game#bend). */
const FIREBEND_REC = { a: { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you' }, effects: [], text: 'Firebending' }, idx: 'firebending', keyword: true,
  run: (g, ctx) => { const n = ctx.evt.n; if (n > 0) { for (let i = 0; i < n; i++) g.you.pool.push('R'); g.dirty(); g.note(`    firebending ${n}: add ${'{R}'.repeat(n)}`); } g.bend('fire'); } };
const HAUNT_REC = { a: { kind: 'triggered', trigger: { event: 'dies', controller_scope: 'you' }, effects: [], text: 'Haunt' }, idx: 'haunt', keyword: true,
  run: (g, ctx) => { const c = ctx.evt.card; if (c && c.zone === 'graveyard' && c.moves === ctx.evt.at) (c.home || g).haunt(c); } };
const COMEBACK_REC = { a: { kind: 'triggered', trigger: { event: 'dies', controller_scope: 'you' }, effects: [], text: 'Persist / undying' }, idx: 'comeback', keyword: true,
  run: (g, ctx) => { const { ck, h, card, gyLeft } = ctx.evt; const kw = ck === '-1/-1' ? 'persist' : 'undying';
    if (!card || card.zone !== 'graveyard' || (card.gyLeft || 0) !== gyLeft || h.eliminated) { g.note(`    ${card ? card.def.name : kw}: it is no longer in the graveyard (${kw} does nothing)`); return; }
    h.note(`    ${card.def.name} returns (${kw})`);
    h.move(card, 'battlefield', { withCounters: { [ck]: 1 } }); } };   // it enters with the counter (122.6)
const BUSHIDO_REC = { a: { kind: 'triggered', trigger: { event: 'block', controller_scope: 'you' }, effects: [], text: 'Bushido' }, idx: 'bushido', keyword: true,
  run: (g, ctx) => { const o = ctx.src, n = ctx.evt.n; if (!o || o.zone !== 'battlefield' || (o.home || g) !== g) return; g.addMod(o, { p: n, t: n, until: 'eot' }); g.note(`    bushido ${n}: ${o.def.name} gets +${n}/+${n}`); } };
const POISONOUS_REC = { a: { kind: 'triggered', trigger: { event: 'deal_combat_damage', controller_scope: 'you' }, effects: [], text: 'Poisonous' }, idx: 'poisonous', keyword: true,
  run: (g, ctx) => { const p = ctx.evt.opp, n = ctx.evt.n; if (!p || p.dead || !(n > 0) || (p.game && p.game.playerCounterBan())) return; p.poison = (p.poison || 0) + n; g.note(`    poisonous ${n}: ${p.game ? p.game.name : 'the opponent'} gets ${n} poison counter${n > 1 ? 's' : ''}`); g.checkOpp(p); } };
const RAMPAGE_REC = { a: { kind: 'triggered', trigger: { event: 'becomes_blocked', controller_scope: 'you' }, effects: [], text: 'Rampage' }, idx: 'rampage', keyword: true,
  run: (g, ctx) => {
    const o = ctx.src, n = ctx.evt.n; if (!o || o.zone !== 'battlefield' || (o.home || g) !== g) return;
    const k = Math.max(0, g.blockersOf(o).length - 1) * n;
    if (k > 0) g.addMod(o, { p: k, t: k, until: 'eot' });
    g.note(`    rampage ${n}: ${o.def.name} gets +${k}/+${k}`);
  } };
const AFFLICT_REC = { a: { kind: 'triggered', trigger: { event: 'becomes_blocked', controller_scope: 'you' }, effects: [], text: 'Afflict' }, idx: 'afflict', keyword: true,
  run: (g, ctx) => {
    const e = ctx.evt, p = e && e.dg && g.opps.find(x => x.game === e.dg);
    if (!p || p.dead) return;
    g.note(`    afflict ${e.n}: ${e.dg.name} loses ${e.n} life`);
    g.loseLifeOpp(p, e.n);
  } };
// Enlist (702.154a): "When you do, this creature gets +X/+0 until end of turn, where X is the tapped creature's power" —
// a reflexive trigger; X is read as it resolves (the enlisted creature's last known power if it has left).
const ENLIST_REC = { a: { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you' }, effects: [], text: 'Enlist' }, idx: 'enlist', keyword: true,
  run: (g, ctx) => {
    const o = ctx.evt.obj, c = ctx.evt.enlisted;
    if (!o || o.zone !== 'battlefield') return;
    const x = c.zone === 'battlefield' ? (c.home || g).chars(c).power : (c.lastPower || 0);
    g.addMod(o, { p: x, t: 0, until: 'eot' });
    g.note(`    enlist: ${o.def.name} gets +${x}/+0`);
  } };
const AFTERLIFE_REC = { a: { kind: 'triggered', trigger: { event: 'dies', controller_scope: 'you' }, effects: [], text: 'Afterlife' }, idx: 'afterlife', keyword: true,
  run: (g, ctx) => {
    const n = ctx.evt.n || 0;
    for (let i = 0; i < n && !g.over; i++) g.createToken(tokenDef({ name: 'Spirit', types: 'Creature — Spirit', pt: '1/1', colors: ['W', 'B'], abilities_text: 'Flying' }), {});
    g.note(`    afterlife ${n}: ${n} Spirit token${n === 1 ? '' : 's'} with flying`);
  } };
const HIDEAWAY_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Hideaway' }, idx: 'hideaway', keyword: true,
  run: (g, ctx) => {
    const src = ctx.src, top = g.you.library.slice(0, ctx.evt.n || 0);
    const pick = (g.pilot.chooseHideaway ? g.pilot.chooseHideaway(g, top, src) : null) || top.filter(o => !o.def.isLand).sort((a, b) => g.pilot.priority(g, b) - g.pilot.priority(g, a) || b.def.mv - a.def.mv)[0] || top[0];
    if (pick) { g.move(pick, 'exile'); pick.exiledFaceDown = true; src.hidden = pick; (src.hiddenAll = src.hiddenAll || []).push(pick); g.note(`    hideaway ${ctx.evt.n}: a card is exiled face down under ${src.def.name}`); }
    for (const o of g.shuffle(top.filter(o => o !== pick && o.zone === 'library'))) g.move(o, 'library', { bottom: true });
  } };
// Training (702.149a): "… put a +1/+1 counter on this creature."
const TRAINING_REC = { a: { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you' }, effects: [], text: 'Training' }, idx: 'training', keyword: true,
  run: (g, ctx) => { const s = ctx.src; if (s.zone !== 'battlefield') return; g.addCounter(s, '+1/+1', 1); g.note(`    training: a +1/+1 counter on ${s.def.name}`); } };
/** A trigger "condition" that only restates the trigger event itself (Vampiric Dragon: "a creature dealt damage by this creature
 * this turn dies", already the event and its subject): nothing more to check. An "if …" clause is a real condition. */
/** An Aura or Equipment of this player's on another player's permanent: its "enchanted creature gets …" reaches across (Table#crossEffects). */
function attachedAway(g, src, filter) { return !!(src.attachedTo && src.attachedTo.home && src.attachedTo.home !== g && /^(?:this creature and )?(enchanted|equipped) /i.test(String(filter.text || '').trim())); }   // ("This creature and enchanted creature each get": a bestowed Aura on another player's creature)
/** "…, you may have ~ deal that much damage to any target. Do this only once each turn." (She-Hulk): the limit is on doing it. */
function doOnceEachTurn(rec) { return !!(rec.a && /\bdo this only once each turn\b/i.test(rec.a.text || '')); }
/** EV2 step 3: cards whose explore, exploit or "searches their library" parts a kernel scenario has played (scripts/sim-playtest-ev2-test.js). */
const ACTION_VERIFIED = new Set(['Amalia Benavides Aguirre', 'Over the Edge' /* T222: scripts/sim-part-t222-test.js */, 'Hakbal of the Surging Soul' /* T96: scripts/sim-playtest-ev2-actions-test.js */, 'Overcharged Amalgam' /* T104: scripts/sim-playtest-ev2-actions-test.js */, 'Merfolk Branchwalker', 'Jadelight Ranger', 'Jadelight Spelunker', 'Wildgrowth Walker', 'Merfolk Cave-Diver',
  'Astrid Peth' /* T213: scripts/sim-part-t213-test.js */, 'Lurking Chupacabra', 'Nicanzil, Current Conductor', 'Path of Discovery', 'Captain Kathryn Janeway', 'Enter the Unknown', "Miner's Guidewing",
  'Seeker of Sunlight', 'River Herald Scout', 'Pathfinding Axejaw', "Ixalli's Diviner", "Queen's Agent", "Tishana's Wayfinder", 'Siren Lookout',
  "Seekers' Squire", "Kinjalli's Dawnrunner", 'River Herald Guide', 'Brazen Buccaneers', 'Sunrise Seeker', 'Emissary of Sunrise', 'Cenote Scout',
  'Dire Fleet Interloper', 'Seasoned Dungeoneer',   // (T63: scripts/fixtures/parts/explore.json, the targeted creature explores)
  'Silumgar Butcher', 'Sidisi, Undead Vizier', 'Vulturous Aven', 'Skull Skaab', 'Rakshasa Gravecaller', 'Colonel Autumn', 'Henry Wu, InGen Geneticist',
  'Qarsi Sadist', 'Fell Stinger', 'Minister of Pain', 'Stitched Assistant', "Sidisi's Faithful", 'Loathsome Curator', 'Rot-Tide Gargantua', 'Repository Skaab',
  'Archivist of Oghma', 'Wan Shi Tong, Librarian', 'Ob Nixilis, Unshackled']);
function actionEventCard(d) {
  const flat = list => (list || []).flatMap(e => [e].concat(e.sub ? flat(e.sub) : [], e.modes && e.modes.options ? e.modes.options.flatMap(flat) : []));
  if (d.keywords.has('exploit') || /\bhave exploit\b/i.test(d.text || '')) return true;
  if ((d.triggers || []).some(r => ['explores', 'exploits', 'searches_library'].includes(r.a.trigger && r.a.trigger.event))) return true;
  return ['triggers', 'activated', 'statics', 'loyaltyAbilities'].some(k => (d[k] || []).some(r => flat(r.a.effects).some(e => e.op === 'explore')));
}
const ONE_OR_MORE = /^whenever one or more\b/i;
const BATCH_REFERS = /\b(?:that many|those|them|they|each of them|that much|for each|the number)\b/i;
/** P12: an enters trigger whose data condition only restates its head ("enters untapped", "from a graveyard"): read/trigger_etb.js took it. */
function castCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && tr.event === 'cast_spell' && !rec.keyword && tr.rdCast && tr.rdCast.condRead); }
function atkCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && TATK.EVENTS.has(tr.event) && !rec.keyword && tr.rdAtk && tr.rdAtk.v && tr.rdAtk.v.condRead); }   // P28
function faceCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && TFACE.EVENTS.has(tr.event) && !rec.keyword && tr.rdFace && tr.rdFace.ifCreature && /^if it'?s a creature$/i.test(String((tr.condition && tr.condition.text) || '').trim())); }   // P47
function leaveCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && TLV.EVENTS.has(tr.event) && !rec.keyword && tr.rdLeave && tr.rdLeave.condRead); }
const LEAVE_EVTS = new Set(['dies', 'ltb', 'to_graveyard', 'sacrifice', 'to_command']);
const GRANT_LEAVE = new Set(['dies', 'ltb', 'to_graveyard', 'put_into_graveyard', 'sacrifice', 'to_command']);   // T268
function leaveRead(rec, def) { const tr = rec.a && rec.a.trigger; if (!tr || rec.keyword || !TLV.EVENTS.has(tr.event)) return false; const rd = TLV.read(rec, def); return !rd.unread && !rd.kw && !rd.delayed && !rd.later; }
function p31fCondRead(rec) { const tr = rec.a && rec.a.trigger; if (!tr || rec.keyword || !P31F[tr.event]) return false; const rd = P31F[tr.event].read(rec, { name: '' }); return !!(rd && !rd.unread && rd.condRead); }   // P31f
function glCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && TGYL.EVENTS.has(tr.event) && !rec.keyword && tr.rdGyL && tr.rdGyL.condRead); }   // P31e
function ctrCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && TCTR.EVENTS.has(tr.event) && !rec.keyword && tr.rdCtr && (tr.rdCtr.condRead || tr.rdCtr.first)); }   // P31e
function discCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && TDIS.EVENTS.has(tr.event) && !rec.keyword && tr.rdDiscard && tr.rdDiscard.condRead); }   // P31d
function lifeCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && TLIFE.EVENTS.has(tr.event) && !rec.keyword && tr.rdLife && tr.rdLife.condRead); }
function tapCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && TTAP.EVENTS.has(tr.event) && !rec.keyword && tr.rdTap && tr.rdTap.condRead); }
function drawCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && tr.event === 'draw' && !rec.keyword && tr.rdDraw && tr.rdDraw.condRead); }
function tgtCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && tr.event === 'becomes_target' && !rec.keyword && tr.rdTgt && tr.rdTgt.condRead); }
function landCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && tr.event === 'landfall' && !rec.keyword && tr.rdLand && tr.rdLand.condRead); }
function stepCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && !rec.keyword && tr.rdStep && tr.rdStep.condRead && tr.rdStep.step === tr.event); }
function castNth(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && tr.event === 'cast_spell' && !rec.keyword && tr.rdCast && tr.rdCast.nth); }
function etbCondRead(rec) { const tr = rec.a && rec.a.trigger; return !!(tr && tr.event === 'etb' && !rec.keyword && tr.rdEtb && tr.rdEtb.condRead); }
function restatedCond(rec) {
  if (rec._restated !== undefined) return rec._restated;
  if (require('./read/trigger_gains_ability_word_bonus').unlocksRoom(rec)) return (rec._restated = true);   // P53c eerie: the condition is the head (heard as room_unlocked)
  // A damage trigger's condition that only repeats its head ("combat damage", "deals damage to an opponent"): read by damage-events.js.
  { const ev = rec.a.trigger && rec.a.trigger.event; if (DMG_EVENTS.has(ev)) { const sp = DE.spec(rec, { name: '' }); if (sp && (DE.condRead(rec, sp) || (sp.later && sp.condRead) || sp.anyBy)) return (rec._restated = true); } }   // (T281 anyBy: "if any of that damage was dealt by …"; T194: a delayed head's own "this turn", read/trigger_damage.js sp.later)
  { const ev = rec.a.trigger && rec.a.trigger.event; if ((ev === 'block' || ev === 'becomes_blocked') && BE.condRead(rec)) return (rec._restated = true); }
  { const ev = rec.a.trigger && rec.a.trigger.event; if (ev === 'state_trigger' && ST.read(rec, { name: '' }) && ST.condRead(rec)) return (rec._restated = true); }
  const t = String((rec.a.trigger.condition && rec.a.trigger.condition.text) || '').trim().toLowerCase().replace(/[.,]$/, '');
  const head = String(rec.a.text || '').trim().toLowerCase().replace(/^(?:whenever|when) /, '');
  // T140: "Whenever you scry" filed as the condition of a scry_or_surveil trigger whose head read/scry.js trigger reads whole
  // (Flamespeaker Adept, Knowledge and Power, Nimrodel Watcher): the condition is the head again, Game#_emit decides from it.
  { const ev = rec.a.trigger && rec.a.trigger.event; if (ev === 'scry_or_surveil') { const r = require('./read/scry').trigger(rec); if (r && !r.unread && /^whenever you (?:scry|surveil|scry or surveil)$/.test(t) && String(rec.a.text || '').trim().toLowerCase().startsWith(t + ',')) return (rec._restated = true); } }
  // "exploits a nontoken / non-Human creature", "explores a land / nonland card": read by Game#_emit from the event.
  { const ev = rec.a.trigger && rec.a.trigger.event; if (ev === 'explores') { const rd = TEXPR.read(rec, rec.def || { name: '' }); if (!rd.unread && rd.cond && rd.cond === t) return (rec._restated = true); } }   // POOLB: read/trigger_explores.js
  { const ev = rec.a.trigger && rec.a.trigger.event; if (ev === 'exploits') { const rd = TEXPL.read(rec, rec.def || { name: '' }); if (!rd.unread && rd.cond && rd.cond === t) return (rec._restated = true); } }   // K5: read/trigger_exploits.js (Skull Skaab, Henry Wu)
  // T300 (Thoughtbound Phantasm): a scry / surveil trigger whose condition is its whole head again ("Whenever you surveil"): read by
  // read/scry.js trigger (Game#_emit hears only those kinds)
  { const ev = rec.a.trigger && rec.a.trigger.event; if (ev === 'scry_or_surveil' && !rec.keyword) { const rs = RSCT.trigger(rec); const hd = String(rec.a.text || '').trim().toLowerCase().replace(/^[^—]*— /, '').split(',')[0].trim(); if (rs && !rs.unread && t === hd) return (rec._restated = true); } }
  // "a player draws their second card during their turn" (The Council of Four): the event alone does not say which card or spell it is.
  if (/\b(?:first|second|third|fourth|fifth)\b[a-z ]*?\b(?:cards?|spells?)\b/.test(t)) return (rec._restated = false);
  // "this creature or another permanent enters from a graveyard" (River Kelpie): where it came from is not in the event's
  // name; filter.condition reads it from the event (evt.from), so it is never just the head again.
  if (/\benters? from\b|\bfrom (?:a|your|an opponent'?s) graveyard\b/.test(t)) return (rec._restated = false);
  return (rec._restated = !!t && !/^(?:if|as long as|unless|only|during|while)\b/.test(t) && /^(?:whenever|when) /i.test(String(rec.a.text || '').trim()) && head.startsWith(t) && /^[,.]/.test(head.slice(t.length)));
}
const SAME_EVENT = { put_into_graveyard: 'to_graveyard', leaves_graveyard: 'leaves_gy', main_phase: 'precombat_main' };
// Every event Game#emit / #_emit is called with (keep in step), plus those read another way: saga chapters
// (Game#addCounter), "deals damage" / "is dealt damage" (Game#dispatchDamage, damage-events.js).
const KERNEL_EVENTS = new Set(['becomes_attached', 'counter_removed', 'outlast', 'player_counter', 'activates_ability', 'attack', 'becomes_tapped', 'becomes_target', 'begin_combat', 'bend', 'cast_spell',
  'combat_damage_to_you', 'counter_placed', 'countered_spell', 'creature_card_gy', 'creature_leaves_gy', 'daynight', 'deal_combat_damage',
  'connives', 'die_roll', 'dies', 'discard', 'draw', 'draw_step', 'dungeon_completed', 'end_step', 'etb', 'exiled', 'exiled_from_hand', 'foretold',
  'landfall', 'leaves_gy', 'level_up', 'lifegain', 'lifeloss', 'ltb', 'mill', 'mutates', 'play_from_exile', 'player_attacked',
  'player_attacks', 'postcombat_main', 'precombat_main', 'proliferated', 'energy', 'rad_lost', 'ring_tempts', 'sacrifice', 'scry_or_surveil',
  'to_command', 'to_graveyard', 'token_created', 'transforms', 'turn_begins', 'turned_face_up', 'unblocked', 'upkeep', 'venture', 'you_attack',
  'votes_finished', 'shuffles', 'end_combat', 'turn_ends', 'saga_chapter', 'deals_damage', 'dealt_damage', 'block', 'becomes_blocked', 'tapped_for_mana', 'becomes_untapped', 'plotted', 'becomes_monstrous', 'becomes_renowned', 'becomes_crewed', 'searches_library', 'explores', 'exploits', 'room_unlocked', 'becomes_monarch', 'coin_flip', 'last_time_counter', 'commits_crime']);   // T204: Game#becameTargets emits commits_crime (P31e); it was missing here, so every crime trigger read 'never happens in play'
function aliasOf(rec) {
  if (rec._alias !== undefined) return rec._alias;
  const t = String((rec.a.trigger.condition && rec.a.trigger.condition.text) || '').toLowerCase();
  let a = null;
  if (require('./read/trigger_gains_ability_word_bonus').unlocksRoom(rec)) a = 'room_unlocked';   // P53c eerie (Game#unlock)
  else if (/postcombat main phase/.test(t)) a = 'postcombat_main';
  else if (/(first|precombat) main phase/.test(t)) a = 'precombat_main';
  else if (/^(whenever|when) you proliferate$/.test(t.trim())) a = 'proliferated';
  else if (/^whenever you (water|earth|fire|air)bend\b/.test(t.trim())) a = 'bend';
  else if (/^(whenever )?a player attacks with (\w+) or more creatures$/.test(t.trim())) a = 'player_attacks';      // Aurelia, the Law Above
  else if (/whenever you play a (card|land) from exile\b/i.test(String(rec.a.text || ''))) a = 'play_from_exile';
  else if (rec.a.trigger.event === 'cast_spell' && /^whenever you roll one or more dice\b/i.test(String(rec.a.text || ''))) a = 'die_roll';    // Brazen Dwarf (the data files it as a cast trigger; read/trigger_cast_spell.js alias)
  else if (/^a spell or ability you control counters a spell$/.test(t.trim())) a = 'countered_spell';   // Prosper: lands count too
  else if (/put into your graveyard from anywhere/i.test(String((rec.a.trigger.subject && rec.a.trigger.subject.text) || '') + ' ' + t)) a = 'to_graveyard';
  else if (/^one or more cards leave your graveyard$/.test(t.trim())) a = 'leaves_gy';
  else if (/^whenever this creature mutates\b/i.test(String(rec.a.text || '').trim())) a = 'mutates';
  else if (/\bis turned face up\b/i.test(String(rec.a.text || ''))) a = 'turned_face_up';
  else if (/^(whenever enchanted player is attacked|each opponent attacking that player does the same)\b/i.test(String(rec.a.text || '').trim())) a = 'player_attacked';
  else if (TRUCE_ATTACK.test(String(rec.a.text || '').trim())) a = 'player_attacked';
  else if (/^whenever day becomes night or night becomes day\b/i.test(String(rec.a.text || '').trim())) a = 'daynight';
  else if (/^(?:[a-z ]+ — )?whenever you complete a dungeon\b/i.test(String(rec.a.text || '').trim())) a = 'dungeon_completed';
  else if (/^whenever you venture into the dungeon\b/i.test(String(rec.a.text || '').trim())) a = 'venture';
  else if (/^whenever one or more cards are put into exile from your hand\b/i.test(String(rec.a.text || '').trim())) a = 'exiled_from_hand';
  else if (/^whenever you foretell a card\b/i.test(String(rec.a.text || '').trim())) a = 'foretold';
  else if (/^whenever the ring tempts you\b/i.test(String(rec.a.text || '').trim())) a = 'ring_tempts';
  else if (/^(?:[a-z ]+ — )?whenever you roll (a die|one or more dice|a \d+|dice|a natural)/i.test(String(rec.a.text || '').trim()) || /^whenever you roll\b/.test(t.trim())) a = 'die_roll';
  else if (/^whenever you attack\b/.test(t.trim()) || /^(?:[a-z ]+ — )?whenever you attack\b/i.test(String(rec.a.text || '').trim())) a = 'you_attack';
  else if (/^whenever combat damage is dealt to you\b/i.test(String(rec.a.text || '').trim())) a = 'combat_damage_to_you';      // Risona
  return (rec._alias = a);
}

// "Enchant player": a curse or Paradox Haze.
const TRUCE_ATTACK = /^when you attack enchanted opponent or a planeswalker they control or when they attack you or a planeswalker you control\b/i;
function enchantsPlayer(d) { const en = d && d.isAura !== false ? RKW.enchantOf(d) : null; return !!(en && en.player); }
/** "Enchant opponent" (Tenuous Truce, 303.4a/702.5a): only an opponent of its controller is a legal player to enchant. */
function enchantsOpp(d) { const en = RKW.enchantOf(d); return !!(en && en.opp); }
// A face-down permanent's characteristics: one def each, with and without ward {2}.
let FD_DEFS = null;
function faceDownDef(ward) {
  if (!FD_DEFS) {
    const base = tokenDef({ name: 'face-down creature', types: 'Creature', pt: '2/2' });
    const mk = w => Object.assign({}, base, { name: 'face-down creature', isToken: false, layout: 'normal', subtypes: [], subLc: [], colors: [], text: '', faceDown: true,
      keywords: new Map(w ? [['ward', '{2}']] : []), ward: undefined });   // ward.js reads ward {2} from the keyword
    FD_DEFS = [mk(false), mk(true)];
  }
  return FD_DEFS[ward ? 1 : 0];
}
let FD_FOREST = null;
function faceDownForestDef() {
  if (!FD_FOREST) FD_FOREST = Object.assign(tokenDef({ name: 'face-down Forest', types: 'Land — Forest' }), { isToken: false, layout: 'normal', colors: [], text: '', faceDown: true });
  return FD_FOREST;
}
// Morph / megamorph / disguise: { kind, cost } of turning it face up, from the keyword or the card's own costs.
function morphOf(def) {
  if (!def || def._morph !== undefined) return def ? def._morph : null;
  // P47: the cost is read/keyword.js's (rdKw.morph / megamorph / disguise); an unread cost is never offered
  const r = RKW.faceUpKw(def);
  return (def._morph = r ? { kind: r.kind, cost: parseCost(r.cost) } : null);
}
// "As this creature is turned face up, …" (Hooded Hydra's five counters).
function faceUpReplacement(rec) { return RR.read(rec, null).form === 'face_up'; }

const OBJECT_EVENTS = new Set(['etb', 'dies', 'ltb', 'attack', 'block', 'becomes_blocked', 'unblocked', 'deal_combat_damage',
  'deals_damage', 'dealt_damage', 'transforms', 'becomes_tapped', 'becomes_untapped', 'becomes_target', 'counter_placed', 'becomes_renowned', 'becomes_crewed']);

function summarise(names) {
  const m = new Map();
  for (const n of names) m.set(n, (m.get(n) || 0) + 1);
  return [...m].map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', ');
}

module.exports = { Game, START_LIFE, OPPONENTS, tokenDef, summarise };
