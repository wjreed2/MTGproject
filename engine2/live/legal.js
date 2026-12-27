'use strict';
// engine2/live — what the person may do right now, why not, and how they pay.
//
// The person's seat is a real engine Game (human.js). This module reads it the way the rules do:
//   • `legalActions(g)`   every land drop, spell and activated ability they could start now, with its
//                          speed, its cost and the range of X — sorcery-speed ones only in their own
//                          main phase with an empty stack;
//   • `whyNot(g, …)`      the one-line reason a play the person asked for is refused;
//   • `payPlan(g, …)`      how to pay: what they tapped beforehand first, then sources chosen to keep the
//                          rest of their hand castable;
//   • `tapForMana(g, obj)` tap one source into the mana pool ahead of a payment.
//
// Nothing here changes the game except `tapForMana` and the payment helpers.

const RAA = require('../sim/read/any_activate');   // T158: "Any player may activate this ability"
const M = require('../sim/mana'); const { parseCost, cloneCost, planPayment, costsFor } = M;
const { keyOf } = require('./stream');
const F = require('../sim/filter');
const { creatureExileEffect, exileCreatureTargets, spellOnly } = require('../sim/effects');

const RA = require('../sim/read/activated');
const RC = require('../sim/read/cost');       // P32: cost lines read once   // P11: an ability's cost and timing (a.rd)
const RSX = require('../sim/read/restriction');   // "X can't be 0": xMinOf
/** Sorcery-speed ability ("Activate only as a sorcery", equip, level up, …): read in read/activated.js. */
const slowAbility = (rec, def) => !!rec.levelUp || RA.read(rec.a, def).t.sorcery;
const ALT_LISTED = ['flashback', 'evoke', 'dash', 'blitz', 'spectacle', 'surge', 'suspend', 'overload', 'cleave' /* T326: Game#castable mode 'cleave' */];

const costText = c => {
  if (!c) return '{0}';
  const parts = [];
  if (c.generic) parts.push('{' + c.generic + '}');
  for (const p of c.pips) parts.push(p.length === 2 && /^[WUBRG]{2}$/.test(p) ? '{' + p[0] + '/' + p[1] + '}' : '{' + p + '}');
  if (c.life) parts.push(c.life + ' life');
  return parts.join('') || '{0}';
};

/** Does the person hold priority with nothing in the way of a sorcery-speed play? */
function sorceryTiming(g) {
  const T = g.table;
  return !!T && T.active === g && (g.phase === 'main1' || g.phase === 'main2') && T.stack.length === 0 && !g.combat;
}
/** Instant speed for this spell: an instant, flash, or a permanent of theirs granting flash. */
function instantSpell(g, def, obj, how) {
  if (!def) return false;
  if (def.types.has('instant') || require('../sim/read/keyword').hasFlash(def)) return true;   // printed flash, read once (P38b)
  return !!(g.flashOk && g.flashOk(def, obj, false, how));                // the card's own, a permanent's, or a permission for this turn (Game#flashOk)
}

/** Run engine reads that might log "not modelled" without logging (the human seat collects them instead). */
function quietly(g, fn) {
  const was = g.quiet; g.quiet = (g.quiet || 0) + 1;
  try { return fn(); } finally { g.quiet = was; }
}

/** A spell that counters a spell (it is aimed at one on the stack as it is cast). */
const ABILITY_COUNTER = /activated or triggered ability|target (?:activated|triggered) ability/i;
const counterOps = def => (def.statics || []).flatMap(rec => ((rec.a && rec.a.effects) || []).filter(e => e.op === 'counter_spell' || (e.op === 'bounce' && spellOnly(e))));
/** What the spell does to the spell it is aimed at, for the prompt ("counter which spell?", "return which spell to its owner's hand?"). */
const spellAimVerb = def => counterOps(def).some(e => e.op === 'counter_spell') ? 'counter' : 'return';
const aimsAtAbility = e => (e.op === 'counter_spell' && e.rd ? !e.rd.spells && !!e.rd.abilities : ABILITY_COUNTER.test(String((e.target && e.target.object && e.target.object.text) || e.text || '')));   // (a counter: read/counter_spell.js)
/** The stack items a counterspell may be aimed at as it is cast: what any of its counter clauses' readings allow (read/counter_spell.js), spells or abilities. */
const counterAims = (def, T, g, obj) => { const es = [], walk = xs => { for (const e of xs || []) if (e) { if (e.op === 'counter_spell' && e.rd && e.rd.form === 'target') es.push(e); else if (e.op === 'branch') walk(e.sub); } }; for (const rec of def.statics || []) walk(rec.a && rec.a.effects); /* (a counter in a branch: Long River's Pull's gift) */ return es.length ? T.stack.filter(it => it.obj !== obj && ((it.kind === 'spell' && it.obj && it.obj.zone === 'stack') || (it.kind === 'ability' && it.src && !it.manaAbility)) && es.some(e => require('../sim/effects').csFits(e.rd, it, g))) : null; };
const countersSpell = def => counterOps(def).some(e => !aimsAtAbility(e));
/** Stifle: "counter target activated or triggered ability" (aimed at an ability on the stack as it is cast). */
const countersAbility = def => { const es = counterOps(def); return es.length > 0 && es.every(aimsAtAbility); };
/** The abilities on the stack an ability-counter may aim at: any player's, mana abilities never use the stack. */
const stackAbilities = (T, obj) => T.stack.filter(it => it.kind === 'ability' && it.src && it.src.def && !it.manaAbility && it.src !== obj);

// ── targets ─────────────────────────────────────────────────────────────────
// A spell with a required target can't be cast without a legal one (rule 601.2c). The ops whose single
// target is a permanent on the battlefield; "any target" damage can always aim at a player.
const TARGET_OPS = new Set(['destroy', 'exile', 'bounce', 'tuck', 'tap', 'untap', 'gain_control', 'pump', 'grant_keyword', 'put_counter', 'remove_counter', 'damage', 'fight']);
/** The effects of a spell that each need one permanent target to be cast at all. */
function requiredTargets(def) {
  const out = [];
  if (!def || def.isPermanent) return out;                                  // an Aura's host is chosen another way
  for (const rec of def.statics || []) for (const [i, e] of ((rec.a && rec.a.effects) || []).entries()) {
    if (!TARGET_OPS.has(e.op) || !e.target || e.target.up_to) continue;
    // its own words; else the ability's (one effect), or the first sentence for the first effect (Enduring Victory)
    const f = e.target.object, text = String(e.text || (rec.a && rec.a.effects && rec.a.effects.length === 1 ? rec.a.text : i === 0 ? (/^[^.]*\./.exec(String((rec.a && rec.a.text) || '')) || [''])[0] : '') || '');
    if (e.n?.kind === 'x' && e === creatureExileEffect(def)) continue; // X can be zero, and castable caps positive X at the legal target count.
    if (!f || f.all || f.or_self || (f.zone && f.zone !== 'battlefield') || (e.zone_from && e.zone_from !== 'battlefield')) continue;
    if (!/\btarget\b/i.test(text) || /\bup to\b|\bany (number|target)\b|\bor player\b|\bplayer or\b/i.test(text)) continue;
    out.push(e);
  }
  return out;
}
/**
 * Could this permanent be the target of a spell the person casts (or of an ability of `src`)? Hexproof only stops opponents;
 * protection from a quality stops every spell and ability source with it, the person's own too (702.16b, T116). A
 * protection whose quality is not known keeps the old rule (no opponent's).
 */
function targetable(g, o, src) {
  if (!o || o.zone !== 'battlefield') return false;
  const h = o.home || g, TB = require('../sim/table');
  if (h.hasKw(o, 'shroud')) return false;
  if (src && src.def && TB.protectedFrom(h, o, src)) return false;
  return h === g || !((h.hasKw(o, 'hexproof') && !(g.table && g.table.hexOk(g, o))) || (h.hasKw(o, 'protection') && !(src && src.def && TB.protTexts(h, o).length)));   // P54k: Table#hexOk (Nowhere to Run)
}
/** The reason `def` can't be cast now for want of a legal target, or null. */
/** The lands of yours a land Aura may enchant ("Enchant Forest" needs a Forest). */
function landHosts(g, def) {
  const k = def.enchantLand;
  return g.bf.filter(o => g.isLandObj(o) && (k === 'land' || (k === 'basic land' ? o.def.supertypes.has('basic') : o.def.subLc.includes(k))) && !g.hasKw(o, 'shroud'));
}
function noTargetReason(g, def, obj) {
  if (def && g.table && countersAbility(def) && !stackAbilities(g.table, obj).length) return `${def.name}: there is no ability on the stack to counter`;
  if (def && g.table && countersSpell(def) && !g.table.stack.some(it => it.kind === 'spell' && it.obj && it.obj.zone === 'stack' && it.obj !== obj)) return `${def.name}: there is no spell on the stack to ${spellAimVerb(def)}`;
  // An instant or sorcery aimed at a spell (Misdirection, Redirect, copy target instant or sorcery spell): only with one on the stack.
  if (def && g.table && (def.types.has('instant') || def.types.has('sorcery')) && /\btarget (?:[a-z]+ (?:or [a-z]+ )?)?spell\b(?! or ability)/i.test(def.text || '')
    && !g.table.stack.some(it => it.kind === 'spell' && it.obj && it.obj.zone === 'stack' && it.obj !== obj)) return `${def.name}: there is no spell on the stack to target`;
  // T119: "change the target of target spell [or ability] [with a single target]" (read/choose.js form 'retarget'): an instant or
  // sorcery needs for "with a single target" a stack item of that kind with exactly one target (115.7a, 601.2c).
  if (def && g.table && (def.types.has('instant') || def.types.has('sorcery'))) {
    const rs = []; const walk = xs => { for (const e of xs || []) if (e) { if (e.rd && e.rd.form === 'retarget' && e.rd.single) rs.push(e.rd); if (e.sub) walk(e.sub); } };
    for (const rec of def.statics || []) walk(rec.a && rec.a.effects);
    const { targetCount } = require('../sim/effects');
    if (rs.length && !rs.some(rd => g.table.stack.some(it => it.obj !== obj && ((it.kind === 'spell' && it.obj && it.obj.zone === 'stack') || (rd.kind === 'spell or ability' && it.kind === 'ability' && it.src && !it.manaAbility))
      && (rd.kind !== 'instant or sorcery spell' || (it.obj.def.types.has('instant') || it.obj.def.types.has('sorcery'))) && targetCount(it) === 1)))
      return `${def.name}: there is no ${rs[0].kind} with a single target on the stack`;
  }
  // An Aura for a land (Utopia Sprawl: "Enchant Forest"): only with such a land of yours to put it on.
  if (def && def.isAura && def.enchantLand && !landHosts(g, def).length) return `${def.name}: you control no ${def.enchantLand === 'land' ? 'land' : def.enchantLand === 'basic land' ? 'basic land' : def.enchantLand[0].toUpperCase() + def.enchantLand.slice(1)} to enchant`;
  // P38c: any Aura spell targets what it will enchant (303.4a): with no legal object, it can't be cast (rdKw.enchant)
  if (def && def.isAura && !def.bestowed && def.keywords && def.keywords.has('enchant')) {
    const en = require('../sim/read/keyword').enchantOf(def);
    if (!en) return `${def.name}: its enchant line is not read yet`;
    if (en.player) { if (en.opp && g.table && !g.targetableOpps().length) return `${def.name}: there is no opponent it can enchant`; }
    else if (!g.enchantHosts(obj && obj.def === def ? obj : { def, home: g, zone: (obj && obj.zone) || 'hand' }).length) /* K2: a disturb back face's hosts are the Aura face's, not the front creature's */ return `${def.name}: there is nothing it can enchant (${String(en.param || '').toLowerCase()})`;
  }
  const need = requiredTargets(def);
  if (!need.length || !g.table) return null;
  if (need.includes(creatureExileEffect(def))) {
    return exileCreatureTargets(g, obj || { def, home: g }, true).length ? null : `${def.name}: there is no legal creature to exile`;
  }
  const all = g.bf.concat(g.foreignBf());
  for (const e of need) {
    const f = e.target.object, theirs = f.controller === 'opp' || /\b(an opponent controls|you don'?t control)\b/i.test(String(e.text || '')), mine = f.controller === 'you';
    const pool = theirs ? g.foreignBf() : mine ? g.bf : all;
    const any = Object.assign({}, f, { controller: null });
    const ok = pool.some(o => targetable(g, o, obj) && quietly(g, () => { try { return F.matches(g, any, o, obj); } catch (_) { return false; } }));
    if (!ok) return `${def.name}: there is no legal target for it (${String(e.text || e.op).replace(/\.$/, '').slice(0, 60)})`;
  }
  return null;
}

/** Bestow (an Aura spell for the bestow cost) and prototype (the smaller cost and size), beside the ordinary cast. */
function formModes(o, add) {
  if (o.def.bestowDef) add(o, 'bestow', { def: o.def.bestowDef });
  if (o.def.protoDef) add(o, 'prototype', { def: o.def.protoDef });
  // c5c34c: more than meets the eye (702.162a): converted, its back face up, for that cost (Game#castable 'mtmte' refuses an unread one)
  if (o.def.backDef && o.def.layout === 'transform' && o.def.keywords && o.def.keywords.has('more than meets the eye')) add(o, 'mtmte', { def: o.def.backDef });
  // Fuse: both halves from the hand as one spell (702.102). Awaken: for the awaken cost, with a land target (702.113).
  if (o.def.fuseDef && o.zone === 'hand') add(o, 'fuse', { def: o.def.fuseDef });
  if (o.def.awakenDef && o.zone === 'hand') add(o, 'awaken', { def: o.def.awakenDef });
}
/** Every way to start casting a spell the person has: [{ obj, mode, def }]. */
function castCandidates(g) {
  const out = [], seen = new Set();
  const add = (obj, mode, extra) => { const k = (obj.home && obj.home !== g ? (obj.home.name || '?') + '/' : '') + obj.id + ':' + mode;   // (T183: another player's card: ids are per seat)
  if (seen.has(k)) return; seen.add(k); out.push(Object.assign({ obj, mode, def: mode === 'back' ? obj.def.backDef : obj.def }, extra || {})); };
  for (const o of g.you.hand) {
    if (!o.def.isLand) add(o, 'hand');
    const back = o.def.backDef;
    if (back && !back.isLand && (o.def.layout === 'modal_dfc' || o.def.layout === 'split' || o.def.layout === 'adventure') && !back.keywords.has('aftermath')) add(o, 'back');
    for (const a of o.def.alternative || []) if (ALT_LISTED.includes(a.name) && a.name !== 'flashback') add(o, a.name);
    if (g.evokeGrant && g.evokeGrant(o)) add(o, 'evoke');   // T326 (Ashling, the Limitless): a granted evoke cost (Game#evokeGrant)
    if (o.def.keywords && o.def.keywords.has('web-slinging')) add(o, 'web-slinging');   // POOLA
    // "If you control a commander, you may cast this spell without paying its mana cost" (Deflecting Swat, Deadly Rollick)
    // (only "cast it without paying its mana cost" / "pay {0}": a cost paid instead, "sacrifice … rather than pay", is 'subst')
    if ((o.def.alternative || []).some(a => freeAlt(a) && freeConditionMet(g, o, a))) add(o, 'free');
    // "<sacrifice / exile / return / discard / pay life> rather than pay this spell's mana cost" (the Flares, Force of
    // Will, Daze, Snuff Out): only when that cost is read and can be paid now, never as a free cast.
    if (substOf(o.def) && quietly(g, () => substReady(g, o))) add(o, 'subst');
    // "If <condition>, you may pay {U} rather than pay this spell's mana cost" (the Traps): a mana cost, when the condition holds.
    if (altOf(o.def, 'alt') && altReady(g, o, altOf(o.def, 'alt'))) add(o, 'alt');
    // Emerge (sacrifice a creature, the emerge cost less its mana value) and warp (cast from hand for the warp cost).
    if (altOf(o.def, 'emerge') && g.bf.some(x => g.isCreature(x))) add(o, 'emerge');
    if (altOf(o.def, 'warp', g, o)) add(o, 'warp');
    if (altOf(o.def, 'offering') && offerCands(g, o).length) add(o, 'offering');   // c5 (702.48)
    // Morph / megamorph / disguise: face down for {3}, a nameless 2/2 (turned face up later for its cost).
    if (g.morphInfo && g.morphInfo(o.def)) add(o, 'facedown', { faceDown: true });
    // Foretell: exiled face down for {2} during your turn (a special action), cast on a later turn for the foretell cost.
    if ((o.def.alternative || []).some(a => a.name === 'foretell')) add(o, 'foretell_exile');
    // Plot (702.170a): pay the plot cost and exile it face up, as a sorcery (a special action); cast free on a later turn.
    if (o.def.plot) add(o, 'plot_exile');
    // Prowl: once a creature sharing a type with it dealt combat damage to a player this turn.
    if (g.prowlCost && quietly(g, () => g.prowlCost(o))) add(o, 'prowl');
    // Freerunning (702.173): once an Assassin or commander of yours dealt combat damage to a player this turn. Impending
    // (702.176): for the impending cost, entering with time counters, not a creature until the last is removed. (K7b)
    if (o.def.freerunning && g.freerunOk && g.freerunOk()) add(o, 'freerunning');
    if (o.def.impending) add(o, 'impending');
    if (g.grantedAlts && g.grantedAlts(o).length) add(o, 'granted');   // T37: an alternative cost a permanent of yours gives (Fist of Suns)
    if ((o.def.alternative || []).some(a => a.name === 'mutate')) add(o, 'mutate');   // K6b: mutate (702.140a)
    formModes(o, add);
  }
  for (const o of g.you.command) if (o.isCommander || o === g.commander) {
    add(o, 'command');
    if (o.def.freerunning && g.freerunOk && g.freerunOk()) add(o, 'freerunning');
    if (o.def.impending) add(o, 'impending');
    if (g.grantedAlts && g.grantedAlts(o).length) add(o, 'granted');   // T37: an alternative cost a permanent of yours gives (Fist of Suns)
    if ((o.def.alternative || []).some(a => a.name === 'mutate')) add(o, 'mutate');   // K6b
    // A modal double-faced commander: either face may be cast from the command zone (the tax is owed either way).
    const back = o.def.backDef;
    if (back && !back.isLand && o.def.layout === 'modal_dfc') add(o, 'command_back');
    formModes(o, add);
  }
  for (const o of g.you.graveyard) {
    if (g.hasFlashback ? g.hasFlashback(o) : (o.def.alternative || []).some(a => a.name === 'flashback')) add(o, 'flashback');
    if (o.def.keywords && o.def.keywords.has('beam me up')) add(o, 'beam me up');   // POOLA
    if ((o.def.alternative || []).some(a => a.name === 'escape') || g.escapeGrant(o)) add(o, 'escape');
    // Harmonize (702.180, K7b): from the graveyard for its harmonize cost, tapping up to one creature (asked as it is cast).
    if (g.hasHarmonize(o) && !o.def.isLand) add(o, 'harmonize');
    // Retrace (702.81a, K6): from the graveyard, discarding a land card as well (Game#cast asks which: chooseDiscard)
    if (g.gyKw(o, 'retrace') && !o.def.isLand) add(o, 'retrace');   // its own or granted (Game#gyKw)
    // Jump-start (702.133a): from the graveyard, discarding a card as well (its own or granted, T326 Filigree Racer)
    if (g.gyKw(o, 'jump-start') && !o.def.isLand && g.you.hand.length) add(o, 'jumpstart');
    if (!o.def.isLand && g.mayhemOk && g.mayhemOk(o)) add(o, 'mayhem');   // K6b: mayhem (702.191a), discarded this turn
    // Disturb: the back face, transformed, for the disturb cost.
    if (o.def.backDef && (o.def.alternative || []).some(a => a.name === 'disturb')) add(o, 'disturb', { def: o.def.backDef });
    if (!o.def.isLand && g.castSelfOk(o)) add(o, 'hand');   // T57: its condition too
    if (o.def.castSelfVia === 'warp' && altOf(o.def, 'warp', g, o)) add(o, 'warp');   // e2: "using its warp ability" (Timeline Culler)
    if (o.def.castSelfVia === 'mutate') add(o, 'mutate');   // T214: "using its mutate ability" (Brokkos)
    if (!o.def.isLand && o.def.castSelfExtra) add(o, 'gyextra');   // T108: "by <costs> in addition to paying its other costs"
    const back = o.def.backDef;
    if (back && back.keywords.has('aftermath')) add(o, 'back', { exileAfter: true });
  }
  if (g.syncExiledWith) g.syncExiledWith();
  for (const o of g.you.exile) {
    if (o.foretold) { add(o, 'foretell'); continue; }
    if (o.plotted) { add(o, 'plot'); continue; }
    if (o.def.isLand) continue;
    if (g.exilePlayable(o)) add(o, 'exile');   // (a warped card too: Game#exilePlayable, K4)
    if (o.onAdventure) add(o, 'hand');
    if (g.castSelfOk(o)) add(o, 'hand');
  }
  quietly(g, () => { for (const c of g.castFromOptions()) add(c.obj, c.info && c.info.mode === 'free' ? 'free' : c.info && c.info.mode === 'back' ? 'back' : c.info && c.info.mode === 'mutate' ? 'mutate' : 'hand', { mark: c.mark, permit: c, exileAfter: !!(c.info && c.info.exileAfter) }); });   // (T183: the permission's "exile it instead" reaches the person's cast: driver a.exileAfter)
  return out;
}

/** The name of one face ("Sink into Stupor", not "Sink into Stupor // Soporific Springs"). */
const faceName = d => String((d && d.name) || '').split(' // ')[0];
const ALT_LIVE = ['emerge', 'warp', 'alt', 'offering'];
/** Live cast modes the driver pays itself (beside ALT_LIVE): 'subst', a cost paid instead of the mana cost. */
const MODE_WORD = { offering: 'offering', mtmte: 'converted (more than meets the eye)', plot: 'plotted, without paying its mana cost', plot_exile: 'plot', emerge: 'emerge', warp: 'warp', alt: 'alternative cost', subst: 'its other cost', facedown: 'face down', foretell: 'foretold', prowl: 'prowl', mayhem: 'mayhem', mutate: 'mutate', madness: 'madness', flashback: 'flashback', escape: 'escape', evoke: 'evoke', dash: 'dash', blitz: 'blitz', spectacle: 'spectacle', surge: 'surge', 'web-slinging': 'web-slinging: return a tapped creature you control', 'beam me up': 'beam me up, from your graveyard: return a creature you control', suspend: 'suspend', cleave: 'cleave (the words in square brackets removed)', overload: 'overload', bestow: 'bestow: an Aura', prototype: 'prototype', disturb: 'disturb, from your graveyard', fuse: 'fused: both halves', awaken: 'awaken', harmonize: 'harmonize, from your graveyard', retrace: 'retrace, from your graveyard discarding a land card', jumpstart: 'jump-start, from your graveyard discarding a card', gyextra: 'from your graveyard, paying its extra costs', freerunning: 'freerunning', impending: 'impending: not a creature until its time counters are gone', free: 'without paying its mana cost', exile: 'from exile', granted: 'for the other cost a permanent of yours allows' };
/**
 * g.castable for one way of casting, live modes included: 'command_back' is the back face of a modal double-faced
 * commander cast from the command zone (the sim casts it as 'back'; the commander tax is added here and counted when
 * it is cast: see the driver's castIntent).
 */
function castInfo(g, obj, mode) {
  if (ALT_LIVE.includes(mode)) return altInfo(g, obj, mode);
  if (mode === 'subst') return substInfo(g, obj);
  if (mode !== 'command_back') return g.castable(obj, mode);
  if (obj.zone !== 'command') return null;
  const r = g.castable(obj, 'back');
  if (!r) return null;
  const cost = cloneCost(r.cost); cost.generic += 2 * (g.commander2 ? obj.cmdCasts || 0 : g.you.commanderCasts);
  if (r.x && obj.def.backDef.cost && obj.def.backDef.cost.x) { /* X spells: the engine's own X already used the spare mana */ }
  const plan = g.planPay(cost, obj);
  if (!plan) return null;
  return Object.assign({}, r, { cost, plan, mode: 'back', commanderBack: true });
}

/** A "you may cast it without paying its mana cost if …" condition that holds now (read, never guessed). */
function freeConditionMet(g, obj, alt) {
  const t = String((alt.condition && alt.condition.text) || alt.text || '');
  // (a "condition" that is the substitute cost's own sentence, "You may sacrifice … rather than pay …", is no condition)
  if (/^you may\b|rather than pay/i.test(t.trim())) return false;
  if (/\bcontrol a commander\b/i.test(t)) return g.bf.some(o => o.isCommander || o === g.commander);
  const own = altCondition(g, t);
  if (own !== null) return own;
  if (!alt.condition) return false;
  return quietly(g, () => { try { return F.condition(g, alt.condition, { src: obj }) === true; } catch (_) { return false; } });
}
const COUNT_WORD = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const COLOUR_WORD = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
/** Conditions of the alternative costs read here (the Traps and their kin): true / false, or null when not read. */
function altCondition(g, text) {
  const T = g.table, t = String(text || '').toLowerCase().replace(/[.,]+$/, '').trim();
  if (!T) return null;
  const atk = T.active && T.active.combat ? T.active.combat.attackers.filter(o => o.zone === 'battlefield') : [];
  if (/^if it'?s your turn$/.test(t)) return T.active === g;
  if (/^if it'?s not your turn$/.test(t)) return T.active !== g;
  if (/^if you attacked this turn$/.test(t)) return T.active === g && !!g.attackedThisTurn;
  let m = /^if (exactly one|one or more|two or more|three or more|four or more|five or more) creatures? (?:is|are) attacking$/.exec(t);
  if (m) { const [w, more] = m[1].split(' '); const n = COUNT_WORD[w === 'exactly' ? 'one' : w]; return w === 'exactly' ? atk.length === 1 : more ? atk.length >= n : atk.length === n; }
  m = /^if an? (white|blue|black|red|green) creature (with flying )?is attacking$/.exec(t);
  if (m) { const h = T.active; return atk.some(o => (o.def.colors || []).includes(COLOUR_WORD[m[1]]) && (!m[2] || h.hasKw(o, 'flying'))); }
  m = /^if an opponent cast (two|three|four) or more spells this turn$/.exec(t);
  if (m) return T.active !== g && T.active && (T.active.you.spellsThisTurn || 0) >= COUNT_WORD[m[1]];
  return null;
}

// ── alternative costs read for the person: emerge, warp, a condition's mana cost ──
/** An alternative that is a free cast when its condition holds: "free_condition" worded so, or (IR p15) a substitute_cost with nothing to pay and a condition (Mindbreak Trap). */
function freeAlt(a) {
  if (a.name === 'substitute_cost') return !(a.pay || []).length && (!a.cost || /^\{0\}$/.test(String(a.cost).trim())) && !!(a.condition && a.condition.text);
  return a.name === 'free_condition' && (!a.cost || /^\{0\}$/.test(a.cost)) && freeWording(a);
}
/** A Trap-like mana alternative may be used now: its condition holds (unconditional only in the p15 substitute_cost form). */
function altReady(g, obj, a) { return a.condition && a.condition.text ? freeConditionMet(g, obj, a) : a.name === 'substitute_cost'; }
/** "Cast it without paying its mana cost" / "pay {0} rather than pay": nothing paid instead (the rest is 'subst'). */
function freeWording(a) {
  const t = String(a.text || '');
  return /without paying (?:its|this spell['’]?s) mana cost/i.test(t) || /\bpay \{0\} rather than pay/i.test(t);
}
/**
 * A cost paid instead of the mana cost that is not mana ("sacrifice a nontoken blue creature rather than pay this spell's
 * mana cost"; "If it's not your turn, you may exile a blue card from your hand rather than …"; "pay 1 life and exile a
 * blue card …"; an evoke pitch, "Evoke—Exile a white card from your hand"): { parts, cond, text, mana, evoke }, or null
 * when it is not such a cost or any part of it is not read (then it is never offered). Read by read/cost.js (P32).
 */
const substOf = def => RC.subst(def);
/** A substitute cost's condition: read and true; an unread condition is false (never offered on a guess). */
function substCondition(g, cond) {
  if (!cond) return true;
  const t = cond.toLowerCase().replace(/[.,]+$/, '').trim();
  const own = altCondition(g, t);
  if (own !== null) return own;
  const m = /^if you control an? (plains|island|swamp|mountain|forest)$/.exec(t);
  if (m) return g.bf.some(o => o.def.isLand && o.def.subLc.includes(m[1]));
  if (/^if you control a commander$/.test(t)) return g.bf.some(o => o.isCommander || o === g.commander);
  if (/^if you have no land cards in hand$/.test(t)) return !g.you.hand.some(o => o.def.isLand);   // T326 (Land Grant)
  return false;
}
/** What may pay one part (the spell itself never pays for itself). */
function substCands(g, obj, part) {
  const ok = o => (!part.creature || g.isCreature(o)) && (!part.types || part.types.every(t => o.def.types.has(t)))
    && (!part.colour || (o.def.colors || []).includes(part.colour)) && (!part.nontoken || !o.isToken)
    && (!part.sub || o.def.subLc.includes(part.sub)) && (!part.kw || g.hasKw(o, part.kw)) && (!part.basic || !!(o.def.supertypes && o.def.supertypes.has('basic')));   // T135: a basic land
  switch (part.kind) {
    case 'sacrifice': return g.bf.filter(o => o !== obj && o.zone === 'battlefield' && ok(o));
    case 'exile': case 'discard': return g.you.hand.filter(o => o !== obj && ok(o));
    case 'exile_gy': { const c = g.you.graveyard.filter(o => o !== obj && ok(o)); return part.top ? c.slice(-part.n) : c; }   // T326 (Stalwart Valkyrie; c5 Spinning Darkness part.top: the last n there, the top)
    case 'return': return g.bf.filter(o => o.zone === 'battlefield' && ok(o));
    case 'tap': return g.bf.filter(o => o.zone === 'battlefield' && !o.tapped && ok(o));
    case 'opp_gain': return g.table && g.livingOpps ? g.livingOpps().filter(p => p && p.game) : [];   // T29: the opponents who could gain the life (seat entries)
    default: return [];
  }
}
/** Whether the substitute cost can be paid now (and its condition holds). */
function substReady(g, obj) {
  const sb = substOf(obj.def);
  if (!sb || obj.zone !== 'hand' || !substCondition(g, sb.cond)) return false;
  const life = sb.parts.filter(p => p.kind === 'life').reduce((n, p) => n + p.n, 0);
  if (life && g.you.life <= life) return false;
  return sb.parts.every(p => p.kind === 'life' || substCands(g, obj, p).length >= p.n);
}
/** g.castable with the mana cost replaced by nothing (life, if the substitute has it): { …, mode: 'hand', liveMode: 'subst' }. */
function substInfo(g, obj) {
  if (!substReady(g, obj)) return null;
  const sb = substOf(obj.def), base = parseCost(sb.mana || '');
  base.life = sb.parts.filter(p => p.kind === 'life').reduce((n, p) => n + p.n, 0);
  // An evoke pitch (Solitude, Fury, Endurance): cast evoked (sacrificed as it enters), its pitch paid instead of the evoke cost.
  if (sb.evoke) {
    const was = g._pitchEvoke; g._pitchEvoke = obj;
    let r;
    try { r = g.castable(obj, 'evoke'); } finally { g._pitchEvoke = was; }
    if (r && base.life) { r.cost = Object.assign({}, r.cost, { life: (r.cost.life || 0) + base.life }); }
    return r ? Object.assign(r, { mode: 'evoke', liveMode: 'subst' }) : null;
  }
  const front = obj.def, alt = Object.create(front); alt.cost = base;
  obj.def = alt;
  let r;
  try { r = g.castable(obj, 'hand'); } finally { obj.def = front; }
  return r ? Object.assign(r, { mode: 'hand', liveMode: 'subst' }) : null;
}

/** A card's alternative cost of this kind ('emerge', 'warp', 'alt': "pay {U} rather than its mana cost if …"), or null. */
function altOf(def, mode, g, obj) {
  // A warp granted to this card while in hand ("Artifact cards and red creature cards in your hand have warp {2}{R}",
  // Tannuk): a static grant_keyword of the player's (read/grant_keyword.js form card_grant, zone hand).
  if (mode === 'warp' && g && obj && obj.zone === 'hand' && !(def.alternative || []).some(a => a.name === 'warp')) {
    const RD = require('../sim/read/grant_keyword'), F = require('../sim/filter');
    for (const src of g.bf) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD.read(e, rec.a, src.def);
      if (rd.form !== 'card_grant' || rd.kw !== 'warp' || rd.zone !== 'hand' || src.neutered || !g.active(src, rec)) continue;
      const f = Object.assign({}, e.target.object, { zone: null, all: false });
      if (F.matches(g, f, obj, src)) return { name: 'warp', cost: rd.cost, text: 'Warp ' + rd.cost, granted: src };
    }
  }
  // e2 (Herigast): emerge granted to creature spells, its cost the card's own mana cost (read/grant_keyword.js card_grant cost 'mana_cost')
  if (mode === 'emerge' && g && obj && obj.zone === 'hand' && def && def.types && def.types.has('creature') && !(def.alternative || []).some(a => a.name === 'emerge')) {
    const RD = require('../sim/read/grant_keyword');
    for (const src of g.bf) for (const rec of src.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (e.op !== 'grant_keyword') continue;
      const rd = RD.read(e, rec.a, src.def);
      if (rd.form !== 'card_grant' || rd.kw !== 'emerge' || rd.cost !== 'mana_cost' || src.neutered || !g.active(src, rec)) continue;
      const mc = String(def.manaCost || (def.cost && def.cost.raw) || '');
      if (/\{/.test(mc)) return { name: 'emerge', cost: mc, text: 'Emerge ' + mc, granted: src };
    }
  }
  // c5: offering (702.48): the card's own mana cost, less the sacrificed permanent's (altInfo); read/keyword.js offeringOf
  if (mode === 'offering') { const q = def && RKW_OFFER(def), mc = def && def.cost && def.cost.raw; return q && /\{/.test(String(mc || '')) ? { name: 'offering', cost: mc, text: q + ' offering', q } : null; }
  for (const a of (def && def.alternative) || []) {
    const cost = String(a.cost || '');
    if (mode === 'emerge' && a.name === 'emerge' && /\{/.test(cost)) return a;
    if (mode === 'warp' && (a.name === 'warp' || (a.name === 'other' && /^warp\b/i.test(String(a.text || '').trim()))) && /\{/.test(cost)) return a;
    if (mode === 'alt' && a.name === 'free_condition' && /^(\{[^}]+\})+$/.test(cost.trim()) && !/^\{0\}$/.test(cost.trim()) && a.condition) return a;
    if (mode === 'alt' && RC.otherManaAlt(a)) return a;   // T22: Blasphemous Edict
    // (IR p15: a mana cost paid instead, nothing else: substitute_cost with an empty pay[], with or without a condition)
    if (mode === 'alt' && a.name === 'substitute_cost' && !(a.pay || []).length && /^(\{[^}]+\})+$/.test(cost.trim()) && !/^\{0\}$/.test(cost.trim())) return a;
  }
  return null;
}
/** An alternative cost as a cost: its mana, and any "pay N life" written beside it (Timeline Culler's "Warp—{B}, Pay 2 life"). */
function altCost(a) {
  const c = parseCost(String(a.cost || ''));
  const life = /\bpay (\d+) life\b/i.exec(String(a.cost || '') + ' ' + String(a.text || ''));
  if (life) c.life += +life[1];
  return c;
}
/** Which turn it is at the table (warp's "on a later turn"). */
const turnMark = g => (g.table ? g.table.round + ':' + (g.table.active ? g.table.active.seat + ':' + (g.table.active.turnSeq || 0) : '-') : String(g.turnSeq || 0));
/** The creatures the person could sacrifice to emerge. */
/** e2 (Crabomination): "Emerge from artifact {cost}" (702.119, read/keyword.js emerge from): an artifact is sacrificed instead. */
const emergeFrom = obj => { const a = obj && ((obj.def && obj.def.alternative) || []).find(x => x.name === 'emerge'); const m = a && /^emerge from (artifact)\b/i.exec(String(a.text || '').trim()); return m ? m[1].toLowerCase() : null; };
const RKW_OFFER = def => { try { return require('../sim/read/keyword').offeringOf(def); } catch (_) { return null; } };
/** c5: the permanents of the caster's that could be sacrificed for this card's offering: of its quality (a creature type, changeling
 * included, or artifact) */
const offerCands = (g, obj) => { const q = obj && RKW_OFFER(obj.def); if (!q) return []; return g.bf.filter(o => o.zone === 'battlefield' && (q === 'artifact' ? o.def.types.has('artifact') : ((o.def.subLc || []).includes(q) || (g.isCreature(o) || (o.def.types && o.def.types.has('kindred'))) && g.hasKw(o, 'changeling')))); };
/** c5: a cost less a permanent's mana cost, color included (702.48a; 118.7c: a colored reduction the cost lacks comes off its generic part). */
const lessManaCost = (base, s) => {
  const sc = (s.def && s.def.cost) || { generic: 0, pips: [] };
  base.generic = Math.max(0, base.generic - (sc.generic || 0));
  for (const p of sc.pips || []) { const i = base.pips.indexOf(p); if (i >= 0) base.pips.splice(i, 1); else base.generic = Math.max(0, base.generic - 1); }
  return base;
};
const emergeCands = (g, obj) => { const from = emergeFrom(obj); return g.bf.filter(o => (from ? o.def.types.has(from) : g.isCreature(o)) && o.zone === 'battlefield'); };
/**
 * g.castable for an alternative cost the sim does not cast itself: the card is costed as if its mana cost were the
 * alternative one (everything else — taxes, reductions, additional costs, payment — is the engine's own), then cast as
 * a normal spell from hand. Emerge: the cost less the sacrificed creature's mana value (generic mana only); with no
 * creature named, the one that makes it cheapest. Returns the castable info plus { liveMode, sac }.
 */
function altInfo(g, obj, mode, sac) {
  const a = altOf(obj.def, mode, g, obj);
  if (!a || !(obj.zone === 'hand' || (mode === 'warp' && obj.zone === 'graveyard' && obj.def.castSelfVia === 'warp' && g.you.graveyard.includes(obj)))) return null;   // (e2: warp from the graveyard, Timeline Culler)
  const one = s => {
    const base = altCost(a), front = obj.def;
    if (s && mode === 'offering') lessManaCost(base, s);
    else if (s) base.generic = Math.max(0, base.generic - (s.def.mv || 0));
    const alt = Object.create(front); alt.cost = base; alt.noCost = false;   // (118.6: a card with no mana cost is cast by its alternative cost: Asmoranomardicadaistinaculdacar)
    obj.def = alt;
    let r;
    try { r = g.castable(obj, 'hand'); } finally { obj.def = front; }
    if (r && s && r.plan && r.plan.tap && g.sources().some(x => x.obj === s && r.plan.tap.includes(x.id))) {
      // the creature being sacrificed cannot also tap for the mana
      const plan = payPlan(g, r.cost, obj, x => x.obj !== s);
      r = plan ? Object.assign(r, { plan }) : null;
    }
    return r ? Object.assign(r, { mode: 'hand', liveMode: mode, sac: s || null }, mode === 'alt' ? { altCost: String(a.cost || '').trim() } : {}) : null;   // (T174: altCost: which cost was paid, Game#cast obj.altPaid)
  };
  if (mode !== 'emerge' && mode !== 'offering') return one(null);
  const cands = mode === 'offering' ? offerCands(g, obj) : emergeCands(g, obj);
  if (sac) return cands.includes(sac) ? one(sac) : null;
  let best = null;
  for (const s of cands.slice().sort((x, y) => (y.def.mv || 0) - (x.def.mv || 0))) { const r = quietly(g, () => one(s)); if (r && (!best || r.cost.generic + r.cost.pips.length < best.cost.generic + best.cost.pips.length)) best = r; }
  return best;
}

/**
 * The reason an activated ability can't be activated now for want of a legal target, or null: "turn target face-down
 * (attacking) creature face up" needs one (Kaust), and an ability whose single permanent target (destroy, tap, pump, …)
 * matches nothing on any battlefield.
 */
function abilityNoTarget(g, obj, rec) {
  const text = String((rec.a && rec.a.text) || '');
  const fd = /\btarget face-down (attacking )?creature( you control)?\b/i.exec(text);
  if (fd) {
    const pool = fd[2] ? g.bf : g.bf.concat(g.foreignBf ? g.foreignBf() : []);
    if (!pool.some(o => o.faceDown && (!fd[1] || o.attacking))) return `${obj.def.name}: there is no face-down ${fd[1] ? 'attacking ' : ''}creature to target`;
    return null;
  }
  if (!g.table) return null;
  for (const e of (rec.a && rec.a.effects) || []) {
    if (!TARGET_OPS.has(e.op) || !e.target || e.target.up_to) continue;
    const f = e.target.object, t = String(e.text || '');
    if (!f || f.all || f.or_self || (f.zone && f.zone !== 'battlefield') || (e.zone_from && e.zone_from !== 'battlefield')) continue;
    if (!/\btarget\b/i.test(t) || /\bup to\b|\bany (number|target)\b|\bor player\b|\bplayer or\b/i.test(t)) continue;
    const theirs = f.controller === 'opp' || /\b(an opponent controls|you don'?t control)\b/i.test(t), mine = f.controller === 'you';
    const pool = theirs ? g.foreignBf() : mine ? g.bf : g.bf.concat(g.foreignBf());
    const any = Object.assign({}, f, { controller: null });
    if (!pool.some(o => targetable(g, o, obj) && quietly(g, () => { try { return F.matches(g, any, o, obj); } catch (_) { return true; } }))) return `${obj.def.name}: there is no legal target for its ability (${t.replace(/\.$/, '').slice(0, 60)})`;
  }
  return null;
}

/** Lands the person could play now: [{ obj, back }]. */
function landCandidates(g) {
  if (!sorceryTiming(g) || g.you.landsPlayed >= g.landPlays()) return [];
  const out = [];
  const r = g.rules();
  for (const o of (g.handPlayBanWhy && g.handPlayBanWhy() ? [] : g.you.hand)) {   // (T326: Experimental Frenzy)
    if (o.def.isLand) out.push({ obj: o });
    // a modal double-faced card with a land face: its back (a pathway land has two land faces: either one)
    if (o.def.backDef && o.def.backDef.isLand && o.def.layout === 'modal_dfc') out.push({ obj: o, back: true });
    else if (!o.def.isLand && o.def.backDef && o.def.backDef.isLand) out.push({ obj: o, back: true });
  }
  if (g.syncExiledWith) g.syncExiledWith();
  for (const o of g.you.exile) if (o.def.isLand && g.exilePlayable(o)) out.push({ obj: o });
  const top = g.you.library[0];
  if (top && g.topLand() === top) out.push({ obj: top });
  for (const o of g.gyLands()) out.push({ obj: o });
  if (g.oppPlayCards) for (const o of g.oppPlayCards()) if (o.def.isLand) out.push({ obj: o });   // trip3 (Xanathar, Sen Triplets)
  return out;
}

function abilityRecs(g, obj) {
  const recs = obj.def.activated.slice();
  // T280: a mana ability whose cost removes a chosen number of counters ("Remove any number of storage counters" / "Remove X
  // storage counters": Mage-Ring Network, Saltcrusted Steppe) is offered as an action too: activating it asks the number (602.2b)
  for (const r of obj.def.manaAbilities || []) { const rd = r && r.a && (() => { try { return RA.read(r.a, obj.def); } catch (_) { return null; } })(); if (rd && !rd.unread && rd.counter && (rd.counter.any || rd.counter.x) && !rd.counter.from && !rd.counter.energy && !recs.includes(r)) recs.push(r); }
  if (g.grants('grantActivated').length || obj.gainedActs || obj.def.inherits || (g.inheritSources && g.inheritSources(obj).length)) for (const r of g.grantedAbilities(obj)) recs.push(r);   // (another player's grant too; "has all activated abilities of …", P24b)
  return recs;
}
const abilityId = (obj, rec) => keyOf(obj) + '#' + (rec.idx != null ? rec.idx : rec.a && rec.a.text ? rec.a.text.slice(0, 20) : '?');

/**
 * Everything the person may start right now. With `instantOnly`, only what works at instant speed
 * (a priority window during any step, on anyone's turn).
 * Each action: { id, type, card, mode?, ability?, label, cost, speed, x?, kicker?, crew?, _: internal }.
 */
function legalActions(g, opts) {
  const o = opts || {}, T = g.table, out = [];
  if (!T || g.eliminated || g.over) return out;
  const sorcery = !o.instantOnly && sorceryTiming(g);
  const split = T.splitSecond();          // 702.61a: only mana abilities and special actions (foretell, turning face up)
  const card = (x, zone) => ({ key: keyOf(x), name: x.def.name, zone: zone || x.zone });
  // Lands.
  if (sorcery) for (const l of landCandidates(g)) {
    const name = faceName(l.back ? l.obj.def.backDef : l.obj.def);
    out.push({ id: 'land:' + keyOf(l.obj) + (l.back ? ':back' : ''), type: 'play_land', card: card(l.obj), back: !!l.back, face: l.back ? 'back' : 'front', label: `Play ${name}${l.obj.zone !== 'hand' ? ' from your ' + l.obj.zone : ''}${l.back ? ' (land side)' : ''}`, cost: '', speed: 'sorcery', _: { obj: l.obj, back: !!l.back } });
  }
  // Spells.
  for (const c of castCandidates(g)) {
    // Face down it is a 2/2 creature spell (sorcery speed); foretelling is a special action any time you have priority on your turn.
    const special = c.mode === 'foretell_exile' || c.mode === 'plot_exile', fd = c.mode === 'facedown';
    if (split && !special) continue;
    const inst = c.mode === 'plot_exile' || c.mode === 'plot' ? false : special ? T.active === g : fd ? false : c.mode === 'offering' || instantSpell(g, c.def, c.obj, c.mode);   // (c5: offering, as though it had flash, 702.48a) plot: only as a sorcery (702.170a, d)
    if (!inst && !sorcery) continue;
    const info = quietly(g, () => { try { return castInfo(g, c.obj, c.mode); } catch (_) { return null; } });
    if (!info) continue;
    if (!special && !fd && noTargetReason(g, c.def, c.obj)) continue;
    const xMax = !special && !fd && c.def && c.def.cost && c.def.cost.x ? info.x : 0;
    const kick = special || fd ? null : kickerCost(c.def);
    const name = faceName(c.def || c.obj.def);
    const modeTxt = c.mode === 'hand' || c.mode === 'back' ? (c.obj.zone !== 'hand' ? ' from your ' + c.obj.zone : '') : c.mode === 'command' || c.mode === 'command_back' ? ' from the command zone' : c.mode === 'exile' ? ' from exile'
      : c.mode === 'granted' && info.grant ? ` (${info.grant.cost.life ? 'pay ' + info.grant.cost.life + ' life' : 'pay ' + (info.grant.cost.raw || 'the other cost')} instead of its mana cost: ${info.grant.src.def.name})` : fd ? ` face down (${info.morph || 'morph'})` : c.mode === 'emerge' ? ' (emerge: sacrifice a creature)' : c.mode === 'subst' ? ` (${substOf(c.obj.def).text.toLowerCase()} instead of its mana cost)` : c.mode === 'alt' ? ` (${String((altOf(c.obj.def, 'alt').condition || {}).text || ('pay ' + altOf(c.obj.def, 'alt').cost + ' instead of its mana cost')).replace(/^if /i, '').replace(/\.$/, '')})` : ' (' + (MODE_WORD[c.mode] || c.mode) + ')';
    const base = cloneCost(info.cost); if (xMax && c.def.cost.x) base.generic = Math.max(0, base.generic - xMax * c.def.cost.x);
    const xZero = !xMax && !special && !fd && c.def && c.def.cost && c.def.cost.x;      // only X = 0 is affordable (a warp for {G})
    out.push({ id: 'cast:' + keyOf(c.obj) + ':' + c.mode, type: 'cast', card: card(c.obj), mode: c.mode, face: c.mode === 'back' || c.mode === 'command_back' || c.mode === 'disturb' || c.mode === 'mtmte' ? 'back' : 'front', label: c.mode === 'plot_exile' ? `Plot ${name} (pay ${c.obj.def.plot}, exile it face up; cast it free on a later turn)` : special ? `Foretell ${name} (exile it face down)` : `Cast ${name}${modeTxt}${(c.mode === 'bestow' || c.mode === 'prototype') && c.obj.zone === 'command' ? ' from the command zone' : ''}${xZero ? ' with X = 0' : ''}`, cost: costText(base) + (xMax ? ' + {X}' : ''), speed: inst ? 'instant' : 'sorcery',
      x: xMax ? { min: Math.max(g.xMin != null ? g.xMin : 1, RSX.xMinOf(c.def)), max: xMax } : undefined, kicker: kick ? (kickerCosts(c.def) || []).join(' and/or ') || (kickerParts(c.def) ? kickerParts(c.def).text : costText(kick)) : undefined, buyback: optText(c, 'buyback', special || fd), entwine: optText(c, 'entwine', special || fd), replicate: optText(c, 'replicate', special || fd, g), offspring: optText(c, 'offspring', fd, g), squad: optText(c, 'squad', fd), splice: !fd && c.def && g.spliceCands ? spliceText(g, c) : undefined, casualty: !fd && c.def && c.def.casualty ? String(c.def.casualty.n) : undefined, counters: !special && !fd && c.def && countersSpell(c.def) ? true : undefined, faceDown: fd || special ? true : undefined, _: { obj: c.obj, mode: c.mode, info, mark: c.mark, exileAfter: c.exileAfter } });
  }
  // Turning a face-down permanent face up: a special action, any time they have priority.
  for (const f of quietly(g, () => (g.faceUpOptions ? g.faceUpOptions() : []))) {
    const real = f.obj.faceDown.def;
    out.push({ id: 'act:' + keyOf(f.obj) + '#faceup' + (f.x != null ? ':x' + f.x : ''), type: 'activate', card: { key: keyOf(f.obj), name: real.name, zone: 'battlefield' }, ability: 'faceup', label: `Turn ${faceName(real)} face up (${f.kind}${f.x != null ? ', X=' + f.x : ''})`, cost: costText(f.cost), speed: 'instant', faceUp: true, _: { kind: 'faceup', obj: f.obj, opt: f } });
  }
  // Activated abilities of permanents.
  // T158: another player's permanent whose ability any player may activate (read/any_activate.js; Game#activatable checks it)
  const anyForeign = split || !g.table ? [] : g.foreignBf().filter(o => RAA.ofDef(o.def));
  for (const obj of split ? [] : g.bf.slice().concat(anyForeign)) {
    for (const rec of anyForeign.includes(obj) ? obj.def.activated.filter(r => RAA.of(r.a, obj.def)) : abilityRecs(g, obj)) {
      const text = String(rec.a.text || '');
      const slow = slowAbility(rec, obj.def);
      if (slow && !sorcery && !(g.equipFlashNow && g.equipFlashNow(rec))) continue;   // (T24: Forge Anew)
      const info = quietly(g, () => { try { return g.activatable(obj, rec); } catch (_) { return null; } });
      if (!info) continue;
      if (abilityNoTarget(g, obj, rec)) continue;
      out.push({ id: 'act:' + abilityId(obj, rec), type: 'activate', card: card(obj), ability: abilityId(obj, rec), label: `${obj.def.name}: ${text.slice(0, 80)}`, cost: costText(info.cost), speed: slow ? 'sorcery' : 'instant',
        x: info.extra && info.extra.gyExile && info.extra.gyExile.x ? { min: 0, max: info.x || 0 } : info.x ? { min: 1, max: info.x } : undefined, _: { kind: 'ability', obj, rec, info } });
    }
    // (live 24 Dec, Ashnod's Altar: "Sacrifice a creature: Add {C}{C}."): a mana ability whose cost sacrifices a creature, artifact
    // or permanent is no source Game#sources lists; offered here, tapForMana asks what to sacrifice
    if (!anyForeign.includes(obj) && g.sacOutlets) { const outs = quietly(g, () => g.sacOutlets({ artifacts: true })).filter(x => x.obj === obj && x.mana && !x.many);
      outs.forEach((o, i) => { const fod = g.bf.some(x => x.zone === 'battlefield' && !x.phasedOut && F.matches(g, Object.assign({}, o.filter, { controller: null }), x, obj));
        if (fod) out.push({ id: 'act:' + keyOf(obj) + '#sacmana:' + i, type: 'activate', card: card(obj), ability: 'sacmana:' + i, label: `${obj.def.name}: ${String(o.rec.a.text || '').slice(0, 80)}`, cost: String(o.rec.a.text || 'Sacrifice').split(':')[0].trim(), speed: 'instant', _: { kind: 'sac_mana', obj, i } }); }); }
    // Loyalty abilities: one per turn, at sorcery speed.
    if ((sorcery || (g.instantLoyalty && g.instantLoyalty(obj))) && obj.def.loyaltyAbilities.length) for (const rec of quietly(g, () => g.loyaltyOptions(obj))) {   // T18: Teferi's emblem, instant speed
      const li = g.loyaltyAbilitiesOf ? g.loyaltyAbilitiesOf(obj).indexOf(rec) : obj.def.loyaltyAbilities.indexOf(rec);   // (T133: an Aura's granted ones after the printed)
      out.push({ id: 'act:' + keyOf(obj) + '#L' + (Number.isFinite(rec.loyalty) ? rec.loyalty : 'X') + ':' + li, type: 'activate', card: card(obj), ability: 'L' + li, label: `${obj.def.name} (${Number.isFinite(rec.loyalty) ? (rec.loyalty > 0 ? '+' : '') + rec.loyalty : '−X'}): ${String(rec.a.text || '').replace(/^[−+-]?(?:\d+|X):\s*/, '').slice(0, 70)}`, cost: (Number.isFinite(rec.loyalty) ? (rec.loyalty > 0 ? '+' : '') + rec.loyalty : '−X') + ' loyalty' + (T.actTax && T.actTax(g, rec.a) ? ' and {' + T.actTax(g, rec.a) + '}' : ''), speed: 'sorcery', _: { kind: 'loyalty', obj, rec } });
    }
    // Crew: tap creatures with enough power (instant speed).
    if (obj.def.isVehicle && g.crewOf(obj) && obj.crewedKey !== g.turnKey) {
      const pow = g.bf.filter(x => x !== obj && g.isCreature(x) && !x.tapped).reduce((n, x) => n + g.crewPower(x), 0);
      if (pow >= g.crewOf(obj)) out.push({ id: 'act:' + keyOf(obj) + '#crew', type: 'activate', card: card(obj), ability: 'crew', label: `Crew ${obj.def.name} (crew ${g.crewOf(obj)})`, cost: `tap creatures with power ${g.crewOf(obj)}`, speed: 'instant', crew: g.crewOf(obj), _: { kind: 'crew', obj } });
    }
    // K4: Saddle N (702.171a): tap other creatures with total power N or more, only as a sorcery (Game#saddle).
    if (sorcery && g.saddleOf(obj) && !g.isSaddled(obj)) {
      const pow = g.bf.filter(x => x !== obj && g.isCreature(x) && !x.tapped).reduce((n, x) => n + g.crewPower(x), 0);
      if (pow >= g.saddleOf(obj)) out.push({ id: 'act:' + keyOf(obj) + '#saddle', type: 'activate', card: card(obj), ability: 'saddle', label: `Saddle ${obj.def.name} (saddle ${g.saddleOf(obj)})`, cost: `tap creatures with power ${g.saddleOf(obj)}`, speed: 'sorcery', crew: g.saddleOf(obj), _: { kind: 'saddle', obj } });
    }
    // A prepared creature's spell.
    if (obj.prepared && obj.def.prepDef) {
      const pd = obj.def.prepDef, inst = instantSpell(g, pd);
      const cost = g.preparedCost(obj), plan = (inst || sorcery) ? g.planPay(cost) : null;
      if (plan) out.push({ id: 'act:' + keyOf(obj) + '#prep', type: 'activate', card: card(obj), ability: 'prepared', label: `Cast ${pd.name} (prepared on ${obj.def.name})`, cost: costText(cost), speed: inst ? 'instant' : 'sorcery', _: { kind: 'prepared', obj, plan } });
    }
  }
  // Rooms: unlock a door (sorcery speed).
  if (sorcery) for (const u of quietly(g, () => g.unlockOptions())) out.push({ id: 'act:' + keyOf(u.obj) + '#unlock', type: 'activate', card: card(u.obj), ability: 'unlock', label: `Unlock ${u.locked.name}`, cost: costText(u.cost || u.locked.cost), speed: 'sorcery', _: { kind: 'unlock', u } });
  // Abilities from the hand (cycling, channel) and the graveyard.
  for (const obj of split ? [] : g.you.hand) {
    for (const rec of g.handAbilitiesOf ? g.handAbilitiesOf(obj) : obj.def.handAbilities) {   // T114: granted cycling too
      const info = quietly(g, () => g.handActivatable(obj, rec));
      if (info) out.push({ id: 'act:' + keyOf(obj) + '#h' + (rec.idx != null ? rec.idx : 0), type: 'activate', card: card(obj), ability: 'h' + (rec.idx != null ? rec.idx : 0), label: `${obj.def.name} (from hand): ${String(rec.a.text || '').slice(0, 70)}`, cost: costText(info.cost), speed: 'instant', _: { kind: 'hand', obj, rec, info } });
    }
    const cyc = null;   // P50: cycling is offered as the hand abilities above (read/keyword.js cyclingRecords), never from the keyword's parameter
    if (cyc && !obj.def.handAbilities.length) {
      const cost = parseCost(cyc), plan = cost.x ? null : g.planPay(cost);
      if (plan) out.push({ id: 'act:' + keyOf(obj) + '#cycle', type: 'activate', card: card(obj), ability: 'cycling', label: `Cycle ${obj.def.name}`, cost: costText(cost), speed: 'instant', _: { kind: 'cycle', obj, cost, plan } });
    }
  }
  for (const obj of split ? [] : g.you.graveyard) {
    for (const rec of obj.def.gyAbilities) {
      const slow = slowAbility(rec, obj.def);
      if (slow && !sorcery) continue;
      const info = quietly(g, () => g.graveyardActivatable(obj, rec));
      if (info) out.push({ id: 'act:' + keyOf(obj) + '#g' + (rec.idx != null ? rec.idx : 0), type: 'activate', card: card(obj), ability: 'g' + (rec.idx != null ? rec.idx : 0), label: `${obj.def.name} (from graveyard): ${String(rec.a.text || '').slice(0, 70)}`, cost: costText(info.cost), speed: slow ? 'sorcery' : 'instant', _: { kind: 'graveyard', obj, rec, info } });
    }
  }
  for (const obj of split ? [] : (g.you.command || []).concat((g.emblems || []).map(em => em.obj).filter(o => o && o.def.cmdAbilities))) {   // (trip3: an emblem's activated ability, Karn, Living Legacy)
    for (const rec of obj.def.cmdAbilities || []) {
      const slow = slowAbility(rec, obj.def);
      if (slow && !sorcery) continue;
      const info = quietly(g, () => g.graveyardActivatable(obj, rec));
      if (info) out.push({ id: 'act:' + keyOf(obj) + '#c' + (rec.idx != null ? rec.idx : 0), type: 'activate', card: card(obj), ability: 'c' + (rec.idx != null ? rec.idx : 0), label: `${obj.def.name} (from command zone): ${String(rec.a.text || '').slice(0, 70)}`, cost: costText(info.cost), speed: slow ? 'sorcery' : 'instant', _: { kind: 'graveyard', obj, rec, info } });
    }
  }
  if (sorcery && !split) for (const k of quietly(g, () => g.graveyardKeywordOptions())) out.push({ id: 'act:' + keyOf(k.obj) + '#' + k.kind, type: 'activate', card: card(k.obj), ability: k.kind, label: `${k.kind[0].toUpperCase() + k.kind.slice(1)} ${k.obj.def.name}`, cost: costText(k.cost), speed: 'sorcery', _: { kind: 'gykw', opt: k } });
  return out;
}

/** The plain, JSON-safe view of an action list (no engine objects). */
function plain(actions) { return actions.map(a => { const o = Object.assign({}, a); delete o._; for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; }); }

/** Abilities the engine cannot run for the person (their costs are not modelled): [{ card, text, reason }]. */
function unplayable(g) {
  const out = [];
  for (const obj of g.bf) for (const rec of abilityRecs(g, obj)) {
    const rd = RA.read(rec.a, obj.def);
    if (rd.unread) out.push({ card: { key: keyOf(obj), name: obj.def.name }, text: String(rec.a.text || '').slice(0, 90), reason: 'cost not modelled: ' + rd.unread });
  }
  return out;
}

/** The cards in hand that could be spliced onto this spell, with their splice costs (K3), for the action list. */
function spliceText(g, c) {
  const cs = g.spliceCands(c.obj, c.def);
  return cs.length ? cs.map(o => o.def.name + ' (' + o.def.splice.text + ')') : undefined;
}
/** An optional cost the person is asked about as they cast (buyback, entwine, replicate): its words, for the action list. */
function optText(c, kind, no, g) {
  if (no || !c.def || c.mode === 'free') return undefined;
  const sp = kind === 'replicate' && g ? g.replicateSpec(Object.assign({}, c.obj, { def: c.def })) : kind === 'offspring' && g ? g.optSpec(Object.assign({}, c.obj, { def: c.def }), 'offspring') : c.def.opt && c.def.opt[kind];
  return sp ? sp.text : undefined;
}
/** Kicker (not multikicker): the extra cost, or null. */
function kickerCost(def) {
  if (!def) return null;
  // P50: read/keyword.js's kicker cost (mana; two costs: the first, as Game#castable; not mana: none offered)
  if (!def.keywords || !def.keywords.has || !def.keywords.has('kicker')) return null;
  const RK = require('../sim/read/keyword'), r = RK.kw(def, 'kicker'), legacy = !r && def.rdKw && def.rdKw.kicker && def.rdKw.kicker.legacy;
  if (r && !r.unread && (r.parts || []).length) return parseCost(r.cost || '{0}');   // T326: a kicker of parts (kickerParts): its mana, if any
  return r && !(r.parts || []).length ? parseCost(r.cost) : legacy ? parseCost(legacy) : null;
}
/** T326: a kicker that is not mana ("Kicker—Sacrifice a creature"): { parts, text } (read/keyword.js), or null. */
function kickerParts(def) {
  if (!def || !def.keywords || !def.keywords.has || !def.keywords.has('kicker')) return null;
  const r = require('../sim/read/keyword').kw(def, 'kicker');
  if (!r || r.unread || !(r.parts || []).length) return null;
  return { parts: r.parts, text: String(r.line || '').replace(/^kicker\s*[\u2014\u2013-]?\s*/i, '').replace(/\s*\(.*$/, '').replace(/\.$/, '') };
}
/** Two kicker costs (702.33b, "Kicker {G} and/or {1}{U}"): their printed texts, or null for one. */
function kickerCosts(def) {
  if (!def || !def.keywords || !def.keywords.has || !def.keywords.has('kicker')) return null;
  const r = require('../sim/read/keyword').kw(def, 'kicker');
  return r && r.costs && r.costs.length > 1 ? r.costs.slice() : null;
}

// ── refusals ────────────────────────────────────────────────────────────────
const COLOR_NAME = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colourless' };
/** Why the mana is not there: "needs {2}{U}{U}; you have 3 mana (no blue source untapped)". */
function manaReason(g, cost, spendOn) {
  const srcs = g.sourcesFor(spendOn || null), have = g.available(spendOn || null), need = cost.generic + cost.pips.length;
  const units = (g.poolFor ? g.poolFor(spendOn || null) : g.you.pool).concat(srcs.flatMap(s => s.units));
  const missing = [...new Set(cost.pips.filter(p => !units.some(u => [...p].some(c => u.includes(c)))).flatMap(p => [...p]))];
  const short = need > have ? `you have ${have} mana available` : missing.length ? `no ${missing.map(c => COLOR_NAME[c] || c).join(' or ')} source untapped` : 'the colours do not work out';
  return `needs ${costText(cost)}; ${short}`;
}

/** The reason casting `obj` (in `mode`) is refused right now, or null when it is allowed. */
/** The plain reason nothing can be cast or activated while a split second spell is on the stack (702.61a). */
function splitSecondReason(item, what) {
  return `You can't ${what} now: ${item.obj.def.name} has split second, so while it is on the stack no one can cast spells or activate abilities (mana abilities aside)`;
}
function whyNotCast(g, obj, mode) {
  const T = g.table, def = (mode === 'back' || mode === 'command_back') && obj.def.backDef ? obj.def.backDef : obj.def;
  const name = def.name;
  if (def.isLand) return `${name} is a land: play it instead`;
  { const ss = T.splitSecond(); if (ss && mode !== 'foretell_exile') return splitSecondReason(ss, `cast ${name}`); }
  if (mode === 'plot_exile' || mode === 'plot') {          // plot (702.170): as a sorcery, both the plotting and the cast
    if (mode === 'plot_exile' && (obj.zone !== 'hand' || !obj.def.plot)) return `${name} has no plot cost you can pay from your ${obj.zone}`;
    if (mode === 'plot' && !(obj.zone === 'exile' && obj.plotted)) return `${name} is not a plotted card`;
    if (mode === 'plot' && obj.plotted === g.turnMark()) return `${name} became plotted this turn: cast it on a later turn`;
    if (!sorceryTiming(g)) return `${name}: ${mode === 'plot' ? 'a plotted card is cast' : 'plotting is done'} only as a sorcery (your own main phase, empty stack)`;
    if (quietly(g, () => g.castable(obj, mode))) return null;
    if (mode === 'plot') { const nt = noTargetReason(g, def, obj); if (nt) return nt; return `${name} can't be cast from exile now`; }
    return `${name} (plot) ${manaReason(g, parseCost(obj.def.plot), obj)}`;
  }
  if (mode === 'freerunning' && !obj.def.freerunning) return `${name} has no freerunning cost`;
  if (mode === 'freerunning' && !g.freerunOk()) return `${name}: freerunning only once an Assassin or a commander you control dealt combat damage to a player this turn`;
  if (mode === 'impending' && !obj.def.impending) return `${name} has no impending cost`;
  if (mode === 'granted' && !(g.grantedAlts && g.grantedAlts(obj).length)) return `${name}: no permanent of yours allows another cost for it now`;
  if (mode === 'harmonize' && !g.hasHarmonize(obj)) return `${name} has no harmonize cost`;
  if (mode === 'retrace' && !g.gyKw(obj, 'retrace')) return `${name} has no retrace`;
  if (mode === 'jumpstart' && !g.gyKw(obj, 'jump-start')) return `${name} has no jump-start`;
  if (mode === 'jumpstart' && !g.you.hand.some(o => o !== obj)) return `${name} (jump-start): you need a card in your hand to discard`;
  if (mode === 'retrace' && !g.you.hand.some(o => o.def.isLand)) return `${name} (retrace): you need a land card in your hand to discard`;
  if (mode === 'gyextra' && !obj.def.castSelfExtra) return `${name} can't be cast from your graveyard that way`;
  if (mode === 'gyextra' && obj.zone === 'graveyard' && !g.gyExtraOk(obj)) return `${name}: you can't pay the extra costs to cast it from your graveyard now`;
  if (mode === 'mayhem' && !(g.mayhemOk && g.mayhemOk(obj))) return `${name} (mayhem): only from your graveyard, the turn you discarded it`;
  if (mode === 'mutate' && !(g.mutateHost && g.mutateHost(obj))) return `${name} (mutate): you need a non-Human creature you own on the battlefield`;
  const zoneOk = { hand: ['hand', 'graveyard', 'exile', 'library'], back: ['hand', 'graveyard', 'exile'], command: ['command'], command_back: ['command'], flashback: ['graveyard'], harmonize: ['graveyard'], retrace: ['graveyard'], jumpstart: ['graveyard'], gyextra: ['graveyard'], mayhem: ['graveyard'], mutate: ['hand', 'command'], freerunning: ['hand', 'command'], impending: ['hand', 'command'], granted: ['hand', 'command'], exile: ['exile'], foretell: ['exile'], free: ['graveyard', 'library', 'exile', 'hand'], emerge: ['hand'], warp: ['hand'], alt: ['hand'], subst: ['hand'] }[mode] || ['hand'];
  if (!zoneOk.includes(obj.zone)) return `${name} is in your ${obj.zone}, not somewhere you can cast it from${mode !== 'hand' ? ' that way' : ''}`;
  if (mode === 'subst') {
    const sb = substOf(obj.def);
    if (!sb) return `${name} has no other cost the engine can pay`;
    if (obj.zone !== 'hand') return `${name}: that cost is only from your hand`;
    if (!substCondition(g, sb.cond)) return `${name}: ${String(sb.cond || 'its condition').replace(/\.$/, '')} — not now`;
    const short = sb.parts.find(p => p.kind !== 'life' && substCands(g, obj, p).length < p.n);
    if (short) return `${name}: you cannot ${short.text} now`;
    if (!instantSpell(g, def, obj) && !sorceryTiming(g)) return `${name} is a sorcery-speed spell: only in your own main phase with an empty stack`;
    return quietly(g, () => substInfo(g, obj)) ? null : `${name}: ${sb.text} — not now`;
  }
  if (mode === 'fuse' || mode === 'awaken') {
    const fd = mode === 'fuse' ? obj.def.fuseDef : obj.def.awakenDef;
    if (!fd) return `${name} has no ${MODE_WORD[mode]}`;
    if (!instantSpell(g, fd) && !sorceryTiming(g)) return `${name} is a sorcery-speed spell: only in your own main phase with an empty stack`;
    if (mode === 'awaken' && !g.bf.some(o => g.isLandObj(o) && !g.hasKw(o, 'shroud'))) return `${name}: awaken needs a land of yours to target`;
    if (quietly(g, () => g.castable(obj, mode))) return null;
    const nt = noTargetReason(g, fd, obj);
    if (nt) return nt;
    return `${name} (${MODE_WORD[mode]}) ${manaReason(g, mode === 'fuse' ? fd.cost : parseCost(String((obj.def.alternative.find(x => x.name === 'awaken') || {}).cost || '')), obj)}`;
  }
  if (ALT_LIVE.includes(mode)) {
    const a = altOf(obj.def, mode, g, obj);
    if (!a) return `${name} has no ${MODE_WORD[mode]}`;
    if (obj.zone !== 'hand' && !(mode === 'warp' && obj.zone === 'graveyard' && obj.def.castSelfVia === 'warp')) return `${name}: ${mode === 'alt' ? 'that cost' : mode} is only from your hand`;
    if (mode === 'alt' && !altReady(g, obj, a)) return `${name}: ${String((a.condition || {}).text || 'its condition').replace(/\.$/, '')} — not now`;
    if (mode === 'emerge' && !emergeCands(g, obj).length) return `${name}: emerge needs ${emergeFrom(obj) ? 'an artifact' : 'a creature'} of yours to sacrifice`;
    if (mode === 'offering' && !offerCands(g, obj).length) return `${name}: its offering needs ${/^[aeiou]/.test(a.q) ? 'an' : 'a'} ${a.q} of yours to sacrifice`;
    if (mode !== 'offering' && !instantSpell(g, def, obj) && !sorceryTiming(g)) return `${name} is a sorcery-speed spell: only in your own main phase with an empty stack`;
    const best = quietly(g, () => altInfo(g, obj, mode));
    if (!best) return `${name} (${MODE_WORD[mode]}) ${manaReason(g, mode === 'emerge' ? Object.assign(altCost(a), { generic: Math.max(0, altCost(a).generic - Math.max(0, ...emergeCands(g, obj).map(o => o.def.mv || 0))) }) : altCost(a), obj)}`;
    return null;
  }
  if (!instantSpell(g, def, obj) && !sorceryTiming(g)) {
    if (T.active !== g) return `${name} is a sorcery-speed spell: only in your own main phase`;
    if (T.stack.length) return `${name} is a sorcery-speed spell: the stack must be empty`;
    return `${name} is a sorcery-speed spell: only in a main phase`;
  }
  // "Cast this spell only during combat / before blockers are declared / …" (P44: read/restriction.js timingOf, Game#castTimingWhy)
  for (const r of def.restrictions || []) if (r.kind === 'cast_timing') { const w = g.castTimingWhy(r, name); if (w) return w; }
  if (def.noCost && mode !== 'flashback' && mode !== 'suspend' && mode !== 'free') return `${name} has no mana cost: it can only be cast another way`;
  for (const r of def.restrictions || []) if (r.kind === 'cast_only_if') { const w = quietly(g, () => g.castOnlyIfWhy(r, obj, name)); if (w) return w; }   // P44c
  { const w = T.cantCastWhy(g, obj); if (w) return `you can't cast ${name} now (${w})`; }
  const nt = noTargetReason(g, def, obj);
  if (nt) return nt;
  let cost;
  if (mode === 'command_back') {                       // the back face's cost, plus the commander tax
    const front = obj.def; obj.def = front.backDef;
    try { cost = quietly(g, () => g.spellCost(obj, 'hand')); } finally { obj.def = front; }
    cost.generic += 2 * (g.commander2 ? obj.cmdCasts || 0 : g.you.commanderCasts);   // each partner its own tax (903.8)
  } else cost = quietly(g, () => g.spellCost(obj, mode));
  if (cost.life && cost.life >= g.you.life) return `${name} costs ${cost.life} life and you have ${g.you.life}`;
  for (const ac of def.additional || []) {
    if (ac.kind === 'kicker' || /you may/i.test(ac.text || '')) continue;
    // "sacrifice a creature or discard a card": a choice of one (game.js addlGroups), checked as a group
    const t = String(ac.text || '').trim().toLowerCase();
    // "pay 5 life or pay {2}" (Redirect Lightning): one of the two, asked as it is cast (Game#cast); castable plans the mana way
    const lm = /^(?:as an additional cost to cast this spell, )?pay (\d+) life or pay ((?:\{[^}]+\})+)\.?$/.exec(t) || /^(?:as an additional cost to cast this spell, )?pay ((?:\{[^}]+\})+) or pay (\d+) life\.?$/.exec(t);
    if (lm) { const life = /^\d+$/.test(lm[1]) ? +lm[1] : +lm[2]; if (g.you.life <= life && !quietly(g, () => g.castable(obj, mode === 'command_back' ? 'command' : mode))) return `${name} needs ${life} life or more mana`; continue; }
    if (/\bor\b/.test(t) && (def.additional || []).filter(x => String(x.text || '').trim().toLowerCase() === t).length > 1) {
      const grp = def.additional.filter(x => String(x.text || '').trim().toLowerCase() === t);
      if (ac === grp[0] && !grp.some(x => g.addlPayable(x, obj))) return `${name} needs you to ${t.replace(/\.$/, '')}`;
      continue;
    }
    const n = ac.n || 1;
    if (ac.kind === 'discard' && g.you.hand.filter(o => o !== obj).length < n) return `${name} needs you to discard ${n} other card${n === 1 ? '' : 's'}`;
    if (ac.kind === 'pay_life' && g.you.life <= n) return `${name} needs ${n} life`;
    // P54: an unpayable sacrifice (nothing of that kind to sacrifice) is refused with the cost line's own words.
    if (ac.kind === 'sacrifice') { if (typeof g.addlPayable === 'function' && !g.addlPayable(ac, obj)) { const w = g.table && g.table.costBanWhy(g, 'sac'); if (w) return `you can't cast ${name} (${w})`; } if (typeof g.addlPayable === 'function' && !g.addlPayable(ac, obj)) return `${name} needs you to ${t.replace(/^as an additional cost to cast this spell, /, '').replace(/\.$/, '')}`; continue; }
    if (!['discard', 'pay_life', 'sacrifice'].includes(ac.kind)) return `Engine can't pay ${name}'s additional cost (${String(ac.text || ac.kind).slice(0, 60)}) — cast it by hand`;
  }
  const xMin = Math.max(g.xMin != null ? g.xMin : 1, RSX.xMinOf(obj.def));   // "X can't be 0" (read/restriction.js xMinOf)
  if (cost.x && xMin > 0) { const spare = g.available(obj) - cost.generic - cost.pips.length; if (spare < cost.x * xMin) return `${name}: X must be at least ${xMin} — ${manaReason(g, Object.assign(cloneCost(cost), { generic: cost.generic + cost.x * xMin }), obj)}`; }
  if (!g.planPay(cost, obj)) return `${name} ${manaReason(g, cost, obj)}`;
  return null;
}
/** The plain reason a cost part (rd.parts) can't be paid now, or null. */
function costPartWhy(g, obj, rec, rd) {
  const name = obj.def.name, c = rec.a.cost || {};
  for (const p of rd.parts) {
    const n = p.n || 1, s = n === 1 ? '' : 's';
    if (p.k === 'tap_host' && (!obj.attachedTo || obj.attachedTo.tapped)) return `${name}'s ability taps the ${p.type} it enchants, and that ${p.type} is ${obj.attachedTo ? 'tapped' : 'not there'}`;
    if (p.k === 'tap_others' && p.x) continue;   // (P11b) "Tap X untapped …": X may be 0
    if (p.k === 'tap_others' && g.bf.filter(o => !o.tapped && (o !== obj || (!p.another && !c.tap)) && RA.fits(g, F, p.f, o)).length < n) return `${name}'s ability needs ${n} untapped ${RA.fwords(p.f, n)} you control to tap`;
    if (p.k === 'untap_others' && g.bf.filter(o => o !== obj && o.tapped && RA.fits(g, F, p.f, o)).length < n) return `${name}'s ability needs ${n} tapped ${RA.fwords(p.f, n)} you control to untap`;
    if (p.k === 'return_own' && g.bf.filter(o => RA.fits(g, F, p.f, o)).length < n) return `${name}'s ability needs ${n === 1 ? 'a' : n} ${RA.fwords(p.f, n)} you control to return to hand`;
    if (p.k === 'sac_n' && g.bf.filter(o => RA.fits(g, F, p.f, o)).length < n) return `${name}'s ability needs ${n} ${RA.fwords(p.f, n)} to sacrifice`;
    if (p.k === 'gy_exile' && !p.x && g.you.graveyard.filter(o => o !== obj && (!p.kind || (p.kind === 'legendary' ? o.def.isLegendary : o.def.types.has(p.kind)))).length < n) return `${name}'s ability needs ${n} ${p.kind ? p.kind + ' ' : ''}card${s} in your graveyard to exile`;
    if (p.k === 'discard_kind' && g.you.hand.filter(o => RA.cardWordsOk(p.words, o)).length < n) return `${name}'s ability needs ${n} ${p.words.length ? p.words.join(' or ') + ' ' : ''}card${s} in hand to discard`;
    if (p.k === 'gy_top' && !g.you.graveyard.some(o => o !== obj && (!p.kind || o.def.types.has(p.kind)))) return `${name}'s ability needs ${p.kind ? 'a ' + p.kind + ' card' : 'a card'} in your graveyard to exile`;
    if (p.k === 'kwact' && !require('../sim/kwaction').can(g, p)) return `${name}'s ability needs ${p.act === 'forage' ? 'three cards in your graveyard or a Food to forage' : 'cards with total mana value ' + p.n + ' or more in your graveyard to collect evidence'}`;   // T10
    if (p.k === 'discard_random' && !g.you.hand.length) return `${name}'s ability needs a card in hand to discard`;
    if ((p.k === 'mill' || p.k === 'exile_top') && g.you.library.length < n) return `${name}'s ability needs ${n} card${s} in your library`;
    if (p.k === 'energy' && ((g.you.pcounters || {}).energy || 0) < n) return `you don't have ${n} energy to pay for ${name}'s ability`;
    if (p.k === 'exile_own' && g.bf.filter(o => (!p.another || o !== obj) && RA.fits(g, F, p.f, o)).length < n) return `${name}'s ability needs ${p.another ? 'another' : 'a'} ${RA.fwords(p.f, 1)} you control to exile`;
    if (p.k === 'process_opp' && !(g.table ? g.table.games.filter(h => h !== g).some(h => h.you.exile.some(o => o.zone === 'exile' && !o.viaExiledWith)) : false)) return `${name}'s ability needs a card an opponent owns in exile`;   // T54
    if (p.k === 'blight' && !g.bf.some(o => g.isCreature(o))) return `${name}'s ability needs a creature you control to blight ${n}`;
    if (p.k === 'discard_named' && !g.you.hand.some(o => o !== obj && o.def.name === obj.def.name)) return `${name}'s ability needs another card named ${name} in your hand to discard`;
    if (p.k === 'hand_top' && g.you.hand.length < n) return `${name}'s ability needs a card in your hand to put on top of your library`;
    if (p.k === 'life_half' && g.lifeFrozen() && g.you.life > 0) return `${name}'s ability costs half your life and your life total can't change`;
    if (p.k === 'life' && g.you.life < n) return `${name}'s ability costs ${n} life and you have ${g.you.life}`;
  }
  if (c.sacrifice && !rd.sacSelf && !rd.sacN && !F.select(g, c.sacrifice, obj).length) return `${name}'s ability needs something to sacrifice`;
  return null;
}
function whyNotAbility(g, obj, rec) {
  const a = rec.a, c = a.cost || {}, name = obj.def.name;
  { const ss = g.table && g.table.splitSecond(); if (ss) return splitSecondReason(ss, `activate ${name}'s ability`); }
  if (obj.zone !== 'battlefield') return `${name} is not on the battlefield`;
  { const w = g.table && g.table.cantActivateWhy(g, obj, a); if (w) return `you can't activate ${name}'s ability (${w})`; }
  const rd = RA.read(a, obj.def);
  { const w = g.costBan && g.costBan(obj, a, c, rd); if (w) return `you can't activate ${name}'s ability (${w})`; }
  if (rd.unread) return `Engine can't play ${name}'s ability (its cost "${rd.unread}" is not modelled) — do it by hand`;
  { const w = g.actTimingWhy(obj, rec, rd); if (w) return w; }
  // P38c: equip (702.6a) only onto a creature you control that its qualifier allows (read/keyword.js rdKw.equip)
  if (rd.equip && (a.effects || []).some(e => e.op === 'attach')) {
    const RK = require('../sim/read/keyword'), q = RK.equipQualOf(obj.def, a.text);
    if (!q) return `Engine can't play ${name}'s equip ability (its wording is not read yet) — do it by hand`;
    if (!g.bf.some(o => o !== obj && o !== obj.attachedTo && RK.equipHost(g, q, o))) {
      const what = q.legendary ? 'legendary creature' : q.commander ? 'commander' : q.token ? 'creature token' : q.subs.length ? q.subs.map(x => x[0].toUpperCase() + x.slice(1)).join(' or ') : 'creature';
      return `${name}: you control no other ${what} to equip`;
    }
  }
  if (c.tap && obj.tapped) return `${name} is tapped`;
  if (rd.parts.some(p => p.k === 'untap_self') && !obj.tapped) return `${name} is untapped ({Q} untaps it as the cost)`;
  const nt = abilityNoTarget(g, obj, rec);
  if (nt) return nt;
  if ((c.tap || rd.parts.some(p => p.k === 'untap_self')) && g.isCreature(obj) && obj.sick && !g.hasKw(obj, 'haste')) return `${name} has summoning sickness ({T} and {Q} abilities wait a turn)`;
  if (rd.counter && rd.counter.from && !g.counterPay(obj, rd.counter, 1)) return `${name}'s ability needs ${rd.counter.n > 1 ? rd.counter.n + ' ' : 'a '}${rd.counter.kinds ? rd.counter.kinds.join(' or ') + ' ' : rd.counter.kind === 'any' ? '' : rd.counter.kind + ' '}counter${rd.counter.n > 1 ? 's' : ''} on ${rd.counter.from.another ? 'another' : rd.counter.from.among ? '' : 'a'} ${RA.fwords(rd.counter.from.f, rd.counter.from.among ? 2 : 1)} you control to remove`.replace(/  +/g, ' ');
  if (rd.counter && !rd.counter.any && !rd.counter.all && !g.counterPay(obj, rd.counter, 1)) return rd.counter.energy ? `you don't have ${rd.counter.energy} energy to pay for ${name}'s ability` : `${name} doesn't have the ${rd.counter.kind === 'any' ? '' : rd.counter.kind + ' '}counter${rd.counter.n > 1 ? 's' : ''} its ability removes`;
  if (c.life && g.you.life < c.life) return `${name}'s ability costs ${c.life} life and you have ${g.you.life}`;
  if (c.discard && g.you.hand.length < c.discard) return `${name}'s ability needs ${c.discard} card${c.discard > 1 ? 's' : ''} in hand to discard`;
  { const why = costPartWhy(g, obj, rec, rd); if (why) return why; }
  if (!g.activationCondition(obj, a)) return `${name}'s ability: its "Activate only ${rd.t.conds.join(' and ')}" condition doesn't hold`;
  const cost = parseCost(c.mana);
  if (!g.planPay(cost)) return `${name}'s ability ${manaReason(g, cost, null)}`;
  return `${name}'s ability can't be activated right now`;
}

// ── paying ───────────────────────────────────────────────────────────────────
/**
 * A payment plan for `cost` that keeps as much of the rest of the hand castable as it can:
 * floating mana first (what the person tapped beforehand), then the engine's plan, or a plan
 * that leaves a source the hand needs untapped when one exists.
 */
function payPlan(g, cost, spendOn, srcFilter) {
  let srcs = g.sourcesFor(spendOn || null);
  const ok = g.poolOk ? g.poolOk(spendOn || null) : undefined;   // T122: restricted floating mana pays only what it may
  if (!(srcFilter && srcFilter.allowHand)) srcs = srcs.filter(s => !s.handCard);   // (P11b) a Spirit Guide in hand pays only when the person names it
  if (srcFilter) srcs = srcs.filter(srcFilter);
  // A spell whose effect depends on the mana spent on it (adamant, "if {G} was spent"): a payment that meets it, when one does.
  let base = null;
  // The sources are chosen to meet it; the colour each unit is spent as is still the person's (Game#settleSpent asks).
  if (spendOn && spendOn.def) for (const c2 of costsFor(spendOn.def, cost)) {
    const strong = planPayment(c2, g.you.pool, srcs, ok);
    if (strong) { base = planPayment(cost, g.you.pool, srcs.filter(s => strong.tap.includes(s.id)), ok) || strong; srcs = srcs.filter(s => strong.tap.includes(s.id)); break; }
  }
  if (!base) base = planPayment(cost, g.you.pool, srcs, ok);
  if (!base) base = g.planAlts ? g.planAlts(cost, srcs, s2 => planPayment(cost, g.you.pool, s2, ok)) : null;   // (P9c) another mana ability of a source
  if (!base) return null;
  if (g.constructor && g.constructor.planUsed) g.constructor.planUsed(base, srcs);   // T157: the restricted-mana ability it counted (Game#pay)
  if (base.alt) return base;
  const others = g.you.hand.filter(o => o !== spendOn && !o.def.isLand && o.def.cost);
  if (!others.length || !base.tap.length) return base;
  const score = plan => {
    const rest = srcs.filter(s => !plan.tap.includes(s.id));
    let n = 0;
    for (const o of others) if (planPayment(o.def.cost, plan.poolAfter, rest)) n++;
    return n;
  };
  let best = base, bestScore = score(base);
  for (const id of base.tap) {
    const alt = planPayment(cost, g.you.pool, srcs.filter(s => s.id !== id), ok);
    if (!alt) continue;
    const sc = score(alt);
    if (sc > bestScore) { best = alt; bestScore = sc; }
  }
  if (best !== base && g.constructor && g.constructor.planUsed) g.constructor.planUsed(best, srcs);
  return best;
}

/** Tap one mana source into the pool ahead of paying for something. Returns null, or the reason it can't. */
function tapForMana(g, obj, colour, ability) {
  let s = g.sources().find(x => x.obj === obj) || null;
  // (live 24 Dec, Ashnod's Altar: "Sacrifice a creature: Add {C}{C}." is no source Game#sources lists (a creature or permanent
  // outlet is the sacrifice engine's, Game#sacOutlets), so the person could never use it): the person picks what to sacrifice
  if (!s && obj.zone === 'battlefield' && g.sacOutlets) {
    const outs = g.sacOutlets({ artifacts: true }).filter(x => x.obj === obj && x.mana && !x.many);
    if (outs.length) {
      const o = outs[ability != null && outs[+ability] ? +ability : 0];
      const fod = g.bf.filter(x => x.zone === 'battlefield' && !x.phasedOut && F.matches(g, Object.assign({}, o.filter, { controller: null }), x, obj) && !(g.cantSacYours && g.cantSacYours(x)));
      if (!fod.length) return `${obj.def.name}: you have nothing it can sacrifice`;
      const [pick] = (fod.length === 1 && !g.isHuman ? fod : g.pilot.chooseSacrifice(g, fod, 1, obj)) || [];
      if (!pick || !fod.includes(pick)) return `${obj.def.name}: nothing sacrificed, no mana`;
      if (!g.useSacOutlet(o, pick)) return `${obj.def.name}: its mana ability can't be used now`;
      g.dirty();
      return null;
    }
  }
  if (!s || obj.zone !== 'battlefield') return `${obj.def.name} is not a mana source you can tap now`;
  // (P9c) A permanent with more than one mana ability (Game#sources `alts`): the person names one by its number (0 = the
  // first offered), or by a colour only another of them makes (Vivid Creek's "remove a charge counter: any color").
  // T122: a mana ability whose mana has a spending restriction (Game#sources `limited`: Cavern of Souls, Delighted Halfling, Ancient
  // Ziggurat) is one of them too, offered after the others: its mana goes into the pool with the restriction (mana.js tagUnit).
  const lim = (s.limited || []).map(l => l.own).filter(x => x && x.only && x.units.length);
  if ((s.alts && s.alts.length) || lim.length) {
    const all = (s.units.length ? [s] : []).concat(s.alts || [], lim), makes = (x, c) => x.units.some(u => u.includes(c)) || !!(x.linked && x.linked.colours.includes(c));
    if (ability != null && all[+ability]) s = all[+ability];
    else if (colour && !makes(s, String(colour).toUpperCase())) s = all.find(x => !(x.input || 0) && !(x.inputPips || []).length && makes(x, String(colour).toUpperCase())) || s;
    if (!s.units.length && all.length) s = all[0];
  }
  if ((s.input || 0) || (s.inputPips || []).length) return `${obj.def.name} needs mana put into it: the engine uses it when you pay`;
  if (!s.units.length) return `${obj.def.name} makes mana only for certain spells: the engine uses it when you pay for one`;
  let units = s.units.slice();
  if (colour) { const c = String(colour).toUpperCase(); units = (s.linked && s.linked.colours.includes(c) ? s.linked.build(c) : units).map(u => (u.includes(c) ? c : u)); }
  if (s.life) g.loseLife(s.life);
  if (s.extra) s.extra();
  if (s.oneShot) g.sacrifice(obj); else if (!s.noTap) obj.tapped = true;
  // T34: "A player of your choice adds {C}" / "Choose a player. That player adds …" (read/add_mana.js rd.to 'chosen'): the
  // person chooses who gets it (any player, 605.1a: no target); another player gets the mana unnarrowed (they choose its colour)
  const toChosen = rec => ((rec && (rec.a || rec).effects) || []).some(e => e && e.op === 'add_mana' && e.rd && e.rd.to === 'chosen');
  const mrecs = obj.def.manaAbilities || [];
  if (mrecs.length && mrecs.every(toChosen) && g.table && g.pilot.choosePlayerFor) {
    const seats = [g].concat(g.livingOpps()), who = g.pilot.choosePlayerFor(g, seats, 'adds the mana', { src: obj });
    const h = who && who !== g && who.game && !who.game.eliminated ? who.game : null;
    if (h) {
      const raw = s.units.map(u => M.tagUnit(u, M.srcRec(s)));   // T122: its restriction / snow go with it
      h.you.pool = h.you.pool.concat(raw);
      g.note(`tap ${obj.def.name} for mana: ${h.name} adds ${raw.map(u => (u.length > 1 ? '{' + u.split('').join('/') + '}' : '{' + u + '}')).join('')}`);
      if (!s.oneShot) g.manaTapped(s);
      g.dirty(); h.dirty();
      return null;
    }
  }
  units = units.map(u => M.tagUnit(u, M.srcRec(s)));   // T122: the mana keeps its restriction, snow source and rider in the pool
  g.you.pool = g.you.pool.concat(units);
  if (s.riders && g.manaRiders) g.manaRiders([s]);
  g.you.floatSrc = (g.you.floatSrc || []).concat(units.map(u => ({ u, obj, text: s.abilText || null })));     // where floating mana came from (Game#settleSpent; T342: which ability, Game#pay paidAbil)
  g.note(`tap ${obj.def.name} for mana (${units.map(u => (u.length > 1 ? '{' + u.split('').join('/') + '}' : '{' + u + '}')).join('')} floating${s.only ? ', to spend only as its ability says' : ''})`);
  if (!s.oneShot) g.manaTapped(s);
  g.dirty();
  return null;
}

module.exports = { kickerParts, kickerCosts, counterAims, spellAimVerb, countersAbility, stackAbilities, landHosts, substOf, substCands, substInfo, substReady, altInfo, altOf, altCost, emergeCands, offerCands, turnMark, ALT_LIVE, castInfo, faceName, countersSpell, noTargetReason, requiredTargets, targetable, legalActions, plain, unplayable, whyNotCast, whyNotAbility, payPlan, tapForMana, sorceryTiming, instantSpell, kickerCost, costText, quietly, castCandidates, slowAbility };
