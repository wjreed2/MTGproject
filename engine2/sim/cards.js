'use strict';
const MN = require('./read/mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// engine2/sim — turn a CardIR (+ oracle row) into a CardDef the kernel can run.
// Pure. Tolerant of the LLM-extracted IR's inconsistencies ("R" vs "{R}", "creature" vs
// "Creature — Goblin"); anything it cannot normalise is left for the kernel to skip + log.

const { parseCost } = require('./mana');

const BASIC_LAND_MANA = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G', wastes: 'C' };
const CARD_TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle', 'kindred', 'tribal'];
const SUPERTYPES = ['legendary', 'basic', 'snow', 'token', 'world'];
const PERMANENT_TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'];

// Keywords the kernel implements (or that cannot matter with no opposing board).
const KEYWORDS_MODELLED = new Set(['banding' /* trip3: Game#formBands, Table#declareBlocks / #blockShare / #duel bandSplit (702.22) */, 'cleave' /* T326: Game#cast mode 'cleave', cleaveDef */, 'fortify' /* T326: read/attach.js 'fortify', effects.js attach */, 'assimilate' /* e2: read/reanimate.js rd.assimilate, effects.js */, 'provoke', 'job select', 'craft', 'escape', 'clash', 'sneak', 'decayed', 'living weapon', 'for mirrodin!', 'firebending', 'earthbend', 'airbend', 'waterbend', 'haste', 'double strike', 'vigilance', 'defender', 'lifelink', 'infect', 'wither', 'modular', 'toxic',
  'indestructible', 'flash', 'cycling', 'equip', 'flashback', 'prowess', 'flying', 'ninjutsu', 'commander ninjutsu',
  'crew', 'persist', 'undying', 'delve', 'affinity', 'undaunted', 'phasing', 'poisonous', 'frenzy', 'convoke', 'ascend', 'storm', 'gravestorm',
  'evolve', 'eternalize', 'embalm', 'dethrone', 'extort', 'echo', 'vanishing', 'cumulative upkeep', 'annihilator', 'prepared', 'paradigm', 'evoke', 'dash', 'blitz', 'spectacle', 'surge', 'suspend', 'madness', 'miracle', 'dredge', 'unearth', 'encore',
  'aftermath', 'improvise', 'retrace', 'jump-start', 'rebound', 'myriad', 'devour', 'boast', 'hideaway', 'changeling', 'soulbond', 'desertwalk', 'start your engines!', 'max speed', 'cascade', 'mutate',
  'morph', 'megamorph', 'disguise', 'manifest', 'cloak', 'manifest dread', 'bestow', 'disturb', 'prototype', 'exalted',
  'buyback', 'replicate', 'entwine', 'fuse', 'awaken', 'splice', 'cipher', 'casualty',
  'split second', 'battle cry', 'mentor', 'training', 'bloodthirst', 'afflict', 'enlist', 'umbra armor', 'totem armor', 'read ahead',
  'plot', 'monstrosity', 'riot', 'ravenous', 'bargain', 'harmonize', 'freerunning', 'impending',   // K7b: Game#castable
  'fabricate', 'mobilize', 'offspring', 'squad', 'backup', 'outlast', 'partner with',   // K7c: k7c.js
  'station',   // K7d: k7d.js
  'more than meets the eye', 'convert', 'living metal',   // c5c34c: Game#castable 'mtmte', read/transform_flip.js, Game#isCreature
  'offering',   // c5c34c: live/legal.js altInfo 'offering' (the person's cast mode, the AI seats' live/driver.js aiAltCasts), as emerge
  'compleated',   // P40: Game#cast obj.phyLife, Game#_entered (702.150a)
  'level up',   // K7e: k7e.js
  'sunburst',   // P39b: cards.js keywordTriggers + Game#_entered, from read/keyword.js
  'soulshift', 'renown', 'fading',   // P39: cards.js keywordTriggers, from read/keyword.js
  'flanking', 'bushido', 'rampage', 'exploit', 'melee',   // EV2; melee: keywordTriggers (P41) (below); exploit: Game#_entered + EXPLOIT_REC
  'increment', 'amplify', 'ripple', 'demonstrate', 'champion', 'haunt', 'web-slinging', 'beam me up', 'epic',   // POOLA (ripple: Game#ripple at cast; demonstrate: Game#cast trigger): cards.js keywordTriggers (increment), Game#_entered (amplify)
  'ward']);   // W1: ward.js (a trigger per instance from Game#becameTargets)   // EV2: Game#dispatchBlocks   // KM1: Table#splitSecond; Game#combatPhase, #move, #destroy, #enlist
// Keywords that need nothing of their own here (KM1 audit): the evasion / protection keywords are read where they apply
// (Table#canBlock, targeting, damage), keyword actions are ops of the card data's effects (scry, amass, populate …),
// ability words label an ability the card data carries itself, and the deck-building ones (partner …) do nothing in play.
const KEYWORDS_MOOT = new Set([
  // read where they apply (combat, targeting, damage, casting)
  'trample', 'menace', 'reach', 'first strike', 'deathtouch', 'hexproof', 'shroud', 'protection', 'fear', 'intimidate',
  'skulk', 'shadow', 'horsemanship', 'unblockable', 'islandwalk', 'mountainwalk', 'swampwalk', 'forestwalk', 'plainswalk',
  'landwalk', 'enchant', 'kicker', 'multikicker', 'overload', 'foretell', 'prowl', 'exert', 'daybound', 'nightbound',
  'transform', 'changeling', 'devoid', 'manifest', 'cloak', 'disguise', 'max speed', 'start your engines!', 'gift', 'spree',
  'warp', 'emerge', 'reconfigure', 'exhaust', 'saddle', 'tiered', 'strive',
  'ingest', 'escalate', 'conspire',   // K8b: conspire: Game#castable / #cast; cards.js ingestTriggers (the rule's own trigger); escalate: def.opt.escalate, Game#castable (it recorded 'keyword: escalate' in play)
  // keyword actions: an op of the card's own effects
  'goad', 'regenerate', 'scry', 'surveil', 'treasure', 'food', 'clue', 'mill', 'fight', 'investigate', 'explore', 'proliferate',
  'adapt', 'amass', 'populate', 'conjure', 'venture into the dungeon', 'support', 'bolster', 'connive', 'incubate', 'discover',
  'learn', 'seek', 'role token', 'the ring tempts you', 'time travel', 'suspect', 'collect evidence', 'forage', 'endure',
  'behold', 'blight', 'double', 'triple', 'heal', 'recruit',   // (K8b: recruit, read/draw.js form 'recruit')
  'assemble',   // c5c34c (Steamflogger Boss): no Contraption deck in these games (as no Attraction deck, 701.51a): nothing is assembled (read/replacement.js)
  'open an attraction', 'roll to visit your attractions',   // trip3: the card's own effects (read/attraction.js: no Attraction deck, 701.51a / 701.52a)
  'fateseal',   // T326 (Mesmeric Sliver: read/keyword.js SPECIAL.fateseal, the look read/reveal.js reads)
  // ability words: the ability is in the card data on its own
  'landfall', 'magecraft', 'raid', 'morbid', 'threshold', 'delirium', 'metalcraft', 'constellation', 'heroic', 'battalion',
  'pack tactics', 'lieutenant', 'revolt', 'ferocious', 'formidable', 'hellbent', 'spell mastery', 'converge', 'domain', 'coven',
  'alliance', 'enrage', 'descend', 'celebration', 'will of the council', "council's dilemma", 'parley', 'tempting offer',
  'join forces', 'undergrowth', 'addendum', 'adamant', 'kinship', 'chroma', 'grandeur', 'sweep', 'radiance', 'fateful hour',
  'inspired', 'imprint', 'channel', 'secret council', 'survival', 'valiant', 'expend', 'eerie', 'flurry', 'renew', 'void',
  'eminence', 'corrupted', 'vivid', 'hire a mercenary', 'sell contraband', 'buy information', 'hive mind', 'locus of slaanesh',
  'jump', 'storied', 'treasure hunter', 'power-up', 'brand-new sky', 'solved', 'will of the planeswalkers',
  // K6: assist (702.132a): another player MAY pay generic mana of the spell's cost; the caster may choose nobody (601.2h). Every
  // other seat is an AI pilot, which never offers to help: the caster pays the whole cost, a legal play (keyword:assist).
  'assist',
  // deck building: nothing in play
  'partner', "doctor's companion", 'choose a background', 'friends forever',
  'companion',   // T10 (702.139a): works only outside the game; a playtest deck has no sideboard (read/keyword.js SPECIAL.companion)
]);

// Keywords that change the game and that the kernel does not implement (KM1 audit, night 2): in neither list above, so
// Game#audit records "keyword: <name>" and the card does not pass the deck check while it would play wrong. The reason
// beside each is what is missing.
const KEYWORDS_UNREAD = new Map([
  // (trip3: banding moved to KEYWORDS_MODELLED: Game#formBands, Table#declareBlocks / #blockShare / #duel bandSplit)
]);
// Keyword abilities the kernel runs only from the card data's own spelled-out ability (an ability of this kind whose
// text starts with the keyword, "Fabricate 2 (When this creature enters, …)"). A card whose data only names the keyword
// is recorded "keyword: <name>" by Game#audit.
const KEYWORDS_SPELLED = new Map([
  // (POOLB: job select moved to KEYWORDS_MODELLED: Game#_entered queues the rule's trigger when the data has no spelled one)
 ['bloodrush', 'activated'],   // (craft: k7d.js runs it from read/keyword.js rdKw.craft, P40b: KEYWORDS_MODELLED)
  ['reinforce', 'activated'],
  ['transfigure', 'activated'],   // T326 (Fleshwrither): 702.71a, the data's "Transfigure {cost}" record (sacrifice it; search for the same mana value)
]);
/** Does the card data spell keyword `k` out as an ability of its own (KEYWORDS_SPELLED)? */
// The kind of a lone "target <kind>" in an effect's words, for a target the data filed without an object (cards.js load walk):
// "Target creature gets +2/+2" -> { types: ['creature'] }; "target creature or planeswalker you control" -> both, yours. Null for
// two targets, "any target", players, spells and cards in zones (those carry their own reading).
const NOOBJ_KINDS = new Set(['creature', 'permanent', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle']);
// "Return target <card> from <a> graveyard …" with one "target" in the words: one target card (cards.js load walk, a count the data left out)
function noCountTarget(text) { const t = String(text || '').toLowerCase(); return (t.match(/\btarget\b/g) || []).length === 1 && /^return target [a-z ,'-]*?cards? (?:with [^.]*? )?from (?:your|a|an opponent's) graveyard\b/.test(t); }
// "put a creature or Vehicle card from your hand onto the battlefield" -> { types: ['creature', 'vehicle'] } (filter.js matches a subtype
// filed among the types as that subtype, any of them); null when a word is neither a card type nor a subtype
const HAND_PUT_TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent']);
function handPutKinds(text) {
  const m = /^(?:you may )?put an? ([a-z]+(?:(?:,| or|, or) [a-z]+)*) card from your hand onto the battlefield\.?$/.exec(String(text || '').toLowerCase().trim());
  if (!m) return null;
  const ws = m[1].split(/,? or |, /).map(w => w.trim()).filter(Boolean), isSub = require('./read/filter').isSub;
  if (!ws.length || !ws.every(w => HAND_PUT_TYPES.has(w) || isSub(w))) return null;
  return { types: ws };
}
function noObjectTarget(text) {
  const t = String(text || '').toLowerCase();
  if ((t.match(/\btarget\b/g) || []).length !== 1 || /\bany target\b|\btarget (?:player|opponent|spell|card)\b|\bor player\b/.test(t)) return null;
  const m = /\btarget ([a-z]+)(?:(?:,| or| and\/or) ([a-z]+))?(?:'s)?(?: (you control|an opponent controls|you don't control))?\b/.exec(t);
  if (!m || !NOOBJ_KINDS.has(m[1]) || (m[2] && !NOOBJ_KINDS.has(m[2])) || /^ (?:card|spell)s?\b/.test(t.slice(m.index + m[0].length))) return null;
  const ob = { types: [m[1]].concat(m[2] ? [m[2]] : []) };
  if (m[3] === 'you control') ob.controller = 'you'; else if (m[3]) ob.controller = 'opp';
  return ob;
}
function keywordSpelled(def, k) {
  const kind = KEYWORDS_SPELLED.get(k), re = new RegExp('^\\s*' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
  const faces = [def].concat(def.backDef || [], def.frontDef || []);
  return faces.some(d => (d.abilities || []).some(a => a && a.kind === kind && re.test(String(a.text || ''))));
}

const lc = s => String(s || '').toLowerCase();

function parseTypeLine(typeLine) {
  const [left, right] = String(typeLine || '').split(/\s+[—–-]\s+/);
  const types = new Set(), supertypes = new Set();
  for (const w of lc(left).split(/\s+/).filter(Boolean)) {
    if (SUPERTYPES.includes(w)) supertypes.add(w); else if (CARD_TYPES.includes(w)) types.add(w);
  }
  const subtypes = right ? right.split(/\s+/).filter(Boolean) : [];
  return { types, supertypes, subtypes };
}

const num = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };

function isManaAbility(a) {
  const effs = a.effects || [];
  // e3e415 (Deep Water): "{U}: Until end of turn, if you tap a land you control for mana, it produces {U} instead …" adds no mana (a
  // replacement of this turn's land mana, read/add_mana.js 'land_turn'): an activated ability that uses the stack, not a mana ability (605.1a)
  if (a.kind === 'activated' && effs.length === 1 && effs[0] && effs[0].op === 'add_mana' && (require('./read/add_mana').read(effs[0], a.text || '') || {}).colours === 'land_turn') return false;
  if (a.kind === 'mana' || (a.kind === 'activated' && effs.length > 0 && effs.every(e => e.op === 'add_mana'))) return true;
  // t326 (Animal Attendant): "{T}: Add one mana of any color. If that mana is spent to cast a non-Human creature spell, …": an add with
  // the spent-mana rider read/add_mana.js reads (its grant: Game#cast applies it) beside it is still a mana ability (605.1a)
  if (a.kind === 'activated' && effs.some(e => e && e.op === 'add_mana') && effs.every(e => e && (e.op === 'add_mana' || (e.op === 'branch' && e.condition && /^if (?:that|this) mana is spent (?:on|to cast) /i.test(String(e.condition.text || '').trim()))))) {
    const r = require('./read/add_mana').ability(a); return !!(r && r.grant && r.grant.branch && effs.includes(r.grant.branch));
  }
  if (manaReflex(a)) return true;
  return false;
}
/** a1 (Rubble Rouser: "{T}, Exile a card from your graveyard: Add {R}. When you do, this creature deals 1 damage to each opponent."):
 *  an activated ability whose mana comes first and whose other steps are a reflexive "When you do" trigger is still a mana ability
 *  (605.1a; the reflexive trigger uses the stack, 603.12). Returns that trigger's steps (Game#sources queues them as the mana is
 *  made), or null. */
function manaReflex(a) {
  if (!a || a.kind !== 'activated') return null;
  const effs = a.effects || [], k = effs.findIndex(e => !e || e.op !== 'add_mana');
  if (k < 1 || effs.slice(k).some(e => !e || e.op === 'add_mana')) return null;
  const m = /^[^.]*?\badd [^.]*\.\s*(when you do, [^.]*\.?)\s*$/i.exec(String(a.text || '').replace(/^[^:]*:\s*/, '').trim());
  if (!m) return null;
  return { a: { kind: 'triggered', trigger: { event: 'reflexive', controller_scope: 'you' }, effects: effs.slice(k), text: m[1] }, reflexive: true };
}

// Fallback only: P/T of a few double-faced creatures, for a catalog whose faces_json predates per-face stats.
const FACE_PT = require('./face-pt.json');
/** This IR face's entry in the catalog's faces_json (by face name, else by position). */
function catalogFace(row, face, entry) {
  let fs = row && row.faces_json;
  if (!fs) return null;
  if (typeof fs === 'string') { try { fs = JSON.parse(fs); } catch (_) { return null; } }
  if (!Array.isArray(fs)) return null;
  return fs.find(x => x && face.face_name && x.name === face.face_name) || fs[entry.faceIndex || 0] || null;
}

// "If it's a land card, you may put it onto the battlefield tapped. If you don't put the card onto the battlefield, put it
// into your hand." (Risen Reef, Traveling Botanist): the data files the second sentence INSIDE the first one's branch, so a
// nonland card did nothing. When the inner "If you don't …" is its own sentence in the outer branch's text, it is lifted
// out to follow the branch: the outer condition being false leaves prevDid false, and "if you don't" then applies.
// T67: "{T}: Add {R}. When that mana is spent to cast a red instant or sorcery spell, copy that spell ..." (Pyromancer's Goggles,
// Primal Wellspring): the data keeps the spent-mana trigger inside the mana ability, where Game#sources passes over it. The data
// files the same shape on Lapis Orb of Dragonkind / Path of Ancestry as a cast_spell trigger beside the mana ability; this makes
// these that shape (read/trigger_cast_spell.js paidBySrc: the source's own mana paid for the spell). Only "to cast <spell
// words>": "a spell or activate an ability" (Sunken Palace) is left as it is (the lock keeps it unverified).
// T342: "When you spend this mana to cast a spell or activate an ability, copy that spell or ability" (Sunken Palace) is two
// triggers of that shape: the cast one, and an activation one (read/trigger_activates_ability.js paidBySrc: Game#actEvent
// evt.paidAbil). On a card with another mana ability, each names the ability whose mana it is (trigger.spentFrom: Game#pay
// plan.paidAbil), so the other ability's mana does not set it off.
const SPENT_HEAD = /^when(?:ever)? (?:that mana is spent|you spend this mana) to cast (?!.*\bactivate\b)(.+)$/i;
const SPENT_BOTH = /^when you spend this mana to cast (a spell) or activate an ability$/i;
// e2 (Assimilation Aegis): "Whenever this Equipment becomes attached to a creature, for as long as this Equipment remains attached to
// it, that creature becomes a copy of …" filed as a static with that head as its condition: the trigger it is (becomes_attached;
// read/copy_permanent.js 'become_attached' reads the copy and its duration)
const ATTACH_HEAD = /^whenever this equipment becomes attached to a creature, for as long as this equipment remains attached to it$/i;
// T326 (Test of Talents): "Search its controller's graveyard, hand, and library for any number of cards with the same name as that
// spell and exile them." filed as an exile with no search: the search it is (read/search_library.js reads the sentence whole:
// the countered spell's name, to exile, its owner's; the draw after it is this search's drawHand)
const SEARCH_EXILE = /^search its controller's graveyard, hand, and library for any number of cards with the same name as that spell and exile them\.?$/i;
function searchExileRefile(abilities) {
  return (abilities || []).map(a => {
    const effs = (a && a.effects) || [];
    if (!effs.some(e => e && e.op === 'exile' && !e.condition && SEARCH_EXILE.test(String(e.text || '').trim()))) return a;
    return Object.assign({}, a, { effects: effs.map(e => (e && e.op === 'exile' && !e.condition && SEARCH_EXILE.test(String(e.text || '').trim()) ? { op: 'search_library', target: e.target, text: e.text } : e)) });
  });
}
// trip3 (Mishra, Claimed by Gix): the data files "Whenever you attack, … . If ~ and a creature named … are attacking, …, exile them,
// then meld them into …" as two triggers of one event, the second headed by its "If"; one ability on one line (the drain resolves
// first): the second becomes a branch at the end of the first (its condition the branch's)
/** e3e415: "Threshold — … instead if there are seven or more cards in your graveyard." (a spell's own ability in the data) joined to the
 *  spell ability before it, when every effect of it is conditioned on that and says "instead" (read/branch.js insteadOf). */
function thresholdInsteadJoin(abilities) {
  const out = [];
  for (const a of abilities || []) {
    const p = out[out.length - 1], t = String((a && a.text) || '').trim();
    const es = (a && a.effects) || [];
    if (a && p && a.kind === 'static' && p.kind === 'static' && /^threshold — .* instead if there are seven or more cards in your graveyard\.?$/i.test(t) && es.length && (p.effects || []).length
      && es.every(e => e && e.condition && /^if there are seven or more cards in your graveyard\.?$/i.test(String(e.condition.text || '').trim()) && require('./read/branch').insteadOf(e))
      && es.every(e => (p.effects || []).some(x => x && x.op === e.op))) {
      out[out.length - 1] = Object.assign({}, p, { effects: (p.effects || []).concat(es), text: String(p.text || '').trim() + '\n' + t });
      continue;
    }
    out.push(a);
  }
  return out;
}
function ifTriggerJoin(abilities, text) {
  const lines = String(text || '').split('\n').map(l => l.trim());
  const out = [];
  for (const a of abilities) {
    const p = out[out.length - 1];
    const t = String((a && a.text) || '').trim(), pt = String((p && p.text) || '').trim();
    if (a && p && a.kind === 'triggered' && p.kind === 'triggered' && /^If /.test(t) && a.trigger && p.trigger && a.trigger.event === p.trigger.event && a.trigger.condition && a.trigger.condition.text && t && pt && lines.includes(pt + ' ' + t)) {
      out[out.length - 1] = Object.assign({}, p, { effects: (p.effects || []).concat([{ op: 'branch', condition: { text: a.trigger.condition.text }, sub: (a.effects || []).slice(), text: t }]), text: pt + ' ' + t });
      continue;
    }
    out.push(a);
  }
  return out;
}
// trip3 (Word of Command): "Look at target opponent's hand and choose a card from it. You control that player until ~ finishes
// resolving. The player plays that card if able. While doing so, … If the chosen card is cast as a spell, you control the player while
// that spell is resolving." filed as six effects: the look, then one play_from_zone that is the rest (read/play_from_zone.js word_cmd,
// Game#wordCommand: the choice, the lands-only mana, the control)
const WORD_CMD_OPS = 'look_at,choose,gain_control,play_from_zone,restriction,gain_control';
function wordCmdRefile(abilities) {
  return (abilities || []).map(a => {
    const effs = (a && a.effects) || [];
    if (effs.map(e => e && e.op).join(',') !== WORD_CMD_OPS || !/^the player plays that card if able\.?$/i.test(String(effs[3].text || '').trim()) || !/^you control that player until .+ finishes resolving\.?$/i.test(String(effs[2].text || '').trim())) return a;
    return Object.assign({}, a, { effects: [effs[0], effs[3]] });
  });
}
function attachTriggerRefile(abilities) {
  return (abilities || []).map(a => {
    const effs = (a && a.kind === 'static' && a.effects) || [];
    if (effs.length !== 1 || effs[0].op !== 'copy_permanent' || !effs[0].condition || !ATTACH_HEAD.test(String(effs[0].condition.text || '').trim().replace(/[.,]$/, ''))) return a;
    return Object.assign({}, a, { kind: 'triggered', layer: undefined, trigger: { event: 'becomes_attached', subject: { text: 'this Equipment' }, controller_scope: 'you', condition: null } });
  }).map(a => {
    // T326 (Eriette, the Beguiler): "Whenever an Aura you control becomes attached to a nonland permanent an opponent controls with
    // mana value less than or equal to that Aura's mana value, gain control of that permanent …" filed as a static whose one effect
    // carries the head as its condition: that trigger, the effect without it (read/trigger_becomes_attached.js reads the head)
    const effs = (a && a.kind === 'static' && a.effects) || [];
    const h = effs.length === 1 && effs[0].op === 'gain_control' && effs[0].condition && String(effs[0].condition.text || '').trim().replace(/[.,]$/, '');
    if (!h || !/^whenever an aura you control becomes attached to /i.test(h)) return a;
    return Object.assign({}, a, { kind: 'triggered', layer: undefined, effects: [Object.assign({}, effs[0], { condition: null, duration: null })], trigger: { event: 'becomes_attached', subject: null, controller_scope: 'you', condition: null } });
  });
}
function splitSpentRider(abilities) {
  const out = [], nMana = (abilities || []).filter(a => a && a.kind === 'mana').length;
  for (const a of abilities || []) {
    const effs = (a && a.kind === 'mana' && a.effects) || [];
    const cond = effs.map(e => e && e.op !== 'add_mana' && e.condition && String(e.condition.text || '').trim().replace(/[.,]$/, '')).find(t => t && (SPENT_HEAD.test(t) || SPENT_BOTH.test(t)));
    const at = cond ? String(a.text || '').indexOf(cond) : -1;
    if (!cond || at < 0 || !effs.some(e => e && e.op === 'add_mana')) { out.push(a); continue; }
    const rider = effs.filter(e => e && e.op !== 'add_mana' && e.condition && String(e.condition.text || '').trim().replace(/[.,]$/, '') === cond);
    if (effs.some(e => e && e.op !== 'add_mana' && !rider.includes(e))) { out.push(a); continue; }
    const ma = Object.assign({}, a, { text: String(a.text).slice(0, at).trim(), effects: effs.filter(e => !rider.includes(e)) });
    out.push(ma);
    const from = nMana > 1 ? { spentFrom: ma.text } : {}, both = SPENT_BOTH.exec(cond);
    if (!both) { out.push({ kind: 'triggered', trigger: Object.assign({ event: 'cast_spell', controller_scope: 'you', subject: { controller: 'you' }, condition: { text: cond } }, from),
      text: String(a.text).slice(at).trim(), effects: rider.map(e => Object.assign({}, e, { condition: null })) }); continue; }
    const rest = String(a.text).slice(at + cond.length).replace(/^[.,]?\s*/, ''), c1 = 'When you spend this mana to cast ' + both[1], c2 = 'When you spend this mana to activate an ability';
    out.push({ kind: 'triggered', trigger: Object.assign({ event: 'cast_spell', controller_scope: 'you', subject: { controller: 'you' }, condition: { text: c1 } }, from),
      text: c1 + ', ' + rest, effects: rider.map(e => Object.assign({}, e, { condition: null })) });
    out.push({ kind: 'triggered', trigger: Object.assign({ event: 'activates_ability', controller_scope: 'you', condition: { text: c2 } }, from),
      text: c2 + ', ' + rest, effects: rider.map(e => Object.assign({}, e, { condition: null })) });
  }
  return out;
}
// T342: "{T}: Add one mana of any color. When you next cast an artifact spell this turn, that spell gains sunburst." (Solar
// Array): the data files the rider as grant_ability with the keyword; it is a keyword the next such spell gains (603.7 delayed
// trigger), read by read/grant_keyword.js next_gains: given that op here, on new ability / effect objects (the data is shared)
const NEXT_GAINS_KW = /^when you next cast an? [a-z ]+? spell(?: from your hand)? this turn, (?:it|that spell) gains [a-z]+\.?$/i;
// T342: a mana ability whose cost the data keeps only as {mana} and {T} while its words name more ("{1}{U}, {T}, Exile seven cards
// from your graveyard: Add {U}.", Sunken Palace): the other pieces are its cost.other (read/activated.js reads them), never left out
function lostManaCost(abilities) {
  return (abilities || []).map(a => {
    const c = a && a.kind === 'mana' && a.cost;
    if (!c || Object.keys(c).some(k => c[k] != null && c[k] !== false && k !== 'mana' && k !== 'tap')) return a;
    const t = String(a.text || '').trim(), head = /^([^:(\n]+):\s*add\b/i.exec(t);
    if (!head || t.includes('\n')) return a;
    const left = head[1].split(/,\s*/).map(p => p.trim()).filter(p => p && !/^(?:\{[^}]+\})+$/.test(p));
    if (!left.every(p => /^(?:exile|sacrifice|discard|pay|remove|tap|untap|return|put|reveal|mill|collect|forage)\b/i.test(p))) return a;
    return left.length ? Object.assign({}, a, { cost: Object.assign({}, c, { other: left.join(', ') }) }) : a;
  });
}
// e3e415 (Glyph Keeper): an activated record the data made of an embalm / eternalize keyword line ("Embalm {5}{U}{U}", its
// effect a bare copy_permanent): the keyword itself is the ability (read/keyword.js, Game's embalm activation), so the record
// is dropped and the card is played through the keyword alone, as every other embalm card is
const KW_ECHO = /^(?:embalm|eternalize) (?:\{[^}]+\})+$/i;
function kwEchoDrop(abilities) {
  return (abilities || []).filter(a => !(a && a.kind === 'activated' && KW_ECHO.test(String(a.text || '').trim()) && (a.effects || []).length === 1 && a.effects[0].op === 'copy_permanent'));
}
// e3e415 (Powerleech): "Whenever <a permanent> becomes tapped or <a player> activates <an ability>, …" filed as one becomes_tapped
// trigger: two triggers of the same effects, the tap one and an activation one (read/trigger_activates_ability.js reads its head)
const TAP_OR_ACT = /^(whenever .+? becomes tapped) or ((?:an opponent|a player|you) activates? .+?), (.+)$/i;
function tapOrActSplit(abilities) {
  const out = [];
  for (const a of abilities || []) {
    // (Haunting Wind: the data already files the activation half as its own record of the same words: left as it is)
    const m = a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'becomes_tapped' && !(abilities || []).some(b => b && b !== a && b.kind === 'triggered' && b.trigger && b.trigger.event === 'activates_ability' && b.text === a.text) && TAP_OR_ACT.exec(String(a.text || '').trim());
    if (!m) { out.push(a); continue; }
    out.push(Object.assign({}, a, { text: m[1] + ', ' + m[3] }));
    out.push(Object.assign({}, a, { text: 'Whenever ' + m[2] + ', ' + m[3], trigger: { event: 'activates_ability', controller_scope: /^an opponent/i.test(m[2]) ? 'opponent' : 'you', subject: null, condition: null } }));
  }
  return out;
}
function nextGainsRefile(abilities) {
  return (abilities || []).map(a => {
    if (!a || a.kind !== 'mana' || !(a.effects || []).some(e => e && e.op === 'add_mana')) return a;
    let hit = false;
    const effects = a.effects.map(e => { if (e && e.op === 'grant_ability' && e.keyword && !e.condition && !(e.sub || []).length && NEXT_GAINS_KW.test(String(e.text || '').trim())) { hit = true; return Object.assign({}, e, { op: 'grant_keyword' }); } return e; });
    return hit ? Object.assign({}, a, { effects }) : a;
  });
}
/**
 * T326: a granted triggered ability whose first effect carries the ability's own head as its "condition" (Ral, Izzet Viceroy's
 * emblem: "Whenever you cast an instant or sorcery spell, this emblem deals 4 damage to any target and you draw two cards."
 * filed with the damage under condition "Whenever you cast an instant or sorcery spell"). The head is the trigger's
 * (read/trigger_cast_spell.js reads it from the ability's text); asked again as a condition it is never answered and the
 * effect was skipped. That copy of the head is removed; any other condition stays.
 */
/**
 * T326: "you may pay {X}. If you do, draw X cards. X can't be greater than the amount of life you gained this turn." filed as
 * one effect whose condition is the cap (Shanna, Purifying Blade). Refiled as the branch effects.js already pays X for
 * (read/branch.js FLOW 15 "you may pay {X}. if you do", X chosen as it resolves, Mortarion) with the effect as its sub and
 * the cap's amount on the branch (`xCap`, filter.js quantity); only when that amount reads.
 */
/**
 * T326 (lock hole, Umbilicus: "At the beginning of each player's upkeep, that player may pay 2 life. If they don't, they return a
 * permanent they control to its owner's hand."): the return is that player's own permanent, chosen by them as it resolves; the
 * data files it at a target player, so it was asked as a target as the trigger went on the stack, from anyone's permanents.
 * Refiled at the trigger's player (target.who 'controller': effects.js bounce, "that player returns …").
 */
/**
 * T326 batch 13 (Saheeli, Filigree Master −4: "You get an emblem with "Artifact creatures you control get +1/+1" and "Artifact
 * spells you cast cost {1} less to cast.""): the data filed the emblem's statics as the ability's own one-shot effects. Refiled
 * under one grant_ability (read/grant_ability.js emblem 'static': Game#addEmblem holds them as statics), only when every effect is
 * a group pump or a spell cost cut of your own.
 */
function emblemWrap(a) {
  if (!a || a.kind !== 'activated' || !/^[+−-]?\d+: you get an emblem with "[^"]+"(?: and "[^"]+")?\.?"?$/i.test(String(a.text || '').trim())) return null;
  const effs = a.effects || [];
  if (!effs.length || !effs.some(e => e && e.op === 'cost_reduction')) return null;
  if (!effs.every(e => e && !e.condition && e.target && e.target.object && e.target.object.all && e.target.object.controller === 'you' && ((e.op === 'pump' && e.pump) || e.op === 'cost_reduction'))) return null;
  const text = String(a.text).replace(/^[+−-]?\d+:\s*/, '');
  return Object.assign({}, a, { effects: [{ op: 'grant_ability', target: { who: 'you' }, granted: { kind: 'static' }, text, sub: effs }] });
}
function theyReturnOwn(a) {
  if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.controller_scope !== 'any' || !/^at the beginning of each player'?s upkeep, that player\b/i.test(String(a.text || ''))) return null;
  let hit = false;
  const fix = e => {
    if (!e) return e;
    if (e.op === 'bounce' && e.target && e.target.who === 'target_player' && /^they return an? (?:permanent|creature|land|artifact|enchantment) they control to its owner'?s hand\.?$/i.test(String(e.text || '').trim())) { hit = true; return Object.assign({}, e, { target: Object.assign({}, e.target, { who: 'controller' }) }); }
    if (Array.isArray(e.sub)) { const sub = e.sub.map(fix); if (sub.some((x, i) => x !== e.sub[i])) return Object.assign({}, e, { sub }); }
    return e;
  };
  const effects = (a.effects || []).map(fix);
  return hit ? Object.assign({}, a, { effects }) : null;
}
/**
 * T326 (Quirion Beastcaller: "When this creature dies, distribute X +1/+1 counters among any number of target creatures you
 * control, where X is the number of +1/+1 counters on this creature."): the data files it as X repeats of one counter; it is one
 * distribution of X counters (601.2d), X as the creature last existed (608.2h: read/amount.js lki). Refiled as that put_counter.
 */
function topXExile(a) {
  // T326 (Rotisserie Elemental: "If you do, exile the top X cards of your library, where X is the number of skewer counters on
  // this creature. You may play those cards this turn."): the data files it as X repeats of the exile and the permission; it is
  // one exile of X cards (X as the source last existed: read/amount.js lki), then the permission. Refiled as those steps.
  if (!a || !Array.isArray(a.effects)) return null;
  const i = a.effects.findIndex(e => e && e.op === 'repeat_for_each' && e.n && e.n.kind === 'variable' && Array.isArray(e.sub) && e.sub[0] && e.sub[0].op === 'exile' && /^exile the top x cards of your library\.?$/i.test(String(e.sub[0].text || '').trim())
    && e.sub.slice(1).every(s => s && s.op === 'play_from_zone')
    && (m => !!m && m[1].trim().toLowerCase() === String(e.n.formula || '').trim().toLowerCase())(/\bexile the top x cards of your library, where x is ([^.]+)\./i.exec(String(e.text || ''))));
  if (i < 0) return null;
  const e = a.effects[i], ifDo = /^if you do, /i.test(String(e.text || '').trim()) && !e.sub[0].condition;
  const steps = [Object.assign({}, e.sub[0], { n: e.n }, ifDo ? { condition: { text: 'If you do' } } : {})].concat(e.sub.slice(1));   // ("If you do": read/branch.js 'did')
  return Object.assign({}, a, { effects: a.effects.slice(0, i).concat(steps, a.effects.slice(i + 1)) });
}
function distributeX(a) {
  if (!a || !Array.isArray(a.effects) || a.effects.length !== 1) return null;
  const e = a.effects[0], s = e && Array.isArray(e.sub) && e.sub.length === 1 ? e.sub[0] : null;
  if (!e || e.op !== 'repeat_for_each' || !s || s.op !== 'put_counter' || !e.n || e.n.kind !== 'variable') return null;
  const m = /(?:^|[,:] ?|\. )distribute x ([a-z0-9+\/-]+) counters among (any number of target creatures you control), where x is ([^.]+)\.?$/i.exec(String(a.text || ''));
  if (!m || m[3].trim().toLowerCase() !== String(e.n.formula || '').trim().toLowerCase() || String(s.counter_kind || '').toLowerCase() !== m[1].toLowerCase()) return null;
  return Object.assign({}, a, { effects: [Object.assign({}, s, { n: e.n, text: `distribute X ${m[1]} counters among ${m[2]}` })] });
}
/**
 * T326 (Cid, Timeless Artificer: "Artifact creatures and Heroes you control get +1/+1 for each …"): the data's static pump has
 * no target, so it was the source's own (Game#continuous self). The phrase is the filter (filter.js reads the union).
 */
function unionLordScope(a) {
  if (!a || a.kind !== 'static' || a.applies_to || !Array.isArray(a.effects) || a.effects.length !== 1) return null;
  const e = a.effects[0];
  if (!e || e.op !== 'pump' || (e.target && e.target.object)) return null;
  const m = /^((?:(?:artifact|enchantment|legendary) )?creatures and [a-z]+ you control) get [+-]/i.exec(String(a.text || ''));
  if (!m) return null;
  return Object.assign({}, a, { effects: [Object.assign({}, e, { target: { who: 'you', object: { controller: 'you', text: m[1] } } })] });
}
/**
 * T326 (Glacial Revelation: "Reveal the top six cards of your library. You may put any number of snow permanent cards from among
 * them into your hand."): the data files the pick as a draw of a count; it is a pick from the cards revealed (read/search_library.js
 * form 'among', effects.js pickLooked), refiled as that.
 */
// T326: "exile up to one target Assassin card or card with freerunning from your graveyard" (Jacob Frye): the data keeps the
// subtype as the filter's sub ANDed with "card with freerunning", an Assassin card WITH freerunning. The filter gets the
// union words (filter.js reads "<sub> card or card with <keyword>"), no sub.
function subOrKeyword(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  let ch = false;
  const effects = a.effects.map(e => {
    const o = e && e.target && e.target.object;
    if (!o || !Array.isArray(o.sub) || o.sub.length !== 1) return e;
    const k = /^cards? with ([a-z]+)$/i.exec(String(o.text || '').trim()), s = String(o.sub[0]).toLowerCase();
    if (!k || !new RegExp('\\b' + s + ' cards? or (?:an? )?cards? with ' + k[1].toLowerCase() + '\\b').test(String(e.text || '').toLowerCase())) return e;
    ch = true;
    const no = Object.assign({}, o, { text: s + ' card or card with ' + k[1].toLowerCase() }); delete no.sub;
    return Object.assign({}, e, { target: Object.assign({}, e.target, { object: no }) });
  });
  return ch ? Object.assign({}, a, { effects }) : null;
}
// T326: "Each player's life total becomes the number of creatures they control." (Shaman of Forgotten Ways) filed as a set_pt
// with the count as words: the life effect (read/gain_life.js 'set', as Biorhythm's data has it), the count of that type
function lifeSetFiled(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  let ch = false;
  const fix = l => l.map(e => {
    if (e && Array.isArray(e.sub)) { const sub = fix(e.sub); if (sub !== e.sub) return Object.assign({}, e, { sub }); }
    if (!e || e.op !== 'set_pt' || !/^each player'?s life total becomes the number of (creature|artifact|land|enchantment)s they control\.?$/i.test(String(e.text || '').trim())) return e;
    const t = /the number of ([a-z]+)s they control/i.exec(e.text)[1].toLowerCase();
    ch = true;
    return Object.assign({}, e, { op: 'gain_life', n: { kind: 'count', of: { types: [t], controller: 'any' } } });
  });
  const effects = fix(a.effects);
  return ch ? Object.assign({}, a, { effects }) : null;
}
// T326: "Target creature you control gets +2/+0 … When that creature dies this turn, create a 1/1 … Spirit" (Blessed Defiance):
// an instant's or sorcery's delayed trigger filed as a triggered ability of its own (a spell's triggered ability never
// triggers). It joins the ability before it: its effects with the condition "When that creature dies this turn"
// (effects.js runList, read/branch.js flow 27: a delayed trigger on that ability's creature).
function spellDiesThisTurn(abs, face) {
  const card = ((face && face.types && face.types.card) || []).map(t => String(t).toLowerCase());
  if (!Array.isArray(abs) || abs.length < 2 || !card.some(t => t === 'instant' || t === 'sorcery')) return abs;
  const out = [];
  for (const a of abs) {
    const t = a && a.trigger, prev = out[out.length - 1];
    const m = a && a.kind === 'triggered' && t && t.event === 'dies' && /^when that creature dies this turn, /i.test(String(a.text || '').trim());
    if (m && prev && prev.kind !== 'triggered' && Array.isArray(prev.effects) && Array.isArray(a.effects) && a.effects.length && a.effects.every(e => e && !e.condition)) {
      out[out.length - 1] = Object.assign({}, prev, { effects: prev.effects.concat(a.effects.map(e => Object.assign({}, e, { condition: { text: 'When that creature dies this turn' } }))), text: String(prev.text || '') + ' ' + String(a.text || '') });
      continue;
    }
    out.push(a);
  }
  return out;
}
// T326: "put a charge counter on it or remove one from it. When you remove a counter this way, choose one — …" (Immard, the
// Stormcleaver): the data's choice keeps the reflexive modal after the remove with no condition, so it ran with nothing
// removed. It is a reflexive "when you do" (603.12): only when the remove before it removed one.
function removeThisWay(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  let ch = false;
  const fix = l => { let out = l; l.forEach((e, i) => {
    if (e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options)) { const opts = e.modes.options.map(o => Array.isArray(o) ? fix(o) : o); if (opts.some((o, k) => o !== e.modes.options[k])) { if (out === l) out = l.slice(); out[i] = Object.assign({}, e, { modes: Object.assign({}, e.modes, { options: opts }) }); } }
    const prev = i > 0 ? l[i - 1] : null;
    if (e && e.op === 'modal' && !e.condition && prev && prev.op === 'remove_counter' && /^when you remove a counter this way, choose one$/i.test(String(e.text || '').trim())) { if (out === l) out = l.slice(); out[i] = Object.assign({}, out[i], { condition: { text: 'When you do' } }); ch = true; }
  }); return out; };
  const effects = fix(a.effects);
  return ch ? Object.assign({}, a, { effects }) : null;
}
/** T326 (Hans Eriksson): "When you put a creature card onto the battlefield this way, it fights ~." filed as an enters trigger of its own:
 *  a reflexive trigger of the ability that puts it there (603.12), "When you do" after that ability's put (read/fight.js who 'it', vs
 *  'self'). List-level: the trigger leaves the list, its fight joins the put's branch. */
function thisWayFight(list, face) {
  if (!Array.isArray(list)) return list;
  const nm = String((face && face.name) || '').toLowerCase();
  const k = list.findIndex(a => a && a.kind === 'triggered' && /^when you put a creature card onto the battlefield this way, it fights ([^.]+)\.?$/i.test(String(a.text || '').trim()) && (x => x === '~' || x === nm || x === 'this creature')(lc(/fights ([^.]+)\.?$/i.exec(String(a.text || '').trim())[1])) && (a.effects || []).length === 1 && a.effects[0].op === 'fight');
  if (k < 0) return list;
  let done = false;
  const out = list.map((a, i) => { if (i === k || done || !a || a.kind !== 'triggered') return a;
    const effects = (a.effects || []).map(e => { if (done || !e || e.op !== 'branch' || !(e.sub || []).some(x => x && x.op === 'reanimate' && x.zone_to === 'battlefield')) return e;
      done = true; return Object.assign({}, e, { sub: e.sub.concat([{ op: 'fight', text: 'it fights ~', condition: { text: 'When you do' } }]) }); });
    return done ? Object.assign({}, a, { effects }) : a; });
  return done ? out.filter((a, i) => i !== k) : list;
}
/** T326 (Blood of the Martyr): an instant's "Until end of turn, if damage would be dealt to any creature, you may have that damage dealt
 *  to you instead." filed as a replacement ability with a damage op: the spell's effect is that turn's redirection shield (a
 *  prevent_damage op, as Fog's: read/prevent_damage.js, prevent.js rd.may). */
function spellRedirectShield(a, isSpell) {
  if (!isSpell || !a || a.kind !== 'replacement' || (a.effects || []).length !== 1 || a.effects[0].op !== 'damage') return null;
  const t = String(a.text || '').trim();
  if (!/^until end of turn, if damage would be dealt to (?:any creature|a creature you control), you may have that damage dealt to you instead\.?$/i.test(t)) return null;
  return Object.assign({}, a, { kind: 'static', effects: [{ op: 'prevent_damage', duration: 'eot', text: t }] });
}
/** T326 (Rainbow Vale): "{T}: Add one mana of any color. An opponent gains control of this land at the beginning of the next end
 *  step." — the delay said last: filed with it first ("At the beginning of the next end step, …"), as effects.js runList delays it */
function manaDelayTail(a) {
  if (!a || a.kind !== 'mana' || !Array.isArray(a.effects)) return null;
  let ch = false;
  const effects = a.effects.map(e => { const m = e && e.op === 'gain_control' && /^(an opponent gains control of this land) at the beginning of the next end step\.?$/i.exec(String(e.text || '').trim());
    if (!m) return e; ch = true; const x = Object.assign({}, e, { text: 'At the beginning of the next end step, ' + m[1].toLowerCase() + '.' }); delete x.rd; return x; });
  return ch ? Object.assign({}, a, { effects }) : null;
}
/** T326 (The Biblioplex, Archghoul of Thraben): "Look at the top card of your library. If it's a <kind> card, you may reveal it and
 *  put it into your hand. If you don't put the card into your hand, you may put it into your graveyard." filed as a branch on the
 *  kind around [reveal, modal(hand | graveyard)]: the graveyard choice is offered whether or not the card is that kind, so the
 *  branch is the modal's own (e.keepIf; read/modal.js look_keep, effects.js asks both). */
function lookKeepRefile(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  const t = String(a.text || '').replace(/\s+/g, ' ');
  if (!/\blook at the top card of your library\. if it'?s (?:an? [a-z ,]+? card|a card of the chosen type), you may reveal it and put it into your hand\. if you don'?t put the card into your hand, you may put it into your graveyard\b/i.test(t)) return null;
  const l = a.effects, i = l.findIndex((e, k) => e && e.op === 'look_at' && l[k + 1] && l[k + 1].op === 'branch');
  if (i < 0) return null;
  const b = l[i + 1], ct = String((b.condition && b.condition.text) || '').trim(), sub = [].concat(b.sub || []);
  if (!/^if it'?s (?:an? [a-z ,]+? card|a card of the chosen type)$/i.test(ct)) return null;
  const W = 'you may reveal it and put it into your hand. If you don\'t put the card into your hand, you may put it into your graveyard.';
  // the other filing (Traveling Botanist): [reveal, draw to hand] in the kind's branch, then a branch "If you don't put the card into
  // your hand" around the graveyard: the same two ways, one modal
  { const nb = l[i + 2], ns = nb && nb.op === 'branch' && /^if you don'?t put the card into your hand$/i.test(String((nb.condition && nb.condition.text) || '').trim()) ? [].concat(nb.sub || []) : null;
    const dr = sub.find(x => x && x.op === 'draw'), mi = ns && ns.length === 1 && ns[0] && ns[0].op === 'mill' ? ns[0] : null;
    // (Gathering Stone: one reveal, "you may reveal it and put it into your hand", the hand's way)
    const rh = !dr && sub.length === 1 && sub[0] && sub[0].op === 'reveal' && /^you may reveal it and put it into your hand$/i.test(String(sub[0].text || '').trim()) ? sub[0] : null;
    if (mi && rh) return Object.assign({}, a, { effects: l.slice(0, i + 1).concat([{ op: 'modal', modes: { choose: 1, options: [[rh], [mi]] }, keepIf: ct, text: W }], l.slice(i + 3)) });
    if (mi && dr && sub.length === 2 && sub.some(x => x && x.op === 'reveal' && /^you may reveal it$/i.test(String(x.text || '').trim())))
      return Object.assign({}, a, { effects: l.slice(0, i + 1).concat([{ op: 'modal', modes: { choose: 1, options: [[dr], [mi]] }, keepIf: ct, text: W }], l.slice(i + 3)) }); }
  const md = sub.find(x => x && x.op === 'modal');
  if (!md || !sub.every(x => x && (x.op === 'modal' || (x.op === 'reveal' && /^you may reveal it$/i.test(String(x.text || '').trim()))))) return null;
  const o = (md.modes && md.modes.options || []).map(x => [].concat(x));
  if (o.length !== 2 || !o[0][0] || o[0][0].op !== 'draw' || !o[1][0] || o[1][0].op !== 'mill') return null;
  const m = Object.assign({}, md, { keepIf: ct, text: W });
  delete m.rd;
  return Object.assign({}, a, { effects: l.slice(0, i + 1).concat([m], l.slice(i + 2)) });
}
/** T326: "Create two 1/1 white Warrior creature tokens. They gain first strike until end of turn." (Mardu Charm) with the
 *  keyword filed as the token's own ability ("first strike until end of turn"): the token as printed, then the grant to the
 *  tokens just made (read/grant_keyword.js lastRef), as the data files it elsewhere (Saheeli's Thopters). Modes too. */
function tokenGainSplit(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  let ch = false;
  const fix = l => { const out = [];
    for (const e of l) {
      if (e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options)) { const opts = e.modes.options.map(o => Array.isArray(o) ? fix(o) : o); if (opts.some((o, k) => o !== e.modes.options[k])) { out.push(Object.assign({}, e, { modes: Object.assign({}, e.modes, { options: opts }) })); continue; } }
      const m = e && e.op === 'create_token' && e.token && /^([a-z ]+?) until end of turn$/i.exec(String(e.token.abilities_text || '').trim());
      const kw = m && m[1].toLowerCase();
      if (m && /^(?:flying|first strike|double strike|haste|trample|vigilance|lifelink|deathtouch|menace|reach|indestructible|hexproof)$/.test(kw) && new RegExp('\\. they gain ' + kw + ' until end of turn\\.?$', 'i').test(String(e.text || '').trim())) {
        ch = true;
        out.push(Object.assign({}, e, { token: Object.assign({}, e.token, { abilities_text: null }) }));
        out.push({ op: 'grant_keyword', keyword: kw, duration: 'eot', text: 'They gain ' + kw + ' until end of turn.' });
        continue;
      }
      out.push(e);
    }
    return out.length === l.length && out.every((x, i) => x === l[i]) ? l : out; };
  const effects = fix(a.effects);
  return ch ? Object.assign({}, a, { effects }) : null;
}
function amongToHand(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  let hit = false;
  const effects = a.effects.map(e => {
    if (!e || e.op !== 'draw' || !e.n || e.n.kind !== 'count' || !e.n.of || !/\bamong them$/i.test(String(e.n.of.text || '').trim())) return e;
    if (!/^you may put any number of [a-z ]+ cards from among them into your hand\.?$/i.test(String(e.text || '').trim())) return e;
    hit = true; const x = Object.assign({}, e, { op: 'search_library' }); delete x.n; return x;
  });
  return hit ? Object.assign({}, a, { effects }) : null;
}
function payXCapped(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  let hit = false;
  const effects = a.effects.map(e => {
    if (!e || e.op === 'branch' || !e.n || e.n.kind !== 'x' || e.n.formula || !e.condition || e.sub) return e;
    const m = /^you may pay \{x\}\. if you do, [^.]+\. x can'?t be greater than ([^.]+)\.?$/i.exec(String(e.text || '').trim());
    const c = /^x can'?t be greater than ([^.]+?)\.?$/i.exec(String(e.condition.text || '').trim());
    if (!m || !c || m[1].trim().toLowerCase() !== c[1].trim().toLowerCase()) return e;
    let r = null; try { r = require('./read/amount').read({ kind: 'variable', formula: c[1].trim() }); } catch (_) { r = null; }
    if (!r || r.unread || r.what === 'special' || r.what === 'probe') return e;
    hit = true; const x = Object.assign({}, e); delete x.condition;
    return { op: 'branch', condition: { text: 'you may pay {X}. If you do' }, sub: [x], xCap: c[1].trim(), text: e.text };
  });
  return hit ? Object.assign({}, a, { effects }) : null;
}
function grantHeadCond(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  let hit = false;
  const effects = a.effects.map(e => {
    if (!e || e.op !== 'grant_ability' || !e.granted || e.granted.kind !== 'triggered' || !Array.isArray(e.sub) || !e.sub.length) return e;
    const head = s => String(s || '').toLowerCase().trim().replace(/^"|"$/g, '');
    const t = head(e.text), x = e.sub[0], c = x && x.condition && head(x.condition.text).replace(/[.,]$/, '');
    if (!c || !/^(?:whenever|when|at) /.test(c) || !t.startsWith(c + ',')) return e;
    hit = true; const x2 = Object.assign({}, x); delete x2.condition;
    return Object.assign({}, e, { sub: [x2].concat(e.sub.slice(1)) });
  });
  return hit ? Object.assign({}, a, { effects }) : null;
}
function hoistIfYouDont(abilities) {
  const fix = (list, whole) => {
    let out = null;
    (list || []).forEach((e, i) => {
      let x = e;
      if (e && e.sub) { const sub = fix(e.sub, whole); if (sub !== e.sub) x = Object.assign({}, e, { sub }); }
      const last = x && x.op === 'branch' && x.condition && x.sub && x.sub.length > 1 && x.sub[x.sub.length - 1];
      const own = last && last.op === 'branch' && last.condition && /^if you don'?t\b/i.test(String(last.condition.text || '').trim()) && String(last.text || last.condition.text || '').trim();
      if (own && new RegExp('\\.\\s+' + own.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(String(x.text || whole || ''))) {
        out = out || list.slice(0, i);
        out.push(Object.assign({}, x, { sub: x.sub.slice(0, -1) }), last); return;
      }
      if (out) out.push(x); else if (x !== e) { out = list.slice(0, i); out.push(x); }
    });
    return out || list;
  };
  return abilities.map(a => { if (!a || !a.effects) return a; const effects = fix(a.effects, a.text); return effects === a.effects ? a : Object.assign({}, a, { effects }); });
}

/**
 * T269: "Until end of turn / until your next turn, whenever <event>, <effect>" in a resolving ability (a spell, a loyalty or
 * activated ability, a trigger, a Saga chapter) filed as a grant_ability of a triggered ability (its effects in sub): the
 * ability makes a delayed triggered ability (603.7c), nothing is granted to a permanent. Refiled as a branch whose condition
 * is the delayed head with its duration (read/branch.js turn_when; effects.js turnWhen makes it), its effects the grant's own;
 * only where read/branch.js reads that head. New objects: the card data is shared by every build. Null: unchanged.
 */
// T326: "Whenever Human Torch attacks, you may pay {R}{G}{W}{U}. If you do, until end of turn, whenever he deals combat damage
// to an opponent, he deals that much damage to each other opponent.": the data keeps the delayed trigger's head inside the
// paid branch's condition. Split: the payment's branch ("you may pay … If you do"), holding the delayed trigger's
// ("Until end of turn, whenever …", read/branch.js turn_when), holding the effects.
function delayedInBranch(a) {
  if (!a || !Array.isArray(a.effects)) return null;
  let ch = false;
  const effects = a.effects.map(e => {
    if (!e || e.op !== 'branch' || !e.condition || !Array.isArray(e.sub) || !e.sub.length) return e;
    const m = /^(you may pay (?:\{[^}]+\})+\. if you do), (until (?:end of turn|your next turn), whenever [^,]+), [^,]+\.?$/i.exec(String(e.condition.text || '').trim());
    if (!m) return e;
    const inner = { text: m[2].charAt(0).toUpperCase() + m[2].slice(1) };
    let r = null; try { r = require('./read/branch').read(Object.assign({}, inner)); } catch (_) { r = null; }
    if (!r || r.k !== 'turn_when') return e;
    ch = true;
    return Object.assign({}, e, { condition: Object.assign({}, e.condition, { text: String(e.condition.text).slice(0, m[1].length) }), sub: [{ op: 'branch', condition: inner, sub: e.sub, text: String(e.condition.text).trim().slice(m[1].length + 2) }] });
  });
  return ch ? Object.assign({}, a, { effects }) : null;
}
function delayedGrant(a) {
  if (!a || !Array.isArray(a.effects) || !a.effects.some(e => e && e.op === 'grant_ability')) return null;
  const RB = require('./read/branch'), at = lc(a.text || '');
  let ch = false;
  const effects = a.effects.map(e => {
    if (!e || e.op !== 'grant_ability' || !e.granted || e.granted.kind !== 'triggered' || !Array.isArray(e.sub) || !e.sub.length) return e;
    const own = String(e.text || '').trim().replace(/\.$/, ''), m = /^whenever ([^,"]+), ([^"]+)$/i.exec(own);
    const i = m ? at.indexOf(lc(own)) : -1, dm = i > 0 ? /(?:^|[.:—]\s*|, )until (end of turn|your next turn), $/.exec(at.slice(0, i)) : null;
    if (!dm) return e;
    const cond = { text: 'Until ' + dm[1] + ', whenever ' + m[1] };
    let r = null; try { r = RB.read(Object.assign({}, cond)); } catch (_) { r = null; }
    if (!r || r.k !== 'turn_when') return e;
    ch = true;
    const head = lc('whenever ' + m[1]);
    // (an effect holding the head again as its condition, or the data's note on the event's creature "that attacks you or a
    // planeswalker you control" as its object's words: the head's, the effect is about the event's creature)
    const tail = (/^(?:a|an) (?:[a-z]+ )?creature (.+)$/.exec(lc(m[1])) || [])[1];
    const sub = e.sub.map(x => { if (!x) return x;
      if (x.condition && lc(x.condition.text).trim().replace(/[.,]$/, '') === head) x = Object.assign({}, x, { condition: null });
      const o = x.target && x.target.object;
      if (tail && o && o.text && lc(o.text).trim() === 'that ' + tail) { const no = Object.assign({}, o); delete no.text; x = Object.assign({}, x, { target: Object.assign({}, x.target, { object: no }) }); }
      return x; });
    return { op: 'branch', condition: cond, sub, text: own };
  });
  return ch ? Object.assign({}, a, { effects }) : null;
}
const BACK_INDICATOR = { 'Avacyn, the Purifier': ['R'], 'Ajani, Nacatl Avenger': ['R', 'W'], 'Seafaring Werewolf': ['G', 'U'], 'Moonrage Brute': ['R'],
  'Ephara, Ever-Sheltering': ['W', 'U'], 'Insidious Mist': ['U'], 'Incited Rabble': ['R'], 'Unholy Fiend': ['B'], 'Homicidal Brute': ['R'] };   // c5c34c (Archangel Avacyn, Suspicious Stowaway, Brutal Cathar, Invasion of Theros, Elusive Tormentor, Town Gossipmonger, Cloistered Youth, Civilized Scholar): see buildDef
// A card type the card data filed among the supertypes ("Enchantment" on an enchantment creature, "Kindred" on a kindred
// spell: 28 catalogue cards, Summon: Yojimbo, Nyxborn Hydra, Bitterblossom) is a card type all the same: without it the
// permanent is no enchantment for Historian's Boon, constellation or Sythis. Moved to the card types once, as the
// definition is built, so every reader of face.types sees it.
function cardTypesFromSupertypes(ir) {
  for (const f of (ir && ir.faces) || []) {
    const t = f && f.types; if (!t || !Array.isArray(t.super)) continue;
    const moved = t.super.filter(x => CARD_TYPES.includes(lc(x)));
    if (!moved.length) continue;
    const have = new Set((t.card || []).map(lc));
    t.card = moved.filter(x => !have.has(lc(x))).concat(t.card || []);
    t.super = t.super.filter(x => !CARD_TYPES.includes(lc(x)));
  }
}
function buildDef(entry) {
  const ir = entry.ir || null, row = entry.row || {};
  cardTypesFromSupertypes(ir);
  require('./read/trigger_split').split(ir);   // (house playtest A14: "Whenever A, or B, or C, …" filed as A with B and C in its condition)
  const face = ir && ir.faces && ir.faces[0];
  const def = {
    name: entry.name, oracleId: row.oracle_id || null, qty: entry.qty || 1, ir, noIR: !face, isToken: false, layout: (ir && ir.layout) || row.layout || 'normal',
    roles: new Set((ir && ir.roles) || []), axes: new Set(((ir && ir.provides) || []).map(p => p.axis)),
    wincon: ir && ir.wincon, text: row.oracle_text || ((face && face.abilities) || []).map(x => x.text || '').join('\n'),
  };
  // trip3 (meld, 701.42): the melded card this one names (lib/sim-snapshot.js entry.meld), built when the pair melds (Game#meld)
  if (entry.meld && entry.meld.ir) Object.defineProperty(def, 'meldEntry', { value: entry.meld, enumerable: false, configurable: true, writable: true });
  // c5 (Garth One-Eye): the cards its ability names, carried by the snapshot (lib/sim-snapshot.js entry.named), built as they are copied
  if (entry.named && entry.named.length) Object.defineProperty(def, 'namedEntries', { value: entry.named, enumerable: false, configurable: true, writable: true });
  // A face's own printed text, from the catalog's faces_json (a double-faced card's row has no oracle_text of its own).
  if (!row.oracle_text && face) { const cf = catalogFace(row, face, entry); if (cf && cf.oracle_text) def.faceText = cf.oracle_text; }
  let tl;
  if (face) {
    tl = { types: new Set((face.types.card || []).map(lc)), supertypes: new Set((face.types.super || []).map(lc)), subtypes: face.types.sub || [] };
    def.cost = parseCost(face.mana_cost);
    def.noCost = !face.mana_cost && !tl.types.has('land');
    // A multi-faced card's power, toughness and loyalty live on its faces, not on the card row; when the
    // extraction left them off a face, read them from the catalog's faces (faces_json carries per-face
    // stats since scripts/backfill-face-stats.js). The row's own columns serve a single-faced card.
    let pt = face.pt;
    const cf = catalogFace(row, face, entry);
    // D4f (Venat, Heart of Hydaelyn: the extraction's 2/3 against the printed 3/3): a number printed on the catalog's face, or the
    // single-faced row's, is the card's; the extraction's stands for "*" and the like
    { const num = v => v != null && /^-?\d+$/.test(String(v)); const src = cf && num(cf.power) && num(cf.toughness) ? cf : !row.faces_json && !entry.isBack && num(row.power) && num(row.toughness) ? row : null;
      if (pt && src && tl.types.has('creature') && (String(pt.power) !== String(src.power) || String(pt.toughness) !== String(src.toughness))) pt = { power: String(src.power), toughness: String(src.toughness) }; }
    if (!pt && tl.types.has('creature') && cf && cf.power != null && cf.toughness != null) pt = { power: cf.power, toughness: cf.toughness };
    if (!pt && tl.types.has('creature') && !row.faces_json && row.power != null && row.toughness != null && !entry.isBack) pt = { power: row.power, toughness: row.toughness };
    // Last resort, for a catalog not yet backfilled: the hand-kept list. Recorded, so it shows when used.
    if (!pt && tl.types.has('creature') && FACE_PT[face.face_name || entry.name]) { const v = FACE_PT[face.face_name || entry.name]; pt = { power: v[0], toughness: v[1] }; def.ptFallback = true; }
    // Still unknown: say so rather than let a 0/0 die on arrival.
    def.ptUnknown = !pt && tl.types.has('creature');
    def.basePower = pt ? num(pt.power) : null;
    def.baseToughness = pt ? num(pt.toughness) : null;
    def.hasPT = !!pt;
    // trip3 (Grist, the Hunger Tide): "As long as Grist isn't on the battlefield, it's a 1/1 Insect creature in addition to its other
    // types.": its printed size off the battlefield (filter.js offBfCreature makes it a creature and an Insect there; hasPT stays false,
    // so on the battlefield it is only the planeswalker)
    if (!pt) { const ob = /\bas long as [^,.]+ isn'?t on the battlefield, it'?s an? (\d+)\/(\d+) [a-z]+ creature in addition to its other types\b/i.exec(def.text || ''); if (ob) { def.basePower = +ob[1]; def.baseToughness = +ob[2]; } }
    def.colors = face.colors || [];
    def.keywords = new Map((face.keywords || []).map(k => [lc(k.name), k.param == null ? null : String(k.param)]));
    // A keyword the extraction took from a choice the card offers ("gains your choice of flying, vigilance, or lifelink":
    // Steel Seraph) is not the card's own: dropped when every mention of it in the printed text is inside such a choice.
    if (row.oracle_text) {
      const own = String(row.oracle_text).replace(/\([^)]*\)/g, ' ');
      for (const k of [...def.keywords.keys()]) {
        if (def.keywords.get(k) != null) continue;
        const re = new RegExp('\\b' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), hits = [...own.matchAll(re)];
        if (hits.length && hits.every(h => /\bchoice of\b[^.\n]*$/i.test(own.slice(0, h.index)))) def.keywords.delete(k);
      }
    }
    require('./read/keyword').dropTierNames(def, row.oracle_text);   // P1b: a tiered card's mode names (Thunder, Fira, Cure) filed by the data as keywords are not keywords
    def.abilities = thisWayFight(spellDiesThisTurn(require('./read/branch').joinWhenYouDo(hoistIfYouDont(nextGainsRefile(tapOrActSplit(kwEchoDrop(lostManaCost(attachTriggerRefile(searchExileRefile(splitSpentRider(wordCmdRefile(ifTriggerJoin(face.abilities || [], row && row.oracle_text))))))))))), face), { name: def.name || (face && face.name) });   // (T326: Hans Eriksson: thisWayFight)   // (T326: Blessed Defiance: spellDiesThisTurn)   // (T342: nextGainsRefile)   // (T126: a "When you do" filed as its own trigger)
    { const RCTY = require('./read/change_type'); def.abilities = def.abilities.map(a => RCTY.lostAddition(a) || a); }
    // e3e415 (Thermal Blast, Grizzly Fate): an instant's / sorcery's "Threshold — <the same effect> instead if there are seven or more
    // cards in your graveyard." filed as an ability of its own: one spell ability, so the replacement follows the effect it replaces in
    // the same list (effects.js runList: a conditioned "instead" next replaces the one before it), never both
    if (tl && (tl.types.has('instant') || tl.types.has('sorcery'))) def.abilities = thresholdInsteadJoin(def.abilities);
    def.abilities = def.abilities.map(a => emblemWrap(a) || a).map(a => delayedGrant(a) || a).map(a => delayedInBranch(a) || a).map(a => grantHeadCond(a) || a).map(a => payXCapped(a) || a).map(a => theyReturnOwn(a) || a).map(a => topXExile(a) || a).map(a => distributeX(a) || a).map(a => unionLordScope(a) || a).map(a => amongToHand(a) || a).map(a => subOrKeyword(a) || a).map(a => lifeSetFiled(a) || a).map(a => removeThisWay(a) || a).map(a => tokenGainSplit(a) || a).map(a => lookKeepRefile(a) || a).map(a => manaDelayTail(a) || a).map(a => spellRedirectShield(a, !!(tl && (tl.types.has('instant') || tl.types.has('sorcery')))) || a);   // (T326: Mardu Charm: tokenGainSplit)   // (T326: Immard: removeThisWay)   // (T326: Shaman of Forgotten Ways: lifeSetFiled)   // (T326: Jacob Frye: subOrKeyword)   // (T326: Glacial Revelation: amongToHand)   // (T326: Cid, Timeless Artificer: unionLordScope)   // (T326: Quirion Beastcaller: distributeX)   // (T326: Umbilicus: theyReturnOwn)   // (T326: Shanna, Purifying Blade: payXCapped)   // (T326: Ral, Izzet Viceroy's emblem: grantHeadCond)   // (T326: Human Torch)   // (T269: a delayed trigger filed as a granted ability)   // (T202: an Equipment's / Aura's lost "is a <Sub> in addition to its other types")
    // e3e415 (Giant Mana Cake, Werewolf Lightning Mage: type line "Stickers"): a sticker sheet is no card of the deck and has no abilities
    // of its own (123.1, 103.2d): its text is the stickers it offers, each ability or power/toughness sticker working only once put on a
    // permanent, and no sticker is put in these games (read/attach.js, read/put_counter.js 'sticker'). So it has none (the stickers'
    // abilities kept apart in def.stickerAbilities, never run: sim-part-coin-die-test.js runs Squid Fire Knight's roll effect from there).
    if (tl.types.size === 1 && tl.types.has('stickers')) { def.stickerAbilities = def.abilities; def.abilities = []; def.keywords = new Map(); def.stickerSheet = true; }
    // e3e415 (Hall of Mirrors, Concession Stand, Ferris Wheel …: "Artifact — Attraction"): an Attraction card belongs in its owner's
    // Attraction deck, never the main deck (717.2), and no deck here brings an Attraction deck nor does any card put one onto the
    // battlefield (read/attraction.js), so it never plays and its "Visit —" abilities never run: it has none (kept apart in
    // def.attractionAbilities: sim-part-extra_combat-test.js runs Swinging Ship's additional combat from there).
    if ((tl.subtypes || []).some(x => lc(x) === 'attraction')) { def.attractionAbilities = def.abilities; def.abilities = []; def.keywords = new Map(); def.attractionCard = true; }
    // "Earthbend 4." as a spell's whole text arrives as a keyword with no effect.
    if (!def.abilities.length && def.keywords.has('earthbend') && /^\d+$/.test(def.keywords.get('earthbend') || ''))
      def.abilities = [{ kind: 'static', effects: [{ op: 'grant_ability', keyword: 'Earthbend', keyword_param: def.keywords.get('earthbend'), text: 'earthbend ' + def.keywords.get('earthbend') }], text: 'Earthbend ' + def.keywords.get('earthbend') + '.' }];
    def.restrictions = face.restrictions || [];
    // "All creatures able to block this creature do so." filed as a static of its own (Nath's Elite, Breaker of Armies, Treeshaker
    // Chimera) is the card's lure, as Elvish Bard's is filed (read/restriction.js selfLureStatic; Table#lures)
    { const RSL = require('./read/restriction'), lu = def.abilities.filter(a => RSL.selfLureStatic(a));
      if (lu.length) { def.abilities = def.abilities.filter(a => !lu.includes(a)); def.restrictions = def.restrictions.concat(lu.map(a => ({ kind: 'must_block', text: a.text }))); } }
    // c5c34c (The Wrath of Khan I): "At the beginning of the next combat this turn, gain control of that creature until end of turn. Untap
    // it. It gains haste until end of turn." filed as three effects, the first with the delay as its condition: one delayed trigger
    // (603.7), a branch on that condition holding all three (read/branch.js next_combat thisTurn; effects.js runList)
    for (const a of def.abilities) {
      if (!a || !Array.isArray(a.effects) || !/at the beginning of the next combat this turn, gain control of that creature until end of turn\. untap it\. it gains haste until end of turn\.$/i.test(String(a.text || '').trim())) continue;
      const i = a.effects.findIndex(e => e && e.op === 'gain_control' && e.condition && /^at the beginning of the next combat this turn$/i.test(String(e.condition.text || '').trim()));
      if (i < 0 || a.effects.length !== i + 3) continue;
      const sub = a.effects.slice(i).map((e, j) => (j ? e : Object.assign({}, e, { condition: undefined })));
      a.effects = a.effects.slice(0, i).concat([{ op: 'branch', condition: a.effects[i].condition, sub, text: 'At the beginning of the next combat this turn, gain control of that creature until end of turn. Untap it. It gains haste until end of turn.' }]);
    }
    // c5c34c (Aethertow): a triggered "Conspire" filed beside the keyword (copy it "when two untapped creatures were tapped to conspire"):
    // the keyword's own copy (Game#cast obj.conspired) is the one; the data's restatement dropped, or it copies with nothing tapped
    if (def.keywords.has('conspire')) def.abilities = def.abilities.filter(a => !(a && a.kind === 'triggered' && /^conspire$/i.test(String(a.text || '').trim()) && a.trigger && a.trigger.event === 'cast_spell'));
    // c5c34c (Bloodcrazed Hoplite: heroic): the data's trigger condition "spell targets this creature" repeats the subject's "that targets
    // this creature", which the cast reader reads (read/trigger_cast_spell.js): the copy dropped
    for (const a of def.abilities) { const tr = a && a.kind === 'triggered' && a.trigger; if (tr && tr.event === 'cast_spell' && tr.condition && /^spell targets this creature$/i.test(String(tr.condition.text || '').trim()) && tr.subject && /\bthat targets this creature\b/i.test(String(tr.subject.text || ''))) tr.condition = null; }
    // c5c34c (Dragon Hunter): "This creature can block Dragons as though it had reach." filed as a reach grant with a condition: a block
    // exception against attackers of that subtype (def.reachVs; Table#canBlock / #cantBlockWhy, pilot.js), the static dropped
    { const RV = /^this creature can block ([a-z]+?)s as though it had reach\.?$/i, rv = def.abilities.filter(a => a && a.kind === 'static' && RV.test(String(a.text || '').trim()));
      if (rv.length) { def.reachVs = RV.exec(String(rv[0].text).trim())[1].toLowerCase(); def.abilities = def.abilities.filter(a => !rv.includes(a)); } }
    // c5c34c (Leviathan): "This creature can't attack unless you sacrifice two Islands." (Table#payAttackTax: paid as attackers are declared)
    { const sm = /(?:^|\n)this creature can'?t attack unless you sacrifice (two|three|four) ([a-z]+)s\.?(?: \(|$|\n)/i.exec(String(def.text || '')); if (sm) def.selfAtkSac = { n: { two: 2, three: 3, four: 4 }[sm[1].toLowerCase()], sub: sm[2].toLowerCase() }; }
    // e3 (Exalted Dragon): "This creature can't attack unless you sacrifice a land." (table.js: any land of its controller's)
    if (/(?:^|\n)this creature can'?t attack unless you sacrifice a land\.?(?: \(|$|\n)/i.test(String(def.text || ''))) def.selfAtkSac = { n: 1, sub: 'land' };
    // e3e415 (Floodtide Serpent): "This creature can't attack unless you return an enchantment you control to its owner's hand.": the same cost, a return
    { const rm = /(?:^|\n)this creature can'?t attack unless you return an? (enchantment|artifact|creature|land) you control to its owner'?s hand\.?(?: \(|$|\n)/i.exec(String(def.text || '')); if (rm) def.selfAtkSac = { n: 1, sub: rm[1].toLowerCase(), type: true, act: 'return' }; }
    // e3e415 (Hollow Warrior): "This creature can't attack or block unless you tap an untapped creature you control not declared as an
    // attacking or blocking creature this combat.": the same cost, a tap, as attackers (Table#payAttackTax) or blockers (payBlockSelfTax) are declared
    if (/(?:^|\n)this creature can'?t attack or block unless you tap an untapped creature you control not declared as an attacking or blocking creature this combat\.?(?: \(|$|\n)/i.test(String(def.text || ''))) def.selfAtkSac = { n: 1, sub: 'creature', type: true, act: 'tap', blk: true };
    // e3e415 (Rock Jockey): "You can't play lands if this creature was cast this turn." (Game#landBanWhy: it, cast this turn, castLog)
    if ((face.restrictions || []).some(r => r && r.kind === 'players_cant' && /^you can'?t play lands if this creature was cast this turn\.?$/i.test(String(r.text || '').replace(new RegExp(String(def.name || '~').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), 'this creature').trim()))) def.noLandCastTurn = true;
    def.additional = (face.costs && face.costs.additional) || [];
    // e3 (Taste of Paradise): "As an additional cost to cast this spell, you may pay {1}{G} any number of times." (Game#castable repeatN)
    { const rp = def.additional.map(ac => ac && /^as an additional cost to cast this spell, you may pay ((?:\{[0-9wubrgc]\})+) any number of times\.?$/i.exec(String(ac.text || '').trim())).find(Boolean); if (rp) def.repeatPay = rp[1].toUpperCase(); }
    def.alternative = (face.costs && face.costs.alternative) || [];
    // online b11 (Asmoranomardicadaistinaculdacar: no mana cost; "As long as you've discarded a card this turn, you may pay {B/R} to cast
    // this spell"): a mana cost of its own while the condition holds (Game#castable / #spellCost condAlt), commander tax still owed
    if (def.noCost) { const ca = def.alternative.find(x => x && x.name === 'other' && /^(?:\{[0-9wubrgcs\/p]+\})+$/i.test(String(x.cost || '').trim()) && x.condition && /^as long as /i.test(String(x.condition.text || '').trim()));
      if (ca) def.condAlt = { cost: String(ca.cost).trim(), cond: 'If ' + String(ca.condition.text).trim().replace(/^as long as /i, '') }; }
    // c5 (Champion of the Path): "As an additional cost to cast this spell, behold a(n) <Sub> and exile it." also filed as a static
    // (exile): the additional cost's copy, dropped (added as the additional cost, Game#castable ard.pay 'behold', if the data has none)
    { const BR = /^as an additional cost to cast this spell, behold an? [a-z]+(?: and exile it)?\.?$/i, bs = def.abilities.filter(a => a && a.kind === 'static' && BR.test(String(a.text || '').trim()));
      if (bs.length) { if (!def.additional.some(ac => ac && /\bbehold\b/i.test(String(ac.text || '')))) def.additional = def.additional.concat(bs.map(a => ({ kind: 'other', n: null, text: a.text }))); def.abilities = def.abilities.filter(a => !bs.includes(a)); } }
    // (a936 game 32: Selesnya Sanctuary's and Azorius Chancery's "When this land enters, return a land you control to its owner's hand.",
    // doubled, the second fizzling once the first had returned the land both picked): a karoo line whose bounce the data gives no words
    // of its own is that bounce's words (effects.js ownBounce: no target, chosen as it resolves)
    for (const a of def.abilities) { const m = a && a.kind === 'triggered' && (a.effects || []).length === 1 && a.effects[0] && a.effects[0].op === 'bounce' && !String(a.effects[0].text || '').trim()
      && /^when (?:this (?:land|creature|permanent)|~) enters(?: the battlefield)?, (return (?:a|an|another) [a-z ]+? you control to its owner'?s hand)\.?$/i.exec(String(a.text || '').trim());
      if (m) a.effects[0] = Object.assign({}, a.effects[0], { text: m[1] }); }
    // e3 (Torrent of Lava): "As long as ~ is on the stack, each creature has "{T}: Prevent the next 1 damage that would be dealt to this
    // creature by ~ this turn."": each creature's controller may tap it while the spell waits (def.stackShield; effects.js damage asks
    // them as it resolves, the shields made before its damage, which is the same as activating in response)
    { const nm = String(def.name || ''), esc = nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const SS = new RegExp('^as long as ' + esc.toLowerCase() + ' is on the stack, each creature has ["\u201c]\\{t\\}: prevent the next 1 damage that would be dealt to this creature by ' + esc.toLowerCase() + ' this turn\\.["\u201d]\\.?$');
      const ss = nm ? def.abilities.filter(a => a && a.kind === 'static' && SS.test(String(a.text || '').trim().toLowerCase())) : [];
      if (ss.length && !def.isPermanent) { def.abilities = def.abilities.filter(a => !ss.includes(a)); def.stackShield = 1; } }
    // e3 (Volrath's Curse): "That creature's controller may sacrifice a permanent of their choice for that player to ignore this effect until
    // end of turn.": an option of the enchanted creature's controller, not an effect (def.curseIgnore; Game#curseIgnoreStep makes the
    // choice, Game#continuous drops the Aura's restrictions that turn)
    { const CI = /^that creature'?s controller may sacrifice a permanent of their choice for that player to ignore this effect until end of turn\.?$/i;
      const ci = def.abilities.filter(a => a && a.kind === 'static' && CI.test(String(a.text || '').trim()));
      if (ci.length && def.abilities.some(a => a && a.kind === 'static' && /^enchanted creature can'?t\b/i.test(String(a.text || '').trim()))) { def.abilities = def.abilities.filter(a => !ci.includes(a)); def.curseIgnore = true; } }
    // e3e415 (Minion Missile): the additional cost "As an additional cost to cast this spell, sacrifice a creature or discard a card." also
    // filed as a static whose one effect is a branch on those same words: the cost's copy, dropped (Game#castable pays def.additional)
    { const T0 = x => String(x || '').trim().toLowerCase(), adds = def.additional.map(ac => ac && T0(ac.text)).filter(x => /^as an additional cost to cast this spell, /.test(x));
      const dup = def.abilities.filter(a => a && a.kind === 'static' && adds.includes(T0(a.text)) && (a.effects || []).length === 1 && a.effects[0].op === 'branch' && T0(a.effects[0].condition && a.effects[0].condition.text) === T0(a.text));
      if (dup.length) def.abilities = def.abilities.filter(a => !dup.includes(a)); }
    // e2 (Asinine Antics): "You may cast this spell as though it had flash if you pay {2} more to cast it" filed only as a restriction
    // (Rout's data also files it as an alternative cost): the same line read as Rout's (read/cost.js flash_more)
    { const FM = /^you may cast this spell as though it had flash if you pay (?:\{[^}]+\})+ more to cast it\.?$/i, fr = (def.restrictions || []).find(r => r && FM.test(String(r.text || '').trim()));
      if (fr && !def.alternative.some(a => a && FM.test(String(a.text || '').trim()))) def.alternative = def.alternative.concat([{ name: 'other', text: fr.text }]); }
    // T326 (Mystical Tether): the same line filed as a static with a lone cost_increase: Rout's reading (read/cost.js flash_more), the
    // static dropped (it is no cost increase of other spells)
    { const FM = /^you may cast this spell as though it had flash if you pay (?:\{[^}]+\})+ more to cast it\.?$/i;
      const st = def.abilities.filter(a => a && a.kind === 'static' && FM.test(String(a.text || '').trim()) && (a.effects || []).length === 1 && a.effects[0].op === 'cost_increase');
      if (st.length) { def.abilities = def.abilities.filter(a => !st.includes(a)); if (!def.alternative.some(a => a && FM.test(String(a.text || '').trim()))) def.alternative = def.alternative.concat([{ name: 'other', text: st[0].text }]); } }
    def.loyalty = face.loyalty != null ? face.loyalty : cf && cf.loyalty != null ? cf.loyalty : (!row.faces_json && !entry.isBack ? row.loyalty : null);
    def.defense = cf && cf.defense != null ? cf.defense : null;
    def.otherFaces = ir.faces.slice(1).filter(f => f && f.types && !(f.types.card || []).every(t => lc(t) === 'card'));
  } else {
    tl = parseTypeLine(row.type_line);
    def.cost = parseCost(row.mana_cost);
    def.basePower = num(row.power); def.baseToughness = num(row.toughness);
    def.hasPT = row.power != null;
    def.colors = (row.color_identity_json || []);
    def.keywords = new Map((row.keywords_json || []).map(k => [lc(k), null]));
    def.abilities = []; def.restrictions = []; def.additional = []; def.alternative = []; def.otherFaces = [];
  }
  Object.assign(def, tl);
  finishDef(def);
  // The other face of a transforming or modal double-faced card, as a def of its own.
  // Reminder text does not count: "(You may cast this card from your graveyard for its flashback cost…)" is flashback, with its own cost and exile.
  // T57: read/cost.js castSelf reads the whole line (a condition, a cost in addition or instead, "using its … ability"): a tail
  // it cannot run leaves the card not castable from there (was: castable for its mana cost whatever the line said).
  { const cs = require('./read/cost').castSelf(def); def.castSelfFrom = cs && cs.zones && !cs.extra && !cs.via ? cs.zones : null; if (cs && cs.via) def.castSelfVia = cs.via; def.castSelfCond = cs && cs.cond ? cs.cond : null; def.castSelfMore = (cs && cs.more) || undefined;
    if (cs && cs.extra) def.castSelfExtra = cs.extra; if (cs && cs.instead) def.castSelfMana = cs.instead; if (cs && cs.gyExile) def.castSelfGyExile = true; }   // (set only when there is one: every other card's reading stays as it was)   // T108: "by <costs> in addition to …": castable mode 'gyextra' only
  def.backDef = null;
  const TWO_HALVES = def.layout === 'split' || def.layout === 'adventure';   // either half may be cast: split cards, Rooms, adventures
  if (face && def.otherFaces.length && (def.layout === 'transform' || def.layout === 'modal_dfc' || TWO_HALVES) && !entry.isBack) {
    const back = buildDef({ name: TWO_HALVES ? (def.otherFaces[0].face_name || String(entry.name).split(' // ')[1] || entry.name + ' (other half)') : (def.otherFaces[0].face_name || String(entry.name).split(' // ')[1] || entry.name + ' (back face)'), qty: 1, row: { faces_json: row.faces_json }, faceIndex: 1, isBack: true, ir: { layout: 'normal', faces: [def.otherFaces[0]], roles: [], provides: [] } });
    back.isBack = true; back.frontName = entry.name; back.layout = def.layout;
    // A transforming card's back face has no mana cost; its mana value is the front face's (712.8e), on the stack
    // (cast transformed: disturb) and on the battlefield alike.
    if (def.layout === 'transform') back.mv = def.mv;
    // the back face's printed power and toughness are the card row's (the card data's own figure is not always the printed one)
    { const f2 = Array.isArray(row.faces_json) ? row.faces_json[1] : null; if (def.layout === 'transform' && (back.hasPT || (back.subLc || []).includes('vehicle')) && f2 &&/^-?\d+$/.test(String(f2.power)) && /^-?\d+$/.test(String(f2.toughness))) { if (!back.hasPT) back.hasPT = true; back.basePower = +f2.power; back.baseToughness = +f2.toughness; } }   // (c5c34c: a Vehicle back face the card data gave no P/T, Arcee, Acrobatic Coupe: the row's)
    if (back.rdKw && (back.keywords.has('convert') || back.keywords.has('living metal'))) { delete back.rdKw.convert; delete back.rdKw['living metal']; }   // c5c34c: read again now that the face is whole (layout, P/T)
    def.backDef = back;
    if (def.layout === 'transform') def.identity = Array.isArray(row.color_identity_json) ? row.color_identity_json : null;   // P47: read/keyword.js transform (a back face's colour indicator)
    // e2 (Westvale Abbey // Ormendahl): the card data has no colour indicator (204). When neither face has a coloured mana symbol
    // and the front face has none of its own (a land, or a face with a mana cost), every colour of the identity is the back
    // face's indicator: the back face is exactly those colours (903.4)
    if (def.layout === 'transform' && Array.isArray(def.identity) && def.identity.length && !(back.colors || []).length && !(def.colors || []).length && (def.types.has('land') || (def.cost && def.cost.raw))) {
      const sym = new Set(); for (const m of String((def.text || '') + ' ' + (back.text || '') + ' ' + ((def.cost && def.cost.raw) || '')).matchAll(/\{([^}]+)\}/g)) for (const c of m[1].toUpperCase().split('/')) sym.add(c);
      if (!def.identity.some(c => sym.has(c))) back.colors = ['W', 'U', 'B', 'R', 'G'].filter(c => def.identity.includes(c));
    }
    // c5c34c: a back face's colour indicator the card data lacks (204), where the identity alone can't tell it (the back face may
    // share the front's colours): the printed indicator, by back-face name (read/keyword.js transform then finds no colour lost)
    if (def.layout === 'transform' && BACK_INDICATOR[back.name]) back.colors = BACK_INDICATOR[back.name].slice();
    // A Room: two doors on one permanent. With both unlocked it has the abilities of both halves.
    if (def.layout === 'split' && def.otherFaces[0].types && (def.otherFaces[0].types.sub || []).includes('Room') && (face.types.sub || []).includes('Room')) {
      const both = buildDef({ name: entry.name, qty: 1, row: { faces_json: row.faces_json }, faceIndex: 1, isBack: true, ir: { layout: 'normal', faces: [Object.assign({}, face, { abilities: (face.abilities || []).concat(def.otherFaces[0].abilities || []) })], roles: (ir && ir.roles) || [], provides: [] } });
      both.isBack = true; both.frontName = entry.name; def.bothDef = back.bothDef = both; def.isRoom = back.isRoom = true;
    }
  }
  // A "prepare" card: a creature carrying a spell it can cast a copy of while it is prepared.
  def.prepDef = null;
  // 710: a flip card's other half: its own name, text, types and size; colour and mana cost are the card's (710.1c).
  if (face && def.otherFaces.length && def.layout === 'flip' && !entry.isBack) {
    const fl = buildDef({ name: def.otherFaces[0].face_name || String(entry.name).split(' // ')[1] || entry.name + ' (flipped)', qty: 1, row: { faces_json: row.faces_json }, faceIndex: 1, isBack: true, ir: { layout: 'normal', faces: [def.otherFaces[0]], roles: [], provides: [] } });
    fl.isFlip = true; fl.frontName = entry.name; fl.layout = 'flip'; fl.mv = def.mv; fl.colors = def.colors; fl.cost = def.cost; fl.backDef = null;
    // its printed power and toughness: the card data's second face (Scryfall), which the extraction does not always carry
    { let fs = row.faces_json; if (typeof fs === 'string') { try { fs = JSON.parse(fs); } catch (_) { fs = null; } }
      const f2 = Array.isArray(fs) ? fs[1] : null;
      if (f2 && /^-?\d+$/.test(String(f2.power)) && /^-?\d+$/.test(String(f2.toughness))) { fl.basePower = +f2.power; fl.baseToughness = +f2.toughness; fl.hasPT = true; } }
    def.flipDef = fl;
  }
  if (face && def.otherFaces.length && def.layout === 'prepare' && !entry.isBack) {
    // e2: the card data may give the spell face no mana cost of its own (only the row's "{2}{B} // {B}"): the face's part of it
    // (before, the prepared copy had no cost and could never be cast: Adventurous Eater, Pigment Wrangler)
    let pfs = row.faces_json; if (typeof pfs === 'string') { try { pfs = JSON.parse(pfs); } catch (_) { pfs = null; } }
    if (Array.isArray(pfs) && pfs[1] && !pfs[1].mana_cost && / \/\/ /.test(String(row.mana_cost || ''))) { const mc = String(row.mana_cost).split(' // ')[1]; if (mc) pfs = [pfs[0], Object.assign({}, pfs[1], { mana_cost: mc })].concat(pfs.slice(2)); }
    def.prepDef = buildDef({ name: String(entry.name).split(' // ')[1] || entry.name + ' (spell)', qty: 1, row: { faces_json: pfs || row.faces_json }, faceIndex: 1, isBack: true, ir: { layout: 'normal', faces: [def.otherFaces[0]], roles: [], provides: [] } });
    def.entersPrepared = /enters prepared/i.test(def.text || '');
    def.replacements = def.replacements.filter(r => !/enters prepared/i.test(r.a.text || ''));
  }
  // T326 (Ruinous Waterbending): "If this spell's additional cost was paid, whenever a creature dies this turn, you gain 1 life." the
  // data files the delayed trigger's head inside the step's words ("whenever a creature dies this turn, you gain 1 life"): the head
  // becomes the step's condition (read/branch.js turn_when; effects.js turnWhen makes the delayed trigger, 603.7c)
  { const W = /^(whenever (?:a|an|another) [a-z ]+? this turn), (.+)$/i;
    const fix = es => { for (let i = 0; i < (es || []).length; i++) { const e = es[i]; if (!e) continue;
      for (const k of ['sub', 'then', 'else']) if (Array.isArray(e[k])) fix(e[k]);
      const m = !e.condition && !['branch', 'modal', 'grant_ability', 'repeat_for_each'].includes(e.op) && !(e.sub || []).length && W.exec(String(e.text || '').trim());   // (a grant of a turn trigger reads its own head: read/grant_ability.js turn_trigger)
      if (m && require('./read/branch').read({ text: m[1] }).k === 'turn_when') es[i] = Object.assign({}, e, { condition: { text: m[1].charAt(0).toUpperCase() + m[1].slice(1) }, text: m[2].charAt(0).toUpperCase() + m[2].slice(1) }); } };
    for (const a of def.abilities || []) if (a && a.kind !== 'triggered' && Array.isArray(a.effects) && /\bwhenever (?:a|an|another) [a-z ]+? this turn, /i.test(String(a.text || ''))) fix(a.effects); }
  // T326 (Mage Hunters' Onslaught): an instant's or sorcery's "Whenever a creature blocks this turn, its controller loses 1 life." filed as
  // a standing trigger of the card: the spell's own delayed trigger (603.7c), refiled into its effects as Noxious Assault's is (a branch
  // under the head: read/branch.js turn_when, effects.js turnWhen)
  if (def.types && (def.types.has('instant') || def.types.has('sorcery'))) for (const r of (def.triggers || []).slice()) {
    const a = r && r.a, tx = String((a && a.text) || '').trim(), m = /^(Whenever (?:a|an|another) [a-z ]+? (?:blocks|becomes blocked) this turn), (.+)$/i.exec(tx);   // (block heads only: Surge to Victory's "deals combat damage … this turn" keeps its own reading)
    if (!m || !Array.isArray(a.effects) || !a.effects.length || a.effects.some(x => !x || x.condition) || require('./read/branch').read({ text: m[1] }).k !== 'turn_when') continue;
    const sr = (def.statics || []).find(x => x && x.a && Array.isArray(x.a.effects) && x.a.effects.length);
    if (!sr) continue;
    const oa = sr.a, na = Object.assign({}, oa, { effects: oa.effects.concat([{ op: 'branch', condition: { text: m[1] }, sub: a.effects.slice(), text: tx }]) });   // (new objects: the card data is shared)
    def.statics[def.statics.indexOf(sr)] = Object.assign({}, sr, { a: na });
    if (Array.isArray(def.abilities)) { const i = def.abilities.indexOf(oa); if (i >= 0) def.abilities[i] = na; def.abilities = def.abilities.filter(x => x !== a); }
    def.triggers = def.triggers.filter(x => x !== r);
  }
  // T326 (The Cloning of Shredder): a Saga's reminder "(As this Saga enters and after your draw step, add a lore counter. Sacrifice
  // after III.)" filed as a chapter ability of its own: the Saga's rules (714.3, 714.4: Game#_lore and the state-based check), not an ability
  if (def.subLc && def.subLc.includes('saga')) { const rem = a => !!a && a.trigger && a.trigger.event === 'saga_chapter' && /^\(as this saga enters and after your draw step, add a lore counter\. sacrifice after [ivx]+\.\)$/i.test(String(a.text || '').trim());
    if ((def.triggers || []).some(r => rem(r && r.a))) { def.triggers = def.triggers.filter(r => !rem(r && r.a)); if (Array.isArray(def.abilities)) def.abilities = def.abilities.filter(a => !rem(a)); } }
  // T259: a Saga's chapter "II, III — Whenever a creature you control enters this turn, <effect>" (Thunder of Unity) filed as a
  // standing trigger of that event with the condition "during chapters II and III": the chapter ability (714.2) makes a
  // delayed trigger for the rest of the turn (603.7c; read/branch.js turn_when, effects.js turnWhen). Refiled as the chapter
  // ability, its one effect carrying the delayed trigger's head as its condition.
  if (def.subLc && def.subLc.includes('saga')) for (const r of def.triggers || []) {
    const a = r && r.a, t = a && a.trigger;
    if (!t || t.event === 'saga_chapter' || !Array.isArray(a.effects) || a.effects.length !== 1 || !a.effects[0] || a.effects[0].condition) continue;
    const m = /^\s*((?:[IVX]+)(?:\s*,\s*[IVX]+)*)\s*—\s*(?:[^—.,]{1,40}\s—\s)?(Whenever [^,.]+? this turn), /.exec(String(a.text || ''));
    if (!m || !/^during chapters? /i.test(String((t.condition && t.condition.text) || ''))) continue;
    const na = Object.assign({}, a, { trigger: { event: 'saga_chapter', subject: { or_self: true }, controller_scope: 'you', condition: { text: m[1] } }, effects: [Object.assign({}, a.effects[0], { condition: { text: m[2] } })] });   // (new objects: the card data is shared by every build)
    if (Array.isArray(def.abilities) && def.abilities.includes(a)) def.abilities[def.abilities.indexOf(a)] = na;
    def.triggers[def.triggers.indexOf(r)] = Object.assign({}, r, { a: na });
  }
  // T259: "{T}: Add {C}{C}. When you next cast a spell with {X} in its mana cost this turn, you draw a card and …" (Brass
  // Infiniscope) filed as a mana ability and a standing cast trigger: the second sentence is the mana ability's own (605.1a), a
  // delayed trigger it makes as it resolves (603.7c). Its effects go back into that mana ability, under the trigger's head as
  // their condition (read/branch.js turn_when; read/add_mana.js riders); the standing trigger is dropped.
  for (const r of (def.triggers || []).slice()) {
    const a = r && r.a, t = a && a.trigger, tx = String((a && a.text) || '').trim();
    const hm = /^(When you next cast [^,]+ this turn), /.exec(tx);
    if (!t || t.event !== 'cast_spell' || !hm || !Array.isArray(a.effects) || !a.effects.length || a.effects.some(x => !x || x.condition)) continue;
    const ma = (def.manaAbilities || []).find(m => m && m.a && String(def.text || '').split('\n').some(l => l.trim() === String(m.a.text || '').trim() + ' ' + tx));
    if (!ma) continue;
    const oa = ma.a, na = Object.assign({}, oa, { text: String(oa.text).trim() + ' ' + tx });   // (new objects: the card data is shared by every build)
    def.manaAbilities[def.manaAbilities.indexOf(ma)] = Object.assign({}, ma, { a: na }); if (Array.isArray(def.abilities) && def.abilities.includes(oa)) def.abilities[def.abilities.indexOf(oa)] = na;
    na.effects = (oa.effects || []).concat(a.effects.length === 1 ? [Object.assign({}, a.effects[0], { condition: { text: hm[1] } })]
      : [{ op: 'branch', condition: { text: hm[1] }, sub: a.effects.slice(), text: tx }]);   // (one delayed trigger, all its effects)
    def.triggers.splice(def.triggers.indexOf(r), 1);
    if (Array.isArray(def.abilities) && def.abilities.includes(a)) def.abilities.splice(def.abilities.indexOf(a), 1);
  }
  formDefs(def, entry);
  require('./read/roll_die').fromModal(def);  // T326: a d20 table the data filed as a modal is the roll (before every reader)
  castOptions(def, entry);
  // "When this artifact is put into a graveyard from the battlefield" (Panic Spellbomb, Spine of Ish Sah): the data files the
  // event's own words as the subject's text beside or_self + zone, which say it all; they are no filter on the object
  for (const r of def.triggers || []) {
    const t = r && r.a && r.a.trigger, sub = t && t.subject;
    if (t && t.event === 'put_into_graveyard' && sub && sub.or_self && sub.zone === 'battlefield' && /^put into a graveyard from the battlefield$/i.test(String(sub.text || '').trim())) {
      const { text, ...rest } = sub; r.a.trigger = Object.assign(Object.create(Object.getPrototypeOf(t)), t, { subject: rest });
    }
  }
  require('./read/amount').defineX(def);      // T85: "where X is …" written into a bare X (else it reads as X paid: 0)
  require('./read/keyword').manifestDreadEffects(def);   // P47: "Manifest dread." as the keyword's own effect (the data's spelled-out or missing steps)
  require('./read/keyword').soulbondStatics(def);   // K5: the soulbond pair's statics get the pair as their subject (before the readers)
  require('./read/keyword').actions(def);      // K3: bolster / support written onto their put_counter from the printed sentence (before the effect readers)
  require('./read/gy_whose').parse(def); require('./read/self_subject').parse(def); require('./read/those_attackers').parse(def); require('./read/group_all').parse(def);        // house playtest 23 Dec: whose graveyard a graveyard count means (n.gyOf)
  require('./read/filter').parse(def);          // P34: every target filter's free-text qualifiers, read once (f.rdq)
  require('./read/vote').parse(def);            // T344: "For each player who chose <opt>" branches of a choice round (e.rd chose_each)
  require('./read/branch').parse(def);          // P7: every condition's words, read once (cond.rd); a branch's "those creatures" (before the readers of its effects)
  require('./read/grant_keyword').parse(def);   // P1: every grant_keyword wording, read once (e.rd)
  require('./read/put_counter').parse(def);     // P3: every put_counter wording, read once (e.rd)
  require('./read/create_token').parse(def);    // P5: every create_token wording, read once (e.rd)
  require('./read/draw').parse(def);            // P4: every draw wording, read once (e.rd)
  require('./read/restriction').parse(def);     // P8: every restriction wording ("can't", "only"), read once (e.rd, def.rdr)
  require('./read/damage').parse(def);          // P6: every damage wording, read once (e.rd)
  // T163: an instant's or sorcery's "The next time a source of your choice would deal damage this turn, … instead" (Reflect
  // Damage) is filed as a replacement record, never run as the spell resolves: a turn shield (read/damage.js form 'shield') is
  // the spell's own effect
  if (!def.isPermanent && def.replacements) {
    const sh = def.replacements.filter(r => (r.a.effects || []).length && r.a.effects.every(e => e && e.op === 'damage' && e.rd && e.rd.form === 'shield' && e.rd.pv));
    if (sh.length) { def.replacements = def.replacements.filter(r => !sh.includes(r)); def.statics.push(...sh); }
  }
  require('./read/exile').parse(def);           // P10: every exile wording, read once (e.rd)
  require('./read/copy_spell').parse(def);      // whose spell a "copy target … spell" may copy (e.rd.whose); the rest is P21's
  require('./read/destroy').parse(def);         // P13: every destroy wording, read once (e.rd)
  require('./read/gain_life').parse(def);        // P14: every gain_life / lose_life / drain wording (who, how much, set, exchange, pay, replacements), read once (e.rd)
  require('./read/play_from_zone').parse(def);  // P15: what may be played or cast, from where, for how long (e.rd)
  require('./read/reveal').parse(def);         // P45: every reveal wording (what is revealed, whose, how many, until what, picks), read once (e.rd)
  require('./read/look_at').parse(def);        // P45: every look_at wording (the same table, seen only by the looker), read once (e.rd)
  require('./read/mill').parse(def);           // P46: every mill wording (who mills, how many, the looked-at rest, reveal-until), read once (e.rd)
  require('./read/scry').parse(def);           // P46: every scry wording (who, how many, may), read once (e.rd)
  require('./read/surveil').parse(def);        // P46: every surveil wording (read/scry.js's table), read once (e.rd)
  require('./read/search_library').parse(def); // P17: every search wording (whose library, what may be found, where it goes, reveal, shuffle), read once (e.rd)
  require('./read/sacrifice_forced').parse(def); // P16: who sacrifices what, when (e.rd); def.rdSac (can't be sacrificed)
  require('./read/discard').parse(def);         // P18: who discards what, who chooses, how many (e.rd)
  require('./read/bounce').parse(def);          // P20: every bounce wording (what returns to whose hand, from where, when), read once (e.rd)
  require('./read/tuck').parse(def);            // P20: every tuck wording (what goes into a library, where in it, in what order), read once (e.rd)
  require('./read/tap').parse(def);             // P20: every tap wording (what is tapped, frozen, optional), read once (e.rd)
  require('./read/untap').parse(def);           // P20: every untap wording (what is untapped; untap steps of other players: def.rdUntapSteps), read once (e.rd)
  require('./read/copy_spell').parse(def);      // P21: every copy wording (what is copied, how many, new targets, who copies), read once (e.rd)
  require('./read/counter_spell').parse(def);   // P21: every counter wording (what may be countered, unless, where the card goes), read once (e.rd)
  require('./read/reanimate').parse(def);       // P19: graveyard returns (reanimate + return_from_gy): which cards, from whose graveyard, where to, how (e.rd)
  // A trigger that brings its own card back from the graveyard works from there ("At the beginning of your upkeep, if this
  // card is the only creature card in your graveyard, you may return this card to the battlefield", Nether Spirit): the
  // reader says so (form 'self' from the graveyard); a trigger for the card dying or leaving is not one of these.
  for (const rec of def.triggers || []) {
    const a = rec.a, ev = a && a.trigger && a.trigger.event;
    // T326: recover (702.59a): the keyword's trigger works from the graveyard; effects.js recoverRun runs it whole (the data's own
    // effects for it, the reminder cut up, are that: rdBy) when read/keyword.js reads its cost
    if (ev && /^\s*recover\b/i.test(String(a.text || '')) && def.keywords && def.keywords.has('recover') && require('./read/keyword').kw(def, 'recover')) {
      rec.gy = true; def.hasGyTrigger = true;
      const mark = es => { for (const e of es || []) if (e && typeof e === 'object') { e.rdBy = 'keyword:recover'; mark(e.sub); mark(e.then); mark(e.else); } };
      mark(a.effects); continue;
    }
    if (rec.gy || !ev) continue;
    // P31j (D14): the trigger's own intervening "if this card is in your graveyard" (read/branch.js k 'self_in_gy': Master
    // of Death, Genesis, Pyre Zombie, Bridge from Below) says it works from the graveyard only, whatever its event or effect.
    const tc = a.trigger.condition;
    let k = null; try { k = tc && tc.text ? (require('./read/branch').read(tc) || {}).k : null; } catch (_) { k = null; }
    if (k === 'self_in_gy') { rec.gy = true; def.hasGyTrigger = true; continue; }
    if (k === 'bf_or_gy_ctl') { rec.gy = true; rec.gyBoth = true; def.hasGyTrigger = true; continue; }   // T326 (Quakebringer): the battlefield and the graveyard
    if (ev === 'mill' && !rec.keyword && require('./read/trigger_mill').read(rec).self) { rec.gy = true; def.hasGyTrigger = true; continue; }   // T229 (Gaea's Blessing)
    if (k === 'self_in_exile') { rec.ex = true; def.hasExTrigger = true; continue; }   // T178: "if this card is exiled" (Senu): it works from exile only
    if (ev === 'dies' || ev === 'ltb' || ev === 'to_graveyard' || ev === 'put_into_graveyard') continue;
    // T89: "exile this creature. Return this creature to the battlefield at the beginning of the next end step" (Saltskitter),
    // "sacrifice it, then return it": the ability moved the card itself first, so it triggers on the battlefield, not there.
    const effs = a.effects || [];
    const ri = effs.findIndex(e => (e.op === 'reanimate' || e.op === 'return_from_gy') && e.rd && e.rd.form === 'self' && e.rd.gy && e.rd.obj === 'self');
    const movedSelf = ri > 0 && effs.slice(0, ri).some(e => e && e.rd && ((e.op === 'exile' && e.rd.it === 'self') || (e.op === 'bounce' && e.rd.self) || ((e.op === 'sacrifice' || e.op === 'sacrifice_forced') && e.rd.form === 'self')));
    if (ri >= 0 && !movedSelf) { rec.gy = true; def.hasGyTrigger = true; }
    // T301: "you may cast this creature from your graveyard" (Sproutback Trudge; read/play_from_zone.js pool self_gy): from there
    else if (effs.some(e => e && e.op === 'play_from_zone' && e.rd && (e.rd.pool === 'self_gy' || (e.rd.form === 'gy_permit' && e.rd.self)))) { rec.gy = true; def.hasGyTrigger = true; }
  }
  require('./read/prevent_damage').parse(def);  // P22: every prevention / redirection wording (how much, to whom, from which sources, what follows), read once (e.rd, def.rdPrev)
  require('./read/regenerate').parse(def);      // P22: which permanent a regeneration shield goes on (e.rd)
  require('./read/modal').parse(def);           // P43: every modal effect: modes, how many, who chooses, when, costs (e.rd); after the readers that claim a modal (rdUnless, rdOnly)
  require('./read/replacement').parse(def);     // P22: every replacement ability (a.rdRep, def.rdReps: zone changes, draws, auto-regeneration)
  require('./read/remove_counter').parse(def);   // P26: what a "remove … counters" effect takes, from what (e.rd; after put_counter's moves and prevent_damage's riders)
  // P24: every granted ability (who gets it, for how long, what it is), read once (e.rd). Last: the quoted ability's own
  // effects are read again by the readers above, with the quoted words as their ability's text.
  cdaNoEffects(def);                            // e2 (Archpriest of Iona): a static size sentence the data gave no effect: its set_pt
  require('./read/change_type').parse(def);     // P23: every "becomes / is / loses" sentence about types, colours, abilities and base size (e.rd, def.rdShape)
  require('./read/choose').afterShape(def);   // T50: a choice change_type makes ('becomes the color of your choice'), read again now
  require('./read/set_pt').parse(def);          // P23: a card's own size (def.rdCda); the rest is read with its sentence by change_type
  require('./read/transform_flip').parse(def);  // P23: transform, convert, flip, face up / down, return transformed (e.rd)
  require('./read/grant_ability').parse(def);
  require('./read/cost').parse(def);            // P32: the card's additional / alternative cost lines and every cost_reduction / cost_increase (ac.rd, a.rd, e.rd)
  require('./read/keyword').parse(def);         // P38: the keywords printed on the card (def.rdKw: parameter, restriction, cost; unread)
  require('./read/branch').durations(def);     // P33b: "for as long as you control ~ / ~ remains tapped" on pump, grant_keyword, restriction (e.rdDur)
  require('./read/amount').parse(def);        // P35: every amount's words read once (n.rda)
  require('./read/amount').mark(def);         // P35: an amount no one can work out marks its effect unread (after every part reader, castOptions' and these)
  // a1 (mix190 g44, a game of 300 Scute Swarms stalled for half an hour: Brawn in a graveyard, "As long as this card is in your graveyard
  // and you control a Forest, creatures you control have trample", asked once for each creature at each look): a graveyard static whose
  // condition is only that and our board is the same for every creature it covers, so Game#_staticCond keeps it once per epoch (_boardOnly)
  for (const d of [def, def.backDef].filter(Boolean)) for (const rec of d.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
    const c = e && e.condition, t = c && String(c.text || '');
    if (c && c._boardOnly === undefined && /^as long as this card is in your graveyard and you control\b/i.test(t) && !/\b(?:it|its|it's|enchanted|equipped|that)\b/i.test(t)) c._boardOnly = true; }
  require('./read/optional').parse(def);      // P37: "you may" / "up to N" / "any number of": who decides and what it gates; last, after every part reader (e.rdMay, e.rd.may)
  // trip3: the card's data, kept for a text-changing effect (text-fx.js builds the card again from its words changed, 612)
  if (!entry.isBack && entry.faceIndex == null && entry.row && entry.ir) for (const d of [def, def.backDef, def.prepDef].filter(Boolean)) if (!ENTRY.has(d)) ENTRY.set(d, entry);
  return def;
}
const ENTRY = new WeakMap();
/** The card data a def was built from (a face: its card's), or null. */
// (house replay 20261232, mix11: Deadpool's text box exchange with Kinnan and Trait Doctoring on The World Tree found no entry: their
// def was a wrapper made with Object.create(def) over the card's own (a type or colour change kept on the def); the card under it counts)
const entryOf = d => { for (let x = d, i = 0; x && typeof x === 'object' && i < 6; x = Object.getPrototypeOf(x), i++) { const e = ENTRY.get(x) || (Object.prototype.hasOwnProperty.call(x, 'formBase') && x.formBase && ENTRY.get(x.formBase)); if (e) return e; } return null; };

const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const COLOUR_LETTER = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
/**
 * An optional cost read from a keyword's words (buyback, replicate, entwine): `{ mana, parts, text }` — `mana` the mana
 * part (parseCost), `parts` the rest: { kind: 'life'|'energy'|'sacrifice'|'discard'|'tap', n, what?, random? }. null when
 * any part is not read (the card stays flagged).
 */
function parseOptCost(raw, opts) {
  const xOk = !!(opts && opts.x);   // (T326: an X part, "Exile X cards …", "Discard X cards": only where the caller chooses X, kwCost's flashback)
  const text = String(raw || '').replace(/\s*\(.*$/, '').replace(/^[—–-]\s*/, '').replace(/\.$/, '').trim();
  if (!text) return null;
  const out = { mana: parseCost(''), parts: [], text };
  for (let p of text.split(/,\s*|\s+and\s+/)) {
    p = p.trim();
    let m;
    if ((m = /^((?:\{[^}]+\})+)$/.exec(p)) && !/\{E\}/i.test(p)) { const c = parseCost(m[1].toUpperCase()); if (c.x) return null; out.mana.generic += c.generic; out.mana.pips.push(...c.pips); continue; }
    if ((m = /^pay ((?:\{E\})+)$/i.exec(p))) { out.parts.push({ kind: 'energy', n: m[1].length / 3 }); continue; }
    if ((m = /^pay (\d+) life$/i.exec(p))) { out.parts.push({ kind: 'life', n: +m[1] }); continue; }
    if ((m = /^discard (a|an|one|two|three|four) cards?( at random)?$/i.exec(p))) { out.parts.push({ kind: 'discard', n: NUMW[lc(m[1])], random: !!m[2] }); continue; }
    // e3e415 (Putrid Raptor: "Morph—Discard a Zombie card"; Raven Guild Initiate: "Morph—Return a Bird you control to its owner's hand"):
    // a card of that creature type (Game#optPartsOk / #payOptParts p.sub)
    if ((m = /^discard (a|an|one) ([a-z]+) card$/i.exec(p)) && SUBTYPES_LC.has(lc(m[2]))) { out.parts.push({ kind: 'discard', n: 1, sub: lc(m[2]) }); continue; }
    if ((m = /^discard (a|an|one) (creature|artifact|land|enchantment|instant|sorcery) card$/i.exec(p))) { out.parts.push({ kind: 'discard', n: 1, type: lc(m[2]) }); continue; }   // e3e415 (Dralnu's Pet's kicker: a card of that type)
    if ((m = /^return (a|an|one) ([a-z]+) you control to its owner'?s hand$/i.exec(p)) && SUBTYPES_LC.has(lc(m[2])) && !/^(?:creature|artifact|land|permanent|enchantment|plains|island|swamp|mountain|forest)$/i.test(m[2])) { out.parts.push({ kind: 'return', n: 1, what: { sub: [m[2][0].toUpperCase() + lc(m[2]).slice(1)], controller: 'you' } }); continue; }
    // T326: "Sacrifice an artifact or creature" (Vayne's Treachery's kicker): one permanent of either type
    // e2 (Gift of Doom: "Morph—Sacrifice another creature."): one other than the permanent paying it (Game#optPartsOk / #payOptParts skip obj)
    if ((m = /^sacrifice another (artifact|creature|enchantment|land|permanent)$/i.exec(p))) { const w = lc(m[1]); out.parts.push({ kind: 'sacrifice', n: 1, what: w === 'permanent' ? { controller: 'you' } : { types: [w], controller: 'you' } }); continue; }
    // e3 (Goblin Barrage: "Kicker—Sacrifice an artifact or Goblin"): a card type or a subtype (filter.js orSubs)
    if ((m = /^sacrifice (a|an|one) (artifact|creature|enchantment|land) or ([a-z]+)$/i.exec(p)) && !/^(?:artifact|creature|enchantment|land|planeswalker|permanent|token)$/i.test(m[3])) { out.parts.push({ kind: 'sacrifice', n: 1, what: { types: [lc(m[2])], sub: [m[3][0].toUpperCase() + lc(m[3]).slice(1)], text: lc(m[2]) + ' or ' + lc(m[3]), controller: 'you' } }); continue; }
    if ((m = /^sacrifice (a|an|one) (artifact|creature|enchantment|land) or (artifact|creature|enchantment|land)$/i.exec(p))) { out.parts.push({ kind: 'sacrifice', n: 1, what: { types: [lc(m[2]), lc(m[3])], controller: 'you' } }); continue; }
    if ((m = /^sacrifice (a|an|one|two|three|four) (lands?|creatures?|artifacts?|plains|islands?|swamps?|mountains?|forests?)$/i.exec(p))) {
      const w = lc(m[2]).replace(/s$/, ''), basic = { plain: 'Plains', island: 'Island', swamp: 'Swamp', mountain: 'Mountain', forest: 'Forest' }[w];
      out.parts.push({ kind: 'sacrifice', n: NUMW[lc(m[1])], what: basic ? { sub: [basic], controller: 'you' } : { types: [w], controller: 'you' } }); continue;
    }
    // splice costs (702.47): "Return a blue creature you control to its owner's hand", "Exile four cards from your
    // graveyard", "An opponent gains 5 life", "Tap an untapped white creature you control"
    // (T326 Fathom Seer's morph: "Return two Islands you control to their owner's hand": a basic land type, "their owner's")
    if ((m = /^return (a|an|one|two|three) (?:(white|blue|black|red|green) )?(creature|artifact|land|permanent|plains|island|swamp|mountain|forest)s? you control to (?:its|their) owner'?s'? hands?$/i.exec(p))) {
      const BASIC = { plains: 'Plains', island: 'Island', swamp: 'Swamp', mountain: 'Mountain', forest: 'Forest' }, bw = BASIC[lc(m[3])];
      const what = bw ? { sub: [bw], controller: 'you' } : { types: [lc(m[3])], controller: 'you' }; if (m[2]) what.colors = [COLOUR_LETTER[lc(m[2])]];
      out.parts.push({ kind: 'return', n: NUMW[lc(m[1])], what }); continue;
    }
    // T326: "Exile a land you control" (Lunar Hatchling's escape): permanents of yours exiled as the cost
    if ((m = /^exile (a|an|one|two|three) (creature|artifact|land|enchantment|permanent)s? you control$/i.exec(p))) { const w = lc(m[2]); out.parts.push({ kind: 'exile_perm', n: NUMW[lc(m[1])], what: w === 'permanent' ? { controller: 'you' } : { types: [w], controller: 'you' } }); continue; }
    if ((m = /^exile (a|one|two|three|four|five|six) cards? from your graveyard$/i.exec(p))) { out.parts.push({ kind: 'exile_gy', n: NUMW[lc(m[1])] }); continue; }
    // T326 (Summons of Saruman: "Flashback—{3}{U}{R}, Exile X cards from your graveyard"): X chosen as it is cast (601.2b), paid with that many (Game#cast)
    if (xOk && /^exile x cards from your graveyard$/i.test(p)) { out.parts.push({ kind: 'exile_gy', n: 0, x: true }); continue; }
    // c5 (Flash of Insight: "Flashback—{1}{U}, Exile X blue cards from your graveyard"): X cards of that colour (Game#cast, #payOptParts)
    if (xOk && (m = /^exile x (white|blue|black|red|green) cards from your graveyard$/i.exec(p))) { out.parts.push({ kind: 'exile_gy', n: 0, x: true, colour: COLOUR_LETTER[lc(m[1])] }); continue; }
    // T326 (Light Up the Night: "Flashback—{3}{R}, Remove X loyalty counters from among planeswalkers you control"): X chosen as it is
    // cast (601.2b), that many loyalty counters taken from the caster's planeswalkers (Game#cast, #payOptParts)
    if (xOk && /^remove x loyalty counters from among planeswalkers you control$/i.test(p)) { out.parts.push({ kind: 'remove_loyalty', n: 0, x: true }); continue; }
    // T326 (Conflagrate: "Flashback—{R}{R}, Discard X cards"; Firecat Blitz: "Flashback—{R}{R}, Sacrifice X Mountains"): X chosen as it
    // is cast, that many paid (Game#cast)
    if (xOk && /^discard x cards$/i.test(p)) { out.parts.push({ kind: 'discard', n: 0, x: true }); continue; }
    if (xOk && (m = /^sacrifice x (plains|islands|swamps|mountains|forests|lands|creatures|artifacts)$/i.exec(p))) { const w = lc(m[1]).replace(/s$/, ''), basic = { plain: 'Plains', island: 'Island', swamp: 'Swamp', mountain: 'Mountain', forest: 'Forest' }[w]; out.parts.push({ kind: 'sacrifice', n: 0, x: true, what: basic ? { sub: [basic], controller: 'you' } : { types: [w], controller: 'you' } }); continue; }
    // T326 (Kindle the Inner Flame: "Flashback—{1}{R}, Behold three Elementals"): N different <type> permanents you control and
    // <type> cards in your hand chosen and revealed (701.66a); nothing moves (Game#optPartsOk / #payOptParts)
    if ((m = /^behold (a|an|one|two|three|four) ([a-z]+)$/i.exec(p))) { const k = NUMW[lc(m[1])], w = lc(m[2]), sub = k > 1 ? w.replace(/ves$/, 'f').replace(/s$/, '') : w; if (k > 1 && sub === w) return null; out.parts.push({ kind: 'behold', n: k, sub }); continue; }
    // T326 (Temur Charger, Dragon's Eye Savants: "Morph—Reveal a green card in your hand"): that many cards of the colour in the
    // hand shown; nothing moves (Game#optPartsOk / #payOptParts)
    if ((m = /^reveal (a|an|one|two|three) (white|blue|black|red|green) cards? (?:in|from) your hand$/i.exec(p))) { out.parts.push({ kind: 'reveal', n: NUMW[lc(m[1])], what: { colors: [COLOUR_LETTER[lc(m[2])]] } }); continue; }
    if ((m = /^an opponent gains (\d+) life$/i.exec(p))) { out.parts.push({ kind: 'opp_life', n: +m[1] }); continue; }
    if ((m = /^tap (an|one|two|three|four|five) untapped (white|blue|black|red|green) creatures? you control$/i.exec(p))) { m = [m[0], m[2], m[1]]; out.parts.push({ kind: 'tap', n: NUMW[lc(m[2])], what: { types: ['creature'], colors: [COLOUR_LETTER[lc(m[1])]], controller: 'you' } }); continue; }
    if ((m = /^tap (an|one|two|three|four|five) untapped ([A-Za-z]+) you control$/i.exec(p))) {   // (T213: "Tap three untapped creatures you control", Group Project)
      const k = NUMW[lc(m[1])], w = k > 1 ? m[2].replace(/(?:ves)$/i, 'f').replace(/s$/i, '') : m[2];
      if (k > 1 && w === m[2]) return null;   // (a count of more than one names a plural)
      out.parts.push({ kind: 'tap', n: k, what: /^(creature|artifact|land)$/i.test(w) ? { types: [lc(w)], controller: 'you' } : { sub: [w[0].toUpperCase() + w.slice(1).toLowerCase()], controller: 'you' } }); continue;
    }
    return null;
  }
  return out;
}
/** The words after a keyword ("Buyback {3}", "Buyback—Sacrifice three Islands.") from the parameter or the printed line. */
function kwCostText(def, kw) {
  const p = def.keywords.get(kw);
  if (p && String(p).trim()) return String(p);
  const ac = (def.additional || []).find(x => new RegExp('^' + kw + '\\b', 'i').test(String(x.text || '').trim()));
  if (ac) { const m = new RegExp('^' + kw + '(?:\\s*[—–-]\\s*|\\s+)([^(]+)', 'i').exec(String(ac.text).trim()); if (m) return m[1].trim(); }
  const own = String(def.faceText || def.text || '');
  const m = new RegExp('(?:^|\\n|,\\s*)' + kw + '(?:\\s*[—–-]\\s*|\\s+)([^\\n(]+)', 'i').exec(own);
  return m ? m[1].replace(/,\s*[a-z-]+ (?:\{|—).*$/i, '').trim() : null;
}
/**
 * Optional costs and other ways to cast that the kernel runs itself (K2):
 * - `def.opt.buyback|replicate|entwine` = parseOptCost (null: unread → flagged by Game#audit). The IR's own lines for
 *   them (an additional cost "Buyback {3} (optional additional cost)", a replacement or branch "if the buyback cost was
 *   paid") are taken out: Game#castable / #cast / #_resolveSpell pay and apply them.
 * - `def.fuseDef` (702.102): both halves of a split card as one spell (cast from hand): the costs added, mana value the
 *   total, the colours of both, the left half's effects first.
 * - `def.awakenDef` (702.113): cast for the awaken cost, the spell also puts N +1/+1 counters on target land you control
 *   that becomes a 0/0 Elemental creature with haste (OPS.awaken), its target chosen with the others.
 */
/**
 * Plot (702.170, K7): `def.plot` = the plot cost (mana only, '{2}{U}'), from the keyword's parameter, else the printed
 * "Plot {…}" line; Game#castable 'plot_exile' / 'plot', Game#plot. The alternative-cost record the data files for it
 * (zone_cast_from exile) is taken out. "When this card becomes plotted, …" is a trigger on the event 'plotted' (the card
 * itself, in exile).
 */
function plotOptions(def) {
  def.plot = null;
  const RK = require('./read/keyword'), r = def.keywords.has('plot') ? RK.kw(def, 'plot') : null;   // P40: the cost is read/keyword.js's
  if (r) def.plot = r.cost;
  def.alternative = (def.alternative || []).filter(a => a.name !== 'plot');
  for (const t of def.triggers || []) {
    if (!RK.isPlottedTrigger(t.a.text)) continue;
    t.a.trigger = Object.assign({}, t.a.trigger, { event: 'plotted', subject: { or_self: true }, condition: null, controller_scope: 'you' });   // (the ability object itself: coverage follows it)
  }
}
/** Ravenous (702.156, Game#_entered + RAVENOUS_REC): the data's own copies of it (a trigger "Ravenous" / "If X is 5 or more") go. */
function ravenousOptions(def) {
  if (!def.keywords.has('ravenous')) return;
  const own = r => require('./read/keyword').ownCopy('ravenous', r.a.text);   // P40
  def.triggers = def.triggers.filter(r => !own(r)); def.statics = def.statics.filter(r => !own(r)); def.replacements = def.replacements.filter(r => !own(r));
}
/**
 * Harmonize (702.180), freerunning (702.173), impending (702.176), K7b: alternative costs read from the keyword's
 * parameter, else the printed line. `def.harmonize` / `def.freerunning` = the mana cost ('{4}{R}'); `def.impending` =
 * { n, cost }. Game#castable modes 'harmonize' (from the graveyard, tapping up to one creature: Game#harmonizeCands),
 * 'freerunning' (Game#freerunOk), 'impending' (Game#_resolveSpell: time counters; Game#isCreature; IMPENDING trigger
 * below). The data's own records for these lines are taken out. A cost not read: def.optUnread (Game#audit flags it).
 */
function altKeywordOptions(def) {
  def.harmonize = def.freerunning = def.impending = null;
  const own = String(def.faceText || def.text || '');
  const mana = s => (s && /^(?:\{[^}]+\})+$/.test(String(s).trim()) ? String(s).trim().toUpperCase() : null);
  const drop = re => {
    // (T3: a line the data kept only as its condition, "You may cast this spell for its freerunning cost if …": Overpowering Attack)
    def.alternative = (def.alternative || []).filter(a => !re.test(String(a.text || a.name || '').trim()) && !re.test(String(a.name || '')) && !(!a.text && a.condition && re.test(String(a.condition.text || ''))));
    for (const z of ['triggers', 'statics', 'replacements', 'additional']) def[z] = (def[z] || []).filter(r => r.keyword || !re.test(String(r.a ? r.a.text || '' : r.text || '').trim()));
  };
  for (const k of ['harmonize', 'freerunning']) {
    if (!def.keywords.has(k)) continue;
    // K7: freerunning is read/keyword.js's (rdKw.freerunning.cost); harmonize still reads its line here
    const rk = k === 'freerunning' ? require('./read/keyword').kw(def, 'freerunning') : null;
    const m = k === 'freerunning' ? null : new RegExp('(?:^|\\n)' + k + '\\s*((?:\\{[^}]+\\})+)', 'i').exec(own);
    def[k] = k === 'freerunning' ? (rk ? rk.cost : null) : mana(def.keywords.get(k)) || (m ? m[1].toUpperCase() : null);
    if (rk && rk.parts && rk.parts.length) def.freerunParts = rk.parts;   // a cost that is not mana (Escape Detection: Game#castable / Game#cast)
    if (!def[k]) def.optUnread = (def.optUnread || []).concat(k + ' cost not read: ' + (def.keywords.get(k) || '(none)'));
    drop(new RegExp('^' + k + '\\b|\\bits ' + k + ' cost if\\b', 'i'));
  }
  // trip3: offering (702.48: "Snake offering"): cast any time you could cast an instant by sacrificing a permanent of that subtype,
  // paying the difference in mana costs (Game#castable / #spellCost mode 'offering', Game#offerCands). Only on a card that has it.
  if (def.keywords.has('offering')) {
    const sub = String(def.keywords.get('offering') || '').trim().toLowerCase();
    if (/^[a-z]+$/.test(sub) && new RegExp('(?:^|\\n)' + sub + ' offering\\b', 'i').test(own)) { def.offering = sub; drop(/^[a-z]+ offering\b/i); }
    else def.optUnread = (def.optUnread || []).concat('offering not read: ' + (sub || '(none)'));
  }
  if (def.keywords.has('impending')) {
    const re = /^\s*(\d+)\s*[—–-]\s*((?:\{[^}]+\})+)\s*$/;
    let src = String(def.keywords.get('impending') || '');
    if (!re.test(src)) src = (/(?:^|\n)impending\s*([^\n(]+)/i.exec(own) || [])[1] || src;
    const m = re.exec(src.trim());
    def.impending = m ? { n: +m[1], cost: m[2].toUpperCase() } : null;
    if (!def.impending) def.optUnread = (def.optUnread || []).concat('impending cost not read: ' + (src || '(none)'));
    drop(/^impending\b/i);
  }
}
// T180: spree (702.172a) whose data files each "+ {cost} — <mode>" line as a branch "If the {cost} additional cost was paid"
// (Insatiable Avarice) instead of one modal effect: the same thing as the modal shape every other spree card has, so it is
// rewritten into that shape (one option per branch, in printed order) and read by read/modal.js / Game#spreeCosts as theirs.
// Only when every effect of the ability is such a branch and their costs are the printed "+" lines, in order.
function spreeBranches(def) {
  if (!def.keywords || !def.keywords.has('spree')) return;
  const plus = String(def.text || '').split(/\n+/).map(l => /^\+\s*((?:\{[^}]+\})+)\s*[—-]\s*(.+)$/.exec(l.trim())).filter(Boolean);
  for (const a of def.abilities || []) {
    const es = (a && a.effects) || [];
    if (!es.length || es.length !== plus.length || es.some(e => e && e.op === 'modal')) continue;
    const ok = es.every((e, i) => e && e.op === 'branch' && Array.isArray(e.sub) && e.sub.length
      && (/^If the ((?:\{[^}]+\})+) additional cost was paid$/i.exec(String((e.condition && e.condition.text) || '').trim()) || [])[1] === plus[i][1]);
    if (!ok) continue;
    a.effects = [{ op: 'modal', modes: { choose: 1, options: es.map((e, i) => e.sub.map((s, j) => j === 0 && !s.text ? Object.assign({}, s, { text: plus[i][2] }) : s)) } }];
  }
}
// T180: "As <this> enters, choose a number between 1 and 10." filed as a replacement holding one empty branch (Talion, the
// Kindly Lord): the choose effect every other "As … enters, choose …" card has (read/choose.js form 'enters', Game#_entered)
function enterChoiceBranch(def) {
  for (const a of def.abilities || []) {
    if (!a || a.kind !== 'replacement' || !Array.isArray(a.effects) || a.effects.length !== 1) continue;
    const e = a.effects[0];
    if (!e || e.op !== 'branch' || (e.sub && e.sub.length) || String(e.text || '').trim() || (e.condition && !/^choose a number(?: between \d+ and \d+)?$/i.test(String(e.condition.text || '').trim()))) continue;
    if (!/^as (?:this [a-z]+|[^,]+) enters(?: the battlefield)?, choose a number(?: between \d+ and \d+)?\.?$/i.test(String(a.text || '').trim())) continue;
    a.effects = [{ op: 'choose', choice: 'number' }];
  }
}
// e2 (Hypersonic Dragon): "You may cast sorcery spells as though they had flash." filed only as a cast_timing restriction of a
// permanent: the static flash grant every other such card's data holds (read/grant_keyword.js cast_flash, Game#flashOk); the
// restriction record is then that static's (read/restriction.js 'by')
// e2 (Temporal Isolation: "Flash\nEnchant creature" filed as one static, its effect the attach): the keyword line before it is
// the keyword's own (def.keywords); the static is the enchant line alone, as the data files it on other Auras
function enchantLineAlone(def) {
  for (const a of def.abilities || []) {
    const m = a && a.kind === 'static' && (a.effects || []).length && a.effects.every(e => e && e.op === 'attach') && /^(flash|split second)\s*\n\s*(enchant [a-z ,'-]+\.?)$/i.exec(String(a.text || '').trim());
    if (m && def.keywords && def.keywords.has && def.keywords.has(m[1].toLowerCase())) a.text = m[2];
  }
}
// T326 (Prison Sentence): "Enchanted creature can't attack or block, and its activated abilities can't be activated." filed only as
// restriction records (cant_attack, cant_block, other), no static: built as the static the data files the same line with elsewhere
// (Arrest: cant_attack_or_block and cant_activate on the enchanted creature), the records it stands for taken off
function auraLockStatic(def) {
  if (!def || !Array.isArray(def.restrictions) || !def.types || !def.types.has('enchantment')) return;
  // only with the activated-abilities tail: the plain "can't attack or block" record is read (read/restriction cant_attack/cant_block)
  const RE = /^enchanted creature can'?t attack or block(, and its activated abilities can'?t be activated)\.?$/i;
  const r0 = def.restrictions.find(r => r && RE.test(String(r.text || '').trim()));
  if (!r0) return;
  const t = String(r0.text).trim(), m = RE.exec(t);
  if ((def.abilities || []).some(a => a && String(a.text || '').trim() === t)) return;
  const obj = { types: ['creature'], text: 'enchanted creature' };
  const effects = [{ op: 'restriction', restriction_kind: 'cant_attack_or_block', target: { who: 'any', object: obj }, duration: 'while_condition' }];
  effects.push({ op: 'restriction', restriction_kind: 'cant_activate', target: { who: 'any', object: { types: ['creature'], text: "enchanted creature's activated abilities" } }, duration: 'while_condition' });
  (def.abilities = def.abilities || []).push({ kind: 'static', applies_to: obj, effects, text: t });
  def.restrictions = def.restrictions.filter(r => !r || String(r.text || '').trim() !== t);
}
// T326 (Boneyard Mycodrax): "Scavenge {4}{B}" printed, the keyword in the data, and no graveyard ability for it: built as the record
// the data files for every other scavenge card (Deadbridge Goliath: {cost}, exile this card from your graveyard, sorcery speed, a
// number of +1/+1 counters equal to this card's power on target creature, 702.97a); the power read as Game#move keeps it (lastPower)
function scavengeRecord(def) {
  if (!def || !def.keywords || !def.keywords.has || !def.keywords.has('scavenge') || !def.isCreature) return;
  if ((def.abilities || []).some(a => a && /^scavenge\b/i.test(String(a.text || '').trim()))) return;
  const m = /(?:^|\n)scavenge ((?:\{[0-9WUBRGC]\})+)(?: \(|\s*$|\n)/i.exec(String(def.text || ''));
  if (!m) return;
  (def.abilities = def.abilities || []).push({ kind: 'activated', cost: { mana: m[1].toUpperCase(), other: 'Exile this card from your graveyard' }, activation_limit: 'sorcery_only',
    effects: [{ op: 'put_counter', n: { kind: 'variable', formula: "this card's power" }, target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, counter_kind: '+1/+1', text: "Put a number of +1/+1 counters equal to this card's power on target creature." }],
    text: 'Scavenge ' + m[1].toUpperCase() });
}
// T326 (Aragorn, Company Leader): "Whenever the Ring tempts you, [if you chose a creature other than ~ as your Ring-bearer,] …" filed
// with no trigger at all, its "if" as a branch around the effect: built as Galadriel of Lothlorien's record (state_trigger, the condition
// on the trigger; read/trigger_state_trigger.js 'ring' head)
function ringTemptsHead(def) {
  for (const a of def.abilities || []) {
    if (!a || a.kind !== 'triggered' || a.trigger) continue;
    const m = /^whenever the ring tempts you(?:, (if you chose a creature other than [^,]+? as your ring-bearer))?, /i.exec(String(a.text || '').trim());
    if (!m) continue;
    const effs = a.effects || [], b = effs.length === 1 && effs[0] && effs[0].op === 'branch' ? effs[0] : null;
    const cond = m[1] && b && b.condition && String(b.condition.text || '').trim().toLowerCase().replace(/[.,]$/, '') === m[1].toLowerCase() ? b.condition : null;
    if (m[1] && !cond) continue;
    a.trigger = { event: 'state_trigger', subject: { text: 'the Ring' }, controller_scope: 'you', condition: cond ? { text: cond.text } : null, once_each_turn: false };
    if (cond) a.effects = [].concat(b.sub || []);
  }
}
// T326 (Seal of the Guildpact): "As this artifact enters, choose two colors." filed as one branch with no condition and nothing under
// it: built as the choose effect the data files the same line with elsewhere (Tablet of the Guilds: choose color n 2; Game#_entered)
function chooseColorsBranch(def) {
  for (const a of def.abilities || []) {
    if (!a || a.kind !== 'replacement' || !a.replaces || a.replaces.event !== 'etb' || (a.effects || []).length !== 1) continue;
    const e = a.effects[0];
    if (!e || e.op !== 'branch' || e.condition || (e.sub && [].concat(e.sub).length) || !/^as this (?:artifact|enchantment|creature|land|permanent) enters, choose two colou?rs\.?$/i.test(String(a.text || '').trim()) || !/^choose two colou?rs$/i.test(String(e.text || '').trim())) continue;
    a.effects = [{ op: 'choose', choice: 'color', n: { kind: 'fixed', value: 2 } }];
  }
}
// e2 (Galactus, Devourer of Worlds): "~ attacks an opponent with the most life among your opponents each combat if able unless …"
// filed as a static restriction effect: built as the printed attack requirement record (read/restriction.js mustCard must.atMost,
// Game#cardMust / forceGoaded), the static taken off
function mustMostStatic(def) {
  const RE = /^(?:[a-z0-9' ]+ — )?[a-z0-9' ,-]+ attacks an opponent with the most life among your opponents each combat if able\b/i;
  for (const a of (def.abilities || []).slice()) {
    if (!a || a.kind !== 'static' || (a.effects || []).length !== 1 || a.effects[0].op !== 'restriction' || a.effects[0].restriction_kind !== 'must_attack' || !RE.test(String(a.text || '').trim())) continue;
    def.restrictions = (def.restrictions || []).concat({ kind: 'must_attack', text: String(a.text).trim() });
    def.abilities = def.abilities.filter(x => x !== a);
  }
}
function flashPermStatic(def) {
  if (!def || !Array.isArray(def.restrictions) || !def.types || !PERMANENT_TYPES.some(t => def.types.has(t))) return;
  for (const r of def.restrictions) {
    const t = String((r && r.text) || '').trim();
    if (!r || r.kind !== 'cast_timing' || !/^you may cast (?:[a-z]+ )?spells as though they had flash\.?$/i.test(t)) continue;
    if ((def.abilities || []).some(a => a && String(a.text || '').trim() === t)) continue;
    (def.abilities = def.abilities || []).push({ kind: 'static', text: t, effects: [{ op: 'grant_keyword', keyword: 'flash', target: { who: 'you' }, text: t }] });
    r.flashStatic = true;
  }
}
// e2 (Drownyard Lurker): "When you cast or cycle <this>, <effect>" filed as one cast trigger: the cast trigger ("When you cast this
// spell", read/trigger_cast_spell.js) and the cycle trigger ("When you cycle this card", read/trigger_discard.js), the same effects
function castOrCycle(def) {
  const abs = def.abilities || [];
  const nm = String(def.name || '').split(' // ')[0].toLowerCase();
  for (let i = 0; i < abs.length; i++) {
    const a = abs[i];
    if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'cast_spell') continue;
    const m = /^when you cast or cycle (.+?), (.+)$/i.exec(String(a.text || '').trim());
    if (!m || !(m[1].toLowerCase() === nm || /^this (?:card|creature|spell)$/i.test(m[1]) || m[1] === '~')) continue;
    abs[i] = Object.assign({}, a, { text: 'When you cast this spell, ' + m[2] });
    abs.splice(i + 1, 0, { kind: 'triggered', trigger: { event: 'discard', subject: { or_self: true }, controller_scope: 'you' }, effects: JSON.parse(JSON.stringify(a.effects || [])), text: 'When you cycle this card, ' + m[2] });
    i++;
  }
}
// e2 (Pippin's Bravery): "You may sacrifice a Food. If you do, A. Otherwise, B." filed as two modes whose first holds only A
// (its words the whole may sentence and A): the may's sacrifice put back in front of A, each its own words, as the data files
// the same line elsewhere (Insatiable Appetite; read/modal.js T58 mayElse)
function mayMissingSac(def) {
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3 };
  for (const a of def.abilities || []) for (const e of (a && a.effects) || []) {
    const opts = e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options) && e.modes.options.length === 2 ? e.modes.options : null;
    if (!opts) continue;
    const o0 = [].concat(opts[0]);
    if (o0.length !== 1 || !o0[0] || o0[0].op === 'sacrifice_forced') continue;
    const m = /^you may sacrifice (a|an|one|two|three) ([A-Z][a-z]+?)s?\. (if you do, .+)$/i.exec(String(o0[0].text || '').trim());
    if (!m || !/^otherwise, /i.test(String(([].concat(opts[1])[0] || {}).text || '').trim())) continue;
    const sac = { op: 'sacrifice_forced', n: { kind: 'fixed', value: NUM[m[1].toLowerCase()] }, target: { who: 'you', object: { sub: [m[2]], controller: 'you' } }, text: 'You may sacrifice ' + m[1] + ' ' + m[2] + (NUM[m[1].toLowerCase()] > 1 ? 's' : '') + '.' };
    opts[0] = [sac, Object.assign({}, o0[0], { text: m[3] })];
  }
}
// e2 (King of the Oathbreakers): "Whenever <this> or another Spirit you control phases in, …" filed as an enters trigger: phasing in
// is no entering (702.26d); the phase-in event (Game#phaseIn 'phases_in', read/trigger_face.js)
function phasesInTrigger(def) {
  for (const a of def.abilities || []) if (a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'etb' && /^whenever [^,]+ phases? in, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'phases_in' });
}
// e2 (Scorpion, Seething Striker): "target creature you control connives." filed only as its reminder's +1/+1 counter ("If you
// discarded a nonland card"): the connive itself (701.50), the draw read/draw.js reads as form 'connive' (it puts the counter)
function conniveFromCounter(def) {
  for (const a of def.abilities || []) {
    const effs = a && a.effects;
    if (!Array.isArray(effs)) continue;
    for (let i = 0; i < effs.length; i++) {
      const e = effs[i];
      if (!e || e.op !== 'put_counter' || e.counter_kind !== '+1/+1' || !/^if you discarded a nonland card$/i.test(String((e.condition && e.condition.text) || '').trim())) continue;
      if (!/^(?:then )?(?:target [a-z ]+|this creature|~) connives\.?$/i.test(String(e.text || '').trim())) continue;
      effs[i] = { op: 'draw', n: { kind: 'fixed', value: 1 }, target: e.target, text: e.text };
    }
  }
}
// e2 (Umori, the Collector): "As <this> enters, choose a card type.\nSpells you cast of the chosen type cost {1} less to cast."
// filed as one replacement holding the cost reduction: the choice (read/choose.js, Game#_entered) and a static of its own
function enterChoiceStatic(def) {
  const abs = def.abilities || [];
  for (let i = 0; i < abs.length; i++) {
    const a = abs[i];
    if (!a || a.kind !== 'replacement' || !Array.isArray(a.effects) || !a.effects.length || !a.effects.every(e => e && e.op === 'cost_reduction')) continue;
    const m = /^(as (?:this [a-z]+|[^,\n]+) enters(?: the battlefield)?, choose a card type\.?)\s*\n\s*(spells you cast of the chosen type cost \{\d+\} less to cast\.?)$/i.exec(String(a.text || '').trim());
    if (!m) continue;
    abs.splice(i + 1, 0, { kind: 'static', text: m[2], effects: a.effects.map(e => Object.assign({}, e, { condition: /^of the chosen type$/i.test(String((e.condition && e.condition.text) || '').trim()) ? null : e.condition })) });   // (the scope's words are the sentence's: read/cost.js scopeFromText)
    abs[i] = Object.assign({}, a, { text: m[1], effects: [{ op: 'choose', choice: 'card_type', text: 'choose a card type' }] });
  }
}
// T180: "Then target opponent may have you draw a card." filed as a branch on those words holding the draw (Palantír of
// Orthanc): the draw effect with those words, as Shakedown Heavy's / Bane's data has it (read/draw.js chooser 'other')
function mayHaveYouDrawBranch(def) {
  for (const a of def.abilities || []) {
    if (!a || !Array.isArray(a.effects)) continue;
    a.effects = a.effects.map(e => {
      const c = e && e.op === 'branch' && e.condition && /^(?:then )?((?:target opponent|defending player|that player|an opponent) may have you draw a card)$/i.exec(String(e.condition.text || '').trim());
      if (!c || !Array.isArray(e.sub) || e.sub.length !== 1 || e.sub[0].op !== 'draw' || (e.sub[0].target && e.sub[0].target.who !== 'you') || e.else || e.then) return e;
      return Object.assign({}, e.sub[0], { text: c[1] });
    });
  }
}
// T326: "…you may pay {1}. When you do, attach target Equipment you control to target creature you control." (Weapons Vendor)
// filed as the one effect with the payment in its own words: the reflexive trigger (603.12) other cards' data files as a
// branch whose condition is the payment (read/branch.js reflexPay; effects.js plays it): made that branch
function payWhenBranch(def) {
  for (const a of def.abilities || []) {
    if (!a || !Array.isArray(a.effects)) continue;
    a.effects = a.effects.map(e => {
      const m = e && e.op && e.op !== 'branch' && !e.condition && /^you may pay ((?:\{[^}]+\})+)\. when you do, (.+)$/i.exec(String(e.text || '').trim());
      if (!m || /\{x\}/i.test(m[1])) return e;
      return { op: 'branch', condition: { text: 'you may pay ' + m[1] + '. When you do' }, sub: [Object.assign({}, e, { text: m[2].charAt(0).toUpperCase() + m[2].slice(1) })], text: e.text };
    });
  }
}
// T326: "…deals 4 damage to that creature and 4 damage to that creature's controller" filed as ONE damage effect (Kamahl's
// Sledge's threshold sentence): two effects, as Assembled Alphas' data has them (read/damage.js T148: the second is the
// controller of the first one's creature); before, the controller's half was dropped unseen
function splitCtlDamage(list) {
  if (!Array.isArray(list)) return list;
  const out = [];
  list.forEach((e, i) => {
    if (e && Array.isArray(e.sub)) e.sub = splitCtlDamage(e.sub);
    const m = e && e.op === 'damage' && !(list[i + 1] && list[i + 1].op === 'damage') && /^(.*?\bdeals? (\d+|x) damage to (?:that creature|it)) and (\d+|x) damage to (that creature's controller|its controller)\.?$/i.exec(String(e.text || '').trim());
    if (!m) { out.push(e); return; }
    const n2 = /^\d+$/.test(m[3]) ? { kind: 'fixed', value: +m[3] } : e.n;
    out.push(Object.assign({}, e, { text: m[1], target: undefined }), { op: 'damage', n: n2, target: { who: 'controller' }, text: 'and ' + m[3] + ' damage to ' + m[4] });
  });
  return out;
}
// T326: "Creatures that share a color with equipped creature get +1/+1" (Konda's Banner) filed with no controller and no `all`:
// no controller is named, so every player's creatures (as "All creatures"; game.js everyones)
function shareHostAll(def) {
  for (const a of def.abilities || []) {
    const f = a && a.kind === 'static' && a.applies_to;
    if (f && !f.controller && !f.all && /^shares? a (?:colou?r|creature type) with (?:equipped|enchanted) creature$/.test(String(f.text || '')) && /^creatures that share\b/i.test(String(a.text || '').trim())) a.applies_to = Object.assign({}, f, { all: true });
  }
}
// c5 (Blast-Furnace Hellkite): "Creatures attacking your opponents have double strike" filed as creatures "you" control: no
// controller is named, so any player's creature attacking one of your opponents (filter.js "attacking your opponents")
function attackingOppsAll(def) {
  for (const a of def.abilities || []) {
    const f = a && a.kind === 'static' && a.applies_to;
    if (f && f.controller === 'you' && /^creatures attacking (?:one of )?your opponents$/.test(String(f.text || '')) && /^creatures attacking (?:one of )?your opponents\b/i.test(String(a.text || '').trim())) a.applies_to = Object.assign({}, f, { controller: 'any' });
  }
}
// c5c34c (Kellan, Planar Trailblazer): "{1}{R}: If Kellan is a Scout, it becomes …" filed with the card's own (short) name in the
// condition: the condition is this creature's (read/branch.js 'is', who 'self')
function ownNameCond(def) {
  const full = String(def.name || '').split(' // ')[0], short = full.split(',')[0].trim();
  if (!short || !def.types || !def.types.has || !def.types.has('creature')) return;
  const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('^(if|as long as) (?:' + esc(full) + '|' + esc(short) + ') (is|isn\'t) (an? [a-z]+)$', 'i');
  (function walk(l) { for (const e of l || []) { if (!e || typeof e !== 'object') continue; const c = e.condition, t = c && String(c.text || '').trim();
    if (t && re.test(t)) e.condition = Object.assign({}, c, { text: t.replace(re, (m0, a, b, x) => a + ' this creature ' + b + ' ' + x) }), delete e.condition.rd;
    walk(e.sub); walk(e.then); walk(e.else); } })((def.abilities || []).flatMap(a => (a && a.effects) || []));
  // one condition over every effect of the ability ("If Kellan is a Detective, it becomes a 3/2 … Rogue and gains double strike"):
  // asked once, before any of them (608.2c), not again after the first has made it a Rogue: one branch holding them all
  for (const a of def.abilities || []) {
    const es = (a && a.effects) || [], t = es.length > 1 && es[0] && es[0].condition && String(es[0].condition.text || '');
    if (!t || !/^(if|as long as) this creature (is|isn't) an? [a-z]+$/i.test(t) || !es.every(e => e && e.condition && String(e.condition.text || '') === t)) continue;
    a.effects = [{ op: 'branch', condition: { text: t }, sub: es.map(e => { const x = Object.assign({}, e); delete x.condition; return x; }), text: a.text }];
  }
}
// c5c34c (Glittering Frost): "Enchanted land is snow." filed as a granted keyword Snow with no subject: snow is a supertype
// (205.4a), not a keyword; the host's type line gains it (read/change_type.js supers, layer 4)
function enchantedSnow(def) {
  for (const a of def.abilities || []) {
    if (!a || a.kind !== 'static' || !/^enchanted (land|creature|permanent|artifact) is snow\.?$/i.test(String(a.text || '').trim()) || !Array.isArray(a.effects) || a.effects.length !== 1) continue;
    const e = a.effects[0], ty = /^enchanted (\w+)/i.exec(a.text.trim())[1].toLowerCase();
    if (!e || e.op !== 'grant_keyword' || String(e.keyword || '').toLowerCase() !== 'snow' || e.target || e.condition) continue;
    a.effects = [{ op: 'change_type', target: { who: 'any', object: Object.assign(ty === 'permanent' ? {} : { types: [ty] }, { text: 'enchanted ' + ty }) }, becomes: { in_addition: true }, duration: 'while_condition', text: a.text.trim() }];
  }
}
// T326: "As long as equipped creature is a Human or an Angel, it has vigilance" (Bladed Bracers) filed with the condition's words
// as the target's too ("equipped creature is a Human or an Angel"): the target is the subject; the condition (read/branch.js
// 'is', host) is what asks the rest
function condCopiedTarget(def) {
  for (const a of def.abilities || []) for (const e of (a && a.kind === 'static' && a.effects) || []) {
    const f = e && e.target && e.target.object, c = e && e.condition && String(e.condition.text || '').trim();
    const m = f && c && /^((?:equipped|enchanted) creature) is /i.exec(String(f.text || ''));
    if (m && c.toLowerCase() === ('as long as ' + f.text).toLowerCase()) e.target = Object.assign({}, e.target, { object: Object.assign({}, f, { text: m[1].toLowerCase() }) });
  }
}
// T326 batch K: "As long as enchanted creature is black, it gets +1/+1 and has wither." (Fists of the Demigod) filed with the
// condition's words as the static's subject ("enchanted creature is black", colors B) and no condition: the subject is the host;
// the colour is each effect's condition (read/branch.js 'is', host)
function hostColourSubject(def) {
  for (const a of def.abilities || []) {
    const f = a && a.kind === 'static' && a.applies_to, m = f && /^((?:equipped|enchanted) creature) is (white|blue|black|red|green)$/i.exec(String(f.text || '').trim());
    if (!m || !new RegExp('^as long as ' + m[0] + ', ', 'i').test(String(a.text || '').trim()) || !Array.isArray(a.effects) || a.effects.some(e => e && e.condition)) continue;
    const g = Object.assign({}, f, { text: m[1].toLowerCase() }); delete g.colors; a.applies_to = g;
    a.effects = a.effects.map(e => (e ? Object.assign({}, e, { condition: { text: 'as long as ' + m[0].toLowerCase() } }) : e));
  }
}
// T194: "Attacking tokens you control have flying." (Starry-Eyed Skyrider) filed with the whole subject as the grant's condition
// ("attacking tokens you control", which filter.condition cannot answer): the condition is the object's state "Attacking", as
// Elderfang Venom's data has it (Game#_chars asks it of each object; the subject's other words are the static's filter)
function attackingSubjectCond(def) {
  for (const a of def.abilities || []) {
    const m = a && a.kind === 'static' && Array.isArray(a.effects) && /^attacking ([a-z ]+?) you control (?:have|has|gain|gains)\b/i.exec(String(a.text || '').trim());
    if (!m) continue;
    a.effects = a.effects.map(e => (e && e.op === 'grant_keyword' && e.condition && String(e.condition.text || '').trim().toLowerCase() === 'attacking ' + m[1].toLowerCase() + ' you control' ? Object.assign({}, e, { condition: Object.assign({}, e.condition, { text: 'Attacking' }) }) : e));
  }
}
// T326 (Quicksilver Dragon): "If target spell has only one target and that target is this creature, change that spell's target to
// another creature." filed as a branch on the condition holding a restriction: one choose effect on the whole sentence (read/choose.js
// retarget ifOnlySelf; effects.js checks the condition as it resolves)
function onlySelfRetargetBranch(def) {
  for (const a of def.abilities || []) {
    const t = String((a && a.text) || '').replace(/^[^:]*:\s*/, '').trim().replace(/\.$/, '');
    if (!a || !Array.isArray(a.effects) || a.effects.length !== 1 || !a.effects[0] || a.effects[0].op !== 'branch') continue;
    if (!/^if target spell has only one target and that target is (?:this creature|~), change that spell's target to another creature$/i.test(t)) continue;
    a.effects = [{ op: 'choose', text: t }];
  }
}
function castOptions(def, entry) {
  def.opt = {};
  spreeBranches(def);
  attackingSubjectCond(def);
  enterChoiceBranch(def);
  onlySelfRetargetBranch(def);
  mayHaveYouDrawBranch(def);
  payWhenBranch(def);
  shareHostAll(def);
  attackingOppsAll(def);
  enchantedSnow(def);
  ownNameCond(def);
  condCopiedTarget(def);
  hostColourSubject(def);
  for (const a of def.abilities || []) if (a && Array.isArray(a.effects)) a.effects = splitCtlDamage(a.effects);
  // T187: "As an additional cost to cast this spell, you may sacrifice one or more creatures. When you do, copy this spell for each
  // creature sacrificed this way." (Plumb the Forbidden): the copies are the cost line's own (read/cost.js sac_any copyEach,
  // Game#cast), so the reflexive branch the data files among the spell's effects is dropped, never run as it resolves
  if ((def.additional || []).some(ac => /^(?:as an additional cost to cast this spell, )?you may sacrifice one or more creatures\.?$/i.test(String(ac.text || '').trim())))
    for (const a of def.abilities || []) if (a && a.kind === 'static' && Array.isArray(a.effects) && /when you do, copy this spell for each creature sacrificed this way/i.test(String(a.text || '')))
      a.effects = a.effects.filter(e => !(e && e.op === 'branch' && /^when you do, copy this spell for each creature sacrificed this way\.?$/i.test(String(e.text || '').trim())));
  // T246: the data's copy of an optional keyword-action cost ("As an additional cost to cast this spell, you may blight 1.",
  // Burning Curiosity) filed among the spell's effects: paid as it is cast (read/cost.js opt_kw, Game#cast), never as it resolves
  { const OPT_KW = /^as an additional cost to cast this spell, you may (?:blight|collect evidence) \d+\.?$/i;
    if ((def.additional || []).some(ac => OPT_KW.test(String(ac.text || '').trim())))
      for (const a of def.abilities || []) if (a && a.kind === 'static' && Array.isArray(a.effects)) a.effects = a.effects.filter(e => !(e && OPT_KW.test(String(e.text || '').trim()))); }
  // T326: the same for a mandatory "put a -1/-1 counter on a creature you control" / "blight N [or pay {M}]" (Lethal Sting): paid as
  // it is cast (read/cost.js 'blight'), the data's effect copy (a put_counter as it resolves) dropped
  { const BL = /^as an additional cost to cast this spell, (?:blight \d+|put an? -1\/-1 counter on a creature you control)(?: or pay (?:\{[^}]+\})+)?\.?/i;
    if ((def.additional || []).some(ac => /^(?:as an additional cost to cast this spell, )?(?:blight \d+|put an? -1\/-1 counter on a creature you control)(?: or pay (?:\{[^}]+\})+)?\.?$/i.test(String(ac.text || '').trim())))
      for (const a of def.abilities || []) if (a && Array.isArray(a.effects)) a.effects = a.effects.filter(e => !(e && e.op === 'put_counter' && BL.test(String(e.text || '').trim()))); }
  // e2 (Soul Immolation): "As an additional cost to cast this spell, blight X." paid as it is cast (read/cost.js cost_x 'blight',
  // Game#payCostX): the data's put_counter copy under that sentence dropped
  { const BX = /^(?:as an additional cost to cast this spell, )?blight x\.?$/i;
    if ((def.additional || []).some(ac => BX.test(String(ac.text || '').trim())))
    { const LINE = /^as an additional cost to cast this spell, blight x\.?$/i;
      for (const a of def.abilities || []) if (a && Array.isArray(a.effects) && LINE.test(String(a.text || '').trim())) a.effects = a.effects.filter(e => !(e && e.op === 'put_counter' && BX.test(String(e.text || '').trim())));
      const gone = a => a && a.kind === 'static' && LINE.test(String(a.text || '').trim()) && !(a.effects || []).length;
      def.abilities = (def.abilities || []).filter(a => !gone(a)); def.statics = (def.statics || []).filter(r => !gone(r.a)); } }
  // T326: the same for "you may exile a <kind> card from your graveyard" (Redemptor Dreadnought: an ability word before it):
  // paid as it is cast (read/cost.js opt_kw 'exile_gy'), the data's static copy dropped
  { const OPT_XG = /^(?:[a-z' ]+ [\u2014\u2013-] )?as an additional cost to cast this spell, you may exile an? (?:(?:creature|artifact|enchantment|land|instant|sorcery|planeswalker) )?card from your graveyard\.?$/i;
    if ((def.additional || []).some(ac => OPT_XG.test(String(ac.text || '').trim())))
      def.statics = def.statics.filter(r => !OPT_XG.test(String((r.a && r.a.text) || '').trim())); }
  // T326 (Red Tiger Mechan): the data's copy of warp's cost as an unnamed "other" alternative with no words: warp's own (its cost
  // the keyword's, read/keyword.js), named so (read/cost.js mode 'warp'; live/legal.js offers it)
  if (def.keywords.has('warp')) for (const a of def.alternative || []) if (a && a.name === 'other' && !a.text && a.cost) { const w = require('./read/keyword').kw(def, 'warp'); if (w && w.cost && String(w.cost).replace(/\s/g, '') === String(a.cost).replace(/\s/g, '')) { a.name = 'warp'; a.text = 'Warp ' + a.cost; } }
  altKeywordOptions(def);
  // K2: the data's copy of a read escape / blitz cost part filed as an additional cost of every cast ("Exile four other cards
  // from your graveyard." on Chainweb Aracnir): it is the keyword's own (Game#castable 'escape' pays it), never a cost of the
  // card's ordinary cast
  for (const k of ['escape', 'blitz']) { const kc = def.keywords.has(k) ? require('./read/keyword').k2Cost(def, k) : null; if (!kc) continue;
    const parts = String(kc.words || '').split(/,\s*/).slice(1).map(x => x.trim().toLowerCase().replace(/\.$/, ''));
    def.additional = (def.additional || []).filter(ac => !parts.includes(String(ac.text || '').trim().toLowerCase().replace(/\.$/, '')));
    // c5 (Phlage, Titan of Fire's Fury): the whole keyword line also filed as a static with a lone play_from_zone from the graveyard
    // (rd.by 'keyword:escape'): the alternative's own copy, dropped
    if (k === 'escape' && (def.alternative || []).some(x => x && x.name === 'escape')) {
      const ownLine = a => !!a && a.kind === 'static' && (a.effects || []).length === 1 && a.effects[0].op === 'play_from_zone' && a.effects[0].zone_from === 'graveyard' && /^escape\s*[—-]/i.test(String(a.text || '').trim());
      def.abilities = (def.abilities || []).filter(a => !ownLine(a)); def.statics = (def.statics || []).filter(r => !ownLine(r.a));
    } }
  for (const kw of ['buyback', 'replicate', 'entwine', 'offspring', 'squad', 'escalate']) {
    if (!def.keywords.has(kw) && !(def.additional || []).some(x => new RegExp('^' + kw + '\\b', 'i').test(String(x.text || '').trim()))) continue;
    // offspring / squad (P40): the cost words are read/keyword.js's
    const rk = (kw === 'offspring' || kw === 'squad' || kw === 'buyback' || kw === 'entwine') && def.keywords.has(kw) ? require('./read/keyword').kw(def, kw) : undefined;   // P50: buyback's too; K2: entwine's
    const rr = kw === 'replicate' && def.keywords.has(kw) ? require('./read/keyword').kw(def, kw) : undefined;   // K6: replicate's cost words (read/keyword.js)
    const t = kw === 'entwine' && rk !== undefined ? (rk ? rk.words : kwCostText(def, kw)) : rk !== undefined ? (rk && rk.cost) : rr !== undefined ? (rr && rr.words) : kwCostText(def, kw);   // (K2: an unread entwine keeps its old reading; the lock keeps the card out)
    def.opt[kw] = t ? parseOptCost(t) : null;
    if (!def.opt[kw]) def.optUnread = (def.optUnread || []).concat(kw + ' cost not read: ' + (t || '(none)'));
    const own = r => new RegExp('^' + kw + '\\b', 'i').test(String(r.a ? r.a.text || '' : r.text || '').trim());
    // Escalate (P43): the data may file its cost as a plain additional cost ("Tap an untapped creature you control", Collective
    // Effort) and the spell's own modes under a text that starts with the keyword line: the cost goes, the modes stay.
    const escCost = ac => kw === 'escalate' && t && String(ac.text || '').trim().toLowerCase().replace(/\.$/, '') === String(t).trim().toLowerCase().replace(/\.$/, '');
    def.additional = def.additional.filter(ac => !own(ac) && !escCost(ac));
    def.statics = def.statics.filter(r => !own(r) || (kw === 'escalate' && (r.a.effects || []).some(e => e && e.op === 'modal'))); def.replacements = def.replacements.filter(r => !own(r));
    // Buyback as a clause of the spell ("…if the buyback cost was paid, put it into your hand"): applied by the kernel.
    if (kw === 'buyback') for (const r of def.statics) if (r.a.effects) r.a.effects = r.a.effects.filter(e => !/buyback cost was paid/i.test(String((e.condition && e.condition.text) || '')));
  }
  // Bargain (702.166, K7): "You may sacrifice an artifact, enchantment, or token as you cast this spell" — an optional cost
  // (sacrifice filter { bargain: true }, filter.js); "This spell costs {N} less to cast if it's bargained" = def.bargainCut.
  // K5: the wording is read/keyword.js's (rd { n, cut }; bargainLine names the data's own copies); an unread bargain line is a
  // gap (Game#audit) and the spell is cast with no bargain.
  const rdBargain = def.keywords.has('bargain') ? require('./read/keyword').kw(def, 'bargain') : null;
  if (rdBargain) {
    const RKB = require('./read/keyword');
    def.opt.bargain = { mana: parseCost(''), parts: [{ kind: 'sacrifice', n: 1, what: { bargain: true } }], text: 'sacrifice an artifact, enchantment, or token' };
    def.additional = def.additional.filter(ac => !RKB.bargainLine(ac.text));
    def.bargainCut = rdBargain.cut || 0;
    def.statics = def.statics.filter(r => { const k = RKB.bargainLine(r.a.text); return !(k === 'cut' || (k === 'own' && !(r.a.effects || []).length)); });
  }
  require('./k7c').parse(def);                // K7c: fabricate, mobilize, offspring, squad …
  require('./k7d').parse(def);                // K7d: station …
  require('./k7e').parse(def);                // K7e: level up …
  // e2 (Mazzy, Truesword Paladin): "Whenever an enchanted creature attacks one of your opponents, it gets +2/+0 and gains trample"
  // with the subject's words ("enchanted creature") copied onto the effects' object, which reads as the creature this permanent
  // enchants (none): "it" is the attacking creature, as an effect with no object of its own (Shared Animosity's)
  for (const r of def.triggers || []) { const tr = r.a && r.a.trigger, sub = tr && tr.subject; if (!tr || tr.event !== 'attack' || !sub || !/^(?:enchanted|equipped) creature$/i.test(sub.text || '')) continue;
    const hm = /^whenever an? (?:enchanted|equipped) creature attacks[^,]*, it gets ([+-]\d+\/[+-]\d+)(?: and gains ([a-z ]+?))? until end of turn\.?$/i.exec(String(r.a.text || '').trim()); if (!hm) continue;
    for (const e of r.a.effects || []) { const ob = e && e.target && e.target.object; if (e && (e.op === 'pump' || (e.op === 'grant_keyword' && hm[2])) && ob && ob.text === sub.text && !e.text) {
      delete e.target; if (e.rd) delete e.rd; e.text = e.op === 'pump' ? 'It gets ' + hm[1] + ' until end of turn.' : 'It gains ' + hm[2] + ' until end of turn.'; } } }
  // T308: "Whenever a creature you control with base power and toughness 2/2 attacks, it gets +3/+3" (Duskana): the data copied
  // the subject's size onto the effect's object without its words, so "it" was checked against its size now (filter.js reads
  // the words as the base size): the effect's object keeps the subject's words
  for (const r of def.triggers || []) { const sub = r.a && r.a.trigger && r.a.trigger.subject; if (!sub || !sub.text || !/\bbase power and toughness\b/i.test(sub.text) || !sub.power_cmp) continue;
    for (const e of r.a.effects || []) { const ob = e && e.target && e.target.object; if (ob && !ob.text && JSON.stringify(ob.power_cmp) === JSON.stringify(sub.power_cmp) && JSON.stringify(ob.toughness_cmp) === JSON.stringify(sub.toughness_cmp)) e.target.object = Object.assign({}, ob, { text: sub.text }); } }
  require('./read/keyword').cyclingRecords(def);   // P50: one hand ability per read cycling instance (draw, or search for its kind)
  require('./read/keyword').transmuteRecords(def);   // K5: transmute (702.53): its hand ability
  if (def.keywords && def.keywords.has('tribute') && require('./read/keyword').kw1(def, 'tribute')) def.replacements = (def.replacements || []).filter(r => !require('./read/keyword').tributeCopy(r));   // K5: tribute is Game#_entered's
  def.gyAbilities = (def.gyAbilities || []).filter(r => !require('./read/keyword').eternalizeOwnRecord(def, r.a));
  def.triggers = (def.triggers || []).filter(r => !require('./read/keyword').replicateOwnRecord(def, r.a));   // K6: replicate is the keyword's (Game#cast)   // K6: eternalize is the keyword's (Game#graveyardKeywordOptions)   // P50: one hand ability per read cycling instance (draw, or search for its kind)
  require('./read/activated').parse(def);     // P11: every activated ability's cost and timing, read once (a.rd)
  require('./gift').parse(def);               // gift (702.174)
  require('./read/add_mana').parse(def);      // which colours each "Add …" makes, read once (any colour is not the commander's identity)
  def.manaReadsOpp = (def.abilities || []).some(a => (a.effects || []).some(e => e && e.op === 'add_mana' && e.rd && e.rd.colours === 'could_produce' && e.rd.whose === 'opp'));
  // "…: Creatures you control gain indestructible until end of turn. The Ring tempts you." (Boromir): the data drops a closing
  // "The Ring tempts you." sentence that is not an effect of its own; it is put back (runList's ring branch runs it).
  // prodlogs (Rakdos, the Showstopper, prod's data): "flip a coin for each creature that isn't a Demon, Devil, or Imp. Destroy each
  // creature whose coin comes up tails." filed as ONE destroy of every such creature under the condition "whose coin comes up
  // tails" (read as nothing: no creature died). It is put in the shape read/repeat_for_each.js reads (coin_destroy): a
  // repeat_for_each over those creatures with a flip under it, then the destroy.
  for (const r of def.triggers || []) {
    const t = String((r.a && r.a.text) || ''), effs = (r.a && r.a.effects) || [], e0 = effs[0], ob = e0 && e0.target && e0.target.object;
    if (effs.length === 1 && e0.op === 'destroy' && e0.condition && /^whose coin comes up tails$/i.test(String(e0.condition.text || '').trim()) && ob && ob.all
      && /flip a coin for each creature that isn'?t an? [a-z]+(?:, [a-z]+)*,? or (?:an? )?[a-z]+\. destroy each creature whose coin comes up tails\.?$/i.test(t))
      r.a = Object.assign({}, r.a, { effects: [{ op: 'repeat_for_each', n: { kind: 'count', of: Object.assign({}, ob) }, sub: [{ op: 'flip_coin' }] },
        Object.assign({}, e0, { condition: null, target: Object.assign({}, e0.target, { object: Object.assign({}, ob, { text: 'each creature whose coin comes up tails' }) }) })] });
  }
  for (const k of ['activated', 'triggers', 'statics']) for (const r of def[k] || []) {
    const t = String((r.a && r.a.text) || ''), effs = (r.a && r.a.effects) || [];
    if (effs.length && /(?:^|[.:]\s+)the ring tempts you\.?\s*$/i.test(t) && !effs.some(e => /ring tempts you/i.test(String(e.text || ''))))
      r.a = Object.assign({}, r.a, { effects: effs.concat([{ op: 'ring_tempts', text: 'The Ring tempts you.' }]) });
    // (tw a69 game 19, Ringsight: "The Ring tempts you. Search your library for …": an opening sentence dropped the same way)
    else if (effs.length && /^the ring tempts you\.\s+\S/i.test(t) && !effs.some(e => /ring tempts you/i.test(String(e.text || ''))))
      r.a = Object.assign({}, r.a, { effects: [{ op: 'ring_tempts', text: 'The Ring tempts you.' }].concat(effs) });
  }
  require('./copies').parse(def);             // "enter as a copy of …, except it has "…"" (Copycrook)
  require('./read/pump').parse(def);          // P2: what each "gets +N/+N" says (e.rd), read once
  // T326 (Magnigoth Treefolk): "For each basic land type among lands you control, this creature has landwalk of that type." filed as a
  // static repeat_for_each of one landwalk grant: the grant itself (read/grant_keyword.js walkAmong; Game grantStatic adds each walk)
  for (const a of def.abilities || []) if (a && a.kind === 'static' && (a.effects || []).length === 1 && a.effects[0] && a.effects[0].op === 'repeat_for_each' && (a.effects[0].sub || []).length === 1 && a.effects[0].sub[0].op === 'grant_keyword' && /^(?:domain — )?for each basic land type among lands you control, (?:this creature|~) has landwalk of that type\.?$/i.test(String(a.text || '').trim())) a.effects = [Object.assign({}, a.effects[0].sub[0], { rd: undefined })];
  require('./read/repeat_for_each').parse(def);   // P26b: what a "for each" / "N times" effect repeats (e.rd; after read/pump.js turned counted pumps into pumps)
  require('./read/fight').parse(def);             // P26b: who fights whom (e.rd)
  require('./read/proliferate').parse(def);       // P26b: how many times (e.rd)
  require('./read/extra_combat').parse(def);      // P26c: additional combat phases (e.rd)
  require('./read/roll_die').parse(def);          // P26c: dice (e.rd, def.diceAdvantage)
  require('./read/flip_coin').parse(def);         // P26c: coins (e.rd, def.coinThumb)
  require('./read/become_monarch').parse(def);    // P26c: the monarch and the initiative (e.rd)
  require('./read/extra_turn').parse(def);        // P26c: extra turns (e.rd)
  require('./read/skip_step').parse(def);         // P26c: which step / turn is skipped (e.rd, def.skipStatic)
  require('./read/goad').parse(def);              // P26c: what is goaded, for how long (e.rd)
  require('./read/attach').parse(def);            // P25: what is attached to what (e.rd)
  require('./read/gain_control').parse(def);      // P25: who gains control of what, for how long (e.rd)
  require('./read/copy_permanent').parse(def);    // P25b: copy_permanent and clone, every copy wording (e.rd)
  require('./read/lose_game').parse(def);         // P26e: who loses the game (e.rd)
  require('./read/cant_lose').parse(def);         // P26e: who can't lose / can't win the game (e.rd)
  require('./read/win_game').parse(def);          // P26e: who wins the game (e.rd)
  require('./read/extra_trigger').parse(def);    // P55d: '… triggers an additional time' (e.rd.st; rules.js classifyStatic)
  require('./read/venture').parse(def);           // P26f: venture into the dungeon / Undercity (e.rd; def.rdRoomTwice, def.rdDungeonPayoff)
  require('./read/phase_out').parse(def);         // P26f: what phases out, until when (e.rd)
  require('./blank').parse(def);              // "Enchanted creature loses all abilities and is a blue Frog creature with base power and toughness 1/1"
  require('./read/trigger_etb').parse(def);
  for (const ev of ['token_created', 'exiled', 'activates_ability', 'shuffles', 'turn_ends', 'state_trigger', 'connives', 'becomes_attached', 'counter_removed', 'stack_put']) require('./read/trigger_' + ev).parse(def);   // P31f   // T227: connives
  require('./read/trigger_attack').parse(def); // P28: attack / unblocked triggers (rec.a.trigger.rdAtk)
  require('./read/trigger_damage').parse(def); // P30: damage triggers (rec.a.trigger.rdDmg)
  require('./read/trigger_leave').parse(def);  // P27: dies / leaves-the-battlefield / put-into-a-graveyard / sacrifice triggers (rec.a.trigger.rdLeave)
  require('./read/trigger_face').parse(def);   // P47: transforms / turned-face-up heads (rec.a.trigger.rdFace), read at load so the trigger's condition reads (faceCondRead)
  for (const ev of ['upkeep', 'draw_step', 'begin_combat', 'end_step', 'landfall', 'becomes_target', 'draw', 'saga_chapter', 'gains_ability_word_bonus']) require('./read/trigger_' + ev).parse(def);   // P53: saga chapters, the data's catch-all event   // P31: whose step each step trigger hears, read once
  require('./read/trigger_tap').parse(def);    // P31c: becomes tapped / untapped / tapped for mana triggers (rec.a.trigger.rdTap)
  require('./read/trigger_discard').parse(def);   // P31d: discard / cycle triggers (rec.a.trigger.rdDiscard)
  require('./read/trigger_life').parse(def);   // P31c: life gained / lost triggers (rec.a.trigger.rdLife)
  require('./read/trigger_cast_spell').parse(def);   // P29: when each cast trigger fires (who cast what, from where, which spell of the turn), read once    // P12: when each enters trigger fires (who, what, how many, from where), read once
  // "Creatures attacking your opponents and/or planeswalkers they control get +2/+0" (Roar of Resistance): every such creature,
  // not one target (the data files no "all" for it).
  for (const k of ['activated', 'triggers', 'statics']) for (const r of def[k] || []) (function walk(es) { for (const e of es || []) {
    const f = e.target && e.target.object;
    // (T326: "put a flying counter on each creature that convoked it" (Zephyr Singer): the data's object reads "that convoked it", no "all")
    if (f && !f.all && !e.target.n_targets && (/^attacking your opponents\b/i.test(String(f.text || '')) || (/^(?:each creature )?that convoked (?:it|this spell)$/i.test(String(f.text || '')) && /\beach creature that convoked (?:it|this spell)\b/i.test(String(e.text || (r.a && r.a.text) || '')))) && !/\btarget\b/i.test(String(e.text || ''))) e.target = Object.assign({}, e.target, { object: Object.assign({}, f, { all: true }) });
    // (u mix224 g37: Agent Phil Coulson "{T}: Put a +1/+1 counter on each other Hero you control." put one counter on one Hero, a target:
    // the data's object (sub Hero, other) has no "all" and no words; the words say each. Finneas, Ace Archer's "on each other creature
    // you control that's a token or a Rabbit" the same)
    // (tw a422 g59: Ainok Strike Leader, "Sacrifice this creature: Creature tokens you control gain indestructible until end of turn",
    // gave it to one Goblin token: the data's token object has no "all"): a plural "tokens you control gain / get" with no "target" is each one
    // (a2218 g6: Haldir, Lórien Lieutenant's "{5}{G}: Until end of turn, other Elves you control gain vigilance and get +1/+1 …" aimed at one
    // Elf, fourteen times a turn) the same for a plural creature type of ours, in an activated or triggered ability
    if (f && !f.all && !e.target.n_targets && !f.or_self && !f.text && f.controller === 'you' && (e.op === 'grant_keyword' || e.op === 'pump') && (f.token || (k !== 'statics' && (f.sub || []).length))) { const w = String(e.text || '') + ' ' + String((r.a && r.a.text) || '');   // (the pump's own words "get +1/+1 for each …" name no subject: the ability's)
      if (/\b(?:creature tokens|tokens|[A-Z][a-z]+(?:s|ves)) you control (?:each )?(?:gain|get)\b/.test(w.replace(/\b(?:C)reature tokens\b/, 'creature tokens')) && !/\btarget\b/i.test(w)) e.target = Object.assign({}, e.target, { object: Object.assign({}, f, { all: true }) }); }
    if (f && !f.all && !e.target.n_targets && e.op === 'put_counter' && /\bcounters? on each (?!of\b)/i.test(String(e.text || '')) && !/\btarget\b|\bthis way\b/i.test(String(e.text || ''))) e.target = Object.assign({}, e.target, { object: Object.assign({}, f, { all: true }) });
    // (u mix389 g12: Tifa's Limit Break, "Target creature gets +2/+2", cast with no creature on the battlefield: the data's target has
    // no object, so any target, a player too, looked legal (601.2c). One "target <kind>" in the words, not "any target": that kind)
    if (e.target && e.target.n_targets && !e.target.object && (e.target.who === 'any' || !e.target.who)) { const ob = noObjectTarget(e.text); if (ob) e.target = Object.assign({}, e.target, { object: ob }); }
    // (u mix303 g12 and two more: Obscura Charm's "Return target multicolored permanent card with mana value 3 or less from your graveyard
    // to the battlefield tapped" chosen with no such card: the data's target has no count, so none was needed (601.2c))
    // (u mix350 g15: Oviya, Automech Artisan's "You may put a creature or Vehicle card from your hand onto the battlefield" put a Forest
    // onto the battlefield: the data's put from hand has no object, its kinds only in the words): the kinds of those words
    if (e.op === 'play_from_zone' && e.zone_from === 'hand' && e.zone_to === 'battlefield' && !(e.target && e.target.object)) { const ob = handPutKinds(e.text); if (ob) e.target = Object.assign({}, e.target || { who: 'you' }, { object: ob }); }
    if ((e.op === 'reanimate' || e.op === 'return_from_gy') && e.target && !e.target.n_targets && !e.target.up_to && e.target.object && e.target.object.zone === 'graveyard' && !e.target.object.all && noCountTarget(e.text)) e.target = Object.assign({}, e.target, { n_targets: 1 });
    walk(e.sub); if (e.modes && e.modes.options) for (const o of e.modes.options) walk(o);
  } })((r.a && r.a.effects) || []);
  // "Choose one. If you control a commander as you cast this spell, you may choose both instead." (Jeska's Will): the data
  // repeats the modes under the "instead" branch. That branch only widens the choice of the modes before it (effects.js
  // moreModes): the repeated copy is dropped, so the modes exist once.
  for (const k of ['activated', 'triggers', 'statics']) for (const r of def[k] || []) {
    const effs = (r.a && r.a.effects) || [];
    effs.forEach((e, i) => {
      const pm = effs[i - 1];
      if (i && pm.op === 'modal' && e.op === 'branch' && (e.sub || []).length && e.sub.every(x => x.op === 'modal')
        && /,? (?:you may )?choose (?:two|both|one or more|any number) instead\.?$/i.test(String(e.text || '').trim())) e.sub = [];   // (T326 Wail of the Forgotten: "choose one or more instead")
    });
    // …or as a second modal of its own with the condition on it (Drown in Dreams): dropped; the ability text says it (moreModes)
    if (effs.length === 2 && effs[0].op === 'modal' && effs[1].op === 'modal' && effs[1].condition
      && /^if you control an? [a-z]+ as you cast this spell$/i.test(String(effs[1].condition.text || '').trim())
      && /you may choose (?:two|both) instead/i.test(String(r.a.text || ''))) r.a = Object.assign({}, r.a, { effects: [effs[0]] });
  }
  spliceCipherCasualty(def, entry);
  plotOptions(def);
  require('./read/trigger_commits_crime').parse(def);   // P31e: crime heads filed under other events become commits_crime
  require('./read/monstrosity').parse(def);    // P26e: Monstrosity N / X (e.rd), "when it becomes monstrous" triggers
  require('./read/explore').parse(def);       // P26e: who explores, how many times (e.rd; def.exploreUnread)
  require('./read/choose').parse(def);        // P48: what each choice is (e.rd; def.rdChoose: the choices made as it enters)
  require('./read/filter').mark(def);         // P34: a target qualifier no reader reads marks its effect unread (after every part reader)
  ravenousOptions(def);
  def.fuseDef = null;
  if (require('./read/keyword').kw(def, 'fuse') && def.layout === 'split' && def.backDef && !entry.isBack) {   // K6: fuse read (read/keyword.js)
    const L = def, Rt = def.backDef, cost = parseCost('');
    // the fuse reminder filed as a permission ("You may cast one or both halves of this card from your hand."): it is fuse itself
    const fuseLine = r => require('./read/keyword').fuseOwnRecord(r.a);
    L.statics = L.statics.filter(r => !fuseLine(r)); Rt.statics = Rt.statics.filter(r => !fuseLine(r));
    for (const c of [L.cost, Rt.cost]) { cost.generic += c.generic; cost.pips.push(...c.pips); }
    cost.mv = (L.cost.mv || 0) + (Rt.cost.mv || 0);
    def.fuseDef = Object.assign(Object.create(def), {
      name: entry.name, cost, mv: cost.mv, colors: [...new Set((L.colors || []).concat(Rt.colors || []))],
      types: new Set([...L.types, ...Rt.types]), statics: L.statics.concat(Rt.statics), text: [L.text, Rt.text].filter(Boolean).join('\n'),
      keywords: new Map([...L.keywords, ...Rt.keywords]), restrictions: (L.restrictions || []).concat(Rt.restrictions || []),
      additional: (L.additional || []).concat(Rt.additional || []), fused: true, formBase: def, fuseDef: null, backDef: null, otherFaces: [],
    });
  }
  def.awakenDef = null;
  if (def.keywords.has('awaken') && !entry.isBack) {
    const alt = def.alternative.find(a => a.name === 'awaken');
    const kp = String(def.keywords.get('awaken') || '');
    const m = /^(\d+)\s*[—–-]\s*((?:\{[^}]+\})+)/.exec(kp) || /\bawaken (\d+)\s*[—–-]\s*((?:\{[^}]+\})+)/i.exec(String(def.text || ''));
    if (m && alt) {
      const n = +m[1], acost = m[2].toUpperCase();
      alt.cost = alt.cost || acost;
      // the IR's own reading of the awaken clause ("If you cast this spell for {5}{B}{B}, also put four +1/+1 counters …")
      const aw = awakenClause;
      const strip = list => (list || []).filter(e => !aw(e)).map(e => (e.sub ? Object.assign({}, e, { sub: strip(e.sub) }) : e));
      def.statics = def.statics.filter(r => !/^awaken\b/i.test(String(r.a.text || '').trim())).map(r => (r.a.effects ? Object.assign({}, r, { a: Object.assign({}, r.a, { effects: strip(r.a.effects) }) }) : r));
      const eff = { op: 'awaken', n, target: { who: 'you', object: { types: ['land'], controller: 'you' }, n_targets: 1 }, text: `put ${n} +1/+1 counter${n === 1 ? '' : 's'} on target land you control and it becomes a 0/0 Elemental creature with haste. It's still a land.` };
      def.awakenDef = Object.assign(Object.create(def), { statics: def.statics.concat([{ a: { kind: 'static', effects: [eff], text: 'Awaken ' + n }, idx: 'awaken' }]), awakened: true, formBase: def, awakenDef: null, cost: def.cost });
      def.awakenN = n;
    } else def.optUnread = (def.optUnread || []).concat('awaken not read: ' + kp);
  }
}

/** The IR's own reading of an awaken clause ("If you cast this spell for {5}{B}{B}, also put four +1/+1 counters …"): the
 *  keyword's record (def.awakenDef, OPS.awaken) does it; the card lock reads the same test (T300: Ruinous Path). */
function awakenClause(e) { const c = String((e && e.condition && e.condition.text) || ''); return /awaken/i.test(c) || (/^if you cast this spell for (\{|its awaken)/i.test(c)) || /\+1\/\+1 counters on target land you control/i.test(String((e && e.text) || '')); }

/** Deep copy of IR effect data (plain objects and arrays; anything else kept as it is). */
function cloneIR(x) {
  if (Array.isArray(x)) return x.map(cloneIR);
  if (x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype) { const o = {}; for (const k of Object.keys(x)) o[k] = cloneIR(x[k]); return o; }
  return x;
}
const KW_LINE = { splice: /^splice onto\b/i, cipher: /^cipher\b/i, casualty: /^casualty\b/i };
const KW_WORDS = { splice: /splice cost|\bsplice onto\b|add this card'?s effects to/i, cipher: /encoded (?:card|on a creature)|\bcipher\b/i, casualty: /\bcasualty\b|sacrifice a creature with power \w+ or greater\. when you do|when you do, copy this spell/i };
/**
 * Splice (702.47), cipher (702.99), casualty (702.153) (K3). The kernel runs them itself (Game#castable / #cast /
 * #_resolveSpell); the IR's own lines for them (a static "copy_spell", an alternative or additional cost "Splice onto
 * Arcane {1}{R}", a branch "Casualty 1 (…)", a trigger on the encoded creature) are taken out here.
 * - `def.splice` = { onto: 'arcane' | 'instant or sorcery', cost: parseOptCost, text } (unread: def.optUnread).
 * - `def.cipher` = true for an instant or sorcery with cipher.
 * - `def.casualty` = { n: number | 'X', obx } — obx: "The copy isn't legendary and has starting loyalty X" (Ob Nixilis).
 */
function spliceCipherCasualty(def, entry) {
  def.splice = null; def.cipher = false; def.casualty = null;
  const own = String(def.faceText || def.text || '');
  const unread = r => { def.optUnread = (def.optUnread || []).concat(r); };
  const strip = kw => {
    const line = r => KW_LINE[kw].test(String((r.a ? r.a.text : r.text) || '').trim());
    const eff = e => KW_LINE[kw].test(String(e.text || '').trim()) || KW_LINE[kw].test(String((e.condition && e.condition.text) || '').trim()) || KW_WORDS[kw].test(String(e.text || '')) || KW_WORDS[kw].test(String((e.condition && e.condition.text) || ''));
    // a record that is the keyword line goes, unless it also carries other effects (a static holding the whole text box)
    const only = r => line(r) && !(r.a && r.a.effects && r.a.effects.some(e => !eff(e) && e.op !== 'copy_spell' && !(e.op === 'branch' && (e.sub || []).every(z => z.op === 'copy_spell'))));
    for (const k of ['statics', 'triggers', 'replacements', 'activated']) if (def[k]) def[k] = def[k].filter(r => !only(r)).map(r => (r.a && r.a.effects && r.a.effects.some(eff) ? Object.assign({}, r, { a: Object.assign({}, r.a, { effects: r.a.effects.filter(e => !eff(e)) }) }) : r)).filter(r => !(r.a && r.a.effects && !r.a.effects.length && k === 'statics'));
    for (const k of ['additional', 'alternative', 'restrictions']) if (def[k]) def[k] = def[k].filter(r => !line(r) && !KW_WORDS[kw].test(String(r.text || '')));
  };
  if (def.keywords.has('splice') || /(?:^|\n)splice onto\b/i.test(own)) {
    strip('splice');
    // K2: the splice line is read/keyword.js's (rdKw.splice: onto, words); an unread one keeps its old reading (the lock keeps the card out)
    const rk = def.keywords.has('splice') ? require('./read/keyword').kw(def, 'splice') : null;
    const m = rk && rk.onto ? [null, rk.onto === 'arcane' ? 'Arcane' : rk.onto, rk.words] : /(?:^|\n)splice onto (arcane|instant or sorcery)\s*(?:[—–-]\s*)?([^\n(]+)/i.exec(own);
    const cost = m && parseOptCost(m[2].trim());
    if (m && cost) def.splice = { onto: lc(m[1]), cost, text: 'Splice onto ' + m[1] + (/^\{/.test(cost.text) ? ' ' : '—') + cost.text };
    else unread('splice not read: ' + ((/(?:^|\n)(splice onto[^\n(]*)/i.exec(own) || [])[1] || '(none)').trim());
  }
  if (def.keywords.has('cipher') || /(?:^|\n)cipher\b/i.test(own)) {
    strip('cipher');
    // K7: the keyword is read/keyword.js's (rdKw.cipher); a card whose data has no cipher keyword keeps the old reading
    const rk = def.keywords.has('cipher') ? require('./read/keyword').kw(def, 'cipher') : null;
    if (rk || (!def.keywords.has('cipher') && (def.types.has('instant') || def.types.has('sorcery')))) def.cipher = true; else unread('cipher not read: ' + ((def.rdKw && def.rdKw.cipher && def.rdKw.cipher.unread) || 'cipher on a card that is not an instant or sorcery'));
  }
  if (def.keywords.has('casualty') || /(?:^|\n)casualty\b/i.test(own)) {
    strip('casualty');
    const m = /(?:^|\n)casualty (\d+|x)\b/i.exec(own);
    if (!m) unread('casualty not read');
    else if (/^x$/i.test(m[1])) {
      // "Casualty X. The copy isn't legendary and has starting loyalty X." — X is the sacrificed creature's power
      if (/casualty x\. the copy isn'?t legendary and has starting loyalty x\./i.test(own) && def.types.has('planeswalker')) def.casualty = { n: 'X', obx: true };
      else unread('casualty X not read: ' + own.split('\n')[0]);
    } else def.casualty = { n: +m[1] };
  }
}
/**
 * The other forms a card can be cast in, each a def of its own whose `formBase` is the card (Game#move turns a permanent
 * or spell back into its card as it leaves the battlefield or the stack):
 * - bestowDef (702.103): cast for its bestow cost it is an Aura spell with enchant creature, and an Aura enchantment (no
 *   creature types) while attached. Its mana cost and mana value are the card's.
 * - protoDef (702.160, 718.3): the prototype mana cost (so mana value), its colours, power and toughness; everything
 *   else is the card's. Copiable (718.3c): a copy of a prototyped permanent is prototyped too.
 */
function formDefs(def, entry) {
  def.bestowDef = null; def.protoDef = null;
  if (entry.isBack || !def.cost) return;
  if (def.isCreature && def.keywords.has('bestow')) {
    // the keyword line filed as a static of its own ("Bestow {4}{B}": an attach "if you cast this card for its bestow
    // cost"): the engine casts the card in that form itself
    def.statics = def.statics.filter(r => !/^bestow\b/i.test(String(r.a.text || '').trim()));
    def.bestowDef = Object.assign(Object.create(def), {
      types: new Set([...def.types].filter(t => t !== 'creature')), subtypes: ['Aura'], subLc: ['aura'], changeling: false,
      isCreature: false, isAura: true, keywords: new Map([...def.keywords, ['enchant', 'creature']]), bestowed: true, formBase: def, bestowDef: null,
    });
  }
  if (def.keywords.has('prototype')) {
    // P51: the prototype cost and size from read/keyword.js (rdKw.prototype)
    const rp = require('./read/keyword').kw1(def, 'prototype');
    const m = rp ? [null, rp.cost, rp.power, rp.toughness] : null;
    if (m) {
      const cost = parseCost(m[1].toUpperCase());
      const colors = ['W', 'U', 'B', 'R', 'G'].filter(c => cost.pips.some(p => String(p).toUpperCase().includes(c)));
      def.protoDef = Object.assign(Object.create(def), { cost, mv: cost.mv, colors, basePower: +m[2], baseToughness: +m[3], hasPT: true, prototyped: true, formBase: def, protoDef: null, bestowDef: null });
    }
  }
}
/** The def a copy of this permanent copies: a bestowed Aura's status is not copiable (its card is), a prototype is (718.3c). */
const copyFace = d => (d && (d.bestowed || d.becameAura) && d.formBase ? d.formBase : d);   // (tw a31 game 51: Clever Impersonator copying Necromancy: the Aura it became is no copiable value, 707.2)

// Changeling: every creature type. Any subtype word that is not a land, artifact, enchantment or spell type counts.
const NON_CREATURE_SUBS = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'desert', 'gate', 'cave', 'sphere', 'lair', 'locus', 'mine', 'tower', 'power-plant', 'urza\'s', 'town',
  'equipment', 'vehicle', 'treasure', 'food', 'clue', 'blood', 'gold', 'map', 'powerstone', 'incubator', 'fortification', 'contraption', 'attraction', 'junk', 'spacecraft',
  'aura', 'saga', 'class', 'curse', 'shrine', 'cartouche', 'role', 'room', 'case', 'rune', 'background', 'shard', 'arcane', 'trap', 'adventure', 'lesson', 'omen', 'siege',
  // card types and supertypes are never creature types (a changeling is no instant: Maestros Ascendancy's "instant or sorcery")
  'instant', 'sorcery', 'creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle', 'kindred', 'tribal', 'legendary', 'basic', 'snow', 'world']);
class EveryType extends Array {
  static get [Symbol.species]() { return Array; }
  includes(x) { return Array.prototype.includes.call(this, x) || (typeof x === 'string' && !NON_CREATURE_SUBS.has(x)); }
  some(fn) { return Array.prototype.some.call(this, fn); }
}
// "<This card> is every creature type" (Mistform Ultimus) said of the card itself: the sentence's subject is the card (its name, ~,
// "this creature / card / token"). Not reminder text ("… token with changeling. (It is every creature type.)": Black Market
// Connections, Maskwood Nexus, Birthing Boughs counted as Demons, Dwarves, …) and not another permanent's ("Equipped creature
// is every creature type": Amorphous Axe, Runed Stalactite, Arachnoform, Omo). House playtest 23 Dec, A7 / A57.
function selfEveryType(def) {
  const text = String(def.text || '').replace(/\([^)]*\)/g, ' ');
  const nm = String(def.name || '').split(' // ')[0].toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|\\n|\\. )(?:this (?:creature|card|token|permanent|spell)|~|' + nm + '|' + nm.split(',')[0] + ') is every creature type\\b', 'i').test(text);
}
function everyType(subs) { const a = new EveryType(); for (const s of subs) a.push(s); return a; }

function finishDef(def) {
  def.mv = def.cost.mv;
  def.isLand = def.types.has('land');
  def.isCreature = def.types.has('creature');
  def.isPermanent = PERMANENT_TYPES.some(t => def.types.has(t));
  def.isLegendary = def.supertypes.has('legendary');
  def.isAura = def.subtypes.includes('Aura');
  // An Aura that enchants a permanent (not a player, not a card in a graveyard): put into its owner's graveyard when it is
  // attached to nothing (704.5m; Game#sba).
  // (P38c: what it enchants is read once from its printed line, read/keyword.js rdKw.enchant)
  { const en = def.isAura ? require('./read/keyword').enchantOf(def) : null; def.auraNeedsHost = !!(en && en.alts); }
  def.isEquipment = def.subtypes.includes('Equipment');
  def.subLc = def.subtypes.map(lc);
  // P51: changeling (702.73a) and devoid (702.114a) from read/keyword.js (rdKw); "is every creature type" is a static of its own
  if ((def.keywords.has('changeling') && require('./read/keyword').kw1(def, 'changeling')) || selfEveryType(def)) { def.subLc = everyType(def.subLc); def.changeling = true; }
  if (def.keywords.has('devoid') && require('./read/keyword').kw1(def, 'devoid')) def.colors = [];
  // twin a7 (Nearby Planet: "Rangeling (This card is every land type, …)"): a land with every land type (a characteristic, in every zone),
  // so the basic types' mana abilities (305.6, layers.js intrinsicMana); the data's static change_type is these words
  if (def.types.has('land') && /^rangeling\b/im.test(String(def.text || ''))) {
    const LT = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Desert', 'Gate', 'Lair', 'Locus', 'Cave', 'Sphere', 'Town', 'Urza\'s', 'Mine', 'Power-Plant', 'Tower'];
    def.subtypes = [...new Set([...(def.subtypes || []), ...LT])]; def.subLc = [...new Set([...(def.subLc || []), ...LT.map(x => x.toLowerCase())])];
    def.rangeling = true; }
  enterChoiceStatic(def);                       // e2 (Umori): before the abilities are sorted by kind
  castOrCycle(def);                             // e2 (Drownyard Lurker): "When you cast or cycle ~" is two triggers
  phasesInTrigger(def);                         // e2 (King of the Oathbreakers): a phase-in trigger filed as an enters trigger
  conniveFromCounter(def);                      // e2 (Scorpion, Seething Striker): a connive filed as its counter
  mayMissingSac(def);                           // e2 (Pippin's Bravery): the may's sacrifice the data left out
  mustMostStatic(def);                          // e2 (Galactus): an attack requirement filed as a static
  flashPermStatic(def);                         // e2 (Hypersonic Dragon): a cast permission filed only as a restriction record
  auraLockStatic(def);                          // T326 (Prison Sentence): an Aura's attack/block/activate lock filed only as restriction records
  scavengeRecord(def);                          // T326 (Boneyard Mycodrax): a printed "Scavenge {cost}" with no graveyard ability in the data
  ringTemptsHead(def);                          // T326 (Aragorn, Company Leader): a Ring-tempts trigger filed with no trigger
  chooseColorsBranch(def);                      // T326 (Seal of the Guildpact): "As this enters, choose two colors." filed as a bare branch
  enchantLineAlone(def);                        // e2 (Temporal Isolation): "Flash\nEnchant creature" filed as one static
  // trip3 (Hew the Entwood): "Sacrifice any number of lands. Reveal the top X cards …, where X is the number of lands sacrificed this way."
  // filed as an additional cost: the spell's first instruction (read/sacrifice_forced.js 'choose' any; ctx.sacrificedAll counts them)
  if ((def.types.has('sorcery') || def.types.has('instant')) && (def.additional || []).length === 1 && /^sacrifice any number of lands\.?$/i.test(String(def.additional[0].text || '').trim()) && /^sacrifice any number of lands\. reveal the top x cards of your library, where x is the number of lands sacrificed this way\./i.test(String(def.text || '').trim())) {
    const a0 = def.abilities.find(a => a && a.kind === 'static' && /^sacrifice any number of lands\. /i.test(String(a.text || '')));
    if (a0 && !(a0.effects || []).some(e => e && e.op === 'sacrifice_forced')) { a0.effects = [{ op: 'sacrifice_forced', text: 'Sacrifice any number of lands.', target: { who: 'you', object: { types: ['land'], controller: 'you' } } }].concat(a0.effects || []); def.additional = []; }
  }
  // a370 game 10 (Omnipresence): "You may cast spells with mana value less than or equal to the number of creatures you control from
  // your hand without paying their mana costs" filed as a play_from_zone with a condition: Omniscience up to a count (read/cost.js omni)
  for (const a of def.abilities || []) if (a && a.kind === 'static' && /^you may cast spells with mana value less than or equal to the number of creatures you control from your hand without paying their mana costs\.?$/i.test(String(a.text || '').trim())) a.effects = [{ op: 'cost_reduction', text: a.text }];
  // trip3 (Rhuk, Hexgold Nabber): "Whenever an equipped creature you control other than ~ attacks or dies, …" filed as an attack trigger
  // only: its dies half, the same ability as its own record (read/trigger_attack.js pair 'dies'; read/trigger_leave.js pair 'attack')
  for (const a of def.abilities.slice()) {
    if (!attackDiesHalf(a)) continue;
    if (def.abilities.some(b => b && b !== a && b.kind === 'triggered' && b.trigger && b.trigger.event === 'dies' && String(b.text || '') === String(a.text || ''))) continue;
    def.abilities.push(Object.assign({}, a, { trigger: Object.assign({}, a.trigger, { event: 'dies' }) }));
  }
  def.statics = []; def.triggers = []; def.activated = []; def.manaAbilities = []; def.replacements = [];
  def.loyaltyAbilities = []; def.handAbilities = []; def.gyAbilities = []; def.cmdAbilities = []; delete def.exileAbilities; def.ninjutsu = null;
  // T223: a Vehicle is a creature only while crewed (Game#isCreature) when it HAS crew (702.122); one with no crew keyword becomes a
  // creature only by its own words (Weatherlight Compleated's phyresis counters, Phantom Train, Honeymoon Hearse): a plain artifact
  // to the engine, its change_type making it a creature (before, it was "never crewed" and could never be one)
  def.isVehicle = def.subtypes.includes('Vehicle') && !def.types.has('creature') && !!(def.keywords && def.keywords.has && def.keywords.has('crew'));
  def.inherits = null;   // "… has all activated abilities of …": read by read/grant_ability.js inheritOf (P24b)
  def.isPlaneswalker = def.types.has('planeswalker');
  { const rc = def.isVehicle && def.keywords.has('crew') ? require('./read/keyword').kw1(def, 'crew') : null; def.crew = rc ? rc.param || null : null; }   // P51: read/keyword.js rdKw.crew
  // Sneak {cost}: cast for it by returning an unblocked attacker you control to hand during the declare blockers step;
  // it enters tapped and attacking — the ninjutsu swap (Game#ninjutsu), cast.
  if (def.keywords.has('sneak')) { const rs = require('./read/keyword').kw1(def, 'sneak'); if (rs && rs.cost) def.ninjutsu = { cost: parseCost(rs.cost), sneak: true }; }   // K6b: the cost read/keyword.js reads (unread: never cast this way)
  // P55: ninjutsu / commander ninjutsu {cost} (702.49) from read/keyword.js rdKw, whether or not the card data spelled the
  // ability out (Fallen Shinobi's data has none); the data's own copy of the ability is dropped below (rd.elsewhere 'ninjutsu').
  // An unread ninjutsu line: no ninjutsu, and Game#audit records the gap.
  for (const k of ['commander ninjutsu', 'ninjutsu']) if (!def.ninjutsu && def.keywords.has(k)) {
    const r = require('./read/keyword').kw1(def, k);
    if (r && r.cost) def.ninjutsu = { cost: parseCost(r.cost), commander: k === 'commander ninjutsu' };
  }
  // Ninja Teen: "Creature cards in your graveyard have sneak {3}{B}. You may cast creature spells from your graveyard using their sneak abilities."
  { const gs = /creature cards in your graveyard have sneak ((?:\{[^}]+\})+)/i.exec(def.text || ''); def.gySneak = gs ? { cost: parseCost(gs[1]) } : null; }
  // e2 (Rockalanche): an instant or sorcery whose first printed line is "Earthbend N" / "Earthbend X, where X is …" and whose
  // data holds no effect at all: the spell's ability from those words (read/earthbend.js marks it as it reads it)
  if ((def.types.has('instant') || def.types.has('sorcery')) && !def.abilities.some(a => a && (a.effects || []).length)) {
    const l0 = String(def.faceText || def.text || '').split('\n')[0].replace(/\s*\([^)]*\)/g, '').trim();
    const m = /^(earthbend (?:\d+|x)(?:, where x is [^.]+)?)\.$/i.exec(l0);
    if (m) { const n = /^earthbend (\d+)/i.exec(m[1]); def.abilities.push({ kind: 'static', text: m[1] + '.', effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: n ? { kind: 'fixed', value: +n[1] } : { kind: 'variable', formula: m[1].replace(/^earthbend x, where x is /i, '') }, target: { who: 'any', object: { controller: 'you', types: ['land'] }, n_targets: 1 }, text: m[1] + '.' }] }); }
  }
  // c5c34c (Sutured Ghoul, printed */*): the data dropped its CDA "Sutured Ghoul's power is equal to the total power of the exiled cards
  // and its toughness is equal to their total toughness."; made here from the card's words (read/set_pt.js cda exiled_total)
  { const cl = String(def.text || '').split('\n').map(x => x.trim()).find(x => /^[^.]+'s power is equal to the total power of the exiled cards and its toughness is equal to their total toughness\.?$/i.test(x));
    if (cl && !def.abilities.some(a => a && (a.effects || []).some(e => e && e.op === 'set_pt'))) def.abilities.push({ kind: 'cda', text: cl, effects: [{ op: 'set_pt', text: cl }] }); }
  // e2 (Greymond, Avacyn's Stalwart): "As ~ enters, choose two abilities from among A, B, and C. <Subject> have each of the chosen
  // abilities." filed as a static holding a modal of grant_keyword: one grant per ability, each only while it was chosen as this
  // entered (read/choose.js 'keywords', obj.chosenKws; Game#chars)
  for (const a of def.abilities) {
    const es = a && a.kind === 'static' && a.effects, md = es && es.length === 1 && es[0] && es[0].op === 'modal' && es[0].modes;
    if (!md || !/^as .+? enters, choose (?:one|two|three|an?) abilit(?:y|ies) from among [a-z ,]+\. [^.]+ ha(?:ve|s) each of the chosen abilities\.?$/i.test(String(a.text || '').trim())) continue;
    const opts = (md.options || []).map(o => [].concat(o));
    if (!opts.length || !opts.every(o => o.length === 1 && o[0] && o[0].op === 'grant_keyword' && o[0].keyword)) continue;
    a.effects = opts.map(o => Object.assign({}, o[0], { chosenOnly: true, text: String(a.text).replace(/^[^.]+\.\s*/, '') }));
  }
  // T326 (Grip of Chaos): "Whenever a spell or ability is put onto the stack, …" filed as two records (a cast trigger and an activation
  // trigger): one trigger of the stack_put event (read/trigger_stack_put.js; Table#push / Table#collect), its condition kept
  { const sp = def.abilities.filter(a => a && a.kind === 'triggered' && /^whenever a spell or ability is put onto the stack, /i.test(String(a.text || '').trim()));
    if (sp.length) { sp[0].trigger = { event: 'stack_put', controller_scope: 'any', condition: (sp[0].trigger && sp[0].trigger.condition) || null }; if (sp.length > 1) def.abilities = def.abilities.filter(a => !sp.slice(1).includes(a)); } }
  let level = 0;                                     // Class enchantments: abilities after "Level N" need that level
  // T88: an amass effect with no words of its own reads its ability's (read/keyword.js amassOf, cached on the effect)
  { const RK = require('./read/keyword'), walkA = (a, es) => { for (const e of es || []) { if (e && typeof e === 'object') RK.amassOf(e, a); if (e && e.sub) walkA(a, e.sub); } };
    for (const a of def.abilities) if (a && /\bamass/i.test(String(a.text || ''))) walkA(a, a.effects); }
  // c5c34c (Ultra Magnus, Armored Carrier): "Whenever ~ attacks, attacking creatures you control gain indestructible until end of turn. If
  // those creatures have total power 8 or greater, …": "those creatures" are the attacking creatures you control; the condition says
  // so in its own words (read/branch.js total_power atk), "those creatures" alone stays unread
  for (const a of def.abilities) {
    if (!a || a.kind !== 'triggered' || !/\battacking creatures you control gain [^.]*\. if those creatures have total power \d+ or greater\b/i.test(String(a.text || ''))) continue;
    (function walk(es) { for (const e of es || []) { if (!e || typeof e !== 'object') continue;
      const m = e.condition && /^if those creatures have total power (\d+) or greater$/i.exec(String(e.condition.text || '').trim());
      if (m) e.condition = Object.assign({}, e.condition, { text: 'If attacking creatures you control have total power ' + m[1] + ' or greater', rd: undefined });
      walk(e.sub); walk([].concat(e.then || [])); walk([].concat(e.else || [])); } })(a.effects);
  }
  def.abilities.forEach((a, idx) => {
    // c5 (Jetfire, Ingenious Scientist): "…: Target player adds that much {C}." filed as a mana ability: it targets, so it is not one
    // (605.1a); an activated ability that uses the stack, as Radiant Lotus's
    if (a && a.kind === 'mana' && a.cost && /^[^"]*?:\s*target player adds\b/i.test(String(a.text || ''))) a.kind = 'activated';
    const rec = { a, idx };
    // c5c34c (Circling Vultures): "You may discard this card any time you could cast an instant.": from the hand, at instant speed, a
    // 'Discard this card' cost with no effect (read/activated.js rd.zone 'hand'); the static stays as it is (read/discard.js 'hand_ability')
    if (a && a.kind === 'static' && /^you may discard this card any time you could cast an instant\.?$/i.test(String(a.text || '').trim()))
      def.handAbilities.push({ a: { kind: 'activated', cost: { other: 'Discard this card' }, activation_limit: 'any_time', effects: [], text: 'Discard this card: (you may discard it any time you could cast an instant)' }, idx: 'dself' });
    // "Sacrifice this creature" filed as an unread cost (Caustic Caterpillar, Seal of Cleansing): the sacrifice-itself cost
    if (a.cost && !a.cost.sacrifice && /^sacrifice (this|~) ?(creature|enchantment|artifact|permanent|land|equipment|aura|vehicle)?$/i.test(String(a.cost.other || '').trim())) a.cost = Object.assign({}, a.cost, { sacrifice: { or_self: true }, other: null });
    // (q2, q's open item: Geralf, Visionary Stitcher's "{U}, {T}, Sacrifice another nontoken creature" filed without the "nontoken",
    // so a Zombie token it made paid for the next one): a one-permanent sacrifice cost whose printed words say "nontoken" is of a
    // nontoken permanent (filter token: false)
    if (a.cost && a.cost.sacrifice && a.cost.sacrifice.token == null && !a.cost.sacrifice.or_self && /^[^:"]*\bsacrifice (?:a|an|another) nontoken [a-z]+[^:"]*:/i.test(String(a.text || ''))) a.cost = Object.assign({}, a.cost, { sacrifice: Object.assign({}, a.cost.sacrifice, { token: false }) });
    const c = a.cost || {}, other = String(c.other || '').trim();
    // "{2}{R}: Level 2": in the cost, or (newer IR) as the whole ability text with a level counter as its effect
    const lvl = /^level (\d+)$/i.exec(other) || (a.kind === 'activated' && /^(?:\{[^}]+\})+: level (\d+)\.?$/i.exec(String(a.text || '').trim()));
    if (lvl) {
      level = +lvl[1]; rec.levelUp = level;
      // Gaining a level is an activated ability that uses the stack (716.2a): its effect (the IR's "Level N", or one made here
      // for IR that files the level in the cost) sets the level as it resolves (effects.js put_counter).
      if (!(a.effects || []).some(e => e.op === 'put_counter' && e.counter_kind === 'level')) rec.a = Object.assign({}, a, { effects: [{ op: 'put_counter', counter_kind: 'level', target: { who: 'you', object: { or_self: true } }, text: 'Level ' + level }] });
      def.activated.push(rec); return;
    }
    if (level > 1) rec.minLevel = level;
    const loy = def.isPlaneswalker && a.kind === 'activated' ? /^([+\-−–]?)\s*(\d+|x)$/i.exec(other) : null;
    // T21: "−X" (606.4, 107.3): rec.loyalty NaN and rec.loyaltyX -1; X is chosen as it is activated (Game#activateLoyalty)
    if (loy) { rec.loyalty = /x/i.test(loy[2]) ? NaN : (loy[1] && loy[1] !== '+' ? -1 : 1) * +loy[2]; if (/x/i.test(loy[2])) rec.loyaltyX = loy[1] && loy[1] !== '+' ? -1 : 1; def.loyaltyAbilities.push(rec); return; }
    // P55: the ninjutsu ability (read/activated.js rd.elsewhere 'ninjutsu'); its cost from read/keyword.js rdKw (an unread
    // ninjutsu line: no ninjutsu, Game#audit records the gap)
    if (a.kind === 'activated' && require('./read/activated').read(a, def).elsewhere === 'ninjutsu') return;   // the keyword's (def.ninjutsu above)
    // Where it works from (P11, read/activated.js rd.zone): "Discard this card" / cycling / channel from the hand; "Exile this card
    // from your graveyard", "{2}{B}: Return this card from your graveyard to your hand" (and Postmortem Professor's "Exile an instant or
    // sorcery card from your graveyard" with it) from the graveyard; Derevi's "Put Derevi onto the battlefield from the command zone".
    if (a.kind === 'activated') {
      const rz = require('./read/activated').read(a, def);
      if (rz.zone === 'hand') { def.handAbilities.push(rec); return; }
      if (rz.zone === 'exile') { rec.gyKeep = true; (def.exileAbilities = def.exileAbilities || []).push(rec); return; }   // T3 (Torrent Elemental; only on a card that has one)
      if (rz.zone === 'graveyard' || rz.zone === 'command') { if (rz.gyKeep) rec.gyKeep = true; if (rz.gyExileKinds) rec.gyExileKinds = rz.gyExileKinds; if (rz.gyExileN) rec.gyExileN = rz.gyExileN; (rz.zone === 'command' ? def.cmdAbilities : def.gyAbilities).push(rec); return; }
    }
    // T249 (Clamavus: "Each creature you control gets +1/+1 for each +1/+1 counter on it", its "for each …" filed as the pump's
    // condition): the amount's own words (read/pump.js rd.n counts them), not a true / false
    if (a.kind === 'static') for (const e of a.effects || []) {
      const ct = e && e.op === 'pump' && e.condition && String(e.condition.text || '').trim().replace(/\.$/, '').toLowerCase();
      if (ct && /^for each [^.]+$/.test(ct) && String(e.text || '').trim().replace(/\.$/, '').toLowerCase().endsWith(' ' + ct)) e.condition = null; }
    // trip3 (Thriving Skyclaw: "you may pay {E}{E}{E}. If you do, put a +1/+1 counter on it" with the condition filed as "you pay
    // {E}{E}{E}"): the printed words (read/branch.js "you may pay … if you do"), as its siblings have them
    for (const e of a.effects || []) { const pm = e && e.condition && /^you pay ((?:\{e\})+)$/i.exec(String(e.condition.text || '').trim());
      if (pm && new RegExp('\\byou may pay ' + pm[1].replace(/[{}]/g, '\\$&') + '\\. if you do\\b', 'i').test(String(a.text || ''))) e.condition = Object.assign({}, e.condition, { text: 'you may pay ' + pm[1] + '. If you do' }); }
    // trip3 (Beckoning Will-o'-Wisp: "Creatures attacking the last chosen player get +1/+0", its subject filed as the static's condition
    // too): the subject is the applies_to filter's (its text), not a true / false
    if (a.kind === 'static' && a.applies_to && a.applies_to.text) for (const e of a.effects || []) {
      const ct = e && e.condition && String(e.condition.text || '').trim().replace(/\.$/, '').toLowerCase(), at = String(a.text || '').trim().toLowerCase();
      if (ct && ct.endsWith(' ' + String(a.applies_to.text).trim().toLowerCase()) && /^[a-z]+s$/.test(ct.split(' ')[0]) && new RegExp('^' + ct.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' (?:get|have) ').test(at)) e.condition = null; }
    // t326 (Deadly Wanderings: "As long as you control exactly one creature, that creature gets +2/+0 and has deathtouch and lifelink.",
    // its subject filed as "that creature, while you control exactly one creature"): the condition says it; the subject is the
    // creature you control, as Homicidal Seclusion's data has it
    if (a.kind === 'static' && a.applies_to && /^that creature, while you control exactly one creature$/i.test(String(a.applies_to.text || '').trim()) && /^as long as you control exactly one creature, that creature /i.test(String(a.text || '').trim())) { a.applies_to = Object.assign({}, a.applies_to); delete a.applies_to.text; }
    // T15: "At the beginning of each of your postcombat main phases, …" filed as a static (Sphinx of the Second Sun): a main
    // phase trigger (read/trigger_main_phase.js), not a static (a static would never do it)
    if (a.kind === 'static' && !a.trigger && /^at the beginning of each of your (?:(?:pre|post)combat )?main phases?, /i.test(String(a.text || '').trim())) { a.kind = 'triggered'; a.trigger = { event: 'turn_begins', controller_scope: 'you', condition: null }; }
    // (a349, Vigorous Charge: "Target creature gains trample until end of turn. Whenever that creature deals combat damage this turn, if
    // this spell was kicked, you gain life equal to that damage." filed as a gain_life whose condition is the trigger's head): the kicked
    // spell's turn-long trigger on the creature it aimed at (read/grant_ability.js turn_trigger, bound 'that')
    { const es = a.effects || [], ix = es.findIndex(x => x && x.op === 'gain_life' && x.condition && /^whenever that creature deals combat damage this turn, if this spell was kicked$/i.test(String(x.condition.text || '').trim()));
      if (a.kind === 'static' && ix > 0 && /\byou gain life equal to that damage\.?$/i.test(String(a.text || '').trim()) && es.slice(0, ix).some(x => x && x.target && x.target.n_targets))
        a.effects = es.slice(0, ix).concat([{ op: 'branch', condition: { text: 'if this spell was kicked' }, sub: [{ op: 'grant_ability', target: { who: 'any', object: { types: ['creature'], text: 'that creature' } }, duration: 'eot', granted: { kind: 'triggered', event: 'deal_combat_damage' },
          sub: [{ op: 'gain_life', n: { kind: 'variable', formula: 'that much' }, target: { who: 'you' } }], text: 'Whenever that creature deals combat damage this turn, you gain that much life.' }] }], es.slice(ix + 1)); }
    // (a387, Borg Queen, Perfection Manifest: "When Borg Queen enters, assimilate target creature card from an opponent's graveyard. (Put it
    // onto the battlefield under your control with a +1/+1 counter. It's a Borg artifact creature …)" filed as the reminder's three steps,
    // the type change unread): the one assimilate return (read/reanimate.js rd.assimilate does the counter and the type)
    { const es = a.effects || [], am = /(?:^|, |\. )(assimilate target [a-z ,'-]+?card from [a-z ,'-]+?graveyard)\.?$/i.exec(String(a.text || '').replace(/\s*\([^)]*\)/g, '').trim());
      if (am && es.length === 3 && es[0] && es[0].op === 'reanimate' && /^put it onto the battlefield under your control$/i.test(String(es[0].text || '').trim()) && es[1] && es[1].op === 'put_counter' && /^with a \+1\/\+1 counter$/i.test(String(es[1].text || '').trim()) && es[2] && es[2].op === 'change_type' && /^it'?s a borg artifact creature and loses all other creature types\.?$/i.test(String(es[2].text || '').trim()))
        a.effects = [Object.assign({}, es[0], { text: am[1] })]; }
    // (Queen's Bay Paladin, Rite of the Moth): "return [up to one] target … card from your graveyard to the battlefield with a finality
    // counter on it" filed with a put_counter of its own target (a battlefield Vampire / creature): the counter is the return's rider
    // (read/put_counter.js with_return, put on the card as it enters), no second target: with no card returned it went on another creature
    { const es = a.effects || [];
      for (let i = 1; i < es.length; i++) { const e = es[i], p = es[i - 1];
        if (e && e.op === 'put_counter' && p && p.op === 'reanimate' && e.target && e.target.n_targets && /^with (?:a|an|one|two|three|\d+) [a-z0-9+/-]+ counters? on (?:it|them)\.?$/i.test(String(e.text || '').trim())) es[i] = Object.assign({}, e, { target: { who: 'you' } }); } }
    // (a832 g28, Earl of Squirrel): "Squirrellink (Damage dealt by this creature also causes you to create that many 1/1 green Squirrel
    // creature tokens.)" filed as a deals_damage trigger whose text is the keyword alone: its reminder's words, a trigger of its own damage
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'deals_damage' && /^[a-z]+link$/i.test(String(a.text || '').trim())) {
      const lm = new RegExp('(?:^|\\n)' + String(a.text).trim() + ' \\(damage dealt by this creature also causes you to ([^()]+?)\\.\\)', 'i').exec(String(def.text || ''));
      if (lm) a.text = 'Whenever this creature deals damage, ' + lm[1] + '.'; }
    // (a355, Robot Domination: "Whenever one or more creature cards are put into your graveyard from anywhere, …" filed under dies): a card
    // put into a graveyard from anywhere is the mill event's head (read/trigger_mill.js), not a creature dying
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'dies' && /^whenever one or more creature cards are put into (?:your|an opponent's) graveyard from anywhere, /i.test(String(a.text || '').trim()))
      a.trigger = Object.assign({}, a.trigger, { event: 'mill', subject: Object.assign({}, a.trigger.subject || {}, { text: undefined }) });
    // e3e415 (Seek): "Search target opponent's library for a card and exile it. You gain life equal to its mana value. Then that
    // player shuffles." filed as one search_library effect of the last sentence's words: the search (read/search_library.js reads the
    // first sentence), then the life (its mana value: the exiled card, ctx.last; as The Aesir Escape Valhalla's data has it)
    { const sk = /^(search target opponent's library for a card and exile it)\. you gain life equal to its mana value\. (then that player shuffles)\.?$/i.exec(String(a.text || '').trim());
      if (sk && (a.effects || []).length === 1 && a.effects[0].op === 'search_library') a.effects = [a.effects[0],
        { op: 'gain_life', n: { kind: 'variable', formula: 'its mana value' }, target: { who: 'you' }, text: 'You gain life equal to its mana value.' }]; }
    // e3e415 (Afterburner Expert): "Whenever you activate an exhaust ability, …" filed under gains_ability_word_bonus: an
    // activates_ability trigger (read/trigger_activates_ability.js kinds ['exhaust'])
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'gains_ability_word_bonus' && /^whenever you activate an exhaust ability, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'activates_ability', subject: null, condition: null });
    // T93: "Whenever you expend N, ..." filed under gains_ability_word_bonus (Wandertale Mentor, Roughshod Duo, Bark-Knuckle
    // Boxer): you expend N as you spend your Nth total mana to cast spells in a turn: a cast_spell trigger (read/trigger_cast_spell.js
    // rd.expend, Game#cast evt.expend), whose restating condition that reader claims.
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'gains_ability_word_bonus' && /^whenever you expend \d+, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'cast_spell', subject: null, controller_scope: 'you', rdAwb: undefined });
    // T243: "When you have 30 or more life, flip Rune-Tail." filed under lifegain (Rune-Tail, Kitsune Ascendant): a state
    // trigger (603.8; state-triggers.js "you have N or more / less life"), not a life-gain event
    if (a.kind === 'triggered' && a.trigger && ['lifegain', 'lifeloss', 'life'].includes(a.trigger.event) && /^when you have \w+ or (?:more|less) life, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'state_trigger', subject: null });
    // e3 (Pirate Ship): "When you control no Islands, sacrifice this creature." filed under the sacrifice event: a state trigger
    // (603.8; state-triggers.js "you control no <kind>")
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'sacrifice' && /^when you control no [a-z ]+, sacrifice (?:this creature|~)\.?$/i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'state_trigger', subject: null });
    // e3 (Porphyry Nodes): "When there are no creatures on the battlefield, sacrifice this enchantment." filed under turn_ends: a
    // state trigger (603.8; state-triggers.js "there are no <kind> on the battlefield")
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'turn_ends' && /^when there are no [a-z]+ on the battlefield, sacrifice (?:this (?:creature|enchantment|artifact|permanent)|~)\.?$/i.test(String(a.text || '').trim())) {
      a.trigger = Object.assign({}, a.trigger, { event: 'state_trigger', subject: null });
      // (its sacrifice's words in the data carry a "state trigger: … when …" wrapper: the sacrifice alone)
      for (const e of a.effects || []) if (e && e.op === 'sacrifice_forced' && /^state trigger: (sacrifice [^,]+?) when /i.test(String(e.text || ''))) e.text = /^state trigger: (sacrifice [^,]+?) when /i.exec(e.text)[1];
    }
    // e3 (Soulflayer): "If a creature card with flying was exiled with this creature's delve ability, this creature has flying. The same
    // is true for first strike, …" filed as branches around one-turn keyword grants: each is a static grant of that keyword under that
    // condition for its own keyword (read/branch.js delved_kw; filter.js reads obj.delved)
    if (a.kind === 'static' && Array.isArray(a.effects) && a.effects.length && a.effects[0] && a.effects[0].op === 'branch' && a.effects[0].condition && /^if a creature card with flying was exiled with this creature's delve ability$/i.test(String(a.effects[0].condition.text || '').trim())
      && a.effects.every(b => b && b.op === 'branch' && Array.isArray(b.sub) && b.sub.length === 1 && b.sub[0] && b.sub[0].op === 'grant_keyword' && b.sub[0].keyword)) {
      a.effects = a.effects.map(b => { const kw = String(b.sub[0].keyword).toLowerCase(), x = Object.assign({}, b.sub[0], { condition: { text: 'if a creature card with ' + kw + " was exiled with this creature's delve ability" } }); delete x.rd; return x; });
    }
    // T243: "Whenever you win a coin flip, …" filed under counter_placed (Chance Encounter): the coin-flip event
    // (read/trigger_state_trigger.js form 'coin'), not a counter
    // mix118 (Sculpted Sunburst): "Choose a creature you control, then each opponent chooses a creature they control with equal or lesser
    // power. If you chose a creature this way, exile each creature not chosen by any player this way." filed as the branch alone: the
    // choice first (read/choose.js spared_le), then the branch on it ("if you do": the choice was made)
    { const sm = /^choose a creature you control, then each opponent chooses a creature they control with equal or lesser power\./i.exec(String(a.text || '').trim());
      if (sm && a.effects && a.effects.length === 1 && a.effects[0] && a.effects[0].op === 'branch' && /^if you chose a creature this way$/i.test(String((a.effects[0].condition && a.effects[0].condition.text) || '').trim()))
        a.effects = [{ op: 'choose', text: sm[0].replace(/\.$/, '') }, Object.assign({}, a.effects[0], { condition: { text: 'If you do' } })]; }
    // T326 (The Toymaker's Trap): the secret number and the guess are in the ability's words only; its branches read the guess
    { const gm = /secretly choose a number between \d+ and \d+ that hasn'?t been chosen\. if you do, an opponent guesses which number you chose, then you reveal the number you chose\./i.exec(String(a.text || ''));
      if (gm && a.effects && !a.effects.some(e => e && e.op === 'choose')) a.effects = [{ op: 'choose', text: gm[0] }].concat(a.effects); }
    // (T326 Setzer, Wandering Gambler: filed as deal_combat_damage, the Vehicle line's event, too: any event but its own)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event !== 'state_trigger' && /^whenever (?:you|a player) (?:wins?|loses?) a coin flip, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'state_trigger', subject: null });   // (c5c34c: and loses, Karplusan Minotaur)
    // e2 (Zidane, Tantalus Thief): "Whenever an opponent gains control of a permanent from you, …" filed as a leaves trigger: a change of
    // control is no leaving (read/trigger_state_trigger.js 'opp_took' hears Game#takeControl's lost_control)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event !== 'state_trigger' && /^whenever an opponent gains control of a permanent from you, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'state_trigger', subject: null });
    // tw a2278 (Elusen, the Giving): "Whenever a player donates a permanent to another player, the donating player draws a card, …":
    // a change of control (read/trigger_state_trigger.js 'donated' hears Game#takeControl's donated); "the donating player" is the
    // player the event is about ("that player": the forwarded event's evt.opp, or you)
    if (a.kind === 'triggered' && /^whenever a player donates a permanent to another player, /i.test(String(a.text || '').trim()) && Array.isArray(a.effects)) {
      if (!a.trigger || a.trigger.event !== 'state_trigger') a.trigger = Object.assign({}, a.trigger, { event: 'state_trigger', subject: null });
      a.effects = a.effects.map(e => e && typeof e.text === 'string' && /^the donating player /i.test(e.text) ? Object.assign({}, e, { text: e.text.replace(/^the donating player /i, 'that player ') }) : e);
    }
    // c5c34c (Risky Move): "When you gain control of this enchantment from another player, …" filed as an upkeep trigger (the line
    // before it): a change of control (read/trigger_state_trigger.js 'gained_control' hears Game#takeControl's gained_control)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event !== 'state_trigger' && /^when you gain control of this (?:enchantment|creature|artifact|permanent) from another player, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'state_trigger', subject: null });
    // c5c34c (Mindlink Mech): 'Whenever this Vehicle becomes crewed for the first time each turn, …' filed with no trigger and its head as the
    // effect's condition: the data's shape for that head (Mighty Servant of Leuk-o), which read/keyword.js crewedTriggers makes becomes_crewed
    if (a.kind === 'triggered' && !(a.trigger && a.trigger.event) && /^whenever this vehicle becomes crewed for the first time each turn, /i.test(String(a.text || '').trim())) {
      a.trigger = { event: 'activates_ability', subject: { or_self: true, text: 'this Vehicle becomes crewed for the first time each turn' }, controller_scope: 'you', once_each_turn: true, condition: null };   // (Mighty Servant of Leuk-o's shape)
      if (Array.isArray(a.effects)) a.effects = a.effects.map(x => (x && x.condition && /^whenever this vehicle becomes crewed for the first time each turn$/i.test(String(x.condition.text || '').trim()) ? Object.assign({}, x, { condition: undefined }) : x));
    }
    // c5 (Battlefield Scavenger): 'Whenever you exert a creature, …' filed as an attack trigger with its head as the condition: exerting
    // (read/trigger_state_trigger.js 'exerts' hears Game's 'exerts')
    if (a.kind === 'triggered' && a.trigger && a.trigger.event !== 'state_trigger' && /^whenever you exert a creature, /i.test(String(a.text || '').trim())) a.trigger = { event: 'state_trigger', subject: null, condition: null, once_each_turn: false, controller_scope: 'you' };
    // c5c34c (Curator of Sun's Creation): 'Whenever you discover, …' filed under another event: discovering (read/trigger_state_trigger.js
    // 'discovered' hears effects.js discover's 'discovered'), its once-each-turn kept
    if (a.kind === 'triggered' && /^whenever you discover, /i.test(String(a.text || '').trim()) && !(a.trigger && a.trigger.event === 'state_trigger')) a.trigger = { event: 'state_trigger', subject: null, condition: null, once_each_turn: /\bthis ability triggers only once each turn\.?$/i.test(String(a.text || '').trim()) || undefined };
    // house replay 20261233 (G'raha Tia, Scion Reborn at 4 life: "can't pay 6 life", then the Hero token made anyway): "you may pay X
    // life … If you do, create … and put X +1/+1 counters on it" filed as one branch on the may-pay, its payment the first step: the
    // steps after the payment hang on it ("If you do": a branch read 'did', ctx.prevDid of the payment)
    for (const x of a.effects || []) if (x && x.op === 'branch' && /^if you do\b/i.test(String(x.text || '').trim()) && /^you may pay\b[^.]*\blife\b/i.test(String((x.condition && x.condition.text) || '').trim()) && (x.sub || []).length > 1 && x.sub[0] && x.sub[0].op === 'lose_life' && !(x.sub[1] && x.sub[1].op === 'branch' && x.sub[1].condition && /^if you do$/i.test(String(x.sub[1].condition.text || ''))))
      x.sub = [x.sub[0], { op: 'branch', condition: { text: 'If you do' }, sub: x.sub.slice(1), text: x.text }];
    // T326 (Setzer, Wandering Gambler): "…, flip a coin." filed as a branch on the words "flip a coin" with nothing under it: the flip
    // itself (read/flip_coin.js 'one'; what a won flip does is another trigger's, "whenever you win a coin flip")
    if (a.effects && a.effects.length === 1 && a.effects[0] && a.effects[0].op === 'branch' && !(a.effects[0].sub || []).length && /^(?:you may )?flip a coin\.?$/i.test(String((a.effects[0].condition && a.effects[0].condition.text) || '').trim())) a.effects = [{ op: 'flip_coin', text: String(a.effects[0].condition.text).trim() }];
    // T149: "Whenever one or more <type> cards leave your graveyard ..." filed as ltb (Thran Vigil, Dredger's Insight): a card
    // leaving a graveyard is the leaves_graveyard event (read/trigger_leaves_graveyard.js), not a permanent leaving the battlefield
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'ltb' && /^whenever (?:one or more|an?) [a-z/ ]*cards? leaves? (?:your|an opponent's) graveyard\b/i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'leaves_graveyard', subject: null });
    // T326 (Golgari Brownscale): "When this card is put into your hand from your graveyard, …" filed with no event and its head as the
    // condition: the card leaving your graveyard for your hand (read/trigger_leaves_graveyard.js self, to 'hand'; Game#move queues it
    // with the card itself, now in your hand, as its source)
    if (a.kind === 'triggered' && !(a.trigger && a.trigger.event) && /^when this card is put into your hand from your graveyard, /i.test(String(a.text || '').trim())) {
      a.trigger = Object.assign({}, a.trigger || {}, { event: 'leaves_graveyard', subject: null });
      // (the data's copy of the head as the effect's condition: the trigger's own event)
      if (Array.isArray(a.effects)) a.effects = a.effects.map(x => (x && x.condition && /^when this card is put into your hand from your graveyard$/i.test(String(x.condition.text || '').trim()) ? Object.assign({}, x, { condition: undefined }) : x));
    }
    // T326 (Dutiful Knowledge Seeker): "Whenever one or more cards are put into a library from anywhere, …" filed as searches_library
    // with its own words as the condition: Wan Shi Tong's mill-filed trigger (read/trigger_mill.js 'to_library')
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'searches_library' && /^whenever one or more cards are put into a library from anywhere, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'mill', subject: { all: true }, condition: null });
    // T344: "Whenever players finish voting, …" (701.38; Erestor of the Council, Model of Unity, Grudge Keeper) filed with no trigger:
    // the votes_finished event every seat hears when a vote ends (effects.js voteAt)
    // (Grudge Keeper, Model of Unity: filed as gains_ability_word_bonus)
    if (a.kind === 'triggered' && (!a.trigger || a.trigger.event === 'gains_ability_word_bonus') && /^whenever players finish voting, /i.test(String(a.text || '').trim())) a.trigger = { event: 'votes_finished', controller_scope: 'any', condition: null };
    // T326 (Shrewd Storyteller): "Survival — At the beginning of your second main phase, if this creature is tapped, …" filed as
    // gains_ability_word_bonus: the main phase trigger survival is (read/trigger_main_phase.js which 'second'; read/ability_word.js)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'gains_ability_word_bonus' && /^survival — at the beginning of your second main phase, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'main_phase', subject: null });
    // T326: "Whenever a player loses the game, put five +1/+1 counters on this creature." (Blood Tyrant) filed with no trigger and the
    // head as a branch around the steps: the player_lost event each seat left in the game hears (Table#eliminate)
    // T326 (Ramses, Assassin Lord): "Whenever a player loses the game, if they were attacked this turn by an Assassin you
    // controlled, you win the game." filed as a combat-damage trigger: the player_lost event, the "if" its intervening condition
    { const rm = a.kind === 'triggered' && a.trigger && a.trigger.event === 'deal_combat_damage' && /^whenever a player loses the game, (if they were attacked this turn by an? ([a-z]+) you controlled), /i.exec(String(a.text || '').trim());
      if (rm) a.trigger = { event: 'player_lost', controller_scope: 'any', condition: { text: rm[1] }, who: 'any' }; }
    // T326 (Voltage Surge): "<damage>. If this spell's additional cost was paid, ~ deals 4 damage instead." filed with the "instead"
    // branch before the damage it replaces: it goes after it (the replacement reads the damage before it: read/damage.js 'same')
    if (Array.isArray(a.effects) && a.effects.length === 2 && a.effects[0] && a.effects[0].op === 'branch' && a.effects[1] && a.effects[1].op === 'damage'
      && /\binstead\.?$/i.test(String(a.effects[0].text || '')) && (a.effects[0].sub || []).length === 1 && a.effects[0].sub[0].op === 'damage'
      && /^if this spell'?s additional cost was paid$/i.test(String((a.effects[0].condition && a.effects[0].condition.text) || '').trim())
      && String(a.text || '').toLowerCase().indexOf(String(a.effects[1].text || '').toLowerCase().slice(0, 20)) < String(a.text || '').toLowerCase().indexOf('if this spell')) a.effects = [a.effects[1], a.effects[0]];
    // T326 (Lamplight Phoenix): "When this creature dies, you may exile it and collect evidence N. If you do, <effect>." filed as a may
    // exile of it, an exile from the graveyard and the "If you do" branch: one choice (701.59b: none if the evidence can't be
    // collected) read as read/branch.js 'kwact' exileIt (kwaction.js exiles it with the evidence), then the branch's effects
    { const ev = a.kind === 'triggered' && /^when this creature dies, you may exile it and collect evidence (\d+)\. if you do, /i.exec(String(a.text || '').trim());
      const es = a.effects || [];
      if (ev && es.length === 3 && es[0] && es[0].op === 'exile' && es[1] && es[1].op === 'exile' && /^and collect evidence \d+$/i.test(String(es[1].text || '').trim())
        && es[2] && es[2].op === 'branch' && /^if you do$/i.test(String((es[2].condition && es[2].condition.text) || '').trim()) && (es[2].sub || []).length)
        a.effects = [Object.assign({}, es[2], { condition: Object.assign({}, es[2].condition, { text: 'you may exile it and collect evidence ' + ev[1] + '. If you do' }) })]; }
    // T326 (Recycle, Null Profusion): "Whenever you play a card" filed as a cast trigger and a landfall one, each with a condition that
    // only restates which half it is ("Whenever you play a card (casting a card)", "you play a land card"): the event says it already
    if (a.kind === 'triggered' && a.trigger && a.trigger.condition && /^whenever you play a card, /i.test(String(a.text || '').trim())) {
      const ct = String(a.trigger.condition.text || '').trim().toLowerCase().replace(/[.,]$/, '');
      if ((a.trigger.event === 'cast_spell' && /^whenever you play a card \(casting a card\)$/.test(ct)) || (a.trigger.event === 'landfall' && /^(?:whenever you play a card \(playing a land\)|you play a land card)$/.test(ct))) a.trigger = Object.assign({}, a.trigger, { condition: null });
    }
    // T326 day D (Sengir, the Dark Baron): "Whenever another player loses the game, …" filed as a lifeloss trigger: the player_lost
    // event (Table#eliminate: each other seat hears it, so "another" always holds)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'lifeloss' && /^whenever another player loses the game, /i.test(String(a.text || '').trim())) a.trigger = { event: 'player_lost', controller_scope: 'any', condition: null, who: 'any' };
    // trip3 (Shinryu, Transcendent Rival): "When the chosen player loses the game, …" filed as a state trigger: the player_lost event
    // (Table#eliminate) of the player the permanent chose (obj.chosenPlayer; Game#_emit who 'chosen')
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'state_trigger' && MN.head(/when the chosen player loses the game, /, 'i').test(String(a.text || '').trim()) && (def.abilities || []).some(b => b && b !== a && /\bchoose an opponent\b/i.test(String(b.text || '')))) a.trigger = { event: 'player_lost', controller_scope: 'any', condition: null, who: 'chosen' };
    // a306 g36 (Miss Highwater): "Whenever ~ deals combat damage to a player who doesn't have a contract counter, they may discard their
    // hand. If they do, they draw seven cards and get a contract counter. For as long as they have a contract counter, when they lose the
    // game, for each artifact and creature they controlled, create a token that's a copy of it.": one step (effects.js contract_wheel);
    // the loss half is the player's contract (Table#eliminate)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'deal_combat_damage' && /^whenever [^,]+? deals combat damage to a player who doesn'?t have a contract counter, they may discard their hand\. if they do, they draw seven cards and get a contract counter\. for as long as they have a contract counter, when they lose the game, for each artifact and creature they controlled, create a token that'?s a copy of it\.?$/i.test(String(a.text || '').trim()))
      a.effects = [{ op: 'contract_wheel', text: 'they may discard their hand. If they do, they draw seven cards and get a contract counter.' }];
    // c5c34c (Withengar Unbound): "Whenever a player loses the game, …" filed as a state trigger: the player_lost event (Table#eliminate)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'state_trigger' && /^whenever a player loses the game, /i.test(String(a.text || '').trim())) a.trigger = { event: 'player_lost', controller_scope: 'any', condition: null, who: 'any' };
    // e2 (Zagoth Mamba): "Whenever this creature mutates, …" with no trigger in the data: the mutate event of the creature itself
    // (the shape the data gives Archipelagore's; Game aliasOf hears 'mutates' for this object only)
    if (a.kind === 'triggered' && !a.trigger && /^whenever this creature mutates, /i.test(String(a.text || '').trim())) a.trigger = { event: 'mutates', controller_scope: 'you', subject: { or_self: true } };
    // e2 (Spectral Adversary): "… you may pay {1}{U} any number of times. When you pay this cost one or more times, put that many …,
    // then …" filed with no branch and no condition (the whole head glued to the first effect's words): the first effect carries
    // the reflexive condition (effects.js PAID_TIMES pays and queues the rest of the list), its own words after the head
    if (a.kind === 'triggered' && Array.isArray(a.effects) && a.effects.length && /\byou may pay (?:\{[^}]+\})+ any number of times\. when you pay this cost one or more times, /i.test(String(a.text || ''))
      && a.effects.every(x => x && x.op !== 'branch' && !x.condition)) {
      const e0 = a.effects[0], t0 = String(e0.text || ''), cut = /^.*?\bwhen you pay this cost one or more times, /i.exec(t0);
      a.effects[0] = Object.assign({}, e0, { condition: { text: 'When you pay this cost one or more times' }, text: cut ? t0.slice(cut[0].length).replace(/,\s*$/, '') : t0 });
    }
    // e2 (Grenzo, Dungeon Warden): "If it's a creature card with power …, put it onto the battlefield." filed as a branch whose
    // lone return holds no words (its reader took the ability's first "put" sentence, the step before's): the words after the
    // condition in the ability's own sentence
    if (Array.isArray(a.effects)) for (const b of a.effects) {
      const r0 = b && b.op === 'branch' && b.condition && b.condition.text && Array.isArray(b.sub) && b.sub.length === 1 && b.sub[0] && b.sub[0].op === 'reanimate' && !b.sub[0].text ? b.sub[0] : null;
      if (!r0) continue;
      const at = String(a.text || ''), ct = String(b.condition.text).trim(), i = at.indexOf(ct + ', ');
      const cl = i >= 0 ? /^([^.]+)\./.exec(at.slice(i + ct.length + 2)) : null;
      if (cl && /^put it onto the battlefield\b/i.test(cl[1])) b.sub = [Object.assign({}, r0, { text: cl[1] })];
    }
    // e2 (Bucolic Ranch): "Look at the top card of your library. If it's a <type> card, you may reveal it and put it into your
    // hand. If you don't put it into your hand, you may put it on the bottom of your library." filed with the second sentence as a
    // modal inside the type branch: that sentence is the whole ability's (a card of another type is offered the bottom too), a
    // tuck after the branch (read/tuck.js 'rest': the card looked at, if it is still in the library)
    if (Array.isArray(a.effects) && /\. if you don'?t put it into your hand, you may put it on the bottom of your library\.?$/i.test(String(a.text || '').trim())) {
      const bi = a.effects.findIndex(x => x && x.op === 'branch' && Array.isArray(x.sub) && x.sub.some(s => s && s.op === 'modal' && s.modes && (s.modes.options || []).some(o => (o || []).some(y => y && y.op === 'tuck'))));
      if (bi > 0 && a.effects.slice(0, bi).some(x => x && x.op === 'look_at')) {
        const b = a.effects[bi];
        a.effects = a.effects.slice(0, bi).concat([Object.assign({}, b, { sub: b.sub.filter(s => !(s && s.op === 'modal')) }),
          { op: 'tuck', target: { who: 'you' }, zone_to: 'library', text: "If you don't put it into your hand, you may put it on the bottom of your library" }], a.effects.slice(bi + 1));
      }
    }
    // e2 (Archnemesis): "Whenever you attack enchanted player, …" filed with "enchanted player is the player being attacked" as the
    // trigger's condition: it only restates the head (read/trigger_attack.js at 'enchanted')
    if (a.kind === 'triggered' && a.trigger && a.trigger.condition && /^whenever you attack enchanted (?:player|opponent), /i.test(String(a.text || '').trim()) && /^enchanted (?:player|opponent) is the player being attacked\.?$/i.test(String(a.trigger.condition.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { condition: null });
    // e2 (Curse of Vengeance): "When enchanted player loses the game, you gain X life and draw X cards, …" filed with each effect gated
    // by the head as a condition: the player_lost event (Table#eliminate), for the enchanted player only (Game enchantsPlayer gate)
    if (a.kind === 'triggered' && /^when enchanted player loses the game, /i.test(String(a.text || '').trim()) && (!a.trigger || a.trigger.event !== 'player_lost')) {
      a.trigger = { event: 'player_lost', controller_scope: 'any', condition: null, who: 'any' };
      a.effects = (a.effects || []).map(x => x && x.condition && /^when enchanted player loses the game$/i.test(String(x.condition.text || '').trim()) ? Object.assign({}, x, { condition: null }) : x);
    }
    // trip3 (The War Doctor): "Whenever one or more other permanents phase out and whenever one or more other cards are put into exile
    // from anywhere, …" filed as a leaves trigger: the exile batches (read/trigger_exiled.js phased: also Game#phaseOutWith's batches)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'ltb' && /^whenever one or more other permanents phase out and whenever one or more other cards are put into exile from anywhere, /i.test(String(a.text || '').trim())) a.trigger = { event: 'exiled', controller_scope: 'any', condition: null };
    // t326 (Gastal Thrillseeker): the data's spelled-out "Start your engines!" lifeloss trigger (subject "an opponent"): the keyword's
    // own speed rise runs instead (Game#_triggerCtx drops this one); no subject words for the filter to judge
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'lifeloss' && /^start your engines!?$/i.test(String(a.text || '').trim()) && a.trigger.subject && /^an opponent$/i.test(String(a.trigger.subject.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { subject: null });
    // T326 (Kaya, Spirits' Justice): "Whenever one or more creatures you control and/or creature cards in your graveyard are put into exile, …"
    // filed as a leaves trigger: the exile batches (read/trigger_exiled.js kind 'creature', from the battlefield or your graveyard)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'ltb' && /^whenever one or more creatures you control and\/or creature cards in your graveyard are put into exile, /i.test(String(a.text || '').trim())) a.trigger = { event: 'exiled', controller_scope: 'you', condition: null };
    // trip3 (Forgotten Cellar): "When you unlock this door, …" filed as a transforms trigger: a door's own trigger (read/trigger_etb.js
    // door; Game#unlock)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'transforms' && /^when you unlock this door, /i.test(String(a.text || '').trim())) a.trigger = { event: 'etb', subject: { or_self: true }, controller_scope: 'you', condition: null };
    // trip3 (Avatar Aang): "Whenever you waterbend, earthbend, firebend, or airbend, …" filed as a combat damage trigger whose
    // condition is its head: the bend event of any of the four (Game#bend emits it for each kind)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'deal_combat_damage' && (!a.trigger.condition || /^whenever you waterbend, earthbend, firebend, or airbend$/i.test(String(a.trigger.condition.text || '').trim())) && /^whenever you waterbend, earthbend, firebend, or airbend, /i.test(String(a.text || '').trim())) a.trigger = { event: 'bend', controller_scope: 'you', condition: null };
    // T3 (Dream Devourer): "Whenever you foretell a card, …" filed as an exiled trigger whose condition is its own head: Game's foretold event
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'exiled' && /^whenever you foretell a card, /i.test(String(a.text || '').trim()) && (!a.trigger.condition || /^whenever you foretell a card$/i.test(String(a.trigger.condition.text || '').trim()))) a.trigger = { event: 'foretold', controller_scope: 'you', condition: null };
    // trip3 (Share the Spoils): "When this enchantment enters and whenever an opponent loses the game, …": the second head filed as a
    // state trigger whose condition is its words: an opponent losing (Table#eliminate player_lost)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'state_trigger' && /^when this [a-z]+ enters and whenever an opponent loses the game, /i.test(String(a.text || '').trim()) && (!a.trigger.condition || /^an opponent loses the game$/i.test(String(a.trigger.condition.text || '').trim()))) a.trigger = { event: 'player_lost', controller_scope: 'opponent', condition: null, who: 'opp' };
    if (a.kind === 'triggered' && !a.trigger && /^whenever (a player|an opponent) loses the game, /i.test(String(a.text || '').trim())) {
      const who =/^whenever an opponent/i.test(String(a.text).trim()) ? 'opp' : 'any';
      a.trigger = { event: 'player_lost', controller_scope: who === 'opp' ? 'opponent' : 'any', condition: null, who };
      if (a.effects && a.effects.length === 1 && a.effects[0].op === 'branch' && /^whenever (?:a player|an opponent) loses the game$/i.test(String((a.effects[0].condition && a.effects[0].condition.text) || '').trim())) a.effects = a.effects[0].sub || [];
    }
    // T29: "Whenever you activate an ability, if it isn't a mana ability, …" / "Whenever an ability of equipped creature is
    // activated, …" filed as a static (Rings of Brighthearth, Illusionist's Bracers, Battlemage's Bracers): an activates_ability
    // trigger (read/trigger_activates_ability.js), not a static (a static never does it; it only recorded a gap when tried)
    // e2 (Ertha Jo, Frontier Mentor): "Whenever you activate an ability that targets a creature or player, copy that ability." filed
    // as a becomes_target trigger: an activates_ability trigger (read/trigger_activates_ability.js "that targets")
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'becomes_target' && /^whenever you activate an ability that targets (?:a |an )?[a-z ]+?,/i.test(String(a.text || '').trim())) a.trigger = null;
    // T326 (Ashnod the Uncaring): "Whenever you activate an ability of an artifact or creature that isn't a mana ability, if one or more
    // permanents were sacrificed to activate it, …" filed as a sacrifice trigger: an activates_ability one, its condition kept
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'sacrifice' && /^whenever (?:you|an opponent|a player) activates? an ability of [a-z, ]+?(?: that isn'?t a mana ability)?, if one or more permanents were sacrificed to activate it,/i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger, { event: 'activates_ability', subject: null });
    if ((a.kind === 'static' || a.kind === 'triggered') && !a.trigger && /^whenever (?:(?:you|an opponent|a player) activates? an? |an ability of (?:equipped|enchanted) creature is activated\b)/i.test(String(a.text || '').trim())) {
      a.kind = 'triggered'; a.trigger = { event: 'activates_ability', controller_scope: 'you', condition: /^[^,]+, if it isn'?t a mana ability,/i.test(String(a.text || '').trim()) ? { text: "if it isn't a mana ability" } : null };
      if (/\bthis ability triggers only once each turn\.?$/i.test(String(a.text || '').trim())) a.trigger.once_each_turn = true;   // e2 (Elrond, Moon-Reader: filed as a trigger with none)
      // (the head and its "if it isn't a mana ability" are now the trigger's: an effect keeps only its own words; Battlemage's
      // "you may pay {1}. If you do, copy …" filed under a branch whose condition is the head becomes Rings' shape)
      for (const e of a.effects || []) {
        if (e.condition && /^(?:whenever [^,]+, )?if it isn'?t a mana ability$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, ''))) e.condition = null;
        // (an effect's condition that is the whole head again, "Whenever you activate an ability of an artifact or creature that
        // isn't a mana ability" (Crackdown Construct): the trigger's own words)
        else if (e.condition && /^whenever /i.test(String(e.condition.text || '').trim()) && String(a.text || '').trim().toLowerCase().startsWith(String(e.condition.text).trim().toLowerCase().replace(/[.,]$/, '') + ',')) e.condition = null;
        if (e.op === 'copy_spell' && /^whenever [^,]+, if it isn'?t a mana ability, (copy that ability\b.*)$/i.test(String(e.text || ''))) e.text = String(e.text).replace(/^whenever [^,]+, if it isn'?t a mana ability, /i, '').replace(/^c/, 'C');
        const s0 = e.op === 'branch' && e.condition === null && (e.sub || []).length === 1 ? e.sub[0] : null, pm = s0 && /^you may pay ((?:\{[^}]+\})+)\. if you do, (copy that ability\b.*)$/i.exec(String(s0.text || ''));
        if (pm) { e.condition = { text: 'you may pay ' + pm[1] }; s0.text = pm[2].replace(/^c/, 'C'); }
      } }
    // T326 (Resolute Veggiesaur): "Whenever you roll your third die each turn, …" filed under the data's catch-all event: the dice trigger it
    // is (read/trigger_state_trigger.js dice nth)
    if (a.kind === 'triggered' && (!a.trigger || a.trigger.event === 'gains_ability_word_bonus') && /^whenever you roll your (?:second|third|fourth|fifth) die each turn, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger || {}, { event: 'state_trigger', controller_scope: 'you', condition: { text: String(a.text).trim().split(',')[0] } });
    // T326 (Farideh, Devil's Chosen): "Dark One's Own Luck — Whenever you roll one or more dice, …" filed under the data's catch-all
    // event: the dice trigger it is (read/trigger_state_trigger.js dice some: once per roll, the ability word dropped)
    if (a.kind === 'triggered' && (!a.trigger || a.trigger.event === 'gains_ability_word_bonus' || (a.trigger.event === 'state_trigger' && a.trigger.condition && /^whenever you roll one or more dice,(?: you may)?$/i.test(String(a.trigger.condition.text || '').trim()))) && /^(?:[a-z' ,-]+ \u2014 )?whenever you roll one or more dice, /i.test(String(a.text || '').trim())) { a.trigger = Object.assign({}, a.trigger || {}, { event: 'state_trigger', controller_scope: 'you', condition: null }); for (const x of a.effects || []) if (x && x.condition && /^whenever you roll one or more dice,(?: you may)?$/i.test(String(x.condition.text || '').trim())) x.condition = null; }   // (e2 Feywild Trickster: no trigger at all; Vrondiss: the head filed as the effect's condition)
    // T326 (Night Shift of the Living Dead): "After you roll a die, you may pay 1 life. If you do, increase or decrease the result by
    // 1. Do this only once each turn." filed as a replacement whose branch has no effects: the roll's own adjustment (read/roll_die.js
    // 'adjust_life', def.diceLifeAdjust; effects.js rollDiceN)
    // T326 (Zoyowa Lava-Tongue): "~ deals 3 damage to each opponent who didn't" is the punisher modal's (read/modal.js opp_punish)
    if (a.kind === 'triggered' && /\beach opponent may discard a card or sacrifice a permanent of their choice\. [^.]+ deals \d+ damage to each opponent who didn'?t\./i.test(String(a.text || '')) && (a.effects || []).some(e => e && e.op === 'modal'))
      for (const e of a.effects || []) if (e && e.op === 'damage' && e.condition && /^each opponent who didn'?t$/i.test(String(e.condition.text || '').trim())) try { Object.defineProperty(e, 'rdBy', { value: 'modal', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    // e2 (Azula, Cunning Usurper): "… and you may cast them as though they had flash. Mana of any type can be spent to cast those
    // spells." filed as a grant beside the permission: the permission's own words (read/play_from_zone.js staticOf flashRider)
    if (/^during your turn, you may cast cards exiled with [^.]+ and you may cast them as though they had flash\. mana of any type can be spent to cast those spells\.?$/i.test(String(a.text || '').trim()) && (a.effects || []).some(e => e && e.op === 'play_from_zone'))
      for (const e of a.effects || []) if (e && e.op === 'grant_ability' && /^you may cast them as though they had flash\. mana of any type can be spent to cast those spells\.?$/i.test(String(e.text || '').trim())) try { Object.defineProperty(e, 'rdBy', { value: 'play_from_zone', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    // e2 (Kethis, the Hidden Hand): "Until end of turn, each legendary card in your graveyard gains "You may play this card from your
    // graveyard."" filed as a grant around a permission: the permission on those cards, this turn (read/play_from_zone.js gy_permit gyKind)
    { const km = /^until end of turn, each ([a-z]+) card in your graveyard gains ["“]you may play this card from your graveyard\.?["”]\.?$/i.exec(String(a.text || '').replace(/^[^:]*:\s*/, '').trim());
      const ge = km && a.kind === 'activated' && (a.effects || []).length === 1 && a.effects[0] && a.effects[0].op === 'grant_ability' ? a.effects[0] : null;
      const pz = ge && (ge.sub || []).length === 1 && ge.sub[0] && ge.sub[0].op === 'play_from_zone' ? ge.sub[0] : null;
      if (pz) a.effects = [Object.assign({}, pz, { text: 'until end of turn, each ' + km[1].toLowerCase() + ' card in your graveyard gains "you may play this card from your graveyard."', zone_from: 'graveyard', duration: 'eot' })]; }
    // e2 (Idol of False Gods): "As long as this artifact has eight or more +1/+1 counters on it, it's a 0/0 creature in addition to its
    // other types and it has annihilator 2." filed as a branch around unread steps: the shape the data gives Gideon Blackblade's "During
    // your turn, Gideon Blackblade is a 4/4 … creature": a type change, a set P/T and the keyword, each while the branch's condition holds
    { const im = /^as long as this (artifact|enchantment|permanent|land) has (\w+) or more (\+1\/\+1|[a-z]+) counters on it, it'?s an? (\d+)\/(\d+) creature in addition to its other types and it has (annihilator|toxic|afflict|rampage|bushido) (\d+)\.?$/i.exec(String(a.text || '').trim());
      const br = im && a.kind === 'static' && (a.effects || []).length === 1 && a.effects[0] && a.effects[0].op === 'branch' && a.effects[0].condition ? a.effects[0] : null;
      if (br) { const cond = br.condition, self = { who: 'you', object: { or_self: true } };
        a.layer = { layer: 4 }; a.applies_to = { or_self: true };
        a.effects = [{ op: 'change_type', becomes: { types: ['creature'], in_addition: true }, duration: 'while_condition', condition: cond },
          { op: 'set_pt', pump: { p: +im[4], t: +im[5] }, duration: 'while_condition', condition: cond },
          { op: 'grant_keyword', keyword: im[6].toLowerCase(), keyword_param: im[7], duration: 'while_condition', condition: cond, target: self }]; } }
    // e2 (Demonlord Belzenlok): "exile cards from the top of your library until you exile a nonland card, then put that card into your
    // hand. If the card's mana value is 4 or greater, repeat this process. ~ deals 1 damage to you for each card put into your hand this
    // way." filed as three steps around an unread repeat: one procedure (read/reveal.js 'exile_until_repeat')
    if (a.kind === 'triggered' && /^(?:when [^,]+ enters, )?exile cards from the top of your library until you exile a nonland card, then put that card into your hand\. if the card'?s mana value is (\d+) or greater, repeat this process\. [^.]+ deals 1 damage to you for each card put into your hand this way\.?$/i.test(String(a.text || '').trim()) && (a.effects || []).length === 3 && a.effects[0] && a.effects[0].op === 'reveal')
      a.effects = [Object.assign({}, a.effects[0], { text: String(a.text).trim().replace(/^when [^,]+ enters, /i, '') })];
    // e2 (Eater of Virtue): "As long as a card exiled with Eater of Virtue has flying, equipped creature has flying. The same is true for
    // first strike, …, and vigilance." filed as a for-each around a keywordless grant: one grant per keyword, as the data files Cairn
    // Wanderer's graveyard mirror (read/grant_keyword.js ex_mirror; Game#gyMirror over the cards exiled with it)
    { const xm = a.kind === 'static' && /^as long as a card exiled with [^,]+? has ([a-z ]+?), equipped creature has \1\. the same is true for ([a-z ,]+?)\.?$/i.exec(String(a.text || '').trim());
      if (xm && (a.effects || []).length === 1 && a.effects[0] && a.effects[0].op === 'repeat_for_each') {
        const list = [xm[1]].concat(xm[2].split(/,\s*(?:and\s+)?|\s+and\s+/)).map(x => x.trim().toLowerCase()).filter(Boolean);
        a.effects = list.map(k => ({ op: 'grant_keyword', keyword: k, duration: 'while_condition', text: 'equipped creature has ' + k })); } }
    // t302 game 15 (Tifa's Limit Break: "• Somersault — {0} — Target creature gets +2/+2 until end of turn.", a tiered mode filed with
    // a target that names no object, so any target fit and the spell was cast on turn 1 with no creature): a tiered or modal mode that
    // reads "Target creature …" aims at a creature
    { const fix = es => { for (const e of es || []) { if (!e) continue;
        if (e.op === 'modal' && e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) fix([].concat(o));
        else if (e.target && e.target.n_targets && !e.target.object && (!e.target.who || e.target.who === 'any')) {
          // (t302 game 23, Dream's Grip: "• Tap target permanent. • Untap target permanent." the same: the untap valued on any target)
          const m = /^(?:[^—]+ — (?:\{[^}]*\})+ — )?(?:(?:double|triple|tap|untap) )?target (creature|permanent)(?:'s)?\b/i.exec(String(e.text || '').trim());
          if (m) e.target = Object.assign({}, e.target, { object: { types: [m[1].toLowerCase()], text: 'target ' + m[1].toLowerCase() } }); } } };
      if (a.kind === 'static' || a.kind === 'spell' || !a.kind) fix(a.effects); }
    // e2 (Quicksilver Elemental): "{U}: This creature gains all activated abilities of target creature until end of turn." filed with
    // the source as its object: the targeted creature is the one whose abilities it gains (read/grant_ability.js copy_acts)
    for (const e of a.kind === 'activated' ? a.effects || [] : []) if (e && e.op === 'grant_ability' && /^(?:this creature|~) gains all activated abilities of target creature until end of turn\.?$/i.test(String(e.text || '').trim()) && e.target && e.target.object && e.target.object.or_self)
      e.target = { who: 'any', object: { types: ['creature'], text: 'target creature' }, n_targets: 1 };
    // e2 (Whirlwind Denial): "For each spell and ability your opponents control, counter it unless its controller pays {4}." filed as a
    // for-each around a targeted counter with the tax as its condition: one counter of them all, each with its own tax (read/counter_spell.js)
    if (/^for each spell and ability your opponents control, counter it unless its controller pays \{\d+\}\.?$/i.test(String(a.text || '').trim()) && (a.effects || []).length === 1 && a.effects[0] && a.effects[0].op === 'repeat_for_each' && (a.effects[0].sub || []).length === 1 && a.effects[0].sub[0] && a.effects[0].sub[0].op === 'counter_spell')
      a.effects = [Object.assign({}, a.effects[0].sub[0], { text: String(a.text).trim().replace(/\.$/, ''), condition: undefined, target: undefined })];
    // trip3 (Wild Shape): "Choose one. Until end of turn, target creature you control has that base power and toughness, becomes that
    // creature type, and gains that ability. • 1/3 Turtle with hexproof. …": the data gives each mode a set_pt ("1/3 Turtle") and a
    // keyword grant, each with a target of its own: one target creature, its base power and toughness and creature type set
    // (change_type shape: 205.1b, the new creature type replaces its others) and the keyword given to it (the grant's "it")
    if (/^choose one\. until end of turn, target creature you control has that base power and toughness, becomes that creature type, and gains that ability\./i.test(String(a.text || '').trim())) {
      const md = (a.effects || []).find(e => e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options));
      if (md) md.modes.options = md.modes.options.map(o => { const l = [].concat(o);
        const sp = l.length === 2 && l[0] && l[0].op === 'set_pt' && /^(\d+)\/(\d+) ([A-Z][a-z]+)$/.exec(String(l[0].text || '').trim()), gk = l[1];
        if (!sp || !gk || gk.op !== 'grant_keyword' || !gk.keyword || !l[0].target) return o;
        const ct = { op: 'change_type', duration: 'eot', target: l[0].target, text: `Until end of turn, target creature you control has base power and toughness ${sp[1]}/${sp[2]} and becomes a ${sp[3]}.` };
        const kw = Object.assign({}, gk, { target: { who: 'you', object: { text: 'it' } }, text: `It gains ${String(gk.keyword).toLowerCase()} until end of turn.` });
        Object.defineProperty(ct, 'rdOwnSentence', { value: true, enumerable: false, writable: true, configurable: true });
        return [ct, kw]; });
    }
    // c5c34c (Hunted by The Family): the villainous choice's 'That creature becomes a 1/1 white Human creature and loses all abilities.' is read
    // from its own sentence (read/change_type.js rdOwnSentence), not the ability's head around it (read/modal.js each_target)
    if (/^choose up to (?:one|two|three|four|five) target creatures you don'?t control\. for each of them, that creature'?s controller faces a villainous choice — /i.test(String(a.text || '').trim()))
      for (const md of (a.effects || []).filter(e => e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options))) for (const o of md.modes.options) for (const x of [].concat(o)) if (x && x.op === 'set_pt' && x.text) Object.defineProperty(x, 'rdOwnSentence', { value: true, enumerable: false, writable: true, configurable: true });
    // trip3 (Portent Tracker): "Choose target battle. If an opponent protects it, remove a defense counter from it. Otherwise, put a
    // defense counter on it.": one target battle (the data gives each branch a target of its own, a "Battle" subtype): the first
    // branch's removal holds it; the put is on that same battle (rdPrevE: read/put_counter.js anaphor 'prev')
    if (/^\{t\}: choose target battle\. if an opponent protects it, remove a defense counter from it\. otherwise, put a defense counter on it\./i.test(String(a.text || '').trim())) {
      const bs = (a.effects || []).filter(e => e && e.op === 'branch');
      const rm = bs[0] && (bs[0].sub || [])[0], pc = bs[1] && (bs[1].sub || [])[0];
      if (bs.length === 2 && rm && rm.op === 'remove_counter' && pc && pc.op === 'put_counter') {
        rm.target = { who: 'any', object: { types: ['battle'] }, n_targets: 1 };
        delete pc.target; try { Object.defineProperty(pc, 'rdPrevE', { value: rm, enumerable: false, configurable: true, writable: true }); Object.defineProperty(rm, 'rdFromTarget', { value: true, enumerable: false, configurable: true, writable: true }); } catch (_) {}
      }
    }
    // trip3 (Song of Inspiration): a d20 table's first row filed with the roll's sentence ("Roll a d20 and add …. 1—14"): the row
    // alone (read/branch.js 45: the ability's roll, changed by its "and add …", filter.js d20Roll / RB.d20Mod)
    for (const e of a.effects || []) { const m = e && e.op === 'branch' && e.condition && /^roll a d20 and (?:add|subtract) [^.]+\.\s+(\d+\s*[—–-]\s*\d+|\d+\+)$/i.exec(String(e.condition.text || '').trim());
      if (m && require('./read/branch').d20Mod(String(a.text || ''))) e.condition = Object.assign({}, e.condition, { text: m[1] }); }
    // trip3 (Song of Inspiration): "Choose up to two target permanent cards in your graveyard. Roll a d20 and add the total mana value
    // of those cards. 1—14 | Return those cards … 15+ | Return those cards …": the data has no target. The first row's return holds
    // the spell's targets (chosen as it is cast, 601.2c); every row's "those cards" are they (rdAimed: read/return_from_gy.js 'aimed')
    { const m = /^choose up to (one|two|three) target (permanent|creature|artifact|land|enchantment) cards? in your graveyard\. roll a d20 and add the total mana value of (?:those cards|that card)\./i.exec(String(a.text || '').trim());
      const rets = m ? (a.effects || []).filter(e => e && e.op === 'branch').flatMap(e => (e.sub || []).filter(x => x && x.op === 'return_from_gy' && !(x.target && x.target.object))) : [];
      if (m && rets.length) {
        rets[0].target = { who: 'you', object: { types: [m[2].toLowerCase()], zone: 'graveyard' }, n_targets: { one: 1, two: 2, three: 3 }[m[1].toLowerCase()], up_to: true };
        for (const x of rets) try { Object.defineProperty(x, 'rdAimed', { value: true, enumerable: false, configurable: true, writable: true }); } catch (_) {}
      } }
    // T326 day C (Alacrian Armory): "… that permanent becomes saddled if it's a Mount and becomes an artifact creature if it's a Vehicle"
    // (the data's two branches) are the choose's own (read/choose.js mount_vehicle)
    if (a.kind === 'triggered' && /\bchoose up to one target mount or vehicle you control\. until end of turn, that permanent becomes saddled if it'?s a mount and becomes an artifact creature if it'?s a vehicle\b/i.test(String(a.text || '')))
      for (const e of a.effects || []) if (e && e.op === 'branch' && e.condition && /^if it'?s an? (?:mount|vehicle)$/i.test(String(e.condition.text || '').trim())) try { Object.defineProperty(e, 'rdBy', { value: 'choose', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    // T326 day B (Etrata, Deadly Fugitive): the cloak reminder the data split after "cloak: put it onto the battlefield face down …":
    // "face-down creature is 2/2" (set_pt) and its ward {2} (grant_keyword): the cloak's own (Game#manifest cloak, 701.58a)
    if ((a.effects || []).some(e => e && e.op === 'play_from_zone' && /^cloak: put it onto the battlefield face down\b/i.test(String(e.text || ''))))
      for (const e of a.effects || []) if (e && ((e.op === 'set_pt' && /^face-down creature is 2\/2\.?$/i.test(String(e.text || '').trim())) || (e.op === 'grant_keyword' && !e.text && /^ward$/i.test(String(e.keyword || '')) && e.keyword_param === '{2}')))
        try { Object.defineProperty(e, 'rdBy', { value: 'manifest', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    // (T326 day A: Osseous Sticktwister's "Then this creature deals damage equal to its power to each opponent who didn't sacrifice a
    //  permanent or discard a card this way", the punisher's too)
    if (a.kind === 'triggered' && /\beach opponent may sacrifice a nonland permanent of their choice or discard a card\. then (?:this creature|~) deals damage equal to its power to each opponent who didn'?t sacrifice a permanent or discard a card this way\./i.test(String(a.text || '')) && (a.effects || []).some(e => e && e.op === 'modal'))
      for (const e of a.effects || []) if (e && e.op === 'damage' && /\beach opponent who didn'?t sacrifice a permanent or discard a card this way\b/i.test(String(e.text || ''))) try { Object.defineProperty(e, 'rdBy', { value: 'modal', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    // T326 (Celebr-8000): "roll two six-sided dice. For each result of 1, this creature gets +1/+1 … For each other result, it gains the
    // indicated ability … If you rolled doubles, it also gains double strike …" — the dice and their table are the pump's (read/pump.js
    // celebr, effects.js pump); the table's rows filed as conditioned grants are its words (rdBy)
    if (a.kind === 'triggered' && /\broll two six-sided dice\. for each result of 1, this creature gets \+1\/\+1 until end of turn\. for each other result, it gains the indicated ability until end of turn\. if you rolled doubles, it also gains double strike until end of turn\./i.test(String(a.text || ''))
      && (a.effects || []).some(e => e && e.op === 'pump')) for (const e of a.effects || []) if (e && e.op === 'grant_keyword') try { Object.defineProperty(e, 'rdBy', { value: 'pump', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    // T326 (Pir's Whim): "For each player, choose friend or foe. Each friend …. Each foe …." (Battlebond): the AI's choice is itself
    // the friend and each opponent a foe (as Virtus's Maneuver, read/reanimate.js), so "each friend" is you and "each foe" each opponent
    if (/^for each player, choose friend or foe\./i.test(String(a.text || '').trim())) for (const e of a.effects || []) {
      const c = e && e.condition && String(e.condition.text || '').trim().toLowerCase();
      if (c === 'each friend' && /^each friend searches their library for ([^,]+), puts it onto the battlefield( tapped)?, then shuffles\.?$/i.test(String(e.text || '').trim())) {
        e.text = String(e.text).trim().replace(/^each friend searches their library/i, 'Search your library').replace(/, puts it onto/i, ', put it onto').replace(/, then shuffles/i, ', then shuffle');
        e.target = Object.assign({}, e.target, { who: 'you' }); e.condition = null; }
      if (c === 'each foe' && /^each foe sacrifices /i.test(String(e.text || '').trim())) { e.text = String(e.text).trim().replace(/^each foe/i, 'Each opponent'); e.target = Object.assign({}, e.target, { who: 'each_opponent' }); e.condition = null; }
    }
    // T326 (Regna's Sanction, Zndrsplt's Judgment): the same friend-or-foe line filed as a modal (under a repeat_for_each or not)
    // whose two modes are "Each friend …" and "Each foe …": the friend's mode as yours ("Put …/Create … you control"), the foe's
    // as each opponent's ("Each opponent …"), in that order
    if (/^for each player, choose friend or foe\. each friend [^.]+\. each foe [^.]+\.?$/i.test(String(a.text || '').trim())) {
      let es = a.effects || [];
      if (es.length === 1 && es[0] && es[0].op === 'repeat_for_each' && (es[0].sub || []).length === 1) es = es[0].sub;
      const md = es.length === 1 && es[0] && es[0].op === 'modal' && es[0].modes && es[0].modes.options;
      const fr = md && md.length === 2 && md.map(o => [].concat(o)).find(o => o.length === 1 && /^each friend /i.test(String(o[0].text || '')));
      const fo = md && md.length === 2 && md.map(o => [].concat(o)).find(o => o.length === 1 && /^each foe /i.test(String(o[0].text || '')));
      const VB = { puts: 'Put', creates: 'Create', draws: 'Draw', gains: 'Gain', returns: 'Return', untaps: 'Untap' };
      const fm = fr && /^each friend (puts|creates|draws|gains|returns|untaps) (.+)$/i.exec(String(fr[0].text).trim());
      if (fm && fo) {
        const f1 = Object.assign({}, fr[0], { text: VB[fm[1].toLowerCase()] + ' ' + fm[2].replace(/\bthey control\b/g, 'you control').replace(/\btheir\b/g, 'your'), target: Object.assign({}, fr[0].target, { who: 'you' }) });
        const f2 = Object.assign({}, fo[0], { text: String(fo[0].text).trim().replace(/^each foe/i, 'Each opponent'), target: Object.assign({}, fo[0].target, { who: 'each_opponent' }) });
        a.effects = [f1, f2];
      }
    }
    // e2 (Khorvath's Fury): the same line whose friend mode is "Each friend discards all cards from their hand, then draws that many
    // cards plus one" and whose foe mode is "<this> deals damage to each foe equal to the number of cards in their hand": yours, then
    // each opponent's (the AI's choice as above)
    if (/^for each player, choose friend or foe\. each friend discards all cards from their hand, then draws that many cards plus one\. [^.]+ deals damage to each foe equal to the number of cards in their hand\.?$/i.test(String(a.text || '').trim())) {
      let es = a.effects || [];
      if (es.length === 1 && es[0] && es[0].op === 'repeat_for_each' && (es[0].sub || []).length === 1) es = es[0].sub;
      const md = es.length === 1 && es[0] && es[0].op === 'modal' && es[0].modes && es[0].modes.options;
      const os = md && md.length === 2 ? md.map(o => [].concat(o)) : null;
      const fr = os && os.find(o => o.length === 2 && o[0] && o[0].op === 'discard' && o[1] && o[1].op === 'draw');
      const fo = os && os.find(o => o.length === 1 && o[0] && o[0].op === 'damage');
      if (fr && fo) a.effects = [
        Object.assign({}, fr[0], { text: 'Discard all cards from your hand', target: Object.assign({}, fr[0].target, { who: 'you' }) }),
        Object.assign({}, fr[1], { text: 'then draw that many cards plus one', target: Object.assign({}, fr[1].target, { who: 'you' }) }),
        Object.assign({}, fo[0], { text: String(fo[0].text).trim().replace(/\beach foe\b/i, 'each opponent'), target: Object.assign({}, fo[0].target, { who: 'each_opponent' }) })];
    }
    // T326 (Wheel of Potential): the data files "Each player may exile their hand and draw … paid this way." as a branch whose
    // condition is that whole sentence: no condition; its steps run (read/exile.js 'wheel_e')
    (function flat(L) { for (let i = 0; i < (L || []).length; i++) { const e = L[i]; if (e && e.op === 'branch' && e.condition && /^each player may exile their hand and draw a number of cards equal to the amount of \{e\} paid this way\.?$/i.test(String(e.condition.text || '').trim()) && (e.sub || []).length) { L.splice(i, 1, ...e.sub); i += e.sub.length - 1; } } })(a.effects);
    // T326 (Enduring Angel): "If your life total would be reduced to 0 or less, instead transform this creature and your life total
    // becomes 3. …": Game#lifeZero (read/replacement.js claims its steps)
    { const lz = a.kind === 'replacement' && /^if your life total would be reduced to 0 or less, instead transform (?:this creature|[^.]+?) and your life total becomes (\d+)\. then if (?:this creature|[^.]+?) didn'?t transform this way, you lose the game\.?$/i.exec(String(a.text || '').trim()); if (lz) def.lifeZeroTransform = +lz[1]; }
    if (a.kind === 'replacement' && /^after you roll a die, you may pay 1 life\. if you do, increase or decrease the result by 1\. do this only once each turn\.?$/i.test(String(a.text || '').trim()))
      a.effects = [{ op: 'roll_die', text: 'increase or decrease the result by 1' }];
    // T326 (Bamboozling Beeble): "The next time target player would roll one or more dice this turn, instead they roll that many dice
    // plus one and you choose one of those rolls to ignore." filed as a scry: the die roll Squid Fire Knight's words are (read/roll_die.js next_extra)
    for (const x of a.effects || []) if (x && x.op === 'scry' && /^the next time target player would roll one or more dice this turn, instead they roll that many dice plus one,? (?:and|then) you choose one of those rolls to ignore\.?$/i.test(String(x.text || '').trim())) { x.op = 'roll_die'; delete x.n; }
    // T326: "When you roll a natural 20, return this card from your graveyard to your hand." filed as a static (Critical Hit): a
    // die-roll trigger (read/trigger_state_trigger.js dice natural), heard from the graveyard (below)
    if (a.kind === 'static' && !a.trigger && /^when(?:ever)? you roll a natural \d+, /i.test(String(a.text || '').trim())) { a.kind = 'triggered'; a.trigger = { event: 'state_trigger', controller_scope: 'you', condition: null };
      for (const e of a.effects || []) if (e && e.condition && /^when(?:ever)? you roll a natural \d+$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, ''))) e.condition = null; }   // (the head is the trigger's)
    // T326: "When this creature has flying, sacrifice it." filed as a static whose one effect is a branch on its head (Floodgate):
    // a state trigger (603.8; state-triggers.js reads the head), the branch's effects its own
    // (T326 Last Laugh: the same filed as a triggered ability with no trigger)
    if ((a.kind === 'static' || a.kind === 'triggered') && !a.trigger && /^when (?!ever\b)[^,]+, /i.test(String(a.text || '').trim()) && (a.effects || []).length === 1 && a.effects[0].op === 'branch' && a.effects[0].condition
      && lc(String(a.text).trim()).startsWith(lc(String(a.effects[0].condition.text || '')).trim().replace(/[.,]$/, '') + ',') && require('./state-triggers').read({ a: { text: a.text } }, def)) {
      a.kind = 'triggered'; a.trigger = { event: 'state_trigger', subject: { or_self: true }, controller_scope: 'you', condition: null }; a.effects = a.effects[0].sub || []; }
    // T326 (Monoxa, Midway Manager): "Whenever you roll a 3 or higher, …" filed as a static whose one effect is a branch on that head: a
    // (T326 Night Shift of the Living Dead: "Whenever you roll a 6, …", that roll exactly)
    // die_roll trigger (Game aliasOf reads its head, as for Vexing Puzzlebox), the branch kept (filter.js reads "whenever you roll a N or higher" against the roll, ctx.evt)
    if (a.kind === 'static' && !a.trigger && /^whenever you roll an? \d+(?: or higher)?, /i.test(String(a.text || '').trim()) && (a.effects || []).length === 1 && a.effects[0].op === 'branch' && /^whenever you roll an? \d+(?: or higher)?$/i.test(String((a.effects[0].condition && a.effects[0].condition.text) || '').trim())) {
      a.kind = 'triggered'; a.trigger = { event: 'state_trigger', subject: { or_self: true }, controller_scope: 'you', condition: null }; }   // (filed as the data files Vexing Puzzlebox's: aliasOf reads the head)
    // T326 (Atomwheel Acrobats): "Whenever you roll a 1 or 2, …" filed as gains_ability_word_bonus with the head as its condition: the
    // die_roll state trigger (read/trigger_state_trigger.js oneOf)
    if (a.kind === 'triggered' && a.trigger && a.trigger.event === 'gains_ability_word_bonus' && /^whenever you roll an? \d+ or \d+, /i.test(String(a.text || '').trim()) && /^whenever you roll an? \d+ or \d+$/i.test(String((a.trigger.condition && a.trigger.condition.text) || '').trim())) a.trigger = { event: 'state_trigger', subject: { or_self: true }, controller_scope: 'you', condition: null };
    // trip3 ("Lifetime" Pass Holder, filed under upkeep): "Whenever you roll to visit your Attractions, if you roll a 6, …" is the die_roll
    // state trigger of a roll to visit (read/trigger_state_trigger.js dice visit; effects.js reveal 'visit'); its "if you roll a 6" the branch's
    if (a.kind === 'triggered' && /^whenever you roll to visit your attractions, /i.test(String(a.text || '').trim())) a.trigger = Object.assign({}, a.trigger || {}, { event: 'state_trigger', subject: { or_self: true }, controller_scope: 'you', condition: null });
    // trip3 (Complaints Clerk, filed with no event and the head on its effect; Dee Kay, Finder of the Lost, filed under the catch-all
    // event): "Whenever you roll a N, …" is the die_roll state trigger (read/trigger_state_trigger.js dice exact); the head is the trigger's
    if (a.kind === 'triggered' && (!a.trigger || !a.trigger.event || (a.trigger.event === 'gains_ability_word_bonus' && (!a.trigger.condition || /^whenever you roll an? \d+$/i.test(String(a.trigger.condition.text || '').trim())))) && /^whenever you roll an? \d+, /i.test(String(a.text || '').trim())) {
      a.trigger = Object.assign({}, a.trigger || {}, { event: 'state_trigger', subject: { or_self: true }, controller_scope: 'you', condition: null });
      for (const e of a.effects || []) if (e && e.condition && /^whenever you roll an? \d+$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, ''))) e.condition = null; }
    if (a.kind === 'triggered' && a.trigger && /\b(return|put|exile) this card from your graveyard\b/i.test(a.text || '') && !(a.trigger.event === 'dies' && /^when enchanted creature dies,/i.test(String(a.text || '').trim()))) { rec.gy = true; def.hasGyTrigger = true; }   // (c5 Reins of the Vinesteed: "When enchanted creature dies, you may return this card from your graveyard …" triggers on the battlefield, looking back, 603.10a)   // T93: exile too (Council's Deliberation, Kozilek's Return, Ugin's Binding)
    // "Enchantment creatures" is both types at once, not either.
    // (a modal ability's modes too: "target artifact creature you control" in Mirage Mockery's first mode)
    const flatE = list => (list || []).flatMap(e => [e].concat(e.modes && e.modes.options ? e.modes.options.flatMap(flatE) : [], e.sub ? flatE(e.sub) : []));
    for (const f of [a.applies_to, a.trigger && a.trigger.subject].concat(flatE(a.effects).map(e => e.target && e.target.object))) {
      if (!f || !f.types || f.types.length < 2) continue;
      const ts = f.types.map(lc), other2 = ts.find(t => t === 'artifact' || t === 'enchantment' || t === 'land');
      if (ts.includes('creature') && other2 && new RegExp('\\b' + other2 + ' creatures?\\b', 'i').test(a.text || '') && !new RegExp('\\b' + other2 + '(s)?(,| or| and) (a |an )?creatures?\\b', 'i').test(a.text || '')) f.typesAll = true;
    }
    // ea806f (Secret Invasion): "target creature other than enchanted creature" (equipped too): the data's `other` names the Aura;
    // the host is excluded as well (filter.js matches otherHost)
    for (const e of flatE(a.effects)) { const f = e && e.target && e.target.object; if (f && f.other && /\btarget [a-z ]*?creatures? other than (?:the )?(?:enchanted|equipped) creature\b/i.test(e.text || a.text || '')) f.otherHost = true; }
    // a spell's "Add {R}{R}{R}" (Desperate Ritual) is its effect, not a mana ability (605.1: only activated or triggered abilities are)
    // (P11b) a mana ability that works from the hand ("Exile this card from your hand: Add {R}", Simian Spirit Guide): Game#sources
    if (isManaAbility(a) && a.cost && require('./read/activated').read(a, def).handExile) { (def.handMana = def.handMana || []).push(rec); return; }
    // T326 (Jack-o'-Lantern): a mana ability whose cost exiles this card from your graveyard works from there (Game#sources gyMana)
    if (isManaAbility(a) && a.cost && require('./read/activated').read(a, def).gyManaSelf) { (def.gyMana = def.gyMana || []).push(rec); return; }
    if (isManaAbility(a) && !(a.kind === 'mana' && !a.cost && (def.types.has('instant') || def.types.has('sorcery')))) {
      const rf = manaReflex(a); if (rf) rec.reflex = Object.assign(rf, { idx: String(rec.idx) + ':reflex' });   // a1 (Rubble Rouser): Game#sources
      def.manaAbilities.push(rec); }
    else if (a.kind === 'triggered' || (a.kind === 'ward_like' && a.trigger)) { if (a.trigger) def.triggers.push(rec); }
    else if (a.kind === 'activated') {
      // e2 (Gavel of the Righteous): "Equip—Pay {3} or remove a counter from this Equipment": a choice of cost is one ability
      // per cost (the same text; Game#activatable offers each), "Pay {N}" the mana one and the rest as the data words it
      const om = a.cost && !a.cost.mana && /^pay ((?:\{[^}]+\})+) or ([a-z].+?)\.?$/i.exec(String(a.cost.other || '').trim());
      // e3 (Pearl Shard: "{3}, {T} or {W}, {T}: …", filed as mana {3}, tap, other "or {W}, {T}"): two mana costs, each with {T}
      // (T326 Granite Shard: the data's other holds the whole "{3}, {T} or {R}, {T}", its first cost the mana one)
      const tm = a.cost && a.cost.mana && a.cost.tap && (/^or ((?:\{[^}]+\})+), \{t\}$/i.exec(String(a.cost.other || '').trim())
        || ((m2 => m2 && m2[1].toUpperCase() === String(a.cost.mana).toUpperCase() ? [m2[0], m2[2]] : null)(/^((?:\{[^}]+\})+), \{t\} or ((?:\{[^}]+\})+), \{t\}$/i.exec(String(a.cost.other || '').trim()))));
      if (tm) {
        def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { other: null }), orCost: 1 }), idx });
        def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { mana: tm[1].toUpperCase(), other: null }), orCost: 2 }), idx });
      } else if (om) {
        def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { mana: om[1].toUpperCase(), other: null }), orCost: 1 }), idx });
        def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { other: om[2][0].toUpperCase() + om[2].slice(1) }), orCost: 2 }), idx });
      } else {
        // (e2 Transmogrant's Crown: "Equip {2} or {B}", the cost words "{2} or {B}": two mana costs, one ability each)
        const mm = a.cost && !a.cost.mana && /^((?:\{[^}]+\})+) or ((?:\{[^}]+\})+)$/i.exec(String(a.cost.other || '').trim());
        // T326 (Bullseye, Death Dealer): "Sacrifice an artifact or discard a nonland card": one ability per way of paying (as above)
        const sd = a.cost && /^(sacrifice an? [a-z]+) or (discard an? (?:[a-z]+ )?card)$/i.exec(String(a.cost.other || '').trim());
        if (sd) { const st = /^sacrifice an? ([a-z]+)$/i.exec(sd[1])[1].toLowerCase();   // (the sacrifice as the data holds one: cost.sacrifice)
          def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { other: null, sacrifice: { types: [st], controller: 'you' } }), orCost: 1 }), idx });
          def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { other: sd[2][0].toUpperCase() + sd[2].slice(1) }), orCost: 2 }), idx }); }
        else if (mm) { def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { mana: mm[1].toUpperCase(), other: null }), orCost: 1 }), idx }); def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { mana: mm[2].toUpperCase(), other: null }), orCost: 2 }), idx }); }
        else {
          // (c5c34c Tidal Control: "Pay 2 life or {2}": the life one and the mana one, one ability each)
          const lm = a.cost && !a.cost.mana && !a.cost.life && /^pay (\d+) life or ((?:\{[^}]+\})+)$/i.exec(String(a.cost.other || '').trim());
          if (lm) { def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { life: +lm[1], other: null }), orCost: 1 }), idx }); def.activated.push({ a: Object.assign({}, a, { cost: Object.assign({}, a.cost, { mana: lm[2].toUpperCase(), other: null }), orCost: 2 }), idx }); }
          else def.activated.push(rec);
        }
      }
    }
    else if (a.kind === 'replacement') def.replacements.push(rec);
    else {
      // P53d: a static "As long as <condition>, <effects>" the data holds as one branch (Angelic Field Marshal, Skyhunter Strike
      // Force): each effect under the condition, as the data holds Thunderfoot Baloth's (the static path reads e.condition)
      const b = (a.effects || []).length === 1 ? a.effects[0] : null;
      /* (t326 Bane, Lord of Darkness: the data dropped "As long as" from the condition the ability's text opens with) */
      if (b && b.op === 'branch' && b.condition && (/^as long as\b/i.test(String(b.condition.text || '')) || String(a.text || '').trim().toLowerCase().startsWith('as long as ' + String(b.condition.text || '').trim().toLowerCase() + ',')) && Array.isArray(b.sub) && b.sub.length && !b.else && !b.then && !b.sub.some(x => !x || x.condition || x.op === 'branch'))
        rec.a = Object.assign({}, a, { effects: b.sub.map(x => Object.assign({}, x, { condition: b.condition })) });
      // T326: an instant's or sorcery's "If <condition>, <it> <does the same thing> instead." the data filed as an ability of its own
      // (Chocobo Kick's "If this spell was kicked, the creature you control deals twice that much damage instead."): it replaces
      // the effect of the sentence before it, so it joins that ability (as Burst Lightning's is held), right after that effect
      const pr = def.statics[def.statics.length - 1], pl = pr && pr.a && Array.isArray(pr.a.effects) ? pr.a.effects[pr.a.effects.length - 1] : null;
      if (b && b.op === 'branch' && !def.isPermanent && pl && b.condition && /^if\b/i.test(String(b.condition.text || '')) && Array.isArray(b.sub) && b.sub.length === 1 && b.sub[0] && b.sub[0].op === pl.op && !b.else && !b.then
        && /\binstead\.?$/i.test(String(b.sub[0].text || '').trim()) && /^if\b[^.]*\binstead\.$/i.test(String(a.text || '').trim()) && !pr.a.cost && !/\binstead\b/i.test(String(pr.a.text || ''))) {
        pr.a = Object.assign({}, pr.a, { effects: pr.a.effects.concat([b]), text: String(pr.a.text || '').trim() + ' ' + String(a.text || '').trim() });
        return;
      }
      def.statics.push(rec);
    }
  });
  // T19: the missing attack half of "whenever ~ enters or attacks" (read/trigger_etb.js missingAttackHalf)
  for (const rec of def.triggers.slice()) { const h = require('./read/trigger_etb').missingAttackHalf(rec.a, def.abilities); if (h) def.triggers.push(Object.assign({}, rec, { a: h, idx: rec.idx + ':attack' })); }
  // T326 (Janice Rand, Essential Aide): the attack half of "Whenever … enters or attacks, …" filed with the sentence cut short (its text a
  // prefix of the enters half's, an effect folded into another): the enters half's words and effects, under its own attack event
  for (const rec of def.triggers) {
    const a = rec && rec.a, tx = String((a && a.text) || '').trim();
    if (!a || !a.trigger || a.trigger.event !== 'attack' || !/^whenever [^,]+ enters or attacks, /i.test(tx)) continue;
    const tw = def.triggers.find(r => r !== rec && r.a && r.a.trigger && r.a.trigger.event === 'etb' && String(r.a.text || '').trim() !== tx && String(r.a.text || '').trim().startsWith(tx.replace(/\.$/, '')));
    if (tw) { const ai = (def.abilities || []).indexOf(a); rec.a = Object.assign({}, a, { text: tw.a.text, effects: tw.a.effects }); if (ai >= 0) def.abilities[ai] = rec.a; }
  }
  // house replay 24 Dec (Rendmaw, Creaking Nest: "When Rendmaw enters and whenever you play a card with two or more card types, …"):
  // the data's cast trigger carries its own note "(play: includes lands)" in its subject: the note off (read/trigger_cast_spell.js
  // reads the land played, rd.playCard)
  for (const rec of def.triggers.slice()) { const a = rec.a, tr = a && a.trigger;
    if (!tr || tr.event !== 'cast_spell' || !tr.subject || !/\s*\(play: includes lands\)$/i.test(String(tr.subject.text || ''))) continue;
    const sw = String(tr.subject.text).replace(/\s*\(play: includes lands\)$/i, '');
    const ai = (def.abilities || []).indexOf(a); rec.a = Object.assign({}, a, { trigger: Object.assign({}, tr, { subject: Object.assign({}, tr.subject, { text: sw }) }) }); if (ai >= 0) def.abilities[ai] = rec.a;
  }
  // e2 (Desert Warfare): "Whenever you sacrifice a Desert and whenever a Desert card is put into your graveyard from your hand or library,
  // <effect>": two triggers with the one effect, the sacrifice (read/trigger_sacrifice.js) and the zone change (read/trigger_mill.js)
  for (const rec of def.triggers.slice()) { const tx = String((rec.a && rec.a.text) || '').trim(), m = /^Whenever you sacrifice (an? [A-Za-z]+) and whenever (an? [A-Za-z]+ card is put into your graveyard from your hand or library), (.+)$/.exec(tx);
    if (!m || !rec.a.trigger || rec.a.trigger.event !== 'sacrifice') continue;
    def.triggers.push(Object.assign({}, rec, { a: Object.assign({}, rec.a, { text: 'Whenever ' + m[2] + ', ' + m[3], trigger: { event: 'mill', controller_scope: 'you' } }), idx: rec.idx + ':gy' }));
    const ai = (def.abilities || []).indexOf(rec.a); rec.a = Object.assign({}, rec.a, { text: 'Whenever you sacrifice ' + m[1] + ', ' + m[3] }); if (ai >= 0) def.abilities[ai] = rec.a; }   // (the record the data filed, and its ability: the sacrifice half)
  // e2 (Astrologian's Planisphere): a granted 'Whenever A and whenever B, <effect>' filed as two grants, each holding the effect under
  // its own half as a condition: each grant is the one trigger 'Whenever A, <effect>' / 'Whenever B, <effect>' (read/grant_ability.js)
  for (const ab of def.abilities || []) for (const e of (ab && ab.effects) || []) {
    if (!e || e.op !== 'grant_ability' || !e.granted || e.granted.kind !== 'triggered' || (e.sub || []).length !== 1) continue;
    const m = /^Whenever (.+?) and whenever (.+?), (.+)$/i.exec(String(e.text || '').trim()), c = e.sub[0].condition && String(e.sub[0].condition.text || '').trim();
    if (!m || !c) continue;
    const half = [m[1], m[2]].find(h => c.toLowerCase() === 'whenever ' + h.toLowerCase());
    if (!half) continue;
    e.text = 'Whenever ' + half + ', ' + m[3]; e.sub = [Object.assign({}, e.sub[0])]; delete e.sub[0].condition; delete e.rd;
  }
  for (const rec of def.triggers.slice()) { const h = require('./read/trigger_becomes_target').abilityHalf(rec, def); if (h) def.triggers.push(h); }   // c5c34c (Bill Potts)
  for (const rec of def.triggers.slice()) { const h = require('./read/trigger_becomes_target').missingTargetHalf(rec.a, def.abilities); if (h) def.triggers.push(Object.assign({}, rec, { a: h, idx: rec.idx + ':target' })); }   // T97 (Tectonic Giant)
  for (const rec of def.triggers.slice()) { const h = require('./block-events').missingBlockHalf(rec.a, def.abilities); if (h) def.triggers.push(Object.assign({}, rec, { a: h, idx: rec.idx + ':block' })); }   // T126 (Sapphire Dragon)
  // e2 (Norin the Wary): "When a player casts a spell or a creature attacks, exile Norin. Return it …" filed as the whole ability
  // under the first event and a headless fragment ("a creature attacks, exile Norin.") with word-less effects under the second:
  // each event its own ability with the whole effect (603.2: either event triggers it), the words split to match
  for (const ra of def.triggers.slice()) {
    const A = ra && ra.a, ta = String((A && A.text) || '').trim(), mw = /^(when(?:ever)?) /i.exec(ta);
    if (!mw || !A.trigger || !Array.isArray(A.effects)) continue;
    for (const rb of def.triggers.slice()) {
      const B = rb && rb.a, tb = String((B && B.text) || '').trim(), k = tb.indexOf(', ');
      if (!B || B === A || !B.trigger || B.trigger.event === A.trigger.event || /^when(?:ever)?\b/i.test(tb) || k < 0) continue;
      const c2 = tb.slice(0, k), at = ta.toLowerCase().indexOf(' or ' + c2.toLowerCase() + ', ');
      if (at < 0) continue;
      const c1 = ta.slice(mw[0].length, at), rest = ta.slice(at + 4 + c2.length + 2);
      if (!rest.toLowerCase().startsWith(tb.slice(k + 2).replace(/\.$/, '').toLowerCase())) continue;
      const A2 = Object.assign({}, A, { text: mw[1] + ' ' + c1 + ', ' + rest }), B2 = Object.assign({}, B, { text: mw[1] + ' ' + c2 + ', ' + rest, effects: JSON.parse(JSON.stringify(A.effects)) });
      ra.a = A2; rb.a = B2;
      if (Array.isArray(def.abilities)) def.abilities = def.abilities.map(x => x === A ? A2 : x === B ? B2 : x);
      break;
    }
  }
  // e2 (the Cases, 719): "To solve — <condition>. (If unsolved, solve at the beginning of your end step.)" is a triggered ability
  // (719.3b): at the beginning of your end step, if the Case is unsolved and the condition holds, it becomes solved. The data
  // files that line many ways (a static branch, an end-step trigger with a folded condition, a change_type): one record from
  // the printed line instead (Game#active: never once solved; effects.js transform_flip 'solve'); "Solved — …" lines work only
  // while it is solved (Game#active, read/branch.js case_solved)
  if ((def.subtypes || []).includes('Case')) {
    // e3e415 (Case of the Burning Masks): the data's cost piece "Solved — only if this Case is solved" is the "Solved —" line's own gate
    // (Game#active), not a cost: dropped
    for (const r of def.activated || []) { const c = r && r.a && r.a.cost; if (c && /^solved — only if this case is solved$/i.test(String(c.other || '').trim())) { const c2 = Object.assign({}, c); delete c2.other; r.a.cost = c2; } }
    const line = String(def.text || '').split('\n').map(l => l.trim()).find(l => /^to solve — /i.test(l));
    const m = line && /^to solve — (.+?)\.?\s*(?:\(if unsolved, solve at the beginning of your end step\.\))?$/i.exec(line);
    if (m) {
      const own = r => r && r.a && /^to solve\b/i.test(String(r.a.text || '').trim());
      for (const k of ['triggers', 'statics', 'activated', 'replacements']) if (Array.isArray(def[k])) def[k] = def[k].filter(r => !own(r));
      if (Array.isArray(def.abilities)) def.abilities = def.abilities.filter(x => !own({ a: x }));   // (the lock reads the card's abilities: the record below stands in)
      const cond = 'If ' + m[1][0].toLowerCase() + m[1].slice(1);
      const a = { kind: 'triggered', trigger: { event: 'end_step', controller_scope: 'you', condition: null }, text: 'At the beginning of your end step, if this Case is unsolved and ' + m[1][0].toLowerCase() + m[1].slice(1) + ', this Case becomes solved.',
        effects: [{ op: 'branch', condition: { text: cond }, sub: [{ op: 'transform_flip', text: 'this Case becomes solved' }], text: cond }] };
      def.triggers.push({ a, idx: 'case_solve', caseSolve: true });
      if (Array.isArray(def.abilities)) def.abilities.push(a);
    }
  }
  // c5c34c (Tombstone Stairwell): "At the beginning of each end step and when this enchantment leaves the battlefield, …" filed as
  // the end step's trigger alone: the leaving half is a record of its own, the same words (read/destroy.js src_tokens)
  for (const r of (def.triggers || []).slice()) {
    const ra = r && r.a;
    if (!ra || !ra.trigger || ra.trigger.event !== 'end_step' || !/^at the beginning of each end step and when this [a-z]+ leaves the battlefield, /i.test(String(ra.text || '').trim())) continue;
    const lt = String(ra.text).trim().replace(/^at the beginning of each end step and when (this [a-z]+) leaves the battlefield, /i, (m0, w) => 'When ' + w + ' leaves the battlefield, ');
    def.triggers.push({ a: Object.assign({}, ra, { text: lt, trigger: { event: 'ltb', subject: { or_self: true }, controller_scope: 'you', condition: null } }), idx: r.idx + ':ltb', endLtb: true });
  }
  // K8b: reconfigure <mana> (702.151a): "[Cost]: Attach this permanent to another target creature you control. Activate only as a
  // sorcery." and "[Cost]: Unattach this permanent. Activate only if this permanent is attached to a creature and only as a
  // sorcery." Both made here from read/keyword.js rdKw.reconfigure; the data's own (often missing: The Reality Chip, Rabbit
  // Battery) goes.
  if (def.keywords.has('reconfigure')) {
    const r = require('./read/keyword').kw(def, 'reconfigure');
    if (r && r.cost) {
      def.activated = def.activated.filter(x => !/^reconfigure\b/i.test(String(x.a.text || '').trim()));
      def.activated.push({ a: { kind: 'activated', cost: { mana: r.cost }, effects: [{ op: 'attach', text: 'Reconfigure', target: { who: 'you', object: { types: ['creature'], controller: 'you', other: true }, n_targets: 1 } }], text: 'Reconfigure ' + r.cost }, idx: 'reconfigure-kw' });
      def.activated.push({ a: { kind: 'activated', cost: { mana: r.cost }, effects: [{ op: 'attach', text: 'Reconfigure: unattach' }], text: 'Reconfigure ' + r.cost + ' (unattach)', onlyAttached: true }, idx: 'reconfigure-un' });
      // c5c34c (Razorfield Ripper): the other cost ("or {E}{E}{E}"): the same two abilities paid with energy
      if (r.alt) {
        def.activated.push({ a: { kind: 'activated', cost: { other: r.alt }, effects: [{ op: 'attach', text: 'Reconfigure', target: { who: 'you', object: { types: ['creature'], controller: 'you', other: true }, n_targets: 1 } }], text: 'Reconfigure ' + r.alt }, idx: 'reconfigure-alt' });
        def.activated.push({ a: { kind: 'activated', cost: { other: r.alt }, effects: [{ op: 'attach', text: 'Reconfigure: unattach' }], text: 'Reconfigure ' + r.alt + ' (unattach)', onlyAttached: true }, idx: 'reconfigure-alt-un' });
      }
    }
  }
  // Equip {N} the card data names only as a keyword (Wand of Orcus): the equip ability (702.6a), "attach to target creature
  // you control; activate only as a sorcery", as the data spells it out on other Equipment.
  { const p = def.isEquipment && def.keywords.has('equip') ? String(def.keywords.get('equip') || '').trim() : '';
    if (/^(?:\{[^}]+\})+$/.test(p) && !def.activated.some(r => /^equip\b/i.test(String(r.a.text || '')))) def.activated.push({ a: { kind: 'activated', cost: { mana: p }, effects: [{ op: 'attach', target: { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 } }], text: 'Equip ' + p }, idx: 'equip-kw' }); }
  // "Whenever <a land> is tapped for mana, add …" (Utopia Sprawl, Wild Growth, Mirari's Wake, Mana Flare, Crypt Ghast,
  // Gauntlet of Power) and "if you tap a permanent for mana, it produces twice / three times as much" (Mana Reflection,
  // Nyxbloom Ancient): triggered mana abilities, so no stack — read here as a rule of the source (`manaBonus`, `manaMult`)
  // that Game.sources() adds to what the tapped permanent makes. A land Aura keeps its enchant ability and is cast onto a land.
  def.manaBonus = []; def.manaMult = 1;
  for (const rec of def.triggers.slice()) {
    if (rec.a.trigger.event !== 'tapped_for_mana') continue;
    const sp = require('./read/add_mana').bonus(def, rec.a);
    if (!sp) continue;
    def.manaBonus.push(sp);
    def.triggers = def.triggers.filter(r => r !== rec);
  }
  def.manaMult = require('./read/add_mana').mult(def);
  { const mb = require('./read/add_mana').multBasic(def); if (mb !== 1) def.manaMultBasic = mb; }   // "If you tap a basic land for mana" (Virtue of Strength)
  // Rows whose IR lost the trigger: the printed line alone (Mirari's Wake, Zendikar Resurgent).
  if (!def.manaBonus.length) for (const line of String(def.text || '').split('\n')) {
    if (!require('./read/add_mana').isLandSameLine(line)) continue;
    const sp = require('./read/add_mana').bonus(def, { text: line.trim(), trigger: { event: 'tapped_for_mana', subject: {} }, effects: [{ op: 'add_mana', mana: 'one mana of any type that land produced' }] });
    if (sp) def.manaBonus.push(sp);
  }
  // "As this enters, choose a color." on a line of its own is a choice made as it enters (Game._entered), not an effect:
  // older rows wrote it as a modal add_mana static, newer ones as a `choose` replacement.
  const choosing = r => /^as this [a-z ]*?enters(?: the battlefield)?, choose a colou?r\.?$/i.test(String(r.a.text || '').trim());
  def.statics = def.statics.filter(r => !choosing(r)); def.replacements = def.replacements.filter(r => !choosing(r));
  if (def.isAura) { const en = require('./read/keyword').enchantLandWord(def); if (en) def.enchantLand = en; }   // P38c: "Enchant Forest", "Enchant land you control"
  // "~ isn't a creature as long as …" (Theros gods): creature-ness is conditional.
  def.notCreatureWhile = null;
  for (const rec of def.statics) for (const e of rec.a.effects || []) {
    if (e.op === 'restriction' && /isn'?t a creature/i.test((e.text || '') + (rec.a.text || '')) && (e.condition || rec.a.condition)) def.notCreatureWhile = e.condition || rec.a.condition;
  }
  // "This creature can't attack." about itself, with no condition (P44d: read/restriction.js atkCard; a "can't attack unless …"
  // or "can't attack alone" card attacks when its rule allows it: Game#cardAttackWhy / attackAllBad).
  def.cantAttack = def.restrictions.some(r => { if (r.kind !== 'cant_attack') return false; const rd = require('./read/restriction').cardRead(r, def); return !!(rd && rd.atk && rd.atk.who === 'self' && rd.atk.never && !rd.atk.when); });
  // A land with a basic land type taps for that colour even when the IR lists no ability.
  def.intrinsicMana = def.isLand ? def.subLc.filter(s => BASIC_LAND_MANA[s]).map(s => BASIC_LAND_MANA[s]) : [];
  if (def.isLand && lc(def.name) === 'wastes') def.intrinsicMana = ['C'];
  wardRecords(def);
  keywordTriggers(def);
  return def;
}

/**
 * Ward (ward.js): the printed instances are read from the printed keyword lines (`def.ward`); the card data's own copies of
 * them (a ward_like "Ward—Pay 3 life." record, a static "Ward {2}", a becomes_target trigger) are removed, and a granted
 * ward filed as grant_ability ("Minthara has ward {X}", 'Permanents you control have "Ward—Sacrifice a permanent."') is
 * read as the keyword grant it is. The ward keyword is kept only when the card prints it or nothing else is known.
 */
function wardRecords(def) {
  const W = require('./ward');
  delete def.ward;
  const wardish = e => W.isWard(e) || e.op === 'counter_spell' || (e.op === 'discard' && /ward/i.test(e.text || ''));
  const kwLine = t => { const l = String(t || '').replace(/\s*\([^)]*\)/g, '').trim(); return /\bward\b/i.test(l) && W.printedLines(l).length > 0; };
  for (const k of ['statics', 'triggers', 'activated', 'replacements']) {
    def[k] = def[k].filter(r => {
      if (!kwLine(r.a.text)) return true;
      const effs = r.a.effects || [];
      if (r.a.kind === 'ward_like' || effs.every(wardish)) return false;
      r.a = Object.assign({}, r.a, { effects: effs.filter(e => !W.isWard(e)) });
      return true;
    });
  }
  for (const r of def.statics) if ((r.a.effects || []).some(e => e.op === 'grant_ability' && W.isWard(e))) {
    const was = r.a;
    r.a = Object.assign({}, r.a, { effects: r.a.effects.map(e => (e.op === 'grant_ability' && W.isWard(e) ? Object.assign({}, e, { op: 'grant_keyword', keyword: 'ward' }) : e)) });
    // T133: the card's ability list is what the lock reads (partsOf): the same record there, or the old grant_ability stays visible
    const ai = (def.abilities || []).indexOf(was); if (ai >= 0) def.abilities[ai] = r.a;
  }
  const pr = W.printed(def);
  if (pr.length) { if (!def.keywords.has('ward')) def.keywords.set('ward', pr[0].text); }
  else if (def.keywords.has('ward') && String(def.faceText || def.text || '').trim() && !def.isToken) def.keywords.delete('ward');
}

// A "tapped for mana → add mana" trigger as a rule: read/add_mana.js bonus().

// Keyword abilities that are triggered abilities in the rules, written out as triggers the
// kernel runs like any other (they use the stack at a table). `check` is the "if" of the
// trigger; `run` is what it does on resolution.
/**
 * The trigger records a GRANTED instance of keyword `k` (with number `param`) gives a permanent: the same ones
 * keywordTriggers makes for a printed one, built once per (keyword, number). Game#kwTrigRecs adds them to the holder's.
 */
const KW_TRIG_RECS = new Map();
function keywordTriggerRecs(k, param) {
  const key = k + '|' + (param == null ? '' : param);
  if (!KW_TRIG_RECS.has(key)) {
    // (T133: provoke's records are built from its read keyword line (read/keyword.js kw1): the stub carries the bare line)
    const stub = { name: k, text: k === 'provoke' ? 'Provoke' : '', kwStub: true, keywords: new Map([[k, param == null ? '' : String(param)]]), triggers: [], types: new Set(), subLc: [] };
    keywordTriggers(stub);
    for (const r of stub.triggers) r.granted = true;
    KW_TRIG_RECS.set(key, stub.triggers);
  }
  return KW_TRIG_RECS.get(key);
}
/** K7: drop the card data's own copies of a keyword line (records whose text starts with it) from the def, and tell the lock
 * (def.rdKwSwap: that ability index is covered by the keyword) so their ops are not counted as the card's parts. */
function kwOwnCopies(def, re) {
  for (const z of ['replacements', 'triggers', 'statics']) if (def[z]) def[z] = def[z].filter(r => r.keyword || !re.test(String(r.a.text || '').trim()));
  const swap = def.rdKwSwap || (def.rdKwSwap = new Map());
  (def.abilities || []).forEach((a, i) => { if (a && re.test(String(a.text || '').trim())) swap.set(i, null); });
}
function keywordTriggers(def) {
  const kw = def.keywords;
  let idx = 900;
  const add = (event, subject, text, check, run) => {
    // The card data may spell the keyword out as a trigger of its own: this one replaces it.
    const own = new RegExp('^' + text + '\\b', 'i');
    def.triggers = def.triggers.filter(r => r.keyword || !own.test(String(r.a.text || '').trim()));
    // T3: tell the lock the data's own copy is covered by the keyword (its ops never run: Ulamog's Crusher's 'Annihilator 2'
    // filed as sacrifice_forced); a stub def (keywordTriggerRecs) has no abilities
    if (!def.kwStub) (def.abilities || []).forEach((a, i) => { if (a && a.kind === 'triggered' && own.test(String(a.text || '').trim())) (def.rdKwSwap || (def.rdKwSwap = new Map())).set(i, null); });
    def.triggers.push({ a: { kind: 'triggered', trigger: { event, subject, controller_scope: 'you' }, effects: [], text }, idx: idx++, check, run, keyword: true });
  };
  const payOrSacrifice = (g, src, cost, what, kind, life) => {
    if (src.zone !== 'battlefield') return;
    // T342: what the mana pays for ({ upkeepOf, kind }: "Spend this mana only to pay cumulative upkeep costs", Game spendOnly)
    const on = kind ? { upkeepOf: src, kind } : null;
    // e3 (Thick-Skinned Goblin, read/cost.js kwcost echo zero): "You may pay {0} rather than pay the echo cost for permanents you control"
    if (what === 'echo' && cost && g.bf.some(o => !o.neutered && !o.faceDown && (o.def.statics || []).some(rec => (rec.a.effects || []).some(e => e.op === 'cost_reduction' && (() => { const rk = require('./read/cost').read(e, rec.a, o.def); return rk && rk.scope === 'kwcost' && rk.kw === 'echo' && rk.zero; })()) && g.active(o, rec)))) cost = parseCost('{0}');
    let plan = cost ? (g.livePlan ? g.livePlan(cost, null, on) : g.planPay(cost, on)) : null;
    // c5c34c (Snowfall, read/add_mana.js cuOnly): each Island tapped for this payment also adds {U} per Snowfall ({U}{U} if that Island is
    // snow), mana only a cumulative upkeep cost can use: Islands are tapped while they still pay part of the cost, the rest planned as usual
    if (kind === 'cumulative' && cost && !cost.x && !g.pilot.chooseMayPay && !life) {
      const cub = g.manaBonuses().list.filter(x => x.sp && x.sp.cuOnly && x.src.zone === 'battlefield');
      const F = require('./filter');
      const isl = cub.length ? g.bf.filter(o => o.zone === 'battlefield' && !o.tapped && !o.phasedOut && g.isLandObj(o) && F.hasSub(g, o, 'island')) : [];
      if (isl.length && (cost.generic > 0 || cost.pips.includes('U'))) {
        const snow = o => !!(o.def.supertypes && o.def.supertypes.has('snow')), worth = o => 1 + cub.length * (snow(o) ? 2 : 1);
        const left = { generic: cost.generic, pips: cost.pips.slice() }, used = [];
        for (const o of isl.sort((x, y) => worth(y) - worth(x))) {
          if (!(left.generic > 0 || left.pips.includes('U'))) break;
          let w = worth(o); used.push(o);
          while (w > 0 && left.pips.includes('U')) { left.pips.splice(left.pips.indexOf('U'), 1); w--; }
          while (w > 0 && left.generic > 0) { left.generic--; w--; }
        }
        for (const o of used) o.tapped = true;
        const done = !left.generic && !left.pips.length, rest = done ? null : g.planPay(Object.assign({}, cost, left), on);
        if (done || rest) {
          g.dirty(); if (g.tappedNow) g.tappedNow(used);
          if (rest) g.pay(rest);
          src.cuSpent = used.map(() => 'U');
          g.note(`    taps ${used.map(o => o.def.name).join(', ')} (Snowfall: additional {U} for cumulative upkeep)`);
          g.note(`    pay ${what} for ${src.def.name}`); return;
        }
        for (const o of used) o.tapped = false;
      }
    }
    // Live play: the person decides whether to pay (only a live pilot has chooseMayPay).
    if (plan && g.pilot.chooseMayPay && !g.pilot.chooseMayPay(g, { src }, { mana: (cost.generic ? '{' + cost.generic + '}' : '') + cost.pips.map(p => '{' + p + '}').join('') + ' (' + what + ')' })) plan = null;
    if (plan && life && g.you.life < life) plan = null;   // (T326 batch K: mana and life together, Infernal Darkness: 119.4)
    if (plan && kind === 'cumulative') src.cuSpent = (plan.spentUnits || []).map(x => String(x.u || '')).filter(u => /[WUBRGC]/.test(u)).map(u => u.replace(/[^WUBRGC]/g, ''));   // e3 (Balduvian Fallen): each unit's colours, for "each {B} or {R} spent this way"
    if (plan) { g.pay(plan); if (life) g.loseLife(life, { pay: true }); g.note(`    pay ${what}${life ? ' and ' + life + ' life' : ''} for ${src.def.name}`); if (what === 'echo') g.emit('echo_paid', { obj: src, controller: 'you' }); } else { g.note(`    ${what} not paid`); g.sacrifice(src); }   // (c5c34c Shah of Naar Isle: 'echo_paid', "when this creature's echo cost is paid")
  };
  // Exalted (702.83): Game#combatPhase puts one trigger per instance on the stack (granted ones too); the card data's own
  // "Exalted" trigger (which pumped the exalted permanent) is dropped.
  // Unleash (K7): Game#_entered asks for the counter (702.98a); the data's own always-on 'enters with a +1/+1 counter'
  // replacement (Carnival Hellsteed & co.: two counters) goes.
  if (kw.has('unleash')) kwOwnCopies(def, /^unleash\b/i);
  // T31: the data's own spelled-out unearth (Fire-Field Ogre, Shambling Remains, Dregscape Sliver: an ACTIVATED "Unearth {U}{B}{R}"
  // record offered on the battlefield; Royal Warden: a graveyard ability beside the keyword's): Game#graveyardKeywordOptions runs
  // the printed keyword (702.84a), so the copies are dropped
  if (kw.has('unearth') && !def.kwStub) { const ue = /^unearth\b/i; kwOwnCopies(def, ue); for (const z of ['activated', 'gyAbilities', 'alternative']) if (def[z]) def[z] = def[z].filter(r => !ue.test(String(((r && r.a) || r || {}).text || '').trim())); }
  // T54: the data's own spelled-out "Crew N" / "Saddle N" ACTIVATED record (Thundersteel Colossus, Trained Arynx: "Tap any number
  // of creatures you control with total power N or more", unread as a cost): Game#crew / #saddle run the printed keyword
  // (702.122a, 702.171a), so the copy goes, only when the keyword reads and its N is the record's
  for (const k of ['crew', 'saddle']) if (kw.has(k) && !def.kwStub) {
    let r = null; try { r = require('./read/keyword').kw1(def, k); } catch (_) { r = null; }
    const n = r && !r.unread ? +r.param : NaN;
    if (!Number.isFinite(n) || n < 1) continue;
    const re = new RegExp('^' + k + ' ' + n + '(?!\\d)(?:\\s*\\([^)]*\\))?\\s*$', 'i');
    if (def.activated) def.activated = def.activated.filter(x => !re.test(String(((x && x.a) || x || {}).text || '').trim()));
    (def.abilities || []).forEach((a, i) => { if (a && a.kind === 'activated' && re.test(String(a.text || '').trim())) (def.rdKwSwap || (def.rdKwSwap = new Map())).set(i, null); });
  }
  // Amplify N (POOLA, 702.38a): Game#_entered reveals and counts; the data's own 'Amplify N' replacement goes.
  if (kw.has('amplify')) kwOwnCopies(def, /^amplify\b/i);
  // Ripple N (POOLA, 702.60a): Game#cast (Game#ripple); the data's own 'Ripple N' cast trigger goes.
  if (kw.has('ripple')) kwOwnCopies(def, /^ripple\b/i);
  if (kw.has('haunt')) kwOwnCopies(def, /^haunt\b/i);
  if (kw.has('demonstrate')) kwOwnCopies(def, /^demonstrate\b/i);   // T326 (Transforming Flourish): Game#cast runs the rule's trigger (702.144a); the data's own copy goes
  if (kw.has('paradigm')) kwOwnCopies(def, /^paradigm\b/i);   // T4: the data's own 'Paradigm (…)' static (Restoration Seminar: exile + copy_spell): Game#castParadigm runs the rule
  if (kw.has('epic')) kwOwnCopies(def, /^epic\b/i);
  if (kw.has('gravestorm')) kwOwnCopies(def, /^gravestorm\b/i);   // T10: Game#cast runs the rule's trigger (702.69a)
  // T10: the data's own copy of the 'Companion — <deck condition>' line (a static or a card restriction): a deck rule, never in play
  if (kw.has('companion')) { kwOwnCopies(def, /^companion\s*[\u2014-]/i); if (def.restrictions) def.restrictions = def.restrictions.filter(r => !/^companion\s*[\u2014-]/i.test(String((r && (r.text || (r.a && r.a.text))) || '').trim())); }
  // Learn (701.48a, T10): the data files the printed "learn" as a modal of its two choices (reveal a Lesson from outside the game /
  // discard a card to draw a card), as a lone reveal or search, or as a draw. A Commander game has no cards outside the game, so
  // learn is the rummage alone: every such effect becomes the one draw read/draw.js reads as form 'learn' (effects.js rummage).
  if (kw.has('learn')) {
    const LESSON = /\blesson card[^.]*outside the game/i;
    const isLesson = o => [].concat(o || []).some(x => x && LESSON.test(String(x.text || '') + ' ' + String((x.target && x.target.object && x.target.object.text) || '')));
    const learnify = e => { for (const k of Object.keys(e)) delete e[k]; Object.assign(e, { op: 'draw', target: { who: 'you' }, text: 'learn' }); };
    for (const z of ['statics', 'triggers', 'activated', 'replacements']) for (const r of def[z] || []) for (const e of (r.a && r.a.effects) || []) {
      if (!e || !/(?:^|[.,:"\u201d]\s)learn\.?$/i.test(String(r.a.text || '').replace(/\([^)]*\)/g, '').trim())) continue;
      if (e.op === 'modal' && e.modes && Array.isArray(e.modes.options) && e.modes.options.length === 2 && e.modes.options.some(isLesson)) learnify(e);
      else if (['reveal', 'search_library'].includes(e.op) && (/^learn\.?$/i.test(String(e.text || '').trim()) || LESSON.test(String(e.text || '')))) learnify(e);
    }
  }
  // Time travel (701.55a, POOLA): the data files "Time travel." as a put_counter of time counters on some cards (Wibbly-wobbly,
  // Timey-wimey; Time Beetle) and as the keyword action on others (Rotating Fireplace): the action, read by read/proliferate.js.
  // (c5c34c, The Girl in the Fireplace: also inside a granted trigger's sub, and the data's reminder words "time travel: for each
  // suspended card you own and each permanent you control with a time counter on it, you may add or remove a time counter")
  const ttSub = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'put_counter' && /^time travel: for each suspended card you own and each permanent you control with a time counter on it, you may add or remove a time counter\.?$/i.test(String(e.text || '').trim())) { e.op = 'proliferate'; e.keyword = 'Time Travel'; e.text = 'Time travel.'; delete e.rd; delete e.target; delete e.counter_kind; } ttSub(e.sub); } };
  if (kw.has('time travel')) for (const z of ['statics', 'triggers', 'activated']) for (const r of def[z] || []) ttSub(((r.a && r.a.effects) || []).flatMap(e => (e && e.op === 'grant_ability' ? [e] : [])));
  if (kw.has('time travel')) for (const z of ['statics', 'triggers', 'activated']) for (const r of def[z] || []) for (const e of (r.a && r.a.effects) || []) {
    if (e && e.op === 'put_counter' && e.counter_kind === 'time' && /^time travel\.?$/i.test(String(e.text || '').trim())) { e.op = 'proliferate'; e.keyword = 'Time Travel'; delete e.rd; delete e.target; delete e.counter_kind; }
  }
  // trip3 (Coward // Killer): a "Time travel." line the data filed as its reminder's steps (choose; add a time counter; or remove one):
  // the one keyword action
  if (kw.has('time travel')) for (const z of ['statics', 'triggers', 'activated']) for (const r of def[z] || []) {
    const L = (r.a && r.a.effects) || [];
    if (/^time travel\.?$/i.test(String(r.a && r.a.text || '').trim()) && L.length === 3 && L[0] && L[0].op === 'choose' && L[1] && L[1].op === 'put_counter' && L[1].counter_kind === 'time' && L[2] && L[2].op === 'remove_counter'
      && /^for each suspended card you own and each permanent you control with a time counter on it, you may add or remove a time counter/i.test(String(L[0].text || '').trim()))
      r.a.effects = [{ op: 'proliferate', keyword: 'Time Travel', text: 'Time travel.' }];
  }
  // T326: the kicker's own cost filed as an effect ("optional kicker cost: sacrifice an artifact or creature", Stomped by the Foot):
  // the cost is the kicker's (read/keyword.js parts, Game#cast kickParts), never an effect of the spell that sacrifices
  if (def.keywords && def.keywords.has && def.keywords.has('kicker')) for (const r of def.statics || []) if (r.a && Array.isArray(r.a.effects) && r.a.effects.some(e => e && /^optional kicker cost:/i.test(String(e.text || '')))) {
    const kr = require('./read/keyword').kw(def, 'kicker');
    // (filed as the other kicker lines are: the cost_increase of the "Kicker—…" line, which the kicker keyword reads)
    if (kr && !kr.unread && (kr.parts || []).length) r.a.effects = r.a.effects.map(e => (e && /^optional kicker cost:/i.test(String(e.text || '')) ? { op: 'cost_increase', target: { who: 'you' }, text: r.a.text } : e));
  }
  // mix18 (Savage Offensive): the "Kicker {G}" line's cost_increase carries the line itself as its condition: the keyword's own
  // words restated, no condition of their own (the kicker keyword reads the cost)
  if (def.keywords && def.keywords.has && def.keywords.has('kicker')) for (const r of def.statics || []) if (r.a && /^kicker\b/i.test(String(r.a.text || '').trim()) && Array.isArray(r.a.effects))
    for (const e of r.a.effects) if (e && e.op === 'cost_increase' && e.condition && String(e.condition.text || '').trim().toLowerCase() === String(r.a.text || '').trim().toLowerCase()) e.condition = null;
  // T326 (Crimson Fleet Commodore): "you become the monarch" filed as a grant_ability with keyword 'monarch': the action (724,
  // read/become_monarch.js)
  // T326 (Kytheon, Hero of Akros): "exile Kytheon, then return him to the battlefield transformed under his owner's control" filed as
  // an exile, a play_from_zone of the return's words and a wordless transform_flip: the return is the transform_flip's (read/
  // transform_flip.js 'return', from the card the exile moved), as the data files Chandra, Fire of Kaladesh's same words
  for (const z of ['triggers', 'activated']) for (const r of def[z] || []) { const es = r.a && r.a.effects; if (!Array.isArray(es)) continue;
    for (let i = 1; i + 1 < es.length; i++) { const p = es[i], q = es[i + 1];
      if (p && q && p.op === 'play_from_zone' && q.op === 'transform_flip' && !q.text && es[i - 1] && es[i - 1].op === 'exile' && /^return (?:him|her|it|them) to the battlefield transformed under (?:his|her|its|their) owner'?s control\.?$/i.test(String(p.text || '').trim())) {
        es.splice(i, 2, Object.assign({}, q, { text: p.text })); } } }
  // t326 (Gideon, Champion of Justice): "+1: Put a loyalty counter on Gideon for each creature target opponent controls." with the
  // data's note "on Gideon; the targeted opponent's creatures are counted" filed as the self target's filter words: no filter
  for (const z of ['statics', 'triggers', 'activated', 'loyaltyAbilities']) for (const r of def[z] || []) for (const e of (r.a && r.a.effects) || []) {
    if (e && e.op === 'put_counter' && e.target && e.target.object && e.target.object.or_self && /^on [^;]+; the targeted opponent'?s [a-z]+ are counted$/i.test(String(e.target.object.text || '').trim())) { e.target = Object.assign({}, e.target, { object: Object.assign({}, e.target.object) }); delete e.target.object.text; }
    // t326 (Garruk, Savage Herald): "−2: Target creature you control deals damage equal to its power to another target creature." with
    // the note "another target creature; source is target creature you control" as the filter and no words of its own: the bite's
    // sentence (as Contest of Claws holds it), read by read/damage.js
    if (e && e.op === 'damage' && !e.text && e.target && e.target.object && /^another target creature; source is target creature you control$/i.test(String(e.target.object.text || '').trim()) && r.a && /^(?:[+\u2212\u2013-]?\d+: )?target creature you control deals damage equal to its power to another target creature\.?$/i.test(String(r.a.text || '').trim())) {
      e.target = Object.assign({}, e.target, { object: Object.assign({}, e.target.object) }); delete e.target.object.text; e.text = String(r.a.text).trim().replace(/^[+\u2212\u2013-]?\d+: /, ''); } }
  // tw a915 game 37 (Flourishing Grapple: "Target creature or planeswalker an opponent controls that's red or white loses all abilities until
  // end of turn. Target creature you control deals damage equal to its power to that permanent.", the bite's target filed as a second
  // target with the note "that permanent; the damage source is target creature you control"): the permanent the step before targets
  for (const z of ['statics', 'triggers', 'activated']) for (const r of def[z] || []) { const es = (r.a && r.a.effects) || [];
    for (let i = 1; i < es.length; i++) { const e = es[i], p = es[i - 1];
      if (e && e.op === 'damage' && e.target && e.target.object && /^that permanent; the damage source is target creature you control$/i.test(String(e.target.object.text || '').trim())
        && p && p.target && p.target.n_targets === 1 && /^target creature you control deals damage equal to its power to that permanent\.?$/i.test(String(e.text || '').trim())) {
        { const ne = Object.assign({}, e, { text: 'Target creature you control deals damage equal to its power to that permanent.' }); delete ne.target; es[i] = ne; }
        if (!p.text) { const m = /^(target [^.]+? loses all abilities until end of turn\.)/i.exec(String(r.a.text || '').trim()); if (m) es[i - 1] = Object.assign({}, p, { text: m[1] }); } } } }
  for (const z of ['statics', 'triggers', 'activated', 'gyAbilities', 'loyaltyAbilities', 'handAbilities']) for (const r of def[z] || []) for (const e of (r.a && r.a.effects) || []) {
  // mix18 (Naga Fleshcrafter: "Put a +1/+1 counter on target nonlegendary creature you control"): the data's target dropped the
  // word, and a legendary creature was picked (every other creature became a copy of Princess Yue): the target's filter keeps it
  if (e && e.target && e.target.object && e.target.n_targets && !e.target.object.all && !e.target.object.text && !(e.target.object.sub || []).length) {
    const ob = e.target.object, m = /\btarget (nonlegendary|legendary) (creature|permanent|artifact)s?\b/i.exec(String(e.text || ''));
    if (m && (ob.types || []).map(x => String(x).toLowerCase()).includes(m[2].toLowerCase())) { e.target = Object.assign({}, e.target, { object: Object.assign({}, ob, { text: m[1].toLowerCase() }) }); }
  }
  }
  for (const z of ['statics', 'triggers', 'activated']) for (const r of def[z] || []) for (const e of (r.a && r.a.effects) || []) {
    // tw a3650 game 11, a3656 game 87 (Lantern Flare, "deals X damage to target creature or planeswalker and you gain X life. [X is the
    // number of creatures you control.]", cast for its mana cost: 0 damage, 0 life): a cleave card's bracketed "X is <amount>" is the X of
    // the normal cast (cleaveDef puts the cast's own X back: e.n.cleaveX)
    if (e && z === 'statics' && e.n && e.n.kind === 'x' && (def.alternative || []).some(x => x && x.name === 'cleave')) { const xm = /\[X is ([^\]]+?)\.?\]/.exec(String((r.a && r.a.text) || def.text || ''));
      if (xm) e.n = { kind: 'variable', formula: 'X, where X is ' + xm[1].trim(), cleaveX: true }; }
    // T326: a cleave card's bracketed "with <keyword>" the data dropped from what it counts or aims at (Winged Portent: "for each
    // creature you control [with flying]" filed as every creature): the printed spell's words keep it (cleaveDef removes it)
    // (T326, Fierce Retribution: the data's filter words "attacking (unless cast for its cleave cost)": the note is cleave's own, the
    // bracketed word stays for the normal cast; cleaveDef drops it for the cleave cast)
    if (e && z === 'statics' && (def.alternative || []).some(x => x && x.name === 'cleave')) for (const ob of [e.target && e.target.object, e.n && e.n.of]) if (ob && typeof ob.text === 'string' && /\s*\(unless cast for its cleave cost\)$/i.test(ob.text)) ob.text = ob.text.replace(/\s*\(unless cast for its cleave cost\)$/i, '').trim();
    // c5 (Parasitic Grasp): the data's note "[Human] is removed if cleave cost was paid" on an object whose sub holds the word: the sub is the filter (cleaveDef drops it)
    // e3e415 (Lunar Rejection): the data's note "Wolf or Werewolf restriction is removed if cast for its cleave cost" on an object whose sub holds both words: the same
    if (e && z === 'statics' && (def.alternative || []).some(x => x && x.name === 'cleave')) { const ob = e.target && e.target.object, m = ob && typeof ob.text === 'string' && /^([a-z]+) or ([a-z]+) restriction is removed if cast for its cleave cost$/i.exec(ob.text.trim()); if (m && [m[1], m[2]].every(w => (ob.sub || []).some(x => x.toLowerCase() === w.toLowerCase()))) delete ob.text; }
    if (e && z === 'statics' && (def.alternative || []).some(x => x && x.name === 'cleave')) { const ob = e.target && e.target.object, m = ob && typeof ob.text === 'string' && /^\[([a-z]+)\] is removed if cleave cost was paid$/i.exec(ob.text.trim()); if (m && (ob.sub || []).some(x => x.toLowerCase() === m[1].toLowerCase())) delete ob.text; }
    if (e && z === 'statics' && (def.alternative || []).some(x => x && x.name === 'cleave')) for (const ob of [e.target && e.target.object, e.n && e.n.of]) {
      const B = [...String(r.a.text || '').matchAll(/\[(with [a-z]+)\]/gi)].map(m => m[1].toLowerCase());
      if (ob && !ob.text && !ob.mv_cmp && B.length === 1 && !/^with mana\b/.test(B[0])) ob.text = B[0];
    }
    // T326 (Contagion): "Distribute two -2/-1 counters among one or two target creatures." with "distributed among one or two target
    // creatures" filed as the target's filter words: the distribution (read/put_counter.js distribute, from the ability's words), not a filter
    if (e && e.op === 'put_counter' && e.target && e.target.object && /^distributed among (?:one|two|three)(?:,? (?:or )?(?:one|two|three))* target creatures$/i.test(String(e.target.object.text || '').trim())) { e.target = Object.assign({}, e.target, { object: Object.assign({}, e.target.object) }); delete e.target.object.text; }
    // T326 batch E (Karona, False God): "creatures of the creature type of your choice get +3/+3 until end of turn" filed with the
    // choice as the filter words (and as the amount): every creature of a type its controller chooses as it resolves (effects.js
    // runList typeChoice; filter.js "of the chosen type")
    // (T326, Tribal Unity: "get +X/+X", the filter words without "creatures")
    // (trip3, Tribal Forcemage: "get +2/+2 and gain trample until end of turn": the grant the same choice's, ctx.typeChosen)
    if (e && (e.op === 'pump' || (e.op === 'grant_keyword' && /\bcreatures of the creature type of your choice get [+-]\d+\/[+-]\d+ and gain [a-z ]+ until end of turn\b/i.test(String(r.a.text || '')))) && e.target && e.target.object && /^(?:creatures )?of the creature type of your choice$/i.test(String(e.target.object.text || '').trim()) && /\bcreatures of the creature type of your choice get [+-](?:\d+|x)\/[+-](?:\d+|x) (?:and gain [a-z ]+ )?until end of turn\b/i.test(String(r.a.text || ''))) {
      e.target = Object.assign({}, e.target, { object: { types: ['creature'], text: 'of the chosen type', all: true } });
      if (e.n && /^creature type of your choice$/i.test(String(e.n.formula || '').trim())) delete e.n;
      Object.defineProperty(e, 'typeChoice', { value: true, enumerable: false, configurable: true, writable: true });
    }
    // trip3 (U.S.S. Farragut, Bold Explorer: "you may put a creature card from your hand onto the battlefield" filed as a reanimate, read
    // as a graveyard pick): the put from the hand Sneak Attack's data files as play_from_zone (read/play_from_zone.js form 'put')
    if (e && e.op === 'reanimate' && e.zone_from === 'hand' && e.zone_to === 'battlefield' && /^(?:you may )?put an? [a-z]+ card from your hand onto the battlefield\.?$/i.test(String(e.text || '').trim())) e.op = 'play_from_zone';
    // trip3 (Extinction: "Destroy all creatures of the creature type of your choice"): the same choice as it resolves, for a destroy
    if (e && e.op === 'destroy' && e.target && e.target.object && /^(?:creatures )?of the creature type of your choice$/i.test(String(e.target.object.text || '').trim()) && /^destroy all creatures of the creature type of your choice\.?$/i.test(String(e.text || r.a.text || '').trim())) {
      e.target = Object.assign({}, e.target, { object: Object.assign({}, e.target.object, { types: ['creature'], text: 'of the chosen type', all: true }) });
      Object.defineProperty(e, 'typeChoice', { value: true, enumerable: false, configurable: true, writable: true });
    }
    // T326 (Curse of the Pierced Heart): "this Aura deals 1 damage to that player or a planeswalker that player controls" filed as a
    // modal of two damages (the player, a planeswalker): one damage to that player, its controller may pick one of that player's
    // planeswalkers instead (read/damage.js orWalker), not a mode chosen as it goes on the stack
    if (e && e.op === 'modal' && /^(?:this (?:aura|enchantment|creature|artifact)|~) deals (\d+) damage to that player or a planeswalker that player controls\.?$/i.test(String(e.text || '').trim()) && e.modes && Array.isArray(e.modes.options) && e.modes.options.length === 2 && e.modes.options.every(o => [].concat(o).length === 1 && [].concat(o)[0].op === 'damage')) {
      const d0 = [].concat(e.modes.options[0])[0];
      r.a.effects[r.a.effects.indexOf(e)] = { op: 'damage', n: d0.n, target: { who: 'that_player' }, text: e.text };
    }
    // trip3 (Hidetsugu Consumes All): "Exile this Saga, then return it to the battlefield transformed under your control." filed as the
    // exile, a reanimate of the same words and a transform_flip "transformed": the shape Okiba Reckoner Raid's data has (the exile,
    // then the transform_flip with the return's words: read/transform_flip.js 'return')
    if (e && e.op === 'exile' && /^exile this saga\.?$/i.test(String(e.text || '').trim())) {
      const L = r.a.effects, i = L.indexOf(e), rn = L[i + 1], tf = L[i + 2];
      if (rn && tf && rn.op === 'reanimate' && tf.op === 'transform_flip' && /^then return it to the battlefield transformed under your control\.?$/i.test(String(rn.text || '').trim()) && /^transformed$/i.test(String(tf.text || '').trim())) { tf.text = rn.text; delete tf.rd; L.splice(i + 1, 1); if (e.target && e.target.object && e.target.object.or_self) e.target = { who: 'you', object: { or_self: true } }; delete e.zone_from; delete e.rd; }
    }
    // T326 (Okiba Reckoner Raid): "Exile this Saga" filed with no target: this permanent, as the data files Fable of the Mirror-Breaker's
    if (e && e.op === 'exile' && !e.target && /^exile this (?:saga|creature|permanent|enchantment|artifact|land)\.?$/i.test(String(e.text || '').trim())) e.target = { who: 'you', object: { or_self: true } };
    // T326: "Turn target creature face down. It's a 2/2 Cyberman artifact creature." filed as set_pt (Cyber Conversion): a face-down
    // turn (read/transform_flip.js), its "it's a …" the face-down characteristics
    if (e && e.op === 'set_pt' && /^(?:you may )?turn target [a-z' ]+ face down\. it's an? \d+\/\d+ [a-z ]*creature\.?$/i.test(String(e.text || ''))) { e.op = 'transform_flip'; delete e.rd; delete e.n; }
    // T326 batch 12: "{B}: Regenerate this creature." / "{1}{G}: Regenerate target Beast." filed as a grant_ability with the keyword
    // Regenerate and no granted ability (Toxic Nim, Krosan Warchief, Savage Thallid): the regenerate action (read/regenerate.js)
    if (e && z === 'activated' && e.op === 'grant_ability' && /^regenerate$/i.test(String(e.keyword || '')) && !(e.sub && e.sub.length) && !e.granted && /^[^:]+:\s*regenerate (?:this creature|target [a-z]+)\.?$/i.test(String(r.a.text || '').trim())) { e.op = 'regenerate'; delete e.keyword; delete e.rd; if (!e.text) e.text = String(r.a.text).trim().replace(/^[^:]+:\s*/, ''); }
    // e2 (Furnace Reins): 'it gains haste and "Whenever this creature deals combat damage to a player or battle, create a Treasure
    // token."' filed with the token and no granted shape or effects: the granted trigger and its one token (read/grant_ability.js)
    if (e && e.op === 'grant_ability' && !e.granted && !(e.sub && e.sub.length) && e.token && e.token.name
      && new RegExp('^"?whenever this creature deals combat damage to a player(?: or (?:battle|planeswalker))?, create an? ' + String(e.token.name).toLowerCase() + ' token\\.?"?$', 'i').test(String(e.text || '').trim())) {
      e.granted = { kind: 'triggered', event: 'deal_combat_damage' }; e.sub = [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: e.token, text: 'create a ' + e.token.name + ' token' }]; delete e.rd; }
    // e2 (Kira, Great Glass-Spinner): 'have "Whenever this creature becomes the target of a spell or ability for the first time each
    // turn, counter …"': the data's copy of the head's "for the first time each turn" on the effect is the head's (grant_ability tgt.first)
    if (e && e.op === 'grant_ability' && e.granted && e.granted.event === 'becomes_target' && /\bfor the first time each turn, /i.test(String(e.text || ''))) for (const x of e.sub || []) if (x && x.condition && /^for the first time each turn\.?$/i.test(String(x.condition.text || '').trim())) x.condition = null;
    // e2 (Mirror Shield): '"Whenever a creature with deathtouch blocks or becomes blocked by this creature, destroy that creature."' filed
    // as two grants (block / becomes_blocked) with garbled notes: the same trigger from the holder's side ("this creature blocks or
    // becomes blocked by a creature with deathtouch", block-events.js), "that creature" the other creature of the pair (evt.other)
    { const mm = e && e.op === 'grant_ability' && e.granted && /^(?:block|becomes_blocked)$/.test(e.granted.event || '') && /^"?whenever a creature (with [a-z ]+) blocks or becomes blocked by this creature, destroy that creature\.?"?$/i.exec(String(e.text || '').trim());
      if (mm && (e.sub || []).length === 1 && e.sub[0].op === 'destroy') { e.text = 'Whenever this creature blocks or becomes blocked by a creature ' + mm[1].toLowerCase() + ', destroy that creature.'; e.sub = [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], text: 'that creature (the other creature)' } } }]; } }
    // mix16 (Mana Cache "put a charge counter on this enchantment for each untapped land that player controls"): a count the data
    // filed with no words of its own while the effect's words say whose: those words (read/amount.js: each player's own, perPlayer)
    { const n = e && e.n, pm = n && n.kind === 'count' && n.of && !n.of.text && !n.of.zone && /\bfor each ([a-z ,'-]+? (?:that player|they) controls?)\.?$/i.exec(String(e.text || '').trim());
      if (pm) n.of = Object.assign({}, n.of, { text: pm[1].replace(/ they controls$/i, ' they control') }); }
    // e2 (Clockspinning): "Choose a counter on target permanent or suspended card. Remove that counter from that permanent or card or put
    // another of those counters on it." filed as two modes: one step (read/put_counter.js another_kind orRemove; the kind and add or
    // remove chosen as it resolves)
    if (e && e.op === 'modal' && e.modes && (e.modes.options || []).length === 2 && /^choose a counter on target permanent(?: or suspended card)?\. remove that counter from that permanent(?: or card)? or put another of those counters on it\.?$/i.test(String(e.text || '').trim())) {
      const t = e.text, tg = { who: 'any', object: Object.assign({ types: ['permanent'] }, /\bor suspended card\b/i.test(t) ? { orSusp: true } : {}), n_targets: 1 }; for (const k of Object.keys(e)) delete e[k]; Object.assign(e, { op: 'put_counter', counter_kind: 'chosen', n: { kind: 'fixed', value: 1 }, target: tg, text: t }); }
    // e2 (Arcade Gannon): "Once during each of your turns, you may cast an artifact or Human spell from your graveyard with mana value
    // less than or equal to …" filed as a modal of one permission per kind: the one standing permission (read/play_from_zone.js)
    if (e && e.op === 'modal' && e.modes && (e.modes.options || []).length && e.modes.options.every(o => [].concat(o).every(x => x && x.op === 'play_from_zone')) && MN.head(/once during each of your turns, you may cast an? [a-z]+(?: or [a-z]+)+ spell from your graveyard with mana value less than or equal to [^.]+\.?$/, 'i').test(String(r.a.text || '').trim())) {
      for (const k of Object.keys(e)) delete e[k]; Object.assign(e, { op: 'play_from_zone', zone_from: 'graveyard', target: { who: 'you' }, text: String(r.a.text).trim() }); }
    // e2 (Jhoira's Timebug): "If that permanent or card has a time counter on it, you may remove a time counter from it or put another
    // time counter on it." filed as a branch on a two-mode modal: one put_counter (read/put_counter.js 'time_one')
    if (e && e.op === 'branch' && /^if that permanent or card has a time counter on it, you may remove a time counter from it or put another time counter on it\.?$/i.test(String(e.text || '').trim()) && (e.sub || []).length === 1 && e.sub[0].op === 'modal') {
      const t = e.text, tg = { who: 'you', object: { controller: 'you' } }; for (const k of Object.keys(e)) delete e[k]; Object.assign(e, { op: 'put_counter', counter_kind: 'time', n: { kind: 'fixed', value: 1 }, target: tg, text: t }); }
    // e2 (Fatespinner): "that player chooses draw step, main phase, or combat phase. The player skips each instance of the chosen
    // step or phase this turn." filed as a modal of three skip_steps: one skip_step that player chooses (read/skip_step.js 'chosen')
    if (e && e.op === 'modal' && /^that player chooses ((?:[a-z]+ (?:step|phase), )+or [a-z]+ (?:step|phase))\. the player skips each instance of the chosen step or phase this turn\.?$/i.test(String(e.text || '').trim())) {
      const t = e.text; for (const k of Object.keys(e)) delete e[k]; Object.assign(e, { op: 'skip_step', text: t }); }
    if (e && e.op === 'grant_ability' && e.keyword === 'monarch' && !(e.sub && e.sub.length) && /\byou become the monarch\b/i.test(String(r.a.text || ''))) { e.op = 'become_monarch'; delete e.keyword; delete e.rd; if (!e.text) e.text = 'you become the monarch'; }
  }
  // an instant or sorcery whose printed "Time travel." line the data left without any effect (All of History, All at Once):
  // the spell's own effect, first as printed
  if (kw.has('time travel') && [...(def.types || [])].some(t => t === 'instant' || t === 'sorcery') && /^time travel\.(?:\s*\(|$)/im.test(String(def.text || '')) && !(def.statics || []).some(r => ((r.a && r.a.effects) || []).some(e => e && e.op === 'proliferate')))
    def.statics.unshift({ a: { kind: 'static', effects: [{ op: 'proliferate', keyword: 'Time Travel', text: 'Time travel.' }], text: 'Time travel.' }, idx: 'time travel' });   // POOLA: Game (resolve, upkeep) and Table#cantCastWhy run it   // POOLA: Game#hauntDies / HAUNT_REC run it
  // Radiance (POOLA, read/radiance.js): the line's single-target effects act on each other object sharing a colour (e.rdRad).
  if (kw.has('radiance')) require('./read/radiance').mark(def);
  if (kw.has('exalted')) def.triggers = def.triggers.filter(r => r.keyword || !/^exalted\b/i.test(String(r.a.text || '').trim()));
  // Battle cry, mentor, training: Game#combatPhase puts them on the stack (one per instance); the card data's own copy goes.
  // K4: firebending too (Game#combatPhase adds the mana from read/keyword.js; the data's own "Firebending N" attack trigger added it a second time)
  for (const k of ['battle cry', 'mentor', 'training', 'myriad', 'living weapon', 'firebending']) if (kw.has(k)) def.triggers = def.triggers.filter(r => r.keyword || !new RegExp('^' + k + '\\b', 'i').test(String(r.a.text || '').trim()));
  if (kw.has('evolve')) {
    const bigger = (g, ctx) => { const o = ctx.evt && ctx.evt.obj, s = ctx.src; if (!o || !s || o.zone !== 'battlefield' || s.zone !== 'battlefield') return false; const a = g.chars(o), b = g.chars(s); return a.power > b.power || a.toughness > b.toughness; };
    // T326 (Watchful Radstag): "Whenever this creature evolves, …" (702.100d; read/trigger_counter_placed.js form 'evolves'): on the stack after the counter
    add('etb', { types: ['creature'], controller: 'you', other: true }, 'Evolve', bigger, (g, ctx) => { if (!bigger(g, ctx)) return; g.addCounter(ctx.src, '+1/+1', 1);
      for (const rec of ctx.src.def.triggers || []) if (!rec.keyword && rec.a.trigger && rec.a.trigger.event === 'counter_placed' && require('./read/trigger_counter_placed').read(rec, ctx.src.def).form === 'evolves')
        g.queueDelayed(ctx.src, `${ctx.src.def.name} — ${String(rec.a.text || '').replace(/^whenever (?:this creature|~|[^,]+) evolves,\s*/i, '')}`, { effects: rec.a.effects, evt: { obj: ctx.src, controller: 'you' } }); });
  }
  // Graft N (702.58a): it enters with N +1/+1 counters (the data's own enters-with replacement); "Whenever another creature
  // enters, you may move a +1/+1 counter from this permanent onto it" (pilot.chooseGraft; the person is asked). The data's
  // spelled-out copy of the move trigger goes (read/keyword.js graftCopy).
  if (kw.has('graft') && require('./read/keyword').kw1(def, 'graft')) {
    const RKG = require('./read/keyword'), rg = RKG.kw1(def, 'graft');
    def.triggers = def.triggers.filter(r => r.keyword || !RKG.graftCopy(r.a.text));
    // the enters-with counters: N per instance (Game#_entered); the data's own copies (a replacement or static "Graft N") go
    for (const z of ['replacements', 'statics']) if (def[z]) def[z] = def[z].filter(r => !/^graft \d+\b/i.test(String(r.a.text || '').trim()));
    def.entersWith = Object.assign({}, def.entersWith || {}, { '+1/+1': ((def.entersWith || {})['+1/+1'] || 0) + rg.param * (rg.n || 1) });
    const has = (g, ctx) => { const o = ctx.evt && ctx.evt.obj, s = ctx.src; return !!o && !!s && o !== s && s.zone === 'battlefield' && ((s.counters || {})['+1/+1'] || 0) > 0; };
    add('etb', { types: ['creature'], controller: 'any', other: true }, 'Graft', has, (g, ctx) => {
      const o = ctx.evt.obj, s = ctx.src;
      if (!has(g, ctx) || o.zone !== 'battlefield') return;
      const og = (g.table ? g.table.games.find(x => x.bf.includes(o)) : null) || g;
      if (!(g.pilot.chooseGraft ? g.pilot.chooseGraft(g, s, o) : og === g)) return;
      g.addCounter(s, '+1/+1', -1); og.addCounter(o, '+1/+1', 1);
      g.note(`    graft: a +1/+1 counter moves from ${s.def.name} onto ${o.def.name}`);
    });
    for (const r of def.triggers) if (r.keyword && r.a.text === 'Graft') r.a.trigger.controller_scope = 'any';
  }
  if (kw.has('annihilator')) {
    const n = parseInt(kw.get('annihilator'), 10) || 1;
    add('attack', { or_self: true }, 'Annihilator', () => true, (g, ctx) => {
      const p = g.table ? (g.attackPlan && g.attackPlan.get(ctx.src)) : null, og = p && p.game;
      if (!og || og.eliminated) return;
      for (const o of og.pilot.chooseSacrifice(og, og.bf.slice(), Math.min(n, og.bf.length), null)) og.sacrifice(o);
      g.table.settle();
    });
  }
  // Provoke (702.39a, T4): "Whenever this creature attacks, you may have target creature defending player controls untap and
  // block it if able." The rule's own trigger, as IR the readers read: an optional target (up to one) chosen on the stack, the
  // block requirement on it (read/restriction.js block_req 'evt': the attacker; Table#blockReqs) and "untap it" (read/untap.js
  // 'aimed'). One per printed instance (702.39b); the data's own "Provoke" record (Deftblade Elite: both effects unread) goes.
  if (kw.has('provoke') && require('./read/keyword').kw1(def, 'provoke')) {
    def.triggers = def.triggers.filter(r => r.keyword || !/^provoke\b/i.test(String(r.a.text || '').trim()));
    const n = require('./read/keyword').kw1(def, 'provoke').n || 1;
    for (let i = 0; i < n; i++) {
      // the target is chosen as the trigger goes on the stack (a creature the defending player controls: required, 603.3d);
      // "you may" is asked as it resolves (read/optional.js, runList), and only then is it untapped ("If you do")
      const tgt = () => ({ who: 'any', n_targets: 1, object: { types: ['creature'], text: 'defending player controls' } });
      def.triggers.push({ a: { kind: 'triggered', trigger: { event: 'attack', subject: { or_self: true }, controller_scope: 'you' },
        effects: [{ op: 'restriction', restriction_kind: 'must_block', target: tgt(), duration: 'eot', text: 'you may have target creature defending player controls block it this combat if able' },
          { op: 'untap', text: 'untap it', condition: { text: 'If you do' } }],
        text: 'Whenever this creature attacks, you may have target creature defending player controls block it this combat if able. If you do, untap it.' }, idx: 'provoke:' + i, keyword: true });
    }
  }
  // Melee (702.121a): "Whenever this creature attacks, it gets +1/+1 until end of turn for each opponent you attacked with a
  // creature this combat" — players attacked (a planeswalker is not its controller), counted as the trigger resolves; each
  // instance triggers (a granted one too: Game#kwTrigRecs).
  if (kw.has('melee')) {
    add('attack', { or_self: true }, 'Melee', () => true, (g, ctx) => {
      const s = ctx.src; if (!s || s.zone !== 'battlefield') return;
      const atts = (g.combat && g.combat.attackers) || [], seen = new Set();
      for (const a of atts) { if (g.walkerPlan && g.walkerPlan.has(a)) continue; const p = g.table ? g.attackPlan && g.attackPlan.get(a) : g.livingOpps()[0]; if (p && !p.dead) seen.add(p); }
      const n = seen.size; if (!n) return;
      g.addMod(s, { p: n, t: n, until: 'eot' }); g.note(`    melee: ${s.def.name} gets +${n}/+${n}`);
    });
  }
  // Prowess (702.108a): "Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn." A trigger on the
  // stack, once per noncreature spell cast (not a copy, 707.10); each instance triggers (702.108b; a granted one: Game#kwTrigRecs).
  if (kw.has('prowess')) {
    // e2 (Thor Odinson: "Flying, vigilance, prowess, prowess"): one trigger per printed instance (702.108b); the data's copy glued to
    // the keyword line ("Flying, vigilance, prowess, prowess (Whenever you cast … twice.)") goes
    const kwLine = x => String((x && x.text) || '').replace(/\s*\([^)]*\)/g, '').trim();
    let n = 1;
    if (!def.kwStub) for (const x of def.abilities || []) { const t = kwLine(x); if (/^[a-z ,]+$/i.test(t)) n = Math.max(n, (t.match(/\bprowess\b/gi) || []).length); }
    if (n > 1) { const glued = r => !r.keyword && /\bprowess\b/i.test(kwLine(r.a)) && /^[a-z ,]+$/i.test(kwLine(r.a)) && /\(whenever you cast a noncreature spell\b/i.test(String(r.a.text || ''));
      def.triggers = def.triggers.filter(r => !glued(r));
      (def.abilities || []).forEach((x, i) => { if (x && x.kind === 'triggered' && glued({ a: x })) (def.rdKwSwap || (def.rdKwSwap = new Map())).set(i, null); }); }
    for (let i = 0; i < n; i++) add('cast_spell', null, 'Prowess', (g, ctx) => !!(ctx && ctx.evt && ctx.evt.obj && !ctx.evt.obj.def.isCreature && !ctx.evt.copy), (g, ctx) => {
      const s = ctx.src; if (!s || s.zone !== 'battlefield') return;
      g.addMod(s, { p: 1, t: 1, until: 'eot' }); g.note(`    prowess: ${s.def.name} gets +1/+1`);
    });
  }
  // Increment (702.190a, POOLA): "Whenever you cast a spell, if the amount of mana you spent to cast it is greater than this
  // creature's power or toughness, put a +1/+1 counter on this creature." The mana spent is the spell's own record
  // (Game#cast obj.manaSpent; a copy is not cast); the intervening if is checked as it triggers and as it resolves (603.4).
  if (kw.has('increment')) {
    const more = (g, ctx) => { const s = ctx && ctx.src, sp = ctx && ctx.evt && ctx.evt.obj; if (!s || !sp || ctx.evt.copy || s.zone !== 'battlefield') return false; const c = g.chars(s), m = sp.manaSpent || 0; return m > c.power || m > c.toughness; };
    add('cast_spell', null, 'Increment', more, (g, ctx) => {
      if (!more(g, ctx)) return;
      g.addCounter(ctx.src, '+1/+1', 1); g.note(`    increment: a +1/+1 counter on ${ctx.src.def.name}`);
    });
  }
  // Champion (702.72a, POOLA): "When this enters, sacrifice it unless you exile another <quality> you control. When this
  // leaves the battlefield, that card returns to the battlefield under its owner's control." Two linked triggers; the exiled
  // card is src.championed (keyed to this object: obj.moves, 400.7). The AI exiles its least valuable fit (a nontoken first);
  // the person chooses or exiles nothing (pilot.chooseChampion).
  if (kw.has('champion')) {
    const rc = require('./read/keyword').kw1(def, 'champion'), q = rc && !rc.unread ? rc.param : null;
    // T326 batch 11 (Changeling Hero, Titan, Berserker): the data's own triggers made of the reminder's two sentences: the keyword's below do it
    if (q && !def.kwStub) kwOwnCopies(def, /^when this (?:creature )?enters, sacrifice it unless you exile another [a-z ]+? you control\.?$|^when this (?:creature )?leaves the battlefield, that card returns to the battlefield\.?$/i);
    if (q) {
      const F = require('./filter');
      const fits = (g, s, o) => o !== s && o.zone === 'battlefield' && !o.phasedOut && (q.types ? g.isCreature(o) : q.subs.some(t => F.hasSub(g, o, t)));
      add('etb', { types: [], controller: 'you' }, 'Champion', (g, ctx) => !!(ctx && ctx.src && ctx.evt && ctx.evt.obj === ctx.src), (g, ctx) => {
        const s = ctx.src; if (!s || s.zone !== 'battlefield') return;
        const cands = g.bf.filter(o => fits(g, s, o));
        const pick = !cands.length ? null : g.pilot.chooseChampion ? g.pilot.chooseChampion(g, s, cands) : cands.slice().sort((a, b) => (a.isToken ? 1 : 0) - (b.isToken ? 1 : 0) || (a.def.mv || 0) - (b.def.mv || 0))[0];
        if (!pick) { g.note(`    champion: nothing exiled; ${s.def.name} is sacrificed`); g.sacrifice(s); return; }
        g.note(`    champion: ${s.def.name} exiles ${pick.def.name}`); g.move(pick, 'exile');
        if (pick.zone === 'exile') s.championed = { card: pick, moves: s.moves, at: pick.moves };
        // e2 (Mistbind Clique): "When a Faerie is championed with this creature, …": its own trigger, now (read/trigger_etb.js rd.championed)
        if (pick.zone === 'exile') for (const r of s.def.triggers || []) { const tr = r.a && r.a.trigger, cm = tr && /^when an? ([a-z]+) is championed with (?:this creature|~)$/i.exec(String((tr.condition && tr.condition.text) || '').trim());
          if (cm && F.hasSub(g, pick, cm[1].toLowerCase())) g.queue.push({ src: s, rec: Object.assign({}, r, { a: Object.assign({}, r.a, { trigger: Object.assign({}, tr, { condition: null, event: 'championed' }) }) }), evt: { obj: s, card: pick } }); }
      });
      // the leaves trigger: Game#emit queues CHAMPION_BACK_REC when an object with src.championed leaves
    }
  }
  // Frenzy N (702.68a): "Whenever this creature attacks and isn't blocked, it gets +N/+0 until end of turn." Each instance
  // triggers (a granted one too: Frenzy Sliver, Game#kwTrigRecs with its N).
  if (kw.has('frenzy')) {
    const n = parseInt(String(kw.get('frenzy') || (/\bfrenzy (\d+)/i.exec(def.text || '') || [])[1] || ''), 10);
    if (Number.isFinite(n)) add('unblocked', { or_self: true }, 'Frenzy', () => true, (g, ctx) => {
      const s = ctx.src; if (!s || s.zone !== 'battlefield') return;
      g.addMod(s, { p: n, t: 0, until: 'eot' }); g.note(`    frenzy ${n}: ${s.def.name} gets +${n}/+0`);
    });
  }
  if (kw.has('dethrone')) {
    const most = (g, ctx) => {
      const p = g.table ? (g.attackPlan && g.attackPlan.get(ctx.src)) : g.pilot.chooseDefender(g, ctx.src, 0);
      return !!p && p.life >= g.you.life && g.livingOpps().every(o => p.life >= o.life);
    };
    add('attack', { or_self: true }, 'Dethrone', most, (g, ctx) => g.addCounter(ctx.src, '+1/+1', 1));
  }
  if (kw.has('extort')) {
    // K3 (702.101a): "Whenever you cast a spell, you may pay {W/B}. If you do, …"; one trigger per printed instance
    // (702.101b; read/keyword.js rd.n). An unread wording records the gap and does nothing. The AI pays when the mana would
    // otherwise sit idle; the person's seat is asked (chooseMayPay).
    const rx = require('./read/keyword').kw(def, 'extort'), ux = !rx && def.rdKw && def.rdKw.extort && def.rdKw.extort.unread;
    const idle = g => g.available() >= 1 && !g.you.hand.some(o => !o.def.isLand && o.def.mv <= g.available() && g.pilot.priority(g, o) > 0);
    const XC = parseCost('{W/B}');
    for (let i = 0; i < ((rx && rx.n) || 1); i++) add('cast_spell', null, 'Extort', g => !!ux || g.isHuman || idle(g), (g, ctx) => {
      if (ux) { g.skip(def.name, 'extort not read: ' + ux); return; }
      const plan = g.livePlan ? g.livePlan(XC) : g.planPay(XC);
      if (!plan) { g.note('    extort: {W/B} cannot be paid'); return; }
      if (g.pilot.chooseMayPay && !g.pilot.chooseMayPay(g, { src: ctx && ctx.src }, { mana: '{W/B} (extort)' })) { g.note('    extort not paid'); return; }
      g.pay(plan);
      // 702.101a: each opponent loses 1 life and you gain life equal to the total life lost this way
      g.note(`    extort: each opponent loses 1 life`);
      let lost = 0;
      for (const o of g.livingOpps()) { const b = o.life; g.loseLifeOpp(o, 1); lost += Math.max(0, b - o.life); }
      g.gainLife(lost);
    });
  }
  // P51: echo's cost from read/keyword.js (rdKw.echo.cost, mana only); an unread "Echo—Discard a card." keeps its old play
  if (kw.has('echo')) {
    const re = require('./read/keyword').kw1(def, 'echo');
    const cost = re && (re.discard || re.sacLands) ? null : re ? parseCost(re.cost) : kw.get('echo') ? parseCost(kw.get('echo')) : def.cost;
    // T326 (Rakdos Headliner, read/keyword.js echo discard): "Echo—Discard a card": paid by discarding one (the person is asked; the AI pays with a card in hand)
    if (re && re.discard) add('upkeep', null, 'Echo', (g, ctx) => !ctx.src.echoDone && ctx.src.zone === 'battlefield', (g, ctx) => { ctx.src.echoDone = true; const src = ctx.src;
      if (src.zone !== 'battlefield') return;
      const pay = g.you.hand.length > 0 && (!g.pilot.chooseMayPay || g.pilot.chooseMayPay(g, { src }, { mana: 'discard a card (echo)' }));
      const c = pay ? (g.pilot.chooseDiscard(g, 1) || [])[0] : null;
      if (c && c.zone === 'hand') { g.discard(c); g.note(`    discard ${c.def.name} (echo) for ${src.def.name}`); } else { g.note('    echo not paid'); g.sacrifice(src); } });
    // e3e415 (Skizzik Surger, read/keyword.js echo sacLands): "Echo—Sacrifice two lands": that many of your lands, or it is sacrificed
    else if (re && re.sacLands) add('upkeep', null, 'Echo', (g, ctx) => !ctx.src.echoDone && ctx.src.zone === 'battlefield', (g, ctx) => { ctx.src.echoDone = true; const src = ctx.src;
      if (src.zone !== 'battlefield') return;
      const lands = g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && g.isLandObj(o) && !(g.table && g.table.sacBanWhy(g, o))), n = re.sacLands;
      const pay = lands.length >= n && (g.pilot.chooseMayPay ? g.pilot.chooseMayPay(g, { src }, { mana: 'sacrifice ' + n + ' lands (echo)' }) : lands.length >= n + 4);
      const picks = pay ? ((g.pilot.chooseSacrifice(g, lands, n, src) || []).filter(o => lands.includes(o)).slice(0, n)) : [];
      for (const o of lands) if (pay && picks.length < n && !picks.includes(o)) picks.push(o);
      if (pay && picks.length === n) { for (const o of picks) { g.note(`    sacrifice ${o.def.name} (echo) for ${src.def.name}`); g.sacrifice(o); } } else { g.note('    echo not paid'); g.sacrifice(src); } });
    else
    add('upkeep', null, 'Echo', (g, ctx) => !ctx.src.echoDone && ctx.src.zone === 'battlefield', (g, ctx) => { ctx.src.echoDone = true; payOrSacrifice(g, ctx.src, cost, 'echo'); });
  }
  // trip3 (Volcano Hellion): "This creature has echo {X}, where X is your life total" (a static, not the keyword): echo whose cost is
  // reckoned as the upkeep trigger resolves (read/grant_ability.js: the static's own grant is this)
  if (!kw.has('echo') && (def.statics || []).some(r => r && r.a && /^this creature has echo \{x\}, where x is your life total\.?$/i.test(String(r.a.text || '').trim())))
    add('upkeep', null, 'Echo', (g, ctx) => !ctx.src.echoDone && ctx.src.zone === 'battlefield', (g, ctx) => { ctx.src.echoDone = true; payOrSacrifice(g, ctx.src, parseCost('{' + Math.max(0, g.you.life | 0) + '}'), 'echo'); });
  // Modular N (702.43a): enters with N +1/+1 counters (Game#move); "When this permanent is put into a graveyard from the
  // battlefield, you may put a +1/+1 counter on target artifact creature for each +1/+1 counter on this permanent" —
  // a real targeted trigger (effects.js OPS.modular). Modular—Sunburst is not read: Game#audit leaves it blocking.
  // Modular—Sunburst (702.43b): modular with no number of its own; the counters come from sunburst (below, read/keyword.js).
  const rsb = kw.has('sunburst') ? require('./read/keyword').kw(def, 'sunburst') : null;
  const rmod = kw.has('modular') ? require('./read/keyword').kw(def, 'modular') : null;   // K1: read/keyword.js rd.param / rd.sunburst
  if (rmod && rmod.n && (rmod.sunburst ? rsb && rsb.modular : rmod.param > 0)) {
    def.modular = rmod.sunburst ? 0 : rmod.param;
    for (const k of ['replacements', 'triggers', 'statics']) def[k] = def[k].filter(r => r.keyword || !/^modular\b/i.test(String(r.a.text || '').trim()));   // K1: Power Depot's "Modular 1" filed as a replacement too
    // 603.3d: with no legal target it is not put on the stack
    const anyTarget = g => { const { modularTarget } = require('./effects'); return g.bf.concat(g.foreignBf()).some(o => modularTarget(g, o)); };
    def.triggers.push({ a: { kind: 'triggered', trigger: { event: 'dies', subject: { or_self: true }, controller_scope: 'you' },
      effects: [{ op: 'modular', text: 'you may put a +1/+1 counter on target artifact creature for each +1/+1 counter on this permanent' }], text: 'Modular' },
      idx: idx++, keyword: true, check: anyTarget });
  }
  // Bloodthirst N (702.54a): read as the permanent enters (Game#move); the card data's own copy of it goes.
  { const rbt = kw.has('bloodthirst') ? require('./read/keyword').kw(def, 'bloodthirst') : null;   // K1: read/keyword.js rd.param (N or 'X')
    if (rbt && rbt.n && rbt.param != null) def.bloodthirst = rbt.param; }
  if (def.bloodthirst) {
    for (const k of ['replacements', 'triggers', 'statics']) def[k] = def[k].filter(r => r.keyword || !/^bloodthirst\b/i.test(String(r.a.text || '').trim()));
  }
  // Afflict N (702.130a): Game#combatPhase queues it as blockers are declared; the card data's own copy goes.
  // Flanking, bushido, rampage: Game#dispatchBlocks queues them (one per instance); the card data's own copy goes.
  // Exploit: Game#_entered queues EXPLOIT_REC (one per instance, a granted one too); the card data's own copy ("Exploit",
  // "you may sacrifice a creature") goes.
  if (kw.has('exploit')) def.triggers = def.triggers.filter(r => r.keyword || !/^exploit\b/i.test(String(r.a.text || '').trim()));
  for (const k of ['flanking', 'bushido', 'rampage', 'poisonous']) if (kw.has(k)) def.triggers = def.triggers.filter(r => r.keyword || !new RegExp('^(?:art )?' + k + '\\b', 'i').test(String(r.a.text || '').trim()));
  if (kw.has('afflict')) def.triggers = def.triggers.filter(r => r.keyword || !/^afflict\b/i.test(String(r.a.text || '').trim()));
  // Enlist (Game#enlist), umbra armor (Game#umbraSave), read ahead (Game#move): read from the keyword; the data's copy goes.
  for (const [k, re] of [['enlist', /^enlist\b/i], ['umbra armor', /^(?:umbra|totem) armor\b/i], ['totem armor', /^(?:umbra|totem) armor\b/i], ['read ahead', /^read ahead\b/i]])
    if (kw.has(k)) for (const z of ['replacements', 'triggers', 'statics']) def[z] = def[z].filter(r => { if (r.keyword || !re.test(String(r.a.text || '').trim())) return true; if (typeof r.idx === 'number') (def.rdKwSwap || (def.rdKwSwap = new Map())).set(r.idx, null); return false; });   // (c5 Linebreaker Baloth: rdKwSwap marks the dropped copy, so the lock's parts skip its spelled-out reminder)
  // P39: soulshift, renown, fading run from read/keyword.js's fields (rd.param, rd.n); the card data's own copies go.
  const RK = require('./read/keyword');
  RK.renownTriggers(def);
  RK.crewedTriggers(def);   // P51: "whenever this Vehicle becomes crewed" (Game#crew)
  const dropKw = re => { for (const z of ['replacements', 'triggers', 'statics']) if (def[z]) def[z] = def[z].filter(r => r.keyword || !re.test(String(r.a.text || '').trim())); };
  // c5c34c (Bifur): the data's own 'Storied' static holding the reminder's words (branch + choose) goes: Game#storyCheck runs the keyword
  if (kw.has('storied')) { const swap = def.rdKwSwap || (def.rdKwSwap = new Map()); for (const z of ['replacements', 'triggers', 'statics']) if (def[z]) def[z] = def[z].filter(r => { if (r.keyword || !/^storied$/i.test(String(r.a.text || '').trim())) return true; if (typeof r.idx === 'number') swap.set(r.idx, null); return false; }); }
  // Sunburst (702.44a): "If this object is entering the battlefield as a creature, it enters with a +1/+1 counter on it for
  // each color of mana spent to cast it. Otherwise, it enters with that many charge counters on it." Game#_entered counts
  // (read/keyword.js coloursSpent); def.sunburst = the instances (702.44c). The card data's spelled-out copies go.
  if (rsb) {
    def.sunburst = rsb.n;
    const swap = def.rdKwSwap || (def.rdKwSwap = new Map()), own = /^(?:modular\s*[\u2014-]\s*)?sunburst\b/i;
    for (const z of ['replacements', 'triggers', 'statics']) if (def[z]) def[z] = def[z].filter(r => { if (r.keyword || !own.test(String(r.a.text || '').trim())) return true; if (typeof r.idx === 'number') swap.set(r.idx, null); return false; });
    if (rsb.modular) (def.abilities || []).forEach((a, i) => { if (a && a.kind === 'triggered' && own.test(String(a.text || '').trim())) swap.set(i, null); });
  }
  // Soulshift N (702.46a): "When this creature dies, you may return target Spirit card with mana value N or less from your
  // graveyard to your hand." One trigger per instance (702.46b); the return is read/reanimate.js's (a target, chosen as it goes
  // on the stack; none legal: not put on the stack, 603.3d).
  // K8b: ingest (702.115a): "Whenever this creature deals combat damage to a player, that player exiles the top card of their
  // library." The data files it as a deal_combat_damage trigger whose text is only the keyword ("Ingest"): its text becomes
  // the rule's, so read/trigger_deal_combat_damage.js and read/exile.js read it ("that player" = the damaged player).
  // One trigger per printed instance (rd.n), made from the rule's words when the data has none.
  if (kw.has('ingest')) RK.ingestTriggers(def);
  if (kw.has('soulshift')) {
    dropKw(/^soulshift\b/i);
    const r = RK.kw(def, 'soulshift');
    // T143: the data's own "Soulshift N" trigger record (no reminder words) never runs: the keyword's triggers below do
    if (r) { const swap = def.rdKwSwap || (def.rdKwSwap = new Map()); (def.abilities || []).forEach((a, i) => { if (a && a.kind === 'triggered' && /^soulshift \d+$/i.test(String(a.text || '').trim())) swap.set(i, null); }); }
    if (r) for (let i = 0; i < r.n; i++) {
      const words = `you may return target Spirit card with mana value ${r.param} or less from your graveyard to your hand`;
      def.triggers.push({ a: { kind: 'triggered', trigger: { event: 'dies', subject: { or_self: true }, controller_scope: 'you' },
        effects: [{ op: 'return_from_gy', zone_from: 'graveyard', zone_to: 'hand', text: words,
          target: { who: 'you', object: { sub: ['Spirit'], controller: 'you', zone: 'graveyard', mv_cmp: { op: '<=', n: r.param } }, n_targets: 1 } }],
        text: `Soulshift ${r.param} (When this creature dies, ${words}.)` }, idx: idx++, keyword: true, soulshift: r.param });
    }
  }
  // c5c34c (Kodama of the Center Tree): "~ has soulshift X, where X is the number of Spirits you control.": the soulshift trigger, X the
  // Spirits its controller controls as the trigger targets (filter.js mv_cmp spirits; read/grant_keyword.js 'soulshift_spirits')
  if (/\bhas soulshift X, where X is the number of Spirits you control\./.test(String(def.text || '')) && !(def.triggers || []).some(r => r && r.soulshift)) {
    const words = 'you may return target Spirit card with mana value X or less from your graveyard to your hand, where X is the number of Spirits you control';
    def.triggers.push({ a: { kind: 'triggered', trigger: { event: 'dies', subject: { or_self: true }, controller_scope: 'you' },
      effects: [{ op: 'return_from_gy', zone_from: 'graveyard', zone_to: 'hand', text: 'you may return target Spirit card with mana value X or less from your graveyard to your hand',
        target: { who: 'you', object: { sub: ['Spirit'], controller: 'you', zone: 'graveyard', mv_cmp: { op: '<=', n: 0, spirits: true } }, n_targets: 1 } }],
      text: `Soulshift X (When this creature dies, ${words}.)` }, idx: idx++, keyword: true, soulshift: 'X' });
  }
  // Renown N (702.112a): "When this creature deals combat damage to a player, if it isn't renowned, put N +1/+1 counters on
  // it and it becomes renowned." An intervening if (603.4): checked as it triggers and as it resolves. A new object is not
  // renowned (Game#move, 400.7). Granted renown (Aragorn) comes here too (Game#kwTrigRecs).
  if (kw.has('renown')) {
    dropKw(/^renown\b/i);
    const r = RK.kw(def, 'renown');
    if (r) for (let i = 0; i < r.n; i++) {
      const fresh = (g, ctx) => !!ctx.src && ctx.src.zone === 'battlefield' && !ctx.src.renowned && !!(ctx.evt && ctx.evt.opp);
      def.triggers.push({ a: { kind: 'triggered', trigger: { event: 'deal_combat_damage', subject: { or_self: true }, controller_scope: 'you' }, effects: [], text: 'Renown ' + r.param },
        idx: idx++, keyword: true, renownN: r.param, check: fresh, run: (g, ctx) => {   // (renownN: pilot.orderTriggers, the biggest first)
          const s = ctx.src; if (!fresh(g, ctx) || (s.home || g) !== g) return;
          g.addCounter(s, '+1/+1', r.param); s.renowned = true; g.dirty();
          g.note(`    renown ${r.param}: ${s.def.name} becomes renowned`);
          g.emit('becomes_renowned', { obj: s, controller: 'you' });
        } });
    }
  }
  // Fading N (702.32a): "This permanent enters with N fade counters on it" and "At the beginning of your upkeep, remove a fade
  // counter from this permanent. If you can't, sacrifice the permanent."
  if (kw.has('fading')) {
    dropKw(/^fading\b/i);
    const r = RK.kw(def, 'fading');
    if (r) {
      def.entersWith = Object.assign({}, def.entersWith || {}, { fade: r.param * r.n });
      for (let i = 0; i < r.n; i++) add('upkeep', null, 'Fading', (g, ctx) => ctx.src.zone === 'battlefield', (g, ctx) => {
        const s = ctx.src; if (s.zone !== 'battlefield') return;
        if (((s.counters || {}).fade || 0) > 0) { g.addCounter(s, 'fade', -1); g.note(`    fading: a fade counter comes off ${s.def.name} (${(s.counters || {}).fade || 0} left)`); }
        else { g.note(`    fading: no fade counter to remove; ${s.def.name} is sacrificed`); g.sacrifice(s); }
      });
    }
  }
  // K5 vanishing (702.63a, read/keyword.js rd { param, n }): enters with N time counters per instance (none for a bare
  // "Vanishing"); per instance an upkeep trigger "if it has a time counter on it, remove one" (an intervening if, 603.4) and a
  // trigger "when the last is removed, sacrifice it" (Game#addCounter emits last_time_counter, however it was removed).
  if (kw.has('vanishing')) {
    const r = RK.kw(def, 'vanishing');
    if (r) {
      for (const z of ['replacements', 'statics']) if (def[z]) def[z] = def[z].filter(x => x.keyword || !/^vanishing\b/i.test(String(x.a.text || '').trim()));
      // e2 (Out of Time): a bare "Vanishing" the data also filed as triggers of its own (an upkeep remove, a sacrifice): the keyword's
      if (!r.param && def.triggers) def.triggers = def.triggers.filter(x => x.keyword || !/^vanishing$/i.test(String(x.a.text || '').trim()));   // the data's copy of the keyword line ('Vanishing 1' as a replacement): the keyword runs instead
      if (r.param) def.entersWith = Object.assign({}, def.entersWith || {}, { time: ((def.entersWith || {}).time || 0) + r.param * r.n });
      const has = (g, ctx) => ctx.src.zone === 'battlefield' && ((ctx.src.counters || {}).time || 0) > 0;
      for (let i = 0; i < r.n; i++) {
        add('upkeep', null, 'Vanishing', has, (g, ctx) => { if (!has(g, ctx)) return; const s = ctx.src; g.addCounter(s, 'time', -1); g.note(`    vanishing: a time counter comes off ${s.def.name} (${(s.counters || {}).time || 0} left)`); });
        add('last_time_counter', { or_self: true }, 'Vanishing', (g, ctx) => !!ctx.evt && ctx.evt.obj === ctx.src, (g, ctx) => { const s = ctx.src; if (s.zone !== 'battlefield') return; g.note(`    vanishing: the last time counter is gone; ${s.def.name} is sacrificed`); g.sacrifice(s); });
      }
    }
  }
  // K5 soulbond (702.95a): "Whenever this creature or another unpaired creature you control enters, if you control both
  // this creature and that creature and both are unpaired, you may pair them" (one trigger per instance, 702.95f). The
  // intervening if is checked as it triggers and as it resolves (603.4); this creature entering chooses its partner among
  // the other unpaired creatures (pilot.chooseSoulbond, the person's seat asked: human.js), none is allowed (may).
  if (kw.has('soulbond') && RK.kw(def, 'soulbond')) {
    const free = (g, o) => !!o && o.zone === 'battlefield' && g.bf.includes(o) && g.isCreature(o) && !RK.pairedMate(o);
    const cands = (g, ctx) => { const s = ctx.src, o = ctx.evt && ctx.evt.obj; if (!free(g, s) || !o) return []; return o === s ? g.bf.filter(x => x !== s && free(g, x)) : (free(g, o) ? [o] : []); };
    add('etb', { types: ['creature'], controller: 'you' }, 'Soulbond', (g, ctx) => cands(g, ctx).length > 0, (g, ctx) => {
      const cs = cands(g, ctx); if (!cs.length) return;
      const m = g.pilot.chooseSoulbond ? g.pilot.chooseSoulbond(g, ctx.src, cs) : null;
      if (!m || !cs.includes(m)) { g.note(`    soulbond: ${ctx.src.def.name} is not paired`); return; }
      ctx.src.pairedWith = m; m.pairedWith = ctx.src; ctx.src.pairCtl = g; m.pairCtl = g; g.dirty();
      g.note(`    soulbond: ${ctx.src.def.name} is paired with ${m.def.name}`);
    });
  }
  // Impending (702.176a): "At the beginning of your end step, if this permanent's impending cost was paid and it has a time
  // counter on it, remove a time counter from it" (an intervening if: checked as it triggers and as it resolves).
  if (kw.has('impending')) {
    const has = (g, ctx) => ctx.src.zone === 'battlefield' && !!ctx.src.impending && ((ctx.src.counters || {}).time || 0) > 0;
    add('end_step', null, 'Impending', has, (g, ctx) => {
      if (!has(g, ctx)) return;
      const s = ctx.src; g.addCounter(s, 'time', -1); g.dirty();
      const left = (s.counters || {}).time || 0;
      g.note(`    ${s.def.name}: a time counter comes off (${left} left)${left ? '' : '; it is a creature now'}`);
    });
  }
  // P51: cumulative upkeep (702.24a): an age counter goes on (Game#addCounter: Doubling Season doubles it), then pay the
  // cost once for each age counter or sacrifice it. The cost from read/keyword.js: rdKw['cumulative upkeep'].cost (mana) or
  // .life (N life each); an unread payment keeps its old play (sacrificed: nothing is paid).
  if (kw.has('cumulative upkeep')) {
    const rc = require('./read/keyword').kw1(def, 'cumulative upkeep');
    const each = parseCost((rc && rc.cost) || (rc ? '' : kw.get('cumulative upkeep')) || '');
    // T326 (Hibernation's End): "Whenever you pay this enchantment's cumulative upkeep, …" (read/trigger_phase.js rd.cuPaid): put on
    // the stack once the upkeep is paid, i.e. the permanent is still there after it (not paying sacrifices it)
    add('upkeep', null, 'Cumulative upkeep', (g, ctx) => ctx.src.zone === 'battlefield', (g, ctx) => {
      const s0 = ctx.src, was = s0.zone === 'battlefield'; cuPay(g, ctx);
      // T326 (Thought Lash, read/trigger_state_trigger.js cu_unpaid): "When a player doesn't pay this enchantment's cumulative upkeep, …"
      if (was && s0.zone !== 'battlefield') for (const r of s0.def.triggers || []) { const st = r.a && r.a.trigger && r.a.trigger.event === 'state_trigger' ? require('./read/trigger_state_trigger').read(r, s0.def) : null; if (st && st.form === 'cu_unpaid') g.queueDelayed(s0, r.a.text, { effects: r.a.effects || [], evt: { obj: s0, controller: 'you' } }); }   // ("that player": the one who didn't pay, its controller)
      if (!was || s0.zone !== 'battlefield') return;
      for (const r of s0.def.triggers || []) { const st = r.a && r.a.trigger && r.a.trigger.event === 'upkeep' && !r.keyword ? require('./read/trigger_upkeep').read(r, s0.def) : null; if (st && st.cuPaid) g.queueDelayed(s0, r.a.text, { effects: r.a.effects || [] }); }
      for (const r of s0.def.triggers || []) { const st = r.a && r.a.trigger && r.a.trigger.event === 'state_trigger' ? require('./read/trigger_state_trigger').read(r, s0.def) : null; if (st && st.form === 'cu_paid') g.queueDelayed(s0, r.a.text, { effects: r.a.effects || [] }); }   // e3 (Balduvian Fallen)
    });
    const cuPay = (g, ctx) => {
      const s = ctx.src; if (s.zone !== 'battlefield') return;
      g.addCounter(s, 'age', 1);
      const c = s.counters = s.counters || {}; g.dirty();
      if (rc && rc.life) {
        const life = rc.life * (c.age || 0);
        // 119.4: a player can pay life only up to their life total; the AI keeps it while it leaves more than 10
        const can = g.you.life >= life;
        const yes = can && (g.pilot.chooseMayPay ? g.pilot.chooseMayPay(g, { src: s }, { life }) : g.you.life - life > 10);
        if (yes) { g.loseLife(life, { pay: true }); g.note(`    pay ${life} life (cumulative upkeep) for ${s.def.name}`); } else { g.note('    cumulative upkeep not paid'); g.sacrifice(s); }
        return;
      }
      // T192: an action paid once for each age counter (read/keyword.js act). The person is asked (human.js chooseUnless: the
      // pick, the discard, or yes/no with w.words); the AI pays while it is cheap. Not paid (or not payable): sacrificed.
      if (rc && rc.act) {
        const n = c.age || 0, P = g.isHuman && g.pilot.chooseUnless ? g.pilot : null, ctx1 = { src: s };
        const unpaid = () => { g.note('    cumulative upkeep not paid'); g.sacrifice(s); };
        if (rc.act === 'sac') {
          const is = o => rc.kind === 'permanent' || (rc.kind === 'creature' ? g.isCreature(o) : rc.kind === 'land' ? !!o.def.isLand : o.def.types.has(rc.kind));
          const cands = g.bf.filter(o => o.zone === 'battlefield' && is(o));
          let picks = null;
          if (cands.length >= n) {
            if (P) picks = P.chooseUnless(g, ctx1, { pick: { act: 'sacrifice', n }, cands, text: `unless you sacrifice ${n} ${rc.kind}${n > 1 ? 's' : ''}` });
            else { const others = cands.filter(o => o !== s); if (others.length >= n && n <= 2) picks = (g.pilot.chooseSacrifice(g, others, n, s) || []).filter(o => others.includes(o)).slice(0, n); }
          }
          if (!picks || picks.length < n) return unpaid();
          for (const o of picks) { g.note(`    sacrifices ${o.def.name} (cumulative upkeep)`); g.sacrifice(o); }
          return;
        }
        if (rc.act === 'discard') {
          if (g.you.hand.length < n) return unpaid();
          if (P) { if (!P.chooseUnless(g, ctx1, { discard: n, text: `unless you discard ${n} card${n > 1 ? 's' : ''}, sacrifice it` })) unpaid(); return; }   // (human.js discards)
          if (n > 2) return unpaid();
          for (const o of (g.pilot.chooseDiscard(g, n, s) || []).filter(o => o.zone === 'hand').slice(0, n)) { g.note(`    discards ${o.def.name} (cumulative upkeep)`); g.discard(o); }
          return;
        }
        if (rc.act === 'self_m1') {
          const yes = P ? P.chooseUnless(g, ctx1, { words: `put ${n} -1/-1 counter${n > 1 ? 's' : ''} on it`, text: '' }) : g.chars(s).toughness - n >= 1;
          if (!yes) return unpaid();
          g.addCounter(s, '-1/-1', n); g.dirty(); g.note(`    ${s.def.name}: ${n} -1/-1 counter${n > 1 ? 's' : ''} (cumulative upkeep)`);
          return;
        }
        // T194: draw / add mana / exile the top card / flip a coin, once for each age counter. A payment needs what it uses
        // (cards in the library to exile); drawing from an empty library is allowed (704.5b). The AI keeps it while cheap.
        if (rc.act === 'draw' || rc.act === 'add' || rc.act === 'exile_top' || rc.act === 'coin') {
          const what = rc.act === 'draw' ? `draw ${n} card${n > 1 ? 's' : ''}` : rc.act === 'add' ? 'add ' + Array(n).fill('{' + rc.colour + '}').join('') : rc.act === 'exile_top' ? `exile the top ${n} card${n > 1 ? 's' : ''} of your library` : `flip ${n} coin${n > 1 ? 's' : ''}`;
          if (rc.act === 'exile_top' && g.you.library.length < n) return unpaid();
          // a213 game 27 (Thought Lash's fourth age counter not paid with 55 cards in the library: "When a player doesn't pay this
          // enchantment's cumulative upkeep, exile all cards from their library", then decked): a payment whose refusal exiles our whole
          // library is made while the library covers it
          const ruin = rc.act === 'exile_top' && (s.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'state_trigger' && /\bdoesn'?t pay [^.]*cumulative upkeep\b[^.]*\bexiles? all cards from (?:their|your) library\b/i.test(String(r.a.text || '')));
          const yes = P ? P.chooseUnless(g, ctx1, { words: what, text: '' }) : rc.act === 'draw' ? n <= 2 && g.you.library.length > n + 5 : rc.act === 'exile_top' ? ruin || (n <= 3 && g.you.library.length > n + 10) : true;
          if (!yes) return unpaid();
          if (rc.act === 'draw') { g.draw(n); g.note(`    draws ${n} (cumulative upkeep)`); }
          else if (rc.act === 'add') { for (let i = 0; i < n; i++) g.you.pool.push(rc.colour); g.note(`    adds ${what.slice(4)} (cumulative upkeep)`); }
          else if (rc.act === 'exile_top') { for (let i = 0; i < n; i++) { const o = g.you.library[0]; if (o) g.move(o, 'exile'); } g.note(`    exiles the top ${n} (cumulative upkeep)`); }
          else for (let i = 0; i < n; i++) require('./filter').flipCoins(g, {}, s);
          return;
        }
        if (rc.act === 'gy_bottom') {   // T326 (Jötun Grunt): each payment, rc.num cards from a single graveyard to the bottom of their owner's library
          const gys = () => (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).map(h => h.you.graveyard).filter(gy => gy.length >= rc.num);
          if (gys().reduce((k, gy) => k + Math.floor(gy.length / rc.num), 0) < n) return unpaid();
          const yes = P ? P.chooseUnless(g, ctx1, { words: `put ${rc.num} cards from a single graveyard on the bottom of their owner's library, ${n} time${n > 1 ? 's' : ''}`, text: '' }) : n <= 3;
          if (!yes) return unpaid();
          for (let i = 0; i < n; i++) {
            const piles = gys(); if (!piles.length) break;
            let pick = (g.pilot.chooseGraveyardCards ? g.pilot.chooseGraveyardCards(g, piles, rc.num, ctx1) : null) || [];
            if (!(pick.length === rc.num && piles.some(gy => pick.every(o => gy.includes(o))))) pick = piles[0].slice(0, rc.num);
            for (const o of pick) { const h = o.home || g; h.move(o, 'library', { bottom: true }); }
            g.note(`    puts ${pick.map(o => o.def.name).join(', ')} on the bottom of their owner's library (cumulative upkeep)`);
          }
          return;
        }
        if (rc.act === 'opp_token') {   // T326 (Varchild's War-Riders): each payment, an opponent of your choice creates the token
          const tk = rc.token, say = `${tk.pt} ${tk.name}`;
          const yes = g.livingOpps().length && (P ? P.chooseUnless(g, ctx1, { words: `have an opponent create a ${say} creature token, ${n} time${n > 1 ? 's' : ''}`, text: '' }) : n <= 3);
          if (!yes) return unpaid();
          for (let i = 0; i < n; i++) {
            const live = g.livingOpps(); if (!live.length) break;
            const p = (g.pilot.choosePlayerFor ? g.pilot.choosePlayerFor(g, live, `creates a ${say} token`, ctx1) : null) || live[0];
            const h = p.game || p; h.createToken(tokenDef(tk)); g.note(`    ${h.name || 'an opponent'} creates a ${say} token (cumulative upkeep)`);
          }
          return;
        }
        if (rc.act === 'opp_p1') {   // e2 (Sheltering Ancient): each payment, a +1/+1 counter on a creature an opponent controls
          const cr = () => g.foreignBf().filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g).isCreature(o));
          if (!cr().length) return unpaid();
          const yes = P ? P.chooseUnless(g, ctx1, { words: `put ${n} +1/+1 counter${n > 1 ? 's' : ''} on creatures your opponents control`, text: '' }) : n <= 3;   // the AI: while cheap
          if (!yes) return unpaid();
          for (let i = 0; i < n; i++) {
            const c0 = cr(); if (!c0.length) break;
            const pk = (P && P.chooseCreatures ? (P.chooseCreatures(g, c0, 1, 'put a +1/+1 counter on') || [])[0] : null);
            const o = c0.includes(pk) ? pk : c0.slice().sort((x, y) => ((x.home || g).chars(x).power || 0) - ((y.home || g).chars(y).power || 0))[0];   // the AI: the smallest
            (o.home || g).addCounter(o, '+1/+1', 1); g.note(`    a +1/+1 counter on ${o.def.name} (cumulative upkeep)`);
          }
          return;
        }
        if (rc.act === 'steal_land') {   // e2 (Herald of Leshrac): each payment, gain control of a land you don't control (for good)
          const lands = () => g.foreignBf().filter(o => o.zone === 'battlefield' && !o.phasedOut && o.def.isLand);
          if (lands().length < n) return unpaid();
          const yes = P ? P.chooseUnless(g, ctx1, { words: `gain control of ${n} land${n > 1 ? 's' : ''} you don't control`, text: '' }) : true;   // the AI: always (it only gains)
          if (!yes) return unpaid();
          for (let i = 0; i < n; i++) {
            const c0 = lands(); if (!c0.length) break;
            const pk = (P && P.chooseOwnTargets ? (P.chooseOwnTargets(g, c0, 1, { op: 'gain_control', src: s }) || [])[0] : null);
            const o = c0.includes(pk) ? pk : c0.slice().sort((x, y) => (x.def.supertypes && x.def.supertypes.has('basic') ? 1 : 0) - (y.def.supertypes && y.def.supertypes.has('basic') ? 1 : 0))[0];   // the AI: a nonbasic first
            const nw = g.takeControl(o, {}); if (nw) g.note(`    gains control of ${o.def.name} (cumulative upkeep)`);
          }
          if (g.table) g.table.settle();
          return;
        }
        if (rc.act === 'opp_life') {
          const opps = g.livingOpps();
          const yes = opps.length && (P ? P.chooseUnless(g, ctx1, { words: `have an opponent gain ${rc.num} life, ${n} time${n > 1 ? 's' : ''}`, text: '' }) : n * rc.num <= 4);
          if (!yes) return unpaid();
          for (let i = 0; i < n; i++) {   // each payment: an opponent of your choice
            const live = g.livingOpps(); if (!live.length) break;
            const p = (g.pilot.choosePlayerFor ? g.pilot.choosePlayerFor(g, live, `gains ${rc.num} life`, ctx1) : null) || live[0];
            (p.game || p).gainLife(rc.num); g.note(`    ${p.game ? p.game.name : 'an opponent'} gains ${rc.num} life (cumulative upkeep)`);
          }
          return;
        }
        return unpaid();
      }
      const total = { generic: each.generic * c.age, pips: [], mv: each.mv * c.age };
      for (let i = 0; i < c.age; i++) total.pips.push(...each.pips);
      // Kept while it is cheap: up to two mana a turn.
      const life = rc && rc.lifeEach ? rc.lifeEach * c.age : 0;   // (T326 batch K: "Pay {B} and 1 life", the AI keeps more than 10 life)
      payOrSacrifice(g, s, each.mv > 0 && (g.isHuman || g.pilot.chooseMayPay || (total.generic + total.pips.length <= 2 && (!life || g.you.life - life > 10))) ? total : null, `cumulative upkeep (${total.generic + total.pips.length})`, 'cumulative', life);
    };
  }
}

const TOKEN_KEYWORDS = ['changeling', 'decayed', 'hexproof', 'shroud', 'firebending', 'flying', 'haste', 'double strike', 'vigilance', 'defender', 'lifelink', 'infect', 'indestructible',
  'trample', 'menace', 'reach', 'first strike', 'deathtouch', 'prowess', 'battle cry', 'mentor', 'training',
  'islandwalk', 'swampwalk', 'mountainwalk', 'forestwalk', 'plainswalk', 'banding', 'flanking'];   // (t326 Riftmarked Knight's Knight: flanking, Game#blockEvents FLANKING_REC)   // (c5 Errand of Duty: banding, Game#formBands)   // landwalk (702.14): Chasm Skulker's Squids
const tokenCache = new Map();

// The abilities a token is created with, read from its text into the same shape card abilities have.
// Returns null when any sentence is not one of the known shapes (the token is then logged as partly unmodelled).
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
function tokenAbilities(text, name) {
  const out = [];
  const me = '(?:this (?:token|creature)' + (name && String(name).trim().length >= 3 ? '|' + String(name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '') + ')';   // (T326: the token's own name, 201.5)
  let rest = String(text || '').replace(/\([^)]*\)/g, ' ').replace(/^["“]|["”]$/g, '').trim();
  // T326: a predefined token's reminder kept without its parentheses, "It's an artifact with "{1}, {T}, Sacrifice this token: …""
  // (April O'Neil, Human Element's Mutagen): the quoted ability is the token's own
  rest = rest.replace(/^it'?s an? (?:artifact|enchantment|land) with ["“](?=[^"“”]+$)/i, '').trim();
  const take = (re, fn) => { const m = re.exec(rest); if (!m) return false; rest = (rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length)).trim(); const a = fn(m); if (a) out.push(Object.assign(a, { text: a.text || m[0].trim() })); return true; };
  const you = { who: 'you' };
  const cost = s => { const mana = (/((?:\{[^}T]+\})+)/.exec(s) || [])[1] || null; const c = { mana, tap: /\{T\}/.test(s), sacrifice: /sacrifice this/i.test(s) ? { or_self: true } : null }; if (/discard a card/i.test(s)) c.discard = 1; return c; };
  // T87: a cost part list ("{1}, {T}, Discard a card, Sacrifice this token"): Blood's full text (111.10g) reads like the predefined one
  const CP = '((?:\\{[^}]+\\}|sacrifice this (?:token|artifact)|discard a card)(?:, (?:\\{[^}]+\\}|sacrifice this (?:token|artifact)|discard a card))*)';
  // T326: an Aura token's own words (The Rani, Preston Garvey): "enchant creature;" is its keyword (tokenDef); "Enchanted creature
  // gets +2/+2 and is goaded." and "Enchanted land has '{T}: Add one mana of any color.'" are the statics a printed Aura's data
  // holds for those words (Shiny Impetus, Unbridled Growth); before the token's own mana ability, which the quoted one is not
  take(/^enchant (?:creature|land)\s*(?:[;.]|\n)/i, () => null);
  // c5c34c (The Girl in the Fireplace): "Prevent all damage that would be dealt to this token." (the static a card's data holds for "… to
  // this creature", read/prevent_damage.js) and "Doctors you control have horsemanship." (a lord's grant to a creature type of yours)
  take(new RegExp('["“]?prevent all damage that would be dealt to ' + me + '\\.?["”]?', 'i'), () => ({ kind: 'static', text: 'Prevent all damage that would be dealt to this creature.', effects: [{ op: 'prevent_damage', target: { who: 'any', object: { or_self: true } }, text: 'Prevent all damage that would be dealt to this creature.' }] }));
  take(/["“]?([a-z]+)s you control have (flying|horsemanship|haste|vigilance|trample|lifelink|menace|deathtouch|first strike|reach)\.?["”]?/i, m => { const sb = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), k = m[2].toLowerCase();
    return { kind: 'static', layer: { layer: 6 }, applies_to: { sub: [sb], controller: 'you' }, text: m[0].replace(/["“”]/g, '').trim(), effects: [{ op: 'grant_keyword', keyword: k[0].toUpperCase() + k.slice(1), target: { who: 'you', object: { sub: [sb], controller: 'you' } }, text: m[0].replace(/["“”]/g, '').trim() }] }; });   // (e2: or its own line, Scriv's Contract)
  // e2 (Scriv, the Obligator's Contract): "Whenever enchanted creature attacks, it gets +2/+0 until end of turn if it's attacking one
  // of your opponents. Otherwise, its controller loses 2 life.": the attack trigger the card data files for a printed Aura's
  // "Whenever enchanted creature attacks" (event_player's rad-counter Aura), its pump and the other arm
  take(/whenever enchanted creature attacks, it gets \+(\d+)\/\+(\d+) until end of turn if it'?s attacking one of your opponents\. otherwise, its controller loses (\d+) life\.?/i, m => ({ kind: 'triggered',
    trigger: { event: 'attack', subject: { text: 'enchanted creature' }, controller_scope: 'any' },
    effects: [{ op: 'branch', condition: { text: "if it's attacking one of your opponents" }, sub: [{ op: 'pump', pump: { p: +m[1], t: +m[2] }, target: { who: 'any', object: { text: 'enchanted creature' }, n_targets: 1 }, duration: 'eot', text: 'it gets +' + m[1] + '/+' + m[2] + ' until end of turn' }] },
      { op: 'branch', condition: { text: 'Otherwise' }, sub: [{ op: 'lose_life', n: { kind: 'fixed', value: +m[3] }, target: { who: 'controller' }, text: 'its controller loses ' + m[3] + ' life' }] }] }));
  take(/enchanted creature gets \+(\d+)\/\+(\d+) and is goaded\.?(?=\s|$)/i, m => ({ kind: 'static', layer: { layer: 7, sublayer: 'c' }, applies_to: { types: ['creature'], text: 'enchanted creature' },
    effects: [{ op: 'pump', pump: { p: +m[1], t: +m[2] }, duration: 'while_condition' }, { op: 'goad', target: { who: 'any', object: { types: ['creature'], text: 'enchanted creature' } }, duration: 'while_condition' }], text: 'Enchanted creature gets +' + m[1] + '/+' + m[2] + ' and is goaded.' }));
  take(/enchanted land has ['"‘“]\{t\}: add one mana of any color\.?['"’”]\.?(?=\s|$)/i, () => ({ kind: 'static', layer: { layer: 6 }, applies_to: { types: ['land'], text: 'enchanted land' },
    effects: [{ op: 'grant_ability', granted: { kind: 'mana', cost_tap: true }, sub: [{ op: 'add_mana', n: { kind: 'fixed', value: 1 }, mana: 'any color' }], duration: 'while_condition', text: '{T}: Add one mana of any color.' }], text: 'Enchanted land has "{T}: Add one mana of any color."' }));
  // T326 (Kibo, Uktabi Prince's Banana): "{T}, Sacrifice this token: Add {R} or {G}. You gain 2 life.": a mana ability of one of two
  // colours whose resolution also gains life (the data's own shape for the same words on a land: add_mana "{R} or {G}", gain_life)
  take(/((?:\{[^}]+\}|sacrifice this (?:token|artifact))(?:, (?:\{[^}]+\}|sacrifice this (?:token|artifact)))*): add (\{[WUBRG]\} or \{[WUBRG]\})\. you gain (\d+) life\.?/i, m => ({ kind: 'mana', cost: cost(m[1]),
    effects: [{ op: 'add_mana', mana: m[2].toUpperCase(), target: you }, { op: 'gain_life', n: { kind: 'fixed', value: +m[3] }, target: you }] }));
  // trip3 (Woodwork Prodigy // Soul Tether's Heartwood): "{T}: Add {R} or {G}.": one of two colours (the data's own shape for a land)
  take(/((?:\{[^}]+\}|sacrifice this (?:token|artifact))(?:, (?:\{[^}]+\}|sacrifice this (?:token|artifact)))*): add (\{[WUBRGC]\} or \{[WUBRGC]\})\.?(?=\s|$)/i, m => ({ kind: 'mana', cost: cost(m[1]),
    effects: [{ op: 'add_mana', mana: m[2].toUpperCase(), target: you }] }));
  // mana: "{T}: Add {C}." / "Sacrifice this token: Add {C}." / "{T}, Sacrifice this token: Add three mana of any one color."
  take(/((?:\{[^}]+\}|sacrifice this (?:token|artifact|creature))(?:, (?:\{[^}]+\}|sacrifice this (?:token|artifact|creature)))*): add ((?:\{[^}]+\})+|(?:one|two|three) mana of any (?:one )?color)\.?( this mana can'?t be spent to cast a nonartifact spell\.?| spend this mana only to [^.]+\.?)?/i, m => {
    const any = /any/.test(m[2]), n = any ? NUM[m[2].split(' ')[0].toLowerCase()] : 1;
    const effects = [{ op: 'add_mana', mana: any ? 'any one color' : m[2], n: { kind: 'fixed', value: n } }];
    if (m[3]) effects.push({ op: 'restriction', text: /nonartifact/i.test(m[3]) ? 'Spend this mana only to cast artifact spells.' : m[3].trim() });
    return { kind: 'mana', cost: cost(m[1]), effects };
  });
  // mix11 (Ginger, Queen of Sweets's Gingerbrute): "{1}: This token can't be blocked this turn except by creatures with haste": the
  // printed Gingerbrute's own shape (restriction blocked_only_by on itself until end of turn)
  take(new RegExp('((?:\\{[^}]+\\})+): ' + me + " can'?t be blocked this turn except by creatures with ([a-z ]+?)\\.?(?=[;\\s]|$)", 'i'), m => ({ kind: 'activated', cost: cost(m[1]),
    effects: [{ op: 'restriction', restriction_kind: 'blocked_only_by', target: { who: 'you', object: { or_self: true } }, duration: 'eot', text: "can't be blocked this turn except by creatures with " + m[2].toLowerCase() }] }));
  take(/((?:\{[^}]+\}|sacrifice this (?:token|artifact))(?:, (?:\{[^}]+\}|sacrifice this (?:token|artifact)))*): you gain (\d+) life\.?/i, m => ({ kind: 'activated', cost: cost(m[1]), effects: [{ op: 'gain_life', n: { kind: 'fixed', value: +m[2] }, target: you }] }));
  // t326 (Sengir Nosferatu's Bat): "{1}{B}, Sacrifice this token: Return an exiled card named Sengir Nosferatu to the battlefield under its
  // owner's control." (read/reanimate.js 'named_exile')
  take(new RegExp("((?:\\{[^}]+\\})+, sacrifice this token): (return an exiled card named ([^.]+?) to the battlefield under its owner'?s control)\\.?", 'i'), m => ({ kind: 'activated', cost: cost(m[1]), text: m[0].trim(), effects: [{ op: 'reanimate', zone_from: 'exile', zone_to: 'battlefield', target: { who: 'you' }, text: m[2] + '.' }] }));
  take(new RegExp(CP + ': draw a card\\.?', 'i'), m => ({ kind: 'activated', cost: cost(m[1]), effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: you }] }));
  // t326 (Skeletonize, Drudge Spell's Skeleton): "{B}: Regenerate this token.": the regenerate action on itself (read/regenerate.js, as a card's "Regenerate this creature")
  take(new RegExp(CP + ': regenerate this (?:token|creature)\\.?', 'i'), m => ({ kind: 'activated', cost: cost(m[1]), text: m[1] + ': Regenerate this creature.', effects: [{ op: 'regenerate', text: 'Regenerate this creature.', target: { who: 'you', object: { or_self: true } } }] }));
  take(/((?:\{[^}]+\}|sacrifice this (?:token|artifact))(?:, (?:\{[^}]+\}|sacrifice this (?:token|artifact)))*): search your library for a basic land card, put it onto the battlefield tapped, then shuffle\.?/i, m => ({ kind: 'activated', cost: cost(m[1]),
    effects: [{ op: 'search_library', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { types: ['land'], text: 'basic land card' } }, zone_from: 'library', zone_to: 'battlefield', text: 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.' }] }));
  // e3e415 (Valor's Reach Tag Team's Warriors): "Whenever this token and at least one other creature token attack, put a +1/+1 counter
  // on this token.": the attack trigger read/trigger_attack.js reads (rd.others), the counter the data files for "on this creature"
  take(new RegExp('whenever ' + me + ' and at least one other creature token attack, put a \\+1/\\+1 counter on ' + me + '\\.?', 'i'), m => ({ kind: 'triggered',
    trigger: { event: 'attack', controller_scope: 'you', subject: { or_self: true } }, text: 'Whenever this creature and at least one other creature token attack, put a +1/+1 counter on this creature.',
    effects: [{ op: 'put_counter', n: { kind: 'fixed', value: 1 }, counter_kind: '+1/+1', target: { who: 'any', object: { or_self: true } }, text: 'put a +1/+1 counter on this creature.' }] }));
  // e2 (Ashiok, Nightmare Muse's Nightmare): "Whenever this token attacks or blocks, each opponent exiles the top two cards of their
  // library.": the attack and the block triggers the card data files for "attacks or blocks" (Embalmed Brawler), each with the exile
  // the data files for the same words (Sire of Stagnation's "exiles the top two cards of their library")
  take(/whenever this (?:token|creature) attacks or blocks, each opponent exiles the top (two|three|four|five) cards of their library\.?/i, m => {
    const tx = m[0].trim(), eff = () => [{ op: 'exile', target: { who: 'each_opponent' }, zone_from: 'library', zone_to: 'exile', n: { kind: 'fixed', value: NUM[m[1].toLowerCase()] }, text: 'each opponent exiles the top ' + m[1].toLowerCase() + ' cards of their library' }];
    out.push({ kind: 'triggered', trigger: { event: 'block', controller_scope: 'you', subject: { or_self: true } }, effects: eff(), text: tx });
    return { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you', subject: { or_self: true } }, effects: eff(), text: tx }; });
  // e2 (Smoke Spirits' Aid's Smoke Blessing): "When enchanted creature dies, it deals 1 damage to its controller and you create a
  // Treasure token.": the dies trigger the card data files for a printed Aura's "When enchanted creature dies" (Sticky Fingers), the
  // damage as Gimli, Counter of Kills' "deals 1 damage to that creature's controller", the Treasure as Goldspan Dragon's
  take(/when enchanted creature dies, it deals (\d+) damage to its controller and you create a treasure token\.?/i, m => ({ kind: 'triggered',
    trigger: { event: 'dies', subject: { types: ['creature'], text: 'enchanted creature' }, controller_scope: 'any' },
    effects: [{ op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'controller' }, text: 'it deals ' + m[1] + ' damage to its controller' },
      { op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Treasure', types: 'Artifact — Treasure', predefined: true }, text: 'you create a Treasure token' }] }));
  // T326: "Whenever this token blocks a creature, that creature doesn't untap during its controller's next untap step."
  // (Mesmerizing Benthid's Illusions): the trigger the card data files for Wall of Frost's same words
  take(/whenever this (?:token|creature) blocks a creature, that creature doesn'?t untap during its controller'?s next untap step\.?/i, () => ({ kind: 'triggered',
    trigger: { event: 'block', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'restriction', restriction_kind: 'cant_untap', target: { who: 'any', object: { types: ['creature'], text: 'that creature (the creature blocked)' } }, duration: 'while_condition', text: "doesn't untap during its controller's next untap step" }] }));
  // tw a53 (Greensleeves, Maro-Sorcerer's Giant Badger): "Whenever this token blocks, it gets +2/+2 until end of turn." (and attacks / attacks
  // or blocks / becomes blocked): a pump of itself on that event
  take(/whenever this (?:token|creature) (attacks or blocks|attacks|blocks|becomes blocked), it gets \+(\d+)\/\+(\d+) until end of turn\.?/i, m => {
    const w = m[1].toLowerCase(), eff = () => [{ op: 'pump', pump: { p: +m[2], t: +m[3] }, target: { who: 'you', object: { or_self: true } }, duration: 'eot', text: 'it gets +' + m[2] + '/+' + m[3] + ' until end of turn' }];
    const trig = ev => ({ kind: 'triggered', trigger: { event: ev, subject: { or_self: true }, controller_scope: 'you' }, effects: eff(), text: m[0].trim() });
    if (w === 'attacks or blocks') { out.push(trig('block')); return trig('attack'); }
    return trig(w === 'attacks' ? 'attack' : w === 'blocks' ? 'block' : 'becomes_blocked'); });
  // T326: "When this token becomes the target of a spell, sacrifice it." (Jace, Cunning Castaway's Illusion): the trigger the card
  // data files for Labyrinth Guardian's same words
  // e2 (Vrondiss, Rage of Ancients' Dragon Spirit): "When this token deals damage, sacrifice it."
  take(/when this (?:token|creature) deals damage, sacrifice it\.?/i, m => ({ kind: 'triggered', trigger: { event: 'deals_damage', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'sacrifice_forced', target: { who: 'controller', object: { or_self: true } } }], text: m[0] }));
  take(/when this (?:token|creature) becomes the target of a spell, sacrifice it\.?/i, m => ({ kind: 'triggered',
    trigger: { event: 'becomes_target', subject: { or_self: true }, controller_scope: 'any', condition: { text: 'of a spell' } },
    effects: [{ op: 'sacrifice_forced', target: { who: 'controller', object: { or_self: true } } }], text: m[0] }));
  // T326 batch E (Mythos of Illuna's copy): "When this token enters, if it's a creature, it fights up to one target creature you don't
  // control." (an intervening if: the token's own type as it enters, read/branch.js)
  take(/when this token enters, if it'?s a creature, it fights up to one target creature you don'?t control\.?/i, m => ({ kind: 'triggered',
    trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you', condition: null },
    effects: [{ op: 'branch', condition: { text: "if it's a creature" }, sub: [{ op: 'fight', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, up_to: true, n_targets: 1 }, text: "it fights up to one target creature you don't control." }] }], text: m[0] }));
  // mix10 (Aggressive Biomancy's copies): "When this token (creature) enters, it fights up to one target creature you don't control."
  take(/when this (?:token|creature) enters, it fights up to one target creature you don'?t control\.?/i, m => ({ kind: 'triggered',
    trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you', condition: null },
    effects: [{ op: 'fight', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, up_to: true, n_targets: 1 }, text: "it fights up to one target creature you don't control." }], text: m[0] }));
  // T87: Junk (111.10s): "{T}, Sacrifice this token: Exile the top card of your library. You may play that card this turn. Activate only as a sorcery."
  take(new RegExp(CP + ': exile the top card of your library\\. you may play that card this turn\\.(?: activate only as a sorcery\\.?)?', 'i'), m => ({ kind: 'activated', cost: cost(m[1]),
    effects: [{ op: 'exile', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, zone_from: 'library', zone_to: 'exile', text: 'Exile the top card of your library.' }, { op: 'play_from_zone', zone_from: 'exile', text: 'You may play that card this turn.' }] }));
  // T87: "{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery." (Ooze / Mutagen tokens)
  take(new RegExp(CP + ': put a \\+1/\\+1 counter on target creature\\.( activate only as a sorcery\\.?)?', 'i'), m => ({ kind: 'activated', cost: cost(m[1]), activation_limit: m[2] ? 'sorcery_only' : 'any_time',
    effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 1 }, target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'Put a +1/+1 counter on target creature.' }] }));
  // T87: Mercenary: "{T}: Target creature you control gets +1/+0 until end of turn. Activate only as a sorcery."
  take(new RegExp(CP + ': target creature you control gets \\+(\\d+)/\\+(\\d+) until end of turn\\.( activate only as a sorcery\\.?)?', 'i'), m => ({ kind: 'activated', cost: cost(m[1]), activation_limit: m[4] ? 'sorcery_only' : 'any_time',
    effects: [{ op: 'pump', pump: { p: +m[2], t: +m[3] }, duration: 'eot', target: { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 }, text: 'Target creature you control gets +' + m[2] + '/+' + m[3] + ' until end of turn.' }] }));
  // T326: "At the beginning of your upkeep, sacrifice this token and return target card named <Name> from your graveyard to the
  // battlefield. It gains haste until end of turn." (Rekindling Phoenix's Elemental): the card data's own shapes (a self
  // sacrifice_forced, a reanimate read/reanimate.js reads, a haste grant on what it returned)
  take(/at the beginning of your upkeep, sacrifice this token and return target card named ([a-z0-9' ,-]+?) from your graveyard to the battlefield\. it gains haste until end of turn\.?/i, m => ({ kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'you' },
    effects: [{ op: 'sacrifice_forced', target: { who: 'you', object: { or_self: true } } },
      { op: 'reanimate', zone_from: 'graveyard', zone_to: 'battlefield', target: { who: 'you', object: { named: m[1], zone: 'graveyard' }, n_targets: 1 }, text: 'return target card named ' + m[1] + ' from your graveyard to the battlefield' },
      { op: 'grant_keyword', keyword: 'Haste', duration: 'eot', text: 'It gains haste until end of turn.' }] }));
  // T326: "{3}{W}{B}{B}, {T}, Sacrifice this token: Return a card named Deathpact Angel from your graveyard to the battlefield."
  // (Deathpact Angel's Cleric): an untargeted return of a card of that name (the reanimate shape Rekindling Phoenix's Elemental uses)
  take(/((?:\{[^}]+\})+(?:, (?:\{[^}]+\}|sacrifice this (?:token|artifact)))*): return a card named ([a-z0-9' ,-]+?) from your graveyard to the battlefield\.?/i, m => ({ kind: 'activated', cost: cost(m[1]),
    effects: [{ op: 'reanimate', zone_from: 'graveyard', zone_to: 'battlefield', target: { who: 'you', object: { named: m[2], zone: 'graveyard' } }, text: 'Return a card named ' + m[2] + ' from your graveyard to the battlefield.' }] }));
  // T326: "When Jumblebones leaves the battlefield, return target card named Ozox, the Clattering King from your graveyard to your
  // hand." (Ozox's Jumblebones; the token's own name read as "this token" by tokenDef's selfName): Phyrexian Reclamation's shape,
  // the card of that name
  take(new RegExp('when ' + me + " leaves the battlefield, return target card named ([a-z0-9' ,-]+?) from your graveyard to your hand\\.?(?=[\"”]|\\s|$)", 'i'), m => ({ kind: 'triggered', trigger: { event: 'ltb', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'return_from_gy', target: { who: 'you', object: { named: m[1], zone: 'graveyard' }, n_targets: 1 }, zone_from: 'graveyard', zone_to: 'hand', text: 'Return target card named ' + m[1] + ' from your graveyard to your hand.' }],
    text: 'When this token leaves the battlefield, return target card named ' + m[1] + ' from your graveyard to your hand.' }));
  // T326 (Vesuvan Shapeshifter's copy exception): "At the beginning of your upkeep, you may turn this creature face down." (read/
  // transform_flip.js 'face_down': Game#turnFaceDown)
  take(new RegExp('at the beginning of your upkeep, you may turn ' + me + ' face down\\.?', 'i'), () => ({ kind: 'triggered', trigger: { event: 'upkeep', subject: { or_self: true }, controller_scope: 'you', condition: null, once_each_turn: false },
    effects: [{ op: 'transform_flip', text: 'you may turn this creature face down' }], text: 'At the beginning of your upkeep, you may turn this creature face down.' }));
  // T326: "At the beginning of your upkeep, sacrifice another creature. If you can't, this token deals 6 damage to you." (Rite of
  // Belzenlok's Demon): Lord of the Pit's own shape (a forced sacrifice of another creature, "if you can't" the damage)
  take(/at the beginning of your upkeep, sacrifice another creature\. if you can'?t, this (?:token|creature) deals (\d+) damage to you\.?/i, m => ({ kind: 'triggered',
    trigger: { event: 'upkeep', subject: { or_self: true }, controller_scope: 'you', condition: null, once_each_turn: false },
    effects: [{ op: 'sacrifice_forced', target: { who: 'you', object: { types: ['creature'], other: true } }, text: 'sacrifice another creature' },
      { op: 'branch', condition: { text: "If you can't" }, sub: [{ op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'you' } }] }],
    text: "At the beginning of your upkeep, sacrifice another creature. If you can't, this token deals " + m[1] + ' damage to you.' }));
  // T326: "Whenever this token deals damage to a planeswalker, destroy that planeswalker." (Vraska, Swarm's Eminence's Assassin):
  // the card data's own shape (Hooded Blightfang's: read/trigger_damage.js reads the recipient from the words)
  // e2: "Whenever this creature deals combat damage to a player, that player loses the game." (Vraska the Unseen's Assassins)
  take(/whenever this (?:token|creature) deals combat damage to a player, that player loses the game\.?/i, m => ({ kind: 'triggered', trigger: { event: 'deal_combat_damage', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'lose_game', target: { who: 'any', object: { text: 'that player' } }, text: 'that player loses the game' }], text: m[0].trim() }));
  take(/whenever this (?:token|creature) deals damage to a planeswalker, destroy that planeswalker\.?/i, m => ({ kind: 'triggered', trigger: { event: 'deals_damage', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'destroy', target: { who: 'any', object: { types: ['planeswalker'] }, n_targets: 1 }, text: 'destroy that planeswalker' }], text: 'Whenever this token deals damage to a planeswalker, destroy that planeswalker.' }));
  // c5 (Serpent Generator's Snake): "Whenever this creature deals damage to a player, that player gets a poison counter.": Pit Scorpion's
  // card data shape (read/trigger_deals_damage.js, read/put_counter.js)
  take(/whenever this (?:token|creature) deals damage to a player, that player gets a poison counter\.?/i, m => ({ kind: 'triggered', trigger: { event: 'deals_damage', subject: { or_self: true }, controller_scope: 'you', condition: { text: 'deals damage to a player' } },
    effects: [{ op: 'put_counter', n: { kind: 'fixed', value: 1 }, counter_kind: 'poison', target: { who: 'any' }, text: 'that player gets a poison counter' }], text: 'Whenever this creature deals damage to a player, that player gets a poison counter.' }));
  // T87: "When this token leaves the battlefield, it deals N damage to any target." (Weapons Manufacturing's Munitions)
  take(/when this (?:token|creature|artifact) leaves the battlefield, it deals (\d+) damage to any target\.?/i, m => ({ kind: 'triggered', trigger: { event: 'ltb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'any', n_targets: 1 } }] }));
  // T87: Pilot tokens: "This token [saddles Mounts and] crews Vehicles [and saddles Mounts] as though its power were N greater." (read/pump.js
  // crewBonus, Game#crewPower: crew and saddle both count it)
  take(/this token (?:saddles mounts and )?crews vehicles(?: and saddles mounts)? as though its power were \d+ greater\.?/i, m => ({ kind: 'static', effects: [{ op: 'pump', duration: 'permanent', text: m[0].trim() }] }));
  // T181: a land token's manland ability, as a land card's (Mutavault): "{1}: This token becomes a 2/2 creature with all creature
  // types until end of turn. It's still a land." (Mutable Explorer's Mutavaults); read/change_type.js reads the sentence
  take(/((?:\{[^}]+\})+): this (?:token|land) (becomes an? (\d+)\/(\d+) [^.]*?\bcreature\b[^.]*? until end of turn\. it'?s still a land)\.?/i, m => ({ kind: 'activated', cost: { mana: m[1].toUpperCase() },
    effects: [{ op: 'set_pt', pump: { p: +m[3], t: +m[4] }, duration: 'eot', target: { who: 'you', object: { or_self: true } }, text: 'This land ' + m[2] + '.' }], text: m[1].toUpperCase() + ': This land ' + m[2] + '.' }));
  // T87: "This token can't be blocked." (the 'unblockable' keyword Table#canBlock honours, read/restriction.js kwsFor)
  take(/this token can'?t be blocked\.?(?=\s|$)/i, m => ({ kind: 'static', effects: [{ op: 'restriction', restriction_kind: 'cant_be_blocked', text: m[0].trim() }] }));
  // T88: "When this token enters, it deals N damage to any target." (Outlaws' Merriment's Human Warrior with haste)
  take(/when this (?:token|creature) enters, it deals (\d+) damage to any target\.?/i, m => ({ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'any', n_targets: 1 } }] }));
  take(/when this (?:token|creature) dies, it deals (\d+) damage to any target\.?/i, m => ({ kind: 'triggered', trigger: { event: 'dies', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'any', n_targets: 1 } }] }));
  // "When this token dies, create a 6/6 blue Whale creature token with "When this token dies, create …"" (Reef Worm's chain):
  // the new token's own text (any depth of quotes) is kept as its abilities_text and read the same way when it is made.
  // (The outer quote may already be gone: the line above strips a closing quote at the end of the whole text.)
  take(/^when this (?:token|creature) dies, create (a|an|one|two|three|four|five) (\d+)\/(\d+) ((?:white|blue|black|red|green|colorless)(?:(?:,| and) (?:white|blue|black|red|green))*) ([A-Z][A-Za-z' -]*?) (artifact )?creature tokens?(?: with (.+?))?\.?$/i, m => {
    const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
    const inner = m[7] ? m[7].trim().replace(/^["'“‘]/, '').replace(/["'”’]?\.?["'”’]?$/, '').trim() : '';
    const token = { name: m[5].trim(), types: (m[6] ? 'Artifact Creature — ' : 'Creature — ') + m[5].trim(), colors: (m[4].toLowerCase().match(/white|blue|black|red|green/g) || []).map(c => COL[c]), pt: m[2] + '/' + m[3] };
    if (inner) token.abilities_text = inner + '.';
    return { kind: 'triggered', trigger: { event: 'dies', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'create_token', n: { kind: 'fixed', value: NUM[m[1].toLowerCase()] }, token, text: m[0].replace(/^when this (?:token|creature) dies, /i, '') }] };
  });
  // e2 (Kaito, Dancing Shadow's Drone): "When this token leaves the battlefield, each opponent loses 2 life and you gain 2 life."
  take(/when this (?:token|creature) leaves the battlefield, each opponent loses (\d+) life and you gain (\d+) life\.?/i, m => ({ kind: 'triggered', trigger: { event: 'ltb', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'lose_life', n: { kind: 'fixed', value: +m[1] }, target: { who: 'each_opponent' } }, { op: 'gain_life', n: { kind: 'fixed', value: +m[2] }, target: { who: 'you' } }], text: m[0].trim() }));
  take(/when this (?:token|aura) is put into a graveyard, each opponent loses (\d+) life\.?/i, m => ({ kind: 'triggered', trigger: { event: 'ltb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'lose_life', n: { kind: 'fixed', value: +m[1] }, target: { who: 'each_opponent' } }] }));
  // T199: an Equipment token's "Equipped creature gets +1/+1 and has vigilance, trample, and haste" (Mabel's Cragflame, Nahiri's
  // Stoneforged Blade, Dain's kin): the two statics an Equipment card's data holds (pump layer 7c, grant_keyword layer 6), and the
  // token's own printed keyword ("It has indestructible") kept; the keywords it grants are not its own (dropped in tokenDef)
  take(/equipped creature gets ([+-]\d+)\/([+-]\d+) and has ((?:first strike|double strike|vigilance|trample|haste|lifelink|deathtouch|flying|menace|reach|indestructible|hexproof)(?:(?:,|,? and) (?:first strike|double strike|vigilance|trample|haste|lifelink|deathtouch|flying|menace|reach|indestructible|hexproof))*)(?:\.|;|(?=\s+equip\b)|$)/i, m => {
    const at = { text: 'equipped creature' }, kws = m[3].split(/,? and |, /).map(k => k.trim()).filter(Boolean);
    out.push({ kind: 'static', applies_to: at, layer: { layer: 6 }, text: m[0].trim(), equipGrants: kws.map(k => k.toLowerCase()), effects: kws.map(k => ({ op: 'grant_keyword', keyword: k[0].toUpperCase() + k.slice(1), target: { who: 'you', object: { text: 'equipped creature' } }, duration: 'while_condition' })) });
    return { kind: 'static', applies_to: at, layer: { layer: 7, sublayer: 'c' }, effects: [{ op: 'pump', pump: { p: +m[1], t: +m[2] }, duration: 'while_condition' }] };
  });
  // T326: an Equipment token's "Equipped creature gets +1/+1 for each quest counter among permanents you control" (Moira Brown's
  // Wasteland Survival Guide): a card's own shape (Conqueror's Flail: a layer 7c pump whose amount read/amount.js counts)
  take(/equipped creature gets \+(\d+)\/\+(\d+) for each ([a-z0-9+\/ -]+? among permanents you control)\.?(?=\s|$)/i, m => ({ kind: 'static', applies_to: { text: 'equipped creature' }, layer: { layer: 7, sublayer: 'c' },
    effects: [{ op: 'pump', n: { kind: 'variable', formula: 'for each ' + m[3] }, text: 'Equipped creature gets +' + m[1] + '/+' + m[2] + ' for each ' + m[3] + '.' }], text: 'Equipped creature gets +' + m[1] + '/+' + m[2] + ' for each ' + m[3] + '.' }));
  // T326: an Equipment token's "Whenever equipped creature attacks, tap target creature defending player controls" (Icingdeath,
  // Frost Tongue): the trigger a printed Equipment's data holds for those words (Captain America's Shield)
  take(/whenever equipped creature attacks, tap target creature defending player controls\.?(?=\s|$)/i, m => ({ kind: 'triggered', trigger: { event: 'attack', subject: { text: 'equipped creature' }, controller_scope: 'you', condition: null, once_each_turn: false },
    effects: [{ op: 'tap', target: { who: 'any', object: { types: ['creature'], controller: 'opp', text: 'defending player controls' }, n_targets: 1 }, text: 'tap target creature defending player controls.' }], text: 'Whenever equipped creature attacks, tap target creature defending player controls.' }));
  take(/^(indestructible|hexproof|shroud)\.(?=\s)/i, () => null);   // T199: the Equipment token's own keyword (def.keywords)
  // T132: "Creatures you control attack each combat if able." (Goblin Spymaster's and Pursued Whale's tokens): a static on every
  // creature its controller controls, as a card's own (Goblin Rabblemaster); read/restriction.js kwsFor gives must_attack
  take(/creatures you control attack each combat if able\.?/i, m => { const obj = { types: ['creature'], controller: 'you', all: true };
    return { kind: 'static', applies_to: obj, effects: [{ op: 'restriction', restriction_kind: 'must_attack', target: { who: 'you', object: obj }, duration: 'while_condition', text: 'Creatures you control attack each combat if able.' }], text: 'Creatures you control attack each combat if able.' }; });
  // T132: "At the beginning of your upkeep, this token deals N damage to you." (Relic Robber's Goblin Construct): its controller's upkeep
  take(/at the beginning of your upkeep, this (?:token|creature) deals (\d+) damage to you\.?/i, m => ({ kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'you' }, effects: [{ op: 'damage', n: { kind: 'fixed', value: +m[1] }, target: { who: 'you' }, text: 'this token deals ' + m[1] + ' damage to you' }] }));
  // T132: "When this token dies, put a loyalty counter on each <Planeswalker type> you control." (Garruk, Cursed Huntsman's Wolves)
  take(/[Ww]hen this (?:token|creature) dies, put a loyalty counter on each ([A-Z][a-z]+) you control\.?/, m => { const obj = { types: ['planeswalker'], sub: [m[1]], controller: 'you', all: true };
    return { kind: 'triggered', trigger: { event: 'dies', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'put_counter', counter_kind: 'loyalty', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: obj }, text: 'put a loyalty counter on each ' + m[1] + ' you control' }] }; });
  take(new RegExp('^(?:' + TOKEN_KEYWORDS.join('|') + ')\\.(?=\\s|$)', 'i'), () => null);   // T132: a keyword sentence first ("Indestructible. Equipped creature ..."): def.keywords has it
  // e2 (Toggo, Goblin Weaponsmith's Rock): "Equipped creature has '{1}, {T}, Sacrifice Rock: This creature deals 2 damage to any target'":
  // the granted ability as a printed Equipment's data has it (Blazing Torch: read/grant_ability.js, the sacrifice the granting permanent)
  take(/equipped creature has ['"‘“]((?:\{[^}]+\}, )*)\{t\}, (sacrifice [^:'"’”]+): (?:this creature|it) deals (\d+) damage to any target\.?['"’”]\.?/i, m => {
    const tx = m[0].replace(/^equipped creature has ['"‘“]|['"’”]\.?$/gi, '').trim();
    return { kind: 'static', layer: { layer: 6 }, applies_to: { types: ['creature'], text: 'equipped creature' }, text: m[0].trim(),
      effects: [{ op: 'grant_ability', target: { who: 'any', object: { types: ['creature'], text: 'equipped creature' } }, duration: 'while_condition',
        granted: Object.assign({ kind: 'activated', cost_tap: true, cost_other: m[2].replace(/^./, c => c.toUpperCase()) }, m[1] ? { cost_mana: m[1].replace(/,\s*/g, '').toUpperCase() } : {}),
        sub: [{ op: 'damage', n: { kind: 'fixed', value: +m[3] }, target: { who: 'any', n_targets: 1 } }], text: tx }] }; });
  // (T326 Gwyndala's Neuroflux Heirloom: '"Equipped creature gets +1/+1" and equip {2}': the quoted ability before its equip)
  take(/(?:enchanted|equipped) creature gets ([+-]\d+)\/([+-]\d+)(?:\.|;|["”](?=\s+and equip \{))/i, m => ({ kind: 'static', applies_to: { text: 'equipped creature' }, effects: [{ op: 'pump', pump: { p: +m[1], t: +m[2] }, duration: 'permanent' }] }));
  // T220: "This token gets +2/+2 as long as an artifact entered the battlefield under your control this turn." (The Prydwen's
  // Knights): the static a card's "This creature gets +N/+N as long as <state>" is (read/pump.js reads the state from its words)
  take(/this token gets ([+-]\d+)\/([+-]\d+) as long as ([^."]+)\.?/i, m => ({ kind: 'static', layer: { layer: 7, sublayer: 'c' }, text: 'This creature gets ' + m[1] + '/' + m[2] + ' as long as ' + m[3] + '.',
    effects: [{ op: 'pump', pump: { p: +m[1], t: +m[2] }, duration: 'while_condition', condition: { text: 'as long as ' + m[3] }, text: 'This creature gets ' + m[1] + '/' + m[2] + ' as long as ' + m[3] + '.' }] }));
  // "This token gets +1/+1 for each other Rat you control."
  // …and "for each artifact you control" (Urza's Saga's Construct, itself one of them): a card type counts by type.
  take(/this (?:token|creature) gets \+(\d+)\/\+(\d+) for each (other )?([a-z]+) you control\.?/i, m => {
    const w = m[4].toLowerCase(), type = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'].includes(w);
    return { kind: 'static', layer: { layer: 7, sublayer: 'c' },
      effects: [{ op: 'pump', pump: { p: +m[1], t: +m[2] }, n: { kind: 'count', of: Object.assign(type ? { types: [w] } : { sub: [w.charAt(0).toUpperCase() + w.slice(1)] }, { controller: 'you' }, m[3] ? { other: true } : {}) }, duration: 'permanent' }] }; });
  take(/(?:^and )?equip (\{[^}]+\})\.?/i, m => ({ kind: 'activated', text: 'Equip ' + m[1], cost: { mana: m[1] }, effects: [{ op: 'attach', target: { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 } }] }));
  // Incubator: "{2}: Transform this token/artifact. It transforms into a 0/0 Phyrexian artifact creature."
  take(/(\{[^}]+\}): transform this (?:token|artifact)\.?(?: it transforms into a 0\/0 phyrexian artifact creature\.?)?/i, m => ({ kind: 'activated', cost: { mana: m[1] }, effects: [{ op: 'incubate_flip', text: 'Transform this token: a 0/0 Phyrexian artifact creature.' }] }));
  // Map (111.10l): "{1}, {T}, Sacrifice this token: Target creature you control explores. Activate only as a sorcery."
  take(/\{1\}, \{T\}, sacrifice this (?:token|artifact): target creature you control explores\. activate only as a sorcery\.?/i, () => ({ kind: 'activated', cost: { mana: '{1}', tap: true, sacrifice: { or_self: true } },
    effects: [{ op: 'explore', who: 'target', times: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 }, text: 'Target creature you control explores.' }], text: MAP_TEXT }));
  // T82: "At the beginning of the end step, sacrifice / exile this token / permanent" (a token copy's exception: Electroduplicate, Heat
  // Shimmer, Minion Reflector, Chandra, Flameshaper): each end step, any player's (Ball Lightning's trigger)
  // tw a82 (Face Yourself's copies: "At the beginning of the end step, if you don't control a planeswalker, sacrifice this creature."):
  // the same, its intervening "if" checked as it resolves (603.4)
  take(/at the beginning of the end step, if you don'?t control a planeswalker, sacrifice this (?:token|permanent|creature)\.?/i, () => ({ kind: 'triggered', trigger: { event: 'end_step', controller_scope: 'any' }, effects: [{ op: 'sacrifice_forced', condition: { text: "If you don't control a planeswalker" }, target: { who: 'you', object: { or_self: true } } }] }));
  take(/at the beginning of the end step, sacrifice this (?:token|permanent|creature)\.?/i, () => ({ kind: 'triggered', trigger: { event: 'end_step', controller_scope: 'any' }, effects: [{ op: 'sacrifice_forced', target: { who: 'you', object: { or_self: true } } }] }));
  take(/at the beginning of the end step, exile this (?:token|permanent|creature)\.?/i, () => ({ kind: 'triggered', trigger: { event: 'end_step', controller_scope: 'any' }, effects: [{ op: 'exile', zone_from: 'battlefield', zone_to: 'exile', target: { who: 'you', object: { or_self: true } }, text: 'exile this token' }] }));   // (Heat Shimmer, Twinflame's kin)
  // T91: "Exile this creature at end of combat." (Delina, Wild Mage's copies): the trigger:turn_ends head (read/trigger_turn_ends.js) reads "At end of combat, ..."
  take(/(?:exile this (?:token|permanent|creature) at end of combat|at end of combat, exile this (?:token|permanent|creature))\.?/i, () => ({ kind: 'triggered', text: 'At end of combat, exile this creature.', trigger: { event: 'turn_ends', controller_scope: 'any' }, effects: [{ op: 'exile', zone_from: 'battlefield', zone_to: 'exile', target: { who: 'you', object: { or_self: true } }, text: 'exile this creature' }] }));
  // T88: "This token can't attack or block alone." a card rule (tokenDef pushes it to def.restrictions; Game#attackAllBad /
  // Table#blockAllBad read it); "This token can block only creatures with flying." the blocking rules read from the text
  // T304: "<Subtype> spells you cast cost {N} less to cast." (The Eleventh Hour's Human): the static the card data files on a card
  // (Goblin Warchief: cost_reduction, read/cost_reduction.js reads the words)
  take(/^(?!(?:creature|artifact|enchantment|instant|sorcery|planeswalker|land|noncreature|legendary|spells?) )([a-z]+) spells you cast cost \{(\d+)\} less to cast\.?$/i, m => { const w = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase(), tx = w + ' spells you cast cost {' + m[2] + '} less to cast.';
    return { kind: 'static', text: tx, effects: [{ op: 'cost_reduction', n: { kind: 'fixed', value: +m[2] }, text: tx }] }; });
  // T326: "Spells you cast cost {2} less to cast" (Tamiyo, Compleated Sage's Tamiyo's Notebook): a card's own shape (Ruby Medallion's,
  // without the colour)
  take(/(?:^|(?<=["“]))spells you cast cost \{(\d+)\} less to cast\.?(?=["”]|$)/i, m => { const tx = 'Spells you cast cost {' + m[1] + '} less to cast.';
    return { kind: 'static', applies_to: { controller: 'you', types: ['spell'] }, text: tx, effects: [{ op: 'cost_reduction', n: { kind: 'fixed', value: +m[1] }, text: tx }] }; });
  take(/this token can'?t attack or block alone\.?/i, () => null);
  take(/this token can block only creatures with flying\.?/i, () => null);
  take(/this token can'?t block\.?/i, () => null);                                         // read from the text by the blocking rules
  take(/(?:this token|[a-z' ,-]+?)'?s power and toughness are each equal to [^.]+\.?/i, () => null);   // starPT (Beau's: named)
  take(/\btoxic \d+\b/i, () => null);
  take(/\bfirebending \d+\b/i, () => null);                                                  // T87: the keyword (Game#kwParams reads its N)
  take(/^(?:enters )?tapped(?: and attacking(?: that (?:player|opponent))?)?\.?$/i, () => null);   // T87: read/create_token.js rd.tapped / rd.attacking
  if (out.length) rest = rest.replace(/^[\s"“”]*and[\s"“”]*$/i, '');   // (T326: two quoted abilities, '"…" and "…"': the joiner)
  rest = rest.replace(/[\s.;"“”]+/g, '');   // (mix11 Gingerbrute: the "; " between a predefined token's abilities)
  return rest ? null : out;
}

// A Map token (111.10l) is always this, whatever words the data gave it (some leave off the timing, some give none).
const MAP_TEXT = '{1}, {T}, Sacrifice this token: Target creature you control explores. Activate only as a sorcery.';
// The predefined artifact tokens (111.10): what a "Food token" / "Clue token" / "Blood token" is when the data names it only.
const PREDEF_TOKENS = {
  food: { types: 'Artifact — Food', text: '{2}, {T}, Sacrifice this token: You gain 3 life.' },
  clue: { types: 'Artifact — Clue', text: '{2}, Sacrifice this token: Draw a card.' },
  blood: { types: 'Artifact — Blood', text: '{1}, {T}, Discard a card, Sacrifice this token: Draw a card.',
    abilities: [{ kind: 'activated', cost: { mana: '{1}', tap: true, discard: 1, sacrifice: { or_self: true } }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: '{1}, {T}, Discard a card, Sacrifice this token: Draw a card.' }] },
};
// T88: a token's words without its keyword items ("Flying. Whenever this token attacks, …" -> "Whenever this token attacks, …";
// "Flanking, protection from white, haste" -> "flanking"): '' when every item is a keyword the token has. Protection from a
// quality is the token's text (table.js protTexts reads it); toxic / firebending N are kwParams'; ward {N} only when read.
function kwRest(text, def) {
  const items = TOKEN_KEYWORDS.map(k => k.replace(/ /g, '\\s+')).concat(['protection from (?:white|blue|black|red|green|everything|artifacts|creatures)(?:,? (?:and )?from (?:white|blue|black|red|green|artifacts|creatures))*', 'toxic \\d+', 'cumulative upkeep (?:\\{[^}]+\\})+', 'firebending \\d+'], def.keywords.has('vanishing') ? ['vanishing \\d+'] : [], def.keywords.has('crew') ? ['crew \\d+'] : [], def.keywords.has('ward') ? ['ward \\{[^}]+\\}'] : [], def.keywords.has('devour') ? ['devour \\d+'] : []);
  const re = new RegExp('(^|[.;,\\n]\\s*|\\band\\s+)(?:it has |has |with )?(?:' + items.join('|') + ')(?=\\s*(?:[.;,\\n]|\\band\\b|$))', 'gi');
  // (an Aura's / Equipment's "gets +1/+1 and has trample" and a copy's "with vigilance and menace" keep their keywords: whole)
  if (/\b(?:enchanted|equipped) creature\b|^copy of\b/i.test(String(text || '').trim())) return String(text).trim();
  let t = String(text || '').replace(/\([^)]*\)/g, ' ').trim(), prev;
  // (tw a2216 g8: Balefang the Unslayable's Baneslayer Angel token, "protection from Demons and from Dragons", a gap): protection from
  // creature types, plural (table.js protectedFrom reads "from Dragons" on the token's text), is a keyword item too
  const subPl = w => { w = w.toLowerCase(); return /^(?:white|blue|black|red|green|everything|artifacts|creatures)$/.test(w) || [w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ves$/, 'f')].some(x => x !== w && SUBTYPES_LC.has(x)); };
  t = t.replace(/(^|[.;,\n]\s*|\band\s+)(?:it has |has |with )?protection from ([a-z]+)((?:,? (?:and )?from [a-z]+)*)(?=\s*(?:[.;,\n]|\band\b|$))/gi, (all, pre, w1, rest) => ([w1].concat((rest.match(/from [a-z]+/gi) || []).map(x => x.slice(5))).every(subPl) ? pre : all));
  do { prev = t; t = t.replace(re, '$1'); } while (t !== prev);
  t = t.replace(/^(?:[\s.,;]|and\b)+/i, '').replace(/(?:[\s,;]|\band)+$/i, '').replace(/([.;,])(?:\s*[.;,])+/g, '$1').trim();
  return /^[\s.,;"“”]*$/.test(t) ? '' : t;
}
const SUBTYPES_LC = new Set(require('./subtypes.json'));
const TOKEN_SELF_RULE = "(can'?t block(?=\\.(?:\\s|$)|\\.?[\"”]|$)|can'?t block or be blocked by [^.\"”]+|attacks each combat if able|can'?t be blocked by more than [^.\"”]+|can'?t be blocked except by [^.\"”]+)";
function tokenSelfRules(text, name) {
  if (!text) return null;
  const R = require('./read/restriction'), esc = x => String(x || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const subj = '(?:this token' + (name ? '|' + esc(name) : '') + ')';
  const re = new RegExp('["“]?\\b' + subj + ' ' + TOKEN_SELF_RULE + '\\.?["”]?', 'gi');
  const rules = []; let rest = String(text);
  rest = rest.replace(re, (all, body) => {
    const sent = 'This creature ' + body.trim() + '.';
    const kinds = /^can'?t block or be blocked by/i.test(body) ? ['cant_block', 'cant_be_blocked'] : /^can'?t block$/i.test(body.trim()) ? ['cant_block'] : ['other'];   // (T326: "Jumblebones can't block", quoted beside another ability)
    const rs = kinds.map(kind => ({ kind, text: sent }));
    if (rs.some(r => { const rd = R.cardRead(Object.assign({}, r), { name: name || 'Token' }); return !rd || rd.unread; })) return all;
    rules.push(...rs); return ' ';
  });
  if (!rules.length) return null;
  rest = rest.replace(/\s+/g, ' ').replace(/(?:[\s,;]|\band\b)+$/i, '').replace(/^[\s,;.]+/, '').trim();
  return { rules, rest };
}
// T181: a token's own name in its text means the token itself (201.5: "When Smaug dies, …" on There and Back Again's Dragon)
function selfName(text, name) {
  const n = String(name || '').trim();
  if (!n || n.length < 3 || /^(?:treasure|food|clue|blood|map|gold|powerstone|token)$/i.test(n)) return text;
  return text.replace(new RegExp('\\b' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b(?!\\s+token)', 'g'), 'this creature');
}
function tokenDef(spec) {
  // e3e415 (Riptide Replicator): the data's leftover words of the token's description ("of the chosen color and type; X is the number
  // of charge counters on this artifact": the choice is the 'chosen type' name, X the create_token reading's pt): no abilities
  if (spec && /^of the chosen colou?r and type(?:; x is [^.;]+)?\.?$/i.test(String(spec.abilities_text || '').trim())) spec = Object.assign({}, spec, { abilities_text: '' });
  if (spec && /^map$/i.test(String(spec.name || '').trim()) && spec.abilities_text !== MAP_TEXT) spec = Object.assign({}, spec, { types: spec.types || 'Artifact — Map', abilities_text: MAP_TEXT });
  // (T90: also when the data spells out the predefined text itself: "Blood token" with "{1}, {T}, Discard a card, ...")
  { const pnorm = x => String(x || '').toLowerCase().replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim();
    const pd0 = spec && !spec.pt && PREDEF_TOKENS[String(spec.name || '').trim().toLowerCase()];
    const pd = pd0 && (!spec.abilities_text || pnorm(spec.abilities_text) === pnorm(pd0.text)) ? pd0 : null;
    if (pd && (!spec.types || /^artifact(?:\s*[—-]\s*\w+)?$/i.test(String(spec.types).trim()))) spec = Object.assign({}, spec, { types: pd.types, abilities_text: pd.text, _predefAbilities: pd.abilities || null }); }
  // T181: a token text the data kept with its mana symbols' braces lost ("T: Add C. 1: This token becomes …", Mutable Explorer's
  // Mutavault): the symbols restored where only a symbol can stand (a cost before ':' at a sentence start, "Add <symbol>")
  if (spec && spec.abilities_text && !/[{}]/.test(spec.abilities_text) && /(?:^|[.;]\s+)(?:T|\d+)(?:, (?:T|\d+))*: /.test(spec.abilities_text)) {
    const sym = x => x.split(', ').map(y => '{' + y + '}').join(', ');
    spec = Object.assign({}, spec, { abilities_text: spec.abilities_text.replace(/(^|[.;]\s+)((?:T|\d+)(?:, (?:T|\d+))*): /g, (m0, a, b) => a + sym(b) + ': ').replace(/\b(add) ([WUBRGC])\b(?=[.,]|$)/gi, (m0, a, b) => a + ' {' + b + '}') });
  }
  const key = JSON.stringify([spec.name, spec.types, spec.pt, spec.abilities_text, spec.colors].concat(spec._predefKey ? [spec._predefKey] : []));   /* (trip3: a token made with the abilities of the cards exiled, The Book of Vile Darkness) */
  if (tokenCache.has(key)) return tokenCache.get(key);
  // T304: "This token can't block." before the token's other words (Relic Robber's Goblin, Pursued Whale's Pirates): the card rule
  // (Table#canBlock reads def.restrictions) and the rest built as the token's words alone
  { const cb = /^["“]?this token can'?t block\.\s+(\S[\s\S]*)$/i.exec(String(spec.abilities_text || '').trim());
    if (cb && !/\bcan'?t block\b/i.test(cb[1])) { const inner = tokenDef(Object.assign({}, spec, { abilities_text: cb[1] }));
      const d = Object.assign({}, inner, { text: spec.abilities_text, restrictions: (inner.restrictions || []).concat([{ kind: 'cant_block', text: "This creature can't block." }]) });
      tokenCache.set(key, d); return d; } }
  const tl = parseTypeLine(spec.types);
  const m = /^\s*(-?\d+)\s*\/\s*(-?\d+)\s*$/.exec(spec.pt || '');
  if (m && !tl.types.size) tl.types.add('creature');
  if (!tl.types.size) tl.types.add(/treasure|food|clue|blood|map|powerstone|gold/i.test(spec.name) ? 'artifact' : 'creature');
  if (!tl.subtypes.length && spec.name) tl.subtypes = String(spec.name).split(/\s+/);
  const text = lc(spec.abilities_text);
  const def = {
    name: spec.name || 'Token', qty: 1, ir: null, noIR: false, isToken: true, layout: 'token',
    roles: new Set(), axes: new Set(), wincon: null, text: spec.abilities_text || '',
    cost: parseCost(''), basePower: m ? +m[1] : null, baseToughness: m ? +m[2] : null, hasPT: !!m,
    colors: spec.colors || [], keywords: new Map(TOKEN_KEYWORDS.filter(k => text.includes(k)).map(k => [k, null])),
    abilities: [], restrictions: [], additional: [], alternative: [], otherFaces: [], ...tl,
  };
  // T326: an Aura token's "enchant creature / land" (The Rani's Mark of the Rani, Preston Garvey's Settlement): its enchant keyword
  // (702.5; read/keyword.js enchantOf, Game's 704.5m check)
  { const en = /^\s*enchant (creature|land)\s*(?:[;.]|\n)/i.exec(String(spec.abilities_text || '')); if (en && tl.subtypes.some(x => /^aura$/i.test(x))) def.keywords.set('enchant', en[1].toLowerCase()); }
  // c5c34c (Estrid, the Masked's Mask): "enchant permanent and umbra armor": both keywords and nothing else (702.5, 702.89); the words
  // as the printed lines read/keyword.js reads them
  let kwOnlyAura = false;
  { const eu = /^\s*enchant (creature|land|permanent|artifact)(?: and (umbra|totem) armor)?\.?\s*$/i.exec(String(spec.abilities_text || ''));
    if (eu && tl.subtypes.some(x => /^aura$/i.test(x))) { def.keywords.set('enchant', eu[1].toLowerCase()); if (eu[2]) def.keywords.set(eu[2].toLowerCase() + ' armor', null);
      def.text = 'Enchant ' + eu[1].toLowerCase() + (eu[2] ? '\n' + eu[2][0].toUpperCase() + eu[2].slice(1).toLowerCase() + ' armor' : ''); kwOnlyAura = true; } }
  // T192: crew N (702.122) as one of the token's keyword items ("flying, crew 3"; a Vehicle token "with crew 1"): Game#crew
  // runs it from def.crew (finishDef; read/keyword.js reads the item)
  { const cr = /(?:^|[,;]\s*|\band\s+)crew (\d+)\.?\s*(?=[,;]|$)/i.exec(String(spec.abilities_text || '').replace(/\([^)]*\)/g, '').trim()); if (cr && /\bvehicle\b/i.test(spec.types || '')) def.keywords.set('crew', cr[1]); }
  // T247: devour N (702.82a) as one of a creature token's keyword items ("Flying, devour 2.", Dragon Broodmother's Dragons): Game#_entered
  // runs it from the keyword (read/keyword.js devour reads the item)
  { const dv = /(?:^|[,;]\s*|\band\s+)devour (\d+)\.?\s*(?=[,;]|$)/i.exec(String(spec.abilities_text || '').replace(/\([^)]*\)/g, '').trim()); if (dv && m) def.keywords.set('devour', dv[1]); }
  // c5c34c (The Girl in the Fireplace's Human Noble): vanishing N (702.63a) as one of a creature token's keyword items ("with vanishing 3 and
  // …"): keywordTriggers runs it from the keyword (read/keyword.js reads the item from the token's words)
  { const vn = /(?:^|[,;]\s*|\band\s+)vanishing (\d+)\.?\s*(?=[,;]|\band\b|$)/i.exec(String(spec.abilities_text || '').replace(/\([^)]*\)/g, '').trim()); if (vn && m) { def.keywords.set('vanishing', vn[1]); def.rdKw = Object.assign({}, def.rdKw || {}, { vanishing: { param: +vn[1], restriction: null, cost: null, n: 1 } }); } }   // (the item's reading: the token's words are not a keyword line)
  // T132: attack / block rules on the token itself ("This token can't block or be blocked by non-Spirit creatures.", "The Void
  // attacks each combat if able.", "The Tiger God can't be blocked by more than one creature."): card rules on def.restrictions,
  // read by read/restriction.js cardRead like a card's own (Game#cardAttackWhy, Table#canBlock); a sentence it cannot read
  // stays in the token's words (unbuilt: the play skip and the lock's words:create_token).
  { const rs = tokenSelfRules(spec.abilities_text, spec.name); if (rs) { def.restrictions.push(...rs.rules); spec = Object.assign({}, spec, { abilities_text: rs.rest }); } }
  // t326 (Sanctum Lurker's "empower Jace": a Jace planeswalker token with "[−1]: Surveil 1 / [−3]: Draw a card."): a planeswalker token's
  // loyalty lines, each "[±N]: <effect>" built as a printed loyalty ability (finishDef: cost.other the loyalty, 606.4); every line or none
  let pwAbs = null;
  if (spec.abilities_text && /\bplaneswalker\b/i.test(String(spec.types || ''))) {
    const lines = String(spec.abilities_text).split(/\n+|[.;]\s+(?=\[)|\s+(?=\[[+\-−–]?\d+\]:)/).map(x => x.trim()).filter(Boolean), out = [];   // (mix24: "[−1]: Surveil 1 [−3]: Draw a card." run together)   // (newlines, "; " or ". " between the lines: Theorist's Sanctum, Jace's Machinations)
    for (const l of lines) { const m = /^\[([+\-−–]?\d+)\]:\s*(.+)$/.exec(l); const cg = m ? require('./rules').compileGranted('{1}: ' + m[2]) : null;
      if (!cg || !(cg.effects || []).length) break; out.push({ kind: 'activated', cost: { other: m[1] }, effects: JSON.parse(JSON.stringify(cg.effects)), text: l }); }
    if (lines.length && out.length === lines.length) pwAbs = out;
  }
  let tokAbs = pwAbs || (kwOnlyAura ? [] : spec.abilities_text ? tokenAbilities(spec.abilities_text, spec.name) : []);   // (T326: the token's own name: tokenAbilities me)
  // One triggered or activated ability in the granted-ability grammar ("Whenever you cast a noncreature spell,
  // this token deals 1 damage to each opponent."): compiled from its text.
  if (!tokAbs && spec.abilities_text && !/\n/.test(spec.abilities_text.trim())) {
    const kwFree = selfName(String(spec.abilities_text).replace(/\([^)]*\)/g, '').trim(), spec.name);
    const cg = require('./rules').compileGranted(kwFree);
    // (the ability's own words: the quoted part when keywords come before it, "Flying, trample, and "Whenever ...""; T132)
    const abText = (/["“]([^"”]+)["”]/.exec(kwFree) || [])[1] || kwFree;
    if (cg && cg.trigger) tokAbs = [{ kind: 'triggered', trigger: Object.assign({}, cg.trigger, cg.holder ? {} : { subject: { or_self: true } }), effects: cg.effects, text: abText }];
    else if (cg && cg.cost) tokAbs = [{ kind: 'activated', cost: cg.cost, effects: cg.effects, text: abText }];
  }
  // T88: keywords with other words: the words without the keyword items are built the same way, or are the token's
  // unbuilt text (Game#audit skips it as the token is made; the card lock's tokenTextGaps)
  // c5c34c (Splintering Wind's Splinter): "Cumulative upkeep {G}" among a token's keywords: the keyword with its cost (finishDef's
  // upkeep trigger, 702.24a); kwRest takes the words out
  { const cu = /\bcumulative upkeep ((?:\{[^}]+\})+)/i.exec(String(spec.abilities_text || '')); if (cu && !def.keywords.has('cumulative upkeep')) def.keywords.set('cumulative upkeep', cu[1]); }
  let kwUnbuilt = null;
  if (!tokAbs && spec.abilities_text && !spec._predefAbilities) {
    const rem = kwRest(spec.abilities_text, def);
    if (!rem) tokAbs = [];
    else if (def.keywords.size) {
      let ab = tokenAbilities(rem, spec.name);
      if (!ab && !/\n/.test(rem)) { const kwFree = selfName(rem.replace(/^["“]|["”]\.?$/g, '').replace(/^['‘](?=\{|when|whenever|at )/i, '').replace(/['’]$/, '').trim() /* house B7 (Nesting Dragon's Dragon): a quote inside a quote is single */, spec.name), cg = require('./rules').compileGranted(kwFree);
        if (cg && cg.trigger) ab = [{ kind: 'triggered', trigger: Object.assign({}, cg.trigger, cg.holder ? {} : { subject: { or_self: true } }), effects: cg.effects, text: kwFree }];
        else if (cg && cg.cost) ab = [{ kind: 'activated', cost: cg.cost, effects: cg.effects, text: kwFree }]; }
      // c5c34c (Splintering Wind's Splinter): "When it leaves the battlefield, it deals 1 damage to you and each creature you control.":
      // a leaves-the-battlefield trigger of the token, filed as Sorrow's Path's two damage effects (read/damage.js: you, then each creature)
      { const lm = !ab && /^["\u201c]?when it leaves the battlefield, it deals (\d+) damage to you and each creature you control\.?["\u201d]?$/i.exec(String(rem).trim());
        if (lm) { const n = { kind: 'fixed', value: +lm[1] };
          ab = [{ kind: 'triggered', trigger: { event: 'ltb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'damage', n, target: { who: 'you' } }, { op: 'damage', n, target: { who: 'you', object: { types: ['creature'], controller: 'you', all: true } } }], text: 'When this creature leaves the battlefield, it deals ' + lm[1] + ' damage to you and each creature you control.' }]; } }
      if (!ab) ab = oppCastUncreature(rem);   // (T326, Blink's Alien Angel)
      if (ab) tokAbs = ab; else kwUnbuilt = rem;
    }
  // T326 (Tetravus's Tetravite): "This token can't be enchanted." beside its keywords: no Aura may enchant it (read/attach.js cantEnchant)
  if (kwUnbuilt && /^["\u201c]?this token can'?t be enchanted\.?["\u201d]?$/i.test(String(kwUnbuilt).trim())) { def.noEnchant = true; kwUnbuilt = null; }
  }
  // T194: "This token can't block or be blocked by non-Spirit creatures." (Realm of Koh, Hei Bai, Lost in the Spirit World): the
  // two rules of the sentence as the card entries read/restriction.js blkCard / attCard read (Table#canBlock)
  { const nb = /^this token can'?t block or be blocked by (non-[a-z]+ creatures)\.?$/i.exec(String(spec.abilities_text || '').trim());
    if (nb && !tokAbs) { const t1 = "This creature can't block or be blocked by " + nb[1] + '.'; def.restrictions.push({ kind: 'cant_block', text: t1 }, { kind: 'cant_be_blocked', text: t1 }); tokAbs = []; } }
  // e3e415 (Sound the Call's Wolf): "This token gets +1/+1 for each card named <name> in each graveyard.": a static self-pump by that
  // count (the card's own data shape, Rite of Flame's "for each card named … in each graveyard")
  { const fm = !tokAbs && /^["\u201c]?this (?:token|creature) gets \+1\/\+1 for each card named ([^."]+) in each graveyard\.?["\u201d]?$/i.exec(String(spec.abilities_text || '').trim());
    if (fm) { const tx = String(spec.abilities_text).replace(/^["\u201c]|["\u201d]$/g, '').trim(); tokAbs = [{ kind: 'static', layer: { layer: 7, sublayer: 'b' }, effects: [{ op: 'pump', n: { kind: 'count', of: { named: fm[1], zone: 'graveyard', allGy: true } }, target: { who: 'you', object: { or_self: true } }, text: tx.replace(/^this (?:token|creature) /i, '').replace(/\.$/, '') }], text: tx }]; kwUnbuilt = null; } }
  // T216: "Creatures you control attack each combat if able." (Goblin Spymaster's Goblin): the static must-attack rule as the card
  // data files it on a card (Goblin Rabblemaster), read by read/restriction.js
  { const ma = /^creatures you control attack each combat if able\.?$/i.exec(String(spec.abilities_text || '').trim());
    if (ma && !tokAbs) tokAbs = [{ kind: 'static', text: ma[0], effects: [{ op: 'restriction', restriction_kind: 'must_attack', target: { who: 'you', object: { types: ['creature'], controller: 'you', all: true } }, duration: 'while_condition', text: ma[0] }] }]; }
  // The City on the Edge of Forever's Human: "Permanents can't phase in.": the static as the data files it on a card (Disciple of Caelus
  // Nin; read/restriction.js no_phase_in, Game#phaseIn)
  { const np = /^["“]?(permanents can'?t phase in\.?)["”]?$/i.exec(String(spec.abilities_text || '').trim());
    if (np && !tokAbs) { tokAbs = [{ kind: 'static', text: np[1], effects: [{ op: 'restriction', restriction_kind: 'other', text: np[1] }] }]; kwUnbuilt = null; } }
  // T222: "This creature can't block." on a token (Twisted Sewer-Witch's Rat): the card entry read/restriction.js reads (Table#canBlock)
  if (!tokAbs && /^["“]?this (?:creature|token) can'?t block\.?["”]?$/i.test(String(spec.abilities_text || '').trim())) { def.restrictions.push({ kind: 'cant_block', text: "This creature can't block." }); tokAbs = []; kwUnbuilt = null; }
  if (/\bthis token can'?t attack or block alone\b/i.test(spec.abilities_text || '')) def.restrictions.push({ text: "This creature can't attack alone." }, { text: "This creature can't block alone." });   // (one rule each: read/restriction.js cardRead reads one side per line)
  // T199: keywords an Equipment token GRANTS ("Equipped creature … has haste") are not the token's own
  if (tokAbs) for (const a of tokAbs) for (const k of a.equipGrants || []) if (!new RegExp('(?:^|[.]\\s*|it has )' + k + '\\b', 'i').test(String(spec.abilities_text || '').replace(/"[^"]*"/g, ''))) def.keywords.delete(k);
  // a3636 (Selenia's Curse: "enchant player; If enchanted player would lose life, they lose twice that much life instead."): an Aura
  // token that enchants a player (effects.js create_token attachOpp) with a life replacement for that player (read/gain_life.js mods)
  { const cm = !tokAbs && /^enchant player; (if enchanted player would (?:gain|lose) life, [^.]+ instead\.?)$/i.exec(String(spec.abilities_text || '').trim());
    if (cm) { def.tokLifeMod = cm[1]; def.tokEnchantPlayer = true; tokAbs = []; kwUnbuilt = null; } }
  if (tokAbs && tokAbs.length) def.abilities = tokAbs;
  if (spec._predefAbilities) def.abilities = spec._predefAbilities.map(a => JSON.parse(JSON.stringify(a)));
  // (a404 g33, Selenia, the Cursed Heart's Selenia's Curse: "The token has enchant player and \"If enchanted player would lose life, they
  // lose twice that much life instead.\""): an Aura token with enchant player and that life replacement, as a card's data files them
  { const cm = !(tokAbs && tokAbs.length) && !spec._predefAbilities && /^enchant player[;.]\s*(if enchanted player would (gain|lose) life, ((?:you|they|that player) (?:gain|lose)s? twice that much life instead)\.?)$/i.exec(String(spec.abilities_text || '').trim());
    if (cm && /\baura\b/i.test(String(spec.types || ''))) { def.keywords.set('enchant', 'player');
      def.abilities = [{ kind: 'static', effects: [{ op: 'attach', target: { who: 'any' }, text: 'Enchant player' }], text: 'Enchant player' },
        { kind: 'replacement', replaces: { event: cm[2].toLowerCase() === 'gain' ? 'gain_life' : 'lose_life', scope: {} }, effects: [{ op: cm[2].toLowerCase() === 'gain' ? 'gain_life' : 'lose_life', n: { kind: 'variable', formula: 'twice that much' }, text: cm[3] }], text: cm[1].replace(/^i/, 'I').replace(/\.?$/, '.') }];
      def.text = 'Enchant player\n' + def.abilities[1].text; tokAbs = def.abilities; kwUnbuilt = null; def._lifeCurse = true; } }
  { const tx = /\btoxic (\d+)\b/i.exec(spec.abilities_text || ''); if (tx) def.keywords.set('toxic', tx[1]); }
  // "*/*" or no P/T at all ("Beau, … with 'Beau's power and toughness are each equal to the number of lands you control'").
  // (a4 Mordenkainen's Dog Illusion: "each equal to twice the number of cards in your hand": F.quantity reads the "twice"; it was made
  // 0/0 and died at once)
  { const sm = (/^\*\/\*$/.test(String(spec.pt || '').trim()) || !spec.pt) && /power and toughness are each equal to ((?:twice )?the number of [^."]+)/i.exec(spec.abilities_text || ''); if (sm) { def.starPT = sm[1]; def.hasPT = true; if (!def.types.has('creature') && /\bcreature\b/i.test(spec.types || '')) def.types.add('creature'); } }
  // T216: "<Name>'s power is equal to <the number of …> and its toughness is equal to that number plus N." (Tarmogoyf Nest's
  // Tarmogoyf, "*/1+*"; T326: Consuming Blob's Ooze, "*/*+1"): the same count with N more toughness (Game#chars: def.starTPlus)
  { const nm = String(spec.name || '').toLowerCase(), gm = /^(.+?)'s power is equal to (the number of [^."]+?) and its toughness is equal to that number plus (\d+)\.?$/i.exec(String(spec.abilities_text || '').trim());
    if (gm && (gm[1].toLowerCase() === nm || /^this (?:token|creature)$/i.test(gm[1])) && (!spec.pt || /^\*\/(?:\d+\+)?\*(?:\+\d+)?$/.test(String(spec.pt).trim()))) { def.starPT = gm[2]; def.starTPlus = +gm[3]; def.hasPT = true; tokAbs = tokAbs || []; } }
  // c5c34c (Gemini Engine's Twin): "Its power is equal to this creature's power and its toughness is equal to this creature's toughness.":
  // the creator's, set as the token is made (effects.js makeTokens ptOfSrc; the words are the effect's, not a quoted ability: 608.2h)
  if (!tokAbs && /^its power is equal to this creature'?s power and its toughness is equal to this creature'?s toughness\.?$/i.test(String(spec.abilities_text || '').trim())) { def.ptOfSrc = true; def.hasPT = true; tokAbs = []; kwUnbuilt = null; }
  // a4 (Ritual of the Returned, Broken Visage, Kalitas, Soul Separator's Zombie): "Its power is equal to that card's / that creature's power
  // and its toughness is equal to that card's / that creature's toughness" ("power equal to that card's power and toughness equal to
  // that card's toughness"): the card the ability exiled or the creature it destroyed, set as the token is made (effects.js makeTokens
  // ptOfThat); the token was made 0/0 and died at once
  if (!tokAbs && /^(?:its )?power (?:is )?equal to that (card|creature)'?s power and (?:its )?toughness (?:is )?equal to that \1'?s toughness\.?$/i.test(String(spec.abilities_text || '').trim())) { def.ptOfThat = true; def.hasPT = true; tokAbs = []; kwUnbuilt = null; }
  // c5c34c (Master of the Hunt's Wolves of the Hunt): "bands with other creatures named Wolves of the Hunt" (702.22c): the keyword
  // 'bands with other named:<name>' (Game#formBands, Table#blockShare / combat damage: banding among creatures of that name)
  { const bm = !tokAbs && /^["\u201c]?bands with other creatures named ([^."\u201d]+)\.?["\u201d]?$/i.exec(String(spec.abilities_text || '').trim());
    if (bm) { def.keywords.set('bands with other named:' + bm[1].trim().toLowerCase(), true); tokAbs = []; kwUnbuilt = null; } }
  finishDef(def);
  if (def._lifeCurse) require('./read/gain_life').parse(def);   // (Selenia's Curse: its life replacement, read as a card's)
  // c5c34c (The Girl in the Fireplace's Human Noble): a token's own static prevention ("Prevent all damage that would be dealt to this
  // token."): read like a card's (def.rdPrev, prevent.js standing)
  if ((def.statics || []).some(r => ((r.a && r.a.effects) || []).some(e => e && e.op === 'prevent_damage'))) require('./read/prevent_damage').parse(def);
  // T326: an Aura token whose static goads its host (Mark of the Rani): def.goadsHost (read/goad.js; Game#_auraLand, effects.js auraHost)
  if (def.isAura && (def.statics || []).some(r => ((r.a && r.a.effects) || []).some(x => x && x.op === 'goad'))) require('./read/goad').parse(def);
  // Treasure-style tokens: sacrifice for one mana of any colour.
  if (/treasure|gold/i.test(def.name) || /sacrifice this (token|artifact): add one mana of any color/i.test(spec.abilities_text || '')) {
    def.tokenMana = { units: null, oneShot: true, tap: /treasure/i.test(def.name) || /\{t\},? sacrifice this/i.test(spec.abilities_text || '') || undefined };      // one mana of any colour (the kernel: Game#sources); tap: tapped for it too (a Treasure; not Gold)
  } else if (spec.abilities_text && !tokAbs && !spec._predefAbilities && !def.keywords.size && !/^\s*$/.test(spec.abilities_text)) {
    def.unmodelledText = spec.abilities_text;
  } else if (kwUnbuilt && !(def.tokenMana)) def.unmodelledText = kwUnbuilt;
  // T100: "tapped and attacking (that player)" kept as the token's abilities is how it ENTERS, not an ability: read/create_token.js
  // reads it from the same words (rd.tapped, rd.attacking; 'that player' per opponent: rd.perOpp / each_opp)
  if (def.unmodelledText && /^tapped and attacking(?: that (?:player|opponent))?\.?$/i.test(String(def.unmodelledText).trim())) def.unmodelledText = null;
  // T326 (Riptide Replicator): "of the chosen color and type[; X is …]" is what the token is, not an ability (read/create_token.js chosenCT)
  if (def.unmodelledText && /^of the chosen colou?r and (?:creature )?type(?:; x is [^.]+)?\.?$/i.test(String(def.unmodelledText).trim())) def.unmodelledText = null;
  // Volo's Journal: "Hexproof. Whenever you cast a creature spell, note one of its creature types …" — the noting is Game#cast's.
  if (def.unmodelledText && /^(?:hexproof\.\s*)?whenever you cast a creature spell, note one of its creature types that hasn'?t been noted for [^.]+\.$/i.test(String(def.unmodelledText).trim())) def.unmodelledText = null;
  tokenCache.set(key, def);
  return def;
}

// T326 (Blink's Alien Angel): a token's "Whenever an opponent casts a creature spell, this token isn't a creature until end of
// turn.": the trigger and the type change as the card data files them on a card (read/change_type.js loseTypes, eot)
function oppCastUncreature(text) {
  const t = String(text || '').replace(/^["“]|["”]\.?$/g, '').trim();
  if (!/^whenever an opponent casts a creature spell, this (?:token|creature) isn'?t a creature until end of turn\.?$/i.test(t)) return null;
  return [{ kind: 'triggered', trigger: { event: 'cast_spell', subject: { types: ['creature', 'spell'], controller: 'opp' }, controller_scope: 'opponent', condition: null },
    effects: [{ op: 'change_type', target: { who: 'you', object: { or_self: true } }, duration: 'eot', text: "this creature isn't a creature until end of turn" }], text: t }];
}

// T326 cleave (702.148): the spell cast for its cleave cost, "remove the words in square brackets": the same card with its
// spell abilities' words (and every reading made from them) without the bracketed ones; Game#cast plays it (mode 'cleave')
const CLEAVE = new WeakMap();
function cleaveDef(d) {
  if (!d || !(d.alternative || []).some(a => a && a.name === 'cleave')) return null;
  if (CLEAVE.has(d)) return CLEAVE.get(d);
  const strip = t => String(t).replace(/\s*\[[^\]]*\]/g, '').replace(/\s+([.,;])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  // what the structured reading made of the bracketed words goes with them: a filter's words, "you control", "with mana value N or less"
  const objOf = (x, B) => {
    const o = Object.assign({}, x);
    if (typeof o.text === 'string') { const t = o.text.toLowerCase(); if (B.some(b => t.startsWith(b))) delete o.text; else { const st = strip(o.text); if (st) o.text = st; else delete o.text; } }
    if (B.includes('you control') && o.controller === 'you') delete o.controller;
    if (B.some(b => /^with mana value \d+ or (?:less|greater|more)$/.test(b))) delete o.mv_cmp;
    { const BW = B.flatMap(b => b.split(/\s+or\s+/));   // (e3e415 Lunar Rejection: "[Wolf or Werewolf]": either word)
      if (Array.isArray(o.sub) && o.sub.some(x => BW.includes(String(x).toLowerCase()))) { o.sub = o.sub.filter(x => !BW.includes(String(x).toLowerCase())); if (!o.sub.length) delete o.sub; } }   // c5 (Parasitic Grasp: "[Human]")
    return o;
  };
  const cl = (x, B) => {
    if (Array.isArray(x)) return x.map(y => cl(y, B)).filter(y => y !== undefined);
    if (!x || typeof x !== 'object' || x instanceof Map || x instanceof Set) return x;
    if (x.op && x.condition && /\bremoved if cleave\b/i.test(String(x.condition.text || ''))) return undefined;
    if (x.op && x.condition && /^unless this spell was cast for its cleave cost$/i.test(String(x.condition.text || '').trim())) return undefined;   // (c5 Inspired Idea: the data's way of saying the same)   // a sentence that is all bracketed words
    if (x.op && typeof x.text === 'string' && /^\[[^\]]*\]\.?$/.test(x.text.trim())) return undefined;
    if (x.cleaveX) return { kind: 'x' };   // (the bracketed "X is …" read for the normal cast: cast for cleave, X is the cast's own)
    const o = {};
    for (const [k, v] of Object.entries(x)) {
      if (/^rd/.test(k)) continue;                                   // a reading made from the words with the brackets: read again
      if (k === 'text' && typeof v === 'string') { const t = strip(v); if (t) o[k] = t; }
      else if ((k === 'object' || k === 'of') && v && typeof v === 'object' && !Array.isArray(v)) o[k] = cl(objOf(v, B), B);
      else o[k] = cl(v, B);
    }
    return o;
  };
  const statics = (d.statics || []).map(rec => { const B = [...String((rec.a && rec.a.text) || '').matchAll(/\[([^\]]*)\]/g)].map(m => m[1].toLowerCase().replace(/[.,]$/, '').trim());
    return Object.assign({}, rec, { a: cl(rec.a, B) }); });
  const nd = Object.assign({}, d, { statics, text: strip(d.text || ''), cleaved: true });
  CLEAVE.set(d, nd);
  return nd;
}
// e2 (Archpriest of Iona): "~'s power is equal to the number of creatures in your party." filed as a static with no effects:
// the sentence is a characteristic-defining ability (604.3); a set_pt effect of its words, read by read/set_pt.js early()
function cdaNoEffects(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) for (const rec of d.statics || []) {
    const a = rec.a; if (!a || (a.effects || []).length || a.kind !== 'static') continue;
    if (!/'s (?:power and toughness are each|power is|toughness is) equal to /i.test(String(a.text || ''))) continue;
    const e = { op: 'set_pt', text: a.text }; a.effects = [e];
    if (!require('./read/set_pt').early(e, a, d) || !e.rd || e.rd.form !== 'cda') a.effects = [];
  }
}
/** trip3 (Rhuk, Hexgold Nabber): an "… creature you control (other than ~) attacks or dies," trigger the data filed as its attack
 *  half only; buildDef adds the dies half (also playtest-reading-check.js trigger_half) */
function attackDiesHalf(a) {
  return !!a && a.kind === 'triggered' && !!a.trigger && a.trigger.event === 'attack' && /^whenever an? [a-z ]*creature you control(?: other than [^,]+)? attacks or dies, /i.test(String(a.text || '').trim());
}
/** trip3 (Tempting Licid, read/change_type.js 'licid'): the Licid's Aura form: an Aura enchantment with enchant creature, no longer
 *  a creature, without the ability that made it so; formBase the card (Game#move puts the card back as it leaves; Game#licidEnd). */
function licidForm(def, a, endCost) {
  if (!def || def.licid) return null;
  const isLicid = x => !!x && x.kind === 'activated' && (x.effects || []).some(e => e && (e.op === 'change_type' ? (require('./read/change_type').read(e, x, def) || {}).form === 'licid' : e.op === 'transform_flip' && (require('./read/transform_flip').read(e, x, def) || {}).form === 'licid'));   // (T326 Dominating Licid: filed as transform_flip)
  const same = r => r && r.a && (r.a === a || isLicid(r.a));
  const cache = def._licidForm; if (cache) return cache;
  const f = Object.assign(Object.create(def), {
    types: new Set(['enchantment']), subtypes: ['Aura'], subLc: ['aura'], changeling: false, isCreature: false, isAura: true, hasPT: false,
    keywords: new Map([...def.keywords, ['enchant', 'creature']]), licid: { endCost }, formBase: def, bestowDef: null,
    activated: (def.activated || []).filter(r => !same(r)), abilities: (def.abilities || []).filter(x => !(x === a || isLicid(x))),
  });
  Object.defineProperty(def, '_licidForm', { value: f, enumerable: false, configurable: true, writable: true });
  return f;
}
module.exports = { attackDiesHalf, licidForm, ifTriggerJoin, entryOf, cleaveDef, TOKEN_KEYWORDS, awakenClause, everyType, keywordTriggerRecs, cloneIR, parseOptCost, copyFace,buildDef, tokenDef, parseTypeLine, isManaAbility, BASIC_LAND_MANA, PERMANENT_TYPES, KEYWORDS_MODELLED, KEYWORDS_MOOT, KEYWORDS_UNREAD, KEYWORDS_SPELLED, keywordSpelled };
