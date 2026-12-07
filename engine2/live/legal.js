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

const { parseCost, cloneCost, planPayment } = require('../sim/mana');
const { keyOf } = require('./stream');
const F = require('../sim/filter');

const SORCERY_ABILITY = /\bactivate (?:this ability )?only as a sorcery\b|\bactivate only during your turn\b|^equip\b|^reconfigure\b|^station\b|^level up\b/i;
const ALT_LISTED = ['flashback', 'evoke', 'dash', 'blitz', 'spectacle', 'suspend', 'overload'];
/** Ability costs beyond mana, tap, life, counters and sacrifice that the engine pays (game.js activatable). */
const MODELLED_OTHER = /^tap (an untapped|another untapped|another) creature you control$|^tap (\w+) untapped ([a-z]+) you control$|^(exhaust|waterbend)$|^exert this (land|creature|artifact|permanent)$|^exile this (creature|artifact|enchantment|permanent|card)$|^exile (an?|one) ([a-z ]+?) cards? from your (graveyard|hand)$|^activate only if this creature attacked this turn\.?$/i;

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
function instantSpell(g, def) {
  if (!def) return false;
  if (def.types.has('instant') || def.keywords.has('flash')) return true;
  for (const o of g.bf) {
    const m = /\byou may cast ([a-z ]*?)spells as though they had flash\b/i.exec(o.def.text || '');
    if (!m) continue;
    const w = m[1].trim().toLowerCase();
    if (!w || (w.includes('creature') && def.isCreature) || (w.includes('noncreature') && !def.isCreature) || def.types.has(w.replace(/ $/, ''))) return true;
  }
  return false;
}

/** Run engine reads that might log "not modelled" without logging (the human seat collects them instead). */
function quietly(g, fn) {
  const was = g.quiet; g.quiet = (g.quiet || 0) + 1;
  try { return fn(); } finally { g.quiet = was; }
}

/** A spell that counters a spell (it is aimed at one on the stack as it is cast). */
const countersSpell = def => (def.statics || []).some(rec => ((rec.a && rec.a.effects) || []).some(e => e.op === 'counter_spell'));

// ── targets ─────────────────────────────────────────────────────────────────
// A spell with a required target can't be cast without a legal one (rule 601.2c). The ops whose single
// target is a permanent on the battlefield; "any target" damage can always aim at a player.
const TARGET_OPS = new Set(['destroy', 'exile', 'bounce', 'tuck', 'tap', 'untap', 'gain_control', 'pump', 'grant_keyword', 'put_counter', 'remove_counter', 'damage', 'fight']);
/** The effects of a spell that each need one permanent target to be cast at all. */
function requiredTargets(def) {
  const out = [];
  if (!def || def.isPermanent) return out;                                  // an Aura's host is chosen another way
  for (const rec of def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
    if (!TARGET_OPS.has(e.op) || !e.target || e.target.up_to) continue;
    const f = e.target.object, text = String(e.text || '');
    if (!f || f.all || f.or_self || (f.zone && f.zone !== 'battlefield') || (e.zone_from && e.zone_from !== 'battlefield')) continue;
    if (!/\btarget\b/i.test(text) || /\bup to\b|\bany (number|target)\b|\bor player\b|\bplayer or\b/i.test(text)) continue;
    out.push(e);
  }
  return out;
}
/** Could this permanent be the target of a spell the person casts? (Hexproof and protection only stop opponents.) */
function targetable(g, o) {
  if (!o || o.zone !== 'battlefield') return false;
  const h = o.home || g;
  if (h.hasKw(o, 'shroud')) return false;
  return h === g || !(h.hasKw(o, 'hexproof') || h.hasKw(o, 'protection'));
}
/** The reason `def` can't be cast now for want of a legal target, or null. */
function noTargetReason(g, def, obj) {
  if (def && g.table && countersSpell(def) && !g.table.stack.some(it => it.kind === 'spell' && it.obj && it.obj.zone === 'stack' && it.obj !== obj)) return `${def.name}: there is no spell on the stack to counter`;
  const need = requiredTargets(def);
  if (!need.length || !g.table) return null;
  const all = g.bf.concat(g.foreignBf());
  for (const e of need) {
    const f = e.target.object, theirs = f.controller === 'opp' || /\b(an opponent controls|you don'?t control)\b/i.test(String(e.text || '')), mine = f.controller === 'you';
    const pool = theirs ? g.foreignBf() : mine ? g.bf : all;
    const any = Object.assign({}, f, { controller: null });
    const ok = pool.some(o => targetable(g, o) && quietly(g, () => { try { return F.matches(g, any, o, obj); } catch (_) { return false; } }));
    if (!ok) return `${def.name}: there is no legal target for it (${String(e.text || e.op).replace(/\.$/, '').slice(0, 60)})`;
  }
  return null;
}

/** Every way to start casting a spell the person has: [{ obj, mode, def }]. */
function castCandidates(g) {
  const out = [], seen = new Set();
  const add = (obj, mode, extra) => { const k = obj.id + ':' + mode; if (seen.has(k)) return; seen.add(k); out.push(Object.assign({ obj, mode, def: mode === 'back' ? obj.def.backDef : obj.def }, extra || {})); };
  for (const o of g.you.hand) {
    if (!o.def.isLand) add(o, 'hand');
    const back = o.def.backDef;
    if (back && !back.isLand && (o.def.layout === 'modal_dfc' || o.def.layout === 'split' || o.def.layout === 'adventure') && !back.keywords.has('aftermath')) add(o, 'back');
    for (const a of o.def.alternative || []) if (ALT_LISTED.includes(a.name) && a.name !== 'flashback') add(o, a.name);
    // "If you control a commander, you may cast this spell without paying its mana cost" (Deflecting Swat, Deadly Rollick)
    if ((o.def.alternative || []).some(a => a.name === 'free_condition' && (!a.cost || /^\{0\}$/.test(a.cost)) && freeConditionMet(g, o, a))) add(o, 'free');
    // Morph / megamorph / disguise: face down for {3}, a nameless 2/2 (turned face up later for its cost).
    if (g.morphInfo && g.morphInfo(o.def)) add(o, 'facedown', { faceDown: true });
    // Foretell: exiled face down for {2} during your turn (a special action), cast on a later turn for the foretell cost.
    if ((o.def.alternative || []).some(a => a.name === 'foretell')) add(o, 'foretell_exile');
    // Prowl: once a creature sharing a type with it dealt combat damage to a player this turn.
    if (g.prowlCost && quietly(g, () => g.prowlCost(o))) add(o, 'prowl');
  }
  for (const o of g.you.command) if (o.isCommander || o === g.commander) {
    add(o, 'command');
    // A modal double-faced commander: either face may be cast from the command zone (the tax is owed either way).
    const back = o.def.backDef;
    if (back && !back.isLand && o.def.layout === 'modal_dfc') add(o, 'command_back');
  }
  for (const o of g.you.graveyard) {
    if ((o.def.alternative || []).some(a => a.name === 'flashback')) add(o, 'flashback');
    if (o.def.castSelfFrom && o.def.castSelfFrom.includes('graveyard') && !o.def.isLand) add(o, 'hand');
    const back = o.def.backDef;
    if (back && back.keywords.has('aftermath')) add(o, 'back', { exileAfter: true });
  }
  for (const o of g.you.exile) {
    if (o.foretold) { add(o, 'foretell'); continue; }
    if (o.def.isLand) continue;
    if (o.playableUntil >= g.turnSeq) add(o, 'exile');
    if (o.onAdventure) add(o, 'hand');
    if (o.def.castSelfFrom && o.def.castSelfFrom.includes('exile') && !o.stolen) add(o, 'hand');
  }
  quietly(g, () => { for (const c of g.castFromOptions()) add(c.obj, c.info && c.info.mode === 'free' ? 'free' : 'hand', { mark: c.mark, permit: c }); });
  return out;
}

/** The name of one face ("Sink into Stupor", not "Sink into Stupor // Soporific Springs"). */
const faceName = d => String((d && d.name) || '').split(' // ')[0];
const MODE_WORD = { facedown: 'face down', foretell: 'foretold', prowl: 'prowl', madness: 'madness', flashback: 'flashback', evoke: 'evoke', dash: 'dash', blitz: 'blitz', spectacle: 'spectacle', suspend: 'suspend', overload: 'overload', free: 'without paying its mana cost', exile: 'from exile' };
/**
 * g.castable for one way of casting, live modes included: 'command_back' is the back face of a modal double-faced
 * commander cast from the command zone (the sim casts it as 'back'; the commander tax is added here and counted when
 * it is cast: see the driver's castIntent).
 */
function castInfo(g, obj, mode) {
  if (mode !== 'command_back') return g.castable(obj, mode);
  if (obj.zone !== 'command') return null;
  const r = g.castable(obj, 'back');
  if (!r) return null;
  const cost = cloneCost(r.cost); cost.generic += 2 * g.you.commanderCasts;
  if (r.x && obj.def.backDef.cost && obj.def.backDef.cost.x) { /* X spells: the engine's own X already used the spare mana */ }
  const plan = g.planPay(cost, obj);
  if (!plan) return null;
  return Object.assign({}, r, { cost, plan, mode: 'back', commanderBack: true });
}

/** A "you may cast it without paying its mana cost if …" condition that holds now (read, never guessed). */
function freeConditionMet(g, obj, alt) {
  const t = String((alt.condition && alt.condition.text) || alt.text || '');
  if (/\bcontrol a commander\b/i.test(t)) return g.bf.some(o => o.isCommander || o === g.commander);
  if (!alt.condition) return false;
  return quietly(g, () => { try { return F.condition(g, alt.condition, { src: obj }) === true; } catch (_) { return false; } });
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
    if (!pool.some(o => targetable(g, o) && quietly(g, () => { try { return F.matches(g, any, o, obj); } catch (_) { return true; } }))) return `${obj.def.name}: there is no legal target for its ability (${t.replace(/\.$/, '').slice(0, 60)})`;
  }
  return null;
}

/** Lands the person could play now: [{ obj, back }]. */
function landCandidates(g) {
  if (!sorceryTiming(g) || g.you.landsPlayed >= g.landPlays()) return [];
  const out = [];
  const r = g.rules();
  for (const o of g.you.hand) {
    if (o.def.isLand) out.push({ obj: o });
    // a modal double-faced card with a land face: its back (a pathway land has two land faces: either one)
    if (o.def.backDef && o.def.backDef.isLand && o.def.layout === 'modal_dfc') out.push({ obj: o, back: true });
    else if (!o.def.isLand && o.def.backDef && o.def.backDef.isLand) out.push({ obj: o, back: true });
  }
  for (const o of g.you.exile) if (o.def.isLand && o.playableUntil >= g.turnSeq) out.push({ obj: o });
  const top = g.you.library[0];
  if (r.landsFromTop && top && top.def.isLand) out.push({ obj: top });
  if (r.landsFromGraveyard && (r.gyLandFree || g.gyLandKey !== g.turnKey)) for (const o of g.you.graveyard) if (o.def.isLand) out.push({ obj: o });
  return out;
}

function abilityRecs(g, obj) {
  const recs = obj.def.activated.slice();
  if (g.rules().grantActivated.length) for (const r of g.grantedAbilities(obj)) recs.push(r);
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
  const card = (x, zone) => ({ key: keyOf(x), name: x.def.name, zone: zone || x.zone });
  // Lands.
  if (sorcery) for (const l of landCandidates(g)) {
    const name = faceName(l.back ? l.obj.def.backDef : l.obj.def);
    out.push({ id: 'land:' + keyOf(l.obj) + (l.back ? ':back' : ''), type: 'play_land', card: card(l.obj), back: !!l.back, face: l.back ? 'back' : 'front', label: `Play ${name}${l.obj.zone !== 'hand' ? ' from your ' + l.obj.zone : ''}${l.back ? ' (land side)' : ''}`, cost: '', speed: 'sorcery', _: { obj: l.obj, back: !!l.back } });
  }
  // Spells.
  for (const c of castCandidates(g)) {
    // Face down it is a 2/2 creature spell (sorcery speed); foretelling is a special action any time you have priority on your turn.
    const special = c.mode === 'foretell_exile', fd = c.mode === 'facedown';
    const inst = special ? T.active === g : fd ? false : instantSpell(g, c.def);
    if (!inst && !sorcery) continue;
    const info = quietly(g, () => { try { return castInfo(g, c.obj, c.mode); } catch (_) { return null; } });
    if (!info) continue;
    if (!special && !fd && noTargetReason(g, c.def, c.obj)) continue;
    const xMax = !special && !fd && c.def && c.def.cost && c.def.cost.x ? info.x : 0;
    const kick = special || fd ? null : kickerCost(c.def);
    const name = faceName(c.def || c.obj.def);
    const modeTxt = c.mode === 'hand' || c.mode === 'back' ? (c.obj.zone !== 'hand' ? ' from your ' + c.obj.zone : '') : c.mode === 'command' || c.mode === 'command_back' ? ' from the command zone' : c.mode === 'exile' ? ' from exile'
      : fd ? ` face down (${info.morph || 'morph'})` : ' (' + (MODE_WORD[c.mode] || c.mode) + ')';
    const base = cloneCost(info.cost); if (xMax && c.def.cost.x) base.generic -= xMax * c.def.cost.x;
    out.push({ id: 'cast:' + keyOf(c.obj) + ':' + c.mode, type: 'cast', card: card(c.obj), mode: c.mode, face: c.mode === 'back' || c.mode === 'command_back' ? 'back' : 'front', label: special ? `Foretell ${name} (exile it face down)` : `Cast ${name}${modeTxt}`, cost: costText(base) + (xMax ? ' + {X}' : ''), speed: inst ? 'instant' : 'sorcery',
      x: xMax ? { min: 1, max: xMax } : undefined, kicker: kick ? costText(kick) : undefined, counters: !special && !fd && c.def && countersSpell(c.def) ? true : undefined, faceDown: fd || special ? true : undefined, _: { obj: c.obj, mode: c.mode, info, mark: c.mark, exileAfter: c.exileAfter } });
  }
  // Turning a face-down permanent face up: a special action, any time they have priority.
  for (const f of quietly(g, () => (g.faceUpOptions ? g.faceUpOptions() : []))) {
    const real = f.obj.faceDown.def;
    out.push({ id: 'act:' + keyOf(f.obj) + '#faceup', type: 'activate', card: { key: keyOf(f.obj), name: real.name, zone: 'battlefield' }, ability: 'faceup', label: `Turn ${faceName(real)} face up (${f.kind})`, cost: costText(f.cost), speed: 'instant', faceUp: true, _: { kind: 'faceup', obj: f.obj, opt: f } });
  }
  // Activated abilities of permanents.
  for (const obj of g.bf.slice()) {
    for (const rec of abilityRecs(g, obj)) {
      const text = String(rec.a.text || '');
      const slow = SORCERY_ABILITY.test(text) || !!rec.levelUp;
      if (slow && !sorcery) continue;
      const info = quietly(g, () => { try { return g.activatable(obj, rec); } catch (_) { return null; } });
      if (!info) continue;
      if (abilityNoTarget(g, obj, rec)) continue;
      out.push({ id: 'act:' + abilityId(obj, rec), type: 'activate', card: card(obj), ability: abilityId(obj, rec), label: `${obj.def.name}: ${text.slice(0, 80)}`, cost: costText(info.cost), speed: slow ? 'sorcery' : 'instant',
        x: info.x ? { min: 1, max: info.x } : undefined, _: { kind: 'ability', obj, rec, info } });
    }
    // Loyalty abilities: one per turn, at sorcery speed.
    if (sorcery && obj.def.loyaltyAbilities.length) for (const rec of quietly(g, () => g.loyaltyOptions(obj))) {
      out.push({ id: 'act:' + keyOf(obj) + '#L' + rec.loyalty + ':' + obj.def.loyaltyAbilities.indexOf(rec), type: 'activate', card: card(obj), ability: 'L' + obj.def.loyaltyAbilities.indexOf(rec), label: `${obj.def.name} (${rec.loyalty > 0 ? '+' : ''}${rec.loyalty}): ${String(rec.a.text || '').replace(/^[−+-]?\d+:\s*/, '').slice(0, 70)}`, cost: (rec.loyalty > 0 ? '+' : '') + rec.loyalty + ' loyalty', speed: 'sorcery', _: { kind: 'loyalty', obj, rec } });
    }
    // Crew: tap creatures with enough power (instant speed).
    if (obj.def.isVehicle && obj.def.crew && obj.crewedKey !== g.turnKey) {
      const pow = g.bf.filter(x => x !== obj && g.isCreature(x) && !x.tapped).reduce((n, x) => n + Math.max(0, g.chars(x).power), 0);
      if (pow >= obj.def.crew) out.push({ id: 'act:' + keyOf(obj) + '#crew', type: 'activate', card: card(obj), ability: 'crew', label: `Crew ${obj.def.name} (crew ${obj.def.crew})`, cost: `tap creatures with power ${obj.def.crew}`, speed: 'instant', crew: obj.def.crew, _: { kind: 'crew', obj } });
    }
    // A prepared creature's spell.
    if (obj.prepared && obj.def.prepDef) {
      const pd = obj.def.prepDef, inst = instantSpell(g, pd);
      const plan = (inst || sorcery) ? g.planPay(pd.cost) : null;
      if (plan) out.push({ id: 'act:' + keyOf(obj) + '#prep', type: 'activate', card: card(obj), ability: 'prepared', label: `Cast ${pd.name} (prepared on ${obj.def.name})`, cost: costText(pd.cost), speed: inst ? 'instant' : 'sorcery', _: { kind: 'prepared', obj, plan } });
    }
  }
  // Rooms: unlock a door (sorcery speed).
  if (sorcery) for (const u of quietly(g, () => g.unlockOptions())) out.push({ id: 'act:' + keyOf(u.obj) + '#unlock', type: 'activate', card: card(u.obj), ability: 'unlock', label: `Unlock ${u.locked.name}`, cost: costText(u.locked.cost), speed: 'sorcery', _: { kind: 'unlock', u } });
  // Abilities from the hand (cycling, channel) and the graveyard.
  for (const obj of g.you.hand) {
    for (const rec of obj.def.handAbilities) {
      const info = quietly(g, () => g.handActivatable(obj, rec));
      if (info) out.push({ id: 'act:' + keyOf(obj) + '#h' + (rec.idx != null ? rec.idx : 0), type: 'activate', card: card(obj), ability: 'h' + (rec.idx != null ? rec.idx : 0), label: `${obj.def.name} (from hand): ${String(rec.a.text || '').slice(0, 70)}`, cost: costText(info.cost), speed: 'instant', _: { kind: 'hand', obj, rec, info } });
    }
    const cyc = obj.def.keywords.get('cycling');
    if (cyc && !obj.def.handAbilities.length) {
      const cost = parseCost(cyc), plan = cost.x ? null : g.planPay(cost);
      if (plan) out.push({ id: 'act:' + keyOf(obj) + '#cycle', type: 'activate', card: card(obj), ability: 'cycling', label: `Cycle ${obj.def.name}`, cost: costText(cost), speed: 'instant', _: { kind: 'cycle', obj, cost, plan } });
    }
  }
  for (const obj of g.you.graveyard) {
    for (const rec of obj.def.gyAbilities) {
      const slow = SORCERY_ABILITY.test(String(rec.a.text || ''));
      if (slow && !sorcery) continue;
      const info = quietly(g, () => g.graveyardActivatable(obj, rec));
      if (info) out.push({ id: 'act:' + keyOf(obj) + '#g' + (rec.idx != null ? rec.idx : 0), type: 'activate', card: card(obj), ability: 'g' + (rec.idx != null ? rec.idx : 0), label: `${obj.def.name} (from graveyard): ${String(rec.a.text || '').slice(0, 70)}`, cost: costText(info.cost), speed: slow ? 'sorcery' : 'instant', _: { kind: 'graveyard', obj, rec, info } });
    }
  }
  if (sorcery) for (const k of quietly(g, () => g.graveyardKeywordOptions())) out.push({ id: 'act:' + keyOf(k.obj) + '#' + k.kind, type: 'activate', card: card(k.obj), ability: k.kind, label: `${k.kind[0].toUpperCase() + k.kind.slice(1)} ${k.obj.def.name}`, cost: costText(k.cost), speed: 'sorcery', _: { kind: 'gykw', opt: k } });
  return out;
}

/** The plain, JSON-safe view of an action list (no engine objects). */
function plain(actions) { return actions.map(a => { const o = Object.assign({}, a); delete o._; for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; }); }

/** Abilities the engine cannot run for the person (their costs are not modelled): [{ card, text, reason }]. */
function unplayable(g) {
  const out = [];
  for (const obj of g.bf) for (const rec of abilityRecs(g, obj)) {
    const c = rec.a.cost || {};
    if (c.untap_symbol || (c.other && !MODELLED_OTHER.test(String(c.other).trim())))
      out.push({ card: { key: keyOf(obj), name: obj.def.name }, text: String(rec.a.text || '').slice(0, 90), reason: 'cost not modelled: ' + (c.other || '{Q}') });
  }
  return out;
}

/** Kicker (not multikicker): the extra cost, or null. */
function kickerCost(def) {
  if (!def) return null;
  const k = def.keywords && def.keywords.get('kicker');
  let m = k && /(\{[^}]+\})+/.exec(k);
  if (!m) { const ac = (def.additional || []).find(a => a.kind === 'kicker'); m = ac && /(\{[^}]+\})+/.exec(ac.cost || ac.text || ''); }
  if (!m) { const t = /\bkicker ((?:\{[^}]+\})+)/i.exec(def.text || ''); m = t ? [t[1]] : null; }
  return m ? parseCost(m[0].toUpperCase()) : null;
}

// ── refusals ────────────────────────────────────────────────────────────────
const COLOR_NAME = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colourless' };
/** Why the mana is not there: "needs {2}{U}{U}; you have 3 mana (no blue source untapped)". */
function manaReason(g, cost, spendOn) {
  const srcs = g.sourcesFor(spendOn || null), have = g.available(spendOn || null), need = cost.generic + cost.pips.length;
  const units = g.you.pool.concat(srcs.flatMap(s => s.units));
  const missing = [...new Set(cost.pips.filter(p => !units.some(u => [...p].some(c => u.includes(c)))).flatMap(p => [...p]))];
  const short = need > have ? `you have ${have} mana available` : missing.length ? `no ${missing.map(c => COLOR_NAME[c] || c).join(' or ')} source untapped` : 'the colours do not work out';
  return `needs ${costText(cost)}; ${short}`;
}

/** The reason casting `obj` (in `mode`) is refused right now, or null when it is allowed. */
function whyNotCast(g, obj, mode) {
  const T = g.table, def = (mode === 'back' || mode === 'command_back') && obj.def.backDef ? obj.def.backDef : obj.def;
  const name = def.name;
  if (def.isLand) return `${name} is a land: play it instead`;
  const zoneOk = { hand: ['hand', 'graveyard', 'exile', 'library'], back: ['hand', 'graveyard', 'exile'], command: ['command'], command_back: ['command'], flashback: ['graveyard'], exile: ['exile'], foretell: ['exile'], free: ['graveyard', 'library', 'exile', 'hand'] }[mode] || ['hand'];
  if (!zoneOk.includes(obj.zone)) return `${name} is in your ${obj.zone}, not somewhere you can cast it from${mode !== 'hand' ? ' that way' : ''}`;
  if (!instantSpell(g, def) && !sorceryTiming(g)) {
    if (T.active !== g) return `${name} is a sorcery-speed spell: only in your own main phase`;
    if (T.stack.length) return `${name} is a sorcery-speed spell: the stack must be empty`;
    return `${name} is a sorcery-speed spell: only in a main phase`;
  }
  if (def.noCost && mode !== 'flashback' && mode !== 'suspend' && mode !== 'free') return `${name} has no mana cost: it can only be cast another way`;
  for (const r of def.restrictions || []) if (r.kind === 'cast_only_if') return `${name}: ${String(r.text || 'a casting restriction').slice(0, 80)} (the engine does not check this — cast it by hand)`;
  if (T.cantCast(g, obj)) { const l = T.locksOn(g).find(x => /silence|sorcery_only|no_even/.test(x.l.kind)); return `you can't cast ${name} now${l ? ' (' + l.o.def.name + ')' : ''}`; }
  const nt = noTargetReason(g, def, obj);
  if (nt) return nt;
  let cost;
  if (mode === 'command_back') {                       // the back face's cost, plus the commander tax
    const front = obj.def; obj.def = front.backDef;
    try { cost = quietly(g, () => g.spellCost(obj, 'hand')); } finally { obj.def = front; }
    cost.generic += 2 * g.you.commanderCasts;
  } else cost = quietly(g, () => g.spellCost(obj, mode));
  if (cost.life && cost.life >= g.you.life) return `${name} costs ${cost.life} life and you have ${g.you.life}`;
  for (const ac of def.additional || []) {
    if (ac.kind === 'kicker' || /you may/i.test(ac.text || '')) continue;
    const n = ac.n || 1;
    if (ac.kind === 'discard' && g.you.hand.filter(o => o !== obj).length < n) return `${name} needs you to discard ${n} other card${n === 1 ? '' : 's'}`;
    if (ac.kind === 'pay_life' && g.you.life <= n) return `${name} needs ${n} life`;
    if (ac.kind === 'sacrifice') continue;
    if (!['discard', 'pay_life', 'sacrifice'].includes(ac.kind)) return `Engine can't pay ${name}'s additional cost (${String(ac.text || ac.kind).slice(0, 60)}) — cast it by hand`;
  }
  if (cost.x) { const spare = g.available(obj) - cost.generic - cost.pips.length; if (spare < cost.x) return `${name}: X must be at least 1 — ${manaReason(g, Object.assign(cloneCost(cost), { generic: cost.generic + cost.x }), obj)}`; }
  if (!g.planPay(cost, obj)) return `${name} ${manaReason(g, cost, obj)}`;
  return null;
}
function whyNotAbility(g, obj, rec) {
  const a = rec.a, c = a.cost || {}, name = obj.def.name;
  if (obj.zone !== 'battlefield') return `${name} is not on the battlefield`;
  if (SORCERY_ABILITY.test(String(a.text || '')) && !sorceryTiming(g)) return `${name}'s ability is sorcery-speed: only in your own main phase with an empty stack`;
  if (c.untap_symbol || (c.other && !MODELLED_OTHER.test(String(c.other).trim()))) return `Engine can't play ${name}'s ability (its cost "${c.other || '{Q}'}" is not modelled) — do it by hand`;
  if (c.tap && obj.tapped) return `${name} is tapped`;
  const nt = abilityNoTarget(g, obj, rec);
  if (nt) return nt;
  if (c.tap && obj.def.isCreature && obj.sick && !g.hasKw(obj, 'haste')) return `${name} has summoning sickness ({T} abilities wait a turn)`;
  if (c.remove_counter && !((obj.counters || {})[c.remove_counter] > 0)) return `${name} has no ${c.remove_counter} counter to remove`;
  if (c.life && g.you.life <= c.life) return `${name}'s ability costs ${c.life} life`;
  obj.used = obj.used || {};
  if (a.activation_limit === 'once_each_turn' && obj.used['a' + rec.idx] === g.turnKey) return `${name}'s ability can be used once each turn`;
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
  if (srcFilter) srcs = srcs.filter(srcFilter);
  const base = planPayment(cost, g.you.pool, srcs);
  if (!base) return null;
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
    const alt = planPayment(cost, g.you.pool, srcs.filter(s => s.id !== id));
    if (!alt) continue;
    const sc = score(alt);
    if (sc > bestScore) { best = alt; bestScore = sc; }
  }
  return best;
}

/** Tap one mana source into the pool ahead of paying for something. Returns null, or the reason it can't. */
function tapForMana(g, obj, colour) {
  const s = g.sources().find(x => x.obj === obj) || null;
  if (!s || obj.zone !== 'battlefield') return `${obj.def.name} is not a mana source you can tap now`;
  if ((s.input || 0) || (s.inputPips || []).length) return `${obj.def.name} needs mana put into it: the engine uses it when you pay`;
  if (!s.units.length) return `${obj.def.name} makes mana only for certain spells: the engine uses it when you pay for one`;
  let units = s.units.slice();
  if (colour) { const c = String(colour).toUpperCase(); units = units.map(u => (u.includes(c) ? c : u)); }
  if (s.life) g.loseLife(s.life);
  if (s.oneShot) g.sacrifice(obj); else obj.tapped = true;
  g.you.pool = g.you.pool.concat(units);
  g.note(`tap ${obj.def.name} for mana (${units.map(u => (u.length > 1 ? '{' + u.split('').join('/') + '}' : '{' + u + '}')).join('')} floating)`);
  g.dirty();
  return null;
}

module.exports = { castInfo, faceName, MODELLED_OTHER, countersSpell, noTargetReason, requiredTargets, targetable, legalActions, plain, unplayable, whyNotCast, whyNotAbility, payPlan, tapForMana, sorceryTiming, instantSpell, kickerCost, costText, quietly, castCandidates, SORCERY_ABILITY };
