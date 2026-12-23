#!/usr/bin/env node
'use strict';
// The card lock (docs/30-playtest-vs-ai.md, "Card lock"): a card that the deck check passes must keep passing.
//
// For every house deck (engine2/fixtures/decks) the static pass, the card pass and effect coverage of the deck check
// are run card by card (lib/playtest/deck-check.js, lib/playtest/card-pass.js; no sweep games, so the result does not
// depend on which cards a game happens to draw), and compared with the committed baseline
// engine2/fixtures/card-lock.json. A card that was clean there and has a problem now is a REGRESSION: exit 1.
// A card that had a problem and is clean now is an improvement; --update writes the new baseline (refused while there
// is a regression, unless --force).
//
// Each card is also given one of three states, per deck and in total:
//   problem    the deck check raises something on it, or a part of it was never seen running
//   ran        clean, but it uses a part nobody has verified (so it may run and do the wrong thing)
//   verified   clean, every part it uses is listed in engine2/sim/parts-verified.json, and the reading check
//              (scripts/playtest-reading-check.js, engine2/fixtures/reading-flags.json) raises nothing on it
// "The deck check never saw this work" is not always a fault: an engine fix changes how the sparring games go, and a
// line that used to come up no longer does (a creature that now gets its bonus stays home, so nothing dies). Such a
// card is cleared ONLY by proof (Will, 9 Dec): an entry in engine2/fixtures/card-lock-proven.json naming a test script
// that is in the `npm test` list (scripts/run-tests.js) and plays that card by name (in the script, or in the fixture file the entry names,
// which must be in the chain too). Every other kind of problem is never cleared this way.
//
// A card's parts: each effect type it uses, "trigger:<event>" for each triggered ability, "activated" for each
// activated ability (its cost and timing), "keyword:<name>" for each keyword it has, "replacement" for each
// replacement ability, "restriction:<kind>" for each restriction on the card, "cost:additional" / "cost:alternative",
// "words:<kind>" for an ability the data holds only as words (no effect of its own), and "words:<effect type>" for an
// effect whose wording its part's reader leaves unread (never verified, so the card is not).
//
//   node scripts/playtest-card-lock.js [--decks a,b | --ready] [--jobs N] [--update [--force]] [--json out.json] [--timing] [--whole-pool]
//   node scripts/playtest-card-lock.js --owner <accountId>     the account's Commander decks too, against a baseline
//                                                             kept OUTSIDE the repo (PLAYTEST_OWNER_LOCK, default
//                                                             ~/dev/playtest-notes/lock/owner-card-lock.json): the
//                                                             repo is public and the lists are private
//   node scripts/playtest-card-lock.js --catalog               no card pass: how many catalogue cards have every
//                                                             part verified (and pass the reading check)
// Needs the local database (card rows and card data). Opponents in the card pass are the ones a house deck's own
// verdict uses (lib/playtest/decks.js housePoolSnapshots all: every house deck the static pass reads; the card pass
// takes the first three by name). The lock seats a PINNED three (decks.js LOCK_SPARRING, lockSparring; Will 12 Dec) so a
// reader change cannot swap a sparring deck and shift every deck's games; --whole-pool reads them all as before.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const HOUSE_DIR = path.join(ROOT, 'engine2', 'fixtures', 'decks');
const LOCK_SKIP = ['omnath-landfall', 'edhrec-satya-energy'];
const BASELINE = path.join(ROOT, 'engine2', 'fixtures', 'card-lock.json');
const PARTS = path.join(ROOT, 'engine2', 'sim', 'parts-verified.json');
const RB = require(path.join(ROOT, 'engine2', 'sim', 'read', 'branch'));
const RA = require(path.join(ROOT, 'engine2', 'sim', 'read', 'activated'));   // P11: an activated ability's cost and timing (a.rd)   // a branch whose condition is not read into fields (P7) is not verified by the branch part
const READING = path.join(ROOT, 'engine2', 'fixtures', 'reading-flags.json');
const PROVEN = path.join(ROOT, 'engine2', 'fixtures', 'card-lock-proven.json');
const UNSEEN = /^the deck check never saw this work/;
// provenCards / dropProven: lib/playtest/proven.js (shared with the deck check since 17 Dec)
const { provenCards, dropProven } = require('../lib/playtest/proven');
const OWNER_BASELINE = process.env.PLAYTEST_OWNER_LOCK || path.join(os.homedir(), 'dev', 'playtest-notes', 'lock', 'owner-card-lock.json');
// House decks their agents reported strictly clean (the full check passed on af20cc2, 9 Dec): --ready
const READY = ['chulane-blink', 'sythis-enchantress', 'talrand-spellslinger', 'meren-reanimator', 'muldrotha-graveyard', 'korvold-aristocrats',
  'edhrec-volo-clones', 'omnath-landfall', 'xyris-wheels', 'edhrec-wilhelt-zombies', 'edhrec-rhys-tokens', 'edgar-vampires'];

const args = process.argv.slice(2);
const has = n => args.includes('--' + n);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return d; } };

// ── parts ───────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Is this effect's wording one its part's reader does not understand (e.rd.unread; for add_mana, colours it could not
 * tell)? Such a card uses the part "words:<effect type>", which is never verified: a part marked verified with some
 * wordings still unread does not carry those cards with it.
 */
const RMANA = require('../engine2/sim/read/add_mana');
const READERS = {};
function unreadBy(e, a, def) {
  if (!(e.op in READERS)) { try { READERS[e.op] = require('../engine2/sim/read/' + e.op); } catch (_) { READERS[e.op] = null; } }
  const R = READERS[e.op];
  if (!R) return false;
  if (!e.rd && typeof R.read === 'function') { try { R.read(e, a, def); } catch (_) { /* the reader's own tests cover it */ } }
  if (!e.rd) return false;
  return !!e.rd.unread || (e.op === 'add_mana' && e.rd.colours === 'unread');
}

// The trigger events with a head reader (engine2/sim/read/trigger_<event>.js exporting read(rec, def) -> { unread? }).
const TRIGGER_READERS = ['stack_put' /* T326 Grip of Chaos */, 'etb', 'cast_spell', 'upkeep', 'draw_step', 'begin_combat', 'end_step', 'landfall', 'becomes_target', 'draw', 'dies', 'ltb', 'put_into_graveyard', 'sacrifice', 'attack', 'unblocked', 'block', 'becomes_blocked', 'deal_combat_damage', 'deals_damage', 'dealt_damage', 'saga_chapter', 'gains_ability_word_bonus', 'becomes_tapped', 'becomes_untapped', 'tapped_for_mana', 'lifegain', 'lifeloss', 'discard', 'main_phase', 'turn_begins', 'transforms', 'turned_face_up', 'counter_placed', 'leaves_graveyard', 'becomes_monstrous', 'plotted', 'searches_library', 'commits_crime', 'token_created', 'exiled', 'activates_ability', 'shuffles', 'turn_ends', 'state_trigger', 'exploits', 'mill', 'explores', 'scry_or_surveil', 'connives', 'becomes_attached', 'counter_removed'];   // T227: read/trigger_connives.js   // T93: read/trigger_scry_or_surveil.js   // K5: read/trigger_exploits.js   // P31g: read/trigger_state_trigger.js   // P47: read/trigger_face.js (trigger_transforms.js, trigger_turned_face_up.js)   // P31e: read/trigger_main_phase.js   // P31d: read/trigger_discard.js   // P31c: read/trigger_tap.js, trigger_life.js   // P53: read/trigger_saga_chapter.js, trigger_gains_ability_word_bonus.js   // P30: the damage events (read/trigger_damage.js)   // P28: the combat events (read/trigger_attack.js, trigger_block.js)   // P27: the leaving events (read/trigger_leave.js)
// P40b: the data's keyword 'role token' (cards that create Role tokens) is the part keyword:role.
const kwPart = k => { const n = String(k).toLowerCase(); return n === 'role token' ? 'role' : n; };
// D1 (DET, 10 Dec): the skips the engine only records when an ability is used ("activation condition not read: Activate only
// …", Game#activationCondition; "condition: …", effects.js run on an effect's condition) are asked here of the same reader the
// engine asks, filter.condition, on an empty table with the card as the source: null there is null in play (the condition has
// no reading), so the card is never verified by "activated" / its effect's part. Statics and replacements are not run by
// effects.js run (their conditions are read by their own paths) and are left out.
let _useG = null;
function useGame() {
  if (_useG) return _useG;
  const sim = require('../engine2/sim');
  // a three-seat table (conditions about opponents read their seats), our seat active in its first main phase
  try {
    const { Table } = require('../engine2/sim/table');
    const t = new Table([0, 1, 2].map(i => ({ deck: { unique: [], cards: [], defs: [] }, name: 'seat' + i, pilot: sim.makePilot({}) })), { rng: sim.mulberry32(1) });
    for (const x of t.games) { x.turn = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
    t.active = t.games[0]; _useG = t.games[0];
  } catch (_) { _useG = new sim.Game({ unique: [], cards: [], defs: [] }, { opponents: 'silent', pilot: sim.makePilot({}), rng: sim.mulberry32(1) }); }
  return _useG;
}
const STATIC_FILTER_OPS = new Set(['pump', 'grant_keyword', 'set_pt']);
/** The use-time gaps a card's data shows: [{ part, reason }] (reason = the words Game#skip records in play). */
// T86 (Goblin Spymaster: its Goblin's "Creatures you control attack each combat if able."): a token whose ability text
// cards.js tokenDef cannot build (def.unmodelledText) gets that text as a Game#skip only when the token is made in play;
// --catalog never makes it. The same question at load: words:create_token.
function tokenTextGaps(def) {
  const out = [], seen = new Set(), { tokenDef, KEYWORDS_MODELLED } = require('../engine2/sim/cards'), KM = new Set([].concat(KEYWORDS_MODELLED instanceof Set ? [...KEYWORDS_MODELLED] : Array.isArray(KEYWORDS_MODELLED) ? KEYWORDS_MODELLED : Object.keys(KEYWORDS_MODELLED || {})));
  // T88: a Role (read/create_token.js rd.role, read) is made from roles.js roleDef (the CR's own text), never from the spec's words
  // T88: an amass's own Army (the no-Army branch's or the reminder's create_token) is made by the amass keyword action
  // (effects.js runList, read/keyword.js amassOf), never from the spec's words
  const RK = require('../engine2/sim/read/keyword'); let curA = null;
  const walk = (es, inAmass) => { for (const e of [].concat(es || [])) { if (!e || typeof e !== 'object') continue;
    const am = inAmass || !!RK.amassOf(e, curA);
    if (e.op === 'create_token' && !am) { const spec = (e.rd && e.rd.token) || e.token;
      // (copies and emblems are made by their own forms, never from the spec's words; a keyword list is the keyword's part)
      const kwList = spec && /^[a-z ,]+$/i.test(String(spec.abilities_text || '').trim()) && String(spec.abilities_text).toLowerCase().split(/,\s*|\s+and\s+/).every(k => KM.has(k.trim()));
      if (spec && typeof spec === 'object' && e.rd && e.rd.form === 'make' && !e.rd.everyBasic && !(e.rd.role && !e.rd.role.unread && require('../engine2/sim/roles').KINDS.includes(e.rd.role.kind)) && !kwList && !/^(?:tapped|attacking|tapped and attacking)\.?$/i.test(String(spec.abilities_text || '').trim())) { let d = null; try { d = tokenDef(spec); } catch (_) { d = null; }
        const u = d && d.unmodelledText; if (u && !seen.has(u)) { seen.add(u); out.push({ part: 'words:create_token', reason: 'token ability not built: ' + String(u).slice(0, 90) }); } } }
    walk(e.sub, am); walk(e.then, am); walk(e.else, am); if (e.modes && e.modes.options) for (const o of e.modes.options) walk(o); } };
  for (const a of def.abilities || []) { curA = a; walk(a && a.effects); }
  return out;
}
function useGaps(def) {
  const out = [];
  // T106 flagged every battle (words:battle) while combat could not attack one; T113 models it (Game#battlesToAttack: a protector
  // chosen as it enters, attacked by any player but its protector, blocked by the protector, defense removed by combat damage),
  // scripts/sim-part-t113-test.js: battles are judged by their own parts again.
  if (!def || !(def.abilities || []).length) return out;
  // T113 (silent until the token acts: Invasion of Kylem's Valor's Reach Tag Team): a token made with an ability its maker cannot
  // build (cards.js tokenDef unmodelledText) records "token ability: …" only once that token exists in play (Game#_refresh), so
  // the card pass and --catalog never saw it: words:create_token. (After a part reader read the effect: e.rd form 'make'.)
  { const { tokenDef } = require('../engine2/sim/cards'), seen = new Set();
    // (T178: a read Role is made from roles.js roleDef, as tokenTextGaps already says: never from the spec's words)
    // (T216: an amass's own Army is made by the amass keyword action, never from the spec's words: as tokenTextGaps)
    const RK = require('../engine2/sim/read/keyword'); let curA = null;
    const walkT = (effs, inAmass) => { for (const e of effs || []) { if (!e || !e.op) continue;
      const am = inAmass || !!RK.amassOf(e, curA);
      // (T181: a read Role is made from roles.js roleDef, the CR's own text, never from the spec's words: as tokenTextGaps)
      if (e.op === 'create_token' && !am && e.rd && e.rd.form === 'make' && !e.rd.unread && !e.rd.everyBasic && !(e.rd.role && !e.rd.role.unread && require('../engine2/sim/roles').KINDS.includes(e.rd.role.kind))) { const tok = e.rd.token || e.token; let td = null; try { td = tok ? tokenDef(tok) : null; } catch (_) { td = null; }
        if (td && td.unmodelledText && !seen.has(td.unmodelledText)) { seen.add(td.unmodelledText); out.push({ part: 'words:create_token', reason: 'token ability: ' + td.unmodelledText }); } }
      for (const k of ['sub', 'then', 'else']) if (e[k]) walkT([].concat(e[k]), am);
      if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walkT([].concat(o)); } };
    for (const a of def.abilities) if (a) { curA = a; walkT(a.effects); } }
  const F = require('../engine2/sim/filter');
  let g; try { g = useGame(); } catch (_) { return out; }
  const obj = { def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g, home: g };
  // D15 (DET5, D4d audit: Hellhole Rats): a condition the engine's reader THROWS on is a gap in play too (the card pass and
  // --catalog passed over it): words:condition 'throws: …'
  const thrown = new Set();
  const nul0 = (cond, ctx) => { try { return F.condition(g, cond, Object.assign({ src: obj }, ctx)) === null; } catch (e) { thrown.add((cond && cond.text) + ' (' + (e && e.message) + ')'); return false; } };
  // D1c (DET3, D4b: Sceptre of Eternal Glory): the same question on a table with permanents on it (popGame): a condition that
  // reads false on an empty board can be null in play, whatever branch.js isRead says (it matched the words, the engine cannot answer)
  const pnul = (cond, ctx) => { let p; try { p = popGame(); } catch (_) { return false; }
    const po = { def, zone: 'battlefield', id: -1, counters: {}, owner: p, controller: p, home: p };
    // (t326 Insubordination: an Aura on the battlefield is attached to something (303.4c, 704.5m): on the table with permanents it
    // is attached to a creature there, so a condition about its host ('unless that creature attacked this turn') is asked of one)
    if (def.isAura && !po.attachedTo) po.attachedTo = p.bf.find(o => p.isCreature(o)) || null;
    try { return F.condition(p, cond, Object.assign({ src: po }, ctx)) === null; } catch (e) { thrown.add((cond && cond.text) + ' (' + (e && e.message) + ')'); return false; } };
  const nul = (cond, ctx) => nul0(cond, ctx) || pnul(cond, ctx);
  // D1c narrowing (P33d): a reading about the step just before it in the same ability ("If you discarded a nonland card" after a
  // connive's discard, "if a <kind> card was milled this way") is answered only from that step's result (effects.js ctx.discarded /
  // ctx.milled), never on a probe table; and a leveler's "LEVEL N+" / "LEVEL N-M" band is the level up keyword's (711), not a condition
  const STEP_KINDS = new Set(['discarded', 'milled', 'sac_was', 'sac_pt', 'last_chosen', 'no_suspend', 'sac_stat_q']);   // (T140 sac_stat_q: "if its power is less than or equal to the sacrificed creature's power", Desperate Plea)   // (T128 no_suspend: the card the exile before it took, Kang Prime, The Eleventh Doctor)   // (T5 sac_pt: its power / toughness, Witch's Oven)   // (P33h sac_was: the permanent sacrificed to pay the cost)
  // P33g: "if this is the first / second / third time this ability has resolved this turn" (branch.js WORDS 182 / 183) is the
  // resolution's own count (ctx.resolveCount: Game#_resolveTrigger for triggers, Game#_ability for activated abilities)
  const resolveOnly = (c, a) => { if (a.kind !== 'triggered' && a.kind !== 'activated') return false; let w; try { w = RB.words(c); } catch (_) { return false; } return !!(w[182] || w[183]); };
  // T300 (Tyrant's Choice): "if <option> gets more votes" on an ability that votes (a choose op read as form 'vote') is answered
  // from that vote (effects.js runVote ctx.votes, filter.js evalRd 'votes'), never on a probe table
  const votesOwn = (r, a) => r.k === 'votes' && !!a && (a.effects || []).some(e => e && e.op === 'choose' && e.rd && e.rd.form === 'vote');
  // T326: converge's "if its mana value is less than or equal to the number of colors of mana spent to cast this spell" (Prismatic
  // Ending; filter.js evalRd spent_cmp) is answered from the spell's own payment (spentAs) and its one target, which a probe table
  // has neither of: not asked on an instant's / sorcery's own effects (spellStatic); anywhere else it stays a gap
  const stepOnly = (c, a) => { if (a && resolveOnly(c, a)) return true; let r; try { r = RB.read(c); } catch (_) { return false; } return !!r && (STEP_KINDS.has(r.k) || votesOwn(r, a) || (r.k === 'spent_cmp' && !!a && spellStatic(a)) || dieOwn(r, a)); };
  // T326 (The Deck of Many Things): "If the result is 0 or less" in an ability that rolls a die is answered from that roll (effects.js
  // roll_die ctx.dieResult, after its "subtract …"), never on a probe table
  function dieOwn(r, a) { return r.k === 'die_result' && !r.any && !!a && (a.effects || []).some(e => e && e.op === 'roll_die' && e.rd && e.rd.form === 'roll'); }
  const levelBand = c => /^\s*level \d+(?:\+|-\d+)\s*$/i.test(c.text || '');
  // a condition read only as a FLOW pattern (branch.js FLOW: "at the beginning of the next end step", "when you next cast …")
  // sets the order of the effect list, not a true / false: not asked, except "Activate only …" on a mana ability (Game#sources asks it)
  const flowOnly = (c, a) => { let r; try { r = RB.read(c); } catch (_) { return true; } if (!r || r.k !== 'text' || RB.words(c).some(Boolean)) return false;
    RB.flow(c, 0); return !(a.kind === 'mana' && RB.flow(c, 31)); };
  // D1e (DET5, D4d audit: The Last Agni Kai, Command Bridge): an instant's / sorcery's effects sit in kind 'static' abilities and
  // run through effects.js run like any other (DET4 note 5): walked too. An "unless" condition is asked when none of effects.js
  // run's own unless paths takes it (an opponent's tax TAX_UNLESS / TAX_MAY, a counter's rd.unless, "unless you discard / pay /
  // pay N life / sacrifice a …" (the um pattern, copied), "unless a player has this deal N damage" (RB.flow 18)): it then reaches
  // F.condition, and null there is the same 'condition: unless …' skip.
  const spellStatic = a => a.kind === 'static' && def.isPermanent === false;
  const UNLESS_OWN = [/\bunless (?:they|the player|that player) puts? a -1\/-1 counter on a creature they control\b/i, /unless (?:that player|they|its controller|an opponent|target opponent|target player|that opponent|that spell'?s controller|that creature'?s controller|that permanent'?s controller or that player) pays? (?:\{[^}]+\})+/i, /(?:that player|they|that opponent|the player) may pay (?:\{[^}]+\})+\. if (?:the player|that player|they|that opponent) (?:doesn'?t|don'?t)/i];
  const UM = /^unless you (?:discard (a|an|one|two|three) cards?|pay ((?:\{[^}]+\})+)(?: for each [^.,]+)?|pay (\d+) life|sacrifice an? (land|creature|artifact|enchantment|permanent))(?![a-z])/i;
  // a keyword's own cost words ("unless you pay its echo cost", "its upkeep cost" of cumulative upkeep, "pay its splice cost"): the keyword runs it
  const kwCost = t => { const ks = def.keywords && typeof def.keywords.keys === 'function' ? [...def.keywords.keys()].map(k => String(k).toLowerCase()) : [];
    return ks.some(k => new RegExp('\\b' + k.split(' ').pop() + ' cost\\b', 'i').test(t)); };
  const unlessAsked = (e, c) => { if (!/^\s*unless\b/i.test(c.text)) return true;
    if (e.op === 'counter_spell' || kwCost(c.text) || e.rdCond || (e.rd && e.rd.condRead)) return false;
    const tx = (e.text || '') + ' ' + c.text; if (UNLESS_OWN.some(r => r.test(tx)) || UM.test(String(c.text).trim())) return false;
    let f = null; try { f = RB.flow(c, 18); } catch (_) { f = null; } if (f) return false;
    // (T27: "unless you return an untapped Island / discard a land card / sacrifice a Forest / exile a card from your graveyard":
    // a cost of picked objects effects.js runList pays (read/branch.js unlessPick; sacrifice_forced.json plays them))
    if (RB.unlessPick && RB.unlessPick(c.text)) return false;
    let r = null; try { r = RB.read(c); } catch (_) { r = null; } return !(r && r.k === 'other_sac'); };   // (T5: "unless they sacrifice a … of their choice": effects.js runList asks that player)
  // (a spell's cost_reduction / cost_increase is Game#costOf's, read by its own part: not run by effects.js run)
  const COST_OPS = new Set(['cost_reduction', 'cost_increase']);
  // T5 (Hearthhull, the Worldseed): a station striation's counter condition ("2 or more charge counters") on the data's ability;
  // k7d.js parse strips it from the records it gates (rec.stationN: Game#active), and def.abilities still holds it
  const stationCond = c => !!(def.stationTiers && def.stationTiers.length) && require('../engine2/sim/read/keyword').stationCondN(c) != null;
  for (const a of def.abilities) {
    if (!a || (a.kind !== 'activated' && a.kind !== 'triggered' && a.kind !== 'mana' && !spellStatic(a))) continue;
    if (require('../engine2/sim/read/keyword').ownRecord(def, a)) continue;   // T4: a keyword's own data copy (never run: Restoration Seminar's 'Paradigm' static)
    if (def.rdKwSwap && def.rdKwSwap.get(def.abilities.indexOf(a)) === null) continue;   // T326 batch 11: a record the keyword dropped (cards.js kwOwnCopies: champion's reminder sentences) never runs, as partsOne
    if (a.kind === 'activated') { let rd = null; try { rd = RA.read(a, def); } catch (_) { rd = null; }
      for (const c of (rd && rd.t && rd.t.conds) || []) if (nul({ text: 'Activate only ' + c })) out.push({ part: 'words:condition', reason: 'activation condition not read: Activate only ' + c }); }
    // A "this way" condition with a step before it in the same list is answered only from that step's record (effects.js
    // ctx.died / exiled / counteredAb ...), never on a bare probe table: D1c-b thisWayGaps asks it WITH the records (the same
    // walk, the same guards). Asked here it is null on every such card (Teferi's Response once D1e walked instants).
    const wayLater = (c, prev) => { if (!prev || !c || !c.text || !/\bthis way\b/i.test(c.text) || /^\s*unless\b/i.test(c.text) || !RB.isRead(c)) return false;
      let r; try { r = RB.read(c); } catch (_) { return false; } return !!r && (r.k === 'way' || r.k === 'died_way' || r.k === 'each_died'); };   // (e2: each_died, effects.js runList, Krenko's Buzzcrusher)
    // (T300 Ruinous Path: the data's spelled-out awaken clause is stripped by cards.js and run by the keyword's record, def.awakenDef)
    // T140: "When you pay this cost one or more times" on an effect (not a branch) of an ability that says "you may pay <cost> any
    // number of times": effects.js run pays it and queues the rest (Intrepid / Tainted Adversary)
    const paidTimes = (e, ab) => !!(e.condition && /^when you pay this cost one or more times[.,]?$/i.test(String(e.condition.text || '').trim()) && /\byou may pay (?:\{[^}]+\})+ any number of times\b/i.test(String(ab.text || '')));
    const walk = effs => { let prev = null; for (const e of effs || []) { if (!e || !e.op) continue;
      const c = e.condition, wl = wayLater(c, prev); prev = e;
      if (spellStatic(a) && !e.rd) unreadBy(e, a, def);   // (D1e: a part reader's rd.form 'by': another part's code does it, condition and all: Anger of the Gods)
      if (e.op !== 'branch' && !paidTimes(e, a) && !e.rdBy && !(e.rd && e.rd.form === 'by') && !(spellStatic(a) && COST_OPS.has(e.op)) && !(c && c.text && kwCost(c.text)) && !(def.awakenN && require('../engine2/sim/cards').awakenClause(e)) && c && c.text && !stationCond(c) && !wl && !stepOnly(c, a) && !levelBand(c) && unlessAsked(e, c) && !(e.rd && e.rd.condRead) && !e.rdCond && (!RB.isRead(c) ? nul(c, { activated: a.kind === 'activated', abilityText: a.text || '' }) : (!flowOnly(c, a) && pnul(c, { activated: a.kind === 'activated', abilityText: a.text || '' })))) out.push({ part: 'words:condition', reason: 'condition: ' + c.text });   // (t326 Nalathni Dragon: the ability's own text, as Game#activate's ctx has it: filter.js act_times finds its count by it)
      for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]));
      if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o)); } };
    walk(a.effects);
  }
  // D1b (DET2, 11 Dec audit): a trigger's own intervening "if" (Game#_triggerCtx: "trigger condition: …", Preston, the
  // Vanisher's "if it wasn't cast") that no head reader took and filter.condition does not read, and a static ability's
  // filter whose words name no subtype (filter.matches: "filter: …", On Wings of Gold's "that are Zombies and/or tokens").
  for (const rec of def.triggers || []) {
    if (!rec || !rec.a || !rec.a.trigger || rec.a.trigger.event === 'saga_chapter' || /creature card (?:is put into a graveyard from anywhere other than the battlefield|leaves your graveyard)/i.test(rec.a.text || '')) continue;   // a chapter triggers by Game#_lore, Syr Konrad's head by Game#_emit: neither asks it
    if (require('../engine2/sim/read/keyword').ownRecord(def, rec.a)) continue;   // K6b: a keyword's own data copy (never run)
    let tc = null; try { tc = g.trigCond(rec); } catch (_) { tc = null; }
    // POOLA: a condition that only restates what Game#active gates (a Class's level, rec.minLevel; a Siege's chosen mode, the
    // record's "• <Mode> —") plus pieces of the record's own head (no "if"/"while" of its own) is read
    const gated = t => { const ps = String(t).split(/;\s*/).map(p => p.trim().toLowerCase().replace(/[.,]$/, '')); let any = false;
      const ok = ps.every(p => { let m = /^class is level (\d)(?: or higher)?$/.exec(p); if (m) { any = true; return (rec.minLevel || 1) === +m[1]; }
        m = /^([a-z]+) (?:was )?chosen$/.exec(p); if (m) { any = true; const b = /^\s*(?:•\s*)?([a-z][a-z ]*?) —/i.exec(rec.a.text || ''); const nm = require('../engine2/sim/read/choose').namedModes(def); return !!b && b[1].toLowerCase() === m[1] && !!nm && nm.includes(m[1]); }
        return !!p && !/^(?:if|as long as|unless|only|while)\b/.test(p) && String(rec.a.text || '').toLowerCase().includes(p); });
      return any && ok; };
    // T300 (Anep, Vizier of Hazoret): the "when you do" trigger of "you may exert … as it attacks" (read/keyword.js exertRec) filed with
    // the exert as its condition ("if you exert this creature as it attacks"): Game#_exertGate settles it and drops the condition
    const exertOwn = () => { try { return require('../engine2/sim/read/keyword').exertRec(def, rec); } catch (_) { return false; } };
    if (tc && tc.text && !/^\s*unless\b/i.test(tc.text) && !RB.isRead(tc) && !gated(tc.text) && !exertOwn() && nul(tc, { trigger: true, triggerRec: rec, abilityText: rec.a.text || '' })) out.push({ part: 'words:condition', reason: 'trigger condition: ' + tc.text });
  }
  // D14 (DET4, D4c audit: Master of Death): a trigger whose own "if" needs this card in your graveyard (branch.js k
  // 'self_in_gy': "if this card is in your graveyard") works from the graveyard only when cards.js marks rec.gy (Game#_refresh
  // keeps graveyard cards as trigger sources only by def.hasGyTrigger, and each event's path asks rec.gy); cards.js marks it only
  // for "return / put this card from your graveyard" and a self return read as rd.form 'self'. Unmarked -> words:trigger:<event>
  // (the counter events also take the condition's own reading: left out when the card has a graveyard trigger).
  for (const rec of def.triggers || []) {
    if (!rec || !rec.a || !rec.a.trigger || rec.gy) continue;
    const ev = rec.a.trigger.event || 'unknown';
    let tc = null; try { tc = g.trigCond(rec) || rec.a.trigger.condition; } catch (_) { tc = rec.a.trigger.condition; }
    let k = null; try { k = tc && tc.text ? (RB.read(tc) || {}).k : null; } catch (_) { k = null; }
    if (k === 'self_in_gy' && !(def.hasGyTrigger && /counter/.test(ev))) out.push({ part: 'words:trigger:' + ev, reason: 'graveyard trigger never fires (rec.gy not set): ' + tc.text });
  }
  for (const rec of (def.isPermanent ? def.statics : null) || []) {
    const a = rec && rec.a; if (!a) continue;
    for (const e of a.effects || []) {
      // T23 (Tromokratis: "can't be blocked unless all creatures defending player controls block it"): a static restriction read
      // as a keyword (rd.kws) under an "unless" condition: Game#audit asks the condition's positive form ("as long as …") and
      // records a gap when nothing reads it; the same probe here
      if (e && e.op === 'restriction' && e.condition && /^\s*unless\s/i.test(e.condition.text || '') && !(e.rd && e.rd.condRead)) {
        let rr = null; try { rr = require('../engine2/sim/read/restriction').of(e, a, 'static'); } catch (_) { rr = null; }
        const neg = { text: 'as long as ' + String(e.condition.text).trim().replace(/^unless\s+/i, '') };
        if (rr && rr.kws && (nul(neg, { obj }) || pnul(neg, {}))) out.push({ part: 'words:condition', reason: 'static condition not read: ' + e.condition.text });
      }
      if (!e || !STATIC_FILTER_OPS.has(e.op)) continue;   // the effects Game#continuous matches against the filter (permanents; not spells, not a soulbond pair)
      // T46 (So Tiny: "-2/-0. It gets -6/-0 instead as long as …" gave -8/-0): a conditional static effect that replaces an earlier
      // one ("instead") is played as a replacement only for pumps (read/pump.js rd.replacedBy, Game#continuous); any other op
      // adds to what it should replace, silently
      if (e.condition && e.condition.text && e.op !== 'pump' && /\binstead\b/i.test(String(e.text || '') + ' ' + String(a.text || ''))) out.push({ part: 'words:condition', reason: 'static "instead" not replaced: ' + e.condition.text });
      // T4 (label-word table: Clamavus 'for each +1/+1 counter on it' filed as a condition, K-9 'As long as K-9 is untapped'):
      // Game#_chars asks a layer effect's own condition through filter.condition with { src, obj }; null there records
      // 'static condition: …' / 'grant_keyword: condition not read' in play and the effect does nothing. Asked on both probes.
      if (e.condition && e.condition.text && !e.rdCond && !(e.rd && e.rd.condRead) && !levelBand(e.condition) && !stepOnly(e.condition, a) && (nul(e.condition, { obj }) || pnul(e.condition, {}))) out.push({ part: 'words:condition', reason: 'static condition not read: ' + e.condition.text });
      if (/\bspells?\b|\bpaired\b/i.test(String(((a.applies_to || (e.target && e.target.object)) || {}).text || ''))) continue;
      if (e.rd && e.rd.ownQual) continue;   // P1b: the effect's own reader read its subject whole (Teferi, Mage of Zhalfir's cast permission: Game#flashOk)
      const f = a.applies_to || (e && e.target && e.target.object);
      if (!f || !f.text || String(f.text).toLowerCase() === String(def.name).toLowerCase() || String(f.text).toLowerCase() === String(def.name).toLowerCase().split(',')[0]) continue;
      let t = null; try { t = f.rdq || F.interpretText(f.text); } catch (_) { t = null; }
      if (t && t.words.length && t.words.some(w => !F.subWord(g, w))) { out.push({ part: 'words:filter', reason: 'filter: ' + f.text }); break; }
    }
  }
  for (const t of thrown) out.push({ part: 'words:condition', reason: 'throws: ' + t });   // D15
  // T5 (Chandra, Awakened Inferno's -X): a loyalty ability whose cost is X is never offered (Game#loyaltyOptions records
  // 'loyalty ability with an X cost' and passes it over), a gap --catalog never plays
  // (T21: "−X" is offered and X chosen as it is activated, rec.loyaltyX; any other X cost still is not)
  for (const rec of def.loyaltyAbilities || []) if (rec && rec.a && !Number.isFinite(rec.loyalty) && rec.loyaltyX !== -1) { out.push({ part: 'words:activated', reason: 'loyalty ability with an X cost: ' + String(rec.a.text || '').slice(0, 60) }); break; }
  for (const u of scopeGaps(def, g, F)) out.push(u);   // D1d: a replacement's scope words no filter reads
  for (const u of thisWayGaps(def, F)) out.push(u);   // D1c-b: a 'this way' condition the step before cannot answer
  for (const u of qtyGaps(def)) out.push(u);   // D9: an amount read only at use
  for (const u of manaCostGaps(def)) out.push(u);   // T303: a mana ability left out of Game#sources
  for (const u of targetGaps(def)) out.push(u);   // D16: a target chosen outside its own filter
  for (const u of sacCostGaps(def)) out.push(u);   // D17: a sacrifice cost naming more than is read
  for (const u of sourceGaps(def)) out.push(u);   // D10: a mana ability Game#sources drops
  for (const u of spellRestrictionGaps(def)) out.push(u);   // D12: a spell's restriction with no form
  for (const u of permCastBanGaps(def)) out.push(u);   // T73: a permanent's "can't cast" static no table lock holds
  for (const u of tokenTextGaps(def)) out.push(u);   // T86: a token whose own ability no reader builds
  for (const u of lastPoolGaps(def)) out.push(u);   // T252: a play permission over cards nothing in its ability named
  for (const u of filterWordGaps(def)) out.push(u);   // T311: an effect's / trigger's object words filter.js matches does not read
  return out;
}
// T311 (T303's play-only gaps on statically verified cards: Endless Detour "target spell, nonland permanent, or card in a
// graveyard", King Solomon's Frogs "for each opponent, up to one target permanent that player controls", Selective Obliteration
// "unless it's colorless or …"): filter.js matches records 'filter: <text>' in play when a word of the object's text names no
// subtype and no qualifier reader took it (filter.js interpretText). useGaps asked that only of a permanent's static filters
// (D1b); the same question of each effect's target object and each trigger's subject -> words:filter. Objects an effect's own
// reader read whole (rd.ownQual, rd.form 'by') and the card's own name are left out.
function filterWordGaps(def) {
  const out = []; if (!def || !(def.abilities || []).length) return out;
  const F = require('../engine2/sim/filter'); let g; try { g = useGame(); } catch (_) { return out; }
  const seen = new Set(), nm = String(def.name || '').toLowerCase();
  // the shapes: one target per opponent ("for each opponent, up to one target …"), a mixed spell / permanent / graveyard-card
  // target, an "unless it's …" exception on the object, a second target folded into the object ("… fights target …")
  const SHAPES = [/^for each (?:opponent|player),/, /\b(?:spell|permanent)s?,? (?:[a-z ]+, )?or (?:a )?card in a graveyard\b/, /\bunless it'?s\b/, /\bfights? target\b/];
  const ask = f => { if (!f || typeof f.text !== 'string' || !f.text.trim() || seen.has(f.text)) return; const tl = f.text.toLowerCase().trim();
    if (tl === nm || tl === nm.split(',')[0] || tl === nm.split(' // ')[0]) return;
    let t = null; try { t = f.rdq || F.interpretText(f.text); } catch (_) { t = null; }
    if (!SHAPES.some(r => r.test(tl))) return;   // (only the shapes no reader takes: the whole word check flags ~1400 cards whose objects play right)
    if (t && t.words.length && t.words.some(w => !F.subWord(g, w))) { seen.add(f.text); out.push({ part: 'words:filter', reason: 'filter: ' + f.text }); } };
  // T323: an object the effect's own reader takes whole is not filter.js's to match: a per-opponent target its reader splits
  // (rd.eachOpp: read/tap.js, Kang Dynasty: tapPicks picks one per opponent) and a fight's sentence read/fight.js reads (its
  // own target, ownWords, and the second target, vs: Triangle of War)
  // (T326 day D: "for each opponent, goad target creature that player controls", Frenzied Gorespawn: read/goad.js form 'per_opp',
  // one target per opponent, each that player's; scripts/sim-part-t326-test.js, two opponents)
  // (T326: "For each player, destroy up to one target creature that player controls" with the data's copy of the whole clause as
  // the filter's text (The Curse of Fenric): read/destroy.js 'per_player' dropText, one target per player, effects.js drops the text)
  const OWN_READ = { tap: '../engine2/sim/read/tap', fight: '../engine2/sim/read/fight', goad: '../engine2/sim/read/goad', destroy: '../engine2/sim/read/destroy' };
  const ownRead = (e, a) => { let r = e.rd || null; if (!r && OWN_READ[e.op]) { try { r = require(OWN_READ[e.op]).read(e, a, def); } catch (_) { r = null; } }
    return !!r && !r.unread && (!!r.eachOpp || (e.op === 'fight' && !!r.mutual && !!r.vs) || (e.op === 'goad' && r.form === 'per_opp' && r.whose === 'that_player') || (e.op === 'destroy' && r.form === 'per_player' && r.dropText === true)); };
  const walk = (effs, a) => { for (const e of effs || []) { if (!e || !e.op) continue;
    if (e.target && e.target.object && !(e.rd && (e.rd.ownQual || e.rd.form === 'by')) && !e.rdBy && !ownRead(e, a)) ask(e.target.object);
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), a); } };
  for (const a of def.abilities) { if (!a || require('../engine2/sim/read/keyword').ownRecord(def, a)) continue;
    if (a.trigger && a.trigger.subject) ask(a.trigger.subject);
    walk(a.effects, a); }
  return out;
}
// D1c-b (DET4, D4c audit: Come Back Wrong's "If a creature card is put into a graveyard this way"): the step-result
// conditions P33d left out of D1c. effects.js answers a "this way" condition from what the step before it recorded in ctx
// (destroy: died; mill: milled; discard: discarded; exile / removal: exiled, removedAll; sacrifice: sacrificedAll, sacrificed;
// reveal: revealed). Asked on the populated table: null with EVERY record given -> no reading answers it; answered only with
// records the previous step's handler does not write -> it can't be answered in play. Both -> words:condition. Conditions
// effects.js reads as flow ("if that spell is countered this way": FLOW only) and the ops not in the map are left out.
const WAY_RECS = { destroy: ['died'], mill: ['milled'], discard: ['discarded'], exile: ['exiled', 'removedAll'], bounce: ['removedAll'], tuck: ['removedAll'], sacrifice_forced: ['sacrificedAll', 'sacrificed', 'died'], reveal: ['revealed'], counter_spell: ['counteredAb'], remove_counter: ['removedCounters'] };   // (T300: removedCounters, how many the remove step took: Bounty of the Luxa)   // (P33h: counteredAb, the countered abilities' sources)
function thisWayGaps(def, F) {
  const out = [];
  let p; try { p = popGame(); } catch (_) { return out; }
  const { tokenDef } = require('../engine2/sim/cards');
  const card = (td, zone) => { let d = null; try { d = tokenDef(td); } catch (_) { return null; } return { def: d, zone, id: -2, counters: {}, owner: p, controller: p, home: p }; };
  const objs = [card({ name: 'Bear', types: 'Creature — Bear', pt: '2/2', colors: ['G'] }, 'graveyard'), card({ name: 'Forest', types: 'Basic Land — Forest' }, 'graveyard'), card({ name: 'Bolt', types: 'Instant', colors: ['R'] }, 'graveyard')].filter(Boolean);
  const FIELDS = ['died', 'milled', 'discarded', 'exiled', 'removedAll', 'sacrificedAll', 'revealed', 'dealtTo', 'counteredAb', 'enteredWay'];   // (T249: enteredWay, the return's "with counters" record: effects.js withCountersOf, Recommission)
  const bag = only => { const b = {}; for (const f of FIELDS) if (!only || only.includes(f)) b[f] = f === 'dealtTo' ? objs.concat([p]) : objs.slice(); if (!only || only.includes('sacrificed')) b.sacrificed = objs[0]; b.chosenName = objs[0] && objs[0].def.name; if (!only || only.includes('removedCounters')) b.removedCounters = 1; return b; };   // (T300: chosenName is an earlier choice's record, not the step's: Predict)
  const ask = (c, a, extra) => { const src = { def, zone: 'battlefield', id: -1, counters: {}, owner: p, controller: p, home: p };
    const gs = p.table ? p.table.games : [p], saved = gs.map(x => x.skip); let skipped = false; for (const x of gs) x.skip = function () { skipped = true; };
    let r; try { r = F.condition(p, c, Object.assign({ src, prevDid: true, last: objs[0], activated: a.kind === 'activated', trigger: a.kind === 'triggered' }, extra)); } catch (_) { r = null; } finally { gs.forEach((x, i) => { x.skip = saved[i]; }); }
    return skipped ? null : r; };
  const flowOnly = c => { let r; try { r = RB.read(c); } catch (_) { return true; } return !!r && r.k === 'text' && !RB.words(c).some(Boolean) && RB.flow(c, 0) !== undefined && FLOW_ANY(c); };
  const FLOW_ANY = c => { for (let i = 0; i < (RB.FLOW || []).length; i++) { let m = null; try { m = RB.flow(c, i); } catch (_) { m = null; } if (m) return true; } return false; };
  const walk = (effs, a) => { let prev = null; for (const e of effs || []) { if (!e || !e.op) continue;
    const c = e.condition;
    if (c && c.text && /\bthis way\b/i.test(c.text) && !/^\s*unless\b/i.test(c.text) && RB.isRead(c) && !flowOnly(c) && !(e.rd && e.rd.condRead) && !e.rdCond && !e.rdBy && prev) {
      if (ask(c, a, bag()) == null) out.push({ part: 'words:condition', reason: 'this way condition no record answers: ' + c.text });
      else if (WAY_RECS[prev.op] && ask(c, a, bag(WAY_RECS[prev.op])) == null) out.push({ part: 'words:condition', reason: 'this way condition the step before (' + prev.op + ') does not record: ' + c.text });
    }
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), a);
    if (!e.rdBy) prev = e; } };   // (e3e415 Stomping Slabs: a part another part plays is no step of its own)
  for (const a of def.abilities || []) if (a && (a.kind === 'activated' || a.kind === 'triggered' || a.kind === 'mana' || (a.kind === 'static' && def.isPermanent === false))) walk(a.effects, a);
  return out;
}
// D1d (DET4, D4c audit: Phyrexian Censor's "Non-Phyrexian creatures enter tapped"): D1b's filter-words check on a replacement
// ability's scope (a.replaces.scope). The scope of an "enter tapped" replacement is played only two ways: an enter_tapped lock
// (read/restriction.js locksIn: "creatures your opponents control", "nonbasic lands", "permanents"; Game#move) or this
// permanent's own "enters tapped" (Game#_entersTapped; read/restriction.js etSelf takes any "enter tapped" words not about
// opponents). A scope that names other objects (types, or words, not this card) with no lock reading it is read as the card's
// own; a lock that reads it keeps only its types, so scope words that name no subtype (filter.subWord) are dropped. Both ->
// words:filter.
function scopeGaps(def, g, F) {
  const out = [];
  let RS = null; try { RS = require('../engine2/sim/read/restriction'); } catch (_) { return out; }
  for (const a of def.abilities || []) {
    if (!a || a.kind !== 'replacement' || !a.replaces || !/\benters? (?:the battlefield )?tapped\b/i.test(a.text || '')) continue;
    const f = a.replaces.scope; if (!f || f.or_self) continue;
    const nm = String(def.name || '').toLowerCase(), ft = String(f.text || '').toLowerCase();
    if (ft && (ft === nm || ft === nm.split(',')[0] || ft === nm.split(' // ')[0] || /^(this|it)\b/.test(ft))) continue;
    if (!(f.types || []).length && !ft) continue;
    if (/^(?:this \w+|it|~)(?!\w)/i.test(String(a.text || '').trim()) || new RegExp('^' + nm.split(',')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(String(a.text || '').trim())) continue;   // its own "enters tapped"
    let locks = []; try { locks = RS.locksIn(a.text || '').filter(l => l.kind === 'enter_tapped'); } catch (_) { locks = []; }
    // T115: the rider of a graveyard permission ("If you cast a spell this way, that artifact enters tapped", Edgar) read by that
    // permission (read/replacement.js form 'by' play_from_zone) and not among the permanent's own enters-tapped forms
    if (!locks.length) { let byPz = false; try { const rec = (def.replacements || []).find(r => (r.a || r) === a); const rr = rec && require('../engine2/sim/read/replacement').read(rec, def); byPz = !!(rr && !rr.unread && rr.form === 'by' && rr.by === 'play_from_zone') && !(RS.rdr(def).entersTapped || []).length; } catch (_) { byPz = false; } if (byPz) continue; }
    // c5c34c (Kira Nerys, Firebrand): "… instead it enters tapped and attacking" read by read/replacement.js form 'enter_attacking'
    // (Game#rules enterAttacking, Game#move: tapped AND attacking, only while one of yours attacks); row in sim-part-c5-test.js
    if (!locks.length) { let rr = null; try { const rec = (def.replacements || []).find(r => (r.a || r) === a); rr = rec && require('../engine2/sim/read/replacement').read(rec, def); } catch (_) { rr = null; } if (rr && !rr.unread && rr.form === 'enter_attacking') continue; }
    if (!locks.length) { out.push({ part: 'words:filter', reason: 'replacement scope read as its own enters tapped: ' + a.text }); break; }
    if (locks.every(l => l.played && /^creatures played by your opponents$/.test(ft))) continue;   // T326 (Uphill Battle): the lock holds the scope (played: cast from the stack, Game#_entered)
    let t = null; try { t = ft ? (f.rdq || F.interpretText(f.text)) : null; } catch (_) { t = null; }
    if (t && t.words.length && t.words.some(w => !F.subWord(g, w))) { out.push({ part: 'words:filter', reason: 'replacement scope: ' + f.text }); break; }
  }
  return out;
}
// T252 (T248's Urianger Augurelt): effects.js play_from_zone 'permit' / 'permit_one' and cast_now pool 'last' play the cards an
// earlier effect of the same ability named (ctx.last); with none they find nothing, return false and record no gap ("you may cast
// a spell from among cards exiled with Jeleva", "you may play cards you own exiled with Kayla's Music Box"). Such a reading in an
// ability whose earlier effects are all ones that name no card (or none), whose cost exiles nothing and that does not choose its
// own card (rd.chooseExiled) -> words:play_from_zone.
const LAST_QUIET = new Set(['sacrifice_forced', 'pump', 'grant_keyword', 'gain_life', 'lose_life', 'damage', 'tap', 'untap', 'add_mana', 'scry', 'play_from_zone']);
function lastPoolGaps(def) {
  const out = [];
  const walk = (effs, a, prev) => { for (const e of effs || []) { if (!e || !e.op) continue;
    const rd = e.op === 'play_from_zone' ? e.rd : null;
    if (rd && !rd.unread && !rd.chooseExiled && (rd.form === 'permit' || rd.form === 'permit_one' || (rd.form === 'cast_now' && rd.pool === 'last')) && prev.every(o => LAST_QUIET.has(o)))
      out.push({ part: 'words:play_from_zone', reason: 'plays cards no earlier effect of its ability named (' + rd.form + '): ' + String(a.text || e.text || '').slice(0, 90) });
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a, prev.slice());
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), a, prev.slice());
    prev.push(e.op); } };
  // (T257: a double-faced card's back face too: Cosmium Catalyst, Dragon-Kami's Egg were missed)
  for (const a of [].concat((def && def.abilities) || [], (def && def.backDef && def.backDef !== def && def.backDef.abilities) || [])) { if (!a || a.kind === 'mana' || /\bexile\b/i.test(JSON.stringify(a.cost || '') + ' ' + (a.kind === 'activated' ? String(a.text || '').split(':')[0] : ''))) continue; walk(a.effects, a, []); }
  return out;
}
// D12 (DET3, D4b audit: Flaring Pain): effects.js restriction() plays a spell's restriction by rd.form and records a gap for
// rd.unread; with neither it returns false and says nothing (a "handled" check that matches a permanent's static of the same
// words, "Damage can't be prevented this turn", passes the spell too). An instant's or sorcery's restriction effect whose
// read/restriction.js reading has no form and no unread -> words:restriction.
function spellRestrictionGaps(def) {
  const out = [];
  if (!def || !def.types || !(def.types.has('instant') || def.types.has('sorcery'))) return out;
  let RS = null; try { RS = require('../engine2/sim/read/restriction'); } catch (_) { return out; }
  const walk = (effs, a) => { for (const e of effs || []) { if (!e || !e.op) continue;
    if (e.op === 'restriction') { let rd = null; try { rd = RS.of(e, a, 'spell'); } catch (_) { rd = null; } if (rd && !rd.form && !rd.unread) out.push({ part: 'words:restriction', reason: 'restriction (' + rd.k + ') with no form: ' + String(e.text || a.text || '').slice(0, 90) }); }
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), a); } };
  for (const a of def.abilities || []) if (a && a.kind !== 'mana') walk(a.effects, a);
  return out;
}
// T73 (Steel Golem, Brisela, Llawan, Marisi, Exclusion Ritual: played and nothing stopped the cast): a permanent's static
// "can't cast" restriction reads as form cast_ban, which is the one-shot ban a resolving spell sets (effects.js restriction);
// on a permanent it is honoured only by a Table lock (read/restriction.js LOCKS, Table#cantCastWhy). Game#audit skips nothing
// for a static restriction that has a form, so such a card loaded clean and never barred a cast. A permanent's static
// restriction read as cast_ban whose words no lock of the card holds -> words:restriction.
function permCastBanGaps(def) {
  const out = [];
  if (!def || !def.isPermanent) return out;
  let RS = null; try { RS = require('../engine2/sim/read/restriction'); } catch (_) { return out; }
  let have = []; try { have = (RS.rdr(def).locks || []).map(l => l.kind); } catch (_) { have = []; }
  for (const r of def.statics || []) { const a = r && (r.a || r); if (!a) continue;
    for (const e of a.effects || []) { if (!e || e.op !== 'restriction') continue;
      let rd = null; try { rd = RS.of(e, a, 'static'); } catch (_) { rd = null; }
      if (!rd || rd.form !== 'cast_ban') continue;
      const ks = RS.locksIn(a.text || '').map(l => l.kind);
      if (!ks.length || !ks.every(k => have.includes(k))) out.push({ part: 'words:restriction', reason: "a permanent's \"can't cast\" rule no table lock holds: " + String(a.text || '').slice(0, 90) });
    } }
  return out;
}
// D10 (DET3, D4b audit: Cascading Cataracts, Skull of Ramos): Game#sources leaves out, without a word, (a) a mana ability whose
// mana is no more than the mana it costs ("units.length <= input + inputPips.length": the net-zero filters, "{5}, {T}: Add five
// mana in any combination of colors"), and (b) every mana ability of a permanent but one: its options are alternatives for ONE
// tap (choose), so a no-{T} ability ("Sacrifice this artifact: Add {B}") beside a {T} one is never used once the permanent is
// tapped (and is merged into the tap when both make one mana). Both -> words:add_mana.
function sourceGaps(def) {
  const out = [];
  const mana = ((def && def.abilities) || []).filter(a => a && a.kind === 'mana' && (a.effects || []).some(e => e && e.op === 'add_mana'));
  if (!mana.length) return out;
  const { parseCost } = require('../engine2/sim/mana');
  for (const a of mana) {
    const c = a.cost || {}; if (!c.mana) continue;
    let mc = null; try { mc = parseCost(c.mana); } catch (_) { mc = null; }
    if (!mc || mc.x) continue;
    const input = (mc.generic || 0) + (mc.pips || []).length;
    if (!input) continue;
    let made = 0, fixed = true;
    for (const e of a.effects) { if (!e || e.op !== 'add_mana') continue; if (e.condition) { fixed = false; break; }
      if (e.n && e.n.kind !== 'fixed') { fixed = false; break; }
      const sy = String(e.mana || '').split(/,| or /)[0].match(/\{[WUBRGCS]\}/g);   // "{U}{B}": two; "{B}{B}, {B}{G}, or {G}{G}": the first choice
      made += sy && sy.length ? sy.length * (e.n && e.n.kind === 'fixed' && /^\{[WUBRGCS]\}$/.test(String(e.mana).trim()) ? +e.n.value || 1 : 1) : e.n ? +e.n.value || 0 : RMANA.count(e, a.text); }
    { const W = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }, wm = /\badd (two|three|four|five|six|seven|eight|nine|ten) mana\b/i.exec(String(a.text || '')); if (wm) made = Math.max(made, W[wm[1].toLowerCase()]); }
    // (P9c) a filter making as much as it costs is offered as an alternative (Game#sources `filter`): only less is dropped
    // (T235) Game#sources now offers a lossy filter too when its cost is mana with {T}, {Q} or nothing else: only other costs stay out
    const plainCost = !c.discard && !c.sacrifice && !c.life && !c.other && !c.remove_counter && !(c.tap && c.untap_symbol);
    // (T342) ...and one whose mana sets off its own "when you spend this mana" trigger (Sunken Palace: cards.js splitSpentRider files
    // the trigger with trigger.spentFrom = this ability's text) is activated before a payment by Game#spentRiderFirst, not left out
    const spentRider = ((def.triggers || []).some(r => r && r.a && r.a.trigger && r.a.trigger.spentFrom && r.a.trigger.spentFrom === a.text));
    if (fixed && made > 0 && made < input && !plainCost && !spentRider) out.push({ part: 'words:add_mana', reason: 'mana ability Game#sources drops (makes ' + made + ', costs ' + input + '): ' + a.text });
  }
  // (b): the no-{T} ability with no cost paid on use (Game#manaExtra: other / remove_counter, which keep it usable while tapped)
  const noTap = a => !(a.cost && a.cost.tap) && !/^\{T\}/.test(String(a.text || '')) && !(a.cost && (a.cost.other || a.cost.remove_counter)) && a.activation_limit !== 'once_each_turn';
  // (T157) ...but "Sacrifice this artifact: Add {R}" with nothing else to pay and only plain mana made (the Ramos artifacts) is its
  // own source beside the tap (Game#sources '<id>:sac'): one payment may tap it and then sacrifice it
  const sacOnly = a => { const c = a.cost || {}; return !!c.sacrifice && !c.sacrifice.types && !c.sacrifice.sub && !c.mana && !c.life && !c.discard && !c.untap_symbol && /^sacrifice this [a-z]+: add (?:\{[WUBRGC]\})+\.$/i.test(String(a.text || '').trim()) && a.effects.every(e => e && e.op === 'add_mana' && !e.condition); };
  // (T326) ...and a filter, "{1}: Add {R} or {W}" with only plain mana to pay and no more made than paid (Skyshroud Elf), is its own source
  // beside the tap too (Game#sources '<id>:flt'): one payment may tap it and feed that mana to the filter
  const fltOnly = a => { const c = a.cost || {}; if (!c.mana || c.sacrifice || c.life || c.discard || c.other || c.remove_counter || c.untap_symbol || c.tap) return false;
    const mc = parseCost(c.mana); if (!mc || mc.x || mc.life || !(mc.mv > 0)) return false;
    return /^(?:\{\d+\}|\{[WUBRGC]\})+: add \{[WUBRGC]\}(?: or \{[WUBRGC]\})*\.$/i.test(String(a.text || '').trim()) && mc.mv >= 1 && (a.effects || []).every(e => e && e.op === 'add_mana'); };
  if (def.isPermanent !== false && mana.some(a => a.cost && a.cost.tap) && mana.some(a => noTap(a) && !sacOnly(a) && !fltOnly(a)))
    out.push({ part: 'words:add_mana', reason: 'mana ability with no {T} beside a {T} one (Game#sources: one tap): ' + mana.find(a => noTap(a) && !sacOnly(a) && !fltOnly(a)).text });
  for (const u of sourceGapsB(def, mana, parseCost)) out.push(u);   // D10b
  return out;
}
// D10b (DET4, D4c audit: The Great Henge, Interplanar Beacon): Game#sources (a) makes a mana ability's mana and passes over
// every other effect but damage (its pain): "You gain 2 life", "draw a card" never happen; a modal of add_mana modes and the
// counter branch ("if it has a luck counter on it, instead add") are its own forms; (b) offers ONE of a permanent's mana
// abilities per tap (choose: unless every option is one plain mana, the highest net, then less life, then less input; a
// spend-restricted ability competes with the free ones): an ability that never wins that order on its own card is never used.
// Both -> words:add_mana. Asked only of def.manaAbilities (the records Game#sources reads; a spell's "Add" is its effect).
function sourceGapsB(def, mana, parseCost) {
  const out = [];
  const recs = def.manaAbilities ? new Set(def.manaAbilities.map(r => r && r.a).filter(Boolean)) : null, live = mana.filter(a => !recs || recs.has(a));
  let RBr = null; try { RBr = require('../engine2/sim/read/branch'); } catch (_) { RBr = null; }
  for (const a of live) for (const e of a.effects || []) {
    if (!e || !e.op || e.op === 'add_mana' || e.op === 'damage') continue;
    let rm = null; try { rm = RMANA.ability(a); } catch (_) { rm = null; }
    // read with the ability (a.rdMana): the spend restriction ("Spend this mana only …", "can't be spent to pay generic"), "you
    // don't lose this mana" (lasts), "If that mana is spent on a creature spell, it gains haste" (grant: Game#cast reads it),
    // and Nykthos' "Choose a color" (an add_mana read as colours 'choose': Game#sources builds perColour)
    if (e.op === 'restriction' && rm && (rm.only || rm.noGeneric || rm.lasts || e.restriction_kind === 'mana_persists')) continue;
    if ((e.op === 'branch' || e.op === 'restriction') && rm && rm.grant && rm.grant.branch === e) continue;   // (T23: Boseiju's restriction)
    if (e.op === 'restriction' && rm && rm.freeze && !e.condition && RMANA.FREEZE_SELF.test(String(e.text || '').trim())) continue;   // (T58: "This land doesn't untap during your next untap step": Game#manaTapped freezes it)
    if (e.op === 'reveal' && rm && rm.revealHand) continue;
    if (e.op === 'lose_life' && RMANA.painDamage && RMANA.painDamage(e, a)) continue;   // (T241: "This land deals 1 damage to you" filed as lose_life: Game#sources deals it as damage)   // (T76: Metalworker's reveal: Game#sources counts and reveals the cards)
    if (e.op === 'choose' && (a.effects || []).some(x => x && x.op === 'add_mana' && x.rd && x.rd.colours === 'choose')) continue;
    if (e.op === 'modal' && e.modes && (e.modes.options || []).length && e.modes.options.every(o => o.length === 1 && o[0].op === 'add_mana')) continue;
    if (e.op === 'branch' && e.condition && (e.sub || []).length && e.sub.every(x => x.op === 'add_mana') && RBr && RBr.flow(e.condition, 35)) continue;
    // (P9c) what Game#sources now plays: a condition on the mana it reads (rm.branches) and a rider it runs (rm.riders)
    if (rm && ((rm.riders || []).includes(e) || (rm.branches || []).some(b => b.e === e))) continue;
    out.push({ part: 'words:add_mana', reason: 'mana ability effect Game#sources passes over (' + e.op + '): ' + a.text }); break;
  }
  // (b) a static view of each option Game#sources builds: units, input, life; left out when the order can change in play
  const opt = a => { const c = a.cost || {}; if (!c.tap) return null;
    let mc = null; try { mc = c.mana ? parseCost(c.mana) : null; } catch (_) { return null; } if (mc && mc.x) return null;
    let units = 0, pain = 0;
    for (const e of a.effects || []) { if (!e) continue;
      if (e.condition || (e.n && e.n.kind !== 'fixed')) return null;
      if (e.op === 'lose_life' && RMANA.painDamage && RMANA.painDamage(e, a)) { pain += +e.n.value || 1; continue; }   // (T241)
      if (e.op === 'damage') { if (e.target && e.target.who === 'you' || /\bto you\b/i.test(e.text || a.text || '')) pain += (e.n && +e.n.value) || 1; continue; }
      if (e.op === 'modal' && e.modes && (e.modes.options || []).every(o => o.length === 1 && o[0].op === 'add_mana')) { units += 1; continue; }
      if (e.op !== 'add_mana') continue;
      const sy = String(e.mana || '').split(/,| or /)[0].match(/\{[WUBRGCS]\}/g);
      units += sy && sy.length ? sy.length * (e.n && /^\{[WUBRGCS]\}$/.test(String(e.mana).trim()) ? +e.n.value || 1 : 1) : e.n ? +e.n.value || 0 : RMANA.count(e, a.text); }
    { const W = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }, wm = /\badd (two|three|four|five|six|seven|eight|nine|ten) mana\b/i.exec(String(a.text || '')); if (wm) units = Math.max(units, W[wm[1].toLowerCase()]); }
    const input = mc ? (mc.generic || 0) + (mc.pips || []).length : 0;
    if (!units || units <= input) return null;   // D10 (a)'s
    let rm = null; try { rm = RMANA.ability(a); } catch (_) { rm = null; }
    return { a, units, input, life: (+c.life || 0) + pain, pain, simple: units === 1 && !input && !c.other && !c.remove_counter && !(+c.life),
      only: !!(rm && rm.only), steady: !c.sacrifice && !c.other && !c.remove_counter && !(+c.life) && !a.condition && !/\bActivate only\b/i.test(a.text || '') && a.activation_limit !== 'once_each_turn' };
  };
  const os = live.map(opt).filter(Boolean);
  if (os.length < 2) return out;
  const free = os.filter(o => !o.only);
  const beats = (b, o) => { const nb = b.units - b.input, no = o.units - o.input; return nb > no || (nb === no && (b.life < o.life || (b.life === o.life && b.input < o.input))); };
  const loses = o => { const all = free.includes(o) ? free : free.concat([o]); if (all.every(x => x.simple && x.life === x.pain)) return false;
    return free.some(b => b !== o && b.steady && (beats(b, o) || (!beats(o, b) && all.indexOf(b) < all.indexOf(o)))); };
  // (P9c) Game#sources now offers every mana ability of the permanent: the first by this order, the others as `alts` the
  // payment planner tries when the first does not pay (Game#planAlts). An ability is never picked only if Game#sources has no alts.
  const offersAlts = typeof require('../engine2/sim/game').Game.prototype.planAlts === 'function';
  if (!offersAlts) for (const o of os) if (loses(o)) { out.push({ part: 'words:add_mana', reason: 'mana ability Game#sources never picks (another {T} ability on the card nets as much): ' + o.a.text }); break; }
  return out;
}
// D1c (DET3, D4b audit: Sceptre of Eternal Glory): the same questions on a table WITH permanents (lands, creatures, an
// artifact on each seat): a condition or amount can be false / 0 on an empty board and null in play.
let _popG = null;
function popGame() {
  if (_popG) return _popG;
  const sim = require('../engine2/sim'), { Table } = require('../engine2/sim/table'), { tokenDef } = require('../engine2/sim/cards');
  const t = new Table([0, 1, 2].map(i => ({ deck: { unique: [], cards: [], defs: [] }, name: 'seat' + i, pilot: sim.makePilot({}) })), { rng: sim.mulberry32(1) });
  for (const x of t.games) { x.turn = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.quietSkips = true;
    for (const td of [{ name: 'Forest', types: 'Basic Land — Forest' }, { name: 'Forest', types: 'Basic Land — Forest' }, { name: 'Forest', types: 'Basic Land — Forest' }, { name: 'Island', types: 'Basic Land — Island' }, { name: 'Bear', types: 'Creature — Bear', pt: '2/2', colors: ['G'] }, { name: 'Soldier', types: 'Creature — Human Soldier', pt: '1/1', colors: ['W'] }, { name: 'Clue', types: 'Artifact — Clue' }]) try { x.createToken(tokenDef(td), { tapped: false }); } catch (_) { /* a token the stand-in cannot make */ }
    x.quietSkips = false; }
  t.active = t.games[0]; _popG = t.games[0];
  return _popG;
}
// T303 (Molten Slagheap, Dreadship Reef: "{1}, Remove X storage counters from this land: Add X mana …"): a mana ability whose cost
// Game#sources cannot pay records 'mana ability with an extra cost (unused)' only once the permanent is asked for mana in play, and
// the card pass never sees the ability used: the same tests here (Game#manaExtra on a stand-in; the cost shapes Game#sources leaves
// out), part words:add_mana.
function manaCostGaps(def) {
  const out = [];
  if (!def || !(def.manaAbilities || []).length) return out;
  const { parseCost } = require('../engine2/sim/mana'), RA = require('../engine2/sim/read/activated');
  for (const rec of def.manaAbilities) {
    if (!rec || !rec.a) continue;
    let cost = rec.a.cost || {};
    if (!cost.tap && /^\{T\}(?::|,)/.test(String(rec.a.text || '').trim())) cost = Object.assign({}, cost, { tap: true });
    let mc = null; try { mc = cost.mana ? parseCost(cost.mana) : null; } catch (_) { mc = null; }
    // (trip3, Game#sources xOne: "{X}, {T}, Sacrifice this artifact: Add X mana in any combination of colors", Wizard's Rockets, as X = 1;
    // played in scripts/sim-part-trip3-test.js)
    if (mc && mc.x && !mc.generic && !(mc.pips || []).length && /^\{x\}, \{t\}, sacrifice (?:this artifact|~): add x mana in any combination of colors\.?$/i.test(String(rec.a.text || '').trim())) mc = parseCost('{1}');
    let extra = null, varied = false;
    if (cost.other || cost.remove_counter) {
      let g = null; try { g = useGame(); } catch (_) { g = null; }
      if (!g) continue;
      const obj = { def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g, home: g };
      const sv = g.skip; g.skip = function () {};
      // (T319: a cost whose choice sets the amount, Game#manaVary: "Remove X storage counters …: Add X mana" is a source of its own)
      let vary = null; try { vary = g.manaVary(obj, cost, rec); } catch (_) { vary = null; }
      if (vary === null) { try { extra = g.manaExtra(obj, cost, rec); } catch (_) { extra = null; } } else { extra = true; varied = true; }
      g.skip = sv;
      if (extra === null || extra === undefined) { out.push({ part: 'words:add_mana', reason: 'mana ability with an extra cost (unused): ' + String(rec.a.text || '').slice(0, 80) }); continue; }
    }
    let once = false; try { once = !!RA.read(rec.a, def).t.onceTurn; } catch (_) { once = false; }
    const onceNoTap = !cost.tap && !cost.discard && !cost.sacrifice && !cost.life && !cost.other && !cost.remove_counter && mc && !mc.x && !mc.life && mc.mv > 0 && once;
    // (T326, Game#sources discardOne beside a {T} and a mana input: "{B}, {T}, Discard a card: Add {B}{B}{B}", Bog Witch; played in
    // scripts/sim-part-t326-test.js)
    const discardOne = cost.discard === 1 && !cost.life && !cost.sacrifice && !cost.other && !cost.remove_counter && !cost.untap_symbol && (!mc || (cost.tap && !mc.x && !mc.life && mc.mv > 0));
    const plain = mc && !mc.x && !mc.life && !cost.discard && !cost.sacrifice && !cost.life && !cost.other && !cost.remove_counter;
    const manaOnly = plain && !cost.tap && !cost.untap_symbol && mc.mv > 0 && !onceNoTap;
    const untapQ = plain && !cost.tap && cost.untap_symbol;
    // (T326 day D, Game#sources sacSelfIn: "{1}{R}, Sacrifice this enchantment: Add {R}{R}{R}{R}", Vessel of Volatility; played in
    // scripts/sim-part-t326-test.js)
    // (T326 batch E, Game#sources discardSac: "Discard a card, Sacrifice this creature: Add {B}{B}{B}", Overeager Apprentice; played in
    // scripts/sim-part-t326-test.js)
    const discardSac = cost.discard === 1 && !cost.tap && !mc && !cost.life && !cost.other && !cost.remove_counter && !cost.untap_symbol && !!cost.sacrifice && !(cost.sacrifice.types || cost.sacrifice.sub) && (/^(?:this|~)\b/i.test(cost.sacrifice.text || '') || /\bsacrifice (?:this|~)\b/i.test(rec.a.text || ''));
    const sacSelfIn = !!mc && !mc.x && !mc.life && mc.mv > 0 && !cost.tap && !cost.untap_symbol && !cost.discard && !cost.life && !cost.other && !cost.remove_counter && !!cost.sacrifice && (/^(?:this|~)\b/i.test(cost.sacrifice.text || '') || /\bsacrifice (?:this|~)\b/i.test(rec.a.text || ''));
    // (e2, Game#sources lifeIn: "{B}, Pay 1 life: Add one mana of any color", Blood Celebrant; played in scripts/sim-part-e2-test.js)
    const lifeIn = !!mc && !mc.x && !mc.life && mc.mv > 0 && !cost.tap && !cost.untap_symbol && !cost.discard && !cost.sacrifice && !cost.remove_counter && !cost.other && cost.life > 0;
    // (e2, Game#sources retIn: "{R}, Return this creature to its owner's hand: Add {C}{C}{R}", Grinning Ignus, manaExtra return_self;
    // played in scripts/sim-part-e2-test.js)
    const retIn = extra !== null && extra !== undefined && !!mc && !mc.x && !mc.life && mc.mv > 0 && !cost.tap && !cost.untap_symbol && !cost.discard && !cost.sacrifice && !cost.life && !cost.remove_counter && /^return (?:this|~)[a-z ]* to its owner's hand$/i.test(String(cost.other || '').trim());
    if ((cost.discard && !discardOne && !discardSac) || (cost.untap_symbol && !untapQ) || (mc && (mc.x || mc.life)) || (mc && mc.mv > 0 && !cost.tap && !onceNoTap && !manaOnly && !untapQ && !varied && !sacSelfIn && !lifeIn && !retIn)) out.push({ part: 'words:add_mana', reason: 'mana ability with an extra cost (unused): ' + String(rec.a.text || '').slice(0, 80) });
  }
  return out;
}
/** Run fn(game) on the empty and the populated table; true when it reads null or records a gap (Game#skip) on either. */
function nullOn(fn) {
  for (const mk of [useGame, popGame]) {
    let g; try { g = mk(); } catch (_) { continue; }
    const gs = g.table ? g.table.games : [g], saved = gs.map(x => x.skip); let skipped = false;
    for (const x of gs) x.skip = function () { skipped = true; };
    let r; try { r = fn(g); } catch (_) { r = 0; } finally { gs.forEach((x, i) => { x.skip = saved[i]; }); }
    if (r === null || r === undefined || (typeof r === 'number' && !Number.isFinite(r)) || skipped) return true;
  }
  return false;
}
// D16 (DET5, D4d audit: Animal Sanctuary "target Bird, Cat, Dog, Goat, Ox, or Snake" offered every creature): each targeted
// ability's targets are announced (effects.announce, as Game#_ability / cast do) on a populated three-seat table of its own (lands,
// a Bear, a Human Soldier, a Clue each); every permanent a handler picks must pass the target's own filter (F.matches on
// target.object; "you" / "an opponent" as the controller). A pick that fails is a target the engine chose outside the words:
// words:target. Filters F.matches cannot read (a 'filter: …' skip) are D1b's and left out here.
let _tgtG = null;
function tgtGame() {
  if (_tgtG) return _tgtG;
  const sim = require('../engine2/sim'), { Table } = require('../engine2/sim/table'), { tokenDef } = require('../engine2/sim/cards');
  const t = new Table([0, 1, 2].map(i => ({ deck: { unique: [], cards: [], defs: [] }, name: 'seat' + i, pilot: sim.makePilot({}) })), { rng: sim.mulberry32(1) });
  for (const x of t.games) { x.turn = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.quietSkips = true;
    for (const td of [{ name: 'Forest', types: 'Basic Land — Forest' }, { name: 'Island', types: 'Basic Land — Island' }, { name: 'Bear', types: 'Creature — Bear', pt: '2/2', colors: ['G'] }, { name: 'Soldier', types: 'Creature — Human Soldier', pt: '1/1', colors: ['W'] }, { name: 'Clue', types: 'Artifact — Clue' }]) try { x.createToken(tokenDef(td), { tapped: false }); } catch (_) { /* a token the stand-in cannot make */ }
    x.quietSkips = false; }
  t.active = t.games[0]; _tgtG = t.games[0];
  return _tgtG;
}
function targetGaps(def) {
  const out = [];
  if (!def || !(def.abilities || []).length) return out;
  // (an effect holding two targets of different kinds in one object, "Target creature you control fights target creature you
  // don't control", "Attach target Equipment you control to target creature": the object describes only the first: left out)
  const twoKinds = e => e.target.n_targets > 1 && ((String(e.text || '').match(/\btarget\b/gi) || []).length > 1 || (String(e.target.object.text || '').match(/\btarget\b/gi) || []).length > 0);
  const targeted = e => e && e.target && e.target.n_targets && e.target.object && !e.target.object.or_self && !e.target.object.all && !twoKinds(e);
  const anyT = effs => (effs || []).some(e => e && (targeted(e) || ['sub', 'then', 'else'].some(k => e[k] && anyT([].concat(e[k]))) || (e.modes && Array.isArray(e.modes.options) && e.modes.options.some(o => anyT([].concat(o))))));
  const abil = def.abilities.filter(a => a && (a.kind === 'activated' || a.kind === 'triggered' || (a.kind === 'static' && def.isPermanent === false)) && anyT(a.effects));
  if (!abil.length) return out;
  const F = require('../engine2/sim/filter'), E = require('../engine2/sim/effects');
  let g; try { g = tgtGame(); } catch (_) { return out; }
  const gs = g.table.games, saved = gs.map(x => [x.skip, x.note]), pilot0 = g.pilot;
  const seen = new Set();
  // the person's seat (g.isHuman: the handlers offer a list, live/human.js asks): a stand-in pilot records every list of
  // permanents a choose* call offers and takes the first ones; the AI seat: what it picked
  let offered = [];
  const human = new Proxy(pilot0, { get(t, k) { const v = t[k]; if (typeof k !== 'string' || !/^choose/.test(k) || typeof v !== 'function') return v;
    return function (...args) { const arr = args.find(x => Array.isArray(x) && x.some(o => o && o.def && o.zone === 'battlefield'));
      if (!arr) return v.apply(t, args); offered.push(arr.slice()); const n = args.find(x => typeof x === 'number') || 1;
      const bad = arr.filter(x => curTs.length && curTs.every(e => fails(e, x, curSrc)));   // a person who clicks the wrong one
      return bad.concat(arr.filter(x => !bad.includes(x))).slice(0, n); }; } });
  let curTs = [], curSrc = null;
  const fails = (e, x, src) => { if (!x || x.kind || !x.def || x.zone !== 'battlefield') return false;
    const f = e.target.object, h = x.home || g; let sk = false; for (const y of gs) y.skip = function () { sk = true; };
    if (f.controller === 'you' && h !== g) return true;
    if ((f.controller === 'opp' || f.controller === 'opponent') && h === g) return true;
    // (filter words about a controller, "that player controls", "you don't control", are read from one side or the other: a
    // pick that fits from either the source's or its own controller's side is not counted)
    const fm = Object.assign({}, f, { controller: null });
    // (T218: "defending player controls" with the data's controller 'opp' is a controller word too, checked above; there is no
    // combat at this check, so filter.js finds no defending player and every pick would fail: The Tarrasque)
    if ((f.controller === 'opp' || f.controller === 'opponent') && /\bdefending player controls\b/i.test(String(f.text || ''))) fm.text = String(f.text).replace(/\s*\bdefending player controls\b/i, '').trim() || null;
    let ok = true; try { ok = F.matches(h, fm, x, src) || (h !== g && F.matches(g, fm, x, src)); } catch (_) { ok = true; }
    return !ok && !sk; };
  const flag = (e, a, x, how) => { const k = (e.text || a.text || '') + '|' + x.def.name; if (seen.has(k)) return; seen.add(k);
    out.push({ part: 'words:target', reason: 'target ' + how + ' outside its filter: ' + x.def.name + ' for ' + JSON.stringify(e.target.object).slice(0, 120) }); };
  const each = (effs, fn) => { for (const e of effs || []) { if (!e) continue; if (targeted(e)) fn(e);
    for (const k of ['sub', 'then', 'else']) if (e[k]) each([].concat(e[k]), fn);   // (inside targetGaps)
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) each([].concat(o), fn); } };
  try {
    for (const x of gs) { x.note = function () {}; x.skip = function () {}; }
    for (const a of abil) {
      const src = { def, zone: def.isPermanent === false ? 'stack' : 'battlefield', id: -3, counters: {}, owner: g, controller: g, home: g };
      const mk = () => ({ src, abilityText: a.text || '', ability: a, activated: a.kind === 'activated', trigger: a.kind === 'triggered' });
      // the AI seat: the whole ability announced, each pick checked
      const ctx = mk();
      try { E.announce(g, a.effects, ctx); } catch (_) { /* D15's, not this one's */ }
      const ts = []; each(a.effects, e => ts.push(e));
      // (a handler may keep both picks of a two-target sentence under its first effect, "fights": a pick must fail EVERY targeted
      // effect of the ability; and an ability whose words say "target" more often than its data has targets is left out: the
      // handler picks the one the data dropped, "Attach target Equipment … to target creature")
      const words = (String(a.text || '').replace(/\([^)]*\)/g, '').match(/\btarget\b/gi) || []).length, have = ts.reduce((k, e) => k + (e.target.n_targets || 1), 0);
      if (words > have) continue;
      const failsAll = x => ts.every(e => fails(e, x, src));
      for (const [e, xs] of (ctx.picked || new Map())) if (targeted(e) && Array.isArray(xs)) for (const x of xs) if (failsAll(x)) flag(e, a, x, 'picked');
      // the person's seat: the whole ability announced; a permanent offered that fits NONE of its targeted effects' filters
      // (which list belongs to which effect is not known here)
      // the stand-in person takes a permanent outside every target filter when one is offered: kept as a pick -> the gap
      // (a list a later check filters is no fault)
      curTs = ts; curSrc = src;
      g.isHuman = true; g.pilot = human; offered = []; const hctx = mk();
      try { E.announce(g, a.effects, hctx); } catch (_) { /* D15's */ } finally { g.isHuman = false; g.pilot = pilot0; }
      for (const [e, xs] of (hctx.picked || new Map())) if (targeted(e) && Array.isArray(xs)) for (const x of xs) if (failsAll(x)) flag(e, a, x, 'taken');
    }
  } finally { gs.forEach((x, i) => { x.skip = saved[i][0]; x.note = saved[i][1]; }); g.isHuman = false; g.pilot = pilot0; }
  return out;
}
// D17 (DET5, D4d audit: Jarad, Golgari Lich Lord "Sacrifice a Swamp and a Forest"): a sacrifice cost's words name more
// permanents than read/activated.js's sacrifice requirements (a.cost.sacrifice: one permanent, unless rd.sacN / sac_distinct;
// each sac_* part of the cost words) -> Game#activate / activateFromGraveyard sacrifice fewer: words:cost. The words are the
// cost before ':' (the card's own name read as "this"); each piece of "Sacrifice A, B and C" counts its number word (a / an /
// another / one = 1, two = 2, …; "this …" = 1); a piece with no number (X, "any number of") leaves the ability out.
const SAC_NUM = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, this: 1 };
function sacCostGaps(def) {
  const out = [];
  const nm = String((def && def.name) || '').split(' // ')[0];
  for (const a of (def && def.abilities) || []) {
    if (!a || (a.kind !== 'activated' && a.kind !== 'mana') || !a.cost) continue;
    let head = String(a.text || '').split(/:\s/)[0].replace(/\([^)]*\)/g, '');
    if (nm) head = head.split(nm).join('this').split(nm.split(',')[0]).join('this');
    const m = /\bsacrifice ((?:(?!,\s*(?:pay|tap|untap|exile|discard|remove|return|put|mill|reveal|\{)).)+)/i.exec(head); if (!m) continue;
    const words = m[1].replace(/\s*(?:,|and)\s*(?=(?:pay|tap|untap|exile|discard|remove|return|put|mill|reveal)\b).*$/i, '').trim();
    let n = 0, ok = true;
    for (const p of words.split(/\s*,\s*(?:and\s+)?|\s+and\s+/)) { const w = (/^(\w+)\b/.exec(p.trim()) || [])[1]; const k = w && SAC_NUM[w.toLowerCase()]; if (k) n += k; else { ok = false; break; } }
    if (!ok || n < 2) continue;
    let rd; try { rd = RA.read(a, def); } catch (_) { continue; }
    if (!rd || rd.unread) continue;
    const parts = rd.parts || []; let req = 0;
    for (const p of parts) if (/^sac_/.test(p.k)) req += (p.k === 'sac_n' || p.k === 'sac_distinct') ? (p.n || 1) : p.k === 'sac_x' ? 99 : 1;
    if (a.cost.sacrifice && !rd.sacN && !parts.some(p => p.k === 'sac_distinct' || (p.k === 'sac_self' && !p.paidHere && rd.sacSelf))) req += 1;
    if (n > req) out.push({ part: 'words:cost', reason: 'sacrifice cost names ' + n + ', reads ' + req + ': sacrifice ' + words });
  }
  return out;
}
/** D15: the message of an exception fn(game) throws on the empty or the populated table (gaps it records are swallowed), else null. */
function throwsOn(fn) {
  for (const mk of [useGame, popGame]) {
    let g; try { g = mk(); } catch (_) { continue; }
    const gs = g.table ? g.table.games : [g], saved = gs.map(x => x.skip);
    for (const x of gs) x.skip = function () {};
    try { fn(g); } catch (e) { return String((e && e.message) || e).slice(0, 120); } finally { gs.forEach((x, i) => { x.skip = saved[i]; }); }
  }
  return null;
}
// D9 (DET3, D4b audit: Nissa, Ascended Animist; Aura Mutation; The Master of Lake-town; Mana Cannons; Sea Gate Colossus):
// every amount an effect asks filter.quantity at use (its n: variable / count, a cost reduction's count, an X/X token's
// "where X is …") is asked here, as D1 asks conditions: null (or a gap recorded) on the stand-in tables is null in play, the
// part words:quantity. The carried amounts ("that many") and the paid X are given a value, as play gives them one.
const Q_KINDS = new Set(['variable', 'count']);
// the ops whose handler takes its number from filter.quantity (effects.js / Game#costOf: 'draw amount: …', 'damage amount: …')
const Q_OPS = new Set(['draw', 'discard', 'mill', 'create_token', 'put_counter', 'remove_counter', 'monstrosity', 'add_mana', 'extra_turn', 'exile', 'damage', 'gain_life', 'lose_life', 'drain', 'cost_reduction', 'cost_increase']);
const RAM = require('../engine2/sim/read/amount');
// the part reader's own amount fields (its handler counts these itself, before or instead of filter.quantity)
// (T326 shield_of: the redirect half of a shield, effects.js damage returns before any amount is asked; Kor Chant row in sim-part-t326-test.js)
const Q_FORMS = new Set(['shield_of', 'hand', 'all_kind', 'double', 'excess', 'those_counters', 'move_to', 'looked', 'piles', 'pile', 'until', 'energy', 'half', 'set', 'becomes', 'any_amount', 'exchange']);   // (T163 all_kind: read/discard.js, every card of the kind in hand, effects.js discardNow counts the hand)   // (T212 exchange: read/gain_life.js, the exchange itself is the amount; effects.js sets ctx.amount to the life lost or gained, Mister Negative)   // (T6: any_amount, read/lose_life.js: the payer names it, effects.js lifeOp; Necrodominance)
const Q_OWN = ['diff', 'half', 'third', 'fromAmount', 'amount', 'which', 'dblKinds', 'by', 'die', 'upTo', 'until', 'pile', 'everyBasic', 'untilNonland', 'anyNumber', 'nX', 'untilMv', 'fewer', 'sacWay', 'pushLuck', 'chooseToxic', 'eachOppPick', 'hostCost', 'mtnRed'];   // (trip3 hostCost: read/add_mana.js, the enchanted permanent's mana cost is the amount, Elemental Resonance)   // (T326 pushLuck: read/exile.js "as many times as you choose, you may exile the top card", Dance with Calamity: effects.js exiles one at a time while the player chooses, never filter.quantity; rows in sim-part-t326-test.js)   // (T6 untilMv: read/exile.js, Tasha's Hideous Laughter; T39 fewer: read/put_counter.js, effects.js withCountersOf counts it; T187 sacWay: read/cost.js, Game#spellCost counts the picks of the sac_any line)   // (c5 mtnRed: read/draw.js, Baleful Stare: effects.js drawCount counts the revealed hand's Mountains and red cards itself, never filter.quantity; rows in sim-part-c5-test.js)
// (e2: 'third', Pox: read/discard.js and read/sacrifice_forced.js "a third of …, rounded up": effects.js counts it from the hand / the
// candidates, never filter.quantity; row in scripts/sim-part-e2-test.js)
// (T326 chooseToxic: read/draw.js, effects.js drawCount counts the chosen creature's Game#toxicTotal; Goliath Hatchery row in sim-part-t326-test.js;
// eachOppPick: effects.js drawToHand, one card per opponent, Manifold Insights row)
const Q_OP_FORMS = { exile: new Set(['library']) };   // exile counts with filter.quantity only from the top of a library
// T118 (WHO in an amount, 109.5 / 115.1): a count whose words count ONE player's things ("where X is the number of black
// permanents target opponent controls", Reap; "draw a card for each tapped creature target opponent controls", Borrowing
// 100,000 Arrows; "a hone counter for each creature target opponent controls", Sting) while the data counts every opponent's
// together and no target player is chosen for it (q.target: Jeska's Will, Rousing Refrain), or "that player / defending
// player / they" counted as the sum of all opponents (no per-player reading, read/amount.js parse): played silently wrong.
function whoAmountGap(e, a, q, rda) {
  let hk = null; try { hk = require('../engine2/sim/effects').handCountKey(e); } catch (_) { hk = null; }   // (the amounts effects.js makes a target of their own)
  if (hk === q) return null;
  if (q.of && /\btarget (?:player|opponent)\b/i.test(String(q.of.text || '')) && /^target_(?:player|opponent)$/.test((e.target && e.target.who) || '')) return null;   // the effect's own target player, counted by its words (Clone Legion: effects.js ctx.tpNow)
  // (T326 'chosenCards', "for each card in the chosen player's hand" (Nyxathid): the source's own chosen player, filter.js
  // quantity counts that one player's cards (no player chosen: 0); rows in sim-part-t326-test.js)
  if (q.target || rda.perPlayer || rda.t47 || ['tpHurt', 'tpPerms', 'pp', 'oppMax', 'players', 'turn', 'chosenCards'].includes(rda.count)) return null;
  // T326: damage "equal to the number of cards in that player's hand" read by its part (read/damage.js amount 'hand', handOf
  // 'pl': effects.js dmgAmount counts the hand of the player it is dealt to, Price of Knowledge), not the sum
  if (e.op === 'damage' && e.rd && e.rd.amount === 'hand' && e.rd.handOf === 'pl') return null;
  const own = String(e.text || '').trim();
  const t = (own || ((a.effects || []).filter(x => x && x.n).length === 1 ? String(a.text || '') : '')).toLowerCase().replace(/\([^)]*\)/g, '');
  const m = /\b(?:equal to|for each|where x is)\b([^.]*)/.exec(t); if (!m) return null;
  const ph = m[1];
  if (/^\s*(?:each )?(?:other )?(?:opponent|player)\b/.test(ph)) return null;   // "for each opponent, … that player controls": a loop over players, not a count (T326 Zevlor: "for each other opponent")
  if (/\btarget (?:opponent|player)(?:'s| controls?\b)|\bthe chosen player\b/.test(ph)) return 'amount counts a chosen player\'s, no player chosen: ' + m[0].trim();
  if (rda.whose === 'opp' && /\b(?:that player|that opponent|defending player)(?:'s| controls?\b)|\bthey control\b|\btheir (?:hand|graveyard|library)\b/.test(ph)) return 'amount counts one player\'s, read as every opponent\'s: ' + m[0].trim();
  return null;
}
// T139: a part form whose handler counts by itself for that op only (effects.js discard 'rest': the hand less the cards kept, rd.keep)
// (T139: an effect another reader does, e.rdBy, is never run by its own handler: effects.js runList skips it, as partsOne's T23;
// Truce's gain_life is the draw's rd.shortfall)
// (T326: a draw read as "put all cards revealed this way / the rest into your hand" (read/draw.js to_hand rest: Treasure Hunt)
// or "put an artifact card revealed this way into your hand" (oneOf: Glint Raker): effects.js takes every revealed card still in
// the library, or one of that type, never filter.quantity; rows in sim-part-t326-test.js)
// (T326 day B: "for each color pair, choose a card that's exactly those colors" (colorPairs: Niv-Mizzet Reborn): one per pair)
// (c5c34c damage 'shield': read/damage.js plays read/prevent_damage.js's redirection shield, whose amount is each damage event it
// replaces (prevent.js), never filter.quantity: Turn the Tables' "All combat damage that would be dealt to you this turn"; row in sim-part-c5-test.js)
// (c5c34c remove_counter 'dmg_ctr_instead': as many counters as each damage event it replaces, Game#dmgCtrInstead; Soul Echo row in sim-part-c5-test.js)
// (c5 put_counter 'another_kind': one more of each kind already there, the form's own count, effects.js anotherKind; Maulfist Revolutionary)
const Q_OP_OWN = { damage: new Set(['shield']), mill: new Set(['exiled']), discard: new Set(['rest']), gain_life: new Set(['exchange']), lose_life: new Set(['bid_life', 'bid_any', 'items_hide', 'items_fewest', 'part']), put_counter: new Set(['same_counters', 'enters_temp', 'another_kind']), remove_counter: new Set(['undo_put', 'dmg_ctr_instead']), create_token: new Set(['each_pay_make']), repeat_for_each: new Set(['tapped_namesakes']) };   // (e3 repeat_for_each 'tapped_namesakes': the target opponent's own tapped permanents, effects.js; Dichotomancy row in sim-part-trip3)   // (trip3 create_token 'each_pay_make': each player's own payment is the amount, Liege of the Hollows)   // (T326 mill 'exiled': every card exiled with the source, its count the data's words for them, Pinnacle Starcage)   // (T326 remove_counter 'undo_put': one per counter the distribute before it put, effects.js ctx.putEach; Bounty of the Hunt row in sim-part-t326)   // (T326 lose_life 'bid_any': the same, Pain's Reward rows in sim-part-t326)   // (T326 lose_life 'items_hide' / 'items_fewest': the hidden numbers and half life are the effect's own, Goblin Game rows in sim-part-t326)   // (T326 lose_life 'bid_life': "the high bid" is the bidding's own, effects.js lifeOp, never filter.quantity; Mages' Contest row in sim-part-t326)   // (T326 put_counter 'enters_temp': read/put_counter.js extraOf, n from the words, never filter.quantity; Game#entersExtras, rows in sim-part-t326 (Arlinn, Combine Guildmage))   // (T326 put_counter 'same_counters': effects.js copies the event's counter bundle or the source's own counters, never filter.quantity; rows in sim-part-put_counter)   // (gain_life 'exchange': effects.js lifeOp exchanges the two totals, 119.5)   // (c5, Blessed Wind: lose_life 'part' is the loss half of a gain_life 'set' / 'exchange' (read/lose_life.js); effects.js lifeOp returns at once for it, the set counts the difference, so its own amount is never asked)
function qtyGaps(def) {
  const out = [];
  if (!def || !(def.abilities || []).length) return out;
  const F = require('../engine2/sim/filter');
  let RT = null; try { RT = require('../engine2/sim/read/create_token'); } catch (_) { RT = null; }
  const ask = (q, a) => nullOn(g => { const obj = { def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g, home: g };
    // (T47: a count of the player the effect is about, read/amount.js ppFamily: in play the effect names that player, ctx.tpNow /
    // the event's; the probe gives it one, the controller)
    // (T194: also read/amount.js cmdMv "a commander they own": effects.js drawCount gives it each seat as tpNow)
    let pp = null; try { pp = RAM.read(q); } catch (_) { pp = null; }
    // (T251: an activated ability that sacrifices as its cost has the permanent it sacrificed in play, Game#activate ctx.sacrificed:
    // "the sacrificed creature's toughness" (Geralf, Visionary Stitcher; Ooze Garden); the probe gives it a stand-in, the source)
    const sacCost = a.kind === 'activated' && a.cost && a.cost.sacrifice ? { sacrificed: obj } : {};
    // (c5: an activated ability whose cost exiles "one or more … cards from your graveyard" has those cards in play, Game#activate
    // ctx.exiledWay: "twice the number of cards exiled this way" (Corpseweft; row in sim-part-c5-test.js); the probe gives it one)
    if (a.kind === 'activated' && /^[^:"]*\bexile one or more [a-z ]*cards from your graveyard\b[^:"]*:/i.test(String(a.text || ''))) sacCost.exiledWay = [obj];
    // (T326: an ability that says "you may pay one or more {E} / any amount of {E}" has paid it before its "{E} paid this way" is
    // counted (effects.js runList FLOW 39, pump payE: ctx.energyPaid); the probe gives it the payment)
    const ePaid = /\bpay (?:one or more|any amount of) \{e\}/i.test(String(a.text || '')) ? { energyPaid: 1 } : {};
    // (T326: an ability whose two target players exchange life totals has those players when it counts "the difference between those
    // players' life totals" (effects.js life_total exchange: ctx.exchanged, Profane Transfusion); the probe gives it the controller twice)
    if (/\btwo target players exchange life totals\b/i.test(String(a.text || ''))) ePaid.exchanged = [g, g];
    return F.quantity(g, q, Object.assign({ src: obj, x: 1, amount: 1, evt: { amount: 1, obj }, discarded: [], removedAll: [], died: [], activated: a.kind === 'activated', trigger: a.kind === 'triggered', abilityText: a.text || '' }, sacCost, ePaid, pp && pp.perPlayer && (pp.count === 'pp' || pp.what === 'cmdMv') ? { tpNow: { self: true } } : {}), null); });
  const seen = new Set();
  const hit = (q, a, what) => { const k = what + '|' + JSON.stringify(q); if (seen.has(k)) return; seen.add(k); if (ask(q, a)) out.push({ part: 'words:quantity', reason: what }); };
  // D15 (DET5, D4d audit: Hellhole Rats "that card's mana value", ctx.discarded an array read as a card): an amount whose
  // reader THROWS with the ctx records play gives (arrays for discarded / died / removedAll) is a gap the card pass and
  // --catalog never saw: words:<op> 'throws: …', whatever read/amount.js says of it
  // (only the records the steps before it in the same ability write, as effects.js does: a discard -> ctx.discarded, ...)
  const thr = (q, a, e, before) => { const k = 't|' + JSON.stringify(q) + '|' + before.join(','); if (seen.has(k)) return; seen.add(k);
    const recs = {}; for (const op of before) for (const f of (WAY_RECS[op] || [])) if (f !== 'sacrificed') recs[f] = [];
    const m = throwsOn(g => { const obj = { def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g, home: g };
      return F.quantity(g, q, Object.assign({ src: obj, x: 1, amount: 1, evt: { amount: 1, obj }, activated: a.kind === 'activated', trigger: a.kind === 'triggered', abilityText: a.text || '' }, recs), null); });
    if (m) out.push({ part: 'words:' + e.op, reason: 'throws: ' + e.op + ' amount ' + (q.formula || (q.of && q.of.text) || q.kind) + ' (' + m + ')' }); };
  for (const a of def.abilities) {
    if (!a || a.kind === 'replacement' || require('../engine2/sim/read/keyword').ownRecord(def, a)) continue;   // K6b: a keyword's own data copy
    const walk = (effs, ga) => { for (const e of effs || []) { if (!e || !e.op) continue;
      if (!e.rd) unreadBy(e, a, def);   // the part reader's fields, as castOptions stamps them at load
      const q = (e.rd && e.rd.n) || e.n;
      let rda = null; if (q && typeof q === 'object' && (Q_KINDS.has(q.kind) || (q.kind === 'x' && q.formula))) try { rda = RAM.read(q); } catch (_) { rda = null; }
      if (rda && q.kind === 'x' && !Q_KINDS.has(q.kind) && rda.what !== 'sum') rda = null;   // (T79: an X whose words are '<count> minus <count>' (Dark Suspicions) is asked like a variable)
      if (q && typeof q === 'object' && Q_KINDS.has(q.kind) && !q.unread) thr(q, a, e, ops.slice());   // D15
      ops.push(e.op);
      // (T6: a move's taking half, "move a counter of each kind not on ~ / one or more counters from …": the put_counter after it
      // read how many (read/put_counter.js move_to sets e.rdMove.amount on this one; effects.js moves them; no amount, no rdMove)
      const moveRead = e.op === 'remove_counter' && e.rd && e.rd.form === 'move' && e.rdMove && e.rdMove.amount;
      if (Q_OPS.has(e.op) && rda && !q.unread && e.rd && !e.rd.unread && !e.rdBy && !moveRead && !Q_OWN.some(k => e.rd[k] != null && e.rd[k] !== false) && !Q_FORMS.has(e.rd.form) && !(Q_OP_OWN[e.op] && Q_OP_OWN[e.op].has(e.rd.form)) && !(e.op === 'draw' && e.rd.form === 'to_hand' && (e.rd.rest === true || !!e.rd.oneOf || !!e.rd.colorPairs)) && !(e.op === 'exile' && e.rd.untilType && e.rd.untilType.count !== 'x') /* (T326 Invasion of Alara: an exile-until counts its own fixed number of hits, effects.js ut.count) */ && (!Q_OP_FORMS[e.op] || Q_OP_FORMS[e.op].has(e.rd.form))) { if (rda.unread) hit(q, a, e.op + ' amount: ' + (q.formula || (q.of && q.of.text) || q.kind));
        // a count's filter words that name no subtype (filter.matches records "filter: …" only once an object passes the rest)
        const ft = q.kind === 'count' && q.of && q.of.text; let t = null;
        if (ft && String(ft).toLowerCase() !== String(def.name).toLowerCase()) { try { t = q.of.rdq || F.interpretText(ft); } catch (_) { t = null; }
          let g0 = null; try { g0 = useGame(); } catch (_) { g0 = null; }
          if (g0 && t && t.words.length && rda.what === 'count' && (rda.count === 'permanents' || rda.count === 'cards') && !/\bthis way\b/i.test(ft) && t.words.some(w => !F.subWord(g0, w)) && !seen.has('f|' + ft)) { seen.add('f|' + ft); out.push({ part: 'words:quantity', reason: 'filter: ' + ft }); } } }
      if (e.op === 'pump' && !e.rdBy) for (const u of pumpQtyGaps(def, ga || a, e, seen)) out.push(u);   // T267
      if (Q_WORD_OPS.has(e.op) && e.rd && !e.rd.unread) for (const u of qWordGaps(def, a, e, seen)) out.push(u);   // T267
      if (rda && q.kind === 'count' && !q.unread && !(e.op === 'repeat_for_each' && e.rd && e.rd.form === 'tapped_namesakes')) { const w = whoAmountGap(e, a, q, rda); if (w && !seen.has('w|' + w)) { seen.add('w|' + w); out.push({ part: 'words:quantity', reason: w }); } }
      if (e.op === 'create_token' && e.token && /^x\/x$/i.test(String(e.token.pt || '')) && RT) { let rd = e.rd; if (!rd) try { rd = RT.read(e, a, def); } catch (_) { rd = null; }
        if (rd && !rd.unread && rd.pt && rd.pt.x === 'where' && rd.pt.what) hit(e.n && e.n.kind === 'variable' ? e.n : { kind: 'variable', formula: rd.pt.what }, a, 'token X/X: X not read: ' + rd.pt.what); }
      // T279: a granted ability's own steps (grant_ability sub: Tavern Brawler's upkeep trigger, Field-Tested Frying Pan's lifegain
      // trigger) are counted as that ability is when it runs (a triggered ability's ctx), not as the granting static's
      for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), k === 'sub' && e.op === 'grant_ability' && e.granted && e.granted.kind && e.granted.kind !== 'static' ? { kind: e.granted.kind, text: e.text || '' } : ga);
      if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), ga); } };
    const ops = [];
    walk(a.effects);
  }
  // T267: a characteristic-defining ability's power / toughness (read/set_pt.js def.rdCda): Game#_chars counts it with
  // { src, obj } and records 'set_pt: amount not read: …' when it reads null (Maraxus of Keld)
  const cd = def.rdCda;
  if (cd) for (const k of ['p', 't']) { const q = cd[k]; if (!q || typeof q !== 'object' || (k === 't' && q === cd.p)) continue;
    const key = 'cda|' + JSON.stringify(q); if (seen.has(key)) continue; seen.add(key);
    if (nullOn(g => { const obj = { def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g, home: g }; return F.quantity(g, q, { src: obj, obj }, null); })) out.push({ part: 'words:quantity', reason: 'set_pt: amount not read: ' + (q.formula || (q.of && q.of.text) || q.kind) }); }
  return out;
}
// T267 (Priest of the Haunted Edge "-X/-X …, where X is the number of snow lands you control"; Coat of Arms "+1/+1 for each
// other creature … that shares a creature type with it"): a pump's counted amount was never asked (pump is not a Q_OPS op and
// its rd.amount is a flag, not a field the reader counts itself). effects.js pump counts PUMP.of(e, abilityText).n || e.n with
// filter.quantity and records 'pump amount: …' on null; a permanent's static pump is counted by Game#_chars with { src: the
// creature, obj, staticSrc } and gives no bonus on null (Game#audit records 'static pump with a formula: …'); "+X/+Y" is read/pump.js twoValues. Asked here the same way, with every
// step record an earlier step could have written given a stand-in (a Bear), so only words no record can answer are flagged.
// T267 (Vastwood Animist "becomes an X/X … where X is the number of Allies you control"): a reader's amount kept as words
// ({ q: '…' }: read/change_type.js / set_pt's sp.pt, read/counter_spell.js mv.n) is counted by filter.quantity as a formula at
// use (layers.js basePT 'set_pt: amount not read: …'); asked here with the same stand-in records as a pump's.
const Q_WORD_OPS = new Set(['set_pt', 'change_type', 'counter_spell']);
function qWordGaps(def, a, e, seen) {
  const out = [], F = require('../engine2/sim/filter'), qs = [];
  const deep = (x, d) => { if (!x || typeof x !== 'object' || d > 6) return; if (typeof x.q === 'string') qs.push(x.q); for (const k of Object.keys(x)) deep(x[k], d + 1); };
  deep(e.rd, 0);
  for (const w of qs) { const key = 'qw|' + w; if (seen.has(key)) continue; seen.add(key);
    if (nullOn(g => F.quantity(g, { kind: 'variable', formula: w }, stepCtx(g, def, a), null))) out.push({ part: 'words:quantity', reason: e.op + ': amount not read: ' + String(w).slice(0, 90) }); }
  return out;
}
// the context an ability's amount is counted in, with a stand-in (a Bear) for every record an earlier step or the cost writes
function stepCtx(g, def, a) {
  const { tokenDef } = require('../engine2/sim/cards'), src = { def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g, home: g };
  const bear = { def: tokenDef({ name: 'Bear', types: 'Creature — Bear', pt: '2/2', colors: ['G'] }), zone: 'battlefield', id: -2, counters: {}, owner: g, controller: g, home: g };
  // (T279: a cast trigger's event object is the spell cast, which Game#cast always gives obj.spentAs: Magmablood Archaic "for each
  // color of mana spent to cast that spell")
  // (T279: only a bounce read as "return any number of … you control" (read/bounce.js anyOwn) writes ctx.returnedWay)
  const anyOwn = (a.effects || []).some(e => e && e.op === 'bounce' && (() => { try { return !!(e.rd || require('../engine2/sim/read/bounce').read(e, a, def) || {}).anyOwn; } catch (_) { return false; } })());
  // (T279: a milled card is in its owner's graveyard, as effects.js mill leaves it: "for each creature card put into your graveyard
  // this way", Song of Blood)
  const gyBear = Object.assign({}, bear, { id: -4, zone: 'graveyard' });
  const castEv = a.kind === 'triggered' && a.trigger && /^cast/.test(String(a.trigger.event || ''));
  // (T325: an attack event carries the attacked player, Game emit('attack', { obj, opp }): Killmonger "+1/+0 for each artifact
  // defending player controls" counts that player's)
  const atkOpp = a.kind === 'triggered' && a.trigger && a.trigger.event === 'attack' && g.opps ? g.opps[0] : undefined;
  const evObj = castEv ? Object.assign({}, bear, { id: -3, zone: 'stack', spentAs: ['G'] }) : src;
  // (T279: a cost that chooses X as it is paid, "Exile X artifact cards from your graveyard" (Winter, Cursed Rider): Game#activate
  // sets ctx.xChosen, as for the other X costs)
  const xCost = a.kind === 'activated' && a.cost && /\b(?:exile X [^,]*\bfrom your graveyard|sacrifice X)\b/i.test(String(a.cost.other || ''));
  return { src, x: 1, xChosen: xCost || undefined, amount: 1, evt: { amount: 1, obj: evObj, opp: atkOpp }, activated: a.kind === 'activated', trigger: a.kind === 'triggered', abilityText: a.text || '',
    obj: bear, last: [bear], sacrificed: bear, sacrificedAll: [bear], died: [bear], discarded: [bear], milled: [gyBear], exiled: [bear], revealed: [bear], removedAll: [bear], picked: [bear],
    dice: [3], dieResult: 3, coin: { w: 1, lost: 0 }, removedCounters: 1, resolveCount: 1, tempted: 1, counteredN: 1, excessDealt: 1, itsPower: 2, amassed: 1,
    tappedWay: [bear], revealedWay: [bear], exiledWay: [bear], drawnWay: [bear], enteredWay: [bear], toHandWay: [bear], returnedWay: anyOwn ? [bear] : undefined, energyPaid: /\bpay any amount of \{E\}/i.test(a.text || '') ? 1 : undefined, toGyWay: [bear], putWay: [bear], handWay: [bear], manifestedWay: [bear],
    damaged: [bear], dealtTo: [bear], chosen: [bear], blinked: [bear], aimed: [bear], costTapped: [bear], wentToGy: [bear], returnedLand: bear, cardIt: bear, eachObj: bear, discovered: bear };
}
function pumpQtyGaps(def, a, e, seen) {
  const out = [], F = require('../engine2/sim/filter'), PUMP = require('../engine2/sim/read/pump'), { tokenDef } = require('../engine2/sim/cards');
  // (a keyword's spelled-out copy, "Rampage 2" / "Bushido 1": the keyword runs it from the rules, block-events.js)
  { const km = /^([a-z][a-z ]*?)(?: \d+)?$/i.exec(String(a.text || '').trim()); if (km && def.keywords && typeof def.keywords.has === 'function' && def.keywords.has(km[1].toLowerCase())) return out; }
  const stat = a.kind === 'static' && def.isPermanent !== false;   // (an instant's / sorcery's effects sit in 'static' abilities too: D1e)
  let rd = null; try { rd = stat && e.rd && e.rd.key === 'each' ? e.rd : PUMP.of(e, a.text); } catch (_) { rd = null; }
  if (!rd || rd.unread || rd.covered || rd.double || rd.switch || rd.colour || rd.crewBonus) return out;
  const q = rd.n || e.n;
  if (!rd.xs && !(rd.amount && q && typeof q === 'object')) return out;
  const key = 'pump|' + (rd.xs ? JSON.stringify([rd.xs, rd.ys]) : JSON.stringify(q)); if (seen.has(key)) return out; seen.add(key);
  const bad = nullOn(g => { const src = { def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g, home: g };
    let bd = null; try { bd = tokenDef({ name: 'Bear', types: 'Creature — Bear', pt: '2/2', colors: ['G'] }); } catch (_) { return 0; }
    const bear = { def: bd, zone: 'battlefield', id: -2, counters: {}, owner: g, controller: g, home: g };
    if (stat) return rd.xs ? PUMP.twoValues(g, rd, { src, obj: bear, staticSrc: src }, bear) : F.quantity(g, q, { src: bear, obj: bear, staticSrc: src }, null);   // as Game#_chars counts it
    const ctx = stepCtx(g, def, a);
    // T279 (read/pump.js perObj): effects.js pump counts it per creature, with that creature's defending player (ctx.tpNow),
    // its place in the order (ctx.chosenIdx) and the group (ctx.those): given here as play gives them
    if (rd.perObj) Object.assign(ctx, { those: [bear], chosenIdx: 0 }, rd.perObj === 'defender' && g.opps[0] ? { tpNow: { opp: g.opps[0] } } : {});
    // (T326 read/pump.js tpOfPrev, Dark Salvation "for each Zombie that player controls": effects.js run gives ctx.tpNow the player
    // the effect before it targeted)
    if (e.tpOfPrev && g.opps[0]) ctx.tpNow = { opp: g.opps[0] };
    return rd.xs ? PUMP.twoValues(g, rd, ctx, ctx.obj) : F.quantity(g, q, ctx, null); });
  if (bad) out.push({ part: 'words:quantity', reason: (stat ? 'static pump with a formula: ' : 'pump amount: ') + String(rd.xs ? (e.text || a.text || '') : (q.formula || (q.of && q.of.text) || q.kind)).slice(0, 90) });
  return out;
}
const ROPT = require('../engine2/sim/read/optional');   // P37: an optional effect ("you may", "up to N", "any number of") uses the part optional
/** The parts a card definition uses (see the header). T39: with its other face's (a transforming card's back face, 712) and
 *  its prepared spell's (722.3): both are played (Game#transform, Game#castPrepared) and coverage indexes them
 *  (engine2/sim/coverage.js index), so a part only they use (Super Nova's "as this transforms" replacement) keeps the card
 *  from verified like any other. */
function partsOf(def) {
  const out = partsOne(def);
  for (const d of [def && def.backDef, def && def.prepDef]) if (d && d !== def && d.abilities) for (const p of partsOne(d)) out.add(p);
  return out;
}
function partsOne(def) {
  const out = new Set();
  let cur = null;
  const walk = effs => { for (const e of effs || []) { if (!e || !e.op) continue; out.add(e.op); { const om = ROPT.of(e, cur, def); if (om) { out.add('optional'); if (om.unread) out.add('words:optional'); } } if (e.op === 'branch' && e.rdBy) continue; if (def && def.awakenN && require('../engine2/sim/cards').awakenClause(e)) continue; /* T326 (Boiling Earth): the awaken clause spelled out inside another ability's list is stripped by cards.js and run by the keyword's record (def.awakenDef, keyword:awaken) */ /* K5: a branch another reader does (read/damage.js dieExile: "if that creature would die this turn, exile it instead"); effects.js skips it */ if (!e.rdBy && unreadBy(e, cur, def)) out.add('words:' + e.op); /* T23: an effect another reader does (e.rdBy; effects.js runList skips it: Vigor's counters, read/prevent_damage.js) is not its own op's wording */ if (e.op === 'branch' && e.condition && e.condition.text && !RB.isRead(e.condition) && e.rdCond !== 'unless_pay_all') out.add('words:condition'); /* (e3e415 Goblin Flotilla: read/branch.js unless_pay_all, asked by effects.js runList) */ for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o)); } };
  // P39b: a keyword that runs from the rules replaces the card data's spelled-out copies of it (k7e.js level up striations,
  // sunburst): def.rdKwSwap maps the ability's index to the record that runs instead (null: dropped, the keyword covers it).
  const swap = (def && def.rdKwSwap) || null;
  const RKW = require('../engine2/sim/read/keyword');
  for (let a of (def && def.abilities) || []) {
    if (swap && swap.has(def.abilities.indexOf(a))) a = swap.get(def.abilities.indexOf(a));
    if (!a) continue;
    if (RKW.ownRecord(def, a)) continue;   // P40b: the data's spelled-out craft ability (never run: k7d.js runs the keyword's own; keyword:craft)
    if (a.kind === 'triggered') {
      if (RKW.isOutlastTrigger(a.text)) { out.add('keyword:outlast'); continue; }   // e3 (Herald of Anafenza): k7c.js runs it on the keyword's outlast event, not the data's (sim-part-trip3-test.js)
      out.add('trigger:' + ((a.trigger && a.trigger.event) || 'unknown'));
      // A trigger whose head its event's reader leaves unread is never verified by "trigger:<event>": the part words:trigger:<event>
      // (P12 etb, P29 cast_spell, P31 upkeep / draw_step / begin_combat / end_step; one reader per event, read/trigger_<event>.js).
      const ev = a.trigger && a.trigger.event;
      if (ev && TRIGGER_READERS.includes(ev) && require('../engine2/sim/read/trigger_' + ev).read({ a }, def).unread) out.add('words:trigger:' + ev);
    }
    else if (a.kind === 'activated') {
      out.add('activated');
      // P11: an ability whose cost or timing words read/activated.js leaves unread, or whose "Activate only if …" condition the
      // condition reader does not read, is never verified by "activated".
      // (e2: a choice of cost, "Pay {3} or remove a counter", is one ability per cost in def.activated (cards.js orCost): each read)
      const split = (def.activated || []).filter(r => r && r.a && r.a.orCost && r.a.text === a.text).map(r => r.a);
      const rd = RA.read(a, def);
      if (split.length === 2 ? split.some(x => { const r = RA.read(x, def); return r && r.unread; }) : rd && rd.unread) out.add('words:activated');
      if (rd && rd.t.conds.some(c => !RB.isRead({ text: 'Activate only ' + c }))) out.add('words:condition');
    }
    else if (a.kind === 'replacement') {
      out.add('replacement');
      // P22: a replacement ability is not an effect; one read/replacement.js leaves unread is never verified by "replacement".
      let rr = null; try { rr = require('../engine2/sim/read/replacement').read({ a }, def); } catch (_) { rr = null; }
      if (rr && rr.unread) out.add('words:replacement');
    }
    else if (a.kind === 'mana' && a.cost && RA.read(a, def).unread) out.add('words:activated');   // a mana ability's cost words
    // P9: a mana ability whose "Spend this mana only …" restriction read/add_mana.js leaves unread, in whole or for
    // ability costs (Rosheen Meanderer), is never verified by "add_mana": the game skips that source or lets it pay too little.
    if ((a.effects || []).some(e => e && e.op === 'add_mana')) { let rm = null; try { rm = RMANA.ability(a); } catch (_) { rm = null; } if (rm && rm.only && (rm.only.unread || rm.only.unreadAbility)) out.add('words:add_mana'); }
    const before = out.size;
    cur = a; walk(a.effects);
    if (out.size === before && !(a.effects || []).length && a.kind !== 'triggered' && a.kind !== 'activated' && a.kind !== 'replacement' && !(a.kind === 'static' && require('../engine2/sim/read/restriction').selfStaticRead(a.text, def))) out.add('words:' + (a.kind || 'ability'));
  }
  for (const r of (def && def.restrictions) || []) {
    out.add('restriction:' + ((r && r.kind) || 'other'));
    // P44: a card-level restriction whose words read/restriction.js cardRead leaves unread is never verified by "restriction:<kind>".
    let cr = null; try { cr = require('../engine2/sim/read/restriction').cardRead(r, def); } catch (_) { cr = null; }
    if (cr && cr.unread) out.add('words:restriction:' + ((r && r.kind) || 'other'));
  }
  // P48: the choices a permanent makes as it enters (read/choose.js def.rdChoose; the data often folds that line into
  // another ability): the part choose, and words:choose when read/choose.js leaves one unread.
  { let RCH = null; try { RCH = require('../engine2/sim/read/choose'); } catch (_) { RCH = null; } if (RCH && def) for (const p of RCH.cardParts(def)) out.add(p); }
  if (def && (def.additional || []).length) out.add('cost:additional');
  if (def && (def.alternative || []).length) out.add('cost:alternative');
  // P32: a cost line is not an effect; an additional or alternative cost line read/cost.js leaves unread is never verified
  // by "cost:additional" / "cost:alternative".
  { let RC = null; try { RC = require('../engine2/sim/read/cost'); } catch (_) { RC = null; }
    if (RC && RC.unreadAdditional(def)) out.add('words:cost:additional');
    if (RC && RC.unreadAlternative(def)) out.add('words:cost:alternative'); }
  // T4: a label word (207.2c / 207.2d: "Exterminate! — …", "Eminence — …"; read/ability_word.js labelOf) has no rules of its own:
  // the part keyword:label word, words:keyword:label word when a line under it is not read (a condition, voting, no record)
  if (def && def.keywords && typeof def.keywords.keys === 'function') for (const k of def.keywords.keys()) {
    const lab = require('../engine2/sim/read/ability_word').labelOf(def, k);
    if (lab) { out.add('keyword:label word'); if (lab.unread) out.add('words:keyword:label word'); continue; }
    out.add('keyword:' + kwPart(k));
  }
  // P38: a printed keyword whose wording read/keyword.js leaves unread is never verified by "keyword:<name>".
  for (const [k] of RKW.unreadOf(def)) out.add('words:keyword:' + kwPart(k));
  // P53: an ability word (207.2c: threshold, delirium, raid, heroic, connive, …) whose lines read/ability_word.js finds a
  // condition, head or amount in that no reader reads is never verified by "keyword:<word>".
  for (const [k] of require('../engine2/sim/read/ability_word').unreadOf(def)) out.add('words:keyword:' + k);
  for (const u of useGaps(def)) out.add(u.part);   // D1: a gap the engine finds only in play
  for (const w of require('../engine2/sim/read/words_only').cardGaps(def)) out.add(w.part);
  // D5 (DET2, 11 Dec audit: Primevals' Glorious Rebirth): a legendary instant or sorcery may be cast only while its caster
  // controls a legendary creature or planeswalker (205.4e); Game#castable checks it (T3, 11 Dec): the
  // part rule:legendary_spell, listed in parts-verified.json.
  if (def && def.supertypes && typeof def.supertypes.has === 'function' && def.supertypes.has('legendary') && def.types && (def.types.has('instant') || def.types.has('sorcery'))) out.add('rule:legendary_spell');   // T3: Game#castable checks 205.4e now (scripts/sim-part-legendary_spell-test.js): a part like any other
  return out;
}
const verifiedParts = () => new Set(Object.keys(readJson(PARTS, {})));
/** Lower-case card names the reading check flags (blocking flags only). */
function readingFlagged() {
  const j = readJson(READING, null);
  return new Set(j && j.cards ? Object.keys(j.cards).map(n => n.toLowerCase()) : []);
}
/** T90: the gaps lib/playtest/card-pass.js kept under the card it was trying (`played`), or null. */
function playGapOf(played, name, def) {
  if (!played) return null;
  for (const n of [name, String(name).split(' // ')[0], def && def.name, def && def.frontName]) if (n && played.get(n) && played.get(n).size) return played.get(n);
  return null;
}
/** 'verified' | 'ran' for a clean card. */
function cleanState(def, vp, flagged, readingKnown) {
  const name = String(def.frontName || def.name).toLowerCase();
  if (!readingKnown || flagged.has(name) || flagged.has(String(def.name).toLowerCase())) return 'ran';
  for (const p of partsOf(def)) if (!vp.has(p)) return 'ran';
  return 'verified';
}

// ── one deck ────────────────────────────────────────────────────────────────────────────────────────────────────
let _quiet = false;
function quiet() { if (_quiet) return; _quiet = true; console.info = () => {}; console.warn = () => {}; }
function connect() {
  require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
  return require('mysql2/promise').createPool({ host: process.env.DB_HOST || '127.0.0.1', port: +process.env.DB_PORT || 3306, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME, connectionLimit: 3 });
}

/**
 * The order to start the decks in: the longest first, so the run does not end waiting on one long deck (two house decks
 * take twenty times as long as the others). A deck's length is what it took in the last run on this machine (`took`:
 * spec -> ms, kept in TIMES, outside the repo); a deck never timed goes before all of those, the account's decks first,
 * then the house decks by how many different cards they hold. The order changes nothing in a deck's result: each is
 * tried in a process of its own, and a wrong or missing time only costs time.
 */
function longestFirst(specs, sizeOf, took) {
  const t = took || {};
  const rank = s => (t[s] > 0 ? [0, t[s]] : s.startsWith('owner:') ? [2, 0] : [1, sizeOf(s) || 0]);
  return specs.map((s, i) => ({ s, i, r: rank(s) })).sort((a, b) => (b.r[0] - a.r[0]) || (b.r[1] - a.r[1]) || (a.i - b.i)).map(x => x.s);
}
const TIMES = path.join(path.dirname(OWNER_BASELINE), 'card-lock-times.json');
/** Keep what each deck took (for the next run's order). Never fails the run. */
function keepTimes(took) {
  try {
    const all = Object.assign({}, readJson(TIMES, {}), took);
    fs.mkdirSync(path.dirname(TIMES), { recursive: true });
    const tmp = TIMES + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(all)); fs.renameSync(tmp, TIMES);
  } catch (_) { /* the next run orders by size */ }
}
const houseSize = spec => { const d = readJson(path.join(HOUSE_DIR, spec + '.json'), null); return d && Array.isArray(d.cards) ? new Set(d.cards.map(c => c && c.name)).size : 0; };

/** A snapshot's card results: { hash, cards: { name: state }, problems: { name: [reasons] } }. */
function lockSnapshot(snap, deck, spar) {
  quiet();
  const DC = require('../lib/playtest/deck-check');
  const CP = require('../lib/playtest/card-pass');
  const sim = require('../engine2/sim');
  const st = DC.staticRecords(snap);
  let cp;
  try { cp = CP.cardPassRecords(snap, spar, { coverage: {} }); }
  catch (e) { cp = { records: new Map([[snap.commander || snap.name, new Set(['the engine stopped while trying this deck\'s cards: ' + String((e && e.message) || e).slice(0, 160)])]]) }; }
  const maps = [st, cp.records];
  if (cp.coverage) maps.push(DC.coverageRecords(snap, cp.coverage));
  const { problems } = DC.problemsOf(snap, maps);
  let prob = {}; for (const p of problems) prob[p.card] = p.reasons.slice().sort();
  prob = dropProven(prob, provenCards());
  const vp = verifiedParts(), flagged = readingFlagged(), readingKnown = fs.existsSync(READING);
  const cards = {}, playGaps = {};
  const byName = new Map(((sim.loadDeck(snap).unique) || []).filter(Boolean).map(d => [d.frontName || d.name, d]));
  for (const c of snap.cards || []) {
    if (c.row && /\bBasic\b/.test(c.row.type_line || '')) continue;
    const front = String(c.name).split(' // ')[0];
    const def = byName.get(c.name) || byName.get(front) || [...byName.values()].find(d => d.name === c.name || d.name === front);
    cards[c.name] = prob[c.name] ? 'problem' : (def ? cleanState(def, vp, flagged, readingKnown) : 'ran');
    // T90: a gap the engine recorded while the card pass tried this card, under a name problemsOf cannot place (its token's):
    // the card is not verified (a flag only: never a problem, so never a regression)
    if (cards[c.name] === 'verified' && playGapOf(cp.played, c.name, def)) { cards[c.name] = 'ran'; playGaps[c.name] = [...playGapOf(cp.played, c.name, def)].sort(); }
  }
  for (const n of Object.keys(prob)) if (!cards[n]) cards[n] = 'problem';
  return { hash: DC.listHash(deck), cards, problems: prob, playGaps };
}

async function childDeck(spec) {
  const db = connect();
  try {
    const { snapshotDeck } = require('../lib/sim-snapshot');
    let deck;
    if (spec.startsWith('owner:')) {
      const [, acct, id] = spec.split(':');
      deck = await require('../lib/playtest/decks').loadDeck(db, +acct, id);
      if (!deck) throw new Error('no such deck');
    } else deck = readJson(path.join(HOUSE_DIR, spec + '.json'));
    const snap = await snapshotDeck(db, { name: deck.name, commander: deck.commander, cards: deck.cards });
    quiet();
    const PD = require('../lib/playtest/decks');
    const spar = has('whole-pool') ? await PD.housePoolSnapshots(db, { all: true }) : await PD.lockSparring(db);   // pinned (decks.js LOCK_SPARRING): throws if one cannot be seated
    const r = lockSnapshot(snap, deck, spar);
    r.name = spec.startsWith('owner:') ? deck.name : spec;
    process.stdout.write('\n@@LOCK@@' + JSON.stringify(r) + '\n');
  } finally { await db.end(); }
}

// ── the catalogue count ─────────────────────────────────────────────────────────────────────────────────────────
async function catalog() {
  quiet();
  const db = connect();
  const { snapshotDeck } = require('../lib/sim-snapshot');
  const sim = require('../engine2/sim');
  const vp = verifiedParts(), flagged = readingFlagged(), readingKnown = fs.existsSync(READING);
  const [rows] = await db.query("SELECT name, edhrec_rank FROM scryfall_oracle_cards WHERE (legal_commander = 1 OR commander_legal = 1) AND type_line NOT LIKE 'Basic%' ORDER BY name");
  const rank = new Map(rows.map(r => [r.name, r.edhrec_rank || 99999]));
  let n = 0, allParts = 0, verified = 0, top = 0, topVerified = 0, noParts = 0;
  const TOP2 = +process.env.CATALOG_TOP2 || 0; let top2 = 0, top2Verified = 0;
  const blocking = new Map(), failedChunks = [], playFlag = []; let topPlayFlag = 0;
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400).map(r => ({ name: r.name, qty: 1 }));
    let deck, snap0;
    try { const snap = await snapshotDeck(db, { name: 'all', commander: chunk[0].name, cards: chunk }); snap0 = snap; deck = sim.loadDeck(Object.assign({}, snap, { cards: (snap.cards || []).filter(c => c.row && c.ir) })); }
    catch (e) { failedChunks.push(chunk.length); console.log(`CATALOGUE CHUNK FAILED: ${chunk[0].name}..${chunk[chunk.length - 1].name}: ${e && e.message}`); continue; }   // T51: never silent (a card that throws in loadDeck breaks every real deck holding it; tools/t51/chunks.js bisects to it)
    // T90 (--play): every card the static count calls verified is tried by the card pass (lock sparring); a gap recorded while
    // it is tried (its own name, or its token's: card-pass `played`) keeps it out of verified (a play gap)
    let playRecs = null;
    if (has('play')) {
      const want = new Set((deck.unique || []).filter(d => d && !d.noIR && ![...partsOf(d)].some(p => !vp.has(p)) && cleanState(d, vp, flagged, readingKnown) === 'verified').map(d => d.name));
      if (want.size) {
        try { if (!global.__spar) global.__spar = await require('../lib/playtest/decks').lockSparring(db); const cp = require('../lib/playtest/card-pass').cardPassRecords(Object.assign({}, snap0, { cards: (snap0.cards || []).filter(c => c.row && c.ir) }), global.__spar, { only: want }); playRecs = { records: cp.records, played: cp.played }; }
        catch (e) { console.log(`CATALOGUE PLAY FAILED: ${chunk[0].name}..: ${e && e.message}`); failedChunks.push(want.size); }
      }
    }
    const playGap = d => { if (!playRecs) return null; const DC = require('../lib/playtest/deck-check'); const own = [...(playRecs.records.get(d.name) || []), ...(playRecs.records.get(String(d.name).split(' // ')[0]) || [])].filter(r => !DC.BENIGN.test(r) && !DC.CAP.test(r)); const pl = playGapOf(playRecs.played, d.name, d); return own.length || (pl && pl.size) ? own.concat([...(pl || [])]) : null; };
    for (const d of deck.unique || []) {
      if (!d || d.noIR) continue;
      n++; const isTop = (rank.get(d.name) || 99999) <= 5000; if (isTop) top++;
      const isTop2 = TOP2 > 0 && (rank.get(d.name) || 99999) <= TOP2; if (isTop2) top2++;   // CATALOG_TOP2: a second, wider window (the tracker's top 20,000)
      const ps = partsOf(d); if (!ps.size) noParts++;
      const missing = [...ps].filter(p => !vp.has(p));
      if (process.env.CATALOG_LIST_FILE) { const st = !missing.length ? cleanState(d, vp, flagged, readingKnown) : null; if (missing.length || st !== 'verified') (global.__unver = global.__unver || []).push({ name: d.name, rank: rank.get(d.name) || 99999, missing, state: st }); }   // the cards not VERIFIED, by rank, for splitting the work
      if (!missing.length) { allParts++; if (cleanState(d, vp, flagged, readingKnown) === 'verified') { const pg = playGap(d); if (pg) { playFlag.push([d.name, rank.get(d.name) || 99999, pg]); if (isTop) topPlayFlag++; } else { verified++; if (isTop) topVerified++; if (isTop2) top2Verified++; } } }
      else if (missing.length === 1) blocking.set(missing[0], (blocking.get(missing[0]) || 0) + 1);
      else if (missing.length === 2 && process.env.CATALOG_PAIRS) { const k = missing.sort().join(' + '); (global.__pairs = global.__pairs || new Map()).set(k, (global.__pairs.get(k) || 0) + 1); }   // K5: pairs of missing parts (CATALOG_PAIRS=1)
    }
  }
  if (process.env.CATALOG_LIST_FILE) fs.writeFileSync(process.env.CATALOG_LIST_FILE, JSON.stringify((global.__unver || []).sort((a, b) => a.rank - b.rank), null, 1));
  await db.end();
  console.log(`${n} Commander-legal cards with card data; verified parts: ${vp.size ? [...vp].sort().join(', ') : 'none yet'}`);
  console.log(`every part verified: ${allParts} cards (${noParts} of them use no part at all: no abilities and no keywords)`);
  console.log(readingKnown ? `…and not flagged by the reading check = VERIFIED: ${verified} (${topVerified} of the ${top} most played)` : 'the reading check has not been run (engine2/fixtures/reading-flags.json is missing): no card counts as verified yet');
  if (readingKnown && TOP2 > 0) console.log(`VERIFIED in the top ${TOP2} by rank: ${top2Verified} of ${top2}`);
  if (has('play')) {
    console.log(`play gaps (--play): ${playFlag.length} cards every part of which is verified record a gap when the card pass tries them (${topPlayFlag} of the most played); not counted as verified`);
    for (const [nm, rk, rs] of playFlag.sort((a, b) => a[1] - b[1]).slice(0, +process.env.CATALOG_PLAY_LIST || 40)) console.log(`  play gap: ${nm} #${rk}: ${rs.join(' | ').slice(0, 200)}`);
    if (opt('play-json')) fs.writeFileSync(opt('play-json'), JSON.stringify(playFlag));
  }
  if (failedChunks.length) { console.log(`CATALOGUE INCOMPLETE: ${failedChunks.length} chunk(s), ${failedChunks.reduce((a, b) => a + b, 0)} cards not counted (see CATALOGUE CHUNK FAILED above)`); process.exitCode = 1; }
  if (global.__pairs) console.log('pairs of missing parts, by cards they would complete together: ' + [...global.__pairs].sort((a, b) => b[1] - a[1]).slice(0, +process.env.CATALOG_TOP || 15).map(([p, c]) => `${p} ${c}`).join(', '));
  console.log('parts that are the ONLY thing missing, by cards they would complete: ' + [...blocking].sort((a, b) => b[1] - a[1]).slice(0, +process.env.CATALOG_TOP || 15).map(([p, c]) => `${p} ${c}`).join(', '));
}

// ── compare, report ─────────────────────────────────────────────────────────────────────────────────────────────
function compare(base, now) {
  const reg = [], imp = [], changed = [];
  for (const [deck, r] of Object.entries(now)) {
    const b = base[deck];
    if (!b) continue;
    if (b.hash !== r.hash) { changed.push(deck); continue; }
    for (const card of Object.keys(r.problems)) if (!b.problems[card]) reg.push({ deck, card, reasons: r.problems[card] });
    for (const card of Object.keys(b.problems)) if (!r.problems[card]) imp.push({ deck, card });
  }
  return { reg, imp, changed };
}
const baselineOf = now => { const o = {}; for (const k of Object.keys(now).sort()) o[k] = { hash: now[k].hash, problems: now[k].problems }; return o; };

function runChildren(specs, jobs, extra) {
  return new Promise(resolve => {
    const out = {}, errs = [], took = {}; let next = 0, live = 0;
    const go = () => {
      if (next >= specs.length && !live) return resolve({ out, errs, took });
      while (live < jobs && next < specs.length) {
        const spec = specs[next++]; live++;
        const started = Date.now();
        execFile(process.execPath, [__filename, '--child', spec].concat(extra || []), { cwd: ROOT, maxBuffer: 64 << 20, env: process.env }, (err, stdout) => {
          live--; took[spec] = Date.now() - started;
          const m = /@@LOCK@@(.*)/.exec(stdout || '');
          if (m) { const r = JSON.parse(m[1]); out[spec.startsWith('owner:') ? 'owner:' + r.name : spec] = r; }
          else errs.push(`${spec}: ${String((err && err.message) || 'no result').slice(0, 200)}`);
          go();
        });
      }
    };
    go();
  });
}

async function main() {
  if (has('child')) return childDeck(opt('child'));
  if (has('catalog')) return catalog();
  const t0 = Date.now();
  let house = fs.readdirSync(HOUSE_DIR).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, '')).sort();
  // Left out of the lock (Will, 10 Dec): about 270 CPU-s each, which set its wall time (15 min of a ~18 min lock).
  // --decks naming one still runs it.
  if (!opt('decks')) house = house.filter(s => !LOCK_SKIP.includes(s));
  if (has('ready')) house = house.filter(s => READY.includes(s));
  if (opt('decks')) { const want = new Set(String(opt('decks')).split(',').map(s => s.trim())); house = house.filter(s => want.has(s)); }
  const specs = has('owner-only') ? [] : house.slice();
  const acct = opt('owner');
  if (acct) {
    const db = connect();
    const [rows] = await db.query('SELECT id FROM decks WHERE account_id = ?', [+acct]);
    await db.end();
    for (const r of rows) specs.push(`owner:${acct}:${r.id}`);
  }
  const jobs = Math.max(1, +opt('jobs', Math.max(2, Math.min(8, os.cpus().length - 2))));
  const { out, errs, took } = await runChildren(longestFirst(specs, houseSize, readJson(TIMES, {})), jobs, has('whole-pool') ? ['--whole-pool'] : []);
  if (!errs.length) keepTimes(took);
  if (has('timing')) for (const [s, ms] of Object.entries(took).sort((a, b) => b[1] - a[1])) console.log(`  timing: ${String(Math.round(ms / 100) / 10).padStart(6)} s  ${s.startsWith('owner:') ? 'owner deck ' + s.split(':')[2] : s}`);
  const houseNow = {}, ownerNow = {};
  for (const [k, r] of Object.entries(out)) (k.startsWith('owner:') ? ownerNow : houseNow)[k] = r;

  const report = (label, now, baseFile, partial) => {
    const base = readJson(baseFile, null);
    const total = { problem: 0, ran: 0, verified: 0 };
    for (const [deck, r] of Object.entries(now).sort()) {
      const c = { problem: 0, ran: 0, verified: 0 };
      for (const s of Object.values(r.cards)) c[s]++;
      for (const k of Object.keys(c)) total[k] += c[k];
      if (has('verbose') || Object.keys(now).length <= 24) console.log(`  ${c.problem ? 'open ' : 'clean'} ${deck}: ${c.verified} verified, ${c.ran} ran, ${c.problem} problem`);
    }
    const decksClean = Object.values(now).filter(r => !Object.keys(r.problems).length).length;
    console.log(`${label}: ${Object.keys(now).length} decks, ${decksClean} with no problem card; card slots: ${total.verified} verified, ${total.ran} ran only, ${total.problem} problem`);
    if (!base) { console.log(`  no baseline at ${baseFile}${has('update') ? ': writing it' : ' (run with --update to make one)'}`); if (has('update')) write(baseFile, baselineOf(now), {}, partial); return 0; }
    const { reg, imp, changed } = compare(base.decks || {}, now);
    for (const d of changed) console.log(`  list changed since the baseline (not compared): ${d}`);
    for (const x of imp) console.log(`  now clean: ${x.card} (${x.deck})`);
    for (const [deck, r] of Object.entries(now).sort()) for (const [card, rs] of Object.entries(r.playGaps || {})) console.log(`  play gap (not verified): ${card} (${deck}): ${rs.join(' | ').slice(0, 200)}`);
    for (const x of reg) console.log(`  REGRESSION: ${x.card} (${x.deck}): ${x.reasons.join(' | ').slice(0, 300)}`);
    if (has('update') && (!reg.length || has('force')) && (imp.length || changed.length || reg.length || Object.keys(now).some(k => !(base.decks || {})[k]))) write(baseFile, baselineOf(now), base.decks || {}, partial);
    return reg.length;
  };
  const write = (file, decks, old, partial) => {
    const merged = partial ? Object.assign({}, old, decks) : decks;
    const sorted = {}; for (const k of Object.keys(merged).sort()) sorted[k] = merged[k];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ note: 'Card lock baseline (scripts/playtest-card-lock.js). Per deck: the list hash and the cards the deck check has a problem with; every other card of the deck is clean and must stay clean.', decks: sorted }, null, 1) + '\n');
    console.log(`  baseline written: ${file}`);
  };
  let bad = 0;
  const partialHouse = has('ready') || !!opt('decks');
  if (Object.keys(houseNow).length) bad += report('house decks', houseNow, BASELINE, partialHouse);
  if (Object.keys(ownerNow).length) bad += report('owner decks', ownerNow, OWNER_BASELINE, false);
  for (const e of errs) console.log('  ERROR ' + e);
  if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify({ house: houseNow, owner: ownerNow }));
  console.log(`${bad || errs.length ? `CARD LOCK FAILED: ${bad} regression(s)${errs.length ? ', ' + errs.length + ' deck(s) did not run' : ''}` : 'CARD LOCK OK'} (${Math.round((Date.now() - t0) / 1000)} s, ${jobs} at a time)`);
  process.exit(bad || errs.length ? 1 : 0);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(2); });
module.exports = { useGaps, playGapOf, partsOf, compare, baselineOf, cleanState, provenCards, dropProven, longestFirst, LOCK_SKIP };
