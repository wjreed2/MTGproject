'use strict';
// P17: does a search (read/search_library.js e.rd) find a land? (a land card, a basic land card, a Forest card …)
const searchFindsLand = e => { if (!e || e.op !== 'search_library') return false; const rd = e.rd || require('./read/search_library').read(e, null, null); return !!(rd && rd.find && rd.find.alts && rd.find.alts.some(a => a.types.includes('land') || a.subs.some(x => require('./read/search_library').BASIC_TYPES.includes(x)))); };
const RKWp = require('./read/keyword');   // P38c: what an Aura enchants (rdKw.enchant)
const RS = require('./read/restriction');
// (a211 g2: Child of Alara at -56 life, kept in the game by Darksteel Angel's "You can't lose the game", played no land and cast
// nothing for fourteen turns: every life gate read a toll of 0 as lethal) life that can't change, or a total already at 0 or less at a
// table that still has us in the game: no loss of life costs us anything more, so the life gates are moot
const lossMoot = g => !!(g.lifeFrozen?.() || (g.table && g.you && g.you.life <= 0 && !g.eliminated));
const RAA = require('./read/any_activate');   // T158: "Any player may activate this ability"
const RM = require('./read/add_mana');
const RA = require('./read/activated');   // P11: ability costs read once (a.rd)
const RD_CS = require('./read/counter_spell');   // (chooseCounter taxPaid: a counter's "unless its controller pays")
const RGC = require('./read/gain_control');   // (swapTwoGain: an exchange of two targets, rd.two)
const minusSelf = (r, d) => RA.read(r.a, d).parts.some(p => p.k === 'counter_self' && p.kind === '-1/-1');   // "Put a -1/-1 counter on this creature"
// Counters that hurt the permanent's controller (removing them helps that player).
const COUNTERS_BAD = new Set(['-1/-1', 'stun', 'time', 'bounty', 'doom', 'ice']);
// engine2/sim — the default goldfish pilot. A deliberately simple, deterministic policy:
// hit land drops, ramp early, land the commander, then spend mana on the best things in
// hand, use abilities, and attack with everything.
//
// It never makes a sacrifice-for-value play, never holds mana, and treats interaction
// (removal, counters, sweepers) as dead cards — see docs/27-goldfish-sim.md for the full
// list of what it does not do. The kernel calls only the functions exported in `makePilot`,
// so a smarter policy (or a human at a table UI) can replace it wholesale.

const effects = require('./effects');
const F = require('./filter');
/** T120: a mode (an effect list) that destroys / exiles / bounces / tucks ONE target permanent, with a permanent of an opponent's
 *  it can take: worth taking (effects.estimate scores targeted removal 0, so "choose one or more" (Casualties of War) and spree
 *  (Requisition Raid) left those modes out with targets in front of them). */
const REMOVAL_OPS = new Set(['destroy', 'exile', 'bounce', 'tuck']);
const TAKE_OPS = new Set(['destroy', 'exile', 'bounce', 'tuck', 'gain_control']);
/** Online decks 24 Dec (Saw in Half on an opponent's Talrand: they kept a 1/1 Talrand): removal whose target's controller
 *  gets copies of it back is aimed at a creature of our own, one worth copying. */
const COPIES_BACK = /\bits controller creates (?:a|an|two|three|\d+) tokens? that (?:are|is a|'s a) cop(?:y|ies) of that creature\b/i;
const copiesBack = d => !!d && COPIES_BACK.test(String(d.text || ''));
/** Our creature for such a spell: not a token or a legend (the copies would die to the legend rule), with an enters or dies
 *  trigger worth having twice; null when there is none. `cands` null: any of ours. */
/** Whether an ability's effect text (after its cost) is about the source itself: "This creature …", "~ …", its name or first name. */
function selfSubject(text, obj) {
  const t = String(text || '').replace(/^[^:"]*:\s*/, '').trim(), nm = String((obj && obj.def && obj.def.name) || '').split(' // ')[0];
  if (/^(?:this (?:creature|permanent|artifact|land)|~)(?=\s|$)/i.test(t)) return true;
  return !!nm && [nm, nm.split(',')[0]].some(n => n && t.toLowerCase().startsWith(n.toLowerCase() + ' '));
}
function copyBackPick(g, cands) {
  const worth = o => (o.def.triggers || []).reduce((s, r) => s + (r.a && r.a.trigger && /^(?:etb|dies)$/.test(r.a.trigger.event || '') ? Math.max(0, effects.estimate(g, r.a.effects || [], {})) : 0), 0);
  const own = (cands || g.bf).filter(o => o.zone === 'battlefield' && !g.isForeign(o) && g.isCreature(o) && !o.isToken && !o.def.isLegendary && !g.hasKw(o, 'shroud') && !g.hasKw(o, 'indestructible') && worth(o) > 0);
  return own.sort((a, b) => worth(b) - worth(a))[0] || null;
}
function removalHits(g, o, src) {
  if (!g.foreignBf || !Array.isArray(o) || !o.length) return false;
  // T326 (Sawblade Slinger): "this creature fights target <kind> an opponent controls": worth it when the source kills one of
  // theirs the fight may target and lives (read/fight.js vs 'opp' / vsSub)
  if (o.length === 1 && o[0] && o[0].op === 'fight' && src && src.def && (src.zone === 'battlefield' || src.zone === 'stack')) {   // (its ETB's modes are chosen as it enters)
    let rd = o[0].rd && !o[0].rd.unread ? o[0].rd : null; if (!rd) try { rd = require('./read/fight').read(o[0], { text: String(src.def.text || '') }, src.def); } catch (_) { rd = null; }
    if (!rd || rd.unread || rd.who !== 'self' || rd.vs !== 'opp') return false;
    const me = src.zone === 'battlefield' ? (src.home || g).chars(src) : { power: +src.def.basePower || 0, toughness: +src.def.baseToughness || 0 }, pw = Math.max(0, me.power || 0);
    return g.foreignBf().some(p => { const h = p.home || g; if (p.zone !== 'battlefield' || !h.isCreature(p) || (rd.vsSub && !F.subsOf(h, p).includes(rd.vsSub))) return false;
      const c = h.chars(p); return c.toughness - (p.damage || 0) <= pw && Math.max(0, c.power || 0) < me.toughness - (src.damage || 0); });
  }
  return o.every(x => x && REMOVAL_OPS.has(x.op) && x.target && x.target.n_targets && x.target.object && x.target.object.controller !== 'you' && !x.target.object.all && !x.target.object.zone && (!x.zone_from || x.zone_from === 'battlefield'))
    && (taken => o.every(x => g.foreignBf().some(p => p.zone === 'battlefield' && !taken.has(p) && F.matches(p.home || g, Object.assign({}, x.target.object, { controller: null }), p, src) && effects.legalTarget(g, p, { src }))))(stackTaken(g));   // (house C18: not one an item of ours on the stack already takes)
}
/** house C68 (Rampant Growth, Nature's Lore and four fetch lands spent with every such land already out of the library): does a
 *  search of our own library for a land (searchFindsLand) still have a card to find? A player knows their own deck list. */
function landLeftFor(g, e, src) {
  if (!e || e.op !== 'search_library' || !g.you || !g.you.library) return true;
  const RSL = require('./read/search_library'); let rd = e.rd; if (!rd) try { rd = RSL.read(e, null, null); } catch (_) { rd = null; }
  if (!rd || !rd.find || (rd.whose && rd.whose !== 'you')) return true;
  try { return g.you.library.some(c => RSL.fits(rd.find, c.frontDef || c.def, { selfName: src && src.def ? src.def.name : '' })); } catch (_) { return true; }
}
/** A search of our own library (no mana-value count, no other player's) with no card in it that fits now. */
function searchEmpty(g, e, src) {
  const RSL = require('./read/search_library'); let rd = e.rd; if (!rd) try { rd = RSL.read(e, null, null); } catch (_) { rd = null; }
  if (!rd || !rd.find || (rd.whose && rd.whose !== 'you') || (rd.zones && rd.zones.some(z => z !== 'library')) || rd.find.mv || !g.you || !g.you.library) return false;
  try { return !g.you.library.some(c => RSL.fits(rd.find, c.frontDef || c.def, { selfName: src && src.def ? src.def.name : '' })); } catch (_) { return false; }
}
/** A search of our own library for a card whose mana value a count bounds ("less than or equal to the number of creature cards in
 *  your graveyard", Mausoleum Secrets): true when no card in it fits with that count as it is now. */
function countedTutorEmpty(g, e, src) {
  const RSL = require('./read/search_library'); let rd = e.rd; if (!rd) try { rd = RSL.read(e, null, null); } catch (_) { rd = null; }
  const m = rd && rd.find && rd.find.mv;
  if (!m || !m.amt || m.amt.kind !== 'variable' || (rd.whose && rd.whose !== 'you') || !g.you || !g.you.library) return false;
  let n; try { n = F.quantity(g, m.amt, { src }, null); } catch (_) { return false; }
  if (n == null || isNaN(+n)) return false;
  try { return !g.you.library.some(c => RSL.fits(rd.find, c.frontDef || c.def, { selfName: src && src.def ? src.def.name : '', mv: +n })); } catch (_) { return false; }
}
/** Does a search of our own library (house C14) have a card of mana value `minMv` or more to find? */
function tutorFinds(g, e, src, minMv) {
  const RSL = require('./read/search_library'); let rd = e.rd; if (!rd) try { rd = RSL.read(e, null, null); } catch (_) { rd = null; }
  if (!rd || !rd.find || !g.you || !g.you.library) return false;
  try { return g.you.library.some(c => ((c.frontDef || c.def).mv || 0) >= minMv && RSL.fits(rd.find, c.frontDef || c.def, { selfName: src && src.def ? src.def.name : '' })); } catch (_) { return false; }
}
/** house C18 (two Silverback Elders' triggers both destroying the same artifact, the second doing nothing): the permanents our own
 *  spells and abilities on the stack already destroy, exile, return or tuck (each effect's chosen targets). */
// mix184 g37 (Kogla, the Titan Ape's enters fight made twice by Gandalf the White: both fought The Traveler, the second fizzled): a fight
// of ours on the stack takes its target from a damage pick (a fight's target is asked as 'damage'), as a pending removal does
const FIGHT_OPS = new Set([...REMOVAL_OPS, 'fight']);
function stackTaken(g, ops) {
  const out = new Set();
  if (!g.table || !Array.isArray(g.table.stack)) return out;
  for (const it of g.table.stack) { if (!it || it.g !== g || !it.ctx || !it.ctx.picked) continue;
    for (const [e, xs] of it.ctx.picked) if (e && (ops || REMOVAL_OPS).has(e.op)) for (const x of [].concat(xs || [])) if (x && !x.kind && x.zone === 'battlefield') out.add(x); }
  return out;
}
/** tw a37 game 37 (four Uchuulon end-step triggers, "exile up to one target card from a graveyard", all at the same Bane of Progress
 *  with over a hundred cards in the graveyards: three fizzled): the graveyard cards our own spells and abilities on the stack already target. */
function stackGyTaken(g) {
  const out = new Set();
  if (!g.table || !Array.isArray(g.table.stack)) return out;
  for (const it of g.table.stack) { if (!it || it.g !== g || !it.ctx || !it.ctx.picked) continue;
    for (const [, xs] of it.ctx.picked) for (const x of [].concat(xs || [])) if (x && !x.kind && x.zone === 'graveyard') out.add(x); }
  // (a202 game 7: Body Double on the stack, "enter as a copy of any creature card in a graveyard"; the Armored Scrapgorger tapped to
  // pay for it exiled the one creature card there, and Body Double died a 0/0): the cards a permanent spell of ours on the stack
  // may copy from a graveyard (no target: chosen as it enters) count as taken too
  for (const it of g.table.stack) { const o = it && it.kind === 'spell' && it.g === g && it.obj; if (!o || !o.def || !o.def.isPermanent) continue;
    for (const r of o.def.replacements || []) { const k = RULES.classifyReplacement(r); if (!k || k.kind !== 'clone' || !k.gy) continue;
      for (const h of k.gy === 'you' ? [g] : g.table.games.filter(x => !x.eliminated)) for (const c of h.you.graveyard) {
        let ok = false; try { ok = F.matches(h, Object.assign({}, k.filter, { controller: null, other: false }), c, o); } catch (_) { ok = false; }
        if (ok) out.add(c); } } }
  return out;
}
/** house C53 (Clash of the Eikons: a 2/2 sent to fight a 2/4, which lived): "target creature you control fights target creature
 *  <not yours>" kills nothing when our strongest creature (the one effects.js's fight sends) cannot kill any creature the fight
 *  may aim at. false then; true when it kills one, or when the fight is another shape (not judged here). */
function fightKills(g, e, d) {
  if (!e || e.op !== 'fight' || !g.foreignBf) return true;
  let rd = e.rd && !e.rd.unread ? e.rd : null; if (!rd) try { rd = require('./read/fight').read(e, { text: String((d && d.text) || '') }, d); } catch (_) { rd = null; }
  if (!rd || rd.unread || (rd.who !== 'target_own' && rd.who !== 'target_any') || (rd.vs !== 'opp' && rd.vs !== 'not_yours') || rd.random || rd.mutual === 'mutual') return true;
  const own = g.bf.filter(o => o.zone === 'battlefield' && g.isCreature(o) && !g.hasKw(o, 'shroud'));
  if (!own.length) return false;
  const stat = rd.stat === 'toughness' ? 'toughness' : 'power';
  const me = own.slice().sort((x, y) => Math.max(0, g.chars(y)[stat]) - Math.max(0, g.chars(x)[stat]))[0], pw = Math.max(0, g.chars(me)[stat] || 0);
  if (pw <= 0) return false;
  const dt = g.chars(me).keywords.has('deathtouch');
  return g.foreignBf().some(o => { const h = o.home || g; if (o.zone !== 'battlefield' || o.phasedOut || !h.isCreature(o) || h.hasKw(o, 'hexproof') || h.hasKw(o, 'shroud') || h.hasKw(o, 'indestructible')) return false;
    return dt || h.chars(o).toughness - (o.damage || 0) <= pw; });
}
const { parseCost } = require('./mana');
/** tw a184 g32 (Gemcutter Buccaneer: "Treasures you control are Equipment … equip Pirate {1}"): seven equips paid by sacrificing the
 *  Treasures being equipped, one +2/+0 left of seven Treasures. Would paying `cost` sacrifice the Equipment itself or another
 *  Equipment of ours (a sacrifice mana source, Game#sources oneShot)? */
function payBurnsGear(g, cost, obj) {
  if (!cost || !((cost.generic || 0) + ((cost.pips || []).length))) return false;
  const plan = g.planPay(cost); if (!plan || !plan.tap) return false;
  const by = new Map(g.sources().map(s => [s.id, s]));
  return plan.tap.some(id => { const s = by.get(id), o = s && s.obj;
    return !!(o && s.oneShot && !s.handCard && o.zone === 'battlefield' && (o === obj || o.def.isEquipment || F.hasSub(g, o, 'Equipment'))); });
}
const RULES = require('./rules');
const WARD = require('./ward');

const ENGINE_ROLES = ['card_draw', 'token_maker', 'wincon', 'anthem', 'tribal_lord', 'cost_reducer', 'extra_combat', 'copy', 'tutor'];
const RAMP_ROLES = ['ramp', 'mana_rock', 'mana_dork'];

/**
 * Tunable judgment calls, with what each default means.
 *   lead        bonus for sending an attacker at the most dangerous player (0 = spread attacks evenly)
 *   guard       how seriously the swing back is taken (0 = never hold blockers home, >1 = keep a margin)
 *   trade       how much better than the attacker a blocker must be before attacking into it is fine (lower = more willing to trade)
 *   combo       weight on digging for and casting the deck's combo pieces
 *   removal     how valuable a target must be before removal is spent on it (higher = pickier)
 *   sweep       how far behind on board before a sweeper is cast (lower = sooner)
 *   reserve     1 = hold mana up for counterspells, protection and tricks; 0 = always tap out
 *   mull        0 = keep any 2–5 land hand, 1 = want an early play, 2 = only 3–4 landers on seven
 *   commander   cast priority of the commander (ramp is ~85, other permanents 50–83)
 *   ramp        shift in the cast priority of ramp
 *   chump       life margin under which spare tokens chump big attackers (0 = only when lethal)
 *   blockTrade  how much better the attacker must be than the blocker to trade with it (lower = trade more)
 *   aimLead     removal: extra worth of a permanent of the most dangerous opponent (playerThreat)
 *   aimFoe      removal: extra worth of a creature of an opponent who attacked us on their last turn
 *   holdBelow   with reserve on: the mana held up only stops spells cast below this priority (1000 = every spell; the commander
 *               is 95, ramp ~85, other permanents 50–83)
 *   bluff       chance, per turn, of leaving mana up with no instant to back it (a bluff): only on a turn whose plays are all
 *               below priority 60, 2 mana, from 4 lands. Read only by a person at the live table (no AI seat reads open mana),
 *               so 0 for simulations; the live table sets it for its AI seats (engine2/live/driver.js).
 *   wary        reading open mana: from this counterspell risk (counterRisk, 0–1) up, the key spell of the turn (the commander,
 *               a non-ramp spell of mana value 4+) is cast after the other spells; from this removal risk (removalRisk) up, an
 *               Aura for a creature of ours waits for a turn the opponents cannot answer it (0 = off)
 *   overext     the dossier: with this many creatures out, the bigger board, and an opponent who has cast a sweeper this game
 *               with cards in hand, further creatures stay in hand to rebuild with (0 = off)
 */
const PARAM_DEFAULTS = { lead: 7, guard: 1, trade: 1, combo: 1, removal: 1, sweep: 10, reserve: 0, mull: 1, commander: 95, ramp: 0, chump: 12, blockTrade: 1, aimLead: 5, aimFoe: 4, holdBelow: 1000, bluff: 0, wary: 0, overext: 0 };   // aim 5/4: +0.6 pts over the verified pool (21 Dec A/B, 800 games; 2/0 before; 8/8 +0.1)
const PARAM_CANDIDATES = { lead: [0, 15], guard: [0, 1.5], trade: [0.5, 2], combo: [0.3, 2], removal: [0.6, 1.5], sweep: [0, 25], reserve: [1], mull: [0, 2], commander: [70], ramp: [-35], chump: [0, 20], blockTrade: [0.6, 1.6] };

/** What a creature is worth keeping (chooseKeep / chooseKeepPower): commander first, then size and abilities; tokens a little less. */
function keepVal(g, o) {
  const ch = g.chars(o), d = o.def;
  return Math.max(1, (o.isCommander ? 40 + 6 * g.you.commanderCasts : 0) + ch.power + ch.toughness + 2 * ch.keywords.size + 3 * (d.triggers.length + d.activated.length + d.statics.length + d.manaAbilities.length) + (o.isToken ? -2 : 0));
}
/**
 * How the AI casts a card from its hand: for nothing when the card says it may ("If you control a commander, you may cast
 * this spell without paying its mana cost": Fierce Guardianship, Deadly Rollick, Flawless Maneuver, Deflecting Swat) and
 * its condition holds now (Game#castable 'free_condition' reads the condition), otherwise for its cost.
 */
// house C11 / tw r3 game 33 (Pact of Negation cast in response on turn 2 with one land: lost at the next upkeep): "at the beginning
// of your next upkeep, pay <cost>. If you don't, you lose the game" with fewer lands and mana permanents than that cost
function pactUnpayable(g, d) {
  const m = d && /\bat the beginning of your next upkeep, pay ((?:\{[^}]+\})+)\. if you don'?t, you lose the game\b/i.exec(String(d.text || ''));
  if (!m) return false;
  const c = parseCost(m[1].toUpperCase()), need = (c.generic || 0) + (c.pips || []).length;
  // (a308 game 59: Slaughter Pact cast with a Swamp, an Arcane Signet and a tapped Mana Vault, "This artifact doesn't untap during
  // your untap step": two sources at the upkeep for {2}{B}, the game lost): a tapped source that does not untap is none
  const stays = o => o.tapped && /\bdoesn'?t untap during your untap step\b/i.test(String(o.def.text || ''));
  let srcs = g.bf.filter(o => o.zone === 'battlefield' && !o.isToken && (o.def.isLand || (o.def.manaAbilities || []).length > 0) && !stays(o));
  // (a306 seed-77306 g84, Pact of Negation cast with seven tapped Islands under our own Winter Orb, "As long as Winter Orb is untapped,
  // players can't untap more than one land during their untap steps"): what the untap caps on us (Game#_untapCapHeld) leave tapped
  // that is tapped now stays out of the payment
  const caps = []; for (const h of g.table ? g.table.games.filter(x => !x.eliminated) : [g]) for (const s0 of h.bf) { if (s0.neutered || s0.faceDown || s0.phasedOut) continue;
    let cs = []; try { cs = RS.rdr(s0.def).untapCaps || []; } catch (_) { cs = []; }
    for (const c of cs) { if (c.choose || (c.whileUntapped && s0.tapped) || (c.who === 'opps' ? h === g : c.who === 'you' ? h !== g : false)) continue; caps.push(c); } }
  if (caps.length) { let tapped = srcs.filter(o => o.tapped);
    const isK = (o, k) => k === 'permanent' || (k === 'land' ? !!o.def.isLand : k === 'creature' ? g.isCreature(o) : o.def.types.has(k));
    for (const c of caps) { const hit = tapped.filter(o => isK(o, c.kind) && !(c.nonbasic && o.def.supertypes && o.def.supertypes.has('basic'))); const stay = new Set(hit.slice(+c.n || 0)); tapped = tapped.filter(o => !stay.has(o)); }
    srcs = srcs.filter(o => !o.tapped).concat(tapped); }
  if (srcs.length < need) return true;
  // …and enough of them make each colour it names ({3}{U}{U}: two blue sources)
  const cols = {}; for (const p of c.pips || []) if (typeof p === 'string' && /^[WUBRG]$/.test(p)) cols[p] = (cols[p] || 0) + 1;
  // (a305 seed-77405 g60, Slaughter Pact cast with two Mountains and Phyrexian Tower, "{T}, Sacrifice a creature: Add {B}{B}": a creature
  // outlet is the sacrifice engine's, never planned as mana (Game#sources), so the upkeep's {2}{B} found no black): a colour only a
  // mana ability that sacrifices a creature makes is not a source of it
  const sacOnly = (o, k) => { const ms = (o.def.manaAbilities || []).map(r => (r && r.a) || r).filter(Boolean); if (!ms.length) return false;
    const makes = a => (a.effects || []).some(e => e && e.op === 'add_mana' && String(e.mana || '').toUpperCase().includes(k));
    const creatureSac = a => { const sc = a.cost && a.cost.sacrifice; return !!sc && [].concat(sc.types || []).includes('creature') && !/^this\b/i.test(sc.text || ''); };
    return ms.some(a => makes(a) && creatureSac(a)) && !ms.some(a => makes(a) && !creatureSac(a)); };
  for (const [k, n] of Object.entries(cols)) { let have = 0; for (const o of srcs) { let ps; try { ps = g.landProduces(o); } catch (_) { ps = null; } if ((!ps || !ps.length || ps.includes(k)) && !sacOnly(o, k)) have++; } if (have < n) return true; }
  return false;
}
// a4 (t175 Demonic Counsel with delirium fetched Lord of the Pit with no other creature: 7 damage to us each upkeep): a permanent's own
// upkeep toll, "At the beginning of your upkeep, sacrifice <a / another / two> <noun> [other than this creature]. If you can't, this
// creature deals N damage to you / you lose N life" (Lord of the Pit, Demon, Rust Elemental, Xathrid Demon; Minion of Leshrac's "deals N
// damage to you unless you sacrifice …"), or a bare "this creature deals N damage to you" / "you lose N life" (Juzám Djinn, Witch Hunt,
// Shauku): the life it takes each turn when there is nothing to feed it, a creature a turn when there is. null: no toll; -1: not worth
// casting; else the points off its priority
function upkeepToll(g, obj) {
  const d = obj && obj.def; if (!d || !d.isPermanent || !g.you) return null;
  const nm = String(d.name || '').split(' // ')[0].toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const self = '(?:this (?:creature|artifact|enchantment|permanent)|~|it|' + (nm || '~') + ')';
  const t = String(d.text || '').toLowerCase().replace(/\s+/g, ' ');
  const head = /(?:^|\n|\. |\/ )at the beginning of your upkeep, ([^]*?)(?=\n|$)/.exec(String(d.text || '').toLowerCase());
  if (!head) return null;
  const w = head[1].trim(), life = Math.max(1, g.you.life || 1);
  const hurt = s => { const m = new RegExp('(?:' + self + ' deals (\\d+) damage to you|you lose (\\d+) life)').exec(s); return m ? +(m[1] || m[2]) : null; };
  const NUM = { a: 1, an: 1, another: 1, two: 2, three: 3 };
  // the sacrifice toll: what can feed it now (ours, not it)
  const sm = new RegExp('^sacrifice (a|an|another|two|three) ([a-z]+?)s?(?: other than ' + self + ')?(?:, then [^.]*)?\\. if you can\'?t(?: sacrifice [^,]*)?, ([^.]*)').exec(w)
    || (m => m && [m[0], m[3], m[4], m[1] + ' ' + (m[2] || '')])(new RegExp('^((?:' + self + ' deals \\d+ damage to you|you lose \\d+ life))( and [^.]*?)? unless you sacrifice (a|an|another|two) ([a-z]+?)s?(?: other than ' + self + ')?\\b').exec(w));
  if (sm) {
    const k = NUM[sm[1]] || 1, noun = sm[2], n = hurt(sm[3]); if (n == null) return null;
    const fits = o => o !== obj && o.zone === 'battlefield' && !o.phasedOut && (noun === 'creature' ? g.isCreature(o) : noun === 'permanent' ? true : (o.def.types && o.def.types.has(noun)) || (o.def.subLc || []).includes(noun));
    const have = g.bf.filter(o => (o.home || g) === g && fits(o)).length;
    if (have >= k) return 15;
    return n >= 4 || n * 5 >= life ? -1 : 6 * n;
  }
  // a bare toll, nothing given with it ("you draw a card and you lose 1 life" is a price, not a toll)
  const bm = new RegExp('^(?:' + self + ' deals (\\d+) damage to you|you lose (\\d+) life)\\.?$').exec(w);
  if (bm) { const n = +(bm[1] || bm[2]); return n * 5 >= life ? -1 : 4 * n; }
  return null;
}
// mix207 g10 (Earthquake X=5 cast from Outpost Siege's exile at 2 life): a cast of the AI's own from any zone caps X as handCast's does
function ownCast(g, o, mode) { const was = g._xCapAsk; g._xCapAsk = true; try { return g.castable(o, mode); } finally { g._xCapAsk = was; } }
function handCast(g, o) {
  if (o && o.def && !o.def.isPermanent && pactUnpayable(g, o.def)) return null;
  if (o && o.zone === 'hand' && o.def && (o.def.alternative || []).some(a => a.name === 'free_condition')) { const free = g.castable(o, 'free_condition'); if (free) return free; }
  let paid; { const was = g._xCapAsk; g._xCapAsk = true; try { paid = g.castable(o, 'hand'); } finally { g._xCapAsk = was; } }   // (house C63: the AI's own cast pays no more X than a search can use, Game#castable)
  // T37: an alternative cost a permanent of ours gives (Fist of Suns, Demon of Fate's Design: Game#grantedAlts): taken when
  // the mana cost can't be paid, or when it is the cheaper (mana) / the life leaves a margin
  const gr = o && o.zone === 'hand' && g.grantedAlts && g.grantedAlts(o).length ? g.castable(o, 'granted') : null;
  if (gr) { const life = gr.cost.life || 0, safe = !life || g.you.life - life > 10;
    if (gr.cost.energy) { if (!paid || (o.def.mv || 0) >= 4) return gr; }   // T326 (Nissa, Worldsoul Speaker): energy for the dear ones, or when the mana can't pay
    else if (safe && (!paid || (life ? (o.def.mv || 0) >= 3 : gr.cost.generic + gr.cost.pips.length < paid.cost.generic + paid.cost.pips.length))) return gr; }
  return paid || pitchCast(g, o);
}
/**
 * A cost paid in place of the mana cost that is not mana ("pay 1 life and exile a blue card from your hand rather than pay
 * this spell's mana cost": Force of Will, Force of Negation, Snuff Out, Daze), for the AI when it cannot pay the mana.
 * Read by the same reader the person's seat uses (live/legal.js substOf / substInfo); what pays is the least worth
 * keeping. The returned cast info carries `substPay`, which Game#cast pays as the spell is cast. null when it cannot,
 * or when the life would leave it at 5 or less.
 */
// mix332 (Subtlety evoked in a main phase, a blue card exiled with it, nothing on the stack): an evoked creature is only its
// enters-effect; one whose every effect there aims at a spell does nothing with no spell on the stack to aim at
const aimsAtSpell = e => !!(e && e.target && e.target.object && (e.target.object.types || []).includes('spell'));
function evokeAimless(g, o) {
  const etb = (o.def.triggers || []).filter(r => r.a.trigger && r.a.trigger.event === 'etb').flatMap(r => r.a.effects || []);
  if (etb.length > 0 && etb.every(aimsAtSpell) && !(g.table ? g.table.stack : []).some(x => x.kind === 'spell')) return true;
  // mix337 g9 and two more (Foundation Breaker and Ingot Chewer evoked with no artifact or enchantment of an opponent's in play: "has no
  // legal target"): one whose every enters-effect removes a target permanent, with none of an opponent's it could take
  return !!g.table && etb.length > 0 && etb.every(e => e && REMOVAL_OPS.has(e.op) && e.target && e.target.n_targets && e.target.object && !e.target.object.all && !e.target.object.zone && !e.target.object.controller && (!e.zone_from || e.zone_from === 'battlefield')) && !removalHits(g, etb, o);
}
// a310 game 20 (Solitude evoked on turn 2, Selfless Spirit pitched, "exile up to one other target creature" with only an opponent's
// Sol Ring and Lightning Greaves out): a permanent of an opponent's is prey for an evoked enters-effect only when one of its removal or
// damage effects that names a kind of permanent (a creature) could take it; a counter, or one naming no kind, keeps the old reading
function evokePrey(g, etb, o, x) {
  const rem = etb.filter(e => e && (REMOVAL_OPS.has(e.op) || e.op === 'damage'));
  if (etb.some(e => e && e.op === 'counter_spell') || !rem.length) return true;
  return rem.some(e => { const f = e.target && e.target.object; if (!f || !(f.types || []).length || f.all) return true;
    try { return F.matches(x.home || g, Object.assign({}, f, { controller: null, other: null }), x, o); } catch (_) { return true; } });
}
function pitchCast(g, o) {
  if (!o || o.zone !== 'hand' || !o.def || !(o.def.alternative || []).length) return null;
  if (o.def.isPermanent && (o.def.alternative || []).some(a => a.name === 'evoke') && evokeAimless(g, o)) return null;
  let L; try { L = require('../live/legal'); } catch (_) { return null; }
  const sb = L.substOf(o.def);
  if (!sb) return null;
  // house C45 (Endurance evoked on turn 1 by exiling Seedborn Muse, to put one land of its own back in the library): an evoke
  // paid with a card from hand spends two cards on the enters-effect: only for one that removes, damages or counters
  // something, with a nonland permanent of an opponent's in play
  if (o.def.isPermanent && (o.def.alternative || []).some(a => a.name === 'evoke' && /\bexile an? [^.]*\bcard from your hand\b/i.test(String(a.cost || a.text || '')))) {
    const etb = (o.def.triggers || []).filter(r => r.a.trigger && r.a.trigger.event === 'etb').flatMap(r => r.a.effects || []);
    if (!(g.foreignBf && etb.some(e => REMOVAL_OPS.has(e.op) || e.op === 'damage' || e.op === 'counter_spell') && g.foreignBf().some(x => x.zone === 'battlefield' && !x.def.isLand && evokePrey(g, etb, o, x)))) return null;
  }
  const life = sb.parts.filter(p => p.kind === 'life').reduce((n, p) => n + p.n, 0);
  if (life && g.you.life - life <= 5) return null;
  const info = L.substInfo(g, o);
  if (!info) return null;
  const used = new Set(), substPay = [];
  const keep = c => (c.isCommander ? 100 : 0) + (c.def.isLand ? (g.bf.filter(x => x.def.isLand).length < 5 ? 6 : 1) : 2 + (c.def.mv || 0)) + (c.isToken ? -3 : 0);
  // a318 game 2 (Flare of Fortitude cast in answer to Despark at Liesa, Forgotten Archangel by sacrificing Liesa herself): a spell that
  // shields our permanents (hexproof, indestructible, shroud, protection for all of them) is not paid for by sacrificing one an
  // opponent's spell or ability on the stack aims at, the one it would shield
  const SHIELD = /^(?:hexproof|indestructible|shroud|protection)\b/i;
  const shields = (o.def.statics || []).flatMap(r => (r.a && r.a.effects) || []).some(e => e && e.op === 'grant_keyword' && SHIELD.test(String(e.keyword || '')) && e.target && e.target.object && e.target.object.all && e.target.object.controller === 'you');
  const shielded = new Set(shields && g.table ? g.table.stack.filter(it => it && it.g !== g && it.ctx && it.ctx.picked).flatMap(it => [...it.ctx.picked.values()].flat()).filter(x => x && !x.kind) : []);
  for (const part of sb.parts) {
    if (part.kind === 'life') continue;
    if (part.kind === 'reveal_hand') { substPay.push({ part, objs: [o] }); continue; }   // T326 (Land Grant): the hand shown as it is cast
    // T29: an opponent gains the life (Invigorate): the one least worth worrying about, the lowest life
    if (part.kind === 'opp_gain') { const ps = L.substCands(g, o, part); if (part.each) { substPay.push({ part, objs: ps }); continue; } if (!ps.length) return null; substPay.push({ part, objs: [ps.slice().sort((x, y) => x.game.you.life - y.game.you.life)[0]] }); continue; }
    const cands = L.substCands(g, o, part).filter(c => !used.has(c) && !(part.kind === 'sacrifice' && shielded.has(c))).sort((x, y) => keep(x) - keep(y));
    if (cands.length < part.n) return null;
    const objs = part.mvX ? cands.slice().sort((x, y) => (y.def.mv || 0) - (x.def.mv || 0)).slice(0, part.n) : cands.slice(0, part.n);   // (T326, the Shoals: X is its mana value, the biggest)
    for (const c of objs) used.add(c);
    substPay.push({ part, objs });
    if (part.mvX) info.x = objs[0].def.mv || 0;
  }
  return Object.assign(info, { substPay, substText: sb.text });
}
/** A creature's own "{mana}: This creature gets +N/+M until end of turn" (no tap, no other cost): a self pump. */
// (v, mix561 g1: Shade of Trokair's "{W}: This creature gets +1/+1 until end of turn", filed with an or_self target of n_targets 1, pumped
// eight times before a combat it never attacked in): a pump or keyword the data aims at "it or itself" whose own words name the creature
// itself is the untargeted self pump the activation gates read (one stable copy per effect)
const SELF_AIMED = new WeakMap();
function selfAimed(e, obj) {
  if (!e || (e.op !== 'pump' && e.op !== 'grant_keyword') || !e.target || e.target.n_targets !== 1 || !e.target.object || !e.target.object.or_self || e.target.object.all
    || (e.target.object.types || []).length || e.target.object.controller || !selfSubject(e.text, obj)) return e;
  let x = SELF_AIMED.get(e); if (!x) { x = Object.assign({}, e, { target: undefined }); SELF_AIMED.set(e, x); }
  return x;
}
function selfPumpOnly(a, obj, effs) {
  const c = a && a.cost; if (!c || !c.mana || c.tap || c.untap || c.sacrifice || c.discard || c.life || c.exile || c.other) return false;
  if (!/^(?:\{[0-9wubrgc]\})+:\s*(?:this creature|~|[a-z][a-z' ,-]*?) gets \+\d+\/\+\d+ until end of turn\.?$/i.test(String(a.text || '').trim())) return false;
  const e0 = effs.length === 1 ? selfAimed(effs[0], obj) : null;
  return !!e0 && e0.op === 'pump' && !e0.target && selfSubject(a.text, obj);
}
/** Hard to block now: flying / shadow / horsemanship / menace / trample / unblockable, or no opponent with an untapped creature. */
function evasiveNow(g, obj) {
  if (['flying', 'shadow', 'horsemanship', 'menace', 'trample', 'unblockable', 'fear', 'intimidate'].some(k => g.hasKw(obj, k))) return true;
  if (/\bcan'?t be blocked\b/i.test(String(obj.def.text || ''))) return true;
  return !(g.foreignBf ? g.foreignBf() : []).some(o => o.zone === 'battlefield' && !o.phasedOut && !o.tapped && (o.home || g).isCreature(o));
}
// a398 game 41 (Lightning Greaves equipped to Tellah, Great Sage with an opponent's Horobi, Death's Wail out: "Whenever a creature
// becomes the target of a spell or ability, destroy that creature", our commander destroyed twice): a creature of ours that dies the
// moment it is targeted is no host for our own aura, equipment or pump
const DOOM_TGT = /^whenever a creature becomes the target of a spell or ability, (?:destroy|exile) (?:that creature|it)\b/i;
function targetDoomed(g, o) {
  if (!g || !o || !(o.home || g).isCreature(o)) return false;
  const gs = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
  return gs.some(h => h.bf.some(x => x.zone === 'battlefield' && !x.phasedOut && !x.neutered && (x.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'becomes_target' && DOOM_TGT.test(String(r.a.text || '').trim()))));
}
function makePilot(options) {
  const opt = Object.assign({ interaction: 'hold', planLinks: null }, options);
  const fire = opt.interaction === 'fire';
  // 'expert' (default) plays the table; 'basic' is the earlier, simpler pilot — kept so the two can be compared.
  const expert = opt.skill !== 'basic';
  // The judgment calls a deck's pilot can be tuned on (scripts/sim-tune.js learns them per deck by self-play).
  const P = Object.assign({}, PARAM_DEFAULTS, opt.params || {});
  // 'expert-attack', 'expert-mull-counter'…: expert with those parts switched back to basic, for measuring what each is worth.
  const OFF = new Set(String(opt.skill || '').split('-').slice(1)); const ex = k => expert && !OFF.has(k);
  // 'expert-oldfodder': the swarm counts any card without abilities as fodder (even one a blocker eats for free); by default only tokens are.
  const oldFodder = OFF.has('oldfodder');

  const landsInPlay = g => g.bf.filter(o => o.def.isLand).length;

  // What a card does for a goldfish, computed once per card.
  function profile(g, def) {
    // (mix22-24 / house21: a spell's value reads the board now (estimate: no creature to aim at, nothing in the graveyards, nothing the
    // AI would sacrifice): it is worked out again when the turn or what is on the battlefields and in the graveyards changes)
    // (u mix80 g21: You've Been Caught Stealing's "a Treasure token for each opponent who was dealt damage this turn", worth nothing before
    // combat, kept that value after the attack: the life totals are part of the board it reads)
    const gs = g.table ? g.table.games : [g], key = (g.table ? g.table.turnId() : g.turnKey) + ':' + gs.reduce((n, h) => n + h.bf.length * 1000 + h.you.graveyard.length, 0) + ':' + gs.map(h => h.you.life).join(',');
    if (def._prof && (def.isPermanent || def._profKey === key)) return def._prof;
    if (!def.isPermanent) { try { Object.defineProperty(def, '_profKey', { value: key, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
    const p = { ramp: false, value: 0, sweeper: false, engine: false };
    if (def.isLand) return (def._prof = p);
    p.ramp = RAMP_ROLES.some(r => def.roles.has(r)) || def.axes.has('mana.ramp_land') || (def.isPermanent && (def.manaAbilities.length > 0 || (def.manaBonus || []).some(sp => !sp.freeze) || def.manaMult > 1));
    p.engine = ENGINE_ROLES.some(r => def.roles.has(r));
    let v = 0;
    if (def.isPermanent) {
      for (const rec of def.triggers) v += Math.max(0, effects.estimate(g, rec.a.effects, {}));
      for (const rec of def.activated) v += Math.max(0, effects.estimate(g, rec.a.effects, {})) / 2;
      // (mix485 g22, Vraska, Golgari Queen held three turns at 7-10 mana: a planeswalker without a ramp role was worth 0, its loyalty
      // abilities never read, and waited as a "stax piece" for spare mana): a planeswalker is a body that acts every turn, worth 2,
      // and its loyalty abilities count as the activated ones do
      if (def.isPlaneswalker) { v += 2; for (const la of def.loyaltyAbilities || []) { let x = 0; try { x = effects.estimate(g, (la && la.a && la.a.effects) || [], {}); } catch (_) { x = 0; } v += Math.max(0, x) / 2; } }
      for (const rec of def.statics) for (const e of rec.a.effects || []) if (e.op === 'pump' || e.op === 'grant_keyword' || e.op === 'cost_reduction') v += 1;
      if (def.isCreature) v += 1 + Math.max(0, def.basePower || 0) / 2;
      if (def.manaAbilities.length || (def.manaBonus || []).some(sp => !sp.freeze) || def.manaMult > 1) v += 2;
    } else {
      // (mix440 g20, Power of Persuasion held all game: "Choose target creature an opponent controls, then roll a d20. 1—9 | Return it
      // to its owner's hand. 10—19 | … top or bottom of their library. 20 | Gain control of it …", worth 0 by estimate): a spell whose
      // every step is a row of its own die roll, a row aimed at an opponent's permanent, is removal as a plain one is
      // (mix447 g18, Welcome to the Fold held five turns at 9-12 mana: "Gain control of target creature if its toughness is 2 or less. If this
      // spell's madness cost was paid, instead …", both steps branches): a row on the target's own size ("if its …", "if that creature …")
      // is that too, its filter carrying the size (enemyTargetValue)
      const rowOn = e => /^d20_(?:roll|row)$/.test(String(e.condition.metric || '')) || /^if (?:its|it|that creature)\b/i.test(String(e.condition.text || '').trim());
      const rollRows = es => es.length > 0 && es.every(e => e && e.op === 'branch' && e.condition && (e.sub || []).length) && es.some(e => rowOn(e) && e.sub.some(effects.isPhantom));
      const phantomList = def.statics.some(rec => (rec.a.effects || []).some(effects.isPhantom) || rollRows(rec.a.effects || []));
      // (house C4, Blue Sun's Zenith held 30 rounds: a spell with {X} in its cost is judged at an X of three, never at an unknown X)
      for (const rec of def.statics) v += effects.estimate(g, rec.a.effects, def.cost && def.cost.x ? { phantomList, x: 3, estDef: def } : { phantomList, estDef: def });   // (estDef: mix27, the spell weighed, for chooseSacAny)
      // (mix256 g7, Toph holding Earthbending Lesson, "Earthbend 4", for eight turns with lands to spare: its estimate was 0): an earthbend
      // makes a land of ours a hasty creature of that many +1/+1 counters, worth what such a creature is
      for (const rec of def.statics) for (const e of rec.a.effects || []) if (e && e.rdEb && g.bf && g.bf.some(o => o.def.isLand && !o.phasedOut)) v += 1 + Math.max(1, +e.rdEb.n || 2) / 2;
      // (Council's Judgment, held in all 29 games it sat in: "each player votes for a nonland permanent you don't control. Exile each
      // permanent with the most votes", filed as an exile of all of theirs whose words match none, a sweeper of nothing): a vote's
      // removal takes one thing of theirs, the one our vote picks (enemyTargetValue)
      if (def.statics.some(rec => (rec.a.effects || []).some(votedOf))) { p.needsOpposingTarget = true; v = 0; }
      else if (v < -10) p.sweeper = true;
      else if (ex('sweep3') && g.table && sweepShape(def)) p.sweeper = true;                // All Is Dust, a mass -X/-X
      // An edict ("each opponent sacrifices a creature"), however the data nests it: cast at what the opponents would lose.
      else if (ex('edict') && isEdict(def)) { p.needsOpposingTarget = true; v = 0; }
      // "Target creature gets -5/-5 until end of turn" (Dismember): removal, not a pump of our own.
      else if (ex('shrink') && shrinkSpell(def)) { p.needsOpposingTarget = true; v = 0; }
      else if (v <= 0 && def.statics.some(rec => (rec.a.effects || []).some(biteOf))) { p.needsOpposingTarget = true; v = 0; }   // a bite at an opponent's creature: removal (enemyTargetValue)
      else if (v <= 0 && def.statics.some(rec => (rec.a.effects || []).some(e => burnOf(e) && !e.condition))) { p.needsOpposingTarget = true; v = 0; }   // burn at a creature or planeswalker only: removal (enemyTargetValue)
      // A spell that must target something only an opponent could own has no legal target.
      // (mix219 g2, Lathril holding Casualties of War from turn 2 to 12: "choose one or more", every mode a "destroy target …"): a modal
      // spell whose every option must target something only an opponent could own, worth nothing by estimate, is that too
      // (u mix287 g7: Golgari Charm, "destroy target enchantment" beside a -1/-1 to all and a regeneration, worth nothing by estimate once
      // the shrink of our own creatures is: one option of that kind is enough)
      // (mix416 g9, Stunning Shot, "Put two +1/+1 counters on up to one target creature you control. Tap up to one target creature an
      // opponent controls and put a stun counter on it", held ten turns beside Monastery Mentor): a spell whose opponents' part is "up to
      // one" and whose own part is worth something is weighed by that part, not as removal
      else if (phantomList && (() => { const es = def.statics.flatMap(rec => rec.a.effects || []), ph = es.filter(effects.isPhantom), own = es.filter(e => e && !effects.isPhantom(e));
        if (!own.length || !ph.every(e => e.target && e.target.up_to) || own.some(e => e.op === 'modal' || e.op === 'branch')) return false;
        const w = effects.estimate(g, own, { estDef: def }); if (!(w > 0)) return false; v = w; return true; })()) { /* weighed by its own part */ }
      else if (phantomList || (v <= 0 && def.statics.some(rec => (rec.a.effects || []).some(e => e && e.op === 'modal' && e.modes && (e.modes.options || []).length && e.modes.options.some(o => [].concat(o).some(effects.isPhantom)))))) { p.needsOpposingTarget = true; v = 0; }
      // (Cathartic Pyre, "Choose one — deals 3 damage to target creature or planeswalker … • Discard up to two cards, then draw that many":
      // its removal mode weighs nothing in the estimate, so with no spare land to rummage the spell read as dead): a choose-one spell
      // with a mode aimed at a creature or planeswalker is worth a little while an opponent has one it could aim at
      if (v <= 0 && g.table && g.foreignBf) { const rm = def.statics.flatMap(rec => (rec.a.effects || []).filter(e => e && e.op === 'modal' && e.modes)).flatMap(e => (e.modes.options || []).flatMap(o => [].concat(o)))
          .filter(x => x && (x.op === 'damage' || x.op === 'destroy' || x.op === 'exile') && x.target && x.target.object && !x.target.object.all && x.target.object.controller !== 'you' && !x.target.object.zone && (x.target.object.types || []).some(t => t === 'creature' || t === 'planeswalker'));
        if (rm.length && g.foreignBf().some(o => o.zone === 'battlefield' && !o.phasedOut && !g.hasKw(o, 'hexproof') && !g.hasKw(o, 'shroud') && rm.some(x => { try { return F.matches(o.home || g, Object.assign({}, x.target.object, { controller: null }), o, null); } catch (_) { return false; } }))) v = 1; }
      p.draws = def.statics.some(rec => (rec.a.effects || []).some(e => e.op === 'draw' || e.op === 'mill'));
      // Blink / self-bounce spells are worth what the best enters-trigger on the board is worth.
      // (tw a87: not a later exile of what the spell itself brought back, "Exile those creatures at the beginning of your next
      // upkeep" — Rally the Ancestors was held forever as a blink with nothing to blink; tw a99: nor a card returned from exile, Runic Repetition)
      p.blink = def.statics.some(rec => (rec.a.effects || []).some(e => (e.op === 'exile' || e.op === 'bounce') && e.target && e.target.object && e.target.object.controller === 'you' && !e.target.object.all && !(e.target.object.zone && e.target.object.zone !== 'battlefield') && !/^(?:those|these|that|them|it)\b/i.test(String(e.target.object.text || '').trim()) && !(e.condition && /^at the beginning of\b/i.test(String(e.condition.text || '').trim()))));
    }
    p.value = v;
    return (def._prof = p);
  }

  // Draw-on-cast / draw-on-enter engines in play (enchantress, Archmage Emeritus…).
  function drawTriggers(g) {
    let n = 0;
    for (const src of g.bf) for (const rec of src.def.triggers) {
      const ev = rec.a.trigger.event;
      if ((ev === 'cast_spell' || ev === 'etb' || ev === 'landfall') && (rec.a.effects || []).some(e => e.op === 'draw')) n++;
    }
    return n;
  }

  // the draw triggers of ours that playing obj sets off: a cast trigger whose spell words fit it (ownCastFits), an enters trigger of
  // a permanent whose subject's types it has, a landfall trigger for a land
  // (a cast trigger the reader leaves unread is counted, as before)
  const castDrawFits = (g, rec, src, obj) => { let rc = null; try { rc = require('./read/trigger_cast_spell').read(rec, src.def); } catch (_) { rc = null; } if (!rc || rc.unread) return true; if (rc.self) return false; return ownCastFits(g, rec, src, obj); };
  function drawTriggersFor(g, obj) {
    let n = 0; const d = obj.def, ts = [...(d.types || [])].map(x => String(x).toLowerCase());
    for (const src of g.bf) for (const rec of src.def.triggers) {
      const t = rec.a.trigger, ev = t.event; if (!(rec.a.effects || []).some(e => e.op === 'draw') || t.controller_scope === 'opponent') continue;
      const sub = t.subject || {}; if (sub.controller === 'opp') continue;
      if (ev === 'cast_spell' ? !d.isLand && castDrawFits(g, rec, src, obj) : ev === 'etb' ? d.isPermanent && !(sub.or_self && src !== obj) && (!(sub.types || []).length || sub.types.some(x => ts.includes(String(x).toLowerCase()) || x === 'permanent')) : ev === 'landfall' ? d.isLand : false) n++;
    }
    return n;
  }
  // ── not decking yourself ────────────────────────────────────────────────────
  // Draws a card's recurring triggers force on you, by when they happen. "May" draws are
  // declined by the kernel when the library is short, so only mandatory ones count here.
  const optional = (rec, e) => /\bmay\b/i.test((e.text || '') + ' ' + ((e.condition && e.condition.text) || '') + ' ' + (rec.a.text || ''));
  function forcedDrawsOf(g, def, src) {
    const out = { turn: 0, hit: 0, chain: 0, etb: 0 };
    for (const rec of def.triggers || []) {
      const tr = rec.a.trigger, ev = tr.event;
      if (tr.controller_scope === 'opponent') continue;
      // (mix675 g16, Agent of Treachery held seven turns at twelve cards: "At the beginning of your end step, if you control three or
      // more permanents you don't own, draw three cards", with none of ours not ours): a trigger whose own "if" fails now draws nothing now
      if (tr.condition && ex('drawif')) { let ok = null; try { ok = F.condition(g, tr.condition, { src: src || null }); } catch (_) { ok = null; } if (ok === false) continue; }
      for (const e of rec.a.effects || []) {
        if ((e.op !== 'draw' && e.op !== 'mill') || optional(rec, e)) continue;
        const who = e.target && e.target.who;
        if (e.op === 'mill' && who !== 'you' && who !== 'each_player' && who !== 'controller') continue;   // milling yourself empties the library just the same
        if (who && who !== 'you' && who !== 'each_player' && who !== 'controller') continue;
        let n = F.quantity(g, e.n, { src: src || null }, 1);
        if (n == null || !Number.isFinite(n)) n = 1;
        // (m-putdeck follow-up: Regal Force's "draw a card for each green creature you control" counted 6 with six Elves out, 7 once it is
        // in): a count of our permanents, for a card not yet on the battlefield, counts the card itself when it fits (ownCountAfter)
        if (src && src.zone !== 'battlefield' && ev === 'etb' && e.n && e.n.kind === 'count' && e.n.of && !e.n.of.zone && e.n.of.controller === 'you') { let m = 0; try { m = ownCountAfter(g, e.n.of, src); } catch (_) { m = 0; } if (m > n) n = m; }
        if (ev === 'end_step' || ev === 'upkeep' || ev === 'draw_step' || ev === 'turn_begins' || ev === 'begin_combat' || ev === 'draw' || ev === 'attack' || ev === 'you_attack') out.turn += n;
        else if (ev === 'deal_combat_damage' && !(tr.subject && tr.subject.or_self && !tr.subject.types)) out.hit += n;   // any creature of yours, not just itself
        else if (ev === 'deal_combat_damage') out.turn += n;
        else if (ev === 'cast_spell' || ev === 'etb' || ev === 'landfall') {                  // every spell / creature / land
          out.chain += n;
          if (ev === 'etb' && !(tr.subject && tr.subject.or_self && !tr.subject.types)) out.etb += n;   // …and every token
        }
      }
    }
    return out;
  }
  // (mix326 g21, Gylwain's deck decked by Composer of Spring's puts under a Rite of Harmony emblem, "Whenever a creature or
  // enchantment you control enters, draw a card", and Eidolon of Blossoms): the mandatory draws a permanent of ours entering sets off
  // through our other permanents' and our emblems' enters-triggers, by the trigger's own types (not its own enters-trigger)
  function entryDrawsOf(g, o) {
    const srcs = g.bf.concat((g.emblems || []).filter(em => em && em.obj && em.obj.def && (!g.emblemLive || g.emblemLive(em))).map(em => em.obj));
    const ts = [...(o.def.types || [])].map(x => String(x).toLowerCase()); let n = 0;
    for (const src of srcs) for (const r of (src.def && src.def.triggers) || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'etb' || t.controller_scope === 'opponent' || t.condition) continue;
      const sub = t.subject || {}; if (sub.controller === 'opp' || (sub.or_self && !(sub.types || []).length && !src.emblem)) continue;   // (an emblem's subject: its words, every permanent of ours counted)
      if ((sub.types || []).length && !sub.types.some(x => ts.includes(String(x).toLowerCase()) || x === 'permanent')) continue;
      for (const e of r.a.effects || []) if (e && e.op === 'draw' && !e.condition && !optional(r, e) && (!e.target || !e.target.who || /^(?:you|controller)$/.test(e.target.who))) n += e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 1; }
    return n * (g.rules().drawMult || 1);
  }
  function forcedDraws(g) {
    const out = { turn: 1, hit: 0, chain: 0, etb: 0 };       // the draw step
    for (const o of g.bf) { const f = forcedDrawsOf(g, o.def, o); out.turn += f.turn; out.hit += f.hit; out.chain += f.chain; out.etb += f.etb; }
    const r = g.rules(), k = r.drawMult;                    // Bard, King of Dale: every one of those is two
    out.turn = 1 + (out.turn - 1) * k + r.drawFirst.reduce((n, f) => n + f.n - 1, 0); out.hit *= k; out.chain *= k; out.etb *= k;
    return out;
  }
  // Creature tokens a card makes as it enters or resolves (each may set off "whenever a creature enters, draw").
  function tokensMade(g, def) {
    let t = 0;
    const count = effs => { for (const e of effs || []) if (e.op === 'create_token' && /creature/i.test((e.token && e.token.types) || '')) { const n = F.quantity(g, e.n, { src: null }, 1); t += (n == null || !Number.isFinite(n) ? 10 : n) * g.rules().tokenMult * (g.rules().creatureTokenMult || 1); } };
    for (const rec of def.triggers || []) if (rec.a.trigger.event === 'etb' && rec.a.trigger.subject && rec.a.trigger.subject.or_self) count(rec.a.effects);
    if (!def.isPermanent) for (const rec of def.statics || []) count(rec.a.effects);
    return t;
  }
  // the creature tokens a list of our own effects makes us (as src's ability counts them now)
  function madeToks(g, effs, src) {
    let t = 0;
    for (const e of effs || []) if (e && e.op === 'create_token' && !e.condition && /creature/i.test((e.token && e.token.types) || '') && (!e.target || !e.target.who || e.target.who === 'you')) {
      let n = 1; try { n = F.quantity(g, e.n, { src }, 1); } catch (_) { n = 1; } t += n > 0 && Number.isFinite(n) ? n : 0; }
    return t;
  }
  // Would one more spell or land (and the draws it sets off) leave too few cards for the turns ahead?
  // a304 game 85 (Dormant Sliver: "All Slivers have 'When this permanent enters, draw a card.'"): the cards a token of this kind
  // (IR token: types "Creature — Sliver") draws us as it enters, from the enters-abilities permanents on any battlefield grant it
  function grantedEtbDraws(g, token) {
    const tl = String((token && token.types) || '').toLowerCase(), [ty, sb] = tl.split(/\s+[—-]\s+/), subs = (sb || '').split(/\s+/).filter(Boolean), types = (ty || '').split(/\s+/).filter(Boolean);
    let n = 0;
    for (const h of g.table ? g.table.games.filter(x => !x.eliminated) : [g]) for (const o of h.bf) for (const rec of o.def.statics || []) for (const e of (rec.a && rec.a.effects) || []) {
      if (!e || e.op !== 'grant_ability' || !e.granted || e.granted.kind !== 'triggered' || e.granted.event !== 'etb') continue;
      const f = (e.target && e.target.object) || {}, fs = (f.sub || []).map(x => String(x).toLowerCase()), ft = (f.types || []).map(x => String(x).toLowerCase()).filter(x => x !== 'permanent');
      if ((fs.length && !fs.some(x => subs.includes(x))) || (ft.length && !ft.some(x => types.includes(x)))) continue;
      if (f.controller === 'you' && h !== g) continue;
      for (const x of e.sub || []) if (x && x.op === 'draw' && !x.condition && x.n && x.n.kind === 'fixed' && (!x.target || /^(?:you|controller)$/.test(String(x.target.who || '')))) n += +x.n.value || 0;
    }
    return n;
  }
  function wouldDeck(g, extra) {
    const f = forcedDraws(g);
    // (a202 g25: five cards left under Notion Thief and a monarch's draw, the seat played no land and cast nothing for its last turns):
    // a spell or land that sets off no draw leaves the library as it is: only the draws it adds can deck us sooner
    if (f.chain + (extra || 0) === 0) return false;
    return g.you.library.length - f.chain - (extra || 0) < 2 * f.turn + 1;
  }

  // mix199 g1 (Rosnakht, Heir of Rohgahh: "Heroic — Whenever you cast a spell that targets Rosnakht, create a … Kobold … token", the
  // data's subject "that targets Rosnakht"): a cast trigger's subject words on what the spell targets are the cast reader's
  // (read/trigger_cast_spell.js targets), not filter words (filter.js logs them as a gap): judged here by the spell's types, and
  // only for a spell that targets anything (as castTriggers does)
  // (a313 game 95, Jori En, Ruin Diver: "Whenever you cast your second spell each turn"; game 84, Ichneumon Druid: "Whenever an opponent
  // casts an instant spell other than the first instant spell that player casts each turn"): an ordinal of the turn's spells is the cast
  // reader's (read/trigger_cast_spell.js nth, on the caster's cast log with this spell added), not filter words (a gap there). Null when
  // the reader has no such ordinal for it
  const castNthFits = (h, rec, src, obj, caster) => { let rc = null; try { rc = require('./read/trigger_cast_spell').read(rec, src.def); } catch (_) { rc = null; }
    if (!rc || rc.unread || !rc.nth) return null; const cg = caster || h;
    try { return !!require('./read/trigger_cast_spell').fits(h, rc, { obj, controller: cg === h ? 'you' : 'opp', opp: { game: cg }, castLog: (cg.you.castLog || []).concat([{ def: obj.def, obj }]), index: (cg.you.spellsThisTurn || 0) + 1 }, src, F); } catch (_) { return null; } };
  // the subject of a cast trigger on `src` (controlled by `h`) fits this spell `obj` that `caster` casts
  const castSubOk = (h, rec, src, obj, caster) => { const t = rec.a.trigger; if (!t.subject) return true; if (t.subject.text && notCast(rec, src)) return false; const n = castNthFits(h, rec, src, obj, caster); if (n !== null) return n; return F.matches(h, t.subject, obj, src, obj) !== false; };
  // (a410 game 14: Lullmage Mentor's "Whenever a spell or ability you control counters a spell", filed by the data as a cast trigger,
  // its words matched against every spell we weighed: a filter gap each time): a record read/trigger_cast_spell.js aliases to another
  // event (Game#aliasOf: countered_spell, play_from_exile) or reads as a copy watch is no cast trigger
  const notCast = (rec, src) => { let rc = null; try { rc = require('./read/trigger_cast_spell').read(rec, src && src.def); } catch (_) { rc = null; } return !!(rc && (rc.alias || rc.copyWatch)); };
  const castSubFits = (g, rec, src, obj) => { const t = rec.a.trigger; let sub = t.subject; if (!sub) return true;
    if (sub.text && notCast(rec, src)) return false;
    { const n = castNthFits(g, rec, src, obj, g); if (n !== null) return n; }
    if (sub.text && /^(?:a spell )?(?:with a single target|that targets\b)/i.test(String(sub.text).trim())) {
      let rc = null; try { rc = require('./read/trigger_cast_spell').read(rec, src.def); } catch (_) { rc = null; }
      if (!rc || rc.unread || !rc.targets) return false;
      if (!spellEffects(obj.def).some(e => e && e.target && (e.target.n_targets || /\btarget\b/i.test(String(e.text || ''))))) return false;
      sub = Object.assign({}, sub, { text: null }); }
    try { return F.matches(g, sub, obj, src, obj) !== false; } catch (_) { return false; } };
  function castTriggers(g, obj) {
    for (const src of g.bf) for (const rec of src.def.triggers) {
      if (rec.a.trigger.event !== 'cast_spell' || rec.a.trigger.controller_scope === 'opponent') continue;
      let sub = rec.a.trigger.subject;
      // T289: "… spell with a single target" / "that targets …" is the cast reader's (read/trigger_cast_spell.js targets), not a
      // filter word (filter.js would log it as a gap): judged by the spell's types here, by its targets as it is cast
      // trip3 (Tiller of Flesh): the data may keep the noun: "a spell that targets one or more permanents"
      if (sub && sub.text && /^(?:a spell )?(?:with a single target|that targets\b)/i.test(String(sub.text).trim())) { const rc = require('./read/trigger_cast_spell').read(rec, src.def); if (rc && !rc.unread && rc.targets) sub = Object.assign({}, sub, { text: null }); }
      // trip3 (Bloodsky Berserker, Pyromancer's Assault): "your second spell each turn" is the cast reader's count (rd.nth), not a
      // filter word: it fires when this spell would be that one
      if (sub && sub.text && /\b(?:first|second|third|fourth|fifth) spell(?: each turn)?$/i.test(String(sub.text).trim())) { /* (t326 Lavinia, Foil to Conspiracy: the data's "your second spell", its "each turn" left in the head) */ const rc = require('./read/trigger_cast_spell').read(rec, src.def); if (rc && !rc.unread && rc.nth && !rc.nth.not && !rc.nth.table) { if ((g.you.spellsThisTurn || 0) + 1 === rc.nth.n) return true; continue; } }
      // c5c34c (The Twelfth Doctor "whenever you copy a spell"; Lullmage Mentor "whenever a spell or ability you control counters a spell",
      // the cast reader's alias): not set off by a cast
      if (rec.a && rec.a.trigger && rec.a.trigger.rdCopyWatch) continue;
      // tw r12 game 13 (Zada, Hedron Grinder's "Whenever you cast an instant or sorcery spell that targets only Zada" counted as the
      // payoff for Mana Geyser and Battle Hymn, cast with nothing to spend their mana on): a trigger on what a spell targets is not
      // set off by a spell with no target
      if (/\bspell that targets\b/i.test(String((rec.a && rec.a.text) || '')) && !spellEffects(obj.def).some(e => e && e.target && (e.target.n_targets || /\btarget\b/i.test(String(e.text || ''))))) continue;
      { const rc0 = require('./read/trigger_cast_spell').read(rec, src.def); if (rc0 && rc0.alias) continue; }
      /* t326 (Namor the Sub-Mariner): "noncreature spell with one or more blue mana symbols in its mana cost" is the cast reader's
         pip colour (read/trigger_cast_spell.js adj.pipCol), not a filter word: judged by its spellFits */
      /* (t326 The Fantastic Four: "a spell with power, toughness, or mana value 4", the reader's adj.anyStatN, the same) */
      if (sub && sub.text && /\b(?:with one or more (?:white|blue|black|red|green) mana symbols in its mana cost|with power, toughness, or mana value \d+)$/i.test(String(sub.text).trim())) { const RC = require('./read/trigger_cast_spell'), rc = RC.read(rec, src.def); if (rc && !rc.unread && rc.adj && (rc.adj.pipCol || rc.adj.anyStatN != null)) { if (RC.spellFits(g, rc, obj, src, F)) return true; continue; } }
      // (trip3 Lady Loki: "your first instant, sorcery, or Villain spell each turn": the count is of that kind, rd.nth.f; the pilot only
      // asks whether casting this one may set it off: the first of the kind, when no spell was cast yet this turn)
      if (sub && sub.text && /\b(?:first|second|third|fourth|fifth) [a-z, ]+ spell each turn\b/i.test(String(sub.text))) { const rc = require('./read/trigger_cast_spell').read(rec, src.def); if (rc && !rc.unread && rc.nth && rc.nth.f && !rc.nth.not && !rc.nth.table) { if (rc.nth.n === 1 && !(g.you.spellsThisTurn || 0)) return true; continue; } }
      // online b9 (Riku of Many Paths "a modal spell"; b7 Sewer Nemesis "the chosen player casts a spell"): subject words the filter
      // has no word for but the cast reader reads: judged by the reader's spellFits, as the game hears the cast (a modal spell not yet
      // cast: one with modes, as if a mode were chosen)
      if (sub && sub.text) { const t = sub.rdq || F.interpretText(sub.textHead || sub.text); if (t.words.length && t.words.some(w => !F.subWord(g, w))) { const RC = require('./read/trigger_cast_spell'), rc = RC.read(rec, src.def); if (rc && !rc.unread) { const o2 = rc.adj && rc.adj.modal && !(obj.castModes > 0) && spellEffects(obj.def).some(e => e.op === 'modal' && e.modes) ? Object.assign(Object.create(obj), { castModes: 1 }) : obj; if (RC.spellFits(g, rc, o2, src, F)) return true; continue; } } }
      if (!sub || F.matches(g, sub, obj, src, obj)) return true;
    }
    return false;
  }

  // What re-using this permanent's own "when this enters" triggers is worth.
  function etbValue(g, o) {
    if (o.isToken) return 0;
    // (mix135, Be'lakor blinked at 1 life): an enters trigger whose own life loss is all of our life is no value: it kills us
    { const L = etbLoss(g, o); if (L > 0 && L >= g.you.life && !lossMoot(g)) return -100; }
    // r2 game 9 (Eerie Interlude took Tishana, Voice of Thunder, "When Tishana enters, draw a card for each creature you control",
    // library 20, beside Preston, the Vanisher, whose token copy of it drew as many again: it drew from an empty library): the cards
    // its own enters-trigger makes us draw, once more for each permanent of ours that copies a creature entering this way
    { let n = 0;
      for (const rec of o.def.triggers) { const tr = rec.a.trigger; if (tr.event !== 'etb' || !tr.subject || !tr.subject.or_self) continue;
        for (const e of rec.a.effects || []) if (e && e.op === 'draw' && !e.condition && !optional(rec, e) && (!e.target || /^(?:you|controller)$/.test(String(e.target.who || '')))) { const q = F.quantity(g, e.n, { src: o }, 1); n += q != null && Number.isFinite(q) ? q : 1; } }
      if (n > 0) {
        const copies = g.bf.filter(s => s !== o && s.def.triggers.some(r => r.a.trigger.event === 'etb' && r.a.trigger.subject && !r.a.trigger.subject.or_self && (r.a.effects || []).some(e => e && e.op === 'create_token' && e.token && /\bcopy of that creature\b/i.test(String(e.token.abilities_text || e.text || ''))))).length;
        if (wouldDeck(g, n * (1 + copies))) return -100;
      } }
    let v = 0;
    for (const rec of o.def.triggers) { const tr = rec.a.trigger; if (tr.event === 'etb' && tr.subject && tr.subject.or_self) v += Math.max(0, effects.estimate(g, rec.a.effects, {})); }
    return v;
  }
  const bestEtb = g => g.bf.reduce((m, o) => Math.max(m, etbValue(g, o)), 0);
  // Returning a permanent of your own to hand to cast it again: its enters-trigger, less the mana to recast it (a card you
  // could not recast with your lands is a loss). chooseOwnTargets' pick for a bounce, and what such an ability is worth.
  const rebuyWorth = (g, o, src) => (o.isToken ? -100 : etbValue(g, o) - o.def.mv * 0.5 - (o.def.mv > landsInPlay(g) ? 50 : 0) - (o === src ? 0.25 : 0));
  // a212 game 1 (Kor Skyfisher): a permanent of ours a required "return a permanent you control" takes ahead of the source itself: one
  // worth recasting (rebuyWorth), a land while a land drop is left (played again at once), or a mana rock of mana value 1 or less (Sol
  // Ring: recast for what it gives back)
  const ownBounceFine = (g, o, src) => o !== src && !o.isToken && !o.isCommander && (rebuyWorth(g, o, src) > 0
    || (g.isLandObj(o) && g.you.landsPlayed < g.landPlays())
    // (mix412 g23, Kor Skyfisher held at five Plains, its land drop made, a Plains in hand): a land (tapped first) with four or more
    // lands out and a land card in hand to play again next turn
    || (g.isLandObj(o) && landsInPlay(g) >= 4 && g.you.hand.some(h => h !== src && h.def && h.def.isLand))
    || (!g.isLandObj(o) && !g.isCreature(o) && (o.def.manaAbilities || []).length > 0 && (o.def.mv || 0) <= 1 && !g.bf.some(a => a.attachedTo === o)));
  // "{1}{G}: You may return another creature you control to its owner's hand" (Temur Sabertooth): worth the best creature
  // it would return (none worth it: 0, and the ability is not used just to decline it)
  function ownBounceWorth(g, effs, src) {
    let best = 0;
    for (const e of effs) {
      const f = e.op === 'bounce' && (!e.zone_from || e.zone_from === 'battlefield') && e.target && e.target.object;
      if (!f || f.controller !== 'you' || f.all) continue;
      for (const o of g.bf) if (o.blinkKey !== g.turnKey && !(f.other && o === src) && F.matches(g, f, o, src)) best = Math.max(best, rebuyWorth(g, o, src));
    }
    return best;
  }
  // (u mix489 g15: Urianger Augurelt's "Draw Arcanum — {T}: Look at the top card of your library. You may exile it face down" never
  // activated, scored 0, so its "Play Arcanum — {T}: Until end of turn, you may play cards exiled with Urianger Augurelt" never had a
  // card; Kayla's Music Box the same): exiling our own top card is worth a card when another ability of the source lets us play cards
  // exiled with it, and nothing is exiled with it now (then the play ability's turn comes first)
  const exiledWithRe = d => { const nm = String(d.name || '').split(',')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return new RegExp('\\bexiled with (?:this \\w+|~' + (nm ? '|' + nm : '') + ')\\b', 'i'); };
  function exileToPlayWorth(g, effs, src) {
    if (!src || !src.def || !g.you.library.length) return 0;
    if (!effs.some(e => e && e.op === 'exile' && e.target && e.target.who === 'you' && (e.zone_from === 'library' || (e.target.object && e.target.object.zone === 'library' && !e.target.object.all)))) return 0;
    const re = exiledWithRe(src.def);
    const plays = (src.def.activated || []).concat(src.def.statics || []).some(r => r && r.a && (r.a.effects || []).some(e => e && e.op === 'play_from_zone' && e.zone_from === 'exile' && re.test(String(e.text || ''))));
    if (!plays) return 0;
    return (g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o.exiledWith === src)) ? 0 : 1;
  }

  // Mana to keep open in the first main phase so a ninja can swap in during combat.
  // ── responses: counterspells and protection, held for the other players' turns ───
  const isInstant = d => d.types.has('instant') || require('./read/keyword').hasFlash(d);
  const spellEffects = d => d.statics.flatMap(rec => rec.a.effects || []);
  const selfHurt = list => (list || []).reduce((n, e) => n + (e && !e.condition && e.n && e.n.kind === 'fixed' && e.target && ((e.op === 'damage' && e.target.who === 'each_player' && !e.target.object) || (e.op === 'lose_life' && e.target.who === 'you')) ? +e.n.value || 0 : 0), 0);
  // mix200 g26 (Fires of Mount Doom activated at 1 life: "… You may play that card this turn. When you play a card this way, Fires of
  // Mount Doom deals 2 damage to each player"): the most a branch of an ability's (a reflexive or conditional step) deals to us
  const branchHurt = list => (list || []).reduce((m, e) => (e && e.op === 'branch' && Array.isArray(e.sub) ? Math.max(m, selfHurt(e.sub), branchHurt(e.sub)) : m), 0);
  const kickHurts = (g, obj, what) => {
    if (!obj || !obj.def || g.isHuman || g.lifeFrozen?.()) return false;
    const RB = require('./read/branch'), hurt = list => (list || []).reduce((n, e) => n + (e && !e.condition && e.n && e.n.kind === 'fixed' && e.target && ((e.op === 'damage' && e.target.who === 'each_player' && !e.target.object) || (e.op === 'lose_life' && e.target.who === 'you')) ? +e.n.value || 0 : 0), 0);
    let n = 0;
    for (const e of spellEffects(obj.def)) { if (!e || e.op !== 'branch' || !e.condition || !e.condition.text) continue; const rb = RB.readText(String(e.condition.text)); if (rb && rb.k === 'paid' && !rb.neg && rb.what === (what || 'kicked')) n = Math.max(n, hurt(e.sub)); }
    return n > 0 && n >= g.you.life;
  };
  // ("Return target spell to its owner's hand", Bilbo's Gambit, answers a spell the same way.)
  const counterEffect = d => (isInstant(d) ? spellEffects(d).find(e => e.op === 'counter_spell' || ((e.op === 'exile' || e.op === 'bounce') && effects.spellOnly(e))) : null);
  const PROTECT_KW = /^(hexproof|indestructible|shroud|protection)$/i;
  // { mass, kws } when the card is an instant that protects your own permanents, else null.
  function protection(d) {
    if (d._prot !== undefined) return d._prot;
    let out = null;
    if (isInstant(d) && !d.isPermanent) {
      // v7: "can't be destroyed" / "can't be the target …" restrictions read as the keywords they amount to.
      const asKw = e => { const k = e.op === 'restriction' ? RULES.restrictionKeywords(e, { text: d.text }) : null; return k && PROTECT_KW.test(k[0]) ? Object.assign({}, e, { op: 'grant_keyword', keyword: k[0] }) : e; };
      // twin a4 (Restoration Magic: tiered, every mode "target permanent gains hexproof and indestructible" or "permanents you
      // control gain …", cast on its own turn on a Plains): a modal spell each of whose modes protects is protection; and an aimed
      // grant of a protective keyword to "target permanent" (no controller in the words) is one the AI gives its own
      const ours = e => e.target && e.target.object && (e.target.object.controller === 'you' || (e.target.who === 'any' && e.target.n_targets && !e.target.object.controller));
      const prot = e => e.op === 'grant_keyword' && PROTECT_KW.test(e.keyword || '') && ours(e);
      const flatModes = xs => xs.flatMap(e => e.op === 'modal' && e.modes && (e.modes.options || []).length && e.modes.options.every(o => [].concat(o).map(asKw).some(prot)) ? e.modes.options.flatMap(o => [].concat(o)) : [e]);
      const es = flatModes(spellEffects(d)).map(asKw).filter(prot);
      if (es.length) out = { mass: es.every(e => e.target.object.all), kws: new Set(es.map(e => String(e.keyword).toLowerCase())), types: (es[0].target.object.types || []).map(t => String(t).toLowerCase()) };
      // "Target creature gains 'When this creature dies, return it to the battlefield …'" (Undying Malice, Not Dead After All):
      // it still dies, and comes back — an answer to destroy and damage, kept as 'returns'.
      else if (ex('undying')) {
        const ret = spellEffects(d).filter(e => e.op === 'grant_ability' && e.target && e.target.object && e.target.object.controller !== 'opp' && /when this creature dies, return it to the battlefield/i.test(e.text || ''));
        if (ret.length) out = { mass: ret.every(e => e.target.object.all), kws: new Set(['returns']), types: (ret[0].target.object.types || []).map(t => String(t).toLowerCase()) };
      }
    }
    return (d._prot = out);
  }
  // Gift counterspells (Long River's Pull): "If the gift was promised, instead counter target spell."
  function giftCounter(d) { return (d.additional || []).some(ac => /^gift\b/i.test(ac.text || '')) ? spellEffects(d).flatMap(e => e.op === 'branch' && /gift was promised/i.test((e.condition && e.condition.text) || '') ? e.sub || [] : []).find(e => e.op === 'counter_spell') || null : null; }
  function giftCounterFits(d, spell, item, g) { const gc = giftCounter(d); return !!gc && spellFits(gc.target && gc.target.object, spell, item, g); }
  function spellFits(f, spell, item, g) {
    // "Counter target spell or ability that targets a permanent you control."
    if (f && /that targets/i.test(f.text || '')) {
      const hits = item && item.ctx && item.ctx.picked ? [...item.ctx.picked.values()].flat() : [];
      if (!hits.some(x => !x.kind && x.home === g)) return false;
    }
    const types = ((f && f.types) || []).map(t => String(t).toLowerCase()).filter(t => t !== 'spell');
    if (types.length && !types.some(t => spell.def.types.has(t))) return false;
    if (f && /noncreature/i.test(f.text || '') && spell.def.isCreature) return false;
    // The card type sometimes arrives as a subtype ("instant spell" as sub: ["Instant"]) — Dispel counters instants only.
    const kinds = ((f && f.sub) || []).map(t => String(t).toLowerCase()).filter(t => /^(instant|sorcery|creature|artifact|enchantment|planeswalker)$/.test(t));
    if (kinds.length && !kinds.some(t => spell.def.types.has(t))) return false;
    if (f && /\binstant or sorcery\b/i.test(f.text || '') && spell.def.isPermanent) return false;
    // "Counter target spell with mana value 1" (Mental Misstep).
    if (f && f.mv_cmp && f.mv_cmp.n != null) { const v = spell.def.mv, n = +f.mv_cmp.n, op = f.mv_cmp.op; if (!(op === '=' ? v === n : op === '<=' ? v <= n : op === '>=' ? v >= n : op === '<' ? v < n : op === '>' ? v > n : true)) return false; }
    return true;
  }
  // How much the table should fear this spell resolving.
  function spellThreat(g, spell) {
    const d = spell.def, p = profile(g, d);
    if (!ex('counter')) {
      let v = (spell.isCommander ? 3 : 0) + d.mv;
      if (p.sweeper && g.bf.some(o => g.isCreature(o))) v += 4;
      if (spellEffects(d).some(e => e.op === 'extra_turn' || e.op === 'win_game')) v += 6;
      return v;
    }
    // What it does matters more than what it costs: a big vanilla body is not worth a counterspell,
    // a combo piece, a sweeper into our board or an extra turn is.
    let v = (spell.isCommander ? 3 : 0) + d.mv * 0.85 + (p.engine ? 1.5 : 0);
    if (p.sweeper) v += boardPower(g) >= 6 ? 7 : g.bf.some(o => g.isCreature(o)) ? 2 : -3;
    if (spellEffects(d).some(e => e.op === 'extra_turn' || e.op === 'win_game')) v += 8;
    const pieces = spell.home && spell.home !== g && spell.home.comboPieces;
    if (pieces && pieces.has(d.name)) v += spell.home.comboNear && spell.home.comboNear(d.name) ? 10 : 3;
    return v;
  }
  // ── "unless … pays": what is lost against what the mana could do instead ─────
  function unlessLoss(g, info) {
    if (info.kind === 'counter' && info.spell) return spellThreat(g, info.spell);
    const e = info.effect || {}, op = e.op, amt = e.n && e.n.kind === 'fixed' ? e.n.value : 1, src = info.src;
    const permValue = o => o.def.isLand ? (g.landCount() < 7 ? 4 : 1.5) : threat(g, o);
    if (info.who === 'self') {
      if (/^(sacrifice|sacrifice_forced|destroy|exile|bounce|tuck)$/.test(op) && src && src.zone === 'battlefield') return permValue(src);
      if (op === 'damage' || op === 'lose_life') return g.you.life - amt <= 0 ? 99 : amt / 3;
      if (op === 'discard') return 1.5 * amt;
      return 1.5;
    }
    if (op === 'damage' || op === 'lose_life') return g.you.life - amt <= 0 ? 99 : amt / 3;
    if (op === 'draw' || op === 'create_token') return 1.5 * amt;
    return 1.5;
  }
  /**
   * Ward (ward.js): what paying one alternative of a ward cost (concrete parts) costs `g`, on the "unless" scale: mana = its
   * best other use this turn (manaAlt); life = a third a point, all of it when it would leave us at 0; a discard = 1.5 a
   * card (or the cheapest card's keep value when that is less); a sacrifice = the cheapest fitting permanent's worth (a land
   * 4 below seven lands); poison = 0.6 a counter, all of it at ten; collect evidence = 0.5 a card exiled; blight = the
   * creature's worth when the counters kill it, else 0.7 a counter.
   */
  function wardCostValue(g, parts, reserve) {
    let v = 0, mana = 0, life = 0;
    for (const p of parts) {
      if (p.kind === 'mana') mana += parseCost(p.mana).generic;
      else if (p.kind === 'life') life += p.n;
      else if (p.kind === 'discard') { const hand = g.you.hand.filter(c => !p.types || p.types.some(t => c.def.types.has(t))).map(c => keepValue(g, c)).sort((a, b) => a - b); v += hand.slice(0, p.n).reduce((s, x) => s + Math.min(1.5, Math.max(0.5, x / 10)), 0); }
      else if (p.kind === 'sacrifice') { const c = g.bf.filter(x => p.fits(g, x)).map(o => o.def.isLand ? (g.landCount() < 7 ? 4 : 1.5) : (o.isToken && !g.isCreature(o) ? 0.5 : threat(g, o) + (o.isCommander ? 6 : 0) /* house C30: its own commander is no ward payment for one spell */)).sort((a, b) => a - b); v += c.slice(0, p.n).reduce((s, x) => s + x, 0); }
      else if (p.kind === 'poison') v += (g.you.poison || 0) + p.n >= 10 ? 99 : 0.6 * p.n;
      else if (p.kind === 'evidence') v += 0.5 * Math.max(1, Math.ceil(p.n / 3));
      else if (p.kind === 'waterbend') mana += Math.max(0, p.n - g.waterHelpers(null).length);   // what tapping helpers does not cover
      else if (p.kind === 'blight') { const c = g.bf.filter(x => g.isCreature(x)).map(o => g.chars(o).toughness <= p.n ? threat(g, o) : 0.7 * p.n).sort((a, b) => a - b); v += c[0] != null ? c[0] : 99; }
    }
    if (life) v += g.you.life - life <= 0 ? 99 : life / 3;
    if (mana) v += manaAlt(g, mana + (reserve || 0));
    return v;
  }
  /**
   * What `g` loses when its spell or ability on the stack is countered by ward: the spell's own worth (spellThreat), an
   * ability 2 (3 when its source is gone: its cost is already paid); at least what the warded permanent it aims at is
   * worth to an opponent (the removal or theft that is lost).
   */
  function wardLoss(g, item, x) {
    const own = item.kind === 'spell' ? spellThreat(g, item.obj) : 2 + (item.src && item.src.zone !== 'battlefield' ? 1 : 0);
    return Math.max(own, x && (x.home || g) !== g ? threat(g, x) : 0);
  }
  // tw (a10 hang): handCast's castable check announces the card, whose targets (a gain_control at a warded permanent) value the ward
  // cost again (chooseEnemyTargets → wardCostValue → manaAlt): one level only, the nested one counts no other spell lost
  let manaAltIn = false;
  function manaAlt(g, n) {
    if (manaAltIn) return 0;
    const have = g.available(), mine = !g.table || g.table.active === g;
    let best = 0;
    manaAltIn = true;
    try {
      for (const o of g.you.hand) {
        const d = o.def;
        if (d.isLand || !d.cost || (!mine && !(d.types.has('instant') || require('./read/keyword').hasFlash(d)))) continue;
        if (have - n >= d.mv || !handCast(g, o)) continue;
        best = Math.max(best, spellThreat(g, o));
      }
    } finally { manaAltIn = false; }
    return best;
  }
  // ── instant speed: removal held for the right moment, combat tricks, flash ────
  const REMOVES = new Set(['destroy', 'exile', 'bounce', 'tuck']);
  /** Cheap instant-speed spot removal: worth holding for an attack or the end of an opponent's turn. */
  function holdRemoval(g, d) {
    if (!g.table || !isInstant(d) || d.isPermanent || d.mv > 3) return false;
    if (d._holdR === undefined) d._holdR = spellEffects(d).some(e => (REMOVES.has(e.op) && effects.isPhantom(e)) || (ex('shrink') && shrinkOf(e) > 0));
    return d._holdR && !!profile(g, d).needsOpposingTarget;
  }
  // tw r14 game 72 (Flicker of Fate at the end of a turn on an opponent's just-cast Pharika, God of Affliction: "Exile target creature or
  // enchantment, then return it to the battlefield under its owner's control"): an exile its own next step returns is a blink, removal
  // only for a token (or an attacker, which comes back out of combat)
  const blinkSpell = d => { const es = spellEffects(d); return es.some((e, i) => e.op === 'exile' && es[i + 1] && es[i + 1].op === 'reanimate' && es[i + 1].zone_from === 'exile' && /^then return (?:it|that card|the exiled card)\b/i.test(String(es[i + 1].text || '').trim())); };
  // a209 game 21 (Path to Exile and Swords to Plowshares cast at Norin the Wary, "When a player casts a spell or a creature attacks, exile
  // Norin. Return it … at the beginning of the next end step"; both fizzled): a permanent that exiles itself as any player casts a spell is
  // gone before a spell aimed at it resolves
  function dodgesSpells(o) {
    const d = o && o.def; if (!d || o.neutered) return false;
    if (d._dodge === undefined) d._dodge = (d.triggers || []).some(rec => { const tr = (rec.a && rec.a.trigger) || {}, sub = tr.subject || {}, e0 = ((rec.a && rec.a.effects) || [])[0];
      return tr.event === 'cast_spell' && tr.controller_scope !== 'you' && sub.controller !== 'you' && !(sub.types || []).some(t => lc(t) !== 'spell') && !(sub.sub || []).length && !sub.colors
        && !!e0 && e0.op === 'exile' && !!e0.target && !!e0.target.object && !!e0.target.object.or_self; });
    return d._dodge;
  }
  /** Could this removal spell be pointed at that permanent? */
  function canHit(g, d, o) {
    if (o.zone !== 'battlefield' || g.hasKw(o, 'hexproof') || g.hasKw(o, 'shroud') || dodgesSpells(o)) return false;
    // tw r188 g35 (Path to Exile cast at the end of a turn at Mister Negative under Sword of Hearth and Home, protection from white:
    // no legal target, the spell did nothing): protection from the spell's quality (702.16b)
    try { if (require('./table').protectedFrom(o.home || g, o, { def: d, home: g, zone: 'stack' })) return false; } catch (_) { /* unknown quality */ }
    // tw a408 game 35 (Swords to Plowshares at the end of a turn at Adrix and Nev, Twincasters, Ward {2}, with one land: chooseEnemyTargets
    // declined the ward it could not pay, and the spell went to the graveyard doing nothing): a ward we can't pay past the spell's own
    // mana is no target for it
    if (o.home && o.home !== g && WARD.costFor(g, o, d.mv || 0) === null) return false;
    return spellEffects(d).some(e => ((REMOVES.has(e.op) && effects.isPhantom(e) && !(e.op === 'destroy' && (g.hasKw(o, 'indestructible') || (o.def.mv || 0) > destroyMvCap(g, d, null)))) || (ex('shrink') && shrinkOf(e) > 0 && shrinkKills(g, e, o)))
      && F.matches(g, Object.assign({}, e.target.object, { controller: null }), o, null));
  }
  /** Flash permanents we could cast outside our own turn: in hand, and our commander in the command zone. */
  // A flash permanent of ours (hand or command zone) whose own enters-trigger destroys / exiles / deals enough damage to an opponent's
  // creature (attacking only, with `attacking`) of threat `need` or more there now: { obj, info } to cast it, else null
  function flashEtbKill(g, need, attacking) {
    if (!g.table) return null;
    for (const o of offTurnFlash(g)) {
      const etb = selfEtbOf(o.def).filter(e => e && (REMOVAL_OPS.has(e.op) || e.op === 'damage') && !e.condition && e.target && e.target.n_targets && e.target.object && e.target.object.controller !== 'you' && !e.target.object.all);
      if (!etb.length || (attacking && !etb.some(e => /\battacking\b/i.test(String(e.target.object.text || ''))))) continue;
      let best = 0;
      for (const e of etb) { const f = Object.assign({}, e.target.object, { controller: null }); let dmg = Infinity;
        if (e.op === 'damage') { try { dmg = F.quantity(g, e.n, { src: o }, 0) || 0; } catch (_) { dmg = 0; } }
        for (const x of g.foreignBf()) { const h = x.home || g; if (x.phasedOut || !h.isCreature(x) || h.hasKw(x, 'hexproof') || h.hasKw(x, 'shroud')) continue;
          let ok = false; try { ok = F.matches(h, f, x, o) !== false; } catch (_) { ok = false; } if (!ok) continue;
          if (e.op === 'damage' && (dmg < h.chars(x).toughness - (x.damage || 0) || h.hasKw(x, 'indestructible'))) continue;
          if (e.op === 'destroy' && h.hasKw(x, 'indestructible')) continue;
          best = Math.max(best, threat(g, x)); } }
      if (best < need) continue;
      const info = o.zone === 'command' ? g.castable(o, 'command') : handCast(g, o);
      if (info) return { obj: o, info };
    }
    return null;
  }
  function offTurnFlash(g) {
    return g.you.hand.concat(g.you.command.filter(x => x.isCommander)).filter(o => o.def && o.def.isPermanent && !o.def.isLand && RKWp.hasFlash(o.def));
  }
  function selfEtbOf(d) {
    return (d.triggers || []).filter(r => r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self && !(r.a.trigger.subject.types || []).length).flatMap(r => r.a.effects || []);
  }
  function removalFor(g, target) {
    let best = null;
    for (const o of g.you.hand) {
      if (!holdRemoval(g, o.def) || !canHit(g, o.def, target)) continue;
      const info = handCast(g, o);
      if (info && (!best || o.def.mv < best.obj.def.mv)) best = { obj: o, info };
    }
    return best;
  }
  const COMBAT_KW = new Set(['first strike', 'double strike', 'deathtouch', 'indestructible', 'trample', 'lifelink']);
  /**
   * A spell all of whose targets it only helps ("Put two +1/+1 counters on target creature. It gains … until end of turn",
   * Angelfire Ignition; any "target creature gets +N/+N"): worth a card only on a creature of our own. (Reported 23 Dec: the
   * Feather deck, with no creature out, cast Angelfire Ignition on an opponent's commander — the engine rightly offers every
   * legal target of a spell that is cast, so the choice not to cast is the pilot's.)
   */
  const HARM_KW = new Set(['defender', 'cant_block', 'cant_attack', 'goaded', 'decayed']);
  function helpsItsTarget(d) {
    if (d._helps !== undefined) return d._helps;
    let out = false;
    if (!d.isPermanent && !d.isLand) {
      const es = spellEffects(d).filter(e => !effects.isPhantom(e));
      const aimed = es.filter(e => e.target && e.target.n_targets && e.target.object);
      const good = e => { const f = e.target.object;
        if (f.controller === 'opp' || f.all || !(f.types || []).includes('creature')) return false;
        if (e.op === 'pump') return !!e.pump && !e.n && e.pump.p >= 0 && e.pump.t >= 0 && e.pump.p + e.pump.t > 0;
        if (e.op === 'put_counter') return (e.counter_kind || '+1/+1') === '+1/+1';
        if (e.op === 'grant_keyword') return !HARM_KW.has(String(e.keyword || '').toLowerCase());
        // (a304 game 40: Run for Your Life, "One or two target creatures each gain haste … They can't be blocked this turn except
        // by creatures with haste", cast with its one creature under Lightning Greaves: evasion given is help too)
        if (e.op === 'restriction') return /^(?:cant_be_blocked|blocked_only_by)$/.test(e.restriction_kind || '');
        // (r1 replay of a307 game 5: Legolas's Quick Reflexes, "Untap target creature. Until end of turn, it gains reach, hexproof, and …",
        // cast at an opponent's Ragost with no creature of its own): an untap is help, unless the spell also takes it (Threaten's control)
        if (e.op === 'untap') return !/\bgain control\b/i.test(String(d.text || '')) && !spellEffects(d).some(x => x && (TAKE_OPS.has(x.op) || x.op === 'tap' || x.op === 'fight' || x.op === 'damage'));
        return false; };
      out = aimed.length > 0 && aimed.every(good) && es.every(e => aimed.includes(e) || !(e.target && /^(?:target_|each_opp|opp)/.test(String(e.target.who || ''))));
    }
    return (d._helps = out);
  }
  /** { p, t, kws } when the card is an instant that makes one creature of yours better in a fight, else null. */
  function trickOf(d, g) {
    if (d._trick !== undefined) return d._trick;
    let out = null, varies = false;
    if (isInstant(d) && !d.isPermanent) {
      let es = spellEffects(d), to1 = false;
      /* "If target creature has toughness 5 or greater, it gets +4/-4 until end of turn. Otherwise, it gets +4/-X until end of turn,
         where X is its toughness minus 1." (Blood Lust): a condition arm and its "Otherwise" arm, each a pump of the same target. Read
         as one trick: the smaller power, and its toughness taken as 1 (each arm leaves it at 1 or more, never more than it had) */
      const arms = es.length === 2 && es.every(e => e.op === 'branch' && e.condition && (e.sub || []).length === 1 && e.sub[0].op === 'pump') && !require("./read/branch").isOtherwise(es[0].condition) && require("./read/branch").isOtherwise(es[1].condition) ? es.map(e => e.sub[0]) : null;
      if (arms) {
        const pw = arms.map(e => e.pump && !e.n ? { p: +e.pump.p, t: +e.pump.t } : (m => m ? { p: +m[1], t: null } : null)(/\bgets \+(\d+)\/-X until end of turn, where X is its toughness minus 1\b/i.exec(String(e.text || ''))));
        if (pw.every(Boolean) && pw.some(x => x.t === null || x.t < 0)) { to1 = true; es = [Object.assign({}, arms[0], { pump: { p: Math.min(...pw.map(x => x.p)), t: -1 } })]; }
      }
      if (!es.some(e => effects.isPhantom(e) || e.op === 'damage' || e.op === 'counter_spell' || (ex('shrink') && shrinkOf(e) > 0))) {
        let p = 0, t = 0, single = false, per = null; const kws = [];
        for (const e of es) {
          const f = e.target && e.target.object;
          if (!f || f.controller === 'opp' || f.all) continue;
          if (e.op === 'pump' && e.pump && !e.n) { p += e.pump.p; t += e.pump.t; single = true; }
          // tw a301 game 42 (Aspect of Hydra, "Target creature gets +X/+X until end of turn, where X is your devotion to green", cast in
          // main 1 on a creature that had just entered): a pump of an amount read now is a trick too (its size counted as it is now)
          else if (e.op === 'pump' && !e.pump && e.n && e.n.kind === 'x' && /\bgets \+X\/\+X until end of turn\b/i.test(String(e.text || ''))) {
            let v = 1; if (g) try { const q = F.quantity(g, e.n, {}, null); if (Number.isFinite(q)) v = Math.max(0, q); } catch (_) { v = 1; }
            p += v; t += v; single = true; varies = true; }
          // (u mix190 g38: Might of the Masses' "Target creature gets +1/+1 until end of turn for each creature you control" cast in the
          // first main phase on Tana, just cast and summoning sick): a pump for each of a count is a trick too, at one of it (the count
          // is not known here)
          else if (e.op === 'pump' && e.pump && e.n && e.n.kind === 'count' && Number.isFinite(+e.pump.p) && Number.isFinite(+e.pump.t) && +e.pump.p >= 0 && +e.pump.t >= 0 && (+e.pump.p > 0 || +e.pump.t > 0)) { p += +e.pump.p; t += +e.pump.t; single = true; per = e.n; }
          // (u mix346 g9: Primal Bellow's "Target creature gets +1/+1 until end of turn for each Forest you control", its amount only the
          // words (read/pump.js rd.p / rd.t: nothing fixed, +1/+1 per Forest), cast before combat on Ayumi, the Last Visitor, just cast and
          // summoning sick): the same trick, read from its words
          else if (e.op === 'pump' && !e.pump && e.n && e.n.kind === 'count' && e.rd && e.rd.amount && !e.rd.animate && Array.isArray(e.rd.p) && Array.isArray(e.rd.t) && +e.rd.p[0] === 0 && +e.rd.t[0] === 0
            && +e.rd.p[1] >= 0 && +e.rd.t[1] >= 0 && (+e.rd.p[1] > 0 || +e.rd.t[1] > 0)) { p += +e.rd.p[1]; t += +e.rd.t[1]; single = true; per = e.n; }
          else if (e.op === 'put_counter' && (e.counter_kind || '+1/+1') === '+1/+1') { p += 1; t += 1; single = true; }
          else if (e.op === 'grant_keyword' && COMBAT_KW.has(String(e.keyword || '').toLowerCase())) { kws.push(String(e.keyword).toLowerCase()); single = true; }
        }
        if (single && (p || t || kws.length || varies)) out = to1 ? { p, t, kws, to1 } : per ? { p, t, kws, per } : { p, t, kws };
      }
    }
    if (varies) return out;   // (not kept: its size changes with the board)
    return (d._trick = out);
  }
  /** trickOf, with a pump "for each" of a count (tk.per) counted now (Might of the Masses: our creatures). */
  function trickNow(g, d, obj) {
    const tk = trickOf(d); if (!tk || !tk.per) return tk;
    let n = 1; try { n = F.quantity(g, tk.per, { src: obj, announcing: true }, 1); } catch (_) { n = 1; }
    n = Number.isFinite(+n) ? Math.max(0, +n) : 1;
    return Object.assign({}, tk, { p: tk.p * n, t: tk.t * n });
  }
  /** Is this card kept for another player's turn (or for combat) rather than cast in a main phase? */
  function held(g, obj) {
    const d = obj.def;
    if (!g.table || d.isLand) return false;
    return !!(counterEffect(d) || protection(d) || phasesAll(d) || holdRemoval(g, d) || (trickOf(d, g) && !castTriggers(g, obj)));
  }
  function responseReserve(g) {
    if (!g.table || g.bf.filter(o => o.def.isLand).length < 4) return 0;
    const costs = [];
    for (const o of g.you.hand) {
      if (counterEffect(o.def)) costs.push(o.def.mv);
      else if (protection(o.def) && g.bf.some(x => !x.def.isLand && threat(g, x) >= 5)) costs.push(o.def.mv);
      else if (holdRemoval(g, o.def) && enemyTargetValue(g, o.def) >= 5) costs.push(o.def.mv);
      else if (trickOf(o.def, g) && o.def.mv <= 2 && !castTriggers(g, o) && g.bf.some(x => g.isCreature(x))) costs.push(o.def.mv);
    }
    return costs.length && P.reserve ? Math.min(3, Math.min(...costs)) : 0;
  }
  // A bluff this turn (P.bluff)? Rolled once per turn on its own seeded draw (seat, turn), so the game's random sequence is untouched.
  function bluffing(g) {
    if (!P.bluff || !g.table || landsInPlay(g) < 4) return false;
    if (g._bluffKey !== g.turnKey) { g._bluffKey = g.turnKey; let x = ((g.seat || 0) * 7919 + (g.turnSeq || 0) * 104729 + 0x9e3779b9) >>> 0; x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0; x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0; g._bluff = ((x ^ (x >>> 16)) >>> 0) / 4294967296 < P.bluff; }
    return g._bluff;
  }
  function ninjaReserve(g) {
    const hold = responseReserve(g) || (bluffing(g) ? 2 : 0);
    if (hold) return Math.max(hold, ninjaOnly(g));
    return ninjaOnly(g);
  }
  function ninjaOnly(g) {
    if (g.phase !== 'main1') return 0;
    const ninjas = g.you.hand.filter(o => o.def.ninjutsu);
    if (g.commander && g.commander.zone === 'command' && g.commander.def.ninjutsu && g.commander.def.ninjutsu.commander) ninjas.push(g.commander);
    if (!ninjas.length || !g.bf.some(o => g.isCreature(o) && canAttack(g, o))) return 0;
    return Math.min(...ninjas.map(o => o.def.ninjutsu.cost.mv));
  }

  // ── a real table: threat, blocks, attacks ───────────────────────────────────
  // How much a permanent is worth removing / how much its owner wants to keep it.
  const threat = (g, o) => {
    let v = (o.isCommander ? 6 : 0) + (o.isToken ? 0.5 : o.def.mv) + (g.isCreature(o) ? Math.max(0, (o.home || g).combatPower ? (o.home || g).combatPower(o) : g.chars(o).power) * 0.75 : 0) + (o.def.isLand ? -4 : 0);
    if (!ex('threat') || o.def.isLand || o.isToken) return v;
    // What it does: an engine or a combo piece outranks a bigger body.
    const p = profile(g, o.def);
    v += Math.min(5, Math.max(0, p.value) * 0.35) + (p.engine ? 2 : 0);
    const pieces = o.home && o.home.comboPieces;
    if (pieces && pieces.has(o.def.name)) v += 5;
    // What stops our graveyard combo: graveyard hate goes first.
    if (comboPlan(g) && !g.isCreature(o) && /\bgraveyards?\b/i.test(o.def.text || '') && /\b(exile|instead|can'?t)\b/i.test(o.def.text || '')) v += 8;
    return v;
  };
  /** How dangerous a player is: board, cards, mana, combo pieces out — not just life. */
  function playerThreat(g, p) {
    const x = p.game;
    let v = boardPower(x) + p.life / 4;
    if (!ex('pthreat')) return v;
    v += x.you.hand.length * 0.8 + landsInPlay(x) * 0.5;
    for (const o of x.bf) if (!o.def.isLand && !o.isToken) { const pr = profile(x, o.def); v += (pr.engine ? 2 : 0) + Math.min(3, Math.max(0, pr.value) * 0.2) + (x.comboPieces && x.comboPieces.has(o.def.name) ? 5 : 0); }
    return v;
  }
  // A player under "whenever enchanted player is attacked" (Curse of Opulence): attacking them pays.
  const cursedAttacked = (g, p) => !!(g.table && g.table.curses) && g.table.games.some(x => !x.eliminated && x.bf.some(o => o.enchantsPlayer === p.game && /enchanted player is attacked/i.test(o.def.text || '')));
  const boardPower = game => !game ? 0 : game.bf.reduce((n, o) => n + (game.isCreature(o) ? Math.max(0, game.combatPower(o)) : 0), 0);
  /** "Target creature gets -N/-N until end of turn" (Dismember): N, for a spell aimed at one creature not limited to ours; else 0. */
  // (mix53, Sickening Shoal "-X/-X" / Death Wind "Target creature gets -X/-X until end of turn", its pump only the text and an X: cast for its pitch with no creature but our
  // own Nether Traitor, no target chosen): an X shrink is one too, judged at an X of three as the profile judges X spells
  const xShrink = e => !!(e && e.op === 'pump' && !e.pump && e.n && e.n.kind === 'x' && /^(?:target creature gets )?-X\/-X\b/i.test(String(e.text || '').trim()));
  const shrinkOf = e => (e && e.op === 'pump' && (xShrink(e) || (e.pump && !e.n && e.pump.t < 0 && e.pump.p <= 0)) && e.target && e.target.object && !e.target.object.all && e.target.object.controller !== 'you' && !e.target.object.or_self ? (xShrink(e) ? 3 : -e.pump.t) : 0);
  const shrinkSpell = d => { const es = spellEffects(d); return !d.isPermanent && es.length > 0 && es.every(e => shrinkOf(e) > 0); };
  const shrinkKills = (g, e, o) => { const h = o.home || g, c = h.chars(o); return c.toughness - (o.damage || 0) <= shrinkOf(e); };
  // (mix12: Black Sun's Zenith, "Put X -1/-1 counters on each creature", was judged a +1 spell and cast by a Hapatra deck into ten of
  // its own creatures for three tokens of theirs: -1/-1 counters on each creature are a mass shrink like -X/-X)
  const ctrShrink = x => x.op === 'put_counter' && x.counter_kind === '-1/-1' && !!x.n && (x.n.kind === 'x' || (x.n.kind === 'fixed' && +x.n.value >= 1)) && !(x.target && x.target.object && x.target.object.text);   // (not Misfortune's "each creature that player controls", one mode of an opponent's choice with its own damage)
  // (mix449 g9, Mythos of Snapdax held at 4-6 mana with no creature of ours against seven: "Each player chooses an artifact, a creature,
  // an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest"): the sacrifice
  // read/sacrifice_forced.js files as 'rest' with a keep of each kind, a creature among them, is a sweeper each player keeps one of
  const keepEachRd = (d, x) => { if (!x || x.op !== 'sacrifice_forced' || x.condition || !x.target || x.target.who !== 'each_player') return null;
    try { const a = ['statics', 'triggers', 'activated'].flatMap(k => d[k] || []).map(r => r && r.a).find(a => a && (a.effects || []).includes(x)) || null;
      const rd = x.rd && x.rd.form ? x.rd : require('./read/sacrifice_forced').read(x, a, d, undefined);
      return rd && rd.form === 'rest' && rd.f && rd.keep && (rd.keep.kinds || []).includes('creature') ? rd : null; } catch (_) { return null; } };
  // (mix471 g21, Slaughter the Strong held three turns at 8 mana by a board of walls and 1/1s facing a 28/28 trampler: "Each player
  // chooses any number of creatures they control with total power 4 or less, then sacrifices all other creatures they control", a
  // branch on its words around the sacrifice): read/sacrifice_forced.js files it as 'rest' with a keep of total power; each player
  // keeps the best set under that power (chooseKeepPower) and loses the rest
  const keepPowerRd = x => { const subs = x && x.op === 'branch' && !x.target && x.condition && x.condition.rd && x.condition.rd.k === 'text' ? (x.sub || []) : [x];
    for (const y of subs) { if (!y || y.op !== 'sacrifice_forced' || y.condition || !y.target || y.target.who !== 'each_player') continue;
      const rd = y.rd; if (rd && rd.form === 'rest' && rd.keep && Number.isFinite(+rd.keep.power) && rd.keep.power !== null && rd.f && (rd.f.types || []).includes('creature')) return rd; }
    return null; };
  // (mix456 g20, Spectral Deluge held at five Islands, "Return each creature your opponents control with toughness X or less …"; Ruinous
  // Ultimatum, "Destroy all nonland permanents your opponents control", held in all 146 snapshots it sat in): a one-sided mass bounce or
  // tuck is a sweeper too, and so is one whose kind is only in its words ("nonland permanents": no types)
  const sweepShape = d => spellEffects(d).some(x => keepEachRd(d, x) || keepPowerRd(x)) || spellEffects(d).some(x => (/^(destroy|exile|sacrifice_forced)$/.test(x.op) || (/^(bounce|tuck)$/.test(x.op) && x.target && x.target.object && x.target.object.controller === 'opp') || ctrShrink(x) || (x.op === 'pump' && ((x.pump && x.pump.t <= -2 && x.pump.p <= 0) || (!x.pump && /-X\/-X/i.test(x.text || ''))))) && x.target && x.target.object && x.target.object.all
    && x.target.object.controller !== 'you' && (x.target.object.controller !== 'opp' || ex('wrath1')) && ((x.target.object.types || []).some(t => /creature|permanent/i.test(t)) || (!(x.target.object.types || []).length && x.target.object.controller === 'opp' && /\bpermanents?\b/i.test(String(x.target.object.text || ''))))
    && (!x.target.object.zone || x.target.object.zone === 'battlefield') && (!x.zone_from || x.zone_from === 'battlefield'));   // (mix23 Crypt Incursion: "exile all creature cards from target player's graveyard" is no sweeper)
  // Power a sweeper removes from our board and from the opponents', reading its filter and (for damage) its size.
  function sweepToll(g, d, only, x) {
    // A spell's own effects, or (Massacre Wurm) what a permanent does as it enters; `only`: one mode's effects (modalTolls).
    // (Also a Saga's chapters, One Ring to Rule Them All: it sweeps a turn after it is cast. `x`: the X a "deals X damage to each
    // creature" would be cast for.)
    // (a310 game 61: a Saga's chapter I, Hidetsugu Consumes All's "Destroy each nonland permanent with mana value 1 or less", is what it
    // does as it enters too)
    const ch1 = r => r.a.trigger.event === 'saga_chapter' && /^lore_counter=1$/.test(String((r.a.trigger.condition || {}).metric || ''));
    const effs = only ? only : d.isPermanent ? d.triggers.filter(r => r.a.trigger && ((r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self && !(r.a.trigger.subject.types || []).length) || ch1(r) || (ex('selfsweep') && r.a.trigger.event === 'saga_chapter'))).flatMap(r => r.a.effects || []) : spellEffects(d);
    const shrink = x => ctrShrink(x) || (x.op === 'pump' && ((x.pump && x.pump.t < 0 && x.pump.p <= 0) || (!x.pump && /-X\/-X/i.test(x.text || ''))));
    const kp = !d.isPermanent && effs.map(keepPowerRd).find(Boolean);
    if (kp) { const lostK = game => { const cs = game.bf.filter(o => o.zone === 'battlefield' && (o.home || game) === game && game.isCreature(o)); let keep; try { keep = new Set(api.chooseKeepPower(game, cs, +kp.keep.power) || []); } catch (_) { keep = new Set(); }
        return cs.filter(o => !keep.has(o)).reduce((t, o) => t + Math.max(0, game.chars(o).power) + (ex('sweep3') ? 2 : 0) + (game === g && o.isCommander ? 6 : 0), 0); };
      return { mine: lostK(g), theirs: g.opps.filter(x => !x.dead && x.game).reduce((t, x) => t + lostK(x.game), 0) }; }
    const e = effs.find(x => (/^(destroy|exile|damage|bounce|tuck|sacrifice_forced)$/.test(x.op) || shrink(x)) && x.target && x.target.object && x.target.object.all && x.target.object.controller !== 'you' && (!x.target.object.types || !x.target.object.types.length || x.target.object.types.some(t => /creature|permanent/i.test(t)) || (x.op === 'destroy' && x.target.object.types.every(t => /^(?:artifact|enchantment)$/i.test(t)))) && (d.isPermanent || x.target.object.controller !== 'opp' || ex('wrath1'))) || effs.find(x => keepEachRd(d, x));
    if (!e) return null;
    const eo = e.target.object || {};   // (a keep-one-of-each sacrifice targets players, with no object)
    const oneSided = eo.controller === 'opp';
    // mix437 g13 (Tragic Arrogance held eight turns with the opponents' boards three times ours: "For each player, you choose ... a
    // creature ... Then each player sacrifices all other nonland permanents they control", toll 0 / 0, its "not chosen" words
    // matching nothing): the sacrifice read/sacrifice_forced.js files as 'spared_rest' takes what its filter names, less the one
    // creature the caster keeps for each player (ours the best, an opponent's the least: chooseSpared)
    let spared = null;
    if (e.op === 'sacrifice_forced') { try { const a = ['statics', 'triggers', 'activated'].flatMap(k => d[k] || []).map(r => r && r.a).find(a => a && (a.effects || []).includes(e)) || null; const rd = e.rd && e.rd.form ? e.rd : require('./read/sacrifice_forced').read(e, a, d, undefined); if (rd && rd.f && (rd.form === 'spared_rest' || (rd.form === 'rest' && keepEachRd(d, e)))) spared = rd; } catch (_) { spared = null; } }
    const f = spared ? Object.assign({}, spared.f, { all: null, controller: null, zone: null }) : Object.assign({}, eo, { all: null, controller: null, zone: null });
    // (a835 game 19: Last One Standing, "Choose a creature at random, then destroy the rest", toll 0 / 0 and never cast in any batch, its
    // words a filter gap): the one spared at random (read/destroy.js 'rest') is no filter; every creature is counted
    if (/^the rest, after one is chosen at random to survive$/i.test(String(f.text || '').trim())) f.text = null;
    // (mix471 g21, Expel the Interlopers held from turn 1 to turn 8 into a 28/28 and a 10/10 Hydra, toll 0 / 0; Fell the Mighty the same,
    // mix460 g12): "with power greater than or equal to the chosen number" and "with power greater than target creature's power" match
    // nothing without a source. The number chooseNumber picks as it resolves (read from "choose a number between A and B"), or the aim
    // chooseCreatures picks for 'power_floor', and every creature above it
    const cast0 = d.isPermanent ? null : g.you.hand.find(o => o.def === d) || null;
    let cut = null, cn = null;
    if (cast0 && /\bthe chosen number\b/i.test(String(f.text || ''))) { const m = /\bchoose a number between (\d+) and (\d+)\b/i.exec(String(d.text || '')); if (m) { try { cn = +api.chooseNumber(g, cast0, +m[1], +m[2]); } catch (_) { cn = null; } if (!Number.isFinite(cn)) cn = null; } }
    if (e.op === 'destroy' && e.rd && e.rd.form === 'power_floor' && !e.rd.below && g.foreignBf) {
      const legal = g.bf.concat(g.foreignBf()).filter(o => o.zone === 'battlefield' && (o.home || g).isCreature(o));
      let aim = null; try { aim = (api.chooseCreatures(g, legal, 1, 'power_floor', { src: cast0 }) || [])[0] || null; } catch (_) { aim = null; }
      if (aim) cut = (aim.home || g).chars(aim).power; }
    let n = null;
    if (e.op === 'damage') { if (x != null && e.n && e.n.kind === 'x') n = x; else { try { n = F.quantity(g, e.n, {}, null); } catch (_) { n = null; } } }
    if (shrink(e)) { let k = null; if (e.n && e.n.kind !== 'x') { try { k = F.quantity(g, e.n, {}, null); } catch (_) { k = null; } } n = e.pump ? -e.pump.t * (e.n ? (k == null ? 1 : k) : 1) : (e.n && e.n.kind === 'x' ? null : k); }
    // house C40 (Austere Command: both creature modes, twice, with the artifact and enchantment modes never weighed): a mode
    // that destroys all artifacts or all enchantments has a toll too (each one its mana value, at least 1, at most 6)
    // (tw, Cleansing Meditation "Destroy all enchantments" cast with none on the battlefield at 99: the whole boards were its toll):
    // a plain spell's too, not only a mode's
    const things = (eo.types || []).length > 0 && eo.types.every(t => /^(?:artifact|enchantment)$/i.test(t));
    // house C8 (Sunblast Angel, "destroy all tapped creatures", cast by tapping the caster's own Giada for mana): an untapped
    // creature of ours whose mana the spell needs (our other untapped sources fall short of its mana value) is tapped by then
    let dorks = null;
    const tapsFor = o => { if (!f.tapped || o.tapped) return false; if (!dorks) { dorks = new Set(); try { const srcs = g.sources().filter(x => x.obj && x.obj.zone === 'battlefield' && !x.obj.tapped && (x.units || []).length); const other = srcs.filter(x => !g.isCreature(x.obj)).length; if (other < (d.mv || 0)) for (const x of srcs) if (g.isCreature(x.obj)) dorks.add(x.obj); } catch (_) { /* no view of the sources: nothing counted */ } } return dorks.has(o); };
    const dies = (game, o) => {
      if (things) { let h2; try { h2 = !game.isCreature(o) && F.matches(g, f, o, null); } catch (_) { h2 = false; } return !!h2 && !game.chars(o).keywords.has('indestructible'); }
      if (!game.isCreature(o)) return false;
      let hit; try { hit = cut != null ? game.chars(o).power > cut : F.matches(g, game === g && tapsFor(o) ? Object.assign({}, f, { tapped: null }) : f, o, cn != null ? cast0 : null); } catch (_) { hit = true; }   // (the caster's view, as it resolves: "the number of cards in your hand" is ours)
      if (!hit) return false;
      const c = game.chars(o);
      // tw r13 game 40 (Blasphemous Act cast into Lyra Dawnbringer and Avacyn, Angel of Hope alone): lethal damage destroys (704.5g),
      // so an indestructible creature survives it too
      if ((e.op === 'destroy' || e.op === 'damage') && c.keywords.has('indestructible')) return false;
      return (e.op !== 'damage' && !shrink(e)) || n == null || !Number.isFinite(n) || c.toughness - (o.damage || 0) <= n;
    };
    // A body counts for more than its power: a dozen 1/1 Goblins is a board worth sweeping.
    // (house C8 / C40: our own commander among the dead costs its next cast two more mana and a turn: 6 more)
    // (r1 replay of a307 game 11: Divine Reckoning, "Each player chooses a creature they control. Destroy the rest.", cast with each
    // opponent holding one creature: nothing destroyed): each player keeps one, the one worth most of those it would lose
    const keepOne = /\beach player chooses an? (?:creature|nonland permanent|permanent) they control\b[^.]*\. destroy the rest\b/i.test(String(e.text || d.text || ''));
    const lost = game => { const vs = game.bf.map(o => dies(game, o) ? (things ? Math.max(1, Math.min(6, o.def.mv || 0)) : Math.max(0, game.chars(o).power) + (ex('sweep3') ? 2 : 0) + (game === g && o.isCommander ? 6 : 0)) : null).filter(v => v != null);
      return vs.reduce((t, v) => t + v, 0) - (keepOne && vs.length ? Math.max(...vs) : 0) - (spared && !things && vs.length ? (game === g || spared.form === 'rest' ? Math.max(...vs) : Math.min(...vs)) : 0); };
    // A spell in our hand has left it by the time it resolves ("the number of cards in your hand": Nightmare Unmaking): out while counted.
    const hand = g.you.hand, at = d.isPermanent ? -1 : hand.findIndex(o => o.def === d), held = at >= 0 ? hand.splice(at, 1)[0] : null;
    const had = cast0 && Object.prototype.hasOwnProperty.call(cast0, "chosenNumber"), was = cast0 ? cast0.chosenNumber : undefined; if (cn != null) cast0.chosenNumber = cn;
    try { return { mine: oneSided ? 0 : lost(g), theirs: g.opps.filter(x => !x.dead).reduce((t, x) => t + lost(x.game), 0) }; }
    finally { if (held) hand.splice(at, 0, held); if (cn != null) { if (had) cast0.chosenNumber = was; else delete cast0.chosenNumber; } }
  }
  // A modal spell with a mode that sweeps (Perplexing Test, Austere Command): estimate() scores a mass removal that also hits
  // our side -50 and a modal spell by its best mode, so such a spell was never a sweeper and never cast. Each sweeping mode's
  // toll ({ i, mine, theirs }), the one that costs the opponents most against us first; null when no mode sweeps.
  function modalTolls(g, d) {
    if (!g.table || d.isPermanent) return null;
    const m = spellEffects(d).find(e => e.op === 'modal' && e.modes && e.modes.options);
    if (!m) return null;
    const ts = m.modes.options.map((o, i) => { const t = sweepToll(g, d, [].concat(o)); return t && { i, mine: t.mine, theirs: t.theirs }; }).filter(Boolean);
    if (!ts.length) return null;
    ts.sort((a, b) => modeWorth(g, b) - modeWorth(g, a)); ts.choose = Math.max(1, +m.modes.choose || 1); return ts;
  }
  // (mix479 g13, Austere Command held at 11 mana and 19 life into a 7/7 Kratos and a 10/10 Ojer Taq: its "creatures with mana value 4
  // or greater" mode took our 4/4 commander too, 12 / 24, and was ranked under "mana value 3 or less", 0 / 6; only the first was
  // tried, and the mode chooser would not have picked it): a sweeping mode is worth what it costs the opponents against twice what it
  // costs us, or, when sweepNow would cast it on its own (under the gun), against once
  const modeWorth = (g, t) => Math.max((t.theirs - 2 * t.mine) / 2, sweepNow(g, t.mine, t.theirs) > 0 ? (t.theirs - t.mine) / 2 : -Infinity);
  // "Deals X damage to each creature" (Spiteful Banditry): the X, up to what we can pay, that costs the opponents the most for the
  // least of ours — never simply all the mana we have. 0: no X is worth it, and the card waits.
  // (Not an X that also reaches players — Earthquake is a finisher as well, and is left to take all the mana.)
  const xSweeper = d => { if (d._xSweep != null) return ex('sweepx') && d._xSweep;
    const effs = flat(d.isPermanent ? d.triggers.flatMap(r => r.a.effects || []) : spellEffects(d)), xs = effs.filter(e => e.n && e.n.kind === 'x');
    const board = e => e.op === 'damage' && e.target && e.target.object && e.target.object.all && e.target.object.controller !== 'opp' && e.target.object.controller !== 'you' && (e.target.object.types || []).length > 0 && e.target.object.types.every(t => /^creature$/i.test(t));
    // (Nor one whose creatures depend on a choice made as it resolves — Sudden Demise's "of the chosen color": what it will hit
    // is not known while X is being paid, so it is not sized here.)
    const chosen = effs.some(e => e.op === 'choose') || xs.some(e => /\bchosen\b/i.test(String((e.target && e.target.object && e.target.object.text) || '')));
    d._xSweep = !!(d.cost && d.cost.x) && xs.length > 0 && xs.every(board) && !chosen && !/\beach (?:player|opponent)\b|\bany target\b/i.test(d.text || '');
    return ex('sweepx') && d._xSweep; };
  function sweepX(g, d, max) {
    let best = 0, bv = 0;
    for (let x = 1; x <= max; x++) { const t = sweepToll(g, d, null, x); if (!t) return max; const v = t.theirs - 2 * t.mine; if (v > bv) { bv = v; best = x; } }
    return best;
  }
  // A Saga of ours with a chapter still to come that destroys creatures: what it will kill is not cast into it.
  const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6 };
  function doomedBySaga(g, obj) {
    if (!ex('selfsweep') || !obj.def.isCreature) return false;
    for (const s of g.bf) {
      if (!s.def.subtypes || !s.def.subtypes.includes('Saga')) continue;
      const lore = (s.counters || {}).lore || 0;
      for (const r of s.def.triggers) {
        if (!r.a.trigger || r.a.trigger.event !== 'saga_chapter' || !((ROMAN[String((r.a.trigger.condition || {}).text || '').trim().toLowerCase()] || 0) > lore)) continue;
        for (const e of r.a.effects || []) {
          if (!/^(destroy|exile)$/.test(e.op) || !e.target || !e.target.object || !e.target.object.all || e.target.object.controller === 'opp' || !(e.target.object.types || []).some(t => /creature|permanent/i.test(t))) continue;
          try { if (F.matches(g, Object.assign({}, e.target.object, { all: null, controller: null, zone: null }), obj, null)) return true; } catch (_) { /* unread filter: not counted */ }
        }
      }
    }
    return false;
  }
  // Would this spell's opposing-target effects find something worth a card?
  const flat = list => (list || []).flatMap(e => (e.op === 'modal' && e.modes ? (e.modes.options || []).flatMap(flat) : e.op === 'branch' ? flat(e.sub) : [e]));
  // (Innocent Blood, "Each player sacrifices a creature", never cast with no creature of ours and an opponent's Craw Wurm out: profile
  // gave it no opposing target): an edict on each player is one too; enemyTargetValue weighs it at nothing while we have a creature
  const edictStep = e => e.op === 'sacrifice_forced' && e.target && /^(each_opponent|target_opponent|target_player|each_player)$/.test(e.target.who || '');
  // (house25 Entrapment Maneuver, "Target player sacrifices an attacking creature … You create X 1/1 Soldiers, where X is that creature's
  // toughness", cast in its own main phase: the tokens counted off the sacrificed creature are the edict's, not a spell of their own)
  const offThat = e => /\bthat creature'?s?\b|\bthe sacrificed creature\b/i.test(String((e.n && e.n.formula) || ''));
  const isEdict = def => { const es = flat(def.statics.flatMap(rec => rec.a.effects || [])); return es.length > 0 && edictStep(es[0]) && es.every(e => edictStep(e) || offThat(e)); };
  // tw r14 game 42 (Overload cast unkicked for {R} at a Staff of Domination: "Destroy target artifact if its mana value is 2 or less. If
  // this spell was kicked, destroy that artifact if its mana value is 5 or less instead"): the highest mana value the destroy can
  // take, its kicked number when the spell is kicked (or, not cast yet, when the kicker can be paid too); Infinity with no such words
  function destroyMvCap(g, def, src) {
    const e = flat(def.statics.flatMap(r => r.a.effects || [])).find(x => x.op === 'destroy' && x.target && /^if its mana value is \d+ or less$/i.test(String((x.condition && x.condition.text) || '').trim()));
    if (!e) {
      // (a831 game 46: Fatal Push, "Destroy target creature if it has mana value 2 or less. Revolt — … 4 or less instead if a permanent
      // left the battlefield under your control this turn", cast at the end of a turn at The Beamtown Bullies, mana value 4, with no
      // permanent of ours gone: not destroyed): the cap read/destroy.js keeps (rd.ifMv), checked as it resolves; the "instead" line's
      // when its branch condition holds now
      const rdOf = (x, a) => { try { return x.rd && x.rd.form !== undefined ? x.rd : require('./read/destroy').read(x, a, def); } catch (_) { return null; } };
      let cap = Infinity;
      for (const r of def.statics) for (const x of (r.a && r.a.effects) || []) {
        if (x && x.op === 'destroy' && !x.condition) { const rd = rdOf(x, r.a); if (rd && rd.ifMv && rd.ifMv.op === '<=' && !rd.instead) cap = Math.min(cap, +rd.ifMv.n); }
        if (x && x.op === 'branch' && x.condition && cap < Infinity) { let on = false; try { on = F.condition(g, x.condition, { src: src || null }) === true; } catch (_) { on = false; }
          if (on) for (const y of x.sub || []) { if (!y || y.op !== 'destroy') continue; const rd = rdOf(y, r.a); if (rd && rd.instead && rd.ifMv && rd.ifMv.op === '<=') cap = Math.max(cap, +rd.ifMv.n); } } }
      return cap;
    }
    let cap = +/(\d+)/.exec(e.condition.text)[1];
    const k = /\bif this spell was kicked, [^.]*\bif its mana value is (\d+) or less instead\b/i.exec(def.text || ''), kc = /\bkicker \{(\d+)\}/i.exec(def.text || '');
    if (k && (src && src.kicked != null ? src.kicked > 0 : kc && g.available() >= (def.mv || 0) + +kc[1])) cap = Math.max(cap, +k[1]);
    return cap;
  }
  // (mix443 g17 Lithomantic Barrage, held nine turns; Flame Slash cast in 1 game of 39, Chandra's Outrage in none of 7): a fixed amount of
  // damage to one target creature or planeswalker, never a player, was worth nothing by estimate (its +1.5 is for spells that can hit a
  // player) and was held all game: it is removal of what that much damage kills
  const burnOf = e => !!(e && e.op === 'damage' && e.n && e.n.kind === 'fixed' && +e.n.value > 0 && e.target && e.target.n_targets && !e.target.up_to && e.target.object && !e.target.object.all && !e.target.object.zone
    && e.target.object.controller !== 'you' && (e.target.object.types || []).length && e.target.object.types.every(t => t === 'creature' || t === 'planeswalker') && (!e.rd || !e.rd.from || e.rd.from === 'self'));
  const votedOf = e => !!(e && (e.op === 'exile' || e.op === 'destroy') && e.target && e.target.object && e.target.object.all && e.target.object.controller === 'opp' && /\bwith the most votes\b/i.test(String(e.target.object.text || '')));
  // (Punishing Punch, "Target creature you control deals damage equal to twice its power to target creature an opponent controls", held
  // in all 35 games it sat in: its amount read as no stat): twice the power is a bite too, of double the damage
  const biteTwice = e => !!(e && e.rd && e.rd.amount == null && e.n && e.n.kind === 'variable' && /^(?:equal to )?twice its power$/i.test(String(e.n.formula || '').trim()));
  const biteOf = e => !!(e && e.op === 'damage' && !e.condition && e.rd && e.rd.from === 'aim_own' && ((e.rd.amount === 'stat' && e.rd.stat === 'power') || biteTwice(e)) && e.target && e.target.object && e.target.object.controller === 'opp' && (e.target.object.types || []).includes('creature'));
  /** An "exchange control of two target <kind>" (rd.two): the pair effects.js picks (one of ours for an opponent's, sharing a type
   *  when the words ask; chooseExchangeTwo when they don't), and its gain to us: theirs' threat less ours'. None of ours: nothing. */
  function swapTwoGain(g, rd) {
    if (rd.notYours) return 0;
    const TY = rd.share === 'permanent' ? ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'] : ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'kindred'];
    const isT = (o, t) => t === 'creature' ? (o.home || g).isCreature(o) : !!(o.def.types && o.def.types.has(t));
    const kind = o => { const n2 = rd.noun2 || 'creature'; return n2 === 'permanent' || isT(o, n2); };
    const ok = o => o.zone === 'battlefield' && !o.phasedOut && kind(o) && (!rd.nonleg || !(o.def.supertypes && o.def.supertypes.has('legendary')))
      && (!rd.noncreature || !(o.home || g).isCreature(o)) && (!rd.nonbasic || !(o.def.supertypes && o.def.supertypes.has('basic'))) && (!rd.nonland || !o.def.isLand);
    const mineAll = g.bf.filter(o => (o.home || g) === g && ok(o)), theirsAll = g.foreignBf().filter(o => ok(o) && !g.hasKw(o, 'hexproof') && !g.hasKw(o, 'shroud'));
    const share = (a, b) => TY.some(t => isT(a, t) && isT(b, t));
    const pair = rd.share ? api.chooseExchangePair(g, mineAll.concat(theirsAll), share, null) : api.chooseExchangeTwo(g, mineAll.concat(theirsAll), null);
    return pair && pair.length === 2 ? Math.max(0, threat(g, pair[1]) - threat(g, pair[0])) : 0;
  }
  function enemyTargetValue(g, def) {
    const mvCap = destroyMvCap(g, def, null);
    let best = 0;
    // (Welcome to the Fold: "If this spell's madness cost was paid, instead …" weighed a cast from hand at any creature): a row only a
    // madness cast takes is not this cast's
    const unpaid = l => (l || []).filter(e => !(e && e.op === 'branch' && e.condition && /\bmadness cost was paid\b/i.test(String(e.condition.text || ''))));
    for (const rec of def.statics) for (const e of (ex('edict') ? flat(unpaid(rec.a.effects)) : rec.a.effects || [])) {
      // An edict: each opponent gives up the creature they value least, so it is worth the sum of those.
      const who = e.target && e.target.who;
      if (ex('edict') && e.op === 'sacrifice_forced' && (who === 'each_opponent' || who === 'target_opponent' || who === 'target_player' || who === 'each_player')) {
        // "… with the greatest mana value among creatures and planeswalkers they control" (Flare of Malice): their best one goes, not
        // their least (the words are the choice, not a filter: read as one, they matched nothing and the edict was worth 0).
        // twin a2 (Urborg Justice, "… sacrifices a creature of their choice for each creature put into your graveyard from the
        // battlefield this turn", none yet): an edict of a counted number that counts nothing now takes nothing
        if (e.n && e.n.kind !== 'fixed') { let n = null; try { n = F.quantity(g, e.n, { src: null, announcing: true }, 1); } catch (_) { n = null; } if (n === 0) continue; }
        const sup = ex('edictmax') && /\bwith the (?:greatest|highest) (?:mana value|power)\b/i.test((e.target.object && e.target.object.text) || '');
        // (the skill switched off, these words are worth nothing, as they were before filter.js read them: a382 Riveteers Charm)
        if (!sup && /\bwith the (?:greatest|highest) (?:mana value|power)\b/i.test((e.target.object && e.target.object.text) || '')) continue;
        const f = Object.assign({ types: ['creature'] }, e.target.object, { controller: null }, sup ? { text: null } : {});
        // (Blasphemous Edict, "Each player sacrifices thirteen creatures", held with five Craw Wurms against none of ours: read as one
        // creature each): an edict of a fixed number above one takes that many of each player's least; one that takes ours too is a
        // sweep, worth what it takes of theirs over ours when it is one worth making (sweepNow)
        const nn = e.n && e.n.kind === 'fixed' ? +e.n.value : 1;
        if (ex('edictn') && !sup && nn > 1) {
          const take = cs => cs.map(o => threat(g, o)).sort((a, b) => a - b).slice(0, nn).reduce((a, v) => a + v + 2, 0);
          const per2 = g.livingOpps().map(p => take(p.game.bf.filter(o => F.matches(p.game, f, o, null))));
          const theirs = who === 'each_opponent' || who === 'each_player' ? per2.reduce((a, b) => a + b, 0) : Math.max(0, ...per2);
          const mineV = who === 'each_player' ? take(g.bf.filter(o => (o.home || g) === g && F.matches(g, f, o, null))) : 0;
          best = Math.max(best, !mineV ? theirs : sweepNow(g, mineV, theirs) > 0 ? theirs - mineV : 0);
          continue; }
        const per = g.livingOpps().map(p => { const cs = p.game.bf.filter(o => F.matches(p.game, f, o, null)); return cs.length ? (sup ? Math.max(...cs.map(o => threat(g, o))) : Math.min(...cs.map(o => threat(g, o)))) + 2 : 0; });
        const mine = who === 'each_player' ? g.bf.filter(o => F.matches(g, f, o, null)).length : 0;
        best = Math.max(best, who === 'each_opponent' || who === 'each_player' ? (mine ? 0 : per.reduce((a, b) => a + b, 0)) : Math.max(0, ...per));
        continue;
      }
      if (ex('shrink') && shrinkOf(e) > 0) { for (const o of g.foreignBf()) if (g.isCreature(o) && shrinkKills(g, e, o) && !g.hasKw(o, 'hexproof') && !g.hasKw(o, 'shroud') && F.matches(g, Object.assign({}, e.target.object, { controller: null }), o, null)) best = Math.max(best, threat(g, o)); continue; }
      // (mix404, Common Goal held whole games: "One or two target creatures you control each deal damage equal to their power to target
      // creature an opponent controls", worth nothing by estimate): a bite (read/damage rd.from 'aim_own', the power of ours) is worth
      // the opponent's creature our strongest one, or two, would kill
      if (biteOf(e)) { const ps = g.bf.filter(o => (o.home || g) === g && g.isCreature(o) && !o.phasedOut).map(o => Math.max(0, g.chars(o).power || 0)).sort((a, b) => b - a);
        const dmg = ps.slice(0, Math.max(1, (e.rd.fromAim && e.rd.fromAim.n) || 1)).reduce((a, b) => a + b, 0) * (biteTwice(e) ? 2 : 1), f = Object.assign({}, e.target && e.target.object, { controller: null });
        if (dmg > 0) for (const o of g.foreignBf()) { const h = o.home || g; if (!h.isCreature(o) || g.hasKw(o, 'hexproof') || g.hasKw(o, 'shroud') || g.hasKw(o, 'indestructible')) continue; let ok = false; try { ok = F.matches(g, f, o, null) !== false; } catch (_) { ok = false; }
          if (ok && h.chars(o).toughness - (o.damage || 0) <= dmg) best = Math.max(best, threat(g, o)); }
        continue; }
      // (mix443 g17, Tranquilize, "Tap target creature an opponent controls and put three stun counters on it", held nine turns into a
      // 6/6 and Syr Konrad): a tap that stuns its target two or more untaps is removal for those turns, not a tap for one combat
      const lock = e.op === 'tap' && (rec.a.effects || []).some(x => x && x !== e && x.op === 'put_counter' && x.counter_kind === 'stun' && x.n && x.n.kind === 'fixed' && +x.n.value >= 2);
      if (votedOf(e)) { const f = Object.assign({}, e.target.object, { all: null, controller: null, text: null });
        for (const o of g.foreignBf()) { const h = o.home || g; if (o.zone !== 'battlefield' || o.phasedOut || o.def.isLand) continue; let ok = false; try { ok = F.matches(h, f, o, null) !== false; } catch (_) { ok = false; }
          if (ok && !(e.op === 'destroy' && h.chars(o).keywords.has('indestructible'))) best = Math.max(best, threat(g, o)); }
        continue; }
      if (burnOf(e)) { const n = +e.n.value, f = Object.assign({}, e.target.object, { controller: null });
        const prot = o => { try { return require('./table').protectedFrom(o.home || g, o, { def, home: g, zone: 'stack' }); } catch (_) { return false; } };
        for (const o of g.foreignBf()) { const h = o.home || g; if (o.zone !== 'battlefield' || o.phasedOut || g.hasKw(o, 'hexproof') || g.hasKw(o, 'shroud') || prot(o)) continue;
          let ok = false; try { ok = F.matches(h, f, o, null) !== false; } catch (_) { ok = false; } if (!ok) continue;
          const dies = h.isCreature(o) ? !h.chars(o).keywords.has('indestructible') && h.chars(o).toughness - (o.damage || 0) <= n : o.def.types && o.def.types.has('planeswalker') && ((o.counters || {}).loyalty || 0) <= n;
          if (dies) best = Math.max(best, threat(g, o)); }
        continue; }
      // (mix539 g10, Role Reversal, "Exchange control of two target permanents that share a permanent type", held twelve turns with
      // Kharn the Betrayer of ours and the opponent's 7/7: the words matched no permanent, so it was worth nothing): an exchange of two
      // targets (read/gain_control.js rd.two) is worth what the pair the resolution picks (effects.js) takes over what it gives
      if (e.op === 'gain_control' && ex('swaptwo')) { let rd = null; try { rd = RGC.of(e, {}); } catch (_) { rd = null; }
        if (rd && rd.form === 'exchange' && rd.two) { best = Math.max(best, swapTwoGain(g, rd)); continue; } }
      if (!effects.isPhantom(e) || e.op === 'counter_spell' || (e.op === 'tap' && !lock)) continue;
      if (e.op === 'fight'&& !g.bf.some(o => g.isCreature(o))) continue;
      const f = Object.assign({}, e.target && e.target.object, { controller: null });
      // (tw a25: Chaos Warp cast at Emrakul, the Promised End, protection from instants: no legal target, so its own Mountain went)
      const prot = o => { try { return require('./table').protectedFrom(o.home || g, o, { def, home: g, zone: 'stack' }); } catch (_) { return false; } };
      for (const o of g.foreignBf()) if (F.matches(g, f, o, null) && !g.hasKw(o, 'hexproof') && !g.hasKw(o, 'shroud') && !prot(o) && !(e.op === 'destroy' && (o.def.mv || 0) > mvCap)) best = Math.max(best, threat(g, o));
    }
    return best;
  }

  /** Higher = cast sooner. <= 0 = do not cast. */
  const combos = (opt.combos || []).filter(c => c.members && c.members.length >= 2);
  const comboNames = new Set(combos.flatMap(c => c.members));
  const has = (g, name) => g.bf.some(o => o.def.name === name) || g.you.hand.some(o => o.def.name === name) || (g.commander && g.commander.def.name === name);
  function comboBonus(g, name) {
    if (!comboNames.has(name)) return 0;
    let best = 0;
    for (const c of combos) {
      if (!c.members.includes(name)) continue;
      const others = c.members.filter(m => m !== name), got = others.filter(m => has(g, m)).length;
      best = Math.max(best, got === others.length ? 60 : 10 + 12 * got);
    }
    return best >= 60 ? Math.max(60, best * P.combo) : best * P.combo;
  }
  /** Log a combo the first time all of its pieces are on the battlefield. */
  function comboWatch(g) {
    if (!combos.length) return;
    g.combosOut = g.combosOut || new Set();
    for (const c of combos) {
      const k = c.members.join('+');
      if (g.combosOut.has(k) || !c.members.every(m => g.bf.some(o => o.def.name === m))) continue;
      g.combosOut.add(k); g.note(`combo assembled: ${c.members.join(' + ')} (${c.label})`);
    }
  }

  // ── combo plans (combo.js) ───────────────────────────────────────────────
  // A deck whose cards make an unbounded loop and that does not win by combat plays for the loop: it digs the
  // pieces to where the plan wants them, holds the host until they are there, keeps its creatures home, and
  // goes off at the first turn it can. ex('combo') switches all of it off.
  const COMBO = require('./combo');
  function comboPlan(g) {
    if (!ex('combo') || !g || !g.deckRef || !g.table) return null;
    if (g._combo !== undefined) return g._combo;
    const plans = COMBO.detectCombos(g.deckRef);
    g._combo = plans.length && COMBO.playsCombo(g.deckRef) ? plans[0] : null;
    return g._combo;
  }
  /** Where the closest of the deck's plans stands (a ready one first, then the fewest pieces missing). */
  function comboState(g) {
    const plan = comboPlan(g);
    if (!plan) return null;
    if (g._comboSt && g._comboSt.epoch === g.epoch) return g._comboSt.st;
    // …and the other ways the same loops win (combo.js detectExtras: Flourishing tokens, the engine with no kill, the Alarm with no kill)
    const extra = COMBO.detectExtras(g.deckRef).filter(p => ex(p.kind));
    const all = COMBO.detectCombos(g.deckRef).concat(extra).filter(p => p.host.name === plan.host.name && (p.kind !== 'alarm' || ex('alarm')));
    // Distance: a piece still to bin counts 1; a piece that must be drawn and kept (the Alarm, not in hand) counts 2.
    const dist = s1 => s1.missing.reduce((k, m) => k + (m.zone === 'hand' ? 2 : 1), 0);
    let st = null; const states = [];
    for (const p of all) {
      const s1 = COMBO.extraState(g, p); s1.plan = p; states.push(s1);
      if (!st || (s1.ready && !st.ready) || (s1.ready === st.ready && dist(s1) < dist(st))) st = s1;
    }
    // Every plan's pieces stay wanted (the routes share their finisher; binning the main line's pieces never hurts the other):
    // the missing list the pilot works from is the union, the closest plan first.
    if (!st.ready) { const seen = new Set(st.missing.map(m => m.role + ':' + m.zone)); st = Object.assign({}, st, { missing: st.missing.slice() }); for (const s2 of states) if (s2.plan !== st.plan) for (const m of s2.missing) { const k = m.role + ':' + m.zone + ':' + m.any.map(d => d.name).join('|'); if (!seen.has(k) && !st.missing.some(x => x.any.map(d => d.name).join('|') === m.any.map(d => d.name).join('|'))) { seen.add(k); st.missing.push(Object.assign({ far: true }, m)); } } st.closest = dist(states.find(x => x.plan === st.plan)); }
    st.own = states.find(x => x.plan === st.plan).missing;
    st.wantAll = [];
    g._comboSt = { epoch: g.epoch, st };
    return st;
  }
  /** Two-card loops (combo.js detectPairs): dug for and cast, the altar loop run as a kill; the deck keeps attacking as it does. */
  function pairStates(g) {
    if (!ex('pairs') || !g || !g.deckRef || !g.table) return [];
    if (g._pairSt && g._pairSt.epoch === g.epoch) return g._pairSt.list;
    const list = COMBO.detectPairs(g.deckRef).map(plan => Object.assign(COMBO.pairState(g, plan), { plan }));
    g._pairSt = { epoch: g.epoch, list };
    return list;
  }
  const pairWant = (g, d) => { let v = 0; for (const st of pairStates(g)) if (st.missing.some(m => m.any.some(x => x.name === d.name))) v = Math.max(v, st.missing.length === 1 ? 300 : 120); return v; };
  /** A card that is a piece of the plan to be held in hand until the plan goes off (Intruder Alarm). */
  const comboHeld = (g, d) => { const plan = comboPlan(g); if (!plan) return false; return COMBO.detectCombos(g.deckRef).some(p => p.kind === 'alarm' && p.alarm.some(x => x.name === d.name)); };
  const isHost = (g, d) => { const p = comboPlan(g); return !!p && (d === p.host || d.name === p.host.name); };
  /** A card the plan wants in the graveyard that is not there yet. */
  const comboWanted = (g, d) => { const st = comboState(g); return !!st && st.missing.some(m => m.zone !== 'hand' && m.zone !== 'battlefield' && m.any.some(x => x.name === d.name)) && !comboHeld(g, d); };
  /** Is a loop that ends in an attack (combo.js 'engine' / 'alarmwide') at most one piece away? */
  const attackLoopNear = g => COMBO.detectExtras(g.deckRef).some(p => (p.kind === 'engine' || p.kind === 'alarmwide') && ex(p.kind) && p.host.name === (comboPlan(g) || {}).host?.name && COMBO.extraState(g, p).missing.length <= 1);
  /** A piece a plan wants on the battlefield (Flourishing Defenses for the 'flourish' plan): cast it. */
  const comboOnBf = (g, d) => { const st = comboState(g); return !!st && !st.ready && st.missing.some(m => m.zone === 'battlefield' && m.any.some(x => x.name === d.name)); };
  /** How much a wanted piece is worth fetching: the missing roles it fills, more for a role only it fills. */
  const comboWant = (g, d) => { const st = comboState(g); if (!st) return 0; let v = 0; for (const m of st.missing.concat(st.wantAll || [])) if (m.any.some(x => x.name === d.name)) v += (m.far ? 0.5 : 1) * (100 + (m.any.length === 1 ? 200 : 0)); return v; };
  /** A host whose own triggers draw and discard (looting): it digs for its pieces, with at least two cards that set it off in the deck. */
  function setupEngine(g, d) {
    if (d._setup != null) return d._setup;
    let loot = false;
    for (const r of d.triggers || []) { const ops = flat(r.a.effects || []).map(e => e.op); if (ops.includes('draw') && ops.includes('discard')) loot = true; }
    const m = /whenever another legendary ([a-z]+) you control enters/i.exec(d.text || '');
    const setters = m ? (g.deckRef.unique || []).filter(x => x !== d && x.isLegendary && x.subLc.includes(m[1].toLowerCase())).length : 99;
    return (d._setup = loot && setters >= 2);
  }
  /** Cards that move combo pieces: self-mill, tutors, entomb, looting and card draw. */
  function digs(d) {
    if (d._digs != null) return d._digs;
    let v = 0;
    for (const a of d.abilities || []) for (const e of flat(a.effects || [])) {
      if (e.op === 'mill' && (!e.target || e.target.who === 'you')) v = Math.max(v, 3);
      else if (e.op === 'search_library') v = Math.max(v, e.rd && e.rd.to === 'graveyard' ? 4 : 3);
      else if (e.op === 'draw' || e.op === 'discard') v = Math.max(v, 1);
    }
    return (d._digs = v);
  }
  /** Haste for the host on the go-off turn: a haste-granting permanent in play, or one in hand (Swiftfoot Boots, Lightning Greaves). */
  // Myriad equipment (Blade of Selves): the copies are worth what the host does on entering, and copies of a legend die to the
  // legend rule — so the best host is a nonlegendary creature with an enters-trigger of its own (Nazgûl).
  const grantsMyriad = d => d._grMyriad != null ? d._grMyriad : (d._grMyriad = (d.statics || []).some(r => (r.a.effects || []).some(e => e.op === 'grant_keyword' && /^myriad$/i.test(e.keyword || ''))));
  const ownEtb = d => (d.triggers || []).some(r => r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self);
  const myriadHost = (g, o) => ex('myriadhost') && !!o && g.isCreature(o) && !o.isToken && !o.def.isLegendary && ownEtb(o.def);
  const grantsHaste = d => d._grHaste != null ? d._grHaste : (d._grHaste = (d.statics || []).some(r => (r.a.effects || []).some(e => e.op === 'grant_keyword' && /^haste$/i.test(e.keyword || ''))));
  const hasteSource = g => g.bf.find(o => !g.isCreature(o) && grantsHaste(o.def)) || g.you.hand.find(o => !o.def.isLand && !o.def.isCreature && grantsHaste(o.def)) || null;
  /**
   * Can the one piece still missing get where it must be by next turn? In hand with a way to discard it, or a card that
   * moves it (a tutor, entomb, self-mill, a looter) in hand or on the battlefield — or on the battlefield with a way to
   * sacrifice it.
   */
  function nearlyThere(g, st) {
    const own = st.own || st.missing;
    if (!own.length) return true;
    if (own.length > 1) return false;
    const m = own[0];
    if (m.zone === 'hand') return true;
    const names = new Set(m.any.map(d => d.name));
    const movers = g.you.hand.concat(g.bf).filter(o => digs(o.def) >= 3 || (o.zone === 'battlefield' && (o.def.activated || []).some(r => r.a.cost && r.a.cost.discard)));
    if (g.you.hand.some(o => names.has(o.def.name)) && (movers.length || g.bf.some(o => (o.def.activated || []).some(r => r.a.cost && r.a.cost.discard)))) return true;
    if (g.bf.some(o => names.has(o.def.name)) && g.bf.some(o => (o.def.activated || []).some(r => r.a.cost && r.a.cost.sacrifice))) return true;
    return movers.some(o => (o.def.abilities || []).some(a => flat(a.effects || []).some(e => e.op === 'search_library' || (e.op === 'mill' && (!e.target || e.target.who === 'you')))));
  }
  /**
   * When to cast the combo's host. Default (ex('early')): held, unless the host is itself the deck's best digger (its loot
   * trigger), then cast early. 'expert-early' is the owner's practice: held while the plan is far; with a haste source at
   * hand it waits for every piece and comes down on the go-off turn (the boots protect it too); without one it comes down
   * a turn ahead — when the last piece can be in place by next turn. Measured on Thranduil (docs/28, night batch 1):
   * casting early wins more, because Thranduil's own loot trigger is how the deck bins its pieces.
   */
  function hostPriority(g, obj, st) {
    if (!(st.own || st.missing).length) return 200;
    if (!ex('early')) {
      if (hasteSource(g)) return 0;
      return nearlyThere(g, st) ? Math.max(1, priority0(g, obj)) : 0;
    }
    return (ex('combohost') && setupEngine(g, obj.def)) ? priority0(g, obj) : 0;
  }
  /**
   * Alternative lines, by distance to a win (ex('altline')): going wide for a "tap N untapped <tribe>" kill already in
   * play (Lathril with ten Elves), or the host attacking for lethal commander damage. Returns 'wide', 'big' or null.
   */
  function altLine(g) {
    if (!ex('altline')) return null;
    const plan = comboPlan(g);
    if (!plan || !plan.tribe) return null;
    const killer = g.bf.find(o => g.isCreature(o) && (o.def.activated || []).some(r => { const m = COMBO.modelAbility({ a: r.a }, false, plan.tribe); return m && m.role === 'kill' && m.tapOthers && m.tapOthersWhat === plan.tribe; }));
    if (killer) {
      const tribeN = g.bf.filter(o => g.isCreature(o) && o !== killer && (o.def.subLc.includes(plan.tribe) || o.def.changeling)).length;
      const st = comboState(g);
      if (tribeN >= 6 || (st && (st.own || st.missing).length >= 2)) return 'wide';
    }
    return null;
  }
  /**
   * (ex('tapnhome')) A non-mana ability of ours whose cost taps N (3 or more) untapped creatures of a kind: Captain Jean-Luc
   * Picard's "Tap seven untapped Officers you control: Search your library for a Spacecraft card ...". Its creatures are the
   * deck's way to the ability, so while it can still find something they stay out of fights they don't win outright (attacks
   * that are not free or lethal, trades and spare-token chumps). { host, n, fits(o) } or null; read once a turn.
   */
  function tapNKind(g) {
    if (!ex('tapnhome')) return null;
    if (g._tapNKey === g.turnKey) return g._tapNKind;
    g._tapNKey = g.turnKey; g._tapNKind = null;
    for (const o of g.bf) for (const r of (o.def.activated || [])) {
      if (require('./cards').isManaAbility(r.a)) continue;
      const q = (RA.read(r.a, o.def).parts || []).find(x => x.k === 'tap_others' && !x.x && !x.power && x.n >= 3 && (x.f.subs.length || x.f.types.length));
      if (!q) continue;
      // only a tutor (a search for the card that wins): a repeatable payoff such as Lathril's "each opponent loses 10 life" is
      // better fed by attacking with the swarm (measured: Lathril 55 -> 43 wins in 320 games with her Elves held back); a search
      // with nothing left to find is no reason to hold the creatures back either
      const srch = (r.a.effects || []).find(e => e.op === 'search_library');
      if (!srch) continue;
      { const rd = srch.rd || require('./read/search_library').read(srch, null, null); if (rd && rd.find && !g.you.library.some(c => require('./read/search_library').fits(rd.find, c.def, {}))) continue; }
      g._tapNKind = { host: o, n: q.n, fits: x => x !== o && g.isCreature(x) && RA.fits(g, F, q.f, x) };
      return g._tapNKind;
    }
    return null;
  }
  /** Once on the battlefield, can this card get itself into the graveyard? Its own "-1/-1 counter on it" cost (toughness 2 or
   *  less), a sacrifice-itself ability, or a creature sacrifice outlet already in play; and nothing in hand discards it. */
  function selfBins(g, d) {
    if (!d.isCreature) return false;
    if (g.bf.some(o => (o.def.activated || []).some(r => r.a.cost && r.a.cost.discard))) return false;   // a discard outlet does it cheaper
    const own = (d.activated || []).some(r => r.a.cost && ((minusSelf(r, d) && (d.baseToughness == null ? 2 : d.baseToughness) <= 2) || (r.a.cost.sacrifice && r.a.cost.sacrifice.or_self)));
    if (own) return true;
    return g.bf.some(o => (o.def.activated || []).concat(o.def.manaAbilities || []).some(r => r.a.cost && r.a.cost.sacrifice && !r.a.cost.sacrifice.or_self && (r.a.cost.sacrifice.types || []).map(t => String(t).toLowerCase()).includes('creature')));
  }
  /** Say once a turn where the plan stands, so a reader (and the judge) sees why the commander waits. */
  function comboNote(g) {
    const plan = comboPlan(g);
    if (!plan || g._comboNoted === g.turnKey) return;
    g._comboNoted = g.turnKey;
    const st = comboState(g);
    if (st.ready) return;
    const want = st.missing.map(m => m.any.map(d => d.name).slice(0, 3).join(' or ') + (m.zone === 'hand' ? ' (in hand, cast as it goes off)' : m.zone === 'battlefield' ? ' (on the battlefield)' : '')).join('; ');
    g.note(`combo plan: assembling ${plan.host.name}'s loop${st.plan && st.plan.kind === 'alarm' ? ' (the ' + st.plan.alarm[0].name + ' route)' : ''} — ${want ? 'still wanted in the graveyard: ' + want : 'pieces in the graveyard'}${st.host ? (st.hostReady ? '' : `; ${plan.host.name} can't tap yet`) : `; holding ${plan.host.name} until then`}${st.enough ? '' : `; needs ${plan.elvesNeeded} ${!plan.tribe ? 'creatures' : /f$/.test(plan.tribe) ? plan.tribe.slice(0, -1) + 'ves' : plan.tribe + 's'} in play`}`);
  }

  /** Attacks while on a combo plan: only the free ones — nothing can block it, or it finishes a player. Never the host. */
  function comboAttacks(g, list) {
    const T = g.table, opps = g.livingOpps();
    const cands = list || g.bf.filter(o => g.isCreature(o) && canAttack(g, o));
    const plan = g.attackPlan = g.attackPlan || new Map();
    const out = [];
    const wide = altLine(g) === 'wide', pl = comboPlan(g);
    for (const a of cands) {
      if (isHost(g, a.def)) {
        // The other line: the host attacks when its damage finishes a player (life or 21 commander damage) and nothing can stop it.
        if (!ex('altline')) continue;
        const hp = Math.max(0, g.combatPower(a)), tr = g.hasKw(a, 'trample');
        const vic = opps.filter(p => !p.dead && T.attackTax(g, p.game) === 0 && (hp >= p.life || (a.isCommander && (p.cmdDmg || 0) + hp >= 21))
          && (tr || !p.game.bf.some(b => p.game.isCreature(b) && p.game.blockReady(b) && T.canBlock(p.game, b, g, a)))).sort((x, y) => x.life - y.life)[0];
        if (vic) { plan.set(a, vic); out.push(a); }
        continue;
      }
      if (wide && g._loopTurn !== g.turnKey && pl.tribe && (a.def.subLc.includes(pl.tribe) || a.def.changeling)) continue;   // the tribe stays home for the tap-ten kill (not after a loop made it lethal)
      const ap = Math.max(0, g.combatPower(a));
      if (ap <= 0) continue;
      const pref = plan.get(a);
      const ok = (pref ? [pref] : opps).filter(p => !p.dead && (!p.game.bf.some(b => p.game.isCreature(b) && p.game.blockReady(b) && T.canBlock(p.game, b, g, a)) || p.life <= ap) && T.attackTax(g, p.game) === 0);
      if (!ok.length) continue;
      // Spread (ex('spread')): an opponent who already has more lethal attackers coming than it has blockers is covered;
      // the next lethal attacker goes to one who is not (a pumped board kills the table, not one player three times).
      if (ex('spread') && !pref) {
        const blockers = p => p.game.bf.filter(b => p.game.isCreature(b) && p.game.blockReady(b) && T.canBlock(p.game, b, g, a)).length;
        const lethalOn = p => out.filter(x => plan.get(x) === p && Math.max(0, g.combatPower(x)) >= p.life).length;
        const covered = p => lethalOn(p) > blockers(p) || out.some(x => plan.get(x) === p && g.hasKw(x, 'trample') && Math.max(0, g.combatPower(x)) >= p.life + p.game.bf.filter(b => p.game.isCreature(b) && p.game.blockReady(b)).reduce((t, b) => t + Math.max(0, p.game.chars(b).toughness), 0));
        plan.set(a, ok.sort((x, y) => (covered(x) - covered(y)) || (blockers(x) - blockers(y)) || (x.life - y.life))[0]);
      } else plan.set(a, ok.sort((x, y) => x.life - y.life)[0]);
      out.push(a);
    }
    if (cands.length && out.length < cands.length && g._comboAtkNote !== g.turnKey) { g._comboAtkNote = g.turnKey; g.note(`    combo plan: ${cands.length - out.length} creature${cands.length - out.length > 1 ? 's' : ''} kept home (no free attack)`); }
    return out;
  }

  const phasesAll = d => !d.isPermanent && /all permanents you control phase out|any number of permanents you control [^.]*\. those permanents phase out/i.test(d.text || '');   // (house C16: Ripples of Potential is held the same way)
  // Per-card lessons (from the judge, scripts/sim-judge.js): { 'Card Name': { cast: +/-n, activate: false } }.
  // `cast` shifts how eagerly a card that is worth casting gets cast; `activate: false` leaves its abilities alone.
  const CARDS = P.cards || null;
  const lesson = obj => (CARDS && CARDS[obj.def.name]) || null;
  /**
   * How many of the plan's missing pieces a spell would put straight from the library into the graveyard ("Search your library
   * for up to three creature cards, put them into your graveyard": Buried Alive; Entomb): the pieces still in the library that
   * its search can find, up to the number it takes. 0 for anything else.
   */
  function binsPieces(g, d, st) {
    if (d.isPermanent || !st || st.ready || !g.you) return 0;
    const RSL = require('./read/search_library');
    let best = 0;
    for (const e of spellEffects(d)) {
      if (e.op !== 'search_library') continue;
      const rd = e.rd || RSL.read(e, null, d);
      if (!rd || rd.to !== 'graveyard' || (rd.whose && rd.whose !== 'owner' && rd.whose !== 'you')) continue;
      const n = Number.isFinite(+rd.n) && +rd.n > 0 ? +rd.n : 1;
      const lib = g.you.library;
      const k = st.missing.filter(m => m.zone !== 'hand' && m.zone !== 'battlefield' && m.any.some(x => lib.some(o => o.def.name === x.name) && (!rd.find || rd.find.any || RSL.fits(rd.find, x)))).length;
      best = Math.max(best, Math.min(n, k));
    }
    return best;
  }
  /**
   * A spell step that does nothing on the board as it stands (live, in priority0; never the cached profile, which is the card's
   * worth on any board): b13 Second Harvest "for each token you control" with no token, mix9 Vitalize "untap all creatures you
   * control" with none tapped and no mana creature to tap first, Notorious Throng's "X, where X is the damage dealt to your
   * opponents this turn" at 0 and its "If this spell's prowl cost was paid" cast from hand; house7 Entrapment Maneuver "Target
   * player sacrifices an attacking creature" with no creature attacking, and the step after it that counts "that creature".
   */
  // (a303 game 38, Traverse the Outlands "up to X basic land cards, where X is the greatest power among creatures you control" with
  // no creature: search_library too)
  const DEAD_MAG = new Set(['damage', 'draw', 'gain_life', 'lose_life', 'drain', 'mill', 'add_mana', 'search_library', 'proliferate']);   // (u mix374 g17: Tromell, Seymour's Butler's "Proliferate X times" with X 0)
  // The mandatory draws a "return all <kind> cards from your graveyard to the battlefield" spell sets off: each enters trigger that draws
  // (of our permanents, and of the cards it returns), once for each returned card it sees enter
  function massReturnDraws(g, d) {
    const rs = spellEffects(d).filter(e => e && e.op === 'reanimate' && !e.condition && e.target && e.target.who === 'you' && e.target.object && e.target.object.all && e.target.object.zone === 'graveyard');
    if (!rs.length) return 0;
    let back = [];
    for (const e of rs) { const f = Object.assign({}, e.target.object, { zone: null, all: null, controller: null });
      for (const o of g.you.graveyard) { let ok = false; try { ok = F.matches(g, f, o, null) !== false; } catch (_) { ok = false; } if (ok && !back.includes(o) && !o.def.isAura) back.push(o); } }
    if (!back.length) return 0;
    let n = 0;
    for (const src of g.bf.concat(back)) for (const rec of src.def.triggers || []) {
      const tr = rec.a && rec.a.trigger; if (!tr || tr.event !== 'etb' || tr.controller_scope === 'opponent') continue;
      const dr = (rec.a.effects || []).reduce((k, e) => k + (e && e.op === 'draw' && !e.condition && !optional(rec, e) && (!e.target || /^(?:you|controller)$/.test(String(e.target.who || ''))) && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0);
      if (!dr) continue;
      const sub = tr.subject || {}, own = back.includes(src);
      if (sub.or_self && !(sub.types || []).length && !(sub.sub || []).length) { if (own) n += dr; continue; }
      const f = Object.assign({}, sub, { or_self: null, controller: null });
      for (const o of back) { if (o === src && !sub.or_self) continue; let ok = false; try { ok = F.matches(g, f, o, src) !== false; } catch (_) { ok = false; } if (ok) n += dr; }
    }
    return n * (g.rules().drawMult || 1);
  }
  // A team pump until end of turn in our own turn that no attack will use: after our combat, or before it with the attack choice
  // sending no creature (deadStep, from hand; chooseModes, as the spell resolves)
  function teamPumpIdle(g, e) {
    const f = e && e.target && e.target.object;
    // (a310 game 37, Overwhelming Stampede in main 2 after Legolas's hit: "creatures you control gain trample and get +X/+X": an X pump,
    // and a combat keyword, the same)
    const boost = e && ((e.op === 'pump' && ((e.pump && +e.pump.p > 0) || (!e.pump && e.n && e.n.kind === 'variable')))
      || (e.op === 'grant_keyword' && /^(?:trample|flying|menace|haste|first strike|double strike|deathtouch|lifelink|vigilance|intimidate|fear|shadow|horsemanship|skulk)$/i.test(String(e.keyword || ''))));
    if (!(boost && f && f.all && f.controller === 'you' && !f.zone && e.duration === 'eot' && g.table && g.table.active === g)) return false;
    if (/^(?:main2|end)$/.test(String(g.phase))) return true;
    if (g.phase === 'main1') { const ap = g.attackPlan, wp = g.walkerPlan; let list = null;
      try { list = expertAttack(g); } catch (_) { list = null; } finally { g.attackPlan = ap; g.walkerPlan = wp; }
      if (list && !list.length) return true; }
    return false;
  }
  /** A put_counter's counters that never reach `o`: a ban on it (Table#counterBanWhy: Solemnity) or a modifier that takes the amount
   *  to 0 (Vorinclex, Monstrous Raider's half, rounded down: one counter is none). A fixed amount (else 1) is weighed. */
  function counterLost(g, o, e) {
    const kind = e.counter_kind || '+1/+1';
    if (g.table && g.table.counterBanWhy && g.table.counterBanWhy(o, kind)) return true;
    const n = e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 1;
    if (!(n > 0) || !g.counterMods || !g.applyCounterMods) return false;
    const h = o.home || g;
    try { const mods = h.counterMods({ obj: o }, kind, g, {}); return mods.length > 0 && !(h.applyCounterMods({ obj: o }, kind, n, mods) > 0); } catch (_) { return false; }
  }
  function deadStep(g, e, ctx, prevDead) {
    if (!e || !g || !g.bf) return false;
    // (u mix438 g8, Steal the Show cast for its mode "Target player discards any number of cards, then draws that many cards" with nothing
    // in hand to pitch; Cathartic Pyre, Tersa Lightshatter, Greasewrench Goblin, Daretti's +2 the same words): a rummage of our own hand,
    // any number or up to N, does nothing when our own pick of what to discard as it resolves (chooseDiscardUpTo) is none; the "that
    // many" draw after a step that does nothing draws none
    // (a random discard, Rites of Initiation: how many is chooseRandomDiscardN's, not this pick: the step below)
    if (e.op === 'discard' && e.target && (e.target.who === 'you' || e.target.who === 'target_player') && (e.target.up_to || /^any number\b/i.test(String((e.n && e.n.formula) || '').trim())) && !/\bat random\b/i.test(String(e.text || '')) && !g.isHuman && g.you && g.pilot && g.pilot.chooseDiscardUpTo) {
      const src = ctx && ctx.src, n = e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : g.you.hand.length;
      let ps = [1]; try { ps = g.pilot.chooseDiscardUpTo(g, n, { src, only: o => o !== src }) || []; } catch (_) { ps = [1]; }
      if (!ps.length) return true; }
    if (prevDead && e.op === 'draw' && /^that many(?: cards)?$/i.test(String((e.n && e.n.formula) || '').trim())) return true;
    // (u mix428 g7 open item, Gristle Glutton's "{T}, Blight 1: Discard a card. If you do, draw a card." activated with an empty hand,
    // a -1/-1 counter for nothing; Akoum Flameseeker, Quintorius' +1 the same words): a discard of our own hand with no card in it but
    // the source discards nothing (the "if you do" step after it rides on it)
    if (e.op === 'discard' && e.target && e.target.who === 'you' && !e.target.object && g.you && !g.you.hand.some(o => o !== (ctx && ctx.src))) return true;
    // (u, 28 Dec open item: Abandoned Air Temple's "Put a +1/+1 counter on each creature you control" activated under an opponent's
    // Vorinclex, Monstrous Raider, every counter halved to none): a counter on the source itself that it can't get, or that a
    // halving takes to 0
    if (e.op === 'put_counter' && e.target && e.target.object && e.target.object.or_self && !e.target.object.all && !e.target.n_targets && ctx && ctx.src && ctx.src.zone === 'battlefield' && counterLost(g, ctx.src, e)) return true;
    // (u mix339 g23, 23 activations in mix330-401: The Face of Boe's "{T}: You may cast a spell with suspend from your hand. If you do, pay
    // its suspend cost" activated with no such card in hand, or none whose suspend cost we can pay): a cast of a suspend card from hand
    // (read/play_from_zone.js pool 'hand_suspend') with none to cast
    if (e.op === 'play_from_zone' && e.rd && e.rd.form === 'cast_now' && e.rd.pool === 'hand_suspend') {
      const sc = o => { const k = g.hasSuspend && g.hasSuspend(o) ? RKWp.kw(o.def, 'suspend') : null; return k && !k.unread && k.param !== 'x' && k.cost ? k.cost : null; };
      let any = true; try { any = g.you.hand.some(o => !o.def.isLand && sc(o) && g.planPay(parseCost(sc(o)))); } catch (_) { any = true; }
      if (!any) return true; }
    // (u mix350 g15: Oviya, Automech Artisan's "{G}, {T}: You may put a creature or Vehicle card from your hand onto the battlefield"
    // activated with no such card in hand): a put from our hand with no card of its kind there (read/play_from_zone.js pool 'hand')
    if (e.op === 'play_from_zone' && e.rd && e.rd.form === 'put' && e.rd.pool === 'hand' && !e.rd.thatCard && e.zone_from === 'hand') {
      const fo = e.target && e.target.object ? Object.assign({}, e.target.object, { zone: null, controller: null }) : null;
      let any = true; try { any = g.you.hand.some(o => (fo ? F.matches(g, fo, o, ctx && ctx.src) : o.def.isPermanent) && !(e.rd.sharesTapped)); } catch (_) { any = true; }
      if (!any && !e.rd.sharesTapped) return true; }
    // (its "If you do, pay its suspend cost rather than its mana cost", filed as a cost_reduction step after it: nothing either)
    if (prevDead && e.op === 'cost_reduction' && /^if you do\b/i.test(String(e.text || '').trim())) return true;
    // (u mix405 g15, Unleash Fury's "Double the power of target creature until end of turn" cast on Rograkh, Son of Rohgahh 0/1, our only
    // creature): a doubling of one creature's power, with no creature of ours above 0 power, gives nothing (read/pump.js rd.double)
    if (e.op === 'pump' && e.target && e.target.n_targets) { let rdP = null; try { rdP = require('./read/pump').of(e, (ctx && ctx.abilityText) || ''); } catch (_) { rdP = null; }
      if (rdP && rdP.double && rdP.double.scope === 'one' && rdP.double.power && !rdP.double.toughness && !g.bf.some(o => (o.home || g) === g && !o.phasedOut && g.isCreature(o) && g.chars(o).power > 0)) return true; }
    // (u mix398 g21, Suki, Kyoshi Captain's "{3}{W}: Attacking Warriors you control gain double strike until end of turn" activated in
    // the main phase, Jazal Goldmane's and Castle Embereth-like team pumps the same): a pump or keyword for each attacking creature of
    // ours, with none attacking (the data's object: the words "attacking", no "all")
    { const fa = e.target && e.target.object;
      if ((e.op === 'pump' || e.op === 'grant_keyword') && fa && !e.target.n_targets && fa.controller === 'you' && !fa.zone && String(fa.text || '').trim().toLowerCase() === 'attacking' && !g.bf.some(o => (o.home || g) === g && o.attacking)) return true; }
    // (Oviya's "If you put an artifact onto the battlefield this way, …" after a put that does nothing: nothing either)
    if (prevDead && e.op === 'branch' && e.condition && /^if you put\b[^.]*\bthis way$/i.test(String(e.condition.text || '').trim())) return true;
    const live = Object.assign({}, ctx || {}, { announcing: true }), all = g.table ? g.table.games : [g];
    if (payAnyLife(e)) { let k = 1; try { k = g.pilot && g.pilot.chooseLifeToPay ? +g.pilot.chooseLifeToPay(g, {}) : 1; } catch (_) { k = 1; } return !(k > 0); }
    // tw a3684 game 32 (Oketra's Last Mercy cast on turn 3 at 40 life: "Your life total becomes equal to your starting life total. Lands
    // you control don't untap during your next untap step"): a life total set to the starting one, ours at that or more, gains nothing;
    // our own lands held tapped after it only cost us
    if (e.op === 'gain_life' && e.target && e.target.who === 'you' && /^your life total becomes equal to your starting life total\b/i.test(String(e.text || '').trim()) && g.you && g.you.life >= 40) return true;
    if (prevDead && e.op === 'restriction' && e.restriction_kind === 'cant_untap' && e.target && e.target.who === 'you' && e.target.object && e.target.object.controller === 'you') return true;
    // tw a3666 game 40 (Rites of Initiation cast in the first main phase with only a new Snail token: "Discard any number of cards at
    // random. Creatures you control get +1/+0 … for each card discarded this way", none discarded): our discard of any number at
    // random that chooseRandomDiscardN would make none, and what it counts
    if (e.op === 'discard' && e.target && e.target.who === 'you' && e.n && e.n.kind === 'variable' && /^any number of cards$/i.test(String(e.n.formula || '').trim()) && /\bat random\b/i.test(String(e.text || '')) && g.pilot && g.pilot.chooseRandomDiscardN) {
      let k = 1; try { k = g.pilot.chooseRandomDiscardN(g, Math.max(1, g.you.hand.length - 1), ctx && ctx.src) | 0; } catch (_) { k = 1; } if (k <= 0) return true; }
    if (prevDead && e.op === 'pump' && e.n && e.n.kind === 'variable' && /\bdiscarded this way$/i.test(String(e.n.formula || '').trim())) return true;
    // tw a408 game 41 (Self-Destruct, "Target creature you control deals X damage to any other target and X damage to itself, where X is
    // its power", cast with only PuPu UFO, a 0/4): damage dealt by a creature of ours, by its power, with none of ours that has power
    if (e.op === 'damage' && e.rd && ((e.rd.from === 'aim_own' && e.rd.fromAim && e.rd.fromAim.mine) || (e.rd.from === 'prev' && e.rd.ownQual && prevDead)) && !e.rd.amount && /\bwhere x is its power\b/i.test(String((e.n && e.n.formula) || ''))
      && !g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o) && g.chars(o).power > 0)) return true;
    // a3636 game 33 (Shared Roots cast on turn 2 for its whole mana under an opponent's Leonin Arbiter: "can't search"): our own search
    // that a lock stops, its price to ignore it not left over once the spell is paid, does nothing
    if (e.op === 'search_library' && g.table && g.table.locked && (!e.target || !e.target.who || e.target.who === 'you')) {
      let lk = []; try { lk = (g.table.locked(g, 'no_search') || []).filter(x => !(x.l.payIgnore && (g.searchIgnore || {})[x.o.id] === g.table.turnId())); } catch (_) { lk = []; }
      if (lk.length) { const src = ctx && ctx.src, own = src && src.def && src.zone !== 'battlefield' && !src.def.isLand ? (src.def.mv || 0) : 0;
        const need = lk.reduce((n, x) => n + (x.l.payIgnore ? (parseInt(String(x.l.payIgnore), 10) || 2) : Infinity), 0);
        let av = 0; try { av = g.available(); } catch (_) { av = 0; }
        if (av - own < need) return true; } }
    // (a511 g4, Steelshaper's Gift, "Search your library for an Equipment card", cast with no Equipment left in the library): a search of
    // our library for a kind of card the library holds none of finds nothing (our own deck list; a plain type filter only)
    if (e.op === 'search_library' && e.target && e.target.who === 'you' && (!e.zone_from || e.zone_from === 'library') && e.target.object && !e.condition && g.you && g.you.library.length) {
      const f = e.target.object, ks = Object.keys(f).filter(k => f[k] != null && !(Array.isArray(f[k]) && !f[k].length));
      if (ks.length && ks.every(k => k === 'types' || k === 'sub' || k === 'super') && !g.you.library.some(c => { try { return F.matches(g, f, c, ctx && ctx.src) !== false; } catch (_) { return true; } })) return true; }
    if (prevDead && e.op === 'branch' && e.condition && /^if (?:it's|it is|that card is|you put|you do)\b/i.test(String(e.condition.text || '').trim())) return true;
    // (a404 g100, Painful Truths cast for nothing from hand under Yusri, Fortune's Flame's five won flips: "Converge — You draw X cards and
    // lose X life, where X is the number of colors of mana spent to cast this spell"): a count of the mana spent on a cast that spends none
    if (e.n && e.n.kind === 'x' && ctx && ctx.src && ctx.src.def && /\bwhere X is the number of colou?rs of mana spent to cast this spell\b/i.test(String(ctx.src.def.text || ''))) {
      const o = ctx.src; let free = freeCastNow;
      if (!free && o.zone === 'hand' && g.spellCost) { let c = null; try { c = g.spellCost(o, 'hand'); } catch (_) { c = null; } free = !!c && !c.x && (c.generic || 0) === 0 && !(c.pips || []).length; }
      if (free) return true; }
    // tw a30 game 5 (Dream Salvage on turn 2: "Draw cards equal to the number of cards target opponent discarded this turn", none had):
    // a draw counted on what a target opponent did this turn, 0 whichever opponent it targets
    if (e.op === 'draw' && e.n && e.n.kind === 'variable' && /\btarget opponent\b.*\bthis turn$/i.test(String(e.n.formula || '')) && g.table) {
      let ns = null; try { ns = g.livingOpps().map(p => F.quantity(g, e.n, Object.assign({}, live, { tpNow: { opp: p } }), 1)); } catch (_) { ns = null; }
      if (ns && ns.length && ns.every(v => v === 0)) return true; }
    // r11 game 14 (Hidetsugu's Second Rite cast with every opponent at 38 life or more: "If target player has exactly 10 life, …"): a
    // branch on a target player's exact life that no opponent has does nothing
    { const rd = e.op === 'branch' && e.condition && e.condition.rd;
      if (rd && rd.k === 'that_pl' && rd.stat === 'life' && rd.cmp === '=' && Number.isFinite(+rd.n) && g.table && /^if target (?:player|opponent) has exactly \d+ life$/i.test(String(e.condition.text || '').trim())
        && !g.livingOpps().some(p => p.game && p.game.you.life === +rd.n)) return true; }
    // r16 game 84 (Mob Rule cast for "Gain control of all creatures with power 4 or greater until end of turn …" with no opponent's
    // creature that big: it hasted our own): a gain of control of all creatures of a kind, none of them an opponent's, gains nothing
    if (e.op === 'gain_control' && !e.condition && e.target && e.target.object && e.target.object.all && (e.target.object.types || []).includes('creature') && g.table) {
      let any = true; try { const f = Object.assign({}, e.target.object, { all: null, controller: null }); any = g.foreignBf().some(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g).isCreature(o) && F.matches(o.home || g, f, o, ctx && ctx.src) !== false); } catch (_) { any = true; }
      if (!any) return true; }
    // r16 game 92 (Inscription of Abundance cast on turn one for "Target player gains X life, where X is the greatest power among
    // creatures they control", no creature anywhere): X is 0 for every player
    if (e.op === 'gain_life' && !e.condition && e.n && /^the greatest power among creatures they control$/i.test(String(e.n.formula || '').trim()) && e.target && e.target.who === 'target_player'
      && !all.some(h => !h.eliminated && h.bf.some(o => (o.home || h) === h && o.zone === 'battlefield' && !o.phasedOut && h.isCreature(o) && h.chars(o).power > 0))) return true;
    // r14 game 54 (Collective Effort cast for "Put a +1/+1 counter on each creature target player controls" with no creature of ours):
    // +1/+1 counters on each creature of a target player are ours to want: none of our creatures, nothing worth it
    if (e.op === 'put_counter' && e.counter_kind === '+1/+1' && !e.condition && e.target && e.target.who === 'target_player' && e.target.object && e.target.object.all
      && (e.target.object.types || []).includes('creature') && !g.bf.some(o => (o.home || g) === g && o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o))) return true;
    // tw a32 game 12 (Flash with no creature card in hand: "… If you do, sacrifice it unless you pay …"): a step on "if you do" after
    // one that does nothing does nothing (608.2c)
    if (prevDead && e.condition && /^if you do\b/i.test(String(e.condition.text || '').trim())) return true;
    // tw r8 game 292 (Corpse Dance, "… That creature gains haste until end of turn. Exile it at the beginning of the next end step.",
    // with nothing returned): a step about the object the dead step before it would have made or moved does nothing either
    if (prevDead && ((e.rd && (e.rd.lastRef || e.rd.anaphor)) || /^(?:that (?:creature|card|permanent|token)|it|they|those (?:creatures|cards|permanents|tokens))\b|^exile (?:it|them|that (?:creature|card|permanent|token))\b/i.test(String(e.text || '').trim())
      // (tw a3654 game 6: Eladamri's Call cast under Ashiok, Dream Render, "can't search": its "reveal that card" after the locked search)
      || (e.op === 'reveal' && /^reveal (?:it|them|that card|those cards)\b/i.test(String(e.text || '').trim())))) return true;
    // (u mix418 g23, Chief Montgomery Scott's "{6}, {T}: You may put a creature or Spacecraft card from your hand onto the battlefield. It
    // enters with X additional +1/+1 counters …" activated with an empty hand, 4 activations): counters on the card the dead step
    // before would have moved (read/put_counter.js onto 'last') go nowhere either
    if (prevDead && e.op === 'put_counter' && e.rd && e.rd.onto === 'last') return true;
    // tw a32 game 20 (Foul-Tongue Shriek cast in a main phase: "loses 1 life for each attacking creature you control"): an amount
    // counted on our attacking creatures, with none attacking
    if (e.n && e.n.kind === 'count' && e.n.of && /^attacking$/i.test(String(e.n.of.text || '').trim()) && ['drain', 'lose_life', 'gain_life', 'damage', 'draw', 'create_token'].includes(e.op)
      && !g.bf.some(o => (o.home || g) === g && o.attacking)) return true;
    // tw a32 game 17 (Crypt Incursion: "Exile all creature cards from target player's graveyard" with none in any): every card of a kind
    // from graveyards, with no such card in one
    { const fx = e.target && e.target.object;
    if (e.op === 'exile' && fx && fx.all && fx.zone === 'graveyard' && !fx.text && /player|opponent/.test(String(e.target.who || ''))) {
      let any = true; try { const ff = Object.assign({}, fx, { zone: null, all: null, controller: null }); any = all.some(h => h.you.graveyard.some(o => F.matches(h, ff, o, ctx && ctx.src))); } catch (_) { any = true; }
      if (!any) return true; } }
    // (c302 game 64, Tifa's Limit Break: a tiered modal spell, one mode at a cost, every mode dead)
    // (a modal spell every mode of which does nothing now)
    // (r14 game 54, Collective Effort: escalate's extra cost buys more modes, every one of them dead all the same)
    // (and a mode with no legal target, effects.legalModes, is no mode to choose)
    if (e.op === 'modal' && (!e.rd?.cost || e.rd.cost === 'escalate' || e.rd.cost === 'tiered') && e.modes && (e.modes.options || []).length) {
      let lm = null; try { lm = ctx && ctx.src && g.targetsAvailable ? effects.legalModes(g, e, { src: ctx.src, spell: false, asSpell: !ctx.src.def.isPermanent }) : null; } catch (_) { lm = null; }
      if (e.modes.options.every((o, i) => (Array.isArray(lm) && !lm.includes(i)) || deadNow(g, [].concat(o), ctx))) return true; }
    // tw r11 game 3 (Inspiring Call, "Draw a card for each creature you control with a +1/+1 counter on it", cast at an opponent's end
    // step with none): a count whose words only ask for a counter on each is read (F.quantity counts the counters)
    // (u mix163 g8 / mix171 g37: Cloudspire Coordinator's "Create X Pilot tokens, where X is the number of Mounts and/or Vehicles that
    // entered the battlefield under your control this turn", Maturation Chamber's "a token for each charge counter on this artifact",
    // activated at 0): two count words read here, the source's own counters of a kind and what entered this turn
    const zeroWords = n => { const of = n && n.kind === 'count' && n.of && typeof n.of === 'object' ? n.of : null, t = of && String(of.text || '').trim(); if (!t) return null;
      const cm = of.or_self && !(of.types || []).length && !of.sub && /^([+\-\w/]+) counters? on (?:this (?:artifact|creature|enchantment|permanent|land)|it|~)$/i.exec(t);
      if (cm) { const src = ctx && ctx.src; return src ? !((src.counters || {})[cm[1].toLowerCase()] > 0) : null; }
      if (/^entered (?:the battlefield )?(?:under your control )?this turn$/i.test(t) && (of.controller === 'you' || /under your control/i.test(t))) {
        let any = true; try { const ff = Object.assign({}, of, { text: null, zone: null, controller: null }); any = g.bf.some(o => o.zone === 'battlefield' && F.enteredNow(g, o) && F.matches(g, ff, o, ctx && ctx.src)); } catch (_) { any = true; }
        return !any; }
      return null; };
    const zero = n => { { const zw = zeroWords(n); if (zw !== null) return zw; } if (!n || !(n.kind === 'count' || n.kind === 'variable') || (n.of && typeof n.of === 'object' && n.of.text && !/^with an? [+\-\w/]+ counters? on (?:it|them)$/i.test(String(n.of.text).trim()))) return false; let v = null; try { v = F.quantity(g, n, live, 1); } catch (_) { v = null; } return v === 0; };
    // (house71, Vengeful Regrowth cast with no land card in our graveyard: "Create that many 4/2 … tokens"): "that many" counts the dead step
    if (prevDead && e.n && /\bthat (?:creature|permanent|card)'?s?\b|\bthis way\b|\bthe sacrificed\b|^that many(?: cards?)?(?: minus one)?$/i.test(String(e.n.formula || '').trim())) return true;
    // (u mix269-272: Spymaster's Vault's "Target creature you control connives X, where X is the number of creatures that died this turn"
    // activated with none dead: connive's draw of 0 is dead, so is its discard of the same 0 and the counters "for each nonland card
    // discarded this way")
    if (prevDead && e.op === 'discard' && e.n && e.n.kind === 'variable' && zero(e.n)) return true;
    if (prevDead && e.op === 'put_counter' && e.n && e.n.kind === 'count' && e.n.of && /\bdiscarded this way$/i.test(String(e.n.of.text || '').trim())) return true;
    // house90 g15 (Dark Deal, "Each player discards all the cards in their hand, then draws that many cards minus one", cast with no
    // other card in any hand): discarding every card of hands that hold none, ours without the spell
    if (e.op === 'discard' && e.n && e.n.kind === 'count' && e.n.of && e.n.of.zone === 'hand' && !e.n.of.controller && e.target && /^(?:each_player|each_opponent|you)$/.test(String(e.target.who || '')) && g.you) {
      const opps = g.table ? g.livingOpps().map(o => o.game).filter(Boolean) : [];
      const ours = g.you.hand.filter(o => o !== (ctx && ctx.src)).length, theirs = opps.reduce((k, h) => k + h.you.hand.length, 0);
      if ((e.target.who === 'you' ? ours : e.target.who === 'each_opponent' ? theirs : ours + theirs) === 0) return true; }
    // house mix (Rofellos's Gift, "Reveal any number of green cards in your hand. Return an enchantment card from your graveyard to
    // your hand for each card revealed this way.", cast with no other green card in hand): a count of the cards a dead step revealed
    if (prevDead && e.n && e.n.kind === 'count' && e.n.of && typeof e.n.of === 'object' && /\brevealed this way$/i.test(String(e.n.of.text || '').trim())) return true;
    // ... and that reveal: "any number of <kind> cards in your hand" with no card there of that kind but the spell itself
    if (e.op === 'reveal' && e.n && e.n.kind === 'variable' && /^any number of [a-z ]*cards? in your hand$/i.test(String(e.n.formula || '').trim()) && e.target && e.target.who === 'you' && e.target.object && e.target.object.zone === 'hand' && g.you && g.you.hand) {
      let any = true; try { any = g.you.hand.some(o => o !== (ctx && ctx.src) && F.matches(g, Object.assign({}, e.target.object, { zone: null }), o, ctx && ctx.src)); } catch (_) { any = true; }
      if (!any) return true; }
    const f = e.target && e.target.object;
    // (house replay 20261232: a probe with words the filter cannot read logged Agadeem's Awakening's "that each have a different mana
    // value X or less" as a gap 16 times; a filter with words is never judged here, so it never counts as dead)
    // (house33 Rally of Wings, "creatures you control with flying" cast with no creature: the words only narrow the filter, so what
    // the rest of it does not match, the whole does not either; words that may widen it ("or …") still count as a match)
    const quietMatch = (h, ff, o, src) => (ff && ff.text ? (/\bor\b/i.test(String(ff.text)) || F.matches(h, Object.assign({}, ff, { text: null }), o, src)) : F.matches(h, ff, o, src));
    if (f && /\b(?:attacking|blocking)\b/i.test(String(f.text || '')) && !all.some(h => h.bf.some(o => o.attacking || g.blockingNow(o)))) return true;
    // b16 (Defile, "Target creature gets -1/-1 until end of turn for each Swamp you control", cast after Massacre Girl left only
    // its own creature): a step that only shrinks or burns one target creature, with no creature of an opponent's it may target
    { const neg = x => x && ((x.op === 'pump' && x.pump && (+x.pump.t < 0 || +x.pump.p < 0) && !(+x.pump.t > 0)) || (x.op === 'damage' && !x.target));
      if (f && e.target.n_targets && !f.all && !f.zone && f.controller !== 'you' && (f.types || []).length === 1 && f.types[0] === 'creature'
        && (neg(e) || (e.op === 'repeat_for_each' && (e.sub || []).length && e.sub.every(neg)) || (e.op === 'damage' && e.target.who === 'any'))) {
        let any = true; try { any = all.some(h => h !== g && h.bf.some(o => o.zone === 'battlefield' && h.isCreature(o) && quietMatch(h, Object.assign({}, f, { controller: null }), o, ctx && ctx.src))); } catch (_) { any = true; }
        if (!any) return true;
      } }
    // (u mix255 g4: Red Guardian, Super-Soldier's "destroy target creature an opponent controls that dealt damage this turn" with none):
    // a step aimed at one creature that dealt, or was dealt, damage this turn, with no such creature (filter.js reads the words)
    if (f && e.target.n_targets && !f.all && !f.zone && /^that (?:was )?dealt damage this turn$/i.test(String(f.text || '').trim())) {
      let any = true; try { const ff = Object.assign({}, f, { controller: null }); any = all.some(h => (f.controller === 'opp' ? h !== g : f.controller === 'you' ? h === g : true) && h.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && F.matches(h, ff, o, ctx && ctx.src))); } catch (_) { any = true; }
      if (!any) return true; }
    // (u mix242 g9: The Millennium Calendar's "{2}, {T}: Double the number of time counters on it" activated the turn it was cast, with
    // none; Vorel of the Hull Clade, Bristly Bill the same): doubling counters where none of that kind are, on anything it may reach
    { const dm = e.op === 'put_counter' && e.n && e.n.kind === 'variable' && /^double the number of (?:each kind of counter|([+\-\w/]+) counters)\b/i.exec(String(e.n.formula || '').trim());
      // (u mix436 g2, Vorel of the Hull Clade's "Double the number of each kind of counter on target artifact, creature, or land" with
      // counters only on an opponent's Grenzo: activated, nothing chosen): a targeted doubling counts our own permanents' counters and
      // an opponent's harmful ones (COUNTERS_BAD), not an opponent's +1/+1 counters
      if (dm && f) { const kind = dm[1] || null, tgt = !!(e.target && e.target.n_targets), mine = o => (o.home || g) === g;
        const has = o => Object.entries(o.counters || {}).some(([k, v]) => v > 0 && (!kind || k === kind) && (!tgt || mine(o) || COUNTERS_BAD.has(k)));
        let any = true;
        try { if (f.or_self && !(f.types || []).length && !f.sub) any = !!(ctx && ctx.src && has(ctx.src));
          else { const ff = Object.assign({}, f, { controller: null, text: null, all: null }); any = all.some(h => (f.controller === 'you' ? h === g : f.controller === 'opp' ? h !== g : true) && h.bf.some(o => o.zone === 'battlefield' && has(o) && F.matches(h, ff, o, ctx && ctx.src))); } } catch (_) { any = true; }
        if (!any) return true; } }
    // house14 (All of History, All at Once cast before its Suspend): time travel with no suspended card and no time counter of ours
    if (e.op === 'proliferate') { let rd = null; try { rd = e.rd || require('./read/proliferate').read(e, (ctx && ctx.rec && ctx.rec.a) || { text: (ctx && ctx.abilityText) || '' }, ctx && ctx.src && ctx.src.def); } catch (_) { rd = null; }
      if (rd && rd.form === 'time_travel' && !g.you.exile.some(o => g.suspendedNow(o)) && !g.bf.some(o => (o.home || g) === g && ((o.counters || {}).time || 0) > 0)) return true; }
    // a203 game 33 (Inventory Management, "For each Aura and Equipment you control, you may attach it to a creature you control.",
    // cast on turn 2 with Commander's Plate out and no creature): attaching to a creature of ours, with none, attaches nothing
    if (e.op === 'repeat_for_each' && (e.sub || []).length && e.sub.every(x => x && x.op === 'attach' && x.target && x.target.who === 'you' && x.target.object && x.target.object.controller === 'you'
      && !x.target.object.zone && (x.target.object.types || []).join() === 'creature') && !g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o))) return true;
    // a303 game 14 (Call the Coppercoats, "Choose any number of target opponents. Create X … tokens, where X is the number of
    // creatures those opponents control", cast with no opposing creature): "those opponents" before targets are chosen is at most
    // all of them
    if (e.n && e.n.kind === 'variable' && e.target && e.target.who === 'target_opponent' && /\bthose opponents\b/i.test(String(e.n.formula || ''))
      && zero(Object.assign({}, e.n, { formula: String(e.n.formula).replace(/\bthose opponents\b/gi, 'your opponents') }))) return true;
    if (e.op === 'repeat_for_each' || e.op === 'create_token') return zero(e.n);
    // tw a3670 game 92 (Lifestream's Blessing cast for six mana after Time Wipe left no creature: "Draw X cards, where X is the greatest
    // power among creatures you controlled as you cast this spell"): an X the words define (no X in the cost) counted now that is 0
    if (DEAD_MAG.has(e.op) && e.n && e.n.kind === 'x' && /^the (?:greatest|highest) power among creatures you control(?:led as you cast this spell)?$/i.test(String(e.n.formula || '').trim())
      && !(ctx && ctx.src && ctx.src.def && ctx.src.def.cost && ctx.src.def.cost.x)
      && zero({ kind: 'variable', formula: String(e.n.formula).trim().replace(/controlled as you cast this spell$/i, 'control') })) return true;
    // house8 (seed 20261231): Goblin War Strike with no Goblin, Battle Hymn with no creature: an amount counted now that is 0
    if (DEAD_MAG.has(e.op) && e.n && (e.n.kind === 'count' || (e.n.kind === 'variable' && /\b(?:greatest|highest|total|number of)\b/i.test(String(e.n.formula || '')) && (!/\bx\b/i.test(String(e.n.formula || '')) || /^x,? where x is (?:the|equal to)\b/i.test(String(e.n.formula || '').trim())))) && zero(e.n)) return true;   // (mix11 One with the Machine with no artifact: a counted formula, never X)
    // (u mix242 g6, 64 of 67 activations in mix: Willowdusk, Essence Seer's "Put a number of +1/+1 counters on it equal to the amount of
    // life you gained this turn or the amount of life you lost this turn, whichever is greater" with no life gained or lost): an amount
    // of the life we gained or lost this turn that is 0 (Sorin of House Markov, Children of Korlis the same)
    if ((DEAD_MAG.has(e.op) || e.op === 'put_counter') && e.n && e.n.kind === 'variable' && /^the (?:amount of )?life you(?:'ve)? (?:gained|lost) this turn(?:,? or the amount of life you(?:'ve)? (?:gained|lost) this turn, whichever is greater)?$/i.test(String(e.n.formula || '').trim()) && zero(e.n)) return true;
    // (u mix19 g31 / mix214 g1: Oran-Rief, the Vastwood's "Put a +1/+1 counter on each green creature that entered this turn", Oakhollow
    // Village's "each Frog, Rabbit, Raccoon, or Squirrel you control that entered the battlefield this turn", activated with none):
    // a counter, pump or keyword on each permanent of a kind that entered this turn, with none that did
    if ((e.op === 'pump' || e.op === 'grant_keyword' || e.op === 'put_counter') && f && f.all && !f.zone && /^that entered (?:the battlefield )?this turn$/i.test(String(f.text || '').trim())) {
      let any = true; try { const ff = Object.assign({}, f, { all: null, text: null, controller: null }); any = all.some(h => (f.controller === 'you' ? h === g : f.controller === 'opp' ? h !== g : true) && h.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && F.enteredNow(h, o) && F.matches(h, ff, o, ctx && ctx.src))); } catch (_) { any = true; }
      if (!any) return true; }
    // Overrun / Haze of Rage with no creature of ours: a pump, keyword or counter on each permanent we control, and none there
    // (house33 mix44, Start Your Engines: "Vehicles you control become artifact creatures until end of turn" with no Vehicle: change_type too)
    // (e302 game 60, Kenrith, the Returned King's "{R}: All creatures gain trample and haste until end of turn" five times a turn: a
    // keyword for every creature is ours to judge by our own)
    if ((e.op === 'pump' || e.op === 'grant_keyword' || e.op === 'put_counter' || e.op === 'change_type') && f && f.all && (f.controller === 'you' || (!f.controller && e.op === 'grant_keyword' && (f.types || []).length === 1 && f.types[0] === 'creature')) && !f.zone) {
      // tw a34 game 169 (Shalai, Voice of Plenty's "{4}{G}{G}: Put a +1/+1 counter on each creature you control" under Solemnity): a
      // counter none of them can get (Table#counterBanWhy) is none
      // tw r9 game 176 (Goro-Goro and Satoru's "{1}{R}: Creatures you control gain haste until end of turn." activated again, a Treasure
      // spent, with every creature already hasty): a keyword each of them already has is no gain
      const ban = o => (e.op === 'put_counter' && counterLost(g, o, e))
        || (e.op === 'grant_keyword' && /^(?:haste|flying|trample|vigilance|lifelink|deathtouch|first strike|double strike|menace|reach|indestructible|hexproof|shroud)$/i.test(String(e.keyword || '')) && g.hasKw(o, String(e.keyword).toLowerCase()));
      let any = true; try { any = g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && quietMatch(g, Object.assign({}, f, { all: null }), o, ctx && ctx.src) && !ban(o)); } catch (_) { any = true; }
      if (!any) return true; }
    // a388 game 18 (Visions of Dominance, "Put a +1/+1 counter on target creature, then double …", cast under Solemnity): a targeted
    // counter no creature on the battlefield can get is none (Table#counterBanWhy)
    if (e.op === 'put_counter' && e.target && e.target.n_targets && f && !f.all && !f.zone && (f.types || []).length === 1 && f.types[0] === 'creature' && g.table && g.table.counterBanWhy) {
      let any = true; try { any = g.bf.concat(g.foreignBf ? g.foreignBf() : []).some(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g).isCreature(o) && !g.table.counterBanWhy(o, e.counter_kind || '+1/+1')); } catch (_) { any = true; }
      if (!any) return true; }
    // tw r15 game 74 (Armed and Armored cast on turn 2 with no Vehicle, Dwarf or Equipment: "Choose a Dwarf you control. Attach any
    // number of Equipment you control to it."): a choice or an attachment among our own permanents with none of them there
    if ((e.op === 'choose' || e.op === 'attach') && f && f.controller === 'you' && !f.zone && e.target.who === 'you' && ((f.types || []).length || (f.sub || []).length)) {
      let any = true; try { any = g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && F.matches(g, Object.assign({}, f, { text: null, all: null }), o, ctx && ctx.src)); } catch (_) { any = true; }
      if (!any) return true; }
    // (house33 mix44, Start Your Engines: "Creatures you control get +2/+0 until end of turn" with only a summoning-sick creature, no
    // attack after it): a power-only pump of our team until end of turn, in our own turn, is worth something only to creatures that
    // may still attack this turn (none after combat)
    if (e.op === 'pump' && f && f.all && f.controller === 'you' && !f.zone && e.duration === 'eot' && e.pump && +e.pump.p > 0 && !(+e.pump.t > 0) && g.table && g.table.active === g) {
      let any = true; try { const mine = o => (o.home || g) === g && o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o);
        any = g.phase === 'combat' ? g.bf.some(o => mine(o) && o.attacking) : /^(?:untap|upkeep|draw|pre|main1)$/.test(String(g.phase)) ? g.bf.some(o => mine(o) && canAttack(g, o)) : !/^(?:main2|end)$/.test(String(g.phase)); } catch (_) { any = true; }
      if (!any) return true; }
    // (c302 game 64, e302 game 45: Tifa's Limit Break's "Target creature gets +2/+2 until end of turn" cast at Cloud, Ex-SOLDIER in our
    // second main phase, paid with the Treasure its attack made): a pump of one creature until end of turn, from hand, after our
    // combat does nothing
    if (e.op === 'pump' && e.duration === 'eot' && e.target && e.target.n_targets === 1 && !(e.target.object && e.target.object.all) && g.table && g.table.active === g
      && /^(?:main2|end)$/.test(String(g.phase)) && ctx && ctx.src && ctx.src.def && !ctx.src.def.isPermanent && (ctx.src.zone === 'hand' || ctx.src.zone === 'stack')) return true;
    // (a202 game 6: Profit // Loss, "Creatures you control get +1/+1 until end of turn", an instant cast in the first main phase, then
    // no attack into bigger blockers): a team pump from hand until end of turn, before our combat, is worth nothing while the attack
    // choice sends no creature (as attackLockHold asks it); after our combat it does nothing
    if (ctx && ctx.src && ctx.src.def && ctx.src.zone === 'hand' && teamPumpIdle(g, e)) return true;
    // house82 game 11 (Warhorn Blast, "Creatures you control get +2/+1 until end of turn", cast in the first main phase for 5 with every
    // opponent behind Ghostly Prison / Windborn Muse, no mana left to attack): a team pump until end of turn before our combat is
    // worth nothing when what is left after paying for it cannot pay any opponent's attack tax for one attacker
    if (e.op === 'pump' && f && f.all && f.controller === 'you' && !f.zone && e.duration === 'eot' && e.pump && +e.pump.p > 0 && g.table && g.table.active === g && g.table.attackTax
      && /^(?:upkeep|draw|pre|main1)$/.test(String(g.phase)) && ctx && ctx.src && ctx.src.def && ctx.src.zone !== 'battlefield' && typeof g.available === 'function') {
      let dead = false; try { const opps = g.livingOpps(), left = g.available() - (+ctx.src.def.mv || 0);
        dead = opps.length > 0 && opps.every(p => g.table.attackTax(g, p.game) > Math.max(0, left)); } catch (_) { dead = false; }
      if (dead) return true; }
    // tw a81 game 15 (Intervention Pact cast in its own main phase: "The next time a source of your choice would deal damage to you this
    // turn, prevent that damage"): a shield for this turn only, in our own turn with no opposing item on the stack, guards nothing
    if (e.op === 'prevent_damage' && e.duration === 'eot' && e.target && e.target.who === 'you' && /\ba source of your choice would deal damage to you this turn\b/i.test(String(e.text || '')) && g.table && g.table.active === g
      && !(g.table.stack || []).some(it => it && it.g && it.g !== g)) return true;
    if (prevDead && e.op === 'gain_life' && e.n && /\bdamage prevented this way\b/i.test(String(e.n.formula || ''))) return true;
    if (e.op === 'lose_game' && (!e.target || e.target.who === 'you')) return true;   // (a pact's price, flattened out of its upkeep branch: nothing it does for us)   // (its life: the damage the step before prevents)
    // tw r22 game 50 (Disrupt Decorum, "Goad all creatures you don't control", cast with no opposing creature): a goad of every
    // creature of others with none there does nothing
    if (e.op === 'goad' && f && f.all && g.table && (f.controller === 'opp' || /\byou don'?t control\b/i.test(String(f.text || '')))) {
      let any = true; try { any = g.foreignBf().some(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g).isCreature(o)); } catch (_) { any = true; }
      if (!any) return true; }
    // a return from our own graveyard with no card there it could take (Mythos of Brokkos's second half on an empty graveyard)
    if ((e.op === 'return_from_gy' || e.op === 'reanimate') && f && f.zone === 'graveyard' && e.target.who === 'you' && (e.zone_from || 'graveyard') === 'graveyard' && g.you && g.you.graveyard) {
      // tw r8 game 292 (Corpse Dance, "Return the top creature card of your graveyard", cast with only lands there): those words are
      // its kind, the topmost of them taken
      const topKind = f.text && (f.types || []).length && /^(?:the )?top (?:[a-z]+ )*card of your graveyard$/i.test(String(f.text).trim());
      let any = true; try { any = g.you.graveyard.some(o => quietMatch(g, Object.assign({}, f, { zone: null, controller: null, all: null }, topKind ? { text: null } : {}), o, ctx && ctx.src)); } catch (_) { any = true; }
      if (!any) return true; }
    // u mix308 g19 and six more (Necromancy, "choose a creature card in a graveyard", cast with no creature card in any graveyard): a
    // return of a target card from any player's graveyard with none there it could take
    if (e.op === 'reanimate' && f && f.zone === 'graveyard' && e.target.who === 'any' && e.target.n_targets && (e.zone_from || 'graveyard') === 'graveyard' && g.you && g.you.graveyard && g.opps) {
      let any = true; try { const gys = [g.you.graveyard].concat(g.opps.filter(q => !q.dead && q.game && q.game.you).map(q => q.game.you.graveyard || []));
        any = gys.some(gy => gy.some(o => quietMatch(g, Object.assign({}, f, { zone: null, controller: null, all: null }), o, ctx && ctx.src))); } catch (_) { any = true; }
      if (!any) return true; }
    // mix12 (Unleash Fury, "Double the power of target creature", cast with only an opponent's creature out: the pilot would not aim
    // it there, so it did nothing): a step that targets a creature with none it could target (601.2c), and a pump that helps (no
    // negative number) with none of ours
    if (f && e.target.n_targets && !e.target.up_to && !f.all && !f.zone && !f.text && (f.types || []).length === 1 && f.types[0] === 'creature') {
      const helps = e.op === 'pump' && !(e.pump && (+e.pump.p < 0 || +e.pump.t < 0));
      let any = true; try { any = all.some(h => (!helps || h === g) && h.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && h.isCreature(o) && F.matches(h, Object.assign({}, f, { controller: f.controller === 'you' ? null : f.controller === 'opp' ? null : f.controller }), o, ctx && ctx.src) && (f.controller !== 'you' || h === g) && (f.controller !== 'opp' || h !== g))); } catch (_) { any = true; }
      if (!any) return true; }
    // house35 (Waxing Moon on turn 1: "Transform up to one target Werewolf you control. Creatures you control gain trample …" with no
    // creature): an "up to N target … you control" step with nothing of ours it could take does nothing
    if (f && e.target.n_targets && e.target.up_to && f.controller === 'you' && !f.zone && !f.all) {
      let any = true; try { any = g.bf.some(o => (o.home || g) === g && o.zone === 'battlefield' && !o.phasedOut && quietMatch(g, Object.assign({}, f, { controller: null }), o, ctx && ctx.src)); } catch (_) { any = true; }
      if (!any) return true; }
    // (mix118, Coronation of Chaos cast after a Toxic Deluge: "Up to three target creatures can't block this turn. Goad them."): an
    // "up to N target creature" step of any player's with no creature on any battlefield does nothing
    // (a817 g18, Hour of Need cast on an empty board: "Exile any number of target creatures"): "any number of" too
    if (f && e.target.up_to && !f.zone && !f.all && f.controller !== 'you' && (f.types || []).length === 1 && f.types[0] === 'creature' && !(f.sub || []).length) {
      let any = true; try { any = all.some(h => h.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && h.isCreature(o))); } catch (_) { any = true; }
      if (!any) return true; }
    // tw a24 (Rishkar's Expertise with no creature: "You may cast a spell with mana value 5 or less from your hand without paying its
    // mana cost" after a draw of 0): a cast from our hand with no other spell there it could cast
    if (e.op === 'play_from_zone' && e.zone_from === 'hand' && e.target && e.target.who === 'you' && g.you && g.you.hand) {
      const ff = Object.assign({}, (e.target && e.target.object) || {}, { zone: null, controller: null });
      let any = true; try { any = g.you.hand.some(o => o !== (ctx && ctx.src) && !o.def.isLand && quietMatch(g, ff, o, ctx && ctx.src)); } catch (_) { any = true; }
      if (!any) return true; }
    // Tip the Scales with no creature: "Sacrifice a creature." with none of ours to sacrifice (and the step that counts it after)
    if (e.op === 'sacrifice_forced' && e.target && e.target.who === 'you' && f && !f.all) {
      let any = true; try { any = g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && quietMatch(g, Object.assign({}, f, { controller: null }), o, ctx && ctx.src)); } catch (_) { any = true; }
      if (!any) return true; }
    // Clockspinning on turn 1: "Choose a counter on target permanent or suspended card. Remove that counter … or put another of
    // those counters on it" with no counter on any permanent and no suspended card (house12)
    if ((e.op === 'put_counter' && e.counter_kind === 'chosen' && e.target && e.target.n_targets) || e.op === 'modal' && ((e.modes && e.modes.options) || []).length && e.modes.options.every(os => (os || []).length === 1 && os[0] && (os[0].op === 'remove_counter' || os[0].op === 'put_counter') && /\b(?:that|those) counters?\b/i.test(String(os[0].text || '')))) {
      const has = o => Object.values(o.counters || {}).some(v => +v > 0);
      const susp = !!(e.target && e.target.object && e.target.object.orSusp) && all.some(h => h.you && h.you.exile.some(o => h.suspendedNow(o)));   // (now a target: effects.js anotherKind orSusp)
      if (!susp && !all.some(h => h.bf.some(o => o.zone === 'battlefield' && has(o)))) return true; }
    // (u mix210 g13 / g30, Dathon, His Heart Open's "{2}: Choose a counter on target enchantment you control. Put another counter of that
    // kind on it." activated with no enchantment of ours holding a counter): "another counter of that kind" (read/put_counter
    // 'another_kind') on one target needs a permanent it may target with a counter on it
    if (e.op === 'put_counter' && e.target && e.target.n_targets && e.target.object && !e.target.object.orSusp) {
      let rd = e.rd; if (!rd || !rd.form) try { rd = require('./read/put_counter').read(e, null, null); } catch (_) { rd = null; }
      if (rd && rd.form === 'another_kind') { const f = e.target.object, f0 = Object.assign({}, f, { controller: null });
        let some = true; try { some = all.some(h => (f.controller === 'you' ? h === g : f.controller === 'opp' ? h !== g : true) && h.bf.some(o => o.zone === 'battlefield' && Object.values(o.counters || {}).some(v => +v > 0) && F.matches(h, f0, o, ctx && ctx.src))); } catch (_) { some = true; }
        if (!some) return true; } }
    // (house14: Dramatic Reversal "untap all nonland permanents you control" with only lands out: a land is no untap for it)
    // (tw a28 game 10: Dramatic Reversal cast to untap creatures with no {T} ability after they attacked: an untap of a tapped
    // permanent is worth something only when it has a mana ability or an ability with {T} in its cost, or is a land)
    if (e.op === 'untap') { if (!f || !f.all) return false;
      const tapUse = o => (o.def.manaAbilities || []).length || (o.def.activated || []).some(r => r && r.a && r.a.cost && r.a.cost.tap);
      let any = true; try { const nonland = /\bnonland\b/i.test(String(f.text || '')); any = all.some(h => h.bf.some(o => o.zone === 'battlefield' && ((o.tapped && tapUse(o)) || (o.def.manaAbilities || []).length || g.isLandObj(o)) && !(nonland && g.isLandObj(o)) && quietMatch(g, Object.assign({}, f, { all: null }), o, ctx && ctx.src))); } catch (_) { any = true; }
      if (!any) return true;
      // tw r3 game 33 (Dramatic Reversal cast for 2 to untap one Mox Diamond): a spell cast from hand that untaps only mana sources gives
      // back no more than it cost unless more of them than its mana value can be tapped and untapped (a tapped non-mana {T} ability is worth it anyway)
      const sp = ctx && ctx.src; if (sp && sp.def && sp.zone !== 'battlefield' && !sp.def.isPermanent && (sp.def.mv || 0) > 0) {
        try { const nonland = /\bnonland\b/i.test(String(f.text || '')), mine = all.filter(h => h === g);
          const hit = mine.flatMap(h => h.bf.filter(o => o.zone === 'battlefield' && !(nonland && g.isLandObj(o)) && (tapUse(o) || g.isLandObj(o)) && quietMatch(g, Object.assign({}, f, { all: null }), o, sp)));
          const other = hit.some(o => o.tapped && (o.def.activated || []).some(r => r && r.a && r.a.cost && r.a.cost.tap));
          // each tapped to pay for it, then untapped: what they make again (Sol Ring two) at least its mana value (house23 Vitalize beside one Elf, break-even)
          const makes = o => Math.max(g.isLandObj(o) ? 1 : 0, ...(o.def.manaAbilities || []).map(r => { const e = r.a && r.a.effects && r.a.effects[0], n = e && e.n && e.n.kind === 'fixed' ? e.n.value : 0;
            // (tw a37 game 9: Talisman of Progress's "Add {W} or {U}" is one mana, not two: the unbroken run of symbols after "Add")
            const run = /\badd ((?:\{[WUBRGC]\})+)/i.exec(String((r.a && r.a.text) || '').replace(/^[^:]*:/, '')), m = run ? run[1].match(/\{[WUBRGC]\}/g) : null;
            // (tw r8 game 316: Izzet Signet's "{1}, {T}: Add {U}{R}" makes one more than it takes)
            const inp = String((r.a && r.a.cost && r.a.cost.mana) || '').match(/\{(\d+|[WUBRGC])\}/g) || [];
            return Math.max(n || 0, m ? m.length : 1) - inp.reduce((t, x) => t + (/\d/.test(x) ? +x.slice(1, -1) : 1), 0); }));
          const mana = hit.reduce((n, o) => n + makes(o), 0);
          // (tw a58 game 2: Vitalize, Mobilize and Legolas's Quick Reflexes each untapping one Llanowar Elves: break-even is a card spent
          // for nothing, unless casting it sets something off)
          if (!other && (mana < sp.def.mv || (mana === sp.def.mv && !castTriggers(g, sp)))) return true;
          // (a313 game 50, Rude Awakening's "Untap all lands you control" cast for 5 at 1 life with a 10-drop and a 1-drop in hand: the
          // lands untapped bought nothing): as a ritual, the mana it makes again has to reach a card in hand (or the commander) that
          // the mana left after it could not pay for
          if (!other && (f.types || []).includes('land') && g.table && g.table.active === g && !g._ritual && !castTriggers(g, sp)) {
            const left = g.available() - sp.def.mv, after = left + mana, mvOf = o => (o.def.mv || 0) + (o.isCommander ? 2 * (g.you.commanderCasts || 0) : 0);
            g._ritual = true; let buys = true;
            try { buys = g.you.hand.filter(o => o !== sp && o.def && !o.def.isLand && priority(g, o) > 0).concat(g.commander && g.commander.zone === 'command' ? [g.commander] : []).some(o => mvOf(o) > left && mvOf(o) <= after); }
            finally { g._ritual = false; }
            if (!buys) return true; } } catch (_) { /* leave it */ } }
      return false; }
    if (e.op === 'branch') { const rb = e.condition && e.condition.text ? require('./read/branch').readText(String(e.condition.text)) : null; if (rb && rb.k === 'paid' && ctx && ctx.src && ctx.src.castMode !== rb.what) return true;
      // (tw a3670 game 92, Lifestream's Blessing: "If this spell was cast from exile, you gain twice X life", cast from the hand): a
      // branch on the zone the spell is cast from, another zone
      if (rb && rb.k === 'cast_from' && !rb.instead && rb.zone && ctx && ctx.src && /^(?:hand|graveyard|exile|command|library)$/.test(String(ctx.src.zone || '')) && ctx.src.zone !== rb.zone) return true;
      // b29 (Gift of Estates, "If an opponent controls more lands than you, search …" with no opponent ahead): a branch on the board as
      // it stands that does not hold now, and nothing after it (not one on how the spell is cast or paid, or on what it does first)
      const ct = String((e.condition && e.condition.text) || '').toLowerCase();
      // tw a71 game 37 (Merciful Mandate cast in a main phase with no creature: "If it's a combat phase, you may end the combat phase"):
      // a branch on the combat phase outside it does nothing
      if (/^if it'?s a combat phase$/.test(ct.trim()) && g.phase !== 'combat') return true;
      // mix150 g47 (Teachings of the Archaics, "If an opponent has more cards in hand than you, draw two cards", cast holding 5 against
      // 3, 1 and 4): a comparison with the other players as the board stands, judged with this spell already out of our hand
      if (rb && rb.k === 'versus') { const src = ctx && ctx.src, h = g.you.hand, i = src ? h.indexOf(src) : -1; if (i >= 0) h.splice(i, 1);
        let c = null; try { c = F.condition(g, e.condition, live); } catch (_) { c = null; } finally { if (i >= 0) h.splice(i, 0, src); }
        return c === false; }
      // (tw a78 game 25, Zealous Display in its own main phase with no creature: "If it's not your turn, untap those creatures")
      if (g.table && /^if it'?s not your turn$/.test(ct.trim()) && g.table.active === g) return true;
      if (g.table && /^if it'?s your turn$/.test(ct.trim()) && g.table.active !== g) return true;
      // tw a26 (Seedtime, "Take an extra turn after this one if an opponent cast a blue spell this turn", cast in its own turn with no
      // such spell): what the opponents cast this turn is past, ours to read and not to change: false now, nothing happens
      if (/^if an opponent (?:has )?cast [^,]* this turn$/.test(ct)) { let cv = null; try { cv = F.condition(g, e.condition, live); } catch (_) { cv = null; } if (cv === false) return true; }
      if (/^if (?:an opponent|you|each opponent|no opponent) (?:controls?|control) /.test(ct) && !/\b(?:this spell|this way|cast|kicked|paid|spent|x\b|gift|bargain|it|that|those|they)\b/.test(ct.replace(/^if [a-z ]+? controls? /, ''))) { let c = null; try { c = F.condition(g, e.condition, live); } catch (_) { c = null; } return c === false; }
      return false; }
    return false;
  }
  // (u mix425 g7) would our own attack choice send this creature with the pump (fixed +p/+t, one keyword) on it? Tried as crewAttacks
  // tries a crew: the pump put on as a modifier, the attackers chosen, everything put back. A pump this can't model is let through.
  function pumpAttacks(g, obj, effs) {
    if (!g.table || g._loopTurn === g.turnKey || !(api.chooseAttackers && api.chooseAttackers.own)) return true;
    const mod = { p: 0, t: 0 }; let kws = 0;
    for (const e of effs) {
      if (e.op === 'pump') { if (!e.pump || e.n || !Number.isFinite(+e.pump.p) || !Number.isFinite(+e.pump.t)) return true; mod.p += +e.pump.p; mod.t += +e.pump.t; }
      else { if (!e.keyword || kws++) return true; mod.kw = String(e.keyword).toLowerCase(); }
    }
    const plan = g.attackPlan, pulled = g._pulled, rng = g.rng, had = obj.mods;
    let ok = true;
    try {
      obj.mods = (obj.mods || []).concat([mod]); g.rng = () => 0.5; g.dirty();
      ok = (api.chooseAttackers(g) || []).includes(obj);
    } catch (_) { ok = true; } finally { obj.mods = had; g.rng = rng; g.attackPlan = plan; g._pulled = pulled; g.dirty(); }
    return ok;
  }
  // tw a29 game 30 (Plunge into Darkness at 5 life: "Pay any amount of life, then look at that many cards …" paying none): a
  // payment of any amount of our life that chooseLifeToPay leaves at 0; the steps after it ride on it (608.2c)
  const payAnyLife = e => !!(e && e.op === 'lose_life' && e.n && /^any amount of life$/i.test(String(e.n.formula || '')) && (!e.target || e.target.who === 'you'));
  function deadNow(g, list, ctx) { const xs = (list || []).filter(Boolean); let prev = false;
    if (payAnyLife(xs[0]) && deadStep(g, xs[0], ctx, false)) return true;
    // (r16 game 84, Mob Rule: "Untap those creatures. They gain haste" ride on the gain of control before them)
    if (xs[0] && xs[0].op === 'gain_control' && xs[0].target && xs[0].target.object && xs[0].target.object.all && deadStep(g, xs[0], ctx, false)) return true;
    for (const e of xs) { prev = deadStep(g, e, ctx, prev); if (!prev) return false; } return xs.length > 0; }
  // tw r14 game 50 (Angelic Arbiter: three players cast a spell in their first main phase each turn, then could attack with nothing,
  // for eight turns): "each opponent who cast a spell this turn can't attack with creatures": on our own turn, before combat and
  // before any spell, an attack worth making (3 or more power the attack choice would send) waits for no spell
  function attackLockHold(g) {
    const T = g.table; if (!T || T.active !== g || g.phase !== 'main1' || g.castsThisTurn() > 0) return false;
    if (g._atkLockHold && g._atkLockHold.key === g.turnKey) return g._atkLockHold.hold;
    let hold = false;
    if ((T.locked(g, 'no_attack_cast') || []).some(x => x.s !== g)) {
      const ap = g.attackPlan, wp = g.walkerPlan; let list = [];
      try { list = expertAttack(g); } finally { g.attackPlan = ap; g.walkerPlan = wp; }
      hold = list.reduce((n, a) => n + Math.max(0, g.combatPower(a)), 0) >= 3;
    }
    g._atkLockHold = { key: g.turnKey, hold };
    return hold;
  }
  // tw a40 game 4 (Glimpse of Nature, "Whenever you cast a creature spell this turn, draw a card", cast after the turn's only creature
  // with no mana left for another): such a spell goes first, while a spell it pays off still fits in the mana left after it; else it waits
  function thisTurnCastPayoff(g, obj) {
    const m = /^whenever you cast an? ([a-z]+) spell this turn, /i.exec(String(obj.def.text || '').trim());
    if (!m || obj.def.isPermanent) return null;
    const k = m[1].toLowerCase(), fits = d => !d.isLand && (k === 'creature' ? d.isCreature : k === 'noncreature' ? !d.isCreature : k === 'artifact' ? d.types.has('artifact') : true);
    const left = g.available() - (obj.def.mv || 0);
    return g.you.hand.some(o => o !== obj && fits(o.def) && (o.def.mv || 0) <= left) ? 96 : -1;
  }
  function sacLeavesNone(g, obj) {
    const sac = !obj.def.isPermanent && (obj.def.additional || []).find(a => a && a.kind === 'sacrifice' && a.what && (a.what.types || []).includes('creature') && (!a.what.controller || a.what.controller === 'you'));
    if (!sac) return false;
    const effs = spellEffects(obj.def);
    return effs.length > 0 && effs.every(e => e && e.target && e.target.object && e.target.object.all && e.target.object.controller === 'you' && (e.target.object.types || []).includes('creature'))
      && g.bf.filter(o => g.isCreature(o) && !o.phasedOut).length <= (sac.n || 1);
  }
  /* a305 rerun game 66 (Altar's Reap, "As an additional cost to cast this spell, sacrifice a creature. Draw two cards.", cast right after
     Meren of Clan Nel Toth came back from the command zone for 6, our only creature: the commander for two cards): a spell whose additional
     cost sacrifices a creature and that only draws, scries, gains life or makes mana or Treasure, when every creature we could give up is
     our commander */
  function sacOnlyCommander(g, obj) {
    const sac = !obj.def.isPermanent && (obj.def.additional || []).find(a => a && a.kind === 'sacrifice' && a.what && (a.what.types || []).includes('creature') && (!a.what.controller || a.what.controller === 'you'));
    if (!sac) return false;
    const effs = spellEffects(obj.def);
    if (!effs.length || !effs.every(e => e && (/^(?:draw|scry|surveil|gain_life|add_mana)$/.test(e.op) || (e.op === 'create_token' && e.token && /^(?:treasure|clue|food|gold)$/i.test(String(e.token.name || '').trim()))))) return false;
    const cands = g.bf.filter(o => g.isCreature(o) && !o.phasedOut && o.zone === 'battlefield');
    return cands.length > 0 && cands.every(o => o.isCommander);
  }
  /* tw a142 g8 (Mega Flare cast unkicked on turn 3 with no creature of ours, then again from Mizzix's Mastery): a spell whose every
     effect is damage "equal to the greatest power among creatures you control" deals none with no creature of ours to give it power;
     its kicker's own effect (a 6/6 Dragon) only if the kicker can be paid too */
  function powerDamageNone(g, obj) {
    const d = obj.def; if (!d || d.isPermanent) return false;
    const flat = l => (l || []).flatMap(e => e && e.op === 'repeat_for_each' && e.sub ? flat(e.sub) : [e]);
    const effs = flat(spellEffects(d)), kick = effs.filter(e => e && e.op === 'branch' && /^if this spell was kicked$/i.test(String((e.condition && e.condition.text) || '').trim()));
    const rest = effs.filter(e => !kick.includes(e));
    // (u mix272 g9 / mix271 g16: Chandra's Ignition's "Target creature you control deals damage equal to its power to each other creature
    // and each opponent", Ram Through's "Target creature you control deals damage equal to its power to target creature you don't
    // control", each cast with Birds of Paradise, 0/1, our only creature): a spell whose every damage is "equal to its power", dealt by a
    // creature of ours it names, deals none with no creature of ours of power above 0
    if (/^(?:target|another target) creature you control deals damage equal to its power\b/i.test(String(d.text || '').trim()) && !kick.length
      && rest.length && rest.every(e => e && (e.op === 'branch' || (e.op === 'damage' && e.n && e.n.kind === 'variable' && /^(?:equal to )?its power$/i.test(String(e.n.formula || '').trim()))))
      && !g.bf.some(o => g.isCreature(o) && !o.phasedOut && (g.chars(o).power || 0) > 0)) return true;
    // (tw a158 g3, Rishkar's Expertise cast with no creature: "Draw cards equal to the greatest power among creatures you control. You may
    // cast a spell with mana value 5 or less from your hand without paying its mana cost", and only lands in hand: a draw of that
    // number too, and a free cast from hand with nothing in hand to cast)
    const pow = e => e && (e.op === 'damage' || e.op === 'draw') && e.n && e.n.kind === 'variable' && /^the greatest power among creatures you control$/i.test(String(e.n.formula || '').trim());
    const cmp = (v, c) => !c ? true : c.op === '<=' ? v <= c.n : c.op === '<' ? v < c.n : c.op === '>=' ? v >= c.n : c.op === '>' ? v > c.n : v === c.n;
    // (an Aura with no creature of ours to enchant, Snake Umbra in that hand, is nothing to cast either: the card's own priority)
    const worth = c => { if (powerDamageNone.busy) return true; powerDamageNone.busy = true; try { return priority(g, c) > 0; } finally { powerDamageNone.busy = false; } };
    const idleCast = e => e && e.op === 'play_from_zone' && e.zone_from === 'hand' && !g.you.hand.some(c => c !== obj && !c.def.isLand && cmp(c.def.mv || 0, e.target && e.target.object && e.target.object.mv_cmp) && worth(c));
    if (!rest.some(pow) || !rest.every(e => pow(e) || idleCast(e))) return false;
    if (g.bf.some(o => g.isCreature(o) && !o.phasedOut && (g.chars(o).power || 0) > 0)) return false;
    if (kick.length) {
      const m = /\bkicker ((?:\{[^}]+\})+)/i.exec(d.text || ''); if (!m) return false;
      const kc = (m[1].match(/\{[^}]+\}/g) || []).reduce((n, t) => n + (/^\{\d+\}$/.test(t) ? +t.slice(1, -1) : 1), 0);
      if (g.available() >= (obj.zone === 'hand' ? d.mv || 0 : 0) + kc) return false;
    }
    return true;
  }
  /**
   * mix410 g15 (Cone of Cold, "Roll a d20. 1—9 | Tap all creatures your opponents control …", held nine turns at nine mana beside
   * Heidar and Rimewind Cryomancer): a spell whose every outcome taps every creature our opponents control (or says they can't block),
   * in our first main phase: worth the damage our ready attackers then deal unblocked to an opponent with a creature that would block.
   * The most an opponent with blockers loses (at least 4), lethal first.
   */
  // (mix434 g3, Sleep, "Tap all creatures target player controls. Those creatures don't untap during that player's next untap step", held
  // three turns at seven mana: the same for the one opponent it is aimed at)
  const clearsBlock = e => !!(e && !e.condition && (e.op === 'tap' || (e.op === 'restriction' && e.restriction_kind === 'cant_block')) && e.target && e.target.object
    && e.target.object.all && (e.target.object.controller === 'opp' || (e.target.who === 'target_player' && !e.target.object.controller)) && (e.target.object.types || []).includes('creature') && !e.target.object.zone);
  // (Blinding Light, "Tap all nonwhite creatures", held by a white attacking deck facing green blockers: no controller, so not a
  // clearsBlock): a tap of all creatures whose words leave out every attacker of ours, and that taps an opponent's untapped one
  const tapsOnlyTheirs = (g, e, ready) => { if (!e || e.condition || e.op !== 'tap' || !e.target || e.target.who !== 'any' || !e.target.object) return false;
    const fo = e.target.object; if (!fo.all || fo.controller || fo.zone || !fo.text || !(fo.types || []).includes('creature')) return false;
    const f = Object.assign({}, fo, { all: null }), hit = (h, o) => { try { return F.matches(h, f, o, null) !== false; } catch (_) { return true; } };
    return !ready.some(o => hit(g, o)) && g.livingOpps().some(p => p.game && p.game.bf.some(o => p.game.isCreature(o) && !o.tapped && hit(p.game, o))); };
  /**
   * mix417 g21 (Past in Flames, "Each instant and sorcery card in your graveyard gains flashback until end of turn", held at seven mana
   * with fourteen cards in the graveyard; mix408): a spell that gives our graveyard's instants and sorceries flashback this turn is worth
   * the ones the mana left after it would cast, the best first (by their estimate): two or more, or one worth a card
   */
  const fbGrantOf = d => !d.isPermanent && spellEffects(d).some(e => e && e.op === 'grant_keyword' && /^flashback$/i.test(String(e.keyword || '')) && e.duration === 'eot'
    && e.target && e.target.object && e.target.object.zone === 'graveyard' && (e.target.object.types || []).some(t => t === 'instant' || t === 'sorcery') && (!e.target.who || e.target.who === 'you'));
  let fbDepth = 0;
  function flashGrantWorth(g, obj) {
    const d = obj.def; if (!d || fbDepth || !g.table || !fbGrantOf(d) || !g.sorceryTime || !g.sorceryTime()) return 0;
    const own = obj.zone === 'graveyard' ? (((d.alternative || []).find(a => a.name === 'flashback') || {}).mv || 5) : (+d.mv || 0);
    let left = g.available() - own; if (left <= 0) return 0;
    fbDepth++;
    try {
      const cands = g.you.graveyard.filter(o => o !== obj && o.def && !o.def.isPermanent && (o.def.types.has('instant') || o.def.types.has('sorcery')) && !(o.def.cost && o.def.cost.x) && !fbGrantOf(o.def))
        .map(o => ({ o, pr: (() => { try { return effects.estimate(g, spellEffects(o.def), { src: o, estDef: o.def }); } catch (_) { return 0; } })(), mv: +o.def.mv || 0 })).filter(c => c.pr > 0 && c.mv <= left).sort((a, b) => b.pr - a.pr);
      let k = 0, sum = 0;
      for (const c of cands) { if (c.mv > left) continue; left -= c.mv; k++; sum += c.pr; }
      if (k >= 2 || (k === 1 && sum >= 6)) return Math.min(90, 40 + 8 * k + 2 * sum);
      return 0;
    } finally { fbDepth--; }
  }
  function clearBlockersWorth(g, obj) {
    const d = obj.def; if (!d || d.isPermanent || !g.table || g.table.active !== g || g.phase !== 'main1') return 0;
    const effs = spellEffects(d); if (!effs.length) return 0;
    const outcomes = effs.length === 1 && effs[0].op === 'roll_die' && effs[0].modes && (effs[0].modes.options || []).length ? effs[0].modes.options : [effs];
    const ready = g.bf.filter(o => g.isCreature(o) && !o.tapped && (!o.sick || g.hasKw(o, 'haste')) && !g.hasKw(o, 'defender') && g.combatPower(o) > 0);
    if (!outcomes.every(o => (o || []).some(e => clearsBlock(e) || tapsOnlyTheirs(g, e, ready)))) return 0;
    const P = ready.reduce((n, o) => n + g.combatPower(o), 0); if (P < 4) return 0;
    let best = 0;
    for (const p of g.livingOpps()) { const h = p.game; if (!h || !h.bf.some(o => h.isCreature(o) && !o.tapped)) continue;
      const life = h.you.life; if (P >= life) return 96; best = Math.max(best, Math.min(P, life)); }
    return best >= 4 ? Math.min(85, 40 + 3 * best) : 0;
  }
  function priority(g, obj) {
    if (!obj.def.isLand && attackLockHold(g)) return -1;
    // twin a132 (Duty Beyond Death cast at an end step sacrificing our only creature): a spell whose additional cost sacrifices a creature
    // and whose every effect is for the creatures we control: worth nothing with no other creature left to get it
    if (sacLeavesNone(g, obj)) return -1;
    if (sacOnlyCommander(g, obj)) return -1;
    if (powerDamageNone(g, obj)) return -1;
    // a330 game 37 (Magnetic Theft, "Attach target Equipment to target creature", cast with our only Equipment already on our only
    // creature: nothing moved): only with an Equipment and a creature of ours it is not on
    if (!obj.def.isPermanent && /^attach target equipment to target creature\.(?: \(control of the equipment doesn't change\.\))?$/i.test(String(obj.def.text || '').trim())) {
      const eqs = g.bf.concat(g.foreignBf ? g.foreignBf() : []).filter(o => o.zone === 'battlefield' && !o.phasedOut && o.def.isEquipment);
      const mine = g.bf.filter(o => (o.home || g) === g && o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o));
      if (!eqs.some(w => mine.some(c => w.attachedTo !== c))) return -1;
    }
    // a326 game 38 (Unstable Footing cast unkicked for {R}, "Damage can't be prevented this turn", with nothing anywhere that prevents
    // damage): a spell that only stops prevention (and does more when kicked) is cast kicked, or with something that prevents damage out
    if (!obj.def.isPermanent && g.table) { const es = spellEffects(obj.def);
      if (es.length && es.some(e => e && e.op === 'restriction' && e.rd && e.rd.form === 'unprev') && es.every(e => e && ((e.op === 'restriction' && e.rd && e.rd.form === 'unprev') || (e.op === 'branch' && e.condition && /\bkicked\b/i.test(String(e.condition.text || '')))))) {
        const prev = g.table.games.some(h => !h.eliminated && h.bf.some(o => /\bprevent\b/i.test(String(o.def.text || '')) || (o.home || h).hasKw(o, 'protection')));
        if (!prev) { let info = null; try { info = obj.zone === 'hand' ? handCast(g, obj) : null; } catch (_) { info = null; } if (!info || !(info.kicks > 0)) return -1; } } }
    // a328 game 25, a318 game 25 (Turnabout cast in our own main phase with all our mana, "tap all untapped permanents of the chosen type
    // target player controls", at an opponent's one Mox Opal, untapped again at their next untap step): in our own turn only to tap an
    // opponent's creatures out of the way of an attack of ours
    if (!obj.def.isPermanent && g.table && g.table.active === g && /\btap all untapped permanents of the chosen type target player controls\b/i.test(String(obj.def.text || ''))) {
      const atk = g.bf.some(o => (o.home || g) === g && g.isCreature(o) && !o.tapped && canAttack(g, o));
      const walls = g.livingOpps().some(p => p.game && p.game.bf.filter(o => p.game.isCreature(o) && !o.tapped && !o.phasedOut).length >= 2);
      if (g.phase !== 'main1' || !atk || !walls) return -1;
    }
    // tw a322 game 35 (Heal the Scars, "Regenerate target creature. You gain life equal to that creature's toughness.", cast in a main
    // phase with no creature of ours: no target taken, nothing regenerated, no life): a spell that regenerates a target creature of
    // ours (effects.js: the AI's shield goes on its own) is held with none
    if (!obj.def.isPermanent && spellEffects(obj.def).some(e => e && e.op === 'regenerate' && e.target && e.target.n_targets) && !g.bf.some(o => (o.home || g) === g && o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o))) return -1;
    // tw a187 g8 (Eventide's Shadow: "Remove any number of counters from among permanents on the battlefield. You draw cards and lose
    // life equal to the number of counters removed this way" cast for 5 with only our own +1/+1 counters and an opponent's -1/-1
    // counter there: it removed none): only with two or more counters the AI would take off (pilot.chooseCountersToRemove)
    if (!obj.def.isPermanent && g.pilot.chooseCountersToRemove && /\bremove any number of counters from among permanents\b/i.test(String(obj.def.text || ''))) {
      const pool = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).flatMap(h => h.bf.filter(o => (o.home || h) === h && !o.phasedOut));
      const n = pool.reduce((t, o) => t + (g.pilot.chooseCountersToRemove(g, o, 99, true) || []).reduce((a, x) => a + (x[1] || 0), 0), 0);
      if (n < 2) return -1;
    }
    // a831 game 43 (Visions of Ruin, "Each opponent sacrifices an artifact. For each artifact sacrificed this way, you create a Treasure
    // token", cast with no artifact on any opponent's side: nothing): a spell whose steps are an opponents' sacrifice of a kind and what
    // counts that sacrifice ("this way") is held while no opponent controls one of that kind
    if (!obj.def.isPermanent && g.table) { const es = spellEffects(obj.def);
      const edict = e => e && e.op === 'sacrifice_forced' && !e.condition && e.target && (e.target.who === 'each_opponent' || e.target.who === 'target_opponent') && e.target.object && (e.target.object.types || []).length && !e.target.object.text;
      const thisWay = e => e && !e.condition && e.n && /\bsacrificed this way\b/i.test(String(e.n.formula || (e.n.of && e.n.of.text) || ''));
      if (es.length && es.some(edict) && es.every(e => edict(e) || thisWay(e) || (e && e.op === 'cost_reduction'))) {
        const has = e => { const f = Object.assign({}, e.target.object, { controller: null }); return g.livingOpps().some(p => p.game && p.game.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && (() => { try { return F.matches(p.game, f, o, obj) !== false; } catch (_) { return true; } })())); };
        if (!es.filter(edict).some(has)) return -1; } }
    { const tp = g.table ? thisTurnCastPayoff(g, obj) : null; if (tp != null) return tp; }
    /* tw a61 game 23 (Flicker of Fate cast in a main phase at an opponent's Niv-Mizzet, Visionary): a blink whose target is anyone's
       goes to an opponent's permanent (effects.js), which comes straight back: worth it only on a token (gone for good) or one
       with counters or Auras of its own (they fall off) */
    if (g.table && !obj.def.isPermanent && blinkSpell(obj.def)) {
      const ex = spellEffects(obj.def).find(e => e.op === 'exile'), f = ex && ex.target && ex.target.object;
      if (f && f.controller !== 'you' && !g.foreignBf().some(x => canHit(g, obj.def, x) && (x.isToken || Object.values(x.counters || {}).some(v => v >= 2) || (x.home || g).bf.some(a => a.attachedTo === x && (a.home || g) === (x.home || g) && a.def.isAura)))) return -1;
    }
    if (comboPlan(g)) {
      const st = comboState(g);
      // Hold it until the pieces are in the graveyard — unless it is itself how they get there (a loot trigger: Thranduil's
      // "whenever another legendary Elf enters, draw two, then discard"), with something to set it off.
      if (isHost(g, obj.def)) return hostPriority(g, obj, st);
      // A spell that puts missing pieces straight into the graveyard is the plan's best card: ahead of ramp and bodies
      // (judged on Thranduil: Buried Alive at 78 lost to every 4-drop creature and sat in hand for turns).
      if (ex('gytutor')) { const nb = binsPieces(g, obj.def, st); if (nb > 0) return 90 + 3 * nb; }
      // It belongs in the graveyard: kept out of play — unless it can put itself there once cast (Devoted Druid's -1/-1
      // untaps; a creature with a sacrifice outlet in play), the one way a piece stuck in hand gets binned without a discard.
      if (st.missing.length && comboWanted(g, obj.def) && g.you.hand.includes(obj)) return ex('selfbin') && selfBins(g, obj.def) ? Math.max(1, priority0(g, obj)) + 20 : 0;
      if (comboHeld(g, obj.def) && !st.ready) return 0;   // Intruder Alarm locks our own creatures too: cast it as the loop starts
      if (comboOnBf(g, obj.def) && g.you.hand.includes(obj)) { const v = priority0(g, obj); if (v > 0) return Math.max(v, 80); }
      // A loop that ends in an attack (engine / alarmwide) within a piece of going: trample for our creatures (Chronicle of
      // Victory) is what makes the pumped attackers lethal through chump blockers — cast it ahead of bodies (ex('trample')).
      if (ex('trample') && g.you.hand.includes(obj) && COMBO.grantsTrample(obj.def) && !g.bf.some(o => COMBO.grantsTrample(o.def)) && attackLoopNear(g)) { const v = priority0(g, obj); if (v > 0) return Math.max(v, 91); }
    }
    // Mox Diamond: only with a land to spare (one is still wanted for this turn's land drop).
    if (/if this [a-z]+ would enter(?: the battlefield)?, you may discard a land card instead/i.test(obj.def.text || '') && g.you.hand.filter(o => o.def.isLand).length < (g.you.landsPlayed > 0 ? 1 : 2)) return 0;
    // a4: a permanent whose own upkeep trigger hurts us (upkeepToll): not cast with nothing to feed it and a big part of our life to pay
    const ut = obj.zone !== 'battlefield' ? upkeepToll(g, obj) : null; if (ut === -1) return -1;
    let v0 = priority0(g, obj); const l = lesson(obj);
    { const cb = clearBlockersWorth(g, obj); if (cb > 0 && cb > v0) v0 = cb; }
    { const fw = flashGrantWorth(g, obj); if (fw > 0 && fw > v0) v0 = fw; }
    if (ut > 0 && v0 > 0) v0 = Math.max(1, v0 - ut);
    if (v0 > 0 && comboPlan(g) && obj.def.isCreature && comboPlan(g).tribe && obj.def.subLc.includes(comboPlan(g).tribe) && altLine(g) === 'wide') v0 += 15;
    if (v0 > 0 && g.you && g.you.hand.includes(obj)) { const pw = pairWant(g, obj.def); if (pw) v0 += pw >= 300 ? 20 : 6; }
    const v = v0 > 0 && comboPlan(g) && comboState(g).missing.length && digs(obj.def) ? v0 + 8 * digs(obj.def) : v0;
    // A spell that only brings a card back needs a card to bring back.
    // (house C4, Dance of the Manse: "each with mana value X or less" is read with the X the mana would buy now, never an unknown X)
    let xNow; if (v > 0 && !obj.def.isPermanent && obj.def.cost && obj.def.cost.x && g.you) { let xi = null; try { xi = obj.zone === 'hand' ? handCast(g, obj) : null; } catch (_) { xi = null; } xNow = xi && typeof xi.x === 'number' ? xi.x : undefined; }
    if (v > 0 && !obj.def.isPermanent && g.you && !effects.graveyardReady(g, spellEffects(obj.def), xNow != null ? { src: obj, x: xNow } : { src: obj }, ex('reanim') && landsInPlay(g) < 7 ? 4 : 0)) return 0;
    return l && l.cast && v > 0 ? Math.max(1, v + l.cast) : v;
  }
  /** Cast a sweeper now? Its priority by what it removes from our board (`mine`) and the opponents' (`theirs`), else -1. */
  function sweepNow(g, mine, theirs) {
    // Cast ahead of everything else this turn: the creatures come down after the board is clear, not before.
    const now = ex('sweep3') ? 99 : 60;
    if (theirs >= 2 * mine + P.sweep) return now;
    // Under the gun: an opponent's board can take most of our life and the sweep costs them clearly more than us.
    if (ex('sweep2') && theirs >= mine + 8 && g.opps.some(x => !x.dead && boardPower(x.game) * 5 >= g.you.life * 3)) return now - 2;
    // Or to stay alive: one opponent's board kills us through our blockers next turn (house5/6, mix9: a sweep that takes
    // nothing of theirs saves no one: Aetherize with no creature attacking, cast in our own main phase)
    if (ex('sweep') && theirs > 0) {
      const walls = g.bf.filter(o => g.isCreature(o)).length;
      for (const x of g.opps) { if (x.dead) continue; const ps = x.game.bf.filter(o => x.game.isCreature(o)).map(o => Math.max(0, x.game.chars(o).power)).sort((a, b) => b - a); if (ps.length > walls + 1 && ps.slice(walls).reduce((n, v) => n + v, 0) >= g.you.life && boardPower(x.game) > mine) return 80; }
    }
    return -1;
  }
  /** a204 g6 (Spark Double, a printed 0/0 "enter as a copy of a creature or planeswalker you control", cast with nothing of ours left
   *  after a wipe): a 0-toughness permanent whose only way to be more is its enter-as-a-copy choice, with nothing it may copy. */
  function cloneDies(g, obj) {
    const d = obj && obj.def; if (!d || !d.isPermanent || !d.isCreature || parseInt(d.baseToughness, 10) !== 0) return false;
    const ks = (d.replacements || []).map(r => RULES.classifyReplacement(r)).filter(k => k && k.kind === 'clone');
    if (!ks.length) return false;
    return ks.every(k => {
      if (k.exCtr || k.gy || k.raid || k.thisTurn || k.gyBf || k.gyLib) return false;   // (other pools: judged as they enter)
      const pool = k.whose === 'opp' ? g.foreignBf() : k.whose === 'any' ? g.bf.concat(g.foreignBf()) : g.bf;
      const landsToo = (k.filter.types || []).includes('land');
      return !pool.some(o => o !== obj && !o.phasedOut && (landsToo || !o.def.isLand) && !(k.non || []).some(t => o.def.types.has(t)) && (() => { try { return F.matches(o.home || g, Object.assign({}, k.filter, { controller: null, other: false }), o, obj); } catch (_) { return true; } })());
    });
  }
  function priority0(g, obj) {
    const d = obj.def, p = profile(g, d);
    if (d.isLand) return 0;
    if (cloneDies(g, obj)) return -1;
    // r8 game 9 (Rushed Rebirth, "Choose target creature. When that creature dies this turn, search your library for a creature card
    // with lesser mana value …", cast in a main phase with no way to make a creature die): a spell whose every step waits on the chosen
    // creature dying this turn, in our own turn with no sacrifice outlet of ours, does nothing
    if (!d.isPermanent && g.table && g.table.active === g && spellEffects(d).length && spellEffects(d).every(e => e && e.condition && /^when that creature dies this turn\b/i.test(String(e.condition.text || '').trim()))
      && !(g.sacOutlets && g.sacOutlets().length)) return -1;
    // r13 game 68 (Resurgent Belief cast off suspend, "Return all enchantment cards from your graveyard to the battlefield", with
    // Eidolon of Blossoms among them and ten cards in the library: drew from an empty library): the draws the cards it returns set
    // off as they enter ("whenever this or another enchantment you control enters, draw a card"), theirs and our permanents', that
    // would deck us
    if (!d.isPermanent && g.you.library.length <= 40) { const ret = massReturnDraws(g, d); if (ret > 0 && (ret >= g.you.library.length - 1 || wouldDeck(g, ret))) return -1; }
    if (p.sweeper) {
      // At a real table: sweep when the opponents' boards outweigh ours by a wide margin.
      if (!g.table) return -1;
      // tw a25 (Rupture with no creature of ours: "Sacrifice a creature. Rupture deals damage equal to that creature's power to each
      // creature without flying and each player"): a sweeper every step of which does nothing on this board
      if (ex('timing') && !d.isPermanent && g.you && deadNow(g, spellEffects(d), { src: obj })) return -1;
      // tw a28 game 107 (Toxic Deluge cast at 7 life by the sweep path, "9 creatures get +0/+0", then again by Snapcaster): the
      // twin a7 "pay X life" test below holds here too: nothing the life over 8 can kill, nothing to cast it for
      if (!d.isPermanent && /additional cost[^.]*pay x life/i.test(d.text || '')) {
        const cap = Math.max(0, g.you.life - 8), ts = g.foreignBf().filter(o => o.home.isCreature(o)).map(o => o.home.chars(o).toughness - (o.damage || 0));
        if (!ts.some(t => t > 0 && t <= cap)) return -1; }
      // Count what the sweeper would actually kill on each side: a one-sided one (everything that isn't
      // enchanted, everything with toughness 3 or less) costs us little and is cast much sooner.
      const toll = ex('sweep') ? sweepToll(g, d) : null;
      const mine = toll ? toll.mine : boardPower(g), theirs = toll ? toll.theirs : g.opps.filter(x => !x.dead).reduce((n, x) => n + boardPower(x.game), 0);
      return sweepNow(g, mine, theirs);
    }
    // A modal spell with a sweeping mode: the same test on its best sweeping mode; else it is judged as any other spell.
    // (a "choose two" sweeps with its best two: the second only when it is worth something)
    if (ex('sweepmode') && g.table) { const ts = modalTolls(g, d); if (ts) { const top = ts.slice(0, ts.choose || 1).filter((t, j) => j === 0 || modeWorth(g, t) > 0);
      const v = sweepNow(g, top.reduce((n, t) => n + t.mine, 0), top.reduce((n, t) => n + t.theirs, 0)); if (v > 0) return v; } }
    if (ex('sweep3') && g.table && d.isPermanent && d.triggers.length) {
      // A creature that sweeps as it enters (Massacre Wurm): right now when it would take a real bite out of the table.
      const xs = xSweeper(d) ? sweepX(g, d, Math.floor((g.available(obj) - d.cost.generic - d.cost.pips.length) / d.cost.x)) : null;
      if (xs === 0) return -1;
      const toll = sweepToll(g, d, null, xs == null ? undefined : xs);
      if (toll && toll.theirs >= 2 * toll.mine + 9) return 97;
      // …and never when it costs us more than it costs them (our own board into One Ring to Rule Them All's second chapter).
      if (ex('selfsweep') && toll && toll.mine > 0 && toll.theirs < 2 * toll.mine) return -1;
      // a310 game 61 (Hidetsugu Consumes All cast by the Tom Bombadil deck: chapter I destroyed fifteen tokens of its own, none of
      // theirs): a permanent whose enters-sweep costs us clearly more than the opponents is not cast
      if (toll && toll.mine > toll.theirs + 3) return -1;
    }
    if (g.table && d.isCreature && doomedBySaga(g, obj)) return -1;
    // tw a28 game 113 (Insult // Injury cast on turn 3 with no creature: "if a source you control would deal damage this turn, it
    // deals double that damage instead" with nothing to deal any): a spell that doubles our damage this turn is cast in our first
    // main phase with a creature of ours that can attack
    if (!d.isPermanent && g.table && /\bif a source you control would deal damage this turn, it deals double that damage instead\b/i.test(String(d.text || ''))
      && !(g.table.active === g && g.phase === 'main1' && g.bf.some(o => (o.home || g) === g && g.isCreature(o) && canAttack(g, o) && g.chars(o).power > 0))) return -1;
    // a212 game 2 (Relentless Assault cast before combat: the extra combat came first, and the attackers it had tapped sat out the
    // turn's own combat): "untap all creatures that attacked this turn" with an additional combat is cast once a creature of ours
    // has attacked this turn
    // (a308 game 80: Overpowering Attack, "Untap all creatures you control that attacked this turn", cast before combat the same way)
    // (World at War, "At the beginning of that combat, untap all creatures that attacked this turn": the untap waits for its combat)
    if (!d.isPermanent && g.table && /\buntap all creatures (?:you control )?that attacked this turn\b/i.test(String(d.text || '')) && !/\bat the beginning of that combat, untap all creatures that attacked this turn\b/i.test(String(d.text || '')) && /\badditional combat phase\b/i.test(String(d.text || ''))
      && !g.bf.some(o => (o.home || g) === g && g.isCreature(o) && o.attackedKey === g.turnKey)) return -1;
    // house C21 (Minds Aglow cast on turn 1 with nothing left to pay: a card and a mana for no draw): join forces (Game#joinForces)
    // pays what is left after the spell, so it is cast with at least two mana to spare
    if (!d.isPermanent && /(?:^|\n)join forces\b/i.test(String(d.text || '')) && g.available() - (d.mv || 0) < 2) return -1;
    if (!d.isPermanent && copiesBack(d) && !copyBackPick(g, null)) return -1;
    // house C11 (Pact of the Titan cast free with four lands out: {4}{R} could not be paid next upkeep and the game was lost from a
    // winning board): "at the beginning of your next upkeep, pay <cost>. If you don't, you lose the game" is cast only when our
    // lands and mana permanents can pay that cost
    if (!d.isPermanent && spellEffects(d).some(e => e && e.op === 'lose_game')) { if (pactUnpayable(g, d)) return -1;
      // twin a7 (Final Fortune cast on turn 1: "Take an extra turn after this one. At the beginning of that turn's end step, you lose
      // the game."): a loss with no way out is cast only when the creatures we have can take every opponent's life in that turn
      else if (spellEffects(d).some(e => e && e.op === 'lose_game' && (!e.target || e.target.who === 'you')) && !/\bunless\b|\bif you don'?t\b/i.test(String(d.text || ''))) {
        const power = g.bf.filter(o => o.zone === 'battlefield' && g.isCreature(o) && !g.hasKw(o, 'defender')).reduce((t, o) => t + Math.max(0, g.chars(o).power), 0);
        const life = (g.livingOpps ? g.livingOpps() : []).reduce((t, p) => t + Math.max(0, (p.game ? p.game.you.life : p.life) || 0), 0);
        if (!life || power < life) return -1; } }
    // twin a7 (Toxic Deluge cast for X=0, "pay X life" with the life cushion leaving nothing to pay): Game#cast pays the life that kills
    // the largest opposing creature it can, keeping 8; when that is none, the spell would do nothing
    if (!d.isPermanent && g.table && /additional cost[^.]*pay x life/i.test(d.text || '')) {
      const cap = Math.max(0, g.you.life - 8), ts = g.foreignBf().filter(o => o.home.isCreature(o)).map(o => o.home.chars(o).toughness - (o.damage || 0));
      if (!ts.some(t => t > 0 && t <= cap)) return -1; }
    // tw a25 (Fling on turn 3 with Grenzo, its only creature and its commander, for 2 damage to a player at 36): a spell whose additional
    // cost sacrifices a creature and whose damage is that creature's power (Game#sacStatOf; chooseSacrifice gives up the most powerful
    // non-commander) is cast for a kill: a player it brings to 0, or an opposing creature worth more than the one given up
    if (!d.isPermanent && g.table && ex('timing') && (d.additional || []).some(ac => ac && ac.kind === 'sacrifice' && ac.what && (ac.what.types || []).includes('creature')) && g.sacStatOf && g.sacStatOf(d) === 'power' && spellEffects(d).some(e => e && e.op === 'damage')) {
      const mine = g.bf.filter(o => o.zone === 'battlefield' && (o.home || g) === g && g.isCreature(o));
      const pick = mine.slice().sort((a, b) => ((a.isCommander ? 1 : 0) - (b.isCommander ? 1 : 0)) || (g.chars(b).power - g.chars(a).power))[0];
      if (pick) {
        const pw = Math.max(0, g.chars(pick).power), cost = threat(g, pick) + (pick.isCommander ? 6 : 0);
        const lethal = g.livingOpps().some(x => { const h = x.game || x; return h.you && h.you.life <= pw; });
        let kill = false; try { kill = g.foreignBf().some(o => o.home.isCreature(o) && o.home.chars(o).toughness - (o.damage || 0) <= pw && threat(o.home, o) > cost); } catch (_) { kill = true; }
        if (!lethal && !kill) return -1;
      } }
    // house C68: a spell that only searches our library for lands, with no such land left in it, finds nothing
    if (!d.isPermanent) { const ss = spellEffects(d).filter(e => e && e.op === 'search_library'); if (ss.length && ss.every(searchFindsLand) && spellEffects(d).every(e => e.op === 'search_library' || e.op === 'shuffle') && !ss.some(e => landLeftFor(g, e, obj))) return -1; }
    // s301 game 15 (Seize the Day: "Untap target creature. After this main phase, there is an additional combat phase followed by an
    // additional main phase"): before combat it only moves the turn's one attack; held for the second main phase, it untaps an attacker
    // for a second one
    if (!d.isPermanent && g.table && g.table.active === g && g.phase === 'main1' && spellEffects(d).some(e => e && e.op === 'extra_combat')
      && spellEffects(d).every(e => e && (e.op === 'extra_combat' || e.op === 'untap')) && g.bf.some(o => !g.isForeign(o) && g.isCreature(o) && canAttack(g, o))) return -1;
    // t302 game 45 (Traverse the Ulvenwald with no basic land card left in the library and no delirium: "finds nothing"): a spell that
    // only searches our library, its delirium-style branch read as it stands now, finds nothing when the search it makes has no card
    if (!d.isPermanent) { const es = spellEffects(d);
      if (es.some(e => e && e.op === 'branch') && es.every(e => e && (e.op === 'search_library' || e.op === 'shuffle' || e.op === 'reveal' || (e.op === 'branch' && e.condition && (e.sub || []).length && e.sub.every(x => x && (x.op === 'search_library' || x.op === 'shuffle' || x.op === 'reveal')))))) {
        let on = null; try { on = es.filter(e => e.op === 'branch' && F.condition(g, e.condition, { src: obj }) === true); } catch (_) { on = null; }
        const live = on == null ? null : (on.length ? on.flatMap(e => e.sub) : es.filter(e => e.op !== 'branch')).filter(e => e.op === 'search_library');
        if (live && live.length && live.every(e => searchEmpty(g, e, obj))) return -1;
      } }
    // s302 game 5 (Mausoleum Secrets on turn 2: "Search your library for a black card with mana value less than or equal to the number
    // of creature cards in your graveyard" with none there): a spell that only searches our library for a card whose mana value a count
    // bounds, with no card in it that fits now, finds nothing
    if (!d.isPermanent) { const ss = spellEffects(d).filter(e => e && e.op === 'search_library'); if (ss.length && spellEffects(d).every(e => e.op === 'search_library' || e.op === 'shuffle' || e.op === 'reveal') && ss.every(e => countedTutorEmpty(g, e, obj))) return -1; }
    // house C2 / C20 / C72 (Harvest Season with no tapped creature, Crash the Party before attacking, Twinflame with no creature of
    // ours): a spell that only makes or fetches "one for each …" of a count that is zero now, or whose one object is a creature of
    // ours when we control none that fits, does nothing: not cast now
    if (!d.isPermanent && !/\{X\}/i.test(String(d.manaCost || d.mana_cost || '')) && !(d.cost && d.cost.x)) {
      const es = spellEffects(d).filter(e => e && e.op !== 'cost_increase' && e.op !== 'cost_reduction');
      const COUNTED = new Set(['search_library', 'create_token', 'add_mana', 'draw', 'gain_life', 'put_counter']);
      // (online b10, Officious Interrogation: "creatures those players control", a count over the players it targets: not known before them)
      if (es.length && es.every(e => COUNTED.has(e.op) && !(e.target && /^target_/.test(String(e.target.who || ''))) && e.n && (e.n.kind === 'count' || (e.n.kind === 'variable' && /\bthe number of\b/i.test(String(e.n.formula || '')))))) {
        let all0 = true; for (const e of es) { let q = null; try { q = F.quantity(g, e.n, { src: obj }, null); } catch (_) { q = null; } if (q == null || q > 0) { all0 = false; break; } }
        if (all0) return -1;
      }
      // house C53: a fight that kills nothing, alone or as the only mode with anything to do (its other modes each want a
      // permanent of ours that is not there)
      { const noOwn = x => { const f = x && x.target && x.target.object; if (!f || f.controller !== 'you' || f.all || f.zone || !(f.types || []).length || !(x.target.n_targets || x.target.up_to)) return false; try { return !g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && F.matches(g, Object.assign({}, f, { text: null }), o, obj)); } catch (_) { return false; } };
        const dead = o => { const xs = [].concat(o); return xs.length > 0 && ((xs.length === 1 && xs[0] && xs[0].op === 'fight' && !fightKills(g, xs[0], d)) || noOwn(xs[0])); };
        if (es.every(e => e.op === 'fight') && !fightKills(g, es.find(e => e.text) || es[0], d)) return -1;   // (the data may carry one sentence's fight twice: Prey Upon)
        if (es.length === 1 && es[0].op === 'modal' && es[0].modes && (es[0].modes.options || []).length && es[0].modes.options.some(o => { const xs = [].concat(o); return xs.length === 1 && xs[0] && xs[0].op === 'fight'; }) && es[0].modes.options.every(dead)) return -1; }
      // (r1 replay of a307 game 75: Cathartic Pyre cast on turn 2, "3 damage to target creature or planeswalker" with none of an
      // opponent's out and "Discard up to two cards, then draw that many" with no card it would give up): a choose-one spell each of
      // whose modes is a loot with nothing to discard or damage / removal at one permanent no opponent has is not cast
      if (es.length === 1 && es[0].op === 'modal' && es[0].modes && (es[0].modes.choose || 1) === 1 && !(es[0].rd && es[0].rd.cost) && (es[0].modes.options || []).length && g.table) {
        const noFoe = x => { if (!x || !x.target || !x.target.n_targets || x.target.up_to || !x.target.object || x.target.object.controller || x.target.object.all || x.target.object.zone || !(x.target.object.types || []).length) return false;
          if (!(REMOVAL_OPS.has(x.op) || (x.op === 'damage' && !/\b(?:player|opponent|any target)\b/i.test(String(x.text || ''))))) return false;
          const f = Object.assign({}, x.target.object, { controller: null, text: null }); return !g.foreignBf().some(p => { try { return p.zone === 'battlefield' && !p.phasedOut && F.matches(p.home || g, f, p, obj); } catch (_) { return true; } }); };
        const noLoot = xs => xs.length === 2 && xs[0] && xs[0].op === 'discard' && xs[0].target && xs[0].target.up_to && xs[0].target.who === 'you' && xs[1] && xs[1].op === 'draw' && /^that many/i.test(String((xs[1].n || {}).formula || ''))
          && (() => { try { return !(g.pilot.chooseDiscardUpTo(g, +(xs[0].n || {}).value || 1, { src: obj, only: c => c !== obj }) || []).length; } catch (_) { return false; } })();
        if (es[0].modes.options.every(o => { const xs = [].concat(o).filter(Boolean); return xs.length > 0 && (noFoe(xs[0]) || noLoot(xs)); })) return -1;
      }
      const lead = es[0], lf = lead && lead.target && lead.target.object;
      if (lead && lf && lf.controller === 'you' && !lf.all && !lf.zone && (lf.types || []).length && (lead.target.n_targets || lead.target.up_to || lead.op === 'clone')) {
        let any = true; try { any = g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && F.matches(g, Object.assign({}, lf, { text: null }), o, obj)); } catch (_) { any = true; }
        if (!any) return -1;
      }
    }
    if (g.table && (counterEffect(d) || protection(d) || phasesAll(d))) return -1;               // held for an opponent's turn
    if (ex('timing') && g.table) {
      const selfEtb = d.isPermanent ? d.triggers.filter(r => r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self && !(r.a.trigger.subject.types || []).length).flatMap(r => r.a.effects || []) : [];
      // a205 game 2 (Viridian Corrupter, "When this creature enters, destroy target artifact.", cast with only our own Sol Ring out):
      // a required target (603.3d) of its own enters-trigger's destroy / exile that no opponent's permanent can be and one of ours
      // can: it takes our own; not cast now
      if (d.isPermanent && !d.isLand) { const self = d.triggers.filter(r => r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self && !(r.a.trigger.subject.types || []).length && !r.a.trigger.condition && !/\b(?:you may|up to)\b/i.test(String(r.a.text || '')));
        const hit = self.flatMap(r => r.a.effects || []).find(e => e && (e.op === 'destroy' || e.op === 'exile') && !e.condition && e.target && e.target.who === 'any' && e.target.n_targets === 1 && !e.target.up_to && e.target.object && !e.target.object.all && !e.target.object.zone && !e.target.object.controller && !e.target.object.text && (e.target.object.types || []).length);
        if (hit) { const f = hit.target.object; let theirs = true, ours = false;
          try { theirs = g.foreignBf().some(o => o.zone === 'battlefield' && !o.phasedOut && F.matches(o.home || g, f, o, obj) && !(o.home || g).hasKw(o, 'shroud') && !(o.home || g).hasKw(o, 'hexproof'));
            ours = g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && F.matches(g, f, o, obj)) || (d.types && f.types.some(t => d.types.has(t))); } catch (_) { theirs = true; }
          if (!theirs && ours) return -1; } }
      // A flash creature whose enters-effect needs a spell on the stack (Dualcaster Mage, Frilled Mystic) is not a main-phase body until late.
      if (d.keywords.has('flash') && selfEtb.some(e => e.op === 'counter_spell' || e.op === 'copy_spell')) return landsInPlay(g) >= 7 && g.you.hand.length <= 2 ? 3 : -1;
      // (u mix316 g15: Spell Queller, Aven Interrupter, Smirking Spelljacker cast in our own main phase, "has no legal target"): one whose
      // enters-effect exiles or tucks a target spell waits in our own turn while no spell is on the stack (a body at an opponent's end step)
      if (d.keywords.has('flash') && selfEtb.length && selfEtb.every(aimsAtSpell) && g.table.active === g && !(g.table.stack || []).some(x => x.kind === 'spell')) return landsInPlay(g) >= 7 && g.you.hand.length <= 2 ? 3 : -1;
      // (u mix225 g3 / mix222 g44 / mix255 g4: Sigrid, God-Favored's "exile up to one target attacking or blocking creature", Saavik's
      // damage to an attacking or blocking creature, Red Guardian's "destroy target creature an opponent controls that dealt damage this
      // turn", cast in our own main phase with none): a flash creature whose enters-effect does nothing now waits for the moment it does
      // (only in our own turn: at the end of the turn before ours it is still a body, cast as any flash permanent)
      if (d.keywords.has('flash') && selfEtb.length && g.you && g.table.active === g && deadNow(g, selfEtb, { src: obj })) return -1;
      // A fog in our own main phase prevents nothing.
      if (!d.isPermanent && /prevent all combat damage that would be dealt/i.test(d.text || '')) return -1;
      // house C48 (Comeuppance at 6 life in its own main phase) / C69 (Aetherize with no combat): an instant that only prevents
      // damage, or that acts on attacking or blocking creatures, does nothing in our own main phase
      // b13 / mix9 (Second Harvest with no token, Vitalize with nothing to untap, Notorious Throng before any damage): a spell
      // every step of which does nothing on this board (deadNow; live, never the cached profile)
      // (a303 game 14, Call the Coppercoats: its Strive cost line is no step of the spell)
      if (!d.isPermanent && g.you && deadNow(g, spellEffects(d).filter(e => e && e.op !== 'cost_increase' && e.op !== 'cost_reduction'), { src: obj })) return -1;
      if (!d.isPermanent && isInstant(d)) { const es = spellEffects(d);
        if (es.length && es[0].op === 'prevent_damage' && es.slice(1).every(e => e.op === 'prevent_damage' || /prevented this way/i.test(String((e.condition && e.condition.text) || e.text || '')))) return -1;
        if (es.length && es.every(e => e.target && e.target.object && /\b(?:attacking|blocking)\b/i.test(String(e.target.object.text || '') + ' ' + String(e.text || '')))) return -1; }
      // "When this enters, return a creature you control to its owner's hand" with nothing else out only returns itself (Whitemane Lion).
      if (selfEtb.some(e => e.op === 'bounce' && e.target && e.target.object && e.target.object.controller === 'you' && !e.target.up_to && !e.target.object.other && !(e.rd && e.rd.may) && (e.target.object.types || []).every(t => t === 'creature')) && !g.bf.some(o => g.isCreature(o))) return 0;   // (mix412 g23: Kor Skyfisher's "a permanent you control" is no creature-only return)
      // a212 game 1 (Kor Skyfisher cast twice to return itself, beside a tapped Sol Ring and an Oblivion Ring holding a commander): an
      // enters-trigger that must return a permanent of ours, with none it would take ahead of itself (ownBounceFine), is two mana for nothing
      { const be = selfEtb.find(e => e.op === 'bounce' && e.target && e.target.object && e.target.object.controller === 'you' && !e.target.object.all && !e.target.up_to && !(e.rd && e.rd.may) && !e.condition);   // (mix362 g13, Miles O'Brien's "return up to one other target …": a choice, not a cost)
        if (be) { const f = Object.assign({}, be.target.object, { controller: null });
          let ok = true; try { ok = g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && F.matches(g, f, o, obj) && ownBounceFine(g, o, obj)); } catch (_) { ok = true; }
          if (!ok) return 0; } }
    }
    // a330 game 53 (Rain of Filth, "Until end of turn, lands you control gain 'Sacrifice this land: Add {B}.'", cast with an empty hand
    // and no commander to cast): a spell whose only use is mana from our lands later this turn is held with nothing to spend it on
    if (!d.isPermanent && g.you && /^until end of turn, lands you control gain "sacrifice this land: add \{[wubrgc]\}\."$/i.test(String(d.text || '').trim())
      && !g.you.hand.some(o => o !== obj && !o.def.isLand) && !(g.commander && g.commander.zone === 'command')) return -1;
    // A ritual is cast for what its mana buys: something in hand (or the commander) that it brings within reach.
    if (ex('ritual') && !d.isPermanent && g.you && !g._ritual && !castTriggers(g, obj)) {
      // (a503 g4, Konstrari Charm cast on turn 3 for its "Add {C}{C}{C}." with no flier to shoot and no creature to grow, then nothing cast):
      // a modal spell each of whose other modes does nothing now is the ritual its one mana mode is
      const effs = (() => { const es = spellEffects(d); const m = es.length === 1 && es[0] && es[0].op === 'modal' && es[0].modes && Array.isArray(es[0].modes.options) && (es[0].modes.choose || 1) === 1 ? es[0] : null;
        if (!m) return es; const opts = m.modes.options.map(o => [].concat(o).filter(Boolean)), mana = opts.filter(o => o.length && o.every(x => x.op === 'add_mana'));
        if (mana.length !== 1) return es;
        let rest = false; try { rest = opts.filter(o => o !== mana[0]).every(o => deadNow(g, o, { src: obj }) || !g.targetsAvailable(o, obj)); } catch (_) { rest = false; }
        return rest ? mana[0] : es; })();
      // mix148 (Geosurge, "Spend this mana only to cast artifact or creature spells", cast with only an enchantment to buy): a
      // spend-only restriction rides along, and what the mana reaches has to fit it
      const spendOnly = effs.filter(e => e.op === 'restriction' && e.restriction_kind === 'spend_only' && e.target && e.target.object);
      const fitsSpend = o => spendOnly.every(r => { const ob = r.target.object; try { return F.matches(g, (ob.types || []).length ? Object.assign({}, ob, { text: null }) : ob, o, obj) !== false; } catch (_) { return true; } });
      if (effs.some(e => e.op === 'add_mana') && effs.every(e => e.op === 'add_mana' || spendOnly.includes(e))) {
        let made = 0; const cols = new Set();
        for (const e of effs.filter(x => x.op === 'add_mana')) { const n = e.n ? F.quantity(g, e.n, { src: obj }, null) : RM.count(e, d.text); const u = n == null || !Number.isFinite(n) ? null : (n > 0 ? g.manaUnits(obj, e, Math.min(n, 50), d.text) : []); made += u ? u.length : 1; for (const x of u || []) for (const ch of String(x)) cols.add(ch); }
        const avail = g.available(), after = avail - d.mv + made;
        // Its coloured mana has to be the right colour for what it is buying.
        const off = o => ((o.def.cost && o.def.cost.pips) || []).filter(pp => ![...cols].some(ch => String(pp).includes(ch))).length;
        // (tw a214 game 10: Mana Geyser cast at 3 life into an opponent's Liesa, Shroud of Dusk, "Whenever a player casts a spell, they lose
        // 2 life", left at 1 with nothing it could then cast): what the ritual buys must survive its own cast toll and that card's too
        const tollR = g.table && !g.lifeFrozen?.() ? castToll(g, obj) : 0;
        const tollOk = o => !g.table || g.lifeFrozen?.() || tollR + castToll(g, o) < g.you.life;
        // (w301 game 45: Culling the Weak sacrificing Esper Sentinel for Aetherflux Reservoir under an opponent's Lavinia, Azorius Renegade,
        // "can't cast noncreature spells with mana value greater than the number of lands that player controls"): what it buys has to be castable
        const castOk = o => { if (!g.table || o.isCommander) return true; try { return !g.table.cantCast(g, o) && (o.def.mv || 0) <= g.table.mvCap(g, o); } catch (_) { return true; } };
        const reach = o => { const mv = o.def.mv + (o.isCommander ? 2 * g.you.commanderCasts : 0); return mv > avail - d.mv && mv <= after && off(o) <= avail - d.mv && fitsSpend(o) && tollOk(o) && castOk(o); };
        g._ritual = true;
        let wants = false;
        try { wants = g.you.hand.some(o => o !== obj && !o.def.isLand && reach(o) && priority(g, o) > 0) || !!(g.commander && g.commander.zone === 'command' && reach(g.commander));
          // tw a25 (Dark Ritual on one Swamp for Putrid Imp, which the Swamp paid for alone): what it reaches is more than the mana
          // without it casts: a card the lands alone cannot pay for, or more of the wanted cards than they pay for
          if (wants) { const mvOf = o => o.def.mv + (o.isCommander ? 2 * g.you.commanderCasts : 0);
            const W = g.you.hand.filter(o => o !== obj && !o.def.isLand && castOk(o) && priority(g, o) > 0).concat(g.commander && g.commander.zone === 'command' ? [g.commander] : []);
            const fit = cap => { let n = 0, left = cap; for (const v of W.map(mvOf).sort((a, b) => a - b)) { if (v > left) break; left -= v; n++; } return n; };
            wants = W.some(o => reach(o) && mvOf(o) > avail) || fit(after) > fit(avail); } } finally { g._ritual = false; }
        if (made <= d.mv || !wants) return -1;
        // x302 game 31 (Infernal Plunge, "As an additional cost to cast this spell, sacrifice a creature. Add {R}{R}{R}.", cast by
        // sacrificing the Klaw, Master of Sound just cast, for a 2-drop): the creature it costs is worth less than the mana it nets
        // (a token nothing, a card its mana value; a commander never)
        const sacCr = (d.additional || []).find(ac => ac && ac.kind === 'sacrifice' && ac.what && (ac.what.types || []).includes('creature') && !ac.optional);
        if (sacCr) { const worth = o => (o.isToken ? 0 : o.isCommander ? Infinity : (o.def.mv || 0));
          const cheapest = Math.min(Infinity, ...g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && !g.isForeign(o) && g.isCreature(o)).map(worth));
          if (!(made - d.mv > cheapest)) return -1; }
      }
    }
    // A spell that only helps its target, with no creature of our own it could target: held (never a gift to an opponent).
    if (g.table && helpsItsTarget(d) && !g.bf.some(o => (o.home || g) === g && g.isCreature(o) && effects.legalTarget(g, o, { src: obj }))) return -1;
    // (u mix472 g21: Reckless Charge, "Target creature gets +3/+0 and gains haste until end of turn", cast from hand and again from
    // flashback on Quicksilver, Brash Blur, which then stayed home): a sorcery-speed pump of one target creature, on our own turn, is
    // cast only before our combat on a creature of ours that, pumped, would attack (pumpAttacks, as the self-pumps)
    if (g.table && g.table.active === g && !d.isPermanent && !isInstant(d) && !castTriggers(g, obj)) {
      const es = spellEffects(d);
      if (es.length && es.every(e => e && (e.op === 'pump' || e.op === 'grant_keyword') && e.target && e.target.n_targets === 1 && !(e.target.object || {}).all)) {
        if (g.phase !== 'main1') return -1;
        const mine = g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && g.isCreature(o) && !o.tapped && effects.legalTarget(g, o, { src: obj }));
        let any = false; for (const o of mine) { const hs = es.some(e => e.op === 'grant_keyword' && /\bhaste\b/i.test(String(e.keyword || ''))); if ((!o.sick || hs || g.hasKw(o, 'haste')) && pumpAttacks(g, o, es)) { any = true; break; } }
        if (!any) return -1; } }
    // Kalamax copies the first instant each turn only while tapped: instants wait until it has attacked.
    if (g.table && g.phase === 'main1' && d.types.has('instant') && g.bf.some(o => !o.tapped && !o.sick && g.isCreature(o) && o.def.triggers.some(r => /your first instant spell each turn, if [^.]* is tapped/i.test(r.a.text || '')))) return -1;
    // A pump spell with a "copy it for each other creature" host out (Zada): cast it on the host before combat.
    if (g.table && trickOf(d, g) && g.phase === 'main1') {
      const host = g.bf.find(o => /spell that targets only /i.test(o.def.text || '') && g.isCreature(o));
      const others = host ? g.bf.filter(o => o !== host && g.isCreature(o)).length : 0;
      if (others >= 2) return 70 + Math.min(20, others);
    }
    if (g.table && trickOf(d, g) && !castTriggers(g, obj)) return -1;                             // held for combat
    // Removal: only at something worth a card. Cheap instants wait for an attack or an end step unless it cannot wait.
    if (g.table && p.needsOpposingTarget) return enemyTargetValue(g, d) >= (holdRemoval(g, d) ? 9 : 4) * P.removal ? 45 : -1;
    // (mix218 g35, Tobias Andrion holding three Persistent Petitioners with 8 mana after casting one: from hand, the same card cast
    // this turn, not another copy of it; elsewhere, as before, the name: Baron Helmut Zemo's copies go to different cards)
    // (mix256 g19, Far Fortune, End Boss countered and back in the command zone, castable again for 2 with 4 mana idle): a commander
    // recast from the command zone is no loop, its tax grows each time
    if (d.isPermanent && obj.zone !== 'command' && (obj.zone === 'hand' ? (g.you.castLog || []).some(c => c && c.obj === obj) : g.castNames && g.castNames.has(d.name)) && !(obj.zone === 'exile' && obj.castFreeOk)) return -1;      // no cast-bounce-recast loops (T326 day C: not a free cast from exile offered now, Spell Queller's)
    /* tw a68 game 26 (Ephemerate on Entity Tracker, no enters-trigger of its own): the best enters-trigger is judged among the
       permanents the spell can take (Ephemerate: a creature of ours; one not blinked this turn), not anything on the board */
    if (p.blink) {
      const fs = spellEffects(d).filter(e => (e.op === 'exile' || e.op === 'bounce') && e.target && e.target.object && e.target.object.controller === 'you' && !e.target.object.all).map(e => e.target.object);
      const takes = o => o.blinkKey !== g.turnKey && fs.some(f => { try { return F.matches(g, f, o, obj); } catch (_) { return false; } });
      const b = g.bf.reduce((m, o) => (takes(o) ? Math.max(m, etbValue(g, o)) : m), 0);
      return b > 0 ? 40 + Math.min(10, b) : -1;
    }
    // (mix213 g22 follow-up, Braingeyser: "Target player draws X cards"): an X our mana pays past an opponent's library decks that
    // opponent (effects.js chosenPlayer aims it there; Game#castable leaves X uncapped then): a kill
    if (!d.isPermanent && g.table && obj.zone === 'hand' && spellEffects(d).some(e => e && e.op === 'draw' && e.target && e.target.who === 'target_player' && e.n && e.n.kind === 'x')) {
      let x = 0; { const was = g._xCapAsk; g._xCapAsk = true; try { const inf = g.castable(obj, 'hand'); x = inf ? +inf.x || 0 : 0; } catch (_) { x = 0; } finally { g._xCapAsk = was; } }
      if (x > 0 && g.livingOpps().some(o => o.game && !o.game.playerHexproof(g) && o.game.you.library.length < x)) return 60;
    }
    if (p.draws && g.you.library.length <= 10) return -1;        // do not deck yourself
    // a303 game 59 (Dark Deal cast with 46 cards in hand and 29 in the library: "Each player discards all the cards in their hand, then
    // draws that many cards minus one"): a spell whose own draws for us are the library or more decks us
    if (!d.isPermanent && g.you.library.length < 60) {
      let n = 0, gone = null;
      for (const e of spellEffects(d)) { if (!e || e.condition) continue; const who = e.target && e.target.who;
        if (e.op === 'discard' && e.n && e.n.kind === 'count' && e.n.of && e.n.of.zone === 'hand' && (who === 'you' || who === 'each_player')) { gone = g.you.hand.filter(o => o !== obj).length; continue; }
        if (e.op !== 'draw' || (who && who !== 'you' && who !== 'each_player')) continue;
        const m = e.n && e.n.kind === 'variable' && /^that many(?: cards)?( minus one)?$/i.exec(String(e.n.formula || '').trim());
        if (m && gone != null) { n += Math.max(0, gone - (m[1] ? 1 : 0)); continue; }
        let v = 0; try { v = F.quantity(g, e.n, { src: obj }, 0); } catch (_) { v = 0; } n += Number.isFinite(v) ? v : 0; }
      if (n > 0 && n >= g.you.library.length) return -1;
    }
    if (d.isPermanent && d.triggers && d.triggers.length) {
      // A permanent that forces draws every turn (Jin-Gitaxias: seven) only when the library can take a few turns of it.
      const mine = forcedDrawsOf(g, d, null);
      if (mine.turn + mine.hit > 0) {
        const now = forcedDraws(g), creatures = g.bf.filter(o => g.isCreature(o)).length;
        const perTurn = now.turn + mine.turn + (now.hit + mine.hit) * Math.min(creatures + 1, 8);
        if (g.you.library.length < 3 * perTurn + 5) return -1;
      }
    }
    // (mix218 g3, Cormela holding Rakdos Signet and Mizzix's Mastery four turns beside Archmage Emeritus and Rhystic Study, library 7):
    // only the draw triggers this card sets off count (drawTriggersFor), not every one on the board
    if (g.you.library.length <= 14 && g.you.library.length <= 4 + 2 * drawTriggers(g) && drawTriggersFor(g, obj) > 0) return -1;
    {   // stop the engine before it empties the library
      const f = forcedDraws(g);
      const made = f.etb > 0 ? tokensMade(g, d) : 0;
      if ((g.you.library.length <= 30 || made > 0) && wouldDeck(g, forcedDrawsOf(g, d, null).chain + made * f.etb)) return -1;
    }
    if (d.isAura && shutsDown(d)) { if (!g.table) return -1; const t = g.foreignBf().filter(o => g.isCreature(o) && !o.pacified && !g.hasKw(o, 'hexproof') && !g.hasKw(o, 'shroud')); return t.some(o => threat(g, o) >= 5) ? 45 : -1; }
    if (d.isAura && !shutsDown(d) && hurtsHost(d) && g.enchantHosts && !g.enchantHosts(obj).some(o => (o.home || g) !== g)) return -1;   // T293: only our own to hurt
    // mix437 g18 (Ghoulish Impetus held seven turns with no creature of ours, the opponents' out): a goad Aura goes on an opponent's
    // creature (chooseAuraTarget), so having none of our own is no reason to hold it
    // (mix474 g22, Control Magic held from turn 5 with no creature of ours and six of the opponents' out): an Aura that takes control of
    // what it enchants (def.rdSteal) goes on an opponent's creature too; held only when there is none it can enchant
    if (d.isAura && d.rdSteal && wantsHost(d) && !g.bf.some(o => g.isCreature(o)) && g.enchantHosts && !g.enchantHosts(obj).some(o => (o.home || g) !== g)) return -1;
    if (d.isAura && wantsHost(d) && !d.goadsHost && !d.rdSteal && !g.bf.some(o => g.isCreature(o))) return -1;
    // (a211 g20: Strong Back, "Enchanted creature gets +2/+2 for each Aura and Equipment attached to it", went on an opponent's Child
    // of Alara: our only creature was shrouded by Lightning Greaves) an Aura that only pumps its host, with no host of ours to enchant
    if (d.isAura && wantsHost(d) && !shutsDown(d) && !hurtsHost(d) && !d.rdSteal && !d.goadsHost && g.enchantHosts && RKWp.enchantOf(d)
      && /\benchanted (?:creature|permanent) (?:gets \+|has |gains )/i.test(String(d.text || '')) && !g.enchantHosts(obj).some(o => (o.home || g) === g)) return -1;
    if (d.isAura && (RKWp.enchantOf(d) || {}).card && !g.enchantHosts(obj).length) return -1;      // Animate Dead with nothing to raise (any graveyard)
    // (u mix308 g19: Necromancy with no creature card in any graveyard): a noncreature permanent that is only its enters-effect (no
    // activated or mana ability, no trigger but that and its leaving, no static beyond its own casting) with that effect dead now
    if (d.isPermanent && !d.isAura && !d.types.has('creature') && !d.types.has('land') && g.you && !(d.activated || []).length && !(d.manaAbilities || []).length && (d.triggers || []).length
      && d.triggers.every(r => r.a.trigger && (r.a.trigger.event === 'etb' || r.a.trigger.event === 'ltb') && r.a.trigger.subject && r.a.trigger.subject.or_self)
      && (d.statics || []).every(r => (r.a.effects || []).every(e => e && ((e.op === 'grant_keyword' && e.target && e.target.object && e.target.object.or_self) || e.op === 'branch')))) {
      // (its own type change and its attaching ride on what the effect brings back)
      const es = d.triggers.filter(r => r.a.trigger.event === 'etb').flatMap(r => r.a.effects || []).filter(e => e && !((e.op === 'change_type' || e.op === 'attach') && e.target && e.target.object && e.target.object.or_self));
      if (es.length && deadNow(g, es, { src: obj })) return -1;
    }
    if (d.enchantLand && !landAuraHosts(g, d).length) return -1;     // Utopia Sprawl with no Forest
    let s;
    // A commander already taxed {4} or more is no longer the automatic best play: a strong card from hand at its real price can beat it.
    // …and one that now costs eight or more is a whole turn: it gives way to two real cards from hand.
    // mix255 g5 (Pashalik Mons, fourth recast for 10 with 11 mana and nothing else to cast; Gisa and Geralf for 12 with 12): the tax only
    // makes the commander give way, it is still cast with mana nothing else wants (never below 1)
    if (obj.isCommander) s = Math.max(1, P.commander - (ex('tax') && g.you && obj.zone === 'command' ? Math.max(0, g.you.commanderCasts - 1) * 15 : 0)
      - (ex('tax2') && g.you && obj.zone === 'command' && g.you.commanderCasts > 0 ? Math.max(0, d.mv + 2 * g.you.commanderCasts - 7) * 20 : 0));   // taxed only: a nine-mana commander's first cast is not held back
    else if (p.ramp && d.isPermanent) s = (g.turn <= 6 || landsInPlay(g) < 6) ? 90 - d.mv + P.ramp : 30;
    else if (p.ramp) s = (g.turn <= 6 || landsInPlay(g) < 6) ? 85 - d.mv + P.ramp : 25;
    else if (d.isPermanent) {
      if (p.value <= 0) s = 2;                                   // stax / hate pieces: only with mana to burn
      else s = 50 + (p.engine ? 15 : 0) + Math.min(d.mv, 8) + Math.min(10, p.value);
    } else if (p.value > 0) s = 40 + Math.min(d.mv, 8) + Math.min(10, p.value);
    else s = fire && p.needsOpposingTarget && castTriggers(g, obj) ? 5 : -1;   // interaction: dead in a goldfish
    // A piece of one of the deck's combos: more the closer the combo is, most when it completes it.
    const cb = comboBonus(g, d.name);
    if (cb && s !== -1) s = Math.max(s, 20) + cb; else if (cb >= 60) s = 20 + cb;
    const links = opt.planLinks && opt.planLinks.get(d.name);
    if (s > 0 && links) { if (links.has('amplifier')) s += 10; if (links.has('converter')) s += 8; if (links.has('fuel')) s += 4; if (links.has('critical')) s += 6; }
    return s;
  }
  // mix159 g22 (Syr Konrad's own "{1}{B}: Each player mills a card" activated at 1 life beside an opponent's Syr Konrad, the Grim,
  // "Whenever … a creature card is put into a graveyard from anywhere other than the battlefield, … deals 1 damage to each opponent"):
  // the life opponents' triggers take from us for a card put into any graveyard (at worst, the card fits)
  function gyAnyToll(g) {
    if (!g.table) return 0;
    let n = 0;
    for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || !/^(?:mill|put_into_graveyard|card_to_graveyard)$/.test(t.event || '') || t.condition || t.once_each_turn || (t.subject || {}).controller !== 'any') continue;
          for (const x of r.a.effects || []) if (x && (x.op === 'damage' || x.op === 'lose_life') && !x.condition && x.n && x.n.kind === 'fixed' && x.target && /^(?:each_opponent|each_player)$/.test(String(x.target.who || ''))) n += +x.n.value || 0; } } }
    return n;
  }
  /** house C27: the life an opponent's permanent takes from us for each card put into our graveyard ("whenever a card is put into
   *  an opponent's graveyard from anywhere, … that player loses 2 life", Bloodchief Ascension, once its condition holds). */
  function gyToll(g) {
    if (!g.table) return 0;
    let n = 0;
    for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      for (const o of h.bf) for (const r of o.def.triggers || []) {
        const t = r.a && r.a.trigger; if (!t || !/^(?:mill|put_into_graveyard|card_to_graveyard)$/.test(t.event || '') || ((t.subject || {}).controller !== 'opp')) continue;
        const loss = (r.a.effects || []).find(x => x && (x.op === 'drain' || x.op === 'lose_life') && x.n && x.n.kind === 'fixed');
        if (!loss) continue;
        let ok = true; try { ok = !t.condition || F.condition(h, t.condition, { src: o }) !== false; } catch (_) { ok = true; }
        if (ok) n += +loss.n.value || 0;
      } }
    return n;
  }
  const enCreature = d => { const en = RKWp.enchantOf(d); return !!(en && en.alts && en.alts.some(a => a.type === 'creature')); };
  const shutsDown = d => d.isAura && enCreature(d) && (/enchanted creature [^.]*?(can'?t attack(?! you\b)|can'?t block|loses all (other )?abilities|doesn'?t untap)/i.test(d.text || '') || /enchanted permanent is a colou?rless land [^.]*loses all other card types and abilities/i.test(d.text || ''));   // not the Vows: "can't attack you"
  /**
   * T293: an Aura that hurts what it enchants beyond shutsDown: a net -N/-N ("Enchanted creature gets -3/-3", Mire's Grasp), "tap
   * enchanted creature" (Burden of Guilt), "Enchanted permanent can't attack or block" / "its activated abilities can't be
   * activated" (Faith's Fetters, Bound in Gold), "Enchanted permanent is a colorless Forest land" (Song of the Dryads). Never one
   * whose enchant line is "you control" (enchantHosts keeps those) or that steals what it enchants. The AI aims it at another
   * player's permanent; with none, it is not cast.
   */
  const hurtsHost = d => {
    if (!d.isAura || shutsDown(d) || d.rdSteal) return !!(d.isAura && shutsDown(d));
    // (mix476 g13, Animate Dead held at five mana over Gray Merchant and Mikaeus in our graveyard: its "enchanted creature gets -1/-0"
    // read as harm, so it waited for an opponent's creature card): an Aura that enchants a creature card in a graveyard returns it
    if ((RKWp.enchantOf(d) || {}).card) return false;
    const tx = String(d.text || '').replace(/\([^)]*\)/g, '');
    if (/^enchant [^\n]*\byou control\b/im.test(tx) || /\byou control enchanted\b/i.test(tx)) return false;
    const pt = /\benchanted (?:creature|permanent) gets ([+-]\d+)\/([+-]?\d+)(?! for each)/i.exec(tx);
    // (mix33 Boon of Emrakul, "Enchanted creature gets +3/-3", put on our own 1/1: a toughness loss no smaller than the power gained is removal)
    if (pt && (+pt[1] + +pt[2] < 0 || (+pt[2] < 0 && +pt[1] + +pt[2] <= 0)) && !/\benchanted (?:creature|permanent) (?:gets [^.]*?\+\d|has|gains) /i.test(tx.replace(pt[0], ''))) return true;
    return /\btap enchanted (?:creature|permanent)\b/i.test(tx)
      || /\benchanted (?:creature|permanent|artifact)[^.]*?(?:can'?t attack(?! you\b)|can'?t block|activated abilities can'?t be activated|doesn'?t untap)/i.test(tx)
      || /\benchanted (?:creature|permanent) is a colou?rless [a-z]+ land\b/i.test(tx)
      // (house C22: Minimus Containment, "Enchanted permanent is a Treasure artifact with '{T}, Sacrifice …' and it loses all other
      // abilities", was put on its own Burnished Hart; Kenrith's Transformation, "loses all abilities and is a green Elk")
      || /\benchanted (?:creature|permanent)\b[^.]*?\bloses all (?:other )?abilities\b/i.test(tx)
      || /\benchanted (?:creature|permanent) is an? (?:treasure|food|clue) artifact\b/i.test(tx)
      // (online decks 24 Dec: Brago put Reality Acid, "When Reality Acid leaves the battlefield, enchanted permanent's controller
      // sacrifices it", on its own Skycloud Expanse): an Aura that destroys, exiles or sacrifices its host, or makes its
      // controller lose life
      // (a202 game 25: Flickerform, "Exile enchanted creature … At the beginning of the next end step, return that card to the
      // battlefield", went on an opponent's Trinket Mage and gave them its enters-trigger again and again): an exile that returns
      // the card is a blink of ours, not removal
      || (/\b(?:destroy|exile|sacrifice) enchanted (?:creature|permanent|land|artifact|enchantment|planeswalker)\b/i.test(tx) && !/\bexile enchanted [^.]*\.[^.]*\breturn (?:that card|it|them) to the battlefield\b/i.test(tx))
      || /\benchanted (?:creature|permanent|land|artifact|enchantment|planeswalker)'s controller (?:sacrifices (?:it|that)|loses \d+ life)\b/i.test(tx);
  };
  const landAuraHosts = (g, d) => g.bf.filter(o => g.isLandObj(o) && (d.enchantLand === 'land' || (d.enchantLand === 'basic land' ? o.def.supertypes.has('basic') : o.def.subLc.includes(d.enchantLand))) && !g.hasKw(o, 'shroud'));
  /**
   * The creature a bestowed Aura goes on: one of ours (the commander, else the one with the most power, evasion first); an
   * Aura that takes control of what it enchants ("You control enchanted creature": def.rdSteal, Hypnotic Siren) goes on an
   * opponent's creature instead.
   */
  // b20 (Trickster's Elk bestowed: "Enchanted creature loses all abilities and is a green Elk creature with base power and toughness
  // 3/3"): a bestow Aura that shuts its creature down or hurts it goes on a creature of theirs, as a stealing one does
  const bestowWanted = (g, aura) => { const foe = !!aura.def.rdSteal || shutsDown(aura.def) || hurtsHost(aura.def); return g.bestowHosts(aura).filter(o => ((o.home || g) === g) === !foe); };
  const bestowPick = (g, aura) => { const v = o => { const h = o.home || g; return (o.isCommander ? 50 : 0) + (h.hasKw(o, 'flying') || h.hasKw(o, 'trample') ? 2 : 0) + h.chars(o).power; }; return bestowWanted(g, aura).sort((a, b) => v(b) - v(a))[0] || null; };
  const wantsHost = d => enCreature(d) && !d.roles.has('spot_removal') && !d.roles.has('stax');

  // How much we want to keep / fetch a card (hand management, tutors, scry).
  // The n cards we would discard (not `except`) are all worth little: madness to cast, lands we don't need.
  function cheapDiscard(g, except, n) {
    const hand = g.you.hand.filter(o => o !== except);
    if (hand.length < n) return false;
    return hand.map(o => keepValue(g, o)).sort((a, b) => a - b).slice(0, n).every(v => v <= 5);
  }
  /**
   * house33 (Glacial Dragonhunt: "you may discard a card. When you discard a nonland card this way, … deals 3 damage to target
   * creature"): the discard is the price of the reflexive damage: the card of that kind it can best spare, when the damage kills an
   * opposing creature it may target; else null.
   */
  /** house33 (Devour in Shadow): "You lose life equal to that creature's toughness" after its target: the stat counted, else null. */
  // (a815 g47, Queen's Bay Paladin's "return up to one target Vampire card from your graveyard … You lose life equal to its mana
  // value" at 1 life on Voldaren Epicure): a trigger's loss too
  function selfLossStat(d) {
    for (const r of [].concat(d.statics || [], d.activated || [], d.triggers || [])) for (const e of (r && r.a && r.a.effects) || [])
      if (e && e.op === 'lose_life' && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'variable') { const m = /^(?:equal to )?(?:that creature'?s|that card'?s|that permanent'?s|its) (power|toughness|mana value)$/i.exec(String(e.n.formula || '').trim()); if (m) return m[1].toLowerCase(); }
    return null;
  }
  /** mix137 (Swords to Plowshares at 6 life on an 11-power creature whose controller had Vito, Thorn of the Dusk Rose): "Its controller
   *  gains life equal to its power" after the spell's target: the stat given, else null. */
  function giftStat(d) {
    for (const r of [].concat(d.statics || [], d.activated || [])) for (const e of (r && r.a && r.a.effects) || [])
      if (e && e.op === 'gain_life' && e.target && e.target.who === 'controller' && e.n && e.n.kind === 'variable') { const m = /^(?:equal to )?its (power|toughness|mana value)$/i.exec(String(e.n.formula || '').trim()); if (m) return m[1].toLowerCase(); }
    return null;
  }
  /** "Whenever you gain life, target opponent / each opponent loses that much life" (Vito, Sanguine Bond) on player h's side. */
  const drainsBack = h => !!(h && h.bf && h.bf.some(x => !x.phasedOut && (x.def.triggers || []).some(q => { const t = q && q.a && q.a.trigger; return t && t.event === 'lifegain' && t.controller_scope === 'you' && !t.condition
    && (q.a.effects || []).some(y => y && y.op === 'lose_life' && y.target && /opponent/.test(String(y.target.who || '')) && y.n && /^that much$/i.test(String(y.n.formula || '').trim())); })));
  const giftKills = (g, o, k) => !!(k && o && o.def && o.home && o.home !== g && drainsBack(o.home) && statOf(o, k) >= g.you.life && !lossMoot(g));
  /** a202 g2 (Feed the Swarm cast free at 6 life on a mana value 4 Valgavoth with "Ward—Pay 2 life"): the life g must pay for targeting o
   *  (each ward instance whose every alternative asks life: its least), counted with a self-loss of the target's stat. */
  function wardLife(g, o) {
    if (!o || !o.def || o.kind || !o.home || o.home === g || o.zone !== 'battlefield') return 0;
    let n = 0; try { for (const w of WARD.instances(o.home, o)) { const alts = w.cost && w.cost.alts ? w.cost.alts.map(a => WARD.concrete(o.home, o, a)).filter(Boolean) : [];
      if (alts.length && alts.every(a => a.some(p => p.kind === 'life'))) n += Math.min(...alts.map(a => a.filter(p => p.kind === 'life').reduce((t, p) => t + (p.n || 0), 0))); } } catch (_) { return 0; }
    return n;
  }
  function statOf(o, k) { const h = o.home || o.game || null; if (k === 'mana value') return o.def.mv || 0; const c = h && h.chars ? h.chars(o) : null; return c ? c[k] : (k === 'power' ? o.def.basePower : o.def.baseToughness) || 0; }
  function discardWayPick(g, src, only) {
    // (Narset of the Ancient Way's −2: "… deals damage equal to that card's mana value to target creature or planeswalker": the damage
    // is the discarded card's own)
    const rw = /\bwhen you discard an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card this way, [^.]*?\bdeals? (?:(\d+) damage|damage equal to that card'?s mana value) to target (creature or planeswalker|creature)\b/i.exec(String((src && src.def && src.def.text) || ''));
    if (!rw || !g.table) return null;
    const fits = o => { if (!rw[2]) return true; const has = o.def.types.has(rw[2]); return rw[1] ? !has : has; };
    const pw = /planeswalker/i.test(rw[4]), dmgOf = o => (rw[3] ? +rw[3] : (o.def.mv || 0));
    const victims = g.opps.filter(q => !q.dead).flatMap(q => q.game.bf.filter(c => !c.phasedOut && effects.legalTarget(g, c, { src }) && ((q.game.isCreature(c) && !q.game.hasKw(c, 'indestructible')) || (pw && c.def.types.has('planeswalker')))).map(c => ({ c, h: q.game })));
    const kills = n => n > 0 && victims.some(({ c, h }) => (h.isCreature(c) ? h.chars(c).toughness - (c.damage || 0) : ((c.counters || {}).loyalty || 0)) <= n);
    return g.you.hand.filter(o => o !== src && (!only || only(o)) && fits(o) && keepValue(g, o) < 60 && kills(dmgOf(o))).sort((a, b) => keepValue(g, a) - keepValue(g, b))[0] || null;
  }
  function keepValue(g, obj) {
    const d = obj.def;
    if (comboPlan(g) && obj.zone === 'hand' && comboWanted(g, d)) return 0;
    // Madness: discarding it is casting it, cheaper — when the mana is there.
    if (ex('madness') && obj.zone === 'hand' && d.alternative.some(a => a.name === 'madness') && g.castable(obj, 'madness')) return 0;
    const lands = landsInPlay(g), handLands = g.you.hand.filter(o => o.def.isLand && o !== obj).length;
    if (d.isLand) return lands + handLands < 5 ? 70 : lands + handLands < 8 ? 20 : 3;
    if (held(g, obj)) return 35;                                // a response: worth keeping though never cast in a main phase
    const pr = priority(g, obj);
    if (pr <= 0) return 1;
    if (obj.zone === 'battlefield') return pr;                  // T160: a permanent already in play is not waiting on mana (Single Combat kept Hill Giant over Serra Angel)
    return pr - Math.max(0, d.mv - (lands + 2)) * 6;            // cards we cannot cast soon are worth less
  }

  /** The colours a land (or mana permanent) can make. */
  function landColours(o) {
    const d = o.def, raw = d.intrinsicMana.concat(d.manaAbilities.map(r => JSON.stringify(r.a.effects || []))).join(' ');
    // A land with no mana ability of its own that searches for one (fetch lands, Evolving Wilds) finds what is needed.
    if (d.isLand && !d.intrinsicMana.length && !d.manaAbilities.length) return /search your library/i.test(d.text || '') ? new Set('WUBRG') : new Set();
    if (/any|chosen|commander/i.test(raw)) return new Set('WUBRG');
    return new Set((raw.match(/\b[WUBRG]\b|"mana":"[WUBRGC{}]+"/g) || []).join('').replace(/[^WUBRG]/g, ''));
  }
  /**
   * A land searched for (Elven Passage, a fetch land, Cultivate): how many cards we want to cast (and the commander) it would
   * newly give a colour to, counting the sources in play and the lands already in hand as had. Judged on Thranduil: Elven
   * Passage fetched a Swamp with two Swamps in hand and three green cards waiting, and the game never saw green.
   */
  function colourFixes(g) {
    const have = new Set();
    for (const o of g.bf) if (o.def.isLand || o.def.manaAbilities.length) for (const c of landColours(o)) have.add(c);
    for (const o of g.you.hand) if (o.def.isLand) for (const c of landColours(o)) have.add(c);
    const wanted = g.you.hand.filter(o => !o.def.isLand && o.def.cost && priority(g, o) > 0).map(o => o.def.cost);
    if (g.commander && g.commander.zone === 'command' && g.commander.def.cost) wanted.push(g.commander.def.cost);
    const payable = (cost, cols) => (cost.pips || []).every(p => p === 'C' || /[^WUBRG]/.test(p) || [...p].some(c => cols.has(c)));
    return o => { const cols = new Set([...have, ...landColours(o)]); let n = 0; for (const w of wanted) if (payable(w, cols) && !payable(w, have)) n++; return n; };
  }
  // mix201/046 (Phage the Untouchable at -22 life under its own Platinum Angel: no land played, no spell cast for eight turns, every
  // "this toll would kill us" check read life <= 0 as dead): a player whose life can't change, or who can't lose for life reaching 0,
  // is not killed by a life toll; at 0 or less life with that protection, nothing more is lost by paying more life
  function lifeSafe(g) { if (g.lifeFrozen?.()) return true; if (g.you.life > 0) return false; try { return !!(g.table && g.table.cantLose && g.table.cantLose(g, 'life total reached 0')); } catch (_) { return false; } }
  function playLand(g) {
    // t326 (Damping Engine, Game#mostPermsSac): bound by it with a land to play or an artifact, creature or enchantment spell it can
    // pay for: give up its least valuable permanent first (one more permanent than every other player, a land is worth it)
    if (g.mostPermsLocks && g.mostPermsLocks().length && !g.isHuman) {
      const mana = g.bf.filter(o => o.def.isLand && !o.tapped).length + (g.you.pool || []).length;
      const wants = (g.you.landsPlayed === 0 && g.you.hand.some(o => o.def.isLand)) || g.you.hand.some(o => !o.def.isLand && ['artifact', 'creature', 'enchantment'].some(t => o.def.types.has(t)) && (o.def.mv || 0) <= mana - 1);
      if (wants) g.mostPermsSac();
    }
    if (g.you.landsPlayed >= g.landPlays()) return false;
    if (g.you.library.length <= 30 && landsInPlay(g) >= 4 && wouldDeck(g, 0)) return false;   // a landfall engine would draw the library out
    { const lt = landToll(g); if (!g.isHuman && lt > 0 && lt >= g.you.life && !lifeSafe(g) && !lossMoot(g)) return false; }   // (mix180 g17: Zo-Zu the Punisher at 2 life)
    const rules = g.rules();
    if (g.syncExiledWith) g.syncExiledWith();
    let lands = (g.handPlayBanWhy && g.handPlayBanWhy() ? [] : g.you.hand).filter(o => o.def.isLand)   // (T326: Experimental Frenzy)
      .concat(g.you.exile.filter(o => o.def.isLand && g.exilePlayable(o)))
      .filter(o => !(g.landNameBanWhy && g.landNameBanWhy(o)))   // (t326: Cornered Market)
      .filter(o => !(g.landBanWhy && g.landBanWhy(o)));   // (c5c34c Conjurer's Ban: a banned name)
    // Lands from the top of the library or the graveyard cost no card from hand: take those first.
    const top = g.you.library[0];
    if (top && g.topLand() === top) lands = [top];
    else if (g.gyLands().length) lands = g.gyLands();
    { const ol = g.oppPlayCards ? g.oppPlayCards().filter(o => o.def.isLand) : []; if (ol.length) lands = ol; }   // trip3 (Xanathar, Sen Triplets): another player's land costs no card of ours
    // a303 game 44 (Lotus Vale played with one untapped land, then again from the graveyard under Icetill Explorer): a land whose
    // "If this land would enter, sacrifice two untapped lands instead" can't be paid now only goes to the graveyard (Game#move enterSac)
    lands = lands.filter(o => { const es = o.def.rdReps && o.def.rdReps.enterSac; if (!es) return true;
      return g.bf.filter(x => x !== o && x.zone === 'battlefield' && g.isLandObj(x) && (!es.untapped || !x.tapped) && (!es.sub || F.hasSub(g, x, es.sub)) && !g.sacProtected(x)).length >= es.n; });
    if (!lands.length) {
      // A modal double-faced card with a land on the back: play it as a land when short on lands.
      const backs = (g.handPlayBanWhy && g.handPlayBanWhy() ? [] : g.you.hand).filter(o => o.def.backDef && o.def.backDef.isLand && o.def.layout === 'modal_dfc');      // a transforming card's land back is never played from hand
      if (!backs.length) return false;
      backs.sort((a, b) => priority(g, a) - priority(g, b));
      // (mix416 g14, Witch Enchanter held thirteen turns at twelve lands, its land back never played: the Slivers ahead of it took the
      // mana each turn): the front is kept only while it is among what this turn's mana would cast, the spells ahead of it not filling it
      if (landsInPlay(g) >= 6) { const pb = priority(g, backs[0]);
        if (pb > 0) { const ahead = g.you.hand.filter(o => o !== backs[0] && !o.def.isLand && o.def.cost && priority(g, o) >= pb);
          if (ahead.reduce((n, o) => n + (+o.def.mv || 0), 0) < g.available()) return false; } }
      g.playLand(backs[0], { back: true });
      return true;
    }
    // Which land? The one that lets us cast the best card this turn; failing that, the one that fixes the
    // colours the hand is short of; a tapped land on a turn with nothing to cast, an untapped one otherwise.
    const avail = g.available();
    const tapped0 = o => (RS.rdr(o.def).entersTapped || []).some(f => f.kind !== 'pay_life' && f.kind !== 'reveal')
      || /onto the battlefield tapped|enters tapped\.?$/i.test(o.def.isLand && !o.def.manaAbilities.length && !o.def.intrinsicMana.length ? (o.def.text || '') : '');
    // Ask the rules whether it would enter tapped right now (a check land with its land out, a Temple, a tri-land).
    const tapped = o => (ex('land') && o.def.isLand ? g._entersTapped(o, true) : tapped0(o));
    const colourSet = landColours;
    const wanted = g.you.hand.filter(o => !o.def.isLand && priority(g, o) > 0).map(o => ({ cost: o.def.cost, pr: priority(g, o) }));
    if (g.commander && g.commander.zone === 'command') wanted.push({ cost: Object.assign({}, g.commander.def.cost, { mv: g.commander.def.mv + 2 * g.you.commanderCasts }), pr: P.commander });
    // (mix318 g16, Massimo, the Magician {U}{R}{W} with two Islands and Clifftop Retreat out: an Island played over the Mountain, as
    // the colours were all "had"): the coloured pips are matched to distinct mana units, one each, not to a set of colours
    const haveUnits = [], haveObjs = [], seen = new Set(); { let src = []; try { src = g.sources(); } catch (_) { src = []; }
      for (const s of src) { if (!s.obj || (s.obj.home || g) !== g || !g.bf.includes(s.obj)) continue; seen.add(s.obj); for (const u of s.units || []) { haveUnits.push(String(u).replace(/[^WUBRG]/g, '')); haveObjs.push(s.obj); } }
      for (const o of g.bf) if ((o.def.isLand || o.def.manaAbilities.length) && !seen.has(o)) { haveUnits.push([...colourSet(o)].join('')); haveObjs.push(o); } }
    const payable = (cost, units) => {
      const need = (cost.pips || []).filter(p => !(p === 'C' || /[^WUBRG]/.test(p)));
      if (!need.length) return true;
      const us = units.filter(u => u), owner = new Array(us.length).fill(-1);
      const fits = (p, u) => [...p].some(c => u.includes(c));
      const aug = (i, seen) => { for (let j = 0; j < us.length; j++) { if (seen[j] || !fits(need[i], us[j])) continue; seen[j] = true; if (owner[j] < 0 || aug(owner[j], seen)) { owner[j] = i; return true; } } return false; };
      for (let i = 0; i < need.length; i++) if (!aug(i, new Array(us.length).fill(false))) return false;
      return true;
    };
    // (mix305 g16, Cabal Coffers played over a Swamp with one Swamp out and a two-drop in hand): a land whose every mana ability
    // needs more mana put in than we have adds nothing this turn, as a tapped land; and (mix319 g1, Coffers on the first turn, one mana
    // on the second) nothing next turn either: it waits behind the other lands
    const fedOnly = o => { const d = o.def; if (!d.isLand || d.intrinsicMana.length || !d.manaAbilities.length) return false;
      // (mix409 g22, Temple of the False God, "{T}: Add {C}{C}. Activate only if you control five or more lands", played as the second
      // land over Rogue's Passage): a mana ability whose data asks for more lands than we will have with it out gives nothing yet
      const short = r => { const m = /^lands_controlled>=(\d+)$/.exec(String((((r.a && r.a.effects) || [])[0] || {}).condition ? (r.a.effects[0].condition.metric || '') : '').replace(/\s+/g, '')); return !!m && landsInPlay(g) + 1 < +m[1]; };
      if (d.manaAbilities.every(short)) return true;
      const ins = d.manaAbilities.map(r => parseCostMv(((r.a && r.a.cost) || {}).mana)); if (!ins.every(k => k > 0)) return false;
      if (Math.min(...ins) > avail) return true;
      // (mix409 g22, Cabal Coffers, "{2}, {T}: Add {B} for each Swamp you control", played over a Swamp with one Swamp and Bojuka Bog
      // out, Black Market Connections in hand): one that makes no more than it takes adds nothing either
      const outs = d.manaAbilities.map(r => { const e = ((r.a && r.a.effects) || []).find(x => x && x.op === 'add_mana'); if (!e || !e.n || e.n.kind === 'fixed') return null;
        let k = null; try { k = F.quantity(g, e.n, { src: o }, null); } catch (_) { k = null; } if (typeof k !== 'number') return null;
        return k * Math.max(1, (String(e.mana || '').match(/[WUBRGC]/g) || []).length); });
      return outs.every((k, i) => k != null && k <= ins[i]); };
    // (mix358 g12, Tainted Field played over a Swamp with no Swamp out: its "{T}: Add {W} or {B}. Activate only if you control a
    // Swamp" counted as both colours): a land's mana ability that asks for a land type we don't control gives nothing now
    const condOk = r => { const m = /\bactivate only if you control an? ([a-z]+)\b/i.exec(String((r.a && r.a.text) || '')); if (!m) return true;
      try { return g.bf.some(x => x.zone === 'battlefield' && (x.home || g) === g && F.hasSub(g, x, m[1][0].toUpperCase() + m[1].slice(1).toLowerCase())); } catch (_) { return true; } };
    // (mix555 g11, Three Tree City, "{2}, {T}: Choose a color. Add an amount of mana of that color equal to the number of creatures you
    // control of the chosen type", played over a Forest with no creature at all and three green spells in hand: read as every colour):
    // a mana ability whose counted amount is nothing now gives no colour now
    const live = (r, o) => { const e = ((r.a && r.a.effects) || []).find(x => x && x.op === 'add_mana'); if (!e || !e.n || e.n.kind === 'fixed') return true;
      let k = null; try { k = F.quantity(g, e.n, { src: o }, null); } catch (_) { k = null; } return typeof k !== 'number' || k > 0; };
    const candColours = o => { const d = o.def; if (!d.manaAbilities.some(r => !condOk(r) || !live(r, o))) return colourSet(o);
      const raw = d.intrinsicMana.concat(d.manaAbilities.filter(r => condOk(r) && live(r, o)).map(r => JSON.stringify(r.a.effects || []))).join(' ');
      if (/any|chosen|commander/i.test(raw)) return new Set('WUBRG');
      return new Set((raw.match(/\b[WUBRG]\b|"mana":"[WUBRGC{}]+"/g) || []).join('').replace(/[^WUBRG]/g, '')); };
    // (mix306 g10, Caves of Koilos played over a Swamp with Tainted Field out and no Swamp: one mana, where the Swamp made two and paid
    // the two-drop): an untapped land of ours whose every mana ability asks for a land type we don't control, the candidate having it,
    // adds its mana this turn too
    // (Tainted Field's "{T}: Add {C}" beside it: the same unit, its colours added; a land with no other mana ability: one more unit)
    const enabled = o => g.bf.filter(x => x !== o && x.zone === 'battlefield' && (x.home || g) === g && x.def.isLand && !x.tapped && !x.def.intrinsicMana.length
      && x.def.manaAbilities.some(r => !condOk(r) && (m => !!m && (o.def.subLc || []).includes(m[1].toLowerCase()))(/\bactivate only if you control an? ([a-z]+)\b/i.exec(String((r.a && r.a.text) || '')))));
    const landScore = o => {
      const on = enabled(o), solo = on.filter(x => !seen.has(x)), up = tapped(o) || fedOnly(o) ? 0 : 1, more = avail + solo.length;
      const cols = haveUnits.map((u, i) => on.includes(haveObjs[i]) ? u + [...colourSet(haveObjs[i])].join('') : u).concat([[...candColours(o)].join('')]);
      let now = 0, fixes = 0;
      for (const w of wanted) {
        const ok = payable(w.cost, cols);
        if (ok && !payable(w.cost, haveUnits)) fixes++;
        if (up && ok && w.cost.mv <= more + 1 && (w.cost.mv === more + 1 || w.cost.mv > avail + 1 || !payable(w.cost, haveUnits))) now = Math.max(now, w.pr);
      }
      return { now, fixes, up, n: candColours(o).size };
    };
    // A bounce land with no other land out only returns itself: play something else first.
    // (mix404 g24, Lotus Field, "When this land enters, sacrifice two lands", held six turns at two Islands with no other land): with as
    // many other lands as it takes, it eats those, not itself: two lands' mana become its three
    if (landsInPlay(g) < 3) { const eats = o => { const m = /when this land enters, sacrifice (two|three) lands/i.exec(o.def.text || ''); return m && landsInPlay(g) < (m[1].toLowerCase() === 'two' ? 2 : 3); };
      const rest = lands.filter(o => !eats(o)); if (rest.length) { const plain = rest.filter(o => !/when this land enters, sacrifice (two|three) lands/i.test(o.def.text || '')); lands = plain.length ? plain : rest; } else if (lands.every(o => o.zone === 'hand')) return false; }
    if (landsInPlay(g) === 0) { const rest = lands.filter(o => !/return a land you control to its owner'?s hand/i.test(o.def.text || '')); if (rest.length) lands = rest; else if (lands.every(o => o.zone === 'hand')) return false; }
    const scored = new Map(lands.map(o => [o, ex('land') ? landScore(o) : { now: 0, fixes: 0, up: tapped(o) ? 0 : 1, n: colourSet(o).size }]));
    const anyNow = [...scored.values()].some(v => v.now > 0);
    const idle = !anyNow && !wanted.some(w => w.cost.mv <= avail && payable(w.cost, haveUnits));
    lands.sort((a, b) => {
      const x = scored.get(a), y = scored.get(b);
      return (y.now - x.now) || (fedOnly(a) - fedOnly(b)) || (idle ? x.up - y.up : y.up - x.up) || (y.fixes - x.fixes) || (y.n - x.n);
    });
    // Paying life for an untapped shock land is only worth it with something to spend the mana on.
    g.payForUntapped = !idle;
    g.playLand(lands[0]);
    g.payForUntapped = undefined;
    return true;
  }

  /**
   * Reading open mana (P.wary): how likely a spell of ours is countered now, 0–1. Each opponent with a card in hand and
   * untapped blue: the common counterspells cost 1U or UU (Arcane Denial, Counterspell, Negate), a few U (Swan Song); more
   * when they have countered a spell this game (Game#countersCast). What can be seen: their untapped sources and hand size.
   */
  function counterRisk(g) {
    if (!g.table) return 0;
    let r = 0;
    for (const p of g.livingOpps()) {
      const x = p.game; if (!x.you.hand.length || !/U/.test(x.identity || '')) continue;   // no blue in their deck: no counterspell
      const m = openMana(x);
      let v = m.U && m.all >= 2 ? 0.4 : m.U ? 0.15 : 0;
      if (v) v = Math.min(0.9, v + 0.25 * Math.min(2, dossier(x).counters));
      r = Math.max(r, v);
    }
    return r;
  }
  /** An opponent's untapped mana: how many units can be each colour, and all of them. */
  function openMana(x) {
    const m = { W: 0, U: 0, B: 0, R: 0, G: 0, all: 0 };
    for (const s of x.sources()) for (const u of s.units) { m.all++; for (const c of 'WUBRG') if (u.includes(c)) m[c]++; }
    return m;
  }
  /**
   * The dossier on an opponent: what the table knows of their deck. Their commander's colours (Game#identity, public from the
   * start) and every spell they have cast this game (Game#shownDefs): the counterspells, instant-speed removal and sweepers
   * among them. Kept per pilot, recounted when they cast something new.
   */
  const DOSSIER = new WeakMap();
  function dossier(x) {
    const shown = x.shownDefs || [], c = DOSSIER.get(x);
    if (c && c.n === shown.length) return c;
    const d = { n: shown.length, counters: 0, removal: 0, sweepers: 0 };
    for (const def of shown) {
      if (counterEffect(def)) d.counters++;
      else if (isInstant(def) && !def.isPermanent && spellEffects(def).some(e => (REMOVES.has(e.op) || e.op === 'damage') && e.target && e.target.object && !e.target.object.all && e.target.object.controller !== 'you')) d.removal++;
      if (!def.isPermanent && (sweepShape(def) || (def._prof && def._prof.sweeper))) d.sweepers++;
    }
    DOSSIER.set(x, d);
    return d;
  }
  /**
   * How likely a creature of ours is answered at instant speed now, 0–1, from each opponent's open mana in their colours: the
   * common cheap answers are one white (Swords to Plowshares, Path to Exile), black with two open (Infernal Grasp, Go for
   * the Throat; Fatal Push for one), one red (Lightning Bolt), green with three (Beast Within). More for each one they have shown.
   */
  function removalRisk(g) {
    if (!g.table) return 0;
    let r = 0;
    for (const p of g.livingOpps()) {
      const x = p.game, id = x.identity || ''; if (!x.you.hand.length) continue;
      const m = openMana(x);
      let v = Math.max(/W/.test(id) && m.W ? 0.3 : 0, /B/.test(id) && m.B ? (m.all >= 2 ? 0.3 : 0.15) : 0, /R/.test(id) && m.R ? 0.2 : 0, /G/.test(id) && m.G && m.all >= 3 ? 0.15 : 0);
      if (v) v = Math.min(0.9, v + 0.2 * Math.min(2, dossier(x).removal));
      r = Math.max(r, v);
    }
    return r;
  }
  /** P.overext: hold this creature back? We have P.overext creatures or more and the biggest board, and an opponent who has cast a sweeper this game still has cards. */
  function overextending(g, d) {
    if (!P.overext || !ex('overext') || !g.table || !d.isCreature) return false;
    const mine = g.bf.filter(o => g.isCreature(o)).length;
    if (mine < P.overext) return false;
    const opps = g.livingOpps();
    if (!opps.some(p => p.game.you.hand.length && dossier(p.game).sweepers)) return false;
    return boardPower(g) >= Math.max(0, ...opps.map(p => boardPower(p.game)));
  }
  /** An Aura we would put on a creature of ours (not one that shuts a creature down). */
  const ownAura = d => !!(d.isAura && !shutsDown(d));
  /**
   * An Aura for a creature of ours into open removal mana (P.wary, removalRisk) is a two-for-one for them: it waits, at most
   * two turns running, then is cast anyway.
   */
  function auraWaits(g, d) {
    if (!ex('wary') || !P.wary || !ownAura(d)) return false;
    if (removalRisk(g) < P.wary) { g._auraWait = 0; return false; }
    if (g._auraWaitKey !== g.turnKey) { g._auraWaitKey = g.turnKey; g._auraWait = (g._auraWait || 0) + 1; }
    return g._auraWait <= 2;
  }
  /** The spell a counterspell would hurt most this turn: the commander, or a spell of mana value 4 or more that is not ramp. */
  const keySpell = (g, c) => !!(c.obj.isCommander || g.you.command.includes(c.obj) || ((c.obj.def.mv || 0) >= 4 && !profile(g, c.obj.def).ramp));

  const ALT = new Set(['evoke', 'dash', 'blitz', 'spectacle', 'surge', 'suspend']);
  // mix30 (Farmer Cotton, a 1/1, cast with X=5 into an opponent's Elesh Norn: it and its five Halflings died at once): a creature that
  // would enter with no toughness left under the statics now on the battlefield is not cast (its own printed toughness above 0, no
  // counters it enters with)
  // (a831 game 75: Golgari Grave-Troll, a 0/0 that "enters with a +1/+1 counter on it for each creature card in your graveyard", cast with
  // none there: it died at once): the +1/+1 counters a creature enters with by its own replacement, when each is a count of things now
  // (not X, not chosen); null when it has another kind of entering counter, or none
  const ownEnterCounters = (g, obj) => {
    const d = obj.def; let n = 0, any = false;
    for (const rec of d.replacements || []) { const a = rec && rec.a; if (!a || !a.replaces || a.replaces.event !== 'etb' || !(a.replaces.scope || {}).or_self) continue;
      for (const e of a.effects || []) { if (!e || e.op !== 'put_counter' || e.condition) return null; if (e.counter_kind !== '+1/+1' || !e.n || e.n.kind !== 'count') return null;
        let k = null; try { k = F.quantity(g, e.n, { src: obj }, null); } catch (_) { k = null; } if (k == null || isNaN(+k)) return null; n += +k; any = true; } }
    return any ? n : null;
  };
  const deadOnArrival = (g, obj) => {
    const d = obj.def;
    let plus = 0;
    if (d.isCreature && d.baseToughness === 0 && /\benters? with\b[^.]*\bcounters?\b/i.test(String(d.text || ''))) { const k = ownEnterCounters(g, obj); if (k == null) return false; plus = k; }
    else if (!d.isCreature || !(d.baseToughness > 0) || /\benters? with\b[^.]*\bcounters?\b/i.test(String(d.text || ''))) return false;
    let dead = false; try { const sh = g.newObj(d, 'gone'); sh.zone = 'battlefield'; const c = g.chars(sh); dead = !!c && c.toughness + plus <= 0; } catch (_) { return false; }
    // mix401 g16 (Solemn Simulacrum held with 18 mana under Night of Souls' Betrayal and Ascendant Evincar, 0/0): a creature whose own
    // enters or dies trigger does something other than make tokens (a land, a card) still does it while dying on arrival (its
    // tokens, Farmer Cotton's Halflings, would die the same way)
    return dead && !(d.triggers || []).some(r => { const t = r.a && r.a.trigger; return t && (t.event === 'etb' || t.event === 'dies') && t.subject && t.subject.or_self && !(t.subject.types || []).length && !t.condition
      && (r.a.effects || []).some(e => e && e.op && e.op !== 'create_token'); });
  };
  // house27 (Tip the Scales, "Sacrifice a creature. When you do, all creatures get -X/-X …", cast with no creature of ours): a spell that
  // opens with a sacrifice of ours and whose other steps all hang on it ("when you do", "the sacrificed creature") does nothing
  // with nothing to sacrifice
  // b98 (Backslide, "Turn target creature with a morph ability face down", cast with no morph creature anywhere): an instant or
  // sorcery whose top-level targeted step names one permanent and finds no legal one is not cast (601.2c). Game#castable checks the
  // same plain shape, but its word list leaves out "with a <keyword> ability"; this is that shape with only a target ability left out.
  // house35 (Reanimate at 3 life) / mix46 (Devour in Shadow at 2): a spell whose "you lose life equal to that creature's / card's
  // <stat>" would kill us whatever it targets: every card it may target has that stat at our life or more (none: not cast)
  // (house69, Champion of Dusk cast at 3 life beside Edgar Markov: "you lose X life, where X is the number of Vampires you control"):
  // our permanents the count's filter takes once it is on the battlefield, itself and the tokens our own cast triggers make for it
  const ownCountAfter = (g, of, obj) => {
    if (!of || of.zone || (of.controller && of.controller !== 'you')) return 0;
    const fits = o => { try { return F.matches(g, of, o, obj) !== false; } catch (_) { return false; } };
    let n = g.bf.filter(fits).length + (fits(obj) && !g.bf.includes(obj) ? 1 : 0);   // (a permanent already out, as a blink sees it: once)
    const subs = (of.sub || []).map(x => String(x).toLowerCase());
    for (const o of g.bf.concat(g.you.command || [])) { if (o === obj || o.phasedOut) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'cast_spell' || t.controller_scope !== 'you') continue;
        if (o.zone === 'command' && !/\bcommand zone\b/i.test(String((t.condition && t.condition.text) || ''))) continue;
        // (r10 game 32, The Ruinous Powers "When you cast a spell this way, …": the cast reader's castWay, Game#cast's alone; the
        // filter would log its words as a gap): a trigger never heard as a cast is passed over
        { let rc = null; try { rc = require('./read/trigger_cast_spell').read(r, o.def); } catch (_) { rc = null; } if (rc && (rc.castWay || rc.never || rc.opening || rc.dilemma)) continue; }
        const ok = castSubFits(g, r, o, obj); if (!ok) continue;
        for (const e of r.a.effects || []) if (e && e.op === 'create_token' && e.token && (!subs.length || subs.some(sb => new RegExp('\\b' + sb + '\\b', 'i').test(String(e.token.types || '') + ' ' + String(e.token.name || ''))))) n += e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 1; } }
    return n;
  };
  // The life a permanent's own enters trigger makes us lose, unconditionally: a fixed number, a count of our permanents once it is in
  // (ownCountAfter), or (mix135, Be'lakor, the Dark Master blinked by Essence Flux at 1 life: "you draw X cards and you lose X life,
  // where X is the number of Demons you control") an X its words count the same way
  const etbLoss = (g, obj) => { const d = obj && obj.def; if (!d) return 0;
    let n = 0;
    // (a653 g5, Garruk's Uprising cast at 2 life: "When this enchantment enters, if you control a creature with power 4 or greater, draw a
    // card", under an opponent's Scrawling Crawler and Princess Irulan Corrino): its own enters draws pay the draw tolls, its condition
    // judged now
    if (g.table && !lossMoot(g)) for (const r of d.triggers || []) { const t = r && r.a && r.a.trigger;
      if (!t || t.event !== 'etb' || !t.subject || !t.subject.or_self || t.subject.types || /\bmay\b/i.test(String(r.a.text || ''))) continue;
      const k = (r.a.effects || []).reduce((z, x) => z + (x && x.op === 'draw' && !x.condition && (!x.target || x.target.who === 'you') && x.n && x.n.kind === 'fixed' ? +x.n.value || 0 : 0), 0);
      if (!k) continue;
      if (t.condition) { let ok = false; try { ok = F.condition(g, t.condition, { src: obj }) === true; } catch (_) { ok = false; } if (!ok) continue; }
      let per = 0; try { per = drawToll(g); } catch (_) { per = 0; } n += k * per; }
    for (const r of d.triggers || []) { const t = r && r.a && r.a.trigger;
      if (!t || t.event !== 'etb' || !t.subject || !t.subject.or_self || t.subject.types || t.condition || /\bmay\b/i.test(String(r.a.text || ''))) continue;
      const xm = /\bwhere X is the number of ([A-Z][a-z]+?)s you control\b/.exec(String(r.a.text || ''));
      for (const x of r.a.effects || []) { if (!x || x.op !== 'lose_life' || x.condition || (x.target && x.target.who !== 'you') || !x.n) continue;
        if (x.n.kind === 'fixed') n += +x.n.value || 0;
        else if (x.n.kind === 'count') n += ownCountAfter(g, x.n.of, obj);
        else if (x.n.kind === 'x' && xm) n += ownCountAfter(g, { sub: [xm[1]], controller: 'you' }, obj);
        // (a321 game 84, Phyrexian Delver cast at 4 life with only mana value 4 creature cards in the graveyard: "return target creature
        // card from your graveyard to the battlefield. You lose life equal to that card's mana value"): the cheapest card it can return
        else if (x.n.kind === 'variable' && /^that card'?s mana value$/i.test(String(x.n.formula || '').trim())) {
          const re = (r.a.effects || []).find(y => y && y.op === 'reanimate' && y.target && y.target.object && y.target.object.zone === 'graveyard' && (!y.target.who || y.target.who === 'you'));
          if (re) { let fit = []; try { fit = g.you.graveyard.filter(c => c !== obj && F.matches(g, Object.assign({}, re.target.object, { zone: null }), c, obj)); } catch (_) { fit = []; }
            if (fit.length) n += Math.min(...fit.map(c => +c.def.mv || 0)); } } }
      // (mix190 g7 and g33, Demonlord Belzenlok cast at 8 and 14 life, 9 and 15 damage: "exile cards from the top of your library until you
      // exile a nonland card, then put that card into your hand. If the card's mana value is 4 or greater, repeat this process. ~ deals
      // 1 damage to you for each card put into your hand this way"): the damage a 1-in-10 run of our library's nonland cards reaches
      const rp = /\buntil you exile a nonland card, then put that card into your hand\. if the card'?s mana value is (\d+) or greater, repeat this process\.[^.]*\bdeals? 1 damage to you for each card put into your hand this way\b/i.exec(String(r.a.text || ''));
      if (rp) { const N = +rp[1], nl = g.you.library.filter(c => c !== obj && c.def && !c.def.isLand), hi = nl.filter(c => (+c.def.mv || 0) >= N).length;
        if (nl.length) { const q = hi / nl.length; n += q >= 1 ? nl.length : q <= 0 ? 1 : Math.min(nl.length, 1 + Math.ceil(Math.log(0.1) / Math.log(q))); } } }
    return n; };
  const lethalSelfLoss0 = (g, obj) => {
    const d = obj && obj.def; if (!d) return false;
    // (a305 game 65, Rout cast at 0 or less life beside every player's "can't lose" from an opponent's Abyssal Persecutor: it destroyed
    // the Persecutor and Arahbo lost with the rest): below 1 life, no sweeper that takes the permanent keeping us in the game
    if (g.table && (g._lifeReal != null ? g._lifeReal : g.you.life) <= 0 && !d.isPermanent) { let keep = null;   // (the real life: atWoundLife judges at 999 under a can't-lose)
      try { keep = g.table.cantLose(g, 'life total reached 0'); } catch (_) { keep = null; }
      if (keep && keep.zone === 'battlefield' && keep.def) { const h = keep.home || g;
        const wipes = (d.statics || []).flatMap(x => (x.a && x.a.effects) || []).some(e => e && /^(?:destroy|exile|bounce|sacrifice_forced|tuck)$/.test(e.op) && e.target && e.target.object && e.target.object.all && (() => { try { return F.matches(h, Object.assign({}, e.target.object, { all: null, controller: null, text: null }), keep, obj) !== false; } catch (_) { return false; } })());
        if (wipes) return true; } }
    // (mix51, Lord of Tresserhorn cast at 1 life: "When this creature enters, you lose 2 life, …"): a permanent's own enters trigger
    // with an unconditional fixed loss of ours as large as our life
    if (d.isPermanent) {
      const fixed = etbLoss(g, obj);
      if (fixed > 0 && fixed >= g.you.life && !lossMoot(g)) return true;
      // (mix52, Transcendence cast at 20 or more life: "When you have 20 or more life, you lose the game"): a state trigger of its own
      // that makes us lose the game, its condition already true
      return (d.triggers || []).some(r => { const t = r && r.a && r.a.trigger; if (!t || t.event !== 'state_trigger' || !t.condition || !(r.a.effects || []).some(e => e && e.op === 'lose_game' && (!e.target || e.target.who === 'you'))) return false;
        try { return F.condition(g, t.condition, { src: obj }) === true; } catch (_) { return false; } });
    }
    // (mix48, Infernal Grasp at 1 life: "Destroy target creature. You lose 2 life."): a fixed loss of ours, unconditional, as large as our life
    // (mix106, Stinging Study at 4 life: "You draw X cards and you lose X life, where X is the mana value of a commander you own on
    // the battlefield or in the command zone"): that mana value, the costliest such commander's
    { const cmv = () => Math.max(0, ...g.you.command.concat(g.bf).filter(o => o && o.isCommander && (!g.ownerSeat || (o.home || g) === g)).map(o => +o.def.mv || 0));
      // (a305 game 5, Minions' Murmurs at 10 life with 13 creatures: "You draw X cards and you lose X life, where X is the number of
      // creatures you control"): a count of what is there now
      const cnt = x => { if (x.n.kind !== 'count') return 0; const s0 = g.skip; g.skip = () => {}; try { const v = F.quantity(g, x.n, { src: obj, phantom: true }, 0); return Number.isFinite(v) ? v : 0; } catch (_) { return 0; } finally { g.skip = s0; } };
      // (a306 seed-66306 g97, Painful Truths at 1 life: "You draw X cards and lose X life, where X is the number of colors of mana spent to
      // cast this spell"): at least the colours its own pips ask for
      const conv = x => x.n.kind === 'x' && /\bnumber of colou?rs of mana spent to cast this spell\b/i.test(String((d.cdf && d.cdf.formula) || x.text || '')) ? new Set([].concat((d.cost && d.cost.pips) || []).join('').replace(/[^WUBRG]/g, '').split('').filter(Boolean)).size : 0;
      // (a629 g64, Eternal Flame at 2 life: "deals X damage to target opponent … and half X damage, rounded up, to you, where X is the
      // number of Mountains you control", read as "half the number of Mountains you control, rounded up"): that count now
      const halfX = x => { if (x.n.kind !== 'variable' || !/^half the number of\b[^.]*\brounded up$/i.test(String(x.n.formula || '').trim())) return 0;
        const s0 = g.skip; g.skip = () => {}; try { const v = F.quantity(g, x.n, { src: obj, phantom: true }, 0); return Number.isFinite(v) ? v : 0; } catch (_) { return 0; } finally { g.skip = s0; } };
      const amt = x => x.n.kind === 'fixed' ? +x.n.value || 0 : /^the mana value of a commander you own on the battlefield or in the command zone$/i.test(String(x.n.formula || '').trim()) ? cmv() : x.n.kind === 'x' ? conv(x) : halfX(x) || cnt(x);
      // (a323 game 23, Notion Rain at 2 life: "Surveil 2, then draw two cards. Notion Rain deals 2 damage to you."): damage to us the same
      const fixed = (d.statics || []).flatMap(x => (x.a && x.a.effects) || []).filter(x => x && (x.op === 'lose_life' || (x.op === 'damage' && x.target && x.target.who === 'you' && !x.target.object)) && !x.condition && (!x.target || x.target.who === 'you') && x.n).reduce((n, x) => n + amt(x), 0);
      if (fixed > 0 && fixed >= g.you.life && !lossMoot(g)) return true; }
    // (a325 game 27, Ad Nauseam at 4 life: "Reveal the top card of your library and put that card into your hand. You lose life equal to
    // its mana value. You may repeat this process …", Past in Flames revealed, out at 0): the first card is taken whatever it is; held
    // when one card in five or more of our library would take our life
    if (/\breveal the top card of your library and put that card into your hand\. you lose life equal to its mana value\b/i.test(String(d.text || '')) && !lossMoot(g)) {
      const lib = g.you.library.filter(c => c && c.def); if (lib.length && lib.filter(c => (+c.def.mv || 0) >= g.you.life).length * 5 >= lib.length) return true; }
    // (mix60, Flame Rift at 2 life: "deals 4 damage to each player"): a fixed damage to each player as large as our life, unless every
    // opponent dies of it too
    // (a306 seed-66306 g39, Rupture at 1 life: "Sacrifice a creature. Rupture deals damage equal to that creature's power to each creature
    // without flying and each player"): the sacrificed creature's power, at least our weakest creature's
    const sacPow = () => { const ps = g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o)).map(o => Math.max(0, g.chars(o).power || 0)); return ps.length ? Math.min(...ps) : 0; };
    { const es0 = (d.statics || []).flatMap(x => (x.a && x.a.effects) || []), sacFirst = es0.some(x => x && x.op === 'sacrifice_forced' && x.target && x.target.who === 'you' && x.target.object && [].concat(x.target.object.types || []).includes('creature'));
      const each = es0.filter(x => x && x.op === 'damage' && !x.condition && x.target && x.target.who === 'each_player' && x.n && (x.n.kind === 'fixed' || (sacFirst && x.n.kind === 'variable' && /^that creature's power$/i.test(String(x.n.formula || '').trim())))).reduce((n, x) => n + (x.n.kind === 'fixed' ? +x.n.value || 0 : sacPow()), 0);
      if (each > 0 && each >= g.you.life && !lossMoot(g) && !(g.table && g.livingOpps().every(o => o.game && o.game.you.life <= each))) return true;
      // (a559 g15, Acidic Soil at 4 life with five lands: "deals damage to each player equal to the number of lands they control"): each
      // player's own lands, ours against our life
      const landsOf = h => h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && o.def && o.def.isLand && (o.home || h) === h).length;
      const perLand = es0.filter(x => x && x.op === 'damage' && !x.condition && x.target && x.target.who === 'each_player' && x.n && x.n.kind === 'variable' && /^the number of lands (?:they|that player) controls?$/i.test(String(x.n.formula || '').trim())).length;
      if (perLand && !lossMoot(g)) { const mine = each + perLand * landsOf(g);
        if (mine > 0 && mine >= g.you.life && !(g.table && g.livingOpps().every(o => o.game && o.game.you.life <= each + perLand * landsOf(o.game)))) return true; } }
    const k = selfLossStat(d), gk = giftStat(d); if (!k && !gk) return false;
    const e = (d.statics || []).flatMap(x => (x.a && x.a.effects) || []).find(x => x && x.target && x.target.n_targets && x.target.object);
    if (!e) return false;
    const f = e.target.object, games = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
    const pool = f.zone === 'graveyard' ? games.flatMap(h => h.you.graveyard.map(o => [h, o])) : games.filter(h => h !== g).flatMap(h => h.bf.map(o => [h, o]));   // (a removal spell aims at an opponent's)
    // (mix161 g17, Feed the Swarm at 7 life after K'rrik's 2 life, "target creature or enchantment an opponent controls" on a mana value 7
    // Altanak): the pool is already the opponents' permanents, so "an opponent controls" is not asked again from their own side
    const opp = f.controller === 'opp' || f.controller === 'opponent' || f.controller === 'opponents';
    let fits = []; try { fits = pool.filter(([h, o]) => F.matches(h, Object.assign({}, f, { zone: null, text: null }, opp && f.zone !== 'graveyard' ? { controller: null } : {}), o, obj)); } catch (_) { return false; }
    return fits.length > 0 && fits.every(([, o]) => (k && statOf(o, k) + wardLife(g, o) >= g.you.life) || giftKills(g, o, gk));
  };
  // house36 (Bill the Pony cast at 1 life into an opponent's Aether Sting, "Whenever an opponent casts a creature spell, this
  // enchantment deals 1 damage to that player"): the fixed damage or life loss other players' cast triggers deal to this spell's
  // caster ("that player", rd.player 'evt'), counted over the triggers whose spell words fit it
  // house48 (Skirk Prospector cast at 2 life off a land under Manabarbs beside Ghyrson Starn, Kelermorph, "Whenever another source you
  // control deals exactly 1 damage to a permanent or player, Ghyrson Starn deals 2 damage to that permanent or player"): the damage
  // h's own deals-damage triggers add to one fixed damage event of h's that hits us
  // (a399 g3, The One Ring cast at 2 life into an opponent's Gleeful Arsonist, "deals damage equal to its power to that player", a 1/2
  // Wizard beside its Trance Kuja, Fate Defied, "If a Wizard you control would deal damage …, it deals double that damage instead"): an
  // amount counted as the trigger resolves (v0: its power) is doubled the same way
  const dmgAmp = (h, e, src, g, v0) => {
    if (!e || e.op !== 'damage' || !e.n || (e.n.kind !== 'fixed' && v0 == null)) return 0;
    // (mix98, Scab-Clan Berserker's 2 beside Obosh, the Preypiercer, "If a source you control with an odd mana value would deal
    // damage …, it deals double that damage"): the damage replacements, as Game#modDamage applies them to us
    const v1 = v0 != null ? +v0 || 0 : +e.n.value || 0;
    if (src && g && h !== g) { const v = v1; let m = v; try { m = g.modDamage(v, src, { to: g }); } catch (_) { m = v; } if (m > v) return (m - v) + (e.n.kind === 'fixed' ? dmgAmp(h, e) : 0); }
    if (e.n.kind !== 'fixed') return 0;
    const v = v1; let n = 0;
    for (const o of h.bf) { if (o.phasedOut || o.neutered) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'deals_damage' || t.controller_scope !== 'you') continue;
        const m = t.condition && t.condition.metric; if (m ? m !== 'damage=' + v : t.condition) continue;
        for (const x of r.a.effects || []) if (x && x.op === 'damage' && !x.condition && x.n && x.n.kind === 'fixed' && /\bthat (?:permanent or player|player)\b/i.test(String((x.target && x.target.object && x.target.object.text) || ''))) n += +x.n.value || 0; } }
    return n;
  };
  // does our own cast trigger r (on o) fire for casting obj? its nth ("your second spell each turn") judged against our spells this turn
  const ownCastFits = (g, r, o, obj) => {
    const t = r.a.trigger;
    try { const RC = require('./read/trigger_cast_spell'), rc = RC.read(r, o.def);
      if (!rc || rc.unread || rc.self) return false;
      if (rc.nth) return !rc.nth.not && !rc.nth.table && rc.nth.n === (g.you.spellsThisTurn || 0) + 1 && !!RC.spellFits(g, rc.nth.f, { def: obj.def }, o, F);
      // (mix85, Teval: "Whenever you cast a spell": the cast reader's own fits, the card in hand read as the spell it would be)
      // (a649 g6, Invigorate at 1 life beside its own Season of Growth, "Whenever you cast a spell that targets a creature you control,
      // draw a card", under an opponent's Scrawling Crawler): a "that targets …" head judged on the creature the spell would aim at, ours
      // for a spell that may target our own, theirs for one that only targets an opponent's
      let targets;
      if (rc.targets && obj.def && !obj.def.isPermanent) { const te = spellEffects(obj.def).find(e => e && e.target && e.target.n_targets && e.target.object && !e.target.object.all && (e.target.object.types || []).includes('creature'));
        if (te) { const ctl = te.target.object.controller, mine = g.bf.filter(x => g.isCreature(x));
          const theirs = (g.table ? g.table.games.filter(h => h !== g && !h.eliminated) : []).flatMap(h => h.bf.filter(x => h.isCreature(x)));
          const pick = ctl === 'opp' ? theirs[0] : (te.op === 'pump' || te.op === 'grant_keyword' || ctl === 'you') ? mine[0] || theirs[0] : theirs[0] || mine[0];
          if (pick) targets = [pick]; } }
      return !!RC.fits(g, rc, Object.assign({ obj, controller: 'you', castLog: (g.you.castLog || []).concat([{ def: obj.def, obj }]), index: (g.you.spellsThisTurn || 0) + 1 }, targets ? { targets, nTargets: targets.length } : {}), o, F); } catch (_) { return false; }
  };
  // would the payment for this cast tap a Treasure (as Game#planPay makes it)? (a306 seed-99306 g66, Ragavan dashed off a Treasure at
  // 3 life beside three Smaug, Wicked Worm: altCostNow, the alternative cost castOptions judges, set while castGate asks)
  let altCostNow = null;
  const treasurePaid = (g, obj) => {
    try { const d = obj.def, cost = altCostNow || d.cost; if (!cost || !g.planPay) return false; const q = g.planPay(cost, obj); if (!q || !q.tap) return false;
      return q.tap.some(id => { const o = g.bf.find(x => x.id === id); return !!(o && o.def && (o.def.subLc || []).includes('treasure')); }); } catch (_) { return false; }
  };
  // mix147 game 30 (The Ur-Sphinx's free casts at 6 life into an opponent's Tokka & Rahzar, "Whenever a player casts a spell, if the amount
  // of mana spent to cast it was less than its mana value, … deal 3 damage to that player"): set while freeCastGate judges a cast that
  // spends no mana
  let freeCastNow = false;
  // (mix147 game 30: The Ur-Sphinx cast four milled cards free in a row, each Tokka & Rahzar trigger still waiting): the fixed damage
  // or life loss the other players' cast triggers already set off by our casts will deal us, waiting in their queues or on the stack
  const pendingCastToll = g => {
    const T = g.table; if (!T) return 0; let n = 0;
    const qs = []; for (const h of T.games) if (h !== g && !h.eliminated) qs.push(...(h.queue || []));
    for (const it of T.stack || []) if (it && it.trigger && it.q && it.g !== g) qs.push(it.q);
    for (const q of qs) { const t = q && q.rec && q.rec.a && q.rec.a.trigger; if (!t || t.event !== 'cast_spell' || !q.evt || !q.evt.opp || q.evt.opp.game !== g) continue;
      for (const e of q.rec.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life') && !e.condition && e.n && e.n.kind === 'fixed' && e.target && /^(?:any|that_player|controller|target_player|target_opponent)$/.test(String(e.target.who || '')) && !(e.target.object && (e.target.object.types || []).length)) n += +e.n.value || 0; }
    return n; };
  // what one card h draws costs its opponents at worst: h's own "whenever you draw a card" losses aimed at an opponent (Queza, Augur of
  // Agonies), a drain's gain coming back through h's lifegain triggers
  const theirDrawToll = h => { let n = 0;
    for (const o of h.bf) { if (o.phasedOut) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'draw' || t.condition || t.once_each_turn || (t.controller_scope && t.controller_scope !== 'you')) continue;
        if (t.subject && t.subject.controller && t.subject.controller !== 'you') continue;
        for (const e of r.a.effects || []) if (e && (e.op === 'lose_life' || e.op === 'drain' || e.op === 'damage') && !e.condition && e.n && e.n.kind === 'fixed' && e.target && /^(?:each_opponent|target_opponent|target_player|any)$/.test(String(e.target.who || '')) && !(e.target.object && (e.target.object.types || []).length)) {
          n += +e.n.value || 0; if (e.op === 'drain') { const gb = gainBack(h); n += (+e.n.value || 0) * gb.per + gb.fixed; } } } }
    return n; };
  // what a creature `src` of h's entering costs us: h's own "another creature you control enters" damage or loss to each opponent (its
  // damage replacements counted, dmgAmp)
  const theirEnterToll = (g, h, src) => { let n = 0;
    for (const o of h.bf) { if (o.phasedOut || o.neutered) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'etb' || t.condition || t.once_each_turn || (t.controller_scope && t.controller_scope !== 'you')) continue;
        const sub = t.subject || {}; if (sub.controller !== 'you' || (sub.other && o === src) || (sub.types && sub.types.length && !sub.types.some(x => x === 'creature' || x === 'permanent'))) continue;
        for (const e of r.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life' || e.op === 'drain') && !e.condition && e.n && e.n.kind === 'fixed' && e.target && /^(?:each_opponent|target_opponent|target_player|any)$/.test(String(e.target.who || '')) && !(e.target.object && (e.target.object.types || []).length))
          n += (+e.n.value || 0) + (e.op === 'damage' ? dmgAmp(h, e, o, g) : 0); } }
    return n; };
  // the damage an opponent h's own "whenever you draw a card" pings may aim at us, for one draw of theirs (Niv-Mizzet, Parun: any target)
  const theirDrawPing = (h, g) => { let n = 0;
    for (const o of h.bf) { if (o.phasedOut) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'draw' || t.condition || t.once_each_turn || t.controller_scope !== 'you') continue;
        for (const e of r.a.effects || []) if (e && e.op === 'damage' && !e.condition && e.n && e.n.kind === 'fixed' && e.target && /^(?:any|each_opponent|target_opponent)$/.test(e.target.who || '') && !(e.target.object && (e.target.object.types || []).length)) { let a = 0; try { a = dmgAmp(h, e, o, g) || 0; } catch (_) { a = 0; } n += (+e.n.value || 0) + a; } } }
    return n; };
  const castToll = (g, obj) => {
    if (!g.table || !obj || !obj.def) return 0;
    let n = pendingCastToll(g);
    // (mix190 g29, a noncreature spell cast before combat at 3 life beside fourteen Council of Reeds under an opponent's Suture Priest:
    // "At the beginning of combat on your turn, if you've cast a noncreature spell this turn, create a token that's a copy of Council of
    // Reeds"): the turn's first noncreature spell before combat arms those triggers; the creature tokens they make pay our enter tolls
    if (g.table.active === g && g.phase === 'main1' && obj.def.types && !obj.def.types.has('creature') && !obj.def.isLand
      && !(g.you.castLog || []).some(c => ![...(c.types || [])].map(x => String(x).toLowerCase()).includes('creature'))) {
      let k = 0;
      for (const o of g.bf) { if (o.phasedOut || (o.home || g) !== g) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger;
          if (!t || t.event !== 'begin_combat' || !t.condition || !/^if you'?ve cast a noncreature spell this turn$/i.test(String(t.condition.text || '').trim())) continue;
          for (const e of r.a.effects || []) { if (!e || !e.n || e.n.kind !== 'fixed') continue;
            if ((e.op === 'create_token' && e.token && /\bcreature\b/i.test(String(e.token.types || ''))) || (e.op === 'copy_permanent' && e.target && e.target.object && e.target.object.or_self && g.isCreature(o))) k += Math.max(1, +e.n.value || 1); } } }
      if (k > 0) { let per = 0; try { per = enterToll(g, null) + ownEnterToll(g); } catch (_) { per = 0; } n += k * per; }
    }
    // (mix150 g47, Victimize cast from Valgavoth's exile at 3 life: "pay life equal to its mana value rather than pay its mana cost",
    // Game#exilePlayable's playLife): the life paid is a toll of the cast
    if (obj.playLife && obj.zone === 'exile' && !obj.def.isLand) n += +obj.def.mv || 0;
    // (mix60, Flame Rift cast at 2 life beside its own Eidolon of the Great Revel, "Whenever a player casts a spell with mana value 3
    // or less, this deals 2 damage to that player": a trigger of ours on any player's cast counts too)
    for (const h of g.table.games) { if (h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut) continue;
        for (const r of o.def.triggers || []) {
          const t = r.a && r.a.trigger; if (!t || t.event !== 'cast_spell') continue;
          // (house44, Abrupt Decay cast at 1 life as the turn's second spell beside its own Lotho, Corrupt Shirriff, "Whenever a player
          // casts their second spell each turn, you lose 1 life"): a trigger of ours on our own cast that costs us life, when it fits
          // this cast (its nth judged against the spells we cast this turn)
          // (house47, Passionate Archaeologist cast at 1 life off a Treasure beside its own Smaug, Wicked Worm, "if mana from a Treasure was
          // spent to cast it, you draw a card and lose 1 life"): that condition judged by the payment the cast would make
          const treasureCond = t.condition && /^if mana from a treasure was spent to cast it$/i.test(String(t.condition.text || '').trim());
          if (h === g && (t.controller_scope === 'any' || t.controller_scope === 'you') && (!t.condition || (treasureCond && treasurePaid(g, obj)))) {
            // (mix85, Grisly Salvage cast at 2 life beside its own Teval, Arbiter of Virtue, "you lose life equal to its mana value")
            const mvLoss = e => e.n.kind !== 'fixed' && /^(?:equal to )?(?:its|that spell's) mana value$/i.test(String(e.n.formula || '').trim());
            const own = (r.a.effects || []).filter(e => e && (e.op === 'lose_life' || e.op === 'damage') && !e.condition && e.n && (e.n.kind === 'fixed' || mvLoss(e)) && e.target && e.target.who === 'you' && !e.target.object && !optional(r, e));
            if (own.length) {
              if (ownCastFits(g, r, o, obj)) n += own.reduce((k, e) => k + (mvLoss(e) ? +obj.def.mv || 0 : +e.n.value || 0), 0);
            }
            // (a306 seed-99406 g56, Ashling's instants at 4 life beside its own Archmage Emeritus, "Magecraft — Whenever you cast or copy
            // an instant or sorcery spell, draw a card", under an opponent's Sheoldred, the Apocalypse, "Whenever a player draws a card,
            // they lose 2 life"): our cast trigger's own draws pay the draw tolls
            const dr = (r.a.effects || []).filter(e => e && e.op === 'draw' && !e.condition && e.n && e.n.kind === 'fixed' && (!e.target || e.target.who === 'you') && !optional(r, e));
            if (dr.length) { let per = 0; try { per = drawToll(g); } catch (_) { per = 0; }
              if (per > 0 && ownCastFits(g, r, o, obj)) n += per * dr.reduce((k, e) => k + (+e.n.value || 0), 0); }
          }
          if (h === g ? t.controller_scope !== 'any' : (t.controller_scope !== 'opponent' && t.controller_scope !== 'any')) continue;
          // (house40, Kambal, Consul of Allocation: "that player loses 2 life and you gain 2 life", a drain of rd.who 'that')
          // (mix100, Black Market Connections cast at 1 life beside its own Magebane Lizard, "deals damage to that player equal to the
          // number of noncreature spells they've cast this turn"): that count, with this cast
          // (mix102, Rug of Smothering: "they lose 1 life for each spell they've cast this turn")
          const spellsN = e => { const m = e.n.kind !== 'fixed' && /^(?:the number of|(?:\d+ life )?for each) (noncreature |creature |instant and sorcery )?spells? (?:they've|they have|that player has) cast this turn$/i.exec(String(e.n.formula || '').trim()); if (!m) return null;
            const k = (m[1] || '').trim().toLowerCase(), fits = ts => !k ? true : k === 'noncreature' ? !ts.includes('creature') : k === 'creature' ? ts.includes('creature') : ts.includes('instant') || ts.includes('sorcery');
            return (g.you.castLog || []).filter(c => fits([...(c.types || [])].map(x => String(x).toLowerCase()))).length + (fits([...(obj.def.types || [])].map(x => String(x).toLowerCase())) ? 1 : 0); };
          // (mix171 g9, Timeless Dragon cast at 2 life into an opponent's Kaervek the Merciless, "Whenever an opponent casts a spell, Kaervek
          // deals damage equal to that spell's mana value to any target"): that mana value, aimed at us at worst
          // (mix172 g46, Snap cast at 1 life into an opponent's Gleeful Arsonist, "Whenever an opponent casts a noncreature spell, this
          // creature deals damage equal to its power to that player"): its power
          const mvN = e => { const f = String(e.n.formula || '').trim(); if (e.n.kind === 'fixed') return null;
            if (/^(?:equal to )?(?:that spell's|its) mana value$/i.test(f)) return +obj.def.mv || 0;
            if (/^(?:equal to )?(?:its|this creature's) power$/i.test(f) && h.isCreature(o)) { try { return Math.max(0, h.chars(o).power || 0); } catch (_) { return 0; } }
            return null; };
          const val = e => e.n.kind === 'fixed' ? +e.n.value || 0 : mvN(e) != null ? mvN(e) : spellsN(e) || 0;
          const hits = (r.a.effects || []).filter(e => e && (e.op === 'damage' || e.op === 'lose_life' || e.op === 'drain') && !e.condition && e.n && (((e.n.kind === 'fixed' || spellsN(e) !== null) && e.rd && (e.rd.player === 'evt' || e.rd.who === 'evt' || e.rd.who === 'that'))
            || (h !== g && mvN(e) !== null && ((e.rd && (e.rd.player === 'evt' || e.rd.who === 'evt' || e.rd.who === 'that')) || /\bto that player\b/i.test(String(e.text || '')) || (e.op === 'damage' && e.target && e.target.who === 'any' && !(e.target.object && (e.target.object.types || []).length))))
            // (a333 g9, Archfiend of Ifnir cast at 2 life as the turn's second spell into an opponent's Hearthborn Battler, "Whenever a player
            // casts their second spell each turn, this creature deals 2 damage to target opponent"): a fixed ping its controller may aim at us
            || (h !== g && e.n.kind === 'fixed' && (e.op === 'damage' || e.op === 'lose_life') && e.target && (e.target.who === 'target_opponent' || (e.op === 'damage' && e.target.who === 'any')) && !(e.target.object && (e.target.object.types || []).length))));
          // (house41, Welcoming Vampire cast with the last card in hand at 2 life into Painful Quandary: "that player loses 5 life unless
          // they discard a card"): the loss, when this cast leaves no card in hand to discard
          // (house53, Ghostly Prison cast at 2 life as the player an opponent's Maddening Hex enchants, "roll a d6. This Aura deals damage to
          // that player equal to the result"): a die's damage to the caster, priced at its average rounded up
          // mix202 g14 (Sourbread Auntie cast at 1 life into an opponent's Memory Erosion, "that player mills two cards", beside their Syr
          // Konrad, the Grim, "a creature card is put into a graveyard … deals 1 damage to each opponent"): the cards the trigger mills the
          // caster, at what other players' graveyard triggers take for each (gyToll, and gyAnyToll at worst)
          if (h !== g) { const mills = (r.a.effects || []).filter(e => e && e.op === 'mill' && !e.condition && e.n && e.n.kind === 'fixed' && e.rd && (e.rd.player === 'evt' || e.rd.who === 'evt' || e.rd.who === 'that'));
            if (mills.length) { const per = gyToll(g) + gyAnyToll(g); let fit = per > 0;
              if (fit) try { fit = castSubOk(h, r, o, obj, g); } catch (_) { fit = true; }
              if (fit) n += per * mills.reduce((k, e) => k + (+e.n.value || 0), 0); } }
          // (a361 g9, a commander cast at 3 life into an opponent's Forced Fruition, "Whenever an opponent casts a spell, that player draws
          // seven cards", beside its Underworld Dreams): the cards the trigger draws the caster pay the draw tolls; more than the library holds
          // lose the game (704.5b)
          if (h !== g) { const drs = (r.a.effects || []).filter(e => e && e.op === 'draw' && !e.condition && e.n && e.n.kind === 'fixed' && !optional(r, e) && (() => { try { const q = require('./read/draw').read(e, r.a, o.def); return !!q && q.who === 'that'; } catch (_) { return false; } })());
            if (drs.length) { let fit = true; try { fit = castSubOk(h, r, o, obj, g); } catch (_) { fit = true; }
              if (fit) { const k = drs.reduce((z, e) => z + (+e.n.value || 0), 0); let per = 0; try { per = drawToll(g); } catch (_) { per = 0; } n += k * per + (k > g.you.library.length ? g.you.life : 0); } } }
          // (twin-a1 a757 g17, Midnight Angel Armor and Masterwork of Ingenuity cast at 2 life into an opponent's Mystic Remora, "you may draw a
          // card unless that player pays {4}", beside their Niv-Mizzet, Parun, "Whenever you draw a card, Niv-Mizzet deals 1 damage to any
          // target": dead, twice): the cards the trigger draws its controller, at what that player's own draw pings deal us
          if (h !== g) { const od = (r.a.effects || []).filter(e => e && e.op === 'draw' && e.n && e.n.kind === 'fixed' && (!e.target || e.target.who === 'you') && (!e.condition || /^unless that player pays\b/i.test(String(e.condition.text || '').trim())));
            if (od.length) { const ping = theirDrawPing(h, g);
              if (ping > 0) { let fit = true; try { fit = castSubOk(h, r, o, obj, g); } catch (_) { fit = true; } if (fit) n += od.reduce((z, e) => z + (+e.n.value || 0), 0) * ping; } } }
          // (a363 g14, Talisman of Hierarchy cast at 1 life into an opponent's Gollum, Riddle Master, "Whenever an opponent casts a spell with
          // mana value of the chosen quality, choose one that hasn't been chosen — … • Each opponent loses 2 life and you gain 2 life …"):
          // a modal cast trigger's worst mode still open to its controller, a fixed loss to each opponent, that player or one they aim
          if (!hits.length && h !== g) { const mods = (r.a.effects || []).filter(e => e && e.op === 'modal' && !e.condition && !(e.rd && e.rd.by) && !/\bunless\b/i.test(String(r.a.text || '')) && e.modes && Array.isArray(e.modes.options));
            if (mods.length) { const hurt = x => x && (x.op === 'damage' || x.op === 'lose_life' || x.op === 'drain') && !x.condition && x.n && x.n.kind === 'fixed' && ((x.target && (x.target.who === 'each_opponent' || x.target.who === 'target_opponent' || (x.op === 'damage' && x.target.who === 'any')) && !(x.target.object && (x.target.object.types || []).length)) || (x.rd && (x.rd.player === 'evt' || x.rd.who === 'evt' || x.rd.who === 'that'))) ? +x.n.value || 0 : 0;
              let worst = 0;
              for (const e of mods) { let open = null; try { open = effects.legalModes(h, e, { src: o, rec: r, ability: r.a, abilityText: r.a.text }); } catch (_) { open = null; }
                const idx = open || e.modes.options.map((_, i) => i);
                for (const i of idx) worst = Math.max(worst, (e.modes.options[i] || []).reduce((z, x) => z + hurt(x), 0)); }
              if (worst > 0) { let fit = true; try { fit = castSubOk(h, r, o, obj, g); } catch (_) { fit = true; } if (fit) n += worst; } } }
          if (!hits.length && h !== g) {
            const die = (r.a.effects || []).find(e => e && e.op === 'roll_die' && +e.sides > 0);
            if (die && (r.a.effects || []).some(e => e && e.op === 'damage' && e.n && /\bequal to the result\b/i.test(String(e.n.formula || '')) && /\bthat player\b/i.test(String(e.text || '')))) {
              let fit = false;
              try { const RC = require('./read/trigger_cast_spell'), rc = RC.read(r, o.def); fit = !!(rc && !rc.unread && RC.fits(h, rc, { obj, controller: 'opp', opp: { game: g }, castLog: (g.you.castLog || []).concat([{ def: obj.def, obj }]), index: (g.you.spellsThisTurn || 0) + 1 }, o, F)); } catch (_) { fit = false; }
              if (fit) n += Math.ceil((+die.sides + 1) / 2);
              continue;
            }
          }
          // (a306 seed-99306 g33, Uncivil Unrest cast with every mana at 1 life into an opponent's Rhystic Study, "you may draw a card
          // unless that player pays {1}", beside its Queza, Augur of Agonies, "Whenever you draw a card, target opponent loses 1 life"):
          // the draw we leave no mana to stop sets off their draw drains
          if (!hits.length && h !== g) {
            const rh = (r.a.effects || []).find(e => e && e.op === 'draw' && !e.condition && e.n && e.n.kind === 'fixed' && /\bunless that player pays \{(\d+)\}/i.test(String(e.text || '')));
            if (rh) { const need = +/\{(\d+)\}/.exec(String(rh.text))[1], spare = (g.available ? g.available() : 0) - (freeCastNow ? 0 : +obj.def.mv || 0);
              let ok2 = true; try { ok2 = !t.subject || F.matches(h, Object.assign({}, t.subject, { controller: null }), obj, o, obj) !== false; } catch (_) { ok2 = true; }
              if (ok2 && spare < need) n += (+rh.n.value || 1) * theirDrawToll(h);
              continue; }
            // (a305 seed-77305 g40, Aeronaut Admiral cast at 3 life into an opponent's Norin the Wary, "When a player casts a spell …,
            // exile Norin. Return it to the battlefield … at the beginning of the next end step", beside its General Kreat, the
            // Boltbringer, "Whenever another creature you control enters, General Kreat deals 1 damage to each opponent", and Ojer
            // Axonil, Deepest Might): the creature's return sets off its controller's enters drains on us this turn
            const es = r.a.effects || [];
            if (h.isCreature(o) && es.some(e => e && e.op === 'exile' && !e.condition && e.target && e.target.object && e.target.object.or_self) && es.some(e => e && e.op === 'reanimate' && e.target && e.target.object && e.target.object.or_self)) {
              n += theirEnterToll(g, h, o); continue; }
          }
          if (!hits.length) {
            if (!(r.a.effects || []).some(e => e && e.op === 'modal' && e.rd && e.rd.by === 'discard')) continue;
            const m = /\b(?:that player|they) loses? (\d+) life unless (?:that player|they) discards?\b/i.exec(String(o.def.text || ''));
            // (mix121, Electric Revelation flashed back at 2 life with one card in hand: "As an additional cost to cast this spell, discard a
            // card"): the cards the cast's own discard cost takes leave the hand first
            let costDisc = 0; try { const RCo = require('./read/cost'); for (const ac of obj.def.additional || []) { const rr = RCo.additional(ac, obj.def); if (rr && rr.kind === 'discard' && !rr.optional) costDisc += +rr.n || 1; } } catch (_) { costDisc = 0; }
            if (!m || g.you.hand.filter(x => x !== obj).length - costDisc > 0) continue;
            let ok2 = true; try { ok2 = castSubOk(h, r, o, obj, g); } catch (_) { ok2 = true; }
            if (ok2) n += +m[1];
            continue;
          }
          // (house40: beside Vito, Thorn of the Dusk Rose, "Whenever you gain life, target opponent loses that much life": the drain's
          // gain is lost again, by us at worst)
          const amp = h.bf.some(x => !x.phasedOut && (x.def.triggers || []).some(q => q.a && q.a.trigger && q.a.trigger.event === 'lifegain' && q.a.trigger.controller_scope === 'you' && (q.a.effects || []).some(y => y && y.op === 'lose_life' && y.target && /opponent/.test(String(y.target.who || '')) && y.n && /\bthat much\b/.test(String(y.n.formula || '')))));
          let ok = true;
          // (mix59, Scytheclaw Raptor "if it's not their turn": "their" is the caster's, judged from our seat)
          // (a333 g9, Hearthborn Battler: the data's condition "a player casts their second spell each turn" restates the trigger's head,
          // which castSubOk judges with this cast's place among the caster's spells)
          const headCond = t.condition && /^(?:a player|an opponent|you) casts? (?:their|your) (?:first|second|third|fourth|fifth) spell each turn$/i.test(String(t.condition.text || '').trim());
          try { ok = castSubOk(h, r, o, obj, g) && (!t.condition || headCond || F.condition(/\btheir\b/i.test(String(t.condition.text || '')) ? g : h, t.condition, { src: o }) !== false); } catch (_) { ok = true; }
          // (mix147: the data's metric "mana_spent<mana_value": true of a cast spending nothing with a mana value above 0, false of one paid in full)
          if (t.condition && String(t.condition.metric || '').replace(/\s+/g, '') === 'mana_spent<mana_value') { let sj = true; try { sj = castSubOk(h, r, o, obj, g); } catch (_) { sj = true; } ok = sj && freeCastNow && (+obj.def.mv || 0) > 0; }
          // (mix190 g41, Valgavoth cast free off its own Knowledge Pool at 7 life beside its own Roiling Vortex, "if no mana was spent to
          // cast that spell, this enchantment deals 5 damage to that player", and Tokka & Rahzar): a free cast, or a spell costing {0}
          if (t.condition && /^if no mana was spent to cast (?:that spell|it)$/i.test(String(t.condition.text || '').trim())) { let sj = true; try { sj = castSubOk(h, r, o, obj, g); } catch (_) { sj = true; }
            // (a353 g24, Surgical Skullbomb cast at 2 life for {0} under its own Etherium Sculptor, "Artifact spells you cast cost {1} less",
            // into an opponent's Roiling Vortex): a cast whose cost the reductions take to nothing spends no mana either
            const cut0 = () => { if (obj.zone !== 'hand' || !g.spellCost) return false; let c = null; try { c = g.spellCost(obj, 'hand'); } catch (_) { c = null; } return !!c && !c.x && (c.generic || 0) === 0 && !(c.pips || []).length; };
            const zero = (!!obj.def.cost && (+obj.def.mv || 0) === 0 && !obj.def.cost.x) || cut0(); ok = sj && (freeCastNow || zero); }
          // (house39, Beast Within at 2 life into Shadow in the Warp: "their first noncreature spell each turn"): words the cast reader
          // reads (rd.nth), judged by its spellFits (a first spell of that kind counted whether or not one was cast before)
          if (!ok && t.subject && t.subject.text) { try { const RC = require('./read/trigger_cast_spell'), rc = RC.read(r, o.def); if (rc && !rc.unread && rc.nth && rc.nth.f && !rc.nth.not && !rc.nth.table && rc.nth.n === 1) ok = !!RC.spellFits(g, rc.nth.f, { def: obj.def }, o, F); } catch (_) { /* as F.matches said */ } }
          // (mix120, Swiftfoot Boots cast at 2 life as the turn's second spell under an opponent's Curse of Shaken Faith, "a spell other than
          // the first spell they cast each turn"): the cast reader's "other than the first" (rd.nth.not), judged on our spells this turn
          if (!ok) { try { const RC = require('./read/trigger_cast_spell'), rc = RC.read(r, o.def); if (rc && !rc.unread && rc.nth && rc.nth.not && rc.nth.n === 1 && !rc.nth.table && (rc.who !== 'enchanted' || o.enchantsPlayer === g)) ok = (g.you.spellsThisTurn || 0) >= 1 && (!rc.nth.f || !!RC.spellFits(g, rc.nth.f, { def: obj.def }, o, F)); } catch (_) { /* as read */ } }
          if (ok) n += hits.reduce((k, e) => k + val(e) * (e.op === 'drain' && amp ? 2 : 1) + dmgAmp(h, e, o, g, e.n.kind === 'fixed' ? null : val(e)), 0);
        } } }
    // (house39, Angelic Destiny at 1 life: Sram, Senior Edificer's draw on the cast, under an opponent's Scrawling Crawler "Whenever an
    // opponent draws a card, that player loses 1 life"): what each of our draws costs, times the draws this cast sets off (the
    // spell's own fixed draws of ours, our permanents' cast triggers that draw)
    const per = drawToll(g);
    if (per > 0) {
      let draws = 0;
      // (house77, Ancestral Vision: "Target player draws three cards", the AI's own draw)
      for (const e of spellEffects(obj.def)) if (e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you' || e.target.who === 'target_player') && e.n && e.n.kind === 'fixed') draws += +e.n.value || 0;
      // (mix213 g31, Finale of Revelation cast for X=9 at 1 life under an opponent's Razorkin Needlehead: "Draw X cards"): a draw of X of
      // ours, at the X our mana pays (Game#castable, asked as handCast asks it)
      if (spellEffects(obj.def).some(e => e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'x')) {
        let x = +obj.castX || 0;
        if (!x && obj.zone === 'hand') { const was = g._xCapAsk; g._xCapAsk = true; try { const inf = g.castable(obj, 'hand'); x = inf ? +inf.x || 0 : 0; } catch (_) { x = 0; } finally { g._xCapAsk = was; } }
        draws += x; }
      // (mix195 g15, Nasty End at 3 life sacrificing its legendary commander under an opponent's Scrawling Crawler: "Draw two cards. If the
      // sacrificed creature was legendary, draw three cards instead."): a branch's fixed draw "instead" is counted as the draw, at worst
      for (const e of spellEffects(obj.def)) if (e && e.op === 'branch' && /\binstead\b/i.test(String(e.text || '')) && (e.sub || []).length && e.sub.every(x => x && x.op === 'draw' && !x.condition && (!x.target || x.target.who === 'you') && x.n && x.n.kind === 'fixed'))
        draws = Math.max(draws, e.sub.reduce((k, x) => k + (+x.n.value || 0), 0));
      // (mix199 g1, Rishkar's Expertise cast from exile at 18 life beside its own Nalfeshnee, "Whenever you cast a spell from exile, copy
      // it", under an opponent's Sheoldred, the Apocalypse): "draw cards equal to the greatest power among creatures you control" at our
      // board's greatest power, and each copy our cast triggers make of the spell draws again
      for (const e of spellEffects(obj.def)) if (e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'variable' && /^the greatest power among creatures you control$/i.test(String(e.n.formula || '').trim()))
        draws += g.bf.filter(o => g.isCreature(o)).reduce((m, o) => Math.max(m, g.chars(o).power || 0), 0);
      let spc = 0; if (draws > 0 && !obj.def.isPermanent) for (const src of g.bf) { if (src.phasedOut || src.neutered) continue;
        for (const rec of src.def.triggers || []) { const t = rec.a && rec.a.trigger; if (!t || t.event !== 'cast_spell' || t.controller_scope === 'opponent' || t.condition) continue;
          const cp = (rec.a.effects || []).filter(e => e && e.op === 'copy_spell' && !e.condition && (e.rd ? e.rd.may === false && e.rd.what === 'spell' : !optional(rec, e))); if (!cp.length) continue;
          const fit = castSubFits(g, rec, src, obj);
          if (fit) spc += cp.length; } }
      draws *= 1 + spc;
      // (mix198 g33): an "each player draws" spell's draws, ours and each opponent's, with the draws our draw triggers add (drawChain)
      const eachDr = spellEffects(obj.def).filter(e => e && e.op === 'draw' && !e.condition && e.target && e.target.who === 'each_player' && e.n && e.n.kind === 'fixed').reduce((k, e) => k + (+e.n.value || 0), 0);
      draws += eachDr;
      // (a333 g28, Queen Marchesa cast at 2 life, "When Queen Marchesa enters, you become the monarch", under an opponent's Princess
      // Irulan Corrino, "Whenever an opponent draws their second card each turn, they lose 2 life"): the monarch's end-step draw (724.2)
      if (!g.you.monarch) { const mon = es => (es || []).some(e => e && e.op === 'become_monarch' && !e.condition && (!e.target || e.target.who === 'you'));
        if (obj.def.isPermanent ? (obj.def.triggers || []).some(rec => { const t = rec.a && rec.a.trigger; return !!t && t.event === 'etb' && !t.condition && (t.subject || {}).or_self && mon(rec.a.effects); }) : mon(spellEffects(obj.def))) draws += 1; }
      // (a343 g19, Sphinx of the Second Sun cast in the first main phase at 3 life, "At the beginning of each of your postcombat main phases,
      // there is an additional beginning phase after this phase", under an opponent's Nekusar, the Mindrazer and Spiteful Visions): that
      // beginning phase's draw step draws this turn
      if (obj.def.isPermanent && g.table.active === g && g.phase === 'main1' && (obj.def.triggers || []).some(rec => (rec.a.effects || []).some(e => e && e.op === 'extra_turn' && /\badditional beginning phase\b/i.test(String(e.text || ''))) && /^at the beginning of each of your postcombat main phases?\b/i.test(String(rec.a.text || '').trim()))) draws += 1;
      // (mix73, Guardian Project cast at 1 life as the turn's second spell beside its own Rammas Echor, "Whenever you cast your second
      // spell each turn, draw a card", under an opponent's Underworld Dreams): a trigger whose condition only restates an nth counts too
      for (const src of g.bf) for (const rec of src.def.triggers || []) { const t = rec.a && rec.a.trigger; if (!t || t.event !== 'cast_spell' || t.controller_scope === 'opponent') continue;
        const dr = (rec.a.effects || []).filter(e => e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed'); if (!dr.length) continue;
        let fit = false;
        if (t.condition) { let rc = null; try { rc = require('./read/trigger_cast_spell').read(rec, src.def); } catch (_) { rc = null; } if (!(rc && rc.condRead)) continue; fit = ownCastFits(g, rec, src, obj); }
        else { let rc = null; try { rc = require('./read/trigger_cast_spell').read(rec, src.def); } catch (_) { rc = null; }
          // (a303 game 3, Jori En, Ruin Diver: "your second spell each turn" in the subject): the nth counts this cast, not the casts before it
          if (rc && rc.nth) fit = ownCastFits(g, rec, src, obj);
          else fit = castSubFits(g, rec, src, obj); }
        if (fit) draws += dr.reduce((k, e) => k + (+e.n.value || 0), 0); }
      // (house43, Zopandrel cast at 1 life: Elemental Bond's "Whenever a creature you control with power 3 or greater enters, draw a
      // card" under an opponent's Sheoldred): a permanent's own enters draws, and our permanents' enters triggers that take it
      if (obj.def.isPermanent) for (const src of [obj].concat(g.bf)) for (const rec of src.def.triggers || []) { const t = rec.a && rec.a.trigger; if (!t || t.event !== 'etb' || t.controller_scope === 'opponent' || t.condition) continue;
        const sub = t.subject || {}; if (src === obj ? !sub.or_self : (sub.or_self && !sub.types)) continue;
        const dr = (rec.a.effects || []).filter(e => e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' && !optional(rec, e)); if (!dr.length) continue;
        let fit = src === obj; if (!fit) try { fit = F.matches(g, Object.assign({}, sub, { zone: null }), obj, src, obj); } catch (_) { fit = false; }
        if (fit) draws += dr.reduce((k, e) => k + (+e.n.value || 0), 0); }
      // (mix195 g33, Emperor Mihail II cast at 3 life beside its own Deeproot Waters, "Whenever you cast a Merfolk spell, create a 1/1 blue
      // Merfolk creature token", Reflections of Littjara, "copy it", and Kindred Discovery (Merfolk), under an opponent's Razorkin Needlehead):
      // the creature tokens and copies of this spell our own cast triggers make enter too, and our enters-draw triggers take them
      if (obj.def.isPermanent) {
        const etbDraws = o2 => g.bf.reduce((k, src) => k + (src.def.triggers || []).reduce((q, rec) => { const t = rec.a && rec.a.trigger; if (!t || t.event !== 'etb' || t.controller_scope === 'opponent' || t.condition) return q;
          const sub = t.subject || {}; if (sub.or_self && !sub.types) return q;
          const dr = (rec.a.effects || []).filter(e => e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' && !optional(rec, e)); if (!dr.length) return q;
          let fit = false; try { fit = F.matches(g, Object.assign({}, sub, { zone: null }), o2, src, o2) !== false; } catch (_) { fit = false; }
          return fit ? q + dr.reduce((z, e) => z + (+e.n.value || 0), 0) : q; }, 0), 0);
        for (const src of g.bf) for (const rec of src.def.triggers || []) { const t = rec.a && rec.a.trigger; if (!t || t.event !== 'cast_spell' || t.controller_scope === 'opponent' || t.condition) continue;
          if (!castSubFits(g, rec, src, obj)) continue;
          for (const e of rec.a.effects || []) { if (!e || e.condition || optional(rec, e)) continue;
            const k = e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : e.n ? 0 : 1; if (!k) continue;
            if (e.op === 'copy_spell') draws += k * etbDraws(obj);
            else if (e.op === 'create_token' && e.token && /\bcreature\b/i.test(String(e.token.types || ''))) { let tok = null; try { tok = { def: require('./cards').tokenDef(e.token), zone: 'battlefield', home: g, isToken: true, counters: {} }; } catch (_) { tok = null; } if (tok && tok.def) draws += k * etbDraws(tok); } } }
      }
      n += per * drawChain(g, draws, eachDr);
    }
    return n;
  };
  // mix210 g7 (Izoni, Thousand-Eyed: Wight of the Reliquary's "Sacrifice another creature" with an empty library beside its own
  // Moldervine Reclamation, "Whenever a creature you control dies, you gain 1 life and draw a card"): the fixed draws our dies
  // triggers take when o2, a creature of ours, dies
  const dieDraws = (g, o2) => g.bf.reduce((k, src) => src.phasedOut || src.neutered ? k : k + (src.def.triggers || []).reduce((q, r) => { const t = r.a && r.a.trigger; if (!t || t.event !== 'dies' || t.condition || t.once_each_turn || t.controller_scope === 'opponent') return q;
    const sub = t.subject || {}; if (sub.or_self && !(sub.types || []).length && src !== o2) return q;
    const dr = (r.a.effects || []).reduce((z, x) => z + (x && x.op === 'draw' && !x.condition && !optional(r, x) && (!x.target || x.target.who === 'you') && x.n && x.n.kind === 'fixed' ? +x.n.value || 0 : 0), 0); if (!dr) return q;
    // (a348 game 26, Robot Domination: "creature cards put into your graveyard from anywhere": a card of ours, never a token)
    const anyGy = /^creature cards? (?:is |are )?put into your graveyard from anywhere$/.test(String(sub.text || '')); if (anyGy && o2.isToken) return q;
    let fit = src === o2 && !!sub.or_self; if (!fit) try { fit = F.matches(g, Object.assign({}, sub, { zone: null }, anyGy ? { text: null } : {}), o2, src, o2) === true; } catch (_) { fit = false; }
    return fit ? q + dr : q; }, 0), 0);
  // house42 (Putrefy at 1 life into an opponent's Poison-Tip Archer, "Whenever another creature dies, each opponent loses 1 life"):
  // what one creature of theirs dying costs us, from other players' dies triggers whose words take it (Blood Artist's drain may aim at us)
  // (mix192 g33, Organic Extinction cast at 6 life killing five of an opponent's creatures beside its Elas il-Kor, Sadistic Pilgrim and
  // Marionette Apprentice, "each opponent loses 1 life"): with `wipe`, each opponent's death triggers count once per creature of
  // theirs the spell destroys
  const deathToll = (g, wipe) => {
    if (!g.table) return 0;
    let n = 0, allK = null;
    // a305 g50 (Hour of Revelation at 22 life killing sixteen creatures around an opponent's Poison-Tip Archer, "Whenever another
    // creature dies, each opponent loses 1 life", and Blood Artist): a trigger on any creature dying counts every creature the wipe kills
    const all = () => allK != null ? allK : (allK = g.table.games.reduce((s, x) => s + (x.eliminated ? 0 : wipe(x)), 0));
    for (const h of g.table.games) { if (h.eliminated) continue;
      const k0 = h === g || !wipe ? 1 : wipe(h); if (!k0 && !(wipe && all())) continue;   // a1 (mix192 g33): an opponent's drains, once per creature of theirs our wipe kills
      // (a306 seed-99406 g57, an opponent's Sephiroth, One-Winged Angel emblem, "Whenever a creature dies, target opponent loses 1 life
      // and you gain 1 life"): an emblem's dies triggers too
      const ems = (h.emblems || []).filter(em => em && em.obj && em.obj.def && (() => { try { return !h.emblemLive || h.emblemLive(em); } catch (_) { return true; } })()).map(em => em.obj);
      for (const o of ems.length ? h.bf.concat(ems) : h.bf) { if (o.phasedOut) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'dies' || t.condition || t.once_each_turn) continue;
          const sub = t.subject || {}; if ((h === g ? sub.controller === 'you' || sub.or_self : sub.controller === 'opp') || (sub.types && sub.types.length && !sub.types.some(x => x === 'creature' || x === 'permanent'))) continue;
          // mix188 g27 (Generous Gift at 1 life on an opponent's Kemba, beside our own Life Insurance, "Whenever a nontoken creature dies,
          // you lose 1 life and create a Treasure token"): our own dies triggers' loss of our life
          const k = h === g || !wipe || sub.controller === 'you' ? k0 : all();
          if (h === g) { for (const e of r.a.effects || []) if (e && e.op === 'lose_life' && !e.condition && e.n && e.n.kind === 'fixed' && (!e.target || e.target.who === 'you')) n += +e.n.value || 0; continue; }
          for (const e of r.a.effects || []) if (e && (e.op === 'lose_life' || e.op === 'drain' || e.op === 'damage') && !e.condition && e.n && e.n.kind === 'fixed' && e.target && /^(?:each_opponent|target_player|target_opponent|each_player|any)$/.test(String(e.target.who || '')) && !(e.op === 'damage' && e.target.object)) {
            n += (+e.n.value || 0) * k;
            // (a306 seed-99306 g75, Reactor Raid's creature sacrifice at 2 life into an opponent's Blood Artist, "target player loses 1 life
            // and you gain 1 life", beside its Vito, Thorn of the Dusk Rose, "Whenever you gain life, target opponent loses that much
            // life"): the drain's gain comes back at us too
            if (e.op === 'drain') { const gb = gainBack(h); n += k * ((+e.n.value || 0) * gb.per + gb.fixed); } }
          // a306 g16 (Force of Despair at 3 life killing our own manifested card under an opponent's Thieving Amalgam, "Whenever a
          // creature you control but don't own dies, its owner loses 2 life"): "its owner" is us, once per creature of ours it holds that dies
          for (const e of r.a.effects || []) if (e && (e.op === 'lose_life' || e.op === 'drain') && !e.condition && e.n && e.n.kind === 'fixed' && e.target && e.target.who === 'owner') {
            const ours = o => !!o.stolen && o.stolen.from === g;
            const m = wipe ? wipe(h, ours) : (h.bf.some(o => !o.phasedOut && h.isCreature(o) && ours(o)) ? 1 : 0);
            n += (+e.n.value || 0) * m; } } } }
    return n;
  };
  // mix205 g18 (Kiki-Jiki, Mirror Breaker's copy at 1 life, "Sacrifice it at the beginning of the next end step", under an opponent's
  // Massacre Wurm, "Whenever a creature an opponent controls dies, that player loses 2 life"): what one creature of OURS dying costs us,
  // from other players' dies triggers about their opponents' creatures
  const ownDeathToll = g => {
    if (!g.table) return 0;
    let n = 0;
    for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'dies' || t.condition || t.once_each_turn) continue;
          const sub = t.subject || {}; if (sub.controller !== 'opp' || (sub.types && sub.types.length && !sub.types.some(x => x === 'creature' || x === 'permanent'))) continue;
          for (const e of r.a.effects || []) if (e && (e.op === 'lose_life' || e.op === 'damage') && !e.condition && e.n && e.n.kind === 'fixed' && e.target && (e.target.who === 'controller' || /\bthat player\b/i.test(String(r.a.text || ''))) && !e.target.object) n += +e.n.value || 0; } } }
    return n;
  };
  // mix58 (H.E.R.B.I.E. Scout Unit and Doomwake Giant cast at 1 life into an opponent's Suture Priest, "Whenever a creature enters the
  // battlefield under an opponent's control, you may have that player lose 1 life"): what one creature of ours entering costs us
  // house89 g90 (Flux Channeler cast at 1 life into an opponent's Authority of the Consuls, "Whenever a creature an opponent controls
  // enters, you gain 1 life", beside its Vito, Thorn of the Dusk Rose, "Whenever you gain life, target opponent loses that much life"):
  // what h's life gain costs us, { per: each life it gains, fixed: each time it gains }, at worst we are its target
  const gainBack = h => { const out = { per: 0, fixed: 0 };
    for (const o of h.bf) { if (o.phasedOut) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'lifegain' || t.controller_scope !== 'you' || t.condition || t.once_each_turn || (t.subject && t.subject.controller && t.subject.controller !== 'you')) continue;
        for (const e of r.a.effects || []) { if (!e || (e.op !== 'lose_life' && e.op !== 'damage') || e.condition || !e.n || !e.target || !/^(?:target_opponent|each_opponent|target_player|each_player|any)$/.test(String(e.target.who || '')) || (e.target.object && (e.target.object.types || []).length)) continue;
          if (e.n.kind === 'fixed') out.fixed += +e.n.value || 0; else if (/^that much(?: life)?$/i.test(String(e.n.formula || '').trim())) out.per += 1; } } }
    return out; };
  // mix154 g22 (Threefold Thunderhulk cast at 2 life into an opponent's Gideon the Oathless, "Whenever a creature an opponent controls
  // enters, Gideon deals 1 damage to that player", beside its Panharmonicon): h's etb triggers happen again for each of its
  // "triggers an additional time" statics that fits the creature entering
  const etbTimes = (g, h, obj) => { if (!obj) return 1; let k = 1;
    try { const TE = require('./read/trigger_etb'); for (const x of (h.rules().triggerExtra || [])) if (!x.dying && TE.extraFits(g, x, obj, false, F)) k++; } catch (_) { /* once */ }
    return k; };
  const ONE_OBJ_OPS = new Set(['attach', 'destroy', 'exile', 'sacrifice_forced', 'bounce', 'gain_control']);   // (wantsPayFor: a copy of these on the same object adds nothing)
  // (a819 g6, Slimefoot and Squee cast at 10 life into an opponent's Rampaging Ferocidon beside Ojer Axonil, "that source deals damage
  // equal to Ojer Axonil's power instead"): the creature and the creature tokens its own enters trigger makes, each one entering
  const selfEtbKin = (g, obj) => { let k = 1; if (!obj || !obj.def) return k;
    for (const r of obj.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'etb' || t.condition || !(t.subject && t.subject.or_self)) continue;
      for (const e of r.a.effects || []) if (e && e.op === 'create_token' && !e.condition && !optional(r, e) && e.token && /\bcreature\b/i.test(String(e.token.types || '')) && (!e.n || e.n.kind === 'fixed')) k += e.n ? +e.n.value || 0 : 1; }
    return k; };
  const enterToll = (g, obj) => {
    if (!g.table) return 0;
    let n = 0;
    for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      let gb = null; const times = etbTimes(g, h, obj), n0 = n;
      for (const o of h.bf) { if (o.phasedOut) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'etb' || t.condition || t.once_each_turn || (t.controller_scope !== 'opponent' && t.controller_scope !== 'any')) continue;
          const sub = t.subject || {}; if (sub.controller === 'you' || (sub.types && sub.types.length && !sub.types.some(x => x === 'creature' || x === 'permanent'))) continue;
          for (const e of r.a.effects || []) if (e && e.op === 'gain_life' && !e.condition && e.n && e.n.kind === 'fixed' && (!e.target || e.target.who === 'you') && +e.n.value > 0) { gb = gb || gainBack(h); n += (+e.n.value) * gb.per + gb.fixed; }
          // (mix158 g1, Rampaging Ferocidon: "to that creature's controller", rd.player evt_ctl)
          for (const e of r.a.effects || []) if (e && (e.op === 'lose_life' || e.op === 'drain' || e.op === 'damage') && !e.condition && e.n && e.n.kind === 'fixed' && e.rd && (e.rd.who === 'that' || e.rd.player === 'evt' || e.rd.who === 'evt' || e.rd.player === 'evt_ctl')) { const v = +e.n.value || 0; let m = v; if (e.op === 'damage' && v > 0) { try { m = g.modDamage(v, o, { to: g }); } catch (_) { m = v; } if (!(m >= 0)) m = v; } n += m; } } }
      n = n0 + (n - n0) * times * selfEtbKin(g, obj); }
    return n;
  };
  // mix180 g17 (a land played at 2 life into an opponent's Zo-Zu the Punisher, "Whenever a land enters, Zo-Zu deals 2 damage to that
  // land's controller"; Ankh of Mishra): the fixed damage or life loss a land of ours entering costs us from every player's landfall
  const landToll = g => {
    let n = 0;
    for (const h of g.table ? g.table.games.filter(x => !x.eliminated) : [g]) for (const o of h.bf) { if (o.phasedOut || o.neutered) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'landfall' || t.condition || t.once_each_turn) continue;
        const ctl = (t.subject || {}).controller || (t.controller_scope === 'you' ? 'you' : t.controller_scope === 'opponent' ? 'opp' : 'any');
        if (h === g ? ctl === 'opp' : ctl === 'you') continue;
        // (a531 g20, a Forest played at 1 life into an opponent's Polluted Bonds, "that player loses 2 life and you gain 2 life"): an
        // opponent's drain of the land's controller too
        for (const e of r.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life' || (e.op === 'drain' && h !== g)) && !e.condition && e.n && e.n.kind === 'fixed' && e.target && !e.target.object && (e.target.who === 'controller' || (h === g && e.target.who === 'you')) && !optional(r, e)) n += (+e.n.value || 0) + dmgAmp(h, e, o, g);   // (a537 g33, a539 g25: Zo-Zu's 2 beside Torbran's +2, dmgAmp)
        // (a306 seed-77306 g100, a land played at 1 life beside our own Nissa, Leyline Tamer, "Landfall — Whenever a land you control
        // enters, draw a card", under an opponent's Scrawling Crawler, "Whenever an opponent draws a card, that player loses 1 life"):
        // our landfall's own draws pay the draw tolls
        if (h === g) for (const e of r.a.effects || []) if (e && e.op === 'draw' && !e.condition && e.n && e.n.kind === 'fixed' && (!e.target || e.target.who === 'you') && !optional(r, e)) n += (+e.n.value || 0) * drawToll(g);
        // (a583 g4, Flubs, the Fool: "Whenever you play a land …, draw a card if you have no cards in hand. Otherwise, discard a card"):
        // our landfall's own discard, with a card still in hand once the land is played, pays the discard tolls
        if (h === g && g.you.hand.filter(c => c && c.def && !c.def.isLand).length + Math.max(0, g.you.hand.filter(c => c && c.def && c.def.isLand).length - 1) > 0) for (const e of r.a.effects || []) {
          const subs = e && e.op === 'branch' && /^otherwise$/i.test(String((e.condition && e.condition.text) || '').trim()) ? (e.sub || []) : e && !e.condition ? [e] : [];
          for (const x of subs) if (x && x.op === 'discard' && !x.condition && x.n && x.n.kind === 'fixed' && (!x.target || x.target.who === 'you') && !optional(r, x)) n += (+x.n.value || 0) * discardToll(g); } } }
    return n;
  };
  // the fixed damage or life loss a permanent's own dies trigger aims at an opponent (us, at worst) or at each player
  // (house54, Mortify at 3 life on Rapacious Guest, "When this creature leaves the battlefield, target opponent loses life equal to its
  // power"): a leaves trigger too (the only kind an exile or bounce sets off), and "its power" read off the permanent
  const deathBlow = (o, ltbOnly) => {
    let n = 0;
    for (const r of (o.def && o.def.triggers) || []) { const t = r.a && r.a.trigger; if (!t || !(t.event === 'ltb' || (t.event === 'dies' && !ltbOnly)) || t.condition || !(t.subject && t.subject.or_self)) continue;
      for (const e of r.a.effects || []) { if (!(e && (e.op === 'damage' || e.op === 'lose_life' || e.op === 'drain') && !e.condition && e.n && e.target && /^(?:target_opponent|each_opponent|target_player|each_player|any)$/.test(String(e.target.who || '')))) continue;
        if (e.n.kind === 'fixed') n += +e.n.value || 0;
        // (mix120, Feed the Swarm on Juri, Master of the Revue at 13 life: "it deals damage equal to its power to any target", power 11+)
        else if (/^(?:equal to )?(?:its|this creature's) power$/i.test(String(e.n.formula || '').trim())) { try { n += Math.max(0, (o.home || o.ctl || { chars: () => ({ power: +o.def.basePower || 0 }) }).chars(o).power || 0); } catch (_) { n += Math.max(0, +o.def.basePower || 0); } } } }
    return n;
  };
  // mix73 (Lobelia Sackville-Baggins cast at 1 life beside its own Carnival of Souls, "Whenever a creature enters, you lose 1 life"):
  // what one creature of ours entering costs us from our own enters triggers
  const ownEnterToll = g => {
    let n = 0;
    for (const o of g.bf) { if (o.phasedOut || o.neutered) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger;
        // (a329 g31, Umbral Collar Zealot cast at 1 life beside our own Guardian Project, "Whenever a nontoken creature you control
        // enters, if it doesn't have the same name as another creature you control or a creature card in your graveyard, draw a card",
        // under an opponent's Sheoldred, the Apocalypse): the draw an enters trigger makes pays the draw tolls; a same-name condition
        // is taken to hold
        const sameName = !!(t && t.condition && /same name/i.test(t.condition.text || ''));
        if (!t || t.event !== 'etb' || (t.condition && !sameName) || t.once_each_turn || t.controller_scope === 'opponent') continue;
        const sub = t.subject || {}; if (sub.or_self || sub.other === false || sub.controller === 'opp' || (sub.types && sub.types.length && !sub.types.some(x => x === 'creature' || x === 'permanent')) || (!sub.types || !sub.types.length)) continue;
        for (const e of r.a.effects || []) { if (!e || e.condition || !e.n || e.n.kind !== 'fixed' || optional(r, e)) continue;
          if (!sameName && (e.op === 'lose_life' || e.op === 'damage') && e.target && e.target.who === 'you' && !e.target.object) n += +e.n.value || 0;
          else if (e.op === 'draw' && (!e.target || e.target.who === 'you')) { let d = 0; try { d = drawToll(g); } catch (_) { d = 0; } n += (+e.n.value || 0) * d; } } } }
    return n;
  };
  // the fixed damage or life loss other players' "whenever an opponent activates an ability of …" triggers deal us for activating one of obj's
  const actToll = (g, obj) => {
    if (!g.table || !obj || !obj.def) return 0;
    let n = 0;
    for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut || o.neutered) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'activates_ability' || (t.controller_scope !== 'opponent' && t.controller_scope !== 'any')) continue;
          if (t.condition && !/^if it isn'?t a mana ability$/i.test(String(t.condition.text || '').trim())) continue;
          const types = (t.subject && t.subject.types) || []; if (types.length && !types.some(x => x === 'permanent' || (x === 'creature' ? g.isCreature(obj) : obj.def.types.has(x)))) continue;
          for (const e of r.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life') && !e.condition && e.n && e.n.kind === 'fixed' && ((e.rd && (e.rd.player === 'evt' || e.rd.who === 'evt' || e.rd.who === 'that')) || (e.target && e.target.who === 'controller'))) n += (+e.n.value || 0) + dmgAmp(h, e, o, g); } } }
    return n;
  };
  // the creatures of h a "destroy all …" spell of ours destroys (none that is indestructible), or null when the spell destroys no such set
  const wipeOf = (g, obj) => { const es = spellEffects(obj.def).filter(e => e && e.op === 'destroy' && !e.condition && e.target && e.target.object && e.target.object.all && (e.target.object.types || []).some(x => x === 'creature' || x === 'permanent'));
    if (!es.length) return null;
    // (twin-a1 a775 g37, Fell the Mighty, "Destroy all creatures with power greater than target creature's power", a filter gap at every
    // seat's toll): the creatures above the least power in play, the aim the spell would take (sweepToll's power_floor)
    const floorOf = e => { if (!/^with power greater than target creature'?s power$/i.test(String(e.target.object.text || '').trim()) || !g.table) return null;
      const ps = g.bf.concat(g.foreignBf ? g.foreignBf() : []).filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g).isCreature(o)).map(o => (o.home || g).chars(o).power);
      return ps.length ? Math.min(...ps) : Infinity; };
    const floors = new Map(es.map(e => [e, floorOf(e)]));
    // (a835 game 19: Last One Standing, "Choose a creature at random, then destroy the rest", a filter gap at every seat's toll): the
    // words of the one spared at random (read/destroy.js 'rest') are no filter; the sweep's toll counts each creature
    const restOf = e => /^the rest, after one is chosen at random to survive$/i.test(String(e.target.object.text || '').trim());
    return (h, pred) => h.bf.filter(o => !o.phasedOut && h.isCreature(o) && (!pred || pred(o)) && !(h.chars(o).keywords || new Set()).has('indestructible') && es.some(e => { const fl = floors.get(e); if (fl != null) return h.chars(o).power > fl; try { return F.matches(h, Object.assign({}, e.target.object, { controller: null, zone: null }, restOf(e) ? { text: null } : {}), o, obj) !== false; } catch (_) { return false; } })).length; };
  // (a306 seed-99406 g82, The Elder Dragon War cast at 9 life beside our own Doomwake Giant, "Constellation — Whenever this creature or
  // another enchantment you control enters, creatures your opponents control get -1/-1 until end of turn", into an opponent's
  // Poison-Tip Archer among its X/1s): the opponents' creatures our own enters triggers shrink to death as this permanent enters
  const enterShrink = (g, obj) => { const d = obj && obj.def; if (!d || !d.isPermanent || d.isLand) return null; let k = 0;
    for (const o of g.bf) { if (o.phasedOut || o.neutered) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'etb' || t.condition || (t.controller_scope && t.controller_scope !== 'you')) continue;
        const sub = t.subject || {}; if (sub.controller && sub.controller !== 'you') continue; if (!(sub.types || []).length || !sub.types.some(x => d.types.has(x))) continue;
        for (const e of r.a.effects || []) if (e && e.op === 'pump' && !e.condition && e.pump && +e.pump.t < 0 && e.target && e.target.object && e.target.object.all && e.target.object.controller === 'opp' && (e.target.object.types || []).includes('creature')) k += -e.pump.t; } }
    if (!k) return null;
    return (h, pred) => h === g ? 0 : h.bf.filter(o => !o.phasedOut && h.isCreature(o) && (!pred || pred(o)) && h.chars(o).toughness - (o.damage || 0) <= k).length; };
  // (a541 g9, Big Game Hunter cast at 1 life, its enters trigger killing an opponent's creature beside their Funeral Room, "Whenever a
  // creature you control dies, each opponent loses 1 life": dead): a permanent whose own enters trigger must destroy a target creature,
  // with an opponent's creature there for it
  const etbKills = (g, d) => !!d && d.isPermanent && !!g.table && (d.triggers || []).some(r => r && r.a && r.a.trigger && r.a.trigger.event === 'etb' && !/\byou may\b/i.test(String(r.a.text || ''))
    && (r.a.effects || []).some(e => e && e.op === 'destroy' && !e.condition && e.target && e.target.object && !e.target.object.all && !e.target.up_to && (e.target.object.types || []).includes('creature') && e.target.object.controller !== 'you'))
    && g.livingOpps().some(p => p.game && p.game.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && p.game.isCreature(o)));
  const killsCreature = d => !d.isPermanent && spellEffects(d).some(e => e && ((e.op === 'destroy' && e.target && e.target.object && (e.target.object.types || []).some(x => x === 'creature' || x === 'permanent')) || shrinkOf(e) > 0 || ctrShrink(e)));
  // mix157 g36 (Copy Artifact copying Archaeomancer's Map at 1 life, "search your library for up to two basic Plains cards", under an
  // opponent's Ob Nixilis, Unshackled, "Whenever an opponent searches their library, that player sacrifices a creature … and loses 10
  // life"): the fixed life the opponents' search triggers take from us for one search of our library
  const searchToll = g => {
    if (!g.table) return 0;
    let n = 0;
    for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger;
          // (a603 g31, Hithlain Rope's search at 3 life under an opponent's River Song, "Whenever an opponent scries, surveils, or searches
          // their library, put a +1/+1 counter on River Song. Then River Song deals damage to that player equal to its power": filed as
          // scry_or_surveil): its power after the counters it puts on itself first
          if (t && t.event === 'scry_or_surveil' && !t.condition && !t.once_each_turn && (t.controller_scope === 'opponent' || t.controller_scope === 'any') && /\bsearch(?:es)? their library\b/i.test(String(r.a.text || ''))) {
            let up = 0; for (const e of r.a.effects || []) { if (!e || e.condition) continue;
              if (e.op === 'put_counter' && e.counter_kind === '+1/+1' && e.target && e.target.object && e.target.object.or_self && e.n && e.n.kind === 'fixed') up += +e.n.value || 0;
              else if (e.op === 'damage' && e.n && e.n.kind === 'variable' && /^(?:equal to )?(?:its|this creature's) power$/i.test(String(e.n.formula || '').trim()) && /\bthat player\b/i.test(String(e.text || r.a.text || ''))) { let pw = 0; try { pw = h.chars(o).power || 0; } catch (_) { pw = 0; } n += Math.max(0, pw + up); } }
            continue; }
          if (!t || t.event !== 'searches_library' || t.condition || t.once_each_turn || (t.controller_scope !== 'opponent' && t.controller_scope !== 'any')) continue;
          for (const e of r.a.effects || []) if (e && (e.op === 'lose_life' || e.op === 'damage' || e.op === 'drain') && !e.condition && e.n && e.n.kind === 'fixed' && e.rd && (e.rd.who === 'that' || e.rd.who === 'that_player' || e.rd.player === 'evt' || e.rd.who === 'evt')) n += +e.n.value || 0; } } }
    return n;
  };
  // mix180 g38 (Airbender Ascension's enters exile cast at 1 life beside our own Ketramose, the New Dawn, "Whenever one or more cards are
  // put into exile from graveyards and/or the battlefield during your turn, you draw a card and lose 1 life"): the fixed life our own
  // exile triggers take from us for a card this cast exiles (from the battlefield or a graveyard)
  const exileToll = g => {
    const TEXL = require('./read/trigger_exiled'), probe = { def: { name: '', types: new Set(['creature']), subLc: [], colors: [] }, isToken: false };
    let n = 0;
    for (const o of g.bf) { if (o.phasedOut || o.neutered) continue;
      for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'exiled' || r.keyword) continue;
        let hit = false; try { const rd = TEXL.read(r, o.def); hit = !!rd && !rd.unread && !rd.dup && rd.form === 'cards' && !!TEXL.fits(g, rd, { obj: probe, from: 'battlefield', by: g, controller: 'opp', event: 'exiled' }, o, F); } catch (_) { hit = false; }
        if (hit) for (const e of r.a.effects || []) if (e && (e.op === 'lose_life' || e.op === 'damage') && !e.condition && e.n && e.n.kind === 'fixed' && e.target && e.target.who === 'you' && !e.target.object && !optional(r, e)) n += +e.n.value || 0; } }
    return n;
  };
  // The fixed damage or life loss an opponent's becomes-target triggers (read/trigger_becomes_target) deal us when our spell or ability
  // `sp` aims at their permanent `o` (a spell being cast is a spell, anything else an activated ability)
  const aimBlow = (g, o, sp, isSpell) => {
    const TBT = require('./read/trigger_becomes_target'), h = o.home; if (!h || h === g) return 0;
    const spell = sp && (isSpell || (g.casting && g.casting.obj === sp)) ? sp : null, entry = { spell, ability: spell ? null : 'activated', caster: g, copy: false, aimed: [o] };
    const evt = Object.assign({ obj: o, player: null, controller: 'opp', entry, log: [entry] }, entry);
    let n = 0;
    for (const s of h.bf) { if (s.phasedOut || s.neutered) continue;
      for (const r of s.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'becomes_target' || r.keyword) continue;
        let hit = false; try { const rd = TBT.read(r, s.def); hit = !!rd && !rd.unread && TBT.fits(h, rd, evt, s, F); } catch (_) { hit = false; }
        if (hit) for (const e of r.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life') && !e.condition && e.n && e.n.kind === 'fixed' && e.rd && (e.rd.player === 'evt' || e.rd.who === 'evt' || e.rd.who === 'that' || e.rd.who === 'that_player')) n += +e.n.value || 0; } }
    return n;
  };
  // (a831 game 8, Unsubstantiate at King of the Oathbreakers, "Whenever King of the Oathbreakers or another Spirit you control becomes the
  // target of a spell, it phases out": fizzled): an opponent's permanent that one of its controller's becomes-target triggers phases out
  // (or bounces, or blinks) the moment our spell or ability `sp` aims at it, so it dodges what we aim
  const aimDodge = (g, o, sp, isSpell) => {
    const TBT = require('./read/trigger_becomes_target'), h = o.home; if (!h || h === g) return false;
    const spell = sp && (isSpell || (g.casting && g.casting.obj === sp) || (sp.def && !sp.def.isPermanent && sp.zone !== 'battlefield')) ? sp : null, entry = { spell, ability: spell ? null : 'activated', caster: g, copy: false, aimed: [o] };
    const evt = Object.assign({ obj: o, player: null, controller: 'opp', entry, log: [entry] }, entry);
    for (const s of h.bf) { if (s.phasedOut || s.neutered) continue;
      for (const r of s.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'becomes_target' || r.keyword || t.condition) continue;
        const es = r.a.effects || []; if (!es.length || !es.every(e => e && e.op === 'phase_out' && !e.condition)) continue;
        let hit = false; try { const rd = TBT.read(r, s.def); hit = !!rd && !rd.unread && TBT.fits(h, rd, evt, s, F); } catch (_) { hit = false; }
        if (hit) return true; } }
    return false;
  };
  const exilesIn = es => (es || []).some(e => e && e.op === 'exile' && !e.condition && e.target && !['hand', 'library', 'stack'].includes((e.target.object || {}).zone));
  const exilesNow = d => { if (!d) return false; const ex = exilesIn;
    if (!d.isPermanent) return ex(spellEffects(d));
    return (d.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self && !r.a.trigger.condition && ex(r.a.effects)); };
  // does this card's cast (its own steps, or a permanent's own enters trigger) search our library, not by choice
  const searchesUs = d => { if (!d) return false; const mine = (rec, es) => (es || []).some(e => e && e.op === 'search_library' && !e.condition && !(rec && optional(rec, e)) && (!e.target || e.target.who === 'you'));
    if (!d.isPermanent) return mine(null, spellEffects(d));
    return (d.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self && !r.a.trigger.condition && mine(r, r.a.effects)); };
  const drawToll = g => {
    if (!g.table) return 0;
    let n = 0;
    // (a306 seed-55306 g46, Crushing Disappointment at 3 life beside our own Spiteful Visions, "Whenever a player draws a card, this
    // enchantment deals 1 damage to that player"): a permanent of ours whose draw trigger hits whichever player draws counts too
    for (const h of g.table.games) { if (h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'draw' || t.once_each_turn || (h === g ? t.controller_scope !== 'any' : (t.controller_scope !== 'opponent' && t.controller_scope !== 'any'))) continue;
          // (mix98, Kederekt Parasite: "Whenever an opponent draws a card, if you control a red permanent, you may have this creature
          // deal 1 damage to that player"): a condition counts while it holds for its controller
          // (a331 g38, Orcish Bowmasters: "whenever an opponent draws a card except the first one they draw in each of their draw steps"):
          // the draws weighed here are ones outside our draw step; (a333 g28, Princess Irulan Corrino: "Whenever an opponent draws their
          // second card each turn"): the next one we draw this turn
          if (t.condition) { let ok = false; try { ok = F.condition(h, t.condition, { src: o, evt: { drawStep: false, index: ((g.you && g.you.drawnThisTurn) || 0) + 1 } }) === true; } catch (_) { ok = false; } if (!ok) continue; }
          // mix181 g12 (Acrobatic Maneuver's draw at 1 life under an opponent's Curse of Fool's Wisdom, "Whenever enchanted player draws a
          // card, they lose 2 life and you gain 2 life"): a curse on us takes its fixed loss for each of our draws (its drain too)
          const onUs = !!o.enchantsPlayer && (o.enchantsPlayer.game || o.enchantsPlayer) === g, ench = e => onUs && e.target && ((e.target.object && e.target.object.text) === 'enchanted player' || e.target.who === 'enchanted_player');
          if (onUs && (t.subject || {}).text === 'enchanted player') { for (const e of r.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life' || e.op === 'drain') && !e.condition && e.n && e.n.kind === 'fixed' && ench(e)) n += (+e.n.value || 0) + (e.op === 'damage' ? dmgAmp(h, e, o, g) : 0); continue; }
          // (a331 g38, Orcish Bowmasters: "… deals 1 damage to any target"): an opponent's ping at any target may be aimed at us
          for (const e of r.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life') && !e.condition && e.n && e.n.kind === 'fixed' && ((e.rd ? (e.rd.player === 'evt' || e.rd.who === 'evt' || e.rd.who === 'that') : /\b(?:to that player|that player loses)\b/i.test(String(e.text || ''))) || (h !== g && e.op === 'damage' && e.target && e.target.who === 'any' && !e.target.object))) n += (+e.n.value || 0) + dmgAmp(h, e, o, g); } } }
    return n;
  };
  // mix198 g33 (Alexander, Ship's Fool's "Each player … draws a card" at 13 life with Illusionist's Bracers, beside its own Black Widow,
  // Agile Avenger and Trouble in Pairs, "Whenever an opponent draws their second card each turn, … you draw a card", under an
  // opponent's Kederekt Parasite): our draws from an action of ours, `own` of our own and `oppK` by each living opponent, with the
  // draws our draw triggers add (their heads as read/trigger_draw.js reads and judges them, numbered from this turn's draws);
  // a trigger with a condition beyond its head, a "may", or a count not fixed is not counted
  const drawChain = (g, own, oppK) => {
    // mix258 g13 (Rescue, Pepper Potts cast at 8 life beside its own Jarvis, "Whenever you cast a Hero spell, draw a card", and Reed Richards,
    // "The first time you would draw a card each turn … you draw four cards instead", under an opponent's Sheoldred, the Apocalypse): our
    // draw replacements make more of our draws (Game#rules drawMult / drawFirst, as Game#draw counts them)
    if (own > 0) { let r = null; try { r = g.rules(); } catch (_) { r = null; }
      if (r) own = own * (r.drawMult || 1) * (r.drawMultAll || 1) + (r.drawFirst || []).filter(f => f && f.obj && f.obj.drawFirstKey !== g.turnKey).reduce((k, f) => k + (f.n || 1) - 1, 0); }
    if (!g.table || (own <= 0 && oppK <= 0)) return Math.max(0, own);
    let TDR = null; try { TDR = require('./read/trigger_draw'); } catch (_) { return own; }
    const recs = [];
    for (const src of g.bf) { if (src.phasedOut || src.neutered) continue;
      for (const rec of src.def.triggers || []) { const t = rec.a && rec.a.trigger; if (!t || t.event !== 'draw' || rec.keyword) continue;
        const dr = (rec.a.effects || []).filter(e => e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' && !optional(rec, e)); if (!dr.length) continue;
        let rd = null; try { rd = TDR.read(rec, src.def); } catch (_) { rd = null; } if (!rd || rd.unread || (t.condition && !rd.condRead)) continue;
        recs.push({ src, rd, once: !!t.once_each_turn, n: dr.reduce((k, e) => k + (+e.n.value || 0), 0), fired: 0 }); } }
    if (!recs.length) return own;
    const hit = (r, evt) => { if (r.once && r.fired) return 0; let ok = false; try { ok = TDR.fits(g, r.rd, evt, r.src) === true; } catch (_) { ok = false; } if (!ok) return 0; r.fired++; return r.n; };
    let total = own;
    for (const p of g.livingOpps()) { const d0 = (p.game && p.game.you && p.game.you.drawnThisTurn) || 0; for (let i = 1; i <= oppK; i++) for (const r of recs) total += hit(r, { controller: 'opp', opp: p, index: d0 + i, drawStep: false }); }
    const d0 = g.you.drawnThisTurn || 0;
    for (let i = 1; i <= total && i <= 60; i++) for (const r of recs) total += hit(r, { controller: 'you', index: d0 + i, drawStep: false });
    return total;
  };
  // mix198 g33 (the same Bracers): the copies our "whenever an ability … is activated, copy that ability" triggers make of an activated
  // ability of obj (read/trigger_activates_ability.js judges the head)
  const actCopies = (g, obj, a) => {
    let RA = null; try { RA = require('./read/trigger_activates_ability'); } catch (_) { return 0; }
    const c = (a && a.cost) || {}, evt = { obj, controller: 'you', kind: null, mana: false, tap: !!c.tap };
    let n = 0;
    for (const src of g.bf) { if (src.phasedOut || src.neutered) continue;
      for (const rec of src.def.triggers || []) { const t = rec.a && rec.a.trigger; if (!t || t.event !== 'activates_ability') continue;
        const cp = (rec.a.effects || []).filter(e => e && e.op === 'copy_spell' && !e.condition && e.rd && e.rd.what === 'ability' && e.rd.may === false); if (!cp.length) continue;
        let ok = false; try { const rd = RA.read(rec); ok = !!rd && !rd.unread && RA.fits(g, rd, evt, src, F, 'activates_ability') === true; } catch (_) { ok = false; }
        if (ok) n += cp.length; } }
    return n;
  };
  // mix187 g20 (Megrim, "Whenever an opponent discards a card, this enchantment deals 2 damage to that player"; Liliana's Caress, "that
  // player loses 2 life"): the fixed damage or life loss one discard of ours costs, from other players' discard triggers
  const discardToll = g => {
    if (!g.table) return 0;
    let n = 0;
    for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'discard' || t.once_each_turn || (t.controller_scope !== 'opponent' && t.controller_scope !== 'any') || (t.subject || {}).controller === 'you') continue;
          if (t.condition) { let ok = false; try { ok = F.condition(h, t.condition, { src: o }) === true; } catch (_) { ok = false; } if (!ok) continue; }
          // (a583 g4, a land played at 2 life whose own Flubs, the Fool made us discard, under an opponent's Sangromancer, "Whenever an
          // opponent discards a card, you may gain 3 life", beside its Enduring Tenacity, "Whenever you gain life, target opponent loses
          // that much life"): their gain from our discard comes back at us (gainBack)
          for (const e of r.a.effects || []) if (e && e.op === 'gain_life' && !e.condition && e.n && e.n.kind === 'fixed' && (!e.target || e.target.who === 'you')) { const gb = gainBack(h); n += (+e.n.value || 0) * gb.per + gb.fixed; }
          if (!/\bthat player\b/i.test(String(r.a.text || ''))) continue;
          for (const e of r.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life') && !e.condition && e.n && e.n.kind === 'fixed') n += (+e.n.value || 0) + (e.op === 'damage' ? dmgAmp(h, e, o, g) : 0); } } }
    return n;
  };
  // mix187 g20 (Vilis's draws under Megrim and Liliana's Caress: some fourteen cards discarded at cleanup, 2 life each); the One Ring's
  // draws under an opponent's Bloodchief Ascension: in our own turn, the life the cleanup discard (514.1) will cost us with `extra` more
  // cards in hand than now, at what each discarded card costs (a discard punisher, a card put into our graveyard)
  const cleanupLoss = (g, extra) => {
    if (!g.table || g.table.active !== g || g.isHuman) return 0;
    const per = discardToll(g) + gyToll(g); if (!(per > 0)) return 0;
    const max = g.maxHandSize ? g.maxHandSize() : 7; if (!Number.isFinite(max)) return 0;
    return Math.max(0, g.you.hand.length + extra - max) * per;
  };
  // the cards an effect list draws us now (fixed, or a quantity read now: The One Ring's "a card for each burden counter")
  const ownDraws = (g, effs, src) => (effs || []).reduce((k, e) => { if (!e || e.op !== 'draw' || e.condition || !e.n || (e.target && e.target.who !== 'you')) return k;
    if (e.n.kind === 'fixed') return k + (+e.n.value || 0); let v = 0; try { v = F.quantity(g, e.n, { src, g }); } catch (_) { v = 0; } return k + (Number.isFinite(v) ? v : 0); }, 0);
  // house36 (Nazgûl cast at 6 life with three lands under an opponent's Manabarbs, "Whenever a player taps a land for mana, this
  // enchantment deals 1 damage to that player", and a Ghyrson Starn that made each of those 3): the fixed damage or life loss
  // tapping one land of ours for mana costs, from any player's tapped-for-mana triggers whose words take our lands
  const tapToll = g => {
    const games = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
    let n = 0;
    for (const h of games) for (const o of h.bf) { if (o.phasedOut) continue;
      for (const r of o.def.triggers || []) {
        const t = r.a && r.a.trigger; if (!t || t.event !== 'tapped_for_mana') continue;
        if (!(t.controller_scope === 'any' || (h !== g && t.controller_scope === 'opponent'))) continue;
        const sub = t.subject || {}; if (sub.types && sub.types.length && !sub.types.includes('land')) continue;
        if (h === g ? sub.controller === 'opp' : sub.controller === 'you') continue;
        // (a641 g21, Darksteel Plate equipped at 4 life tapping two lands under its own Manabarbs beside its own Furnace of Rath: dead): our
        // own source's damage to us, as Game#modDamage changes it
        const ownAmp = e => { if (h !== g || e.op !== 'damage') return 0; const v = +e.n.value || 0; let m = v; try { m = g.modDamage(v, o, { to: g }); } catch (_) { m = v; } return m > v ? m - v : 0; };
        for (const e of r.a.effects || []) if (e && (e.op === 'damage' || e.op === 'lose_life') && !e.condition && e.n && e.n.kind === 'fixed' && e.rd && (e.rd.player === 'evt' || e.rd.who === 'evt')) n += (+e.n.value || 0) + dmgAmp(h, e, o, g) + ownAmp(e);
      } }
    return n;
  };
  // mix160 g39 (Silumgar, the Drifting Death at 15 life holding back 19 creatures under an opponent's Angel's Trumpet, "At the beginning
  // of each player's end step, tap all untapped creatures that player controls that didn't attack this turn. … deals damage to that
  // player equal to the number of creatures tapped this way"): the life this turn's end-step triggers take from us. Read: fixed amounts,
  // "tapped this way" after a tap of our untapped creatures (those that didn't attack, when it says so), "the life they lost this turn"
  // (Wound Reflection) and "the number of cards in your hand" (Vislor Turlough, after the trigger's own draws). o.idle: the creatures of
  // ours it would tap (default: untapped, not attacked this turn); o.lost: life lost before it on top of what we've lost; o.hand: our hand
  // then. With o.perLost, the count of "life lost this turn" losses (each doubles what we lose this turn) is returned instead.
  const endToll = (g, o = {}) => {
    if (!g.table || lossMoot(g)) return 0;
    const act = g.table.active || g, ours = act === g;
    let n = 0, k = 0;
    for (const h of g.table.games) { if (h.eliminated) continue;
      for (const s of h.bf) { if (s.phasedOut || s.neutered) continue;
        for (const r of s.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'end_step') continue;
          const sc = t.controller_scope; if (!(sc === 'any' || (sc === 'you' ? act === h : sc === 'opponent' && act !== h))) continue;
          if (t.condition) { let ok = false; try { ok = F.condition(h, t.condition, { src: s }) === true; } catch (_) { ok = false; } if (!ok) continue; }
          const es = r.a.effects || []; let drew = 0;
          for (let i = 0; i < es.length; i++) { const e = es[i]; if (!e || e.condition || !e.n) continue;
            if (e.op === 'draw' && h === g && (!e.target || e.target.who === 'you') && e.n.kind === 'fixed') { drew += +e.n.value || 0; continue; }
            if (e.op !== 'damage' && e.op !== 'lose_life') continue;
            const who = String((e.target && e.target.who) || ''), txt = String(e.text || r.a.text || '');
            const that = /\b(?:that|the) player\b/i.test(txt);
            const hits = h === g ? (who === 'you' || ((who === 'each_player' || who === 'that_player') && (!that || ours))) && !optional(r, e)
              : who === 'each_opponent' || who === 'target_opponent' || ((who === 'each_player' || who === 'that_player') && (!that || ours));
            if (!hits || (e.target && e.target.object && (e.target.object.types || []).length)) continue;
            const f = String(e.n.formula || (e.n.of && e.n.of.text) || '');
            if (e.n.kind === 'fixed') { if (!o.perLost) n += +e.n.value || 0; continue; }
            if (/\bthe life (?:they|that player|you) lost this turn\b/i.test(f)) { k++; if (!o.perLost) n += g.lostThisTurn() + (o.lost || 0); continue; }
            if (o.perLost) continue;
            if (/\btapped this way\b/i.test(f)) { const tp = es.slice(0, i).find(x => x && x.op === 'tap'); if (!tp || !ours) continue;
              const na = /\bdidn'?t attack this turn\b/i.test(String(tp.text || '') + ' ' + String((tp.target && tp.target.object && tp.target.object.text) || ''));
              n += o.idle != null ? o.idle : g.bf.filter(c => g.isCreature(c) && !c.tapped && !c.phasedOut && !(na && c.attackedKey === g.turnKey)).length; continue; }
            if (/^(?:equal to )?the number of cards in (?:your|their|that player's) hand$/i.test(f.trim()) && ours) { n += (o.hand != null ? o.hand : g.you.hand.length) + drew; continue; }
            // (a306 seed-99306 g8, Kratos, God of War cast at 1 life and kept home beside Kediss: "At the beginning of each player's end
            // step, Kratos deals damage to that player equal to the number of creatures that player controls that didn't attack this
            // turn"): our creatures that stay home (o.idle when given), and o.more creature spells we would still cast
            if (ours && e.n.kind === 'count' && /^that player controls that didn'?t attack this turn$/i.test(f.trim()))
              n += (o.idle != null ? o.idle : g.bf.filter(c => g.isCreature(c) && !c.phasedOut && c.attackedKey !== g.turnKey).length) + (o.more || 0); } } } }
    return o.perLost ? k : n;
  };
  // (Wound Reflection, "each opponent loses life equal to the life they lost this turn" at each end step): a loss t taken now costs
  // t once more for each such trigger at this turn's end step; the life it may reach is cut to match (t is lethal when t >= woundLife).
  // The life gates (lethalSelfLoss, tollBlocks, lethalAfterPay, the activation gate) judge against it; woundOn keeps a nested gate
  // from cutting twice
  const woundLife = g => { const L = g.you.life, k = lossMoot(g) ? 0 : endToll(g, { perLost: true }); return k ? Math.max(1, Math.min(L, Math.ceil((L - k * g.lostThisTurn()) / (1 + k)))) : L; };
  let woundOn = false;
  const atWoundLife = (g, f) => { if (woundOn || !g.table) return f();
    // (mix201/046: lifeSafe) alive at 0 or less life under a Platinum Angel: the gates judge as if no toll could matter
    if (g.you.life <= 0 && lifeSafe(g)) { const L0 = g.you.life; woundOn = true; g.you.life = 999; g._lifeReal = L0; try { return f(); } finally { g.you.life = L0; g._lifeReal = null; woundOn = false; } }
    const L = g.you.life, W = woundLife(g); if (W >= L) return f();
    woundOn = true; g.you.life = W; try { return f(); } finally { g.you.life = L; woundOn = false; } };
  const lethalSelfLoss = (g, obj) => atWoundLife(g, () => lethalSelfLoss0(g, obj));
  const tollBlocks = (g, obj) => atWoundLife(g, () => tollBlocks0(g, obj));
  const lethalAfterPay = (g, obj, mode) => atWoundLife(g, () => lethalAfterPay0(g, obj, mode));
  const noPlainTarget = (g, obj) => {
    const d = obj && obj.def; if (!d || d.isPermanent || d.isLand || !g.targetsAvailable || obj.isCopy || d.fuseDef || d.backDef) return false;
    const effs = (d.statics || []).flatMap(x => (x.a && x.a.effects) || []);
    const plain = effs.filter(e => e && e.op !== 'modal' && e.op !== 'branch' && !e.condition && e.target && e.target.n_targets && !e.target.up_to && e.target.object
      && !e.target.object.zone && !e.target.object.all && /^(?:any|opp|you)?$/.test(String(e.target.who || '')) && (e.target.object.types || []).length && e.target.object.types.every(t => /^(?:creature|artifact|enchantment|land|planeswalker|permanent)$/.test(t))
      && /\btarget\b/i.test(String(e.text || '')) && /\bwith an? [a-z+\/0-9 -]+ abilit(?:y|ies)\b/i.test(String(e.text || ''))
      && !/\bX\b|\bspells?\b|\btarget (?:activated |triggered )?abilit|\bplayer|\bopponent\b|\bgraveyard|\bor\b|\bany target\b/i.test(String(e.text || '') + ' ' + String(e.target.object.text || '')));
    return plain.length > 0 && !g.targetsAvailable(plain, obj);
  };
  const ownSacNone = (g, d) => {
    const es = spellEffects(d), e0 = es[0];
    if (d.isPermanent || !e0 || e0.op !== 'sacrifice_forced' || !e0.target || e0.target.who !== 'you' || e0.target.up_to) return false;
    const hangs = e => /^when you do\b/i.test(String(e.text || '')) || /\bsacrificed\b/i.test(String((e.n && e.n.formula) || '')) || /\bsacrificed\b|\bthis way\b/i.test(String((e.condition && e.condition.text) || ''));
    if (!es.slice(1).every(hangs)) return false;
    const f = Object.assign({}, e0.target.object || {}, { controller: null });
    return !g.bf.some(o => !o.phasedOut && F.matches(g, f, o, null));
  };
  // The life other players' triggers (and a Manabarbs on the lands it taps) take from us for casting this: held when it is our life, or 3
  // or more and leaves 2 (or the tap damage) or less. castOptions and respond (mix59: Rend Flesh cast off-turn at 2 life into
  // Scytheclaw Raptor's "if it's not their turn, 4 damage to them", through the response path) both ask.
  // (mix206 g12: tokens entering under an opponent's lifegain drains) the creature tokens this spell, or this permanent's own enters
  // trigger, makes us, at what each one entering costs
  const spellToks = (g, obj) => {
    const effs = obj.def.isPermanent ? (obj.def.triggers || []).filter(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self && !r.a.trigger.condition).flatMap(r => r.a.effects || []) : spellEffects(obj.def);
    const k = madeToks(g, effs, obj); return k > 0 ? k * (enterToll(g, null) + ownEnterToll(g)) : 0;
  };
  const tollBlocks0 = (g, obj) => {
    if (!g.table || !obj || !obj.def || lossMoot(g)) return false;
    const per = tapToll(g), taps = per > 0 ? Math.min(+obj.def.mv || 0, g.bf.filter(o => o.def.isLand && !o.tapped && !o.phasedOut).length) : 0;
    // (a306 seed-99306 g75, Reactor Raid, "As an additional cost to cast this spell, sacrifice a creature", at 2 life into an
    // opponent's Blood Artist and Vito, Thorn of the Dusk Rose): the creature the cost sacrifices dies too
    const sacK = (() => { const a = (obj.def.additional || []).find(x => x && x.kind === 'sacrifice' && x.what && (x.what.types || []).some(t => t === 'creature') && (!x.what.controller || x.what.controller === 'you'));
      // (a339 g14, Dread Return flashed back at 3 life, "Flashback—Sacrifice three creatures", under an opponent's Massacre Wurm,
      // "Whenever a creature an opponent controls dies, that player loses 2 life"): a flashback cost's sacrifice from the graveyard too
      const fb = obj.zone === 'graveyard' && (obj.def.alternative || []).find(x => x && x.name === 'flashback' && /^sacrifice (a|an|one|two|three|four|five|\d+) creatures?\.?$/i.test(String(x.text || '').trim()));
      const fbN = fb ? (w => ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 })[w] || +w || 1)(/^sacrifice (\S+)/i.exec(String(fb.text).trim())[1].toLowerCase()) : 0;
      const live = g.bf.filter(o => !o.phasedOut && o.zone === 'battlefield' && g.isCreature(o)).length;
      return (a && live ? Math.max(1, +a.n || 1) : 0) + (fbN && live >= fbN ? fbN : 0); })();
    const tap = per * taps, toll = (sacK ? sacK * (deathToll(g, null) + ownDeathToll(g)) : 0) + castToll(g, obj) + tap + (searchesUs(obj.def) ? searchToll(g) : 0) + (killsCreature(obj.def) ? deathToll(g, wipeOf(g, obj)) : etbKills(g, obj.def) ? deathToll(g, null) : 0) + (() => { const w = enterShrink(g, obj); return w ? deathToll(g, w) : 0; })() + (obj.def.isCreature ? enterToll(g, obj) + ownEnterToll(g) : 0) + (!obj.def.isPermanent ? gyToll(g) : 0) + (exilesNow(obj.def) ? exileToll(g) : 0) + spellToks(g, obj);   // (an instant or sorcery goes to our graveyard: gyToll)
    // (a305 seed-77405 g86, Night's Whisper at 3 life into an opponent's The Frightful Four: "You draw two cards and you lose 2 life"
    // beside the 2 its cast takes): a toll adds to the spell's own fixed loss of ours
    // (a315 game 34, Sign in Blood at 4 life into an opponent's Bloodchief Ascension: "Target player draws two cards and loses 2 life",
    // aimed at us for the draws, then the card's trip to our graveyard took the last 2): a target player's loss beside a target
    // player's draw is ours
    if (toll > 0 && toll < g.you.life && !obj.def.isPermanent) { const es = spellEffects(obj.def), tpDraw = es.some(e => e && e.op === 'draw' && !e.condition && e.target && e.target.who === 'target_player');
      const own = es.reduce((k, e) => k + (e && e.op === 'lose_life' && !e.condition && (!e.target || e.target.who === 'you' || (tpDraw && e.target.who === 'target_player')) && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0);
      if (own > 0 && toll + own >= g.you.life) return true; }
    if (toll >= g.you.life || (toll >= 3 && g.you.life - toll <= Math.max(2, tap))) return true;
    // (a605 g5, Pongify at 3 life on Valgavoth, Harrower of Souls, "Ward—Pay 2 life", into an opponent's Gleeful Arsonist and Manabarbs):
    // a spell with one target among the opponents' permanents, every one of them costing our life with the toll (wardLife, aimBlow)
    if (!obj.def.isPermanent) { const e = spellEffects(obj.def).find(x => x && x.target && x.target.n_targets === 1 && !x.target.up_to && x.target.object && !x.target.object.all && x.target.object.controller !== 'you' && /^(?:destroy|exile|bounce|tuck|gain_control|damage|sacrifice_forced)$/.test(x.op));
      if (e) { const f = Object.assign({}, e.target.object, { zone: null, text: null, controller: null });
        let cs = []; try { cs = g.livingOpps().flatMap(p => p.game ? p.game.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && F.matches(p.game, f, o, obj) && effects.legalTarget(g, o, { src: obj })) : []); } catch (_) { cs = []; }
        if (cs.length && cs.every(o => { const w = wardLife(g, o) + aimBlow(g, o, obj, true); return w > 0 && w + toll >= g.you.life; })) return true; } }
    // (mix221 g38, Amphibian Downpour at 3 life with Thunderbreak Regent its only host: aimBlow) an Aura spell whose every host would
    // take our life as it is targeted is not cast
    if (obj.def.isAura && !obj.def.bestowed && g.enchantHosts) { let hs = []; try { hs = g.enchantHosts(obj).filter(o => o.zone === 'battlefield'); } catch (_) { hs = []; }
      if (hs.length && hs.every(o => aimBlow(g, o, obj, true) + toll >= g.you.life)) return true; }
    // (cleanupLoss: a spell's own draws that the cleanup discard will cost; the card cast leaves the hand)
    const cl = obj.zone === 'hand' && !obj.def.isPermanent ? cleanupLoss(g, ownDraws(g, spellEffects(obj.def), obj) - 1) : 0;
    return cl > 0 && cl + toll >= g.you.life;
  };
  // (mix81, Monster Manual cast from an adventure at 1 life into an opponent's Ruric Thar, "deals 6 damage to that player"): the life
  // gates every cast option passes, not only add()'s (an adventure's other half, a back face, a cast-from permission)
  // (house57, Faithless Looting flashed back with one card left: "Draw two cards"; mix89, The Legend of Kyoshi with 47 cards left: "I — Draw
  // cards equal to the greatest power among creatures you control", a 98-power board): a cast whose own draws are more than our library
  // (a permanent's enters or first-chapter draws too) loses the game, unless something of ours wins or saves us on an empty draw
  const decksUs = (g, obj) => {
    const d = obj && obj.def; if (!d || d.isLand) return false;
    // (a831 game 79: Shabraz, the Skyshark, "Whenever you draw a card, … you gain 1 life", cast beside our Drogskol Reaver, "Whenever you
    // gain life, draw a card": drew the library out the same turn): a permanent that closes a mandatory draw / life-gain loop with one
    // of ours (no "may", no condition, no once-a-turn) decks us, unless a "you win the game" card of ours waits for the empty library
    if (d.isPermanent && g.you.library.length < 200) {
      const mand = (r, ev, op) => { const t = r && r.a && r.a.trigger; if (!t || t.event !== ev || t.condition || t.once_each_turn || (t.controller_scope && t.controller_scope !== 'you') || (t.subject && Object.keys(t.subject).length)) return false;
        return (r.a.effects || []).some(e => e && e.op === op && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' && +e.n.value > 0 && !optional(r, e)); };
      const gd = x => (x.triggers || []).some(r => mand(r, 'lifegain', 'draw')), dg = x => (x.triggers || []).some(r => mand(r, 'draw', 'gain_life'));
      const mine = g.bf.filter(o => o !== obj && (o.home || g) === g && !o.phasedOut && !o.neutered);
      if (((gd(d) && (dg(d) || mine.some(o => dg(o.def)))) || (dg(d) && mine.some(o => gd(o.def))))
        && !g.bf.concat(g.you.hand).some(o => o !== obj && o.def && /\byou win the game\b/i.test(String(o.def.text || '')) && /\blibrary\b/i.test(String(o.def.text || '')))) return true;
    }
    // (a306 seed-55306 g23, g91: Demonic Consultation cast as a tutor on turn 1 and turn 4, naming Force of Will, the one copy among the
    // top six it exiles first: the whole library exiled, decked at the next draw): a singleton name in the top six (about 6 in the
    // library's size, the order unknown) loses the game; cast only beside our own "you win the game" on an empty library
    if (/\bexile the top six cards of your library, then reveal cards from the top of your library until you reveal a card with the chosen name\b/i.test(String(d.text || ''))
      && !g.bf.concat(g.you.hand).some(o => o !== obj && o.def && /\byou win the game\b/i.test(String(o.def.text || '')) && /\blibrary\b/i.test(String(o.def.text || '')))) return true;
    // (a306 seed-55306 g58, Jodah: Immortal Coil, "When there are no cards in your graveyard, you lose the game", cast with an empty
    // graveyard and lost at once): a permanent whose own state trigger loses the game on an empty graveyard, while ours is empty
    // (the spell itself goes to the battlefield, not the graveyard)
    if (d.isPermanent && !g.you.graveyard.length && (d.triggers || []).some(r => { const t = r && r.a && r.a.trigger; return t && t.event === 'state_trigger' && t.condition && /^(?:when )?there are no cards in your graveyard$/i.test(String(t.condition.text || '').trim()) && (r.a.effects || []).some(e => e && e.op === 'lose_game' && (!e.target || !e.target.who || e.target.who === 'you')); })) return true;
    // (tw a155 g6, Leveler: "When this creature enters, exile all cards from your library", cast into 51 cards and decked at the next
    // draw): our whole library exiled or milled is a draw past its end
    const n = (e, src) => { if (e && (e.op === 'exile' || e.op === 'mill') && !e.condition && e.target && (!e.target.who || e.target.who === 'you') && e.target.object && e.target.object.zone === 'library' && e.target.object.all && (!e.target.object.controller || e.target.object.controller === 'you') && !optional(src, e)) return g.you.library.length + 1;
      // (a311 game 38, Tyvar: Pact of the Serpent, "Target player draws X cards and loses X life, where X is the number of creatures they
      // control of the chosen type", aimed at itself with 41 Elves and 22 cards left; the count reads 0 before the type is chosen): the
      // type is chosen as it resolves, so the count is of our commonest creature type (a target player's draws are ours: the AI aims
      // such a draw at itself)
      if (e && e.op === 'draw' && !e.condition && e.n && e.n.kind === 'count' && e.n.of && /\b(?:the chosen type|of that type)\b/i.test(String(e.n.of.text || '')) && (!e.target || !e.target.who || e.target.who === 'you' || e.target.who === 'target_player') && !optional(src, e)) {
        const by = new Map(); let all = 0;
        for (const o of g.bf) { if (o.phasedOut || (o.home || g) !== g || !g.isCreature(o)) continue;
          if (o.def.changeling) { all++; continue; } for (const st of new Set(o.def.subLc || [])) by.set(st, (by.get(st) || 0) + 1); }
        return all + Math.max(0, ...by.values()); }
      if (!e || e.op !== 'draw' || e.condition || (e.target && e.target.who && e.target.who !== 'you') || !e.n || optional(src, e)) return 0;
      if (e.n.kind === 'fixed') return +e.n.value || 0;
      if (/^the greatest power among creatures you control(?:led as you cast this spell)?$/i.test(String(e.n.formula || '').trim())) return g.bf.filter(o => g.isCreature(o)).reduce((m, o) => Math.max(m, g.chars(o).power || 0), 0);
      // (a211 g23: Prime Speaker Zegana, "enters with X +1/+1 counters ... where X is the greatest power among other creatures you
      // control. When it enters, draw cards equal to its power", cast at 28 power into a 27-card library) its own power as it enters:
      // the printed power and the +1/+1 counters it enters with
      if (d.isCreature && /^(?:its|this creature's) power$/i.test(String(e.n.formula || '').trim())) {
        let p = Math.max(0, +d.basePower || 0) + (((d.entersWith || {})['+1/+1']) || 0);
        for (const r of d.replacements || []) { const a = r && r.a; if (!a || !a.replaces || a.replaces.event !== 'etb') continue;
          for (const x of a.effects || []) { if (!x || x.op !== 'put_counter' || x.counter_kind !== '+1/+1' || !x.n || !(x.target && x.target.object && x.target.object.or_self)) continue;
            const f = String(x.n.formula || '').trim();
            let v = x.n.kind === 'fixed' ? +x.n.value || 0 : /^the greatest power among other creatures you control$/i.test(f) ? g.bf.filter(o => g.isCreature(o)).reduce((m, o) => Math.max(m, g.chars(o).power || 0), 0) : null;
            if (v == null) { try { v = F.quantity(g, x.n, { src: obj }, null); } catch (_) { v = null; } }
            p += +v || 0; } }
        return p;
      }
      // (house63, Inspiring Call cast with 225 countered creatures and ten cards left: "Draw a card for each creature you control with a
      // +1/+1 counter on it"): a count of our permanents
      // (mix144, Surge of Brilliance held in hand: "for each spell you've cast this turn from anywhere other than your hand", a count no
      // permanent filter reads): the count as the effect reads it (F.quantity, read/amount.js first)
      if (e.n.kind === 'count' && e.n.of && !e.n.of.zone && e.n.of.controller === 'you') { let v = null; try { v = F.quantity(g, e.n, { src: obj }, null); } catch (_) { v = null; } return v == null ? 0 : +v || 0; }
      // (r3 game 32, Live Long and Prosper with 24 cards in hand and 10 in the library: "Draw cards equal to the number of cards in your
      // hand"): the hand it leaves as it is cast
      if (/^(?:equal to )?the number of cards in your hand$/i.test(String(e.n.formula || '').trim())) return g.you.hand.filter(c => c !== obj).length;
      return 0; };
    let draws = 0;
    for (const e of spellEffects(d)) draws += n(e, { a: { text: e && e.text } });
    // r12 game 98 (Whispering Madness beside our own Notion Thief: "Each player discards their hand, then draws cards equal to the
    // greatest number of cards a player discarded this way", 28 cards each, every opponent's draws ours): a draw for each player is
    // ours, and theirs too when a permanent of ours makes their draws ours
    { const steal = g.bf.some(o => !o.phasedOut && (o.home || g) === g && o.def.rdReps && (o.def.rdReps.draw || []).some(r => r && r.effect === 'steal' && r.who === 'opp'));
      const opps = g.table ? g.livingOpps().length : 0, hands = [g.you.hand.filter(c => c !== obj).length].concat(g.table ? g.livingOpps().map(p => p.game ? p.game.you.hand.length : 0) : []);
      for (const e of spellEffects(d)) { if (!e || e.op !== 'draw' || e.condition || !e.target || e.target.who !== 'each_player' || !e.n || optional({ a: { text: e.text } }, e)) continue;
        const m = e.n.kind === 'fixed' ? +e.n.value || 0 : /^the greatest number of cards a player discarded this way$/i.test(String(e.n.formula || '').trim()) ? Math.max(0, ...hands) : 0;
        draws += m * (1 + (steal ? opps : 0)); } }
    // (mix190 g34, Reanimate on Massacre Wurm with five cards left beside our own Vilis, Broker of Blood, "Whenever you lose life, draw
    // that many cards"): the spell's own loss of our life draws that many through each such trigger of ours ("that card's mana value":
    // the costliest creature card in a graveyard, the one the spell would take)
    { const per = g.bf.reduce((k, o) => o.phasedOut || o.neutered || (o.home || g) !== g ? k : k + (o.def.triggers || []).filter(r => { const t = r.a && r.a.trigger; return t && t.event === 'lifeloss' && t.controller_scope === 'you' && !t.condition && !t.once_each_turn
        && (r.a.effects || []).some(e => e && e.op === 'draw' && !e.condition && !optional(r, e) && e.n && /^that many(?: cards)?$/i.test(String(e.n.formula || '').trim())); }).length, 0);
      if (per > 0) for (const e of spellEffects(d)) { if (!e || e.op !== 'lose_life' || e.condition || (e.target && e.target.who && e.target.who !== 'you') || !e.n) continue;
        const f = String(e.n.formula || '').trim(), gys = (g.table ? g.table.games : [g]).flatMap(h => h.you.graveyard);
        const amt = e.n.kind === 'fixed' ? +e.n.value || 0 : /^(?:that card's|its) mana value$/i.test(f) ? Math.max(0, ...gys.filter(c => c.def && c.def.types && c.def.types.has('creature')).map(c => +c.def.mv || 0)) : 0;
        draws += amt * per; } }
    // (mix170 g43, Archelos decked in one turn: Scapeshift for 18 lands beside its own Tatyova, Benthic Druid, "Whenever a land you control
    // enters, you gain 1 life and draw a card", and Icetill Explorer, "mill a card"): lands a spell puts onto the battlefield from our
    // library ("up to that many" after a sacrifice of any number of lands: all of ours) take our landfall triggers' draws and mills each
    { const per = g.bf.reduce((k, o) => o.phasedOut || o.neutered ? k : k + (o.def.triggers || []).reduce((q, r) => { const t = r.a && r.a.trigger; if (!t || t.event !== 'landfall' || t.controller_scope !== 'you' || t.condition || t.once_each_turn) return q;
        return q + (r.a.effects || []).reduce((z, e) => z + (e && (e.op === 'draw' || e.op === 'mill') && !e.condition && !optional(r, e) && (!e.target || !e.target.who || e.target.who === 'you') && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0); }, 0), 0);
      if (per > 0) for (const e of spellEffects(d)) { if (!e || e.op !== 'search_library' || e.condition || e.zone_to !== 'battlefield' || (e.target && e.target.who && e.target.who !== 'you') || !((e.target && e.target.object && e.target.object.types) || []).includes('land') || !e.n) continue;
        const k = e.n.kind === 'fixed' ? +e.n.value || 0 : /\bthat many\b/i.test(String(e.n.formula || '')) ? g.bf.filter(o => o.def.isLand && !o.phasedOut).length : 0;
        draws += k * (1 + per); } }
    // (a309 games 13 and 57, Galazeth Prismari: Dragon's Approach, "deals 3 damage to each opponent", cast again and again beside our own
    // Niv-Mizzet, Visionary, "Whenever a source you control deals noncombat damage to an opponent, you draw that many cards", doubled by
    // Twinflame Tyrant: 18 cards a cast, decked): a spell's own damage to opponents draws that much through each such trigger of ours
    { const per = g.bf.reduce((k, o) => o.phasedOut || o.neutered || (o.home || g) !== g ? k : k + (o.def.triggers || []).filter(r => { const t = r.a && r.a.trigger; return t && t.event === 'deals_damage' && t.controller_scope === 'you' && !t.once_each_turn
        && t.subject && t.subject.controller === 'you' && /^deals noncombat damage to an opponent$/i.test(String((t.condition && t.condition.text) || '').trim())
        && (r.a.effects || []).some(e => e && e.op === 'draw' && !e.condition && !optional(r, e) && (!e.target || !e.target.who || e.target.who === 'you') && e.n && /^that many(?: cards)?$/i.test(String(e.n.formula || '').trim())); }).length, 0);
      if (per > 0 && g.table) for (const e of spellEffects(d)) { if (!e || e.op !== 'damage' || e.condition || !e.target || e.target.who !== 'each_opponent' || !e.n || e.n.kind !== 'fixed') continue;
        for (const p of g.livingOpps()) { let v = +e.n.value || 0; try { v = g.modDamage(v, obj, { to: p }); } catch (_) { /* as printed */ } draws += Math.max(0, +v || 0) * per; } } }
    if (d.isPermanent) for (const r of d.triggers || []) { const t = r.a && r.a.trigger; if (!t) continue;
      const first = (t.event === 'etb' && t.subject && t.subject.or_self && !t.condition) || (t.event === 'saga_chapter' && t.condition && /^I$/.test(String(t.condition.text || '').trim()));
      if (first) for (const e of r.a.effects || []) draws += n(e, r); }
    // (mix198 g10, Reverberate cast on its own Return of the Wildspeaker, "Draw cards equal to the greatest power among non-Human
    // creatures you control", until Kalamax, the Stormsire decked itself): a spell that copies a spell adds the draws of the spell of
    // ours it takes (the one that draws most) to the draws of our spells already on the stack
    if (g.table && Array.isArray(g.table.stack) && spellEffects(d).some(e => e && e.op === 'copy_spell' && !(e.rd && e.rd.what === 'ability'))) {
      // (a modal spell: the modes chosen for it as it was cast, ctx.modePicks)
      const flat = it => (Array.isArray(it.effs) ? it.effs : spellEffects(it.obj.def)).flatMap(e => { const pk = e && e.op === 'modal' && e.modes && it.ctx && it.ctx.modePicks && it.ctx.modePicks.get(e);
        return pk ? pk.flatMap(i => [].concat(e.modes.options[i] || [])) : [e]; });
      const itDraws = it => flat(it).reduce((k, e) => { let v = n(e, { a: { text: e && e.text } });
        if (!v && e && e.op === 'draw' && !e.condition && (!e.target || !e.target.who || e.target.who === 'you') && e.n && e.n.kind === 'variable') { try { v = +F.quantity(g, e.n, { src: it.obj }, 0) || 0; } catch (_) { v = 0; } }
        return k + v; }, 0);
      const ours = g.table.stack.filter(it => it && it.kind === 'spell' && it.g === g && it.obj && it.obj.def), per = ours.map(itDraws);
      if (per.some(x => x > 0)) draws += per.reduce((k, x) => k + x, 0) + Math.max(...per);
    }
    // (tw a210 game 12: Etali cast a dozen spells in one turn into an opponent's Forced Fruition, "Whenever an opponent casts a spell, that
    // player draws seven cards", and drew its 85 cards out): an opponent's trigger on our cast that makes us draw counts too, with the
    // draws we are forced to make before our next turn left over
    let theirs = 0;
    if (g.table) for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut || o.neutered) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'cast_spell' || (t.controller_scope !== 'opponent' && t.controller_scope !== 'any')) continue;
          // (r6 game 28: Illusion of Choice, "Draw a card", cast with three cards left under an opponent's Memory Erosion, "Whenever an
          // opponent casts a spell, that player mills two cards": the mill went first and the draw found an empty library): a mill counts too
          const k = (r.a.effects || []).reduce((z, e) => z + (e && (e.op === 'draw' || e.op === 'mill') && !e.condition && !optional(r, e) && e.target && (e.target.who === 'controller' || e.target.who === 'each_player') && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0);
          if (!k) continue;
          let fit = true; try { const RC = require('./read/trigger_cast_spell'), rc = RC.read(r, o.def); fit = !!(rc && !rc.unread && RC.fits(h, rc, { obj, controller: 'opp', opp: { game: g }, castLog: (g.you.castLog || []).concat([{ def: obj.def, obj }]), index: (g.you.spellsThisTurn || 0) + 1 }, o, F)); } catch (_) { fit = true; }
          if (fit) theirs += k; } } }
    if (theirs > 0 ? g.you.library.length - draws - theirs >= forcedDraws(g).turn : draws <= g.you.library.length) return false;
    return !g.bf.some(o => /\b(?:draw a card while your library has no cards|would draw a card while your library has no cards|draw from an empty library)\b/i.test(String(o.def.text || '')));
  };
  // (house68, Boomer Scrapper cast at 2 life paid with a Talisman's 1 damage, "you lose 1 life"; mix110, Infernal Grasp at 4 life paid
  // with 2 life through K'rrik, "You lose 2 life"): the self-loss and toll gates judged on the life left once the payment is made
  const selfLossy = d => [].concat(d.statics || [], (d.triggers || []).filter(r => r && r.a && r.a.trigger && r.a.trigger.event === 'etb')).some(r => (r.a.effects || []).some(x => x && ((x.op === 'lose_life' && (!x.target || x.target.who === 'you')) || (x.op === 'damage' && x.target && x.target.who === 'each_player'))));
  const lethalAfterPay0 = (g, obj, mode) => {
    if (!obj || !obj.def || lossMoot(g) || g.isHuman) return false;
    // (mix111, Deep Analysis flashed back at 3 life: "Flashback—{1}{U}, Pay 3 life"): a life payment of all of our life
    const lifeAlt = mode && mode !== 'hand' && mode !== 'command' && /\bpay (?:\d+|x) life\b/i.test(String(obj.def.text || ''));
    // (a306 seed-99306 game 6, Ancient Craving, "You draw three cards and you lose 3 life", cast at 7 life from Xander's Pact's exile
    // by paying 4 life rather than its mana cost: dead): a grant's "pay life equal to its mana value" (Game#castable obj.playLife)
    const playLife = mode === 'exile' && !!obj.playLife && !obj.def.isLand ? (obj.def.mv || 0) : 0;
    // (mix114, Enduring Innocence at 4 life paid with Ancient Tomb's 2 damage into an opponent's Suture Priest): any toll the cast meets
    const anyToll = () => !!g.table && castToll(g, obj) + tapToll(g) + (killsCreature(obj.def) ? deathToll(g, wipeOf(g, obj)) : etbKills(g, obj.def) ? deathToll(g, null) : 0) + (obj.def.isCreature ? enterToll(g, obj) + ownEnterToll(g) : 0) + (!obj.def.isPermanent ? gyToll(g) : 0) > 0;
    if (!selfLossy(obj.def) && !lifeAlt && !playLife && !anyToll()) return false;
    let info = null; try { info = g.castable(obj, mode || 'hand'); } catch (_) { info = null; } if (!info) return false;
    const alt = lifeAlt && (obj.def.alternative || []).find(x => x && x.name === mode), am = alt && /\bpay (\d+) life\b/i.exec(String(alt.cost || '') + ' ' + String(alt.text || ''));
    const paid = +((info.cost && info.cost.life) || 0) + (am ? +am[1] : 0) + playLife; if (paid > 0 && paid >= g.you.life) return true;
    if (!info.plan && !playLife) return false;
    let hurt = paid; try { if (info.plan) hurt += g.planHurt(info.plan, g.sourcesFor(obj)); } catch (_) { /* none */ }
    if (!(hurt > 0) || hurt >= g.you.life) return false;
    const L = g.you.life; g.you.life = L - hurt; try { return !!(lethalSelfLoss(g, obj) || tollBlocks(g, obj)); } finally { g.you.life = L; }
  };
  // (mix110, Phage the Untouchable cast from the command zone: "When Phage enters, if you didn't cast it from your hand, you lose the game")
  const loseUnlessHand = (obj, mode) => mode !== 'hand' && (obj.def.triggers || []).some(r => { const t = r && r.a && r.a.trigger; return t && t.event === 'etb' && t.subject && t.subject.or_self && /^if you didn'?t cast it from your hand$/i.test(String((t.condition && t.condition.text) || '').trim()) && (r.a.effects || []).some(x => x && x.op === 'lose_game'); });
  // (house76, Kozilek cast at 9 poison as the turn's second spell into an opponent's Dreamtide Whale, "Whenever a player casts their
  // second spell each turn, proliferate"): a cast an opponent's cast trigger answers with a proliferate, at one poison counter from out
  const poisonCast = (g, obj) => {
    if (!g.table || !obj || !obj.def || (g.you.poison || 0) < 9) return false;
    for (const h of g.table.games) { if (h === g || h.eliminated) continue;
      for (const o of h.bf) { if (o.phasedOut || o.neutered) continue;
        for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'cast_spell' || (t.controller_scope !== 'any' && t.controller_scope !== 'opponent')) continue;
          if (!(r.a.effects || []).some(e => e && e.op === 'proliferate' && !e.condition)) continue;
          let fit = true; try { const RC = require('./read/trigger_cast_spell'), rc = RC.read(r, o.def); fit = !!(rc && !rc.unread && RC.fits(h, rc, { obj, controller: 'opp', opp: { game: g }, castLog: (g.you.castLog || []).concat([{ def: obj.def, obj }]), index: (g.you.spellsThisTurn || 0) + 1 }, o, F)); } catch (_) { fit = true; }
          if (fit) return true; } } }
    return false;
  };
  // (mix177 g3, Sign in Blood cast at 6 life beside our own Vislor Turlough, "At the beginning of your end step, draw a card, then you lose
  // life equal to the number of cards in your hand", then dead at that end step): a spell cast on our turn, its own fixed draws added to
  // our hand and its fixed loss of ours taken, is held when this turn's end-step toll (endToll) then reaches our life and did not before
  // (a306 seed-99306 g8, Kratos, God of War): a creature cast on our turn after combat stays home for a "creatures that player controls
  // that didn't attack this turn" end-step toll (its own trigger too: those creatures and itself)
  const endCast = (g, obj) => { const d = obj && obj.def; if (!d || d.isLand || !g.table || g.table.active !== g || lossMoot(g)) return false;
    if (d.isPermanent) { if (!d.isCreature || g.phase === 'main1' || g.phase === 'upkeep' || g.phase === 'draw') return false;
      const L = g.you.life, e0 = endToll(g); if (e0 >= L) return false;
      const self = (d.triggers || []).some(r => { const t = r.a && r.a.trigger; return t && t.event === 'end_step' && t.controller_scope === 'any' && !t.condition && (r.a.effects || []).some(e => e && e.op === 'damage' && e.n && e.n.kind === 'count' && /^that player controls that didn'?t attack this turn$/i.test(String((e.n.of && e.n.of.text) || '').trim())); });
      return endToll(g, { more: 1 }) + (self ? g.bf.filter(c => g.isCreature(c) && !c.phasedOut && c.attackedKey !== g.turnKey).length + 1 : 0) >= L; }
    const L = g.you.life; if (endToll(g) >= L) return false;
    const es = spellEffects(d), own = e => e && !e.condition && e.n && e.n.kind === 'fixed' && (!e.target || !e.target.who || e.target.who === 'you' || e.target.who === 'target_player');
    const draws = es.reduce((k, e) => k + (own(e) && e.op === 'draw' ? +e.n.value || 0 : 0), 0), loss = es.reduce((k, e) => k + (own(e) && e.op === 'lose_life' ? +e.n.value || 0 : 0), 0);
    if (!draws && !loss) return false;
    return endToll(g, { hand: g.you.hand.length - (g.you.hand.includes(obj) ? 1 : 0) + draws }) + loss >= L; };
  // a617 game 18 (Noxious Revival escaped ten times off Underworld Breach in one turn, 20 life paid: "Put target card from a graveyard
  // on top of its owner's library" each time over the last one): a spell that only puts a graveyard card on top of a library is cast
  // once a turn: a second one puts its card over the first, nothing drawn between
  const topTuckAgain = (g, obj) => { const d = obj && obj.def; if (!d || d.isPermanent || !g.castNames || !g.castNames.has(d.name)) return false;
    const effs = spellEffects(d); return effs.length > 0 && effs.every(e => e && e.op === 'return_from_gy' && e.zone_to === 'library' && e.library_position === 'top'); };
  const castGate = (g, obj) => !!(obj && obj.def && ((g.table && deadOnArrival(g, obj)) || lethalSelfLoss(g, obj) || tollBlocks(g, obj) || decksUs(g, obj) || poisonCast(g, obj) || endCast(g, obj) || (obj.zone === 'hand' && lethalAfterPay(g, obj, 'hand'))));
  // w301 game 45 (Dream Halls casts "for 0" and a free Edgar Markov under an opponent's Lavinia, Azorius Renegade, "Whenever an opponent
  // casts a spell, if no mana was spent to cast it, counter that spell": each one countered): a cast paying no mana is not made into it
  const freeCountered = (g, info) => { const c = info && info.cost; if (!c || !g.table || (c.generic || 0) + ((c.pips || []).length) > 0 || c.x) return false;
    return g.livingOpps().some(p => p.game.bf.some(o => !o.phasedOut && /\bwhenever an opponent casts a spell, if no mana was spent to cast it, counter that spell\b/i.test(o.def.text || ''))); };
  const freeExiles = d => !!d && /\bif (?:this creature|~|[^.]{1,40}) would enter and it wasn'?t cast or no mana was spent to cast it, exile it instead\b/i.test(String(d.text || ''));
  function castOptions(g) {
    const out = [];
    const reserve = ninjaReserve(g), avail = reserve ? g.available() : 0;
    // a bluff (no instant in hand) holds the mana only against the weaker plays
    const holdBelow = !responseReserve(g) && bluffing(g) ? Math.min(P.holdBelow, 60) : P.holdBelow;
    const add = (obj, mode) => {
      const pr = priority(g, obj); if (pr <= 0) return;
      if (pr < 85 && !obj.isCommander && overextending(g, obj.def)) return;   // the dossier: kept to rebuild after their sweeper
      if (auraWaits(g, obj.def)) return;                                         // open removal mana: the Aura waits
      if (g.table && deadOnArrival(g, obj)) return;
      if (ownSacNone(g, obj.def)) return;
      if (noPlainTarget(g, obj)) return;
      if (lethalSelfLoss(g, obj)) return;
      if (loseUnlessHand(obj, mode)) return;
      if (lethalAfterPay(g, obj, mode)) return;
      if (decksUs(g, obj)) return;
      if (poisonCast(g, obj)) return;
      if (endCast(g, obj)) return;   // (mix177 g3: Sign in Blood beside our own Vislor Turlough)
      if (topTuckAgain(g, obj)) return;
      if (tollBlocks(g, obj)) return;   // (house36: their cast trigger, or the lands it taps under a Manabarbs, would kill us or leave too little)
      // house C39 (Yuriko's deck paying 4, 5 and 7 for its Ninjas in the first main phase with an attacker ready): a card with
      // ninjutsu waits for combat while a creature of ours can attack (the second main phase casts it if no swap happened)
      if (mode === 'hand' && obj.def.ninjutsu && g.table && g.phase === 'main1' && g.bf.some(o => g.isCreature(o) && canAttack(g, o))) return;
      // house5: an alternative cost that sacrifices a land (Lava Dart's "Flashback—Sacrifice a Mountain") is not worth a land
      // while the mana base is still short
      if (mode !== 'hand' && landsInPlay(g) < 6 && (obj.def.alternative || []).some(a => a.name === mode && /\bsacrifice (?:a|an|one|two|three|\d+) (?:[a-z]+ )?(?:lands?|plains|islands?|swamps?|mountains?|forests?)\b/i.test(a.text || ''))) return;
      // house C6 (Dread Return's "Flashback—Sacrifice three creatures" paid to return Birds of Paradise): a reanimation spell whose
      // alternative cost sacrifices creatures needs a creature card in our graveyard worth more than what is given up: mana
      // value 5 or more, and more than the dearest of the cheapest creatures that would pay
      if (mode !== 'hand') { const alt = (obj.def.alternative || []).find(a => a.name === mode), m = alt && /\bsacrifice (a|an|one|two|three|four|five|\d+) creatures?\b/i.exec(alt.text || '');
        if (m && spellEffects(obj.def).some(e => e.op === 'reanimate')) {
          const n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1].toLowerCase()] || +m[1] || 1;
          const paid = g.bf.filter(o => g.isCreature(o)).sort((x, y) => threat(g, x) - threat(g, y)).slice(0, n);
          const best = Math.max(0, ...g.you.graveyard.filter(c => c.def.isCreature).map(c => c.def.mv || 0));
          if (best < 5 || best <= Math.max(0, ...paid.map(o => (o.isToken ? 0 : o.def.mv || 0))) || paid.some(o => o.isCommander)) return;
        } }
      const info = mode === 'hand' ? handCast(g, obj) : ownCast(g, obj, mode); if (!info) return;
      if (freeCountered(g, info)) return;
      // (a517 g33, Primeval Spawn cast for nothing: "If this creature would enter and it wasn't cast or no mana was spent to cast it, exile
      // it instead"): a cast paying no mana for a card that is exiled for it
      if (freeExiles(obj.def) && info.cost && !info.cost.x && (info.cost.generic || 0) + ((info.cost.pips || []).length) === 0) return;
      if (reserve && avail - info.cost.generic - info.cost.pips.length < reserve && pr < holdBelow) return;
      // house C50 (Jeska's Will: the exiled Gelectrode left to expire while seven mana went on cards from hand): a card in exile
      // whose permission ends with this turn goes before the cards that will still be in hand next turn
      const lastChance = mode === 'exile' && !obj.playWhile && Number.isFinite(obj.playableUntil) && obj.playableUntil === g.turnSeq;
      // (mix417 g21: Past in Flames' flashback lasts this turn only, the cards it reached cast after the spells in hand that keep)
      const fbToday = mode === 'flashback' && obj.fbGrant != null && obj.fbGrant === (g.table ? g.table.turnId() : g.turnKey) && !obj.def.alternative.some(a => a.name === 'flashback');
      out.push({ obj, info, pr: lastChance || fbToday ? pr + 30 : pr });
    };
    const overloads = o => ex('overload') && g.table && o.def.alternative.some(a => a.name === 'overload');
    for (const o of g.you.hand) if (!o.def.isLand && !overloads(o)) add(o, 'hand');
    // Overload (Cyclonic Rift): the one-sided sweep when it is affordable and the table has boards worth clearing;
    // the single-target mode only while that is still far off.
    // (a533 g29, Cyclonic Rift overloaded at 2 life into an opponent's Spellshock, "2 damage to that player": dead): the overload is a
    // cast like any other, held by the same life and toll gates as a cast from hand
    const ovHeld = o => lethalSelfLoss(g, o) || lethalAfterPay(g, o, 'overload') || decksUs(g, o) || poisonCast(g, o) || endCast(g, o) || tollBlocks(g, o);
    for (const o of g.you.hand) {
      if (!overloads(o)) continue;
      if (ovHeld(o)) continue;
      const info = g.castable(o, 'overload');
      // online 24 Dec (Rise and Shine, "target noncreature artifact you control"): an overload on our own permanents is worth it
      // only with two or more of them; with fewer, the single-target spell (priority: none of ours, not cast)
      { const lf = (spellEffects(o.def).find(e => e && e.target && e.target.object) || {}).target, f = lf && lf.object;
        if (f && f.controller === 'you') {
          let n = 0; try { n = g.bf.filter(q => q.zone === 'battlefield' && !q.phasedOut && F.matches(g, Object.assign({}, f, { text: null }), q, o)).length; } catch (_) { n = 0; }
          if (info && n >= 2 && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj: o, info, pr: 30 }); else add(o, 'hand');
          continue;
        } }
      // house23 (Damn overloaded into our own 42 creatures, the one opponent left with 3): an overload whose target is not "you don't
      // control" ("destroy each creature") sweeps our side too: each side counted by its filter, cast only when theirs is far bigger
      const lf0 = (spellEffects(o.def).find(e => e && e.target && e.target.object) || {}).target, f0 = lf0 && lf0.object;
      // (mix209 g7, Vandalblast overloaded at a table with no artifacts: a one-sided filter counts only what it takes too)
      const both = !!(f0 && f0.controller !== 'opp'), fits = (h, q) => { if (!f0) return !q.def.isLand; try { return q.zone === 'battlefield' && F.matches(h, Object.assign({}, f0, { text: null, controller: null }), q, o); } catch (_) { return false; } };
      const worth = h => h.bf.filter(q => fits(h, q)).reduce((m, q) => m + 2 + (h.isCreature(q) ? Math.max(0, h.chars(q).power) : 0), 0);
      const theirs = g.opps.filter(x => !x.dead).reduce((n, x) => n + worth(x.game), 0), mine = both ? worth(g) : 0;
      // (mix306 g22, Vandalblast held all game with six lands, the table holding a dozen artifacts worth 2 each): a one-sided overload
      // that destroys or exiles three or more of their permanents is a three-for-one, worth it whatever the points (a bounce, Cyclonic
      // Rift, still waits for the board worth clearing)
      const gone = spellEffects(o.def).some(e => e && (e.op === 'destroy' || e.op === 'exile') && e.target && e.target.object === f0);
      const hits = both || !gone ? 0 : g.opps.filter(x => !x.dead).reduce((n, x) => n + x.game.bf.filter(q => fits(x.game, q)).length, 0);
      // (mix323, Damn held all game with 10 to 34 mana: the sweep not worth it, the one-target mode never offered): a destroy or
      // exile overload not taken (not worth it, or not payable: mix336, Mizzix's Mastery and Damn with five lands) is cast for its one
      // target, as any removal is; a bounce (Cyclonic Rift) keeps waiting
      if (info && (theirs >= 24 || hits >= 3) && (!both || theirs >= 2 * mine + 10) && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj: o, info, pr: 99 });
      // (u, 28 Dec open item: Spectacular Showdown held all game, its overload affordable and not worth it, its one-target spell never
      // offered): only a bounce overload keeps waiting for the board worth clearing; any other is cast for its one target meanwhile
      else if (gone || !spellEffects(o.def).some(e => e && e.op === 'bounce' && e.target && e.target.object === f0) || (!info && landsInPlay(g) < 5)) add(o, 'hand');
    }
    // Alternative costs, when the card cannot be cast the ordinary way right now: evoke for the enters-effect,
    // dash and blitz for a hasty attack, spectacle when it applies, suspend for later.
    for (const o of g.you.hand) {
      // (T326, Ashling, the Limitless: an evoke cost a permanent gives the card, Game#evokeGrant)
      const alts = o.def.isLand || o.def.alternative.some(a => a.name === 'evoke') || !g.evokeGrant || !g.evokeGrant(o) ? o.def.alternative : o.def.alternative.concat([{ name: 'evoke', granted: true }]);
      if (o.def.isLand || !alts.length || out.some(x => x.obj === o)) continue;
      for (const a of alts) {
        // Foretell what cannot be cast now, with mana left after the second main phase: cheaper on a later turn.
        if (a.name === 'foretell' && ex('foretell') && g.phase === 'main2' && priority(g, o) > 0) { const info = g.castable(o, 'foretell_exile'); if (info) out.push({ obj: o, info, pr: 2 }); continue; }
        if (!ALT.has(a.name)) continue;
        // (u mix339 g23: Arc Blade suspended for {2}{R} with The Face of Boe untapped, which casts it now for that cost): not suspended
        // while an untapped ability of ours casts a suspend card from hand for its suspend cost (read/play_from_zone.js 'hand_suspend')
        if (a.name === 'suspend' && g.bf.some(x => (x.home || g) === g && !x.tapped && x.zone === 'battlefield' && (x.def.activated || []).some(r => ((r.a && r.a.effects) || []).some(e => e && e.op === 'play_from_zone' && e.rd && e.rd.pool === 'hand_suspend')) && !(g.isCreature(x) && x.sick && !g.hasKw(x, 'haste')))) continue;
        if (a.name === 'suspend') { if (g.table && (counterEffect(o.def) || protection(o.def))) continue; const info = g.castable(o, 'suspend'); if (info) out.push({ obj: o, info, pr: 30 }); continue; }
        if ((a.name === 'dash' || a.name === 'blitz') && g.phase !== 'main1') continue;
        const pr = priority(g, o); if (pr <= 0) continue;
        if (a.name === 'evoke' && !a.granted && !(o.def.triggers || []).some(r => r.a.trigger && r.a.trigger.event === 'etb')) continue;
        if (a.name === 'evoke' && evokeAimless(g, o)) continue;
        // house C45 (Endurance evoked on turn 1 by exiling Seedborn Muse, to put one land of its own back in the library): an
        // evoke paid with a card from hand spends two cards on the enters-effect: only for one that removes or damages
        // something, with a permanent of an opponent's worth it (threat 6 or more) in play
        if (a.name === 'evoke' && /\bexile an? [^.]*\bcard from your hand\b/i.test(String(a.text || a.cost || ''))) {
          const etb = (o.def.triggers || []).filter(r => r.a.trigger && r.a.trigger.event === 'etb').flatMap(r => r.a.effects || []);
          if (!(g.table && etb.some(e => REMOVAL_OPS.has(e.op) || e.op === 'damage' || e.op === 'counter_spell') && g.foreignBf().some(x => x.zone === 'battlefield' && threat(g, x) >= 6 && evokePrey(g, etb, o, x)))) continue;
        }
        const info = g.castable(o, a.name); if (!info) continue;
        if (reserve && avail - info.cost.generic - info.cost.pips.length < reserve) continue;
        // (a306 seed-99306 g66, Ragavan, Nimble Pilferer dashed at 3 life off a Treasure beside three Smaug, Wicked Worm, "if mana from a
        // Treasure was spent to cast it, you draw a card and lose 1 life"): the alternative cost faces the ordinary cast's life gates
        altCostNow = info.cost; let gated = false; try { gated = castGate(g, o); } finally { altCostNow = null; }
        if (gated) continue;
        out.push({ obj: o, info, pr: pr - 5 });
        break;
      }
    }
    // trip3 (Henzie "Toolbox" Torre): a blitz another permanent grants (Game#grantKwCard), tried as a printed one: main phase 1, the card
    // not castable the ordinary way
    if (g.phase === 'main1') for (const o of g.you.hand) {
      if (o.def.isLand || out.some(x => x.obj === o) || o.def.alternative.some(a => a.name === 'blitz') || !g.grantKwCard(o, 'blitz')) continue;
      const pr = priority(g, o), info = pr > 0 && g.castable(o, 'blitz'); if (!info) continue;
      if (reserve && avail - info.cost.generic - info.cost.pips.length < reserve) continue;
      out.push({ obj: o, info, pr: pr - 5 });
    }
    // Mutate: onto a creature already in play — the merged creature can attack now if the host could,
    // and "whenever this creature mutates" fires. Preferred over the ordinary cast when a host exists.
    for (const o of g.you.hand.concat(g.you.command)) {
      if (!o.def.alternative.some(a => a.name === 'mutate')) continue;
      const pr = priority(g, o); if (pr <= 0) continue;
      const info = g.castable(o, 'mutate'); if (!info) continue;
      if (reserve && avail - info.cost.generic - info.cost.pips.length < reserve) continue;
      const i = out.findIndex(x => x.obj === o); if (i >= 0) out.splice(i, 1);
      out.push({ obj: o, info, pr: pr + 3 });
    }
    // The other face of a modal double-faced card, when that is the better (or only) thing to cast.
    for (const o of g.you.hand) {
      const back = o.def.backDef;
      if (!back || back.isLand || !(o.def.layout === 'modal_dfc' || o.def.layout === 'split' || o.def.layout === 'adventure') || back.keywords.has('aftermath')) continue;
      const pr = priority(g, { def: back, isCommander: false });
      // An adventure first whenever it is worth casting: the creature is still there afterwards.
      if (pr <= 0 || (o.def.layout !== 'adventure' && pr <= priority(g, o) && handCast(g, o))) continue;
      const info = g.castable(o, 'back'); if (!info) continue;
      // (a391 g14, Harnfel, Horn of Bounty cast at 2 life into an opponent's Kambal, Consul of Allocation, "Whenever an opponent casts a
      // noncreature spell, that player loses 2 life"): the back face judged as the card itself with that face's rules (its owner, its
      // zone, where the tolls' filters look), not a bare record the cast-trigger filters could not place
      if (castGate(g, Object.assign(Object.create(o), { def: back, isCommander: false }))) continue;
      if (reserve && avail - info.cost.generic - info.cost.pips.length < reserve) continue;
      out.push({ obj: o, info, pr });
    }
    // Fuse: both halves when they can be paid together and each half is worth casting (priority > 0) — two spells for
    // one card. Awaken: for the awaken cost whenever it can be paid (the spell plus an N/N hasty land creature).
    for (const o of g.you.hand) {
      if (o.def.fuseDef) {
        const back = o.def.backDef, pl = priority(g, o), pr2 = back ? priority(g, { def: back, isCommander: false }) : 0;
        if (pl > 0 && pr2 > 0) { const info = g.castable(o, 'fuse'); if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) { for (let i = out.length - 1; i >= 0; i--) if (out[i].obj === o) out.splice(i, 1); out.push({ obj: o, info, pr: pl + pr2 }); } }
      }
      if (o.def.awakenDef) {
        const pr = priority(g, o); if (pr <= 0) continue;
        const info = g.castable(o, 'awaken'); if (!info || (reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) continue;
        for (let i = out.length - 1; i >= 0; i--) if (out[i].obj === o) out.splice(i, 1);
        out.push({ obj: o, info, pr: pr + 2 });
      }
    }
    if (g.commander && g.commander.zone === 'command') add(g.commander, 'command');
    if (g.commander2 && g.commander2.zone === 'command') add(g.commander2, 'command');   // partner with (903.3c)
    // c5c34c: more than meets the eye (702.162a): converted, its back face up, for that cost, from the hand or the command zone;
    // unless the card cast the ordinary way is worth more (its front face's priority above the back face's).
    for (const o of g.you.hand.concat([g.commander, g.commander2].filter(c => c && c.zone === 'command'))) {
      if (!o.def.backDef || !RKWp.kw(o.def, 'more than meets the eye')) continue;
      // (a crewless Vehicle back face scores 0 on its own; living metal makes it a creature on our turn: the card's value then)
      const pb0 = priority(g, { def: o.def.backDef, isCommander: o.isCommander }), pf = priority(g, o), i = out.findIndex(x => x.obj === o), pb = pb0 > 0 ? pb0 : pf;
      if (pb <= 0 || (i >= 0 && !(pb0 > pf))) continue;
      const info = g.castable(o, 'mtmte'); if (!info || (reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) continue;
      if (i >= 0) out.splice(i, 1);
      out.push({ obj: o, info, pr: pb });
    }
    // Bestow: for the bestow cost whenever it can be paid and one of our creatures would take the bonus — it is never
    // worse than the creature, which stays behind if the host leaves — unless the Aura harms what it enchants
    // (Trickster's Elk). Otherwise it is cast as a creature (the ordinary option above).
    // Prototype: the full-size card when it can be cast; prototyped only when it can't.
    for (const o of g.you.hand.concat(g.commander && g.commander.zone === 'command' ? [g.commander] : [])) {
      const bd = o.def.bestowDef;
      if (bd && !shutsDown(bd) && !/enchanted creature gets -/i.test(bd.text || '')) {
        const pr = priority(g, o), info = pr > 0 && bestowWanted(g, Object.assign(Object.create(o), { def: bd })).length && g.castable(o, 'bestow');   // a host it wants
        if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) { const i = out.findIndex(x => x.obj === o); if (i >= 0) out.splice(i, 1); out.push({ obj: o, info, pr: pr + 2 }); }
      }
      if (o.def.protoDef && !out.some(x => x.obj === o)) {
        const pr = priority(g, o), info = pr > 0 && g.castable(o, 'prototype');
        if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj: o, info, pr });
      }
    }
    // Disturb: the back face from the graveyard, when that face is worth casting (as flashback is).
    for (const o of g.you.graveyard) {
      const back = o.def.backDef;
      if (!back || !o.def.alternative.some(a => a.name === 'disturb')) continue;
      const pr = priority(g, { def: back, isCommander: false }), info = pr > 0 && g.castable(o, 'disturb');
      // (the back face held by the cast gates as the card itself, as a modal double-faced card's back face is)
      if (info && castGate(g, Object.assign(Object.create(o), { def: back, isCommander: false }))) continue;
      if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj: o, info, pr });
    }
    for (const o of g.you.graveyard) if (g.hasFlashback(o)) add(o, 'flashback');
    for (const o of g.you.graveyard) if (RKWp.kw(o.def, 'beam me up') || (g.returnAltKw && g.returnAltKw(o, 'beam me up'))) add(o, 'beam me up');   // (c5c34c: or granted, Scotty, Miracle Worker)   // POOLA (Game#castable refuses an unread one)
    for (const o of g.you.hand) if ((RKWp.kw(o.def, 'web-slinging') || (g.returnAltKw && g.returnAltKw(o, 'web-slinging'))) && !out.some(x => x.obj === o)) add(o, 'web-slinging');   // (trip3: or granted, Amazing Spider-Man)
    for (const o of g.you.graveyard) if (o.def.alternative.some(a => a.name === 'escape') || (g.escapeGrant && g.escapeGrant(o))) add(o, 'escape');
    // Harmonize (K7b): from the graveyard whenever it is worth casting (the creature to tap: chooseHarmonize).
    for (const o of g.you.graveyard) if (g.hasHarmonize(o) && !o.def.isLand) add(o, 'harmonize');
    // Freerunning (K7b): once an Assassin or commander of ours dealt combat damage to a player this turn, the freerunning cost
    // when it is cheaper than the way already found (as prowl). Impending: the full card when it can be paid; for the
    // impending cost only when it can't (its enters / attacks value now, the creature later).
    if (g.freerunOk()) for (const o of g.you.hand.concat(g.commander && g.commander.zone === 'command' ? [g.commander] : [])) {
      if (!(o.def.freerunning || (g.freerunCost && g.freerunCost(o)))) continue;   // (T326 day A: a granted one, Ezio)
      const pr = priority(g, o), info = pr > 0 && g.castable(o, 'freerunning');
      if (!info || (reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) continue;
      const i = out.findIndex(x => x.obj === o), was = i >= 0 ? out[i].info : null;
      if (was && was.cost.generic + was.cost.pips.length <= info.cost.generic + info.cost.pips.length) continue;
      if (i >= 0) out.splice(i, 1);
      out.push({ obj: o, info, pr });
    }
    // Offering (trip3, 702.48): the offering cost (a permanent of its type sacrificed, its cost taken off) when cheaper.
    for (const o of g.you.hand) {
      if (!o.def.offering || !ex('offering')) continue;   // (the ablation "expert-offering" turns it off, as c5's live offeringWanted)
      const pr = priority(g, o), info = pr > 0 && g.castable(o, 'offering');
      if (!info || (reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) continue;
      const i = out.findIndex(x => x.obj === o), was = i >= 0 ? out[i].info : null;
      if (was && was.cost.generic + was.cost.pips.length <= info.cost.generic + info.cost.pips.length) continue;
      if (i >= 0) out.splice(i, 1);
      out.push({ obj: o, info, pr });
    }
    for (const o of g.you.hand) {
      if (!o.def.impending || out.some(x => x.obj === o)) continue;
      const pr = priority(g, o), info = pr > 0 && g.castable(o, 'impending');
      if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj: o, info, pr: Math.max(1, pr - 2) });
    }
    // Retrace (and Six: nonland permanent cards during your turn) and jump-start: from the graveyard, paying a discard as well.
    for (const o of g.you.graveyard) {
      if (o.def.isLand) continue;
      const retrace = g.gyKw ? !!g.gyKw(o, 'retrace') : !!require('./read/keyword').kw(o.def, 'retrace');   // its own or granted (Game#gyKw)
      const mode = retrace ? 'retrace' : (g.gyKw ? g.gyKw(o, 'jump-start') : require('./read/keyword').kw(o.def, 'jump-start')) ? 'jumpstart' : g.mayhemOk && g.mayhemOk(o) ? 'mayhem' : null;   // K6b: mayhem
      if (!mode) continue;
      if (mode === 'retrace' && !g.you.hand.some(x => x.def.isLand && keepValue(g, x) <= 4)) continue;    // only a land the hand can spare
      if (mode === 'jumpstart' && !g.you.hand.some(x => keepValue(g, x) <= 3)) continue;
      add(o, mode);
    }
    const spareExtra = (ex, o) => ex.every(p => p.k === 'life' ? g.you.life - p.n >= 15 : p.k === 'discard' ? g.you.hand.filter(x => keepValue(g, x) <= 3).length >= p.n
      : p.k === 'sac' ? g.gyExtraSacCands(p, o).some(x => x.isToken || (!x.isCommander && (x.def.mv || 0) <= 2)) : true);
    // T108: "You may cast this card from your graveyard by <costs> in addition to paying its other costs" (def.castSelfExtra):
    // when the extra costs are spare: life well above the danger line, discards the hand can spare, sacrifices of a token or
    // a cheap permanent (the counters and graveyard cards are paid as they come)
    for (const o of g.you.graveyard) {
      const ex = o.def.castSelfExtra; if (!ex || o.def.isLand) continue;
      if (spareExtra(ex, o)) add(o, 'gyextra');
    }
    if (g.syncExiledWith) g.syncExiledWith();
    for (const o of g.you.exile) if (!o.def.isLand && g.exilePlayable(o)) add(o, 'exile');
    // (twin-a1 a709 g32, Bolas's Citadel paying 4 life twice from 21 under an opponent's Archfiend of Despair, "At the beginning of each
    // end step, each opponent loses life equal to the life they lost this turn": dead at its end step): the life a cast from the top
    // pays keeps Game#castFromOptions's margin against what this turn's end-step losses leave us (woundLife)
    for (const c of g.castFromOptions()) { if (c.extra && !spareExtra(c.extra, c.obj)) continue; if (castGate(g, c.obj)) continue; if (c.life && !g.isHuman && woundLife(g) <= c.life + 8) continue; const pr = priority(g, c.obj); if (pr > 0 && !(reserve && avail - c.info.cost.generic - c.info.cost.pips.length < reserve)) out.push({ obj: c.obj, info: c.info, pr: pr + 3, mark: c.mark }); }
    for (const o of g.you.exile) if (o.onAdventure) { const pr = priority(g, o), info = pr > 0 && !castGate(g, o) && handCast(g, o); if (info) out.push({ obj: o, info, pr }); }
    // Prowl, after combat damage: cheaper than the mana cost.
    if (g.prowlKey === g.turnKey) for (const o of g.you.hand) {
      if (o.def.isLand || !g.prowlCost(o)) continue;
      const pr = priority(g, o), info = pr > 0 && g.castable(o, 'prowl');
      if (!info) continue;
      const i = out.findIndex(x => x.obj === o), was = i >= 0 ? out[i].info : null;
      if (was && was.cost.generic + was.cost.pips.length <= info.cost.generic + info.cost.pips.length) continue;
      if (i >= 0) out.splice(i, 1);
      out.push({ obj: o, info, pr });
    }
    // Plot (K7). A plotted card from exile: free, so before the same card would be paid for (priority + 1). Plotting from
    // hand: in the second main phase only, a card worth casting that cannot be cast now, with mana nothing better wants
    // (the lowest priority, 2: everything castable goes first) — or one whose "when this card becomes plotted" trigger
    // has something to do (its own priority less one).
    for (const o of g.you.exile) if (o.plotted) { const pr = priority(g, o), info = pr > 0 && g.castable(o, 'plot'); if (info) out.push({ obj: o, info, pr: pr + 1 }); }
    if (g.phase === 'main2' && ex('plot')) for (const o of g.you.hand) {
      if (!o.def.plot || o.def.isLand) continue;
      const pr = priority(g, o); if (pr <= 0) continue;
      const trig = (o.def.triggers || []).some(r => r.a.trigger && r.a.trigger.event === 'plotted');
      if (!trig && handCast(g, o)) continue;
      const info = g.castable(o, 'plot_exile'); if (!info) continue;
      if (reserve && avail - info.cost.generic - info.cost.pips.length < reserve) continue;
      out.push({ obj: o, info, pr: trig ? Math.max(2, pr - 1) : 2 });
    }
    // trip3 (Fblthp, Lost on the Range): the top card of the library, plotted for its mana cost when it is worth casting and mana is spare
    if (g.phase === 'main2' && ex('plot') && g.you.library[0] && !g.you.library[0].def.isLand && g.plotTopOk && g.plotTopOk()) {
      const o = g.you.library[0], pr = priority(g, o), info = pr > 0 && g.castable(o, 'plot_exile');
      if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj: o, info, pr: 2 });
    }
    for (const o of g.you.exile) if (o.foretold && o.foretold !== g.turnKey) { const pr = priority(g, o), info = pr > 0 && g.castable(o, 'foretell'); if (info) out.push({ obj: o, info, pr }); }
    // Aftermath: the second half, from the graveyard only, then exiled.
    for (const o of g.you.graveyard) {
      const back = o.def.backDef;
      if (!back || !back.keywords.has('aftermath')) continue;
      const pr = priority(g, { def: back, isCommander: false }), info = pr > 0 && g.castable(o, 'back');
      if (info && castGate(g, Object.assign(Object.create(o), { def: back, isCommander: false }))) continue;   // (as disturb's back face)
      if (info) out.push({ obj: o, info: Object.assign(info, { exileAfter: true }), pr });
    }
    if (ex('morph')) {
      // Morph / megamorph / disguise: face down for {3} when the card itself is out of reach, or when turning it
      // face up later is the point (a "when this is turned face up" ability, or a cheap way into a big creature).
      for (const o of g.you.hand) {
        if (!g.morphInfo(o.def)) continue;
        const pr = o.def.isLand ? 20 : priority(g, o);
        if (pr <= 0) continue;
        const info = g.castable(o, 'facedown'); if (!info) continue;
        if (reserve && avail - info.cost.generic - info.cost.pips.length < reserve) continue;
        const m = g.morphInfo(o.def), up = m.cost.generic + m.cost.pips.length, flip = flipValue(o.def);
        const normal = out.find(x => x.obj === o);
        if (normal && !flip && up + 3 >= o.def.mv) continue;                     // casting it face up is as good
        out.push({ obj: o, info, pr: normal ? pr + (flip ? 4 : -4) : Math.max(1, pr - (flip ? 2 : 10)) });
      }
      // Turning one face up: cheaper than casting the card, and it is already in play (before combat, so it attacks as itself).
      for (const f of g.faceUpOptions()) {
        const real = f.obj.faceDown.def;
        const pr = real.isLand ? 15 : priority(g, { def: real, isCommander: false, zone: 'hand' });
        if (pr <= 0 && !flipValue(real)) continue;
        if (reserve && avail - f.cost.generic - f.cost.pips.length < reserve) continue;
        out.push({ obj: f.obj, info: { mode: 'faceup', opt: f, cost: f.cost, plan: f.plan }, pr: Math.max(pr, 30) + 6 + (flipValue(real) ? 6 : 0) });
      }
    }
    return out;
  }
  // A card whose turning face up does something of its own.
  const flipValue = d => d.triggers.some(r => /\bis turned face up\b/i.test(r.a.text || '')) || d.replacements.some(r => /\bturned face up\b/i.test(r.a.text || ''));

  /** Graveyard cards the AI can spare: not ones it can cast or use from there (flashback, escape, graveyard abilities) or a combo wants. */
  const gySpare = (g, cands) => cands.filter(o => !(o.def.alternative.length || o.def.gyAbilities.length || o.def.castSelfFrom || (comboPlan(g) && comboWanted(g, o.def))));
  /** Immortal Coil: with no cards in the graveyard you lose, so never exile the last one. */
  const gyLossGuard = g => g.bf.some(o => /when there are no cards in your graveyard, you lose the game/i.test(o.def.text || ''));

  function abilityOptions(g) {
    const out = [];
    const reserve = ninjaReserve(g), avail = reserve ? g.available() : 0;
    const anyGrants = g.grants('grantActivated').length > 0 || g.bf.some(o => o.def.inherits || o.gainedActs);   // (P24b: another player's grant too)
    // T158: another player's permanent whose ability any player may activate (Saproling Cluster, Land's Edge): weighed as our own
    // (it pays with our resources and does its work for us). A "this creature loses …" ability never: anyActOption, in combat.
    // (T162: an "only your opponents may activate" one works for the permanent's controller, not us: anyActOption)
    const foreign = g.table ? g.foreignBf().filter(o => RAA.ofDef(o.def) && !RAA.ofDef(o.def).oppsOnly && !(RAA.ofDef(o.def).a.effects || []).some(e => e.op === 'restriction')) : [];
    // (c5) an emblem's own activated ability (Ob Nixilis of the Black Oath): weighed as a permanent's (Game#activatable)
    const emAct = (g.emblems || []).filter(em => em.obj && em.obj.def.activated.length).map(em => em.obj);
    for (const obj of g.bf.slice().concat(foreign, emAct)) {
      if (CARDS && (lesson(obj) || {}).activate === false) continue;
      const recs = foreign.includes(obj) ? obj.def.activated.filter(r => RAA.of(r.a, obj.def)) : anyGrants ? obj.def.activated.concat(g.grantedAbilities(obj)) : obj.def.activated;
      if (!recs.length) continue;
      for (const rec of recs) {
        const a = rec.a, c = a.cost || {};
        const effs = (a.effects || []).map(e => selfAimed(e, obj));
        // (a831 game 85: The One Ring, "{T}: Put a burden counter on The One Ring, then draw …", activated at 1 life with five burden
        // counters under its own "At the beginning of your upkeep, you lose 1 life for each burden counter on The One Ring": dead at that
        // upkeep): a counter of a kind its own upkeep trigger charges us life for is not put on when that charge takes all our life
        if (g.table && !lossMoot(g) && (obj.home || g) === g) { const nm = String(obj.def.name || '').split(' // ')[0].toLowerCase(); let capped = false;
          for (const e of effs) { if (!e || e.op !== 'put_counter' || e.condition || !e.counter_kind || !e.n || e.n.kind !== 'fixed' || (e.target && e.target.object && !e.target.object.or_self)) continue;
            const k = e.counter_kind, up = (obj.def.triggers || []).some(r => { const t = r.a && r.a.trigger; if (!t || t.event !== 'upkeep' || t.condition || (t.controller_scope && t.controller_scope !== 'you')) return false;
              return (r.a.effects || []).some(x => { if (!x || x.op !== 'lose_life' || x.condition || (x.target && x.target.who !== 'you') || !x.n) return false;
                const m = /^(\d+) for each ([a-z+\/-]+) counter on (.+)$/i.exec(String(x.n.formula || '').trim()); if (!m || m[2].toLowerCase() !== k.toLowerCase()) return false;
                const who = m[3].toLowerCase(); if (!(who === nm || who === '~' || /^(?:this|it)\b/.test(who))) return false;
                return +m[1] * (((obj.counters || {})[k] || 0) + (+e.n.value || 0)) >= g.you.life; }); });
            if (up) { capped = true; break; } }
          if (capped) continue; }
        // (a365 g24, Inferno of the Star Mounts, "{R}: … gets +1/+0 until end of turn. When its power becomes 20 this way, it deals 20 damage
        // to any target", pumped from 9 to 15 after combat with nothing left to hit): a pump past combat that the mana on hand cannot carry
        // to the number its reflexive trigger waits for does nothing that lasts
        if (g.table && (g.phase === 'main2' || g.phase === 'end') && effs.some(e => e && e.op === 'pump' && e.pump && +e.pump.p > 0 && e.duration === 'eot' && !e.target)) {
          const pb = effs.find(e => e && e.op === 'branch' && e.condition && /^when its power becomes (\d+) this way$/i.test(String(e.condition.text || '').trim()));
          if (pb) { const N = +/(\d+)/.exec(pb.condition.text)[1], per = effs.filter(e => e && e.op === 'pump' && e.pump && !e.target).reduce((k, e) => k + (+e.pump.p || 0), 0);
            const each = String(c.mana || '').match(/\{[^}]+\}/g) || [], cost = each.reduce((k, m) => k + (/^\{\d+\}$/.test(m) ? +m.slice(1, -1) : /^\{X\}$/i.test(m) ? 0 : 1), 0);
            let pw = 0; try { pw = g.chars(obj).power || 0; } catch (_) { pw = 0; }
            const can = cost > 0 ? Math.floor((g.available ? g.available() : 0) / cost) : Infinity;
            if (per > 0 && pw < N && pw + can * per < N) continue; } }
        // twin a128 (Currency Converter: "{T}: Put a card exiled with this artifact into its owner's graveyard. If it's a land card, …"):
        // with no card exiled with it, the ability does nothing (its loot was left unused, turn after turn)
        if (effs[0] && effs[0].op === 'mill' && effs[0].zone_from === 'exile' && /\bexiled with (?:this|~)\b/i.test(String(effs[0].text || ''))
          && !(g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o.exiledWith === obj))) continue;
        // (u mix490 g15: Endling's "{1}: This creature gets +1/-1 or -1/+1 until end of turn", on Mairsil, the Pretender too, activated
        // after combat and, on a probe, three times running into toughness 0): a choose-one of untargeted pumps of the creature itself,
        // on our own turn, is taken only before our combat, on a creature the attack plan sends, with a mode that adds power and leaves
        // it alive
        if (effs.length === 1 && effs[0].op === 'modal' && effs[0].modes && (effs[0].modes.choose || 1) === 1 && g.isCreature(obj) && g.table && g.table.active === g && selfSubject(a.text, obj)) {
          const opts = (effs[0].modes.options || []).map(o => [].concat(o).filter(Boolean));
          if (opts.length && opts.every(os => os.length && os.every(x => x.op === 'pump' && !x.target && x.pump && Number.isFinite(+x.pump.p) && Number.isFinite(+x.pump.t)))) {
            const left = g.chars(obj).toughness - (obj.damage || 0);
            const viable = opts.some(os => { const p = os.reduce((k, x) => k + +x.pump.p, 0), t = os.reduce((k, x) => k + +x.pump.t, 0); return p > 0 && left + t > 0; });
            if (!viable || g.phase !== 'main1') continue;
            const ap = g.attackPlan, wp = g.walkerPlan; let plan = null;
            try { plan = expertAttack(g); } catch (_) { plan = null; } finally { g.attackPlan = ap; g.walkerPlan = wp; }
            if (plan && !plan.includes(obj)) continue; } }
        // (u mix489 g15: Urianger Augurelt's "Play Arcanum — {T}: Until end of turn, you may play cards exiled with Urianger Augurelt"
        // activated five times, nothing ever exiled with it): a play of the cards exiled with this permanent, with none there, does nothing
        { const e0 = effs[0], t0 = String((e0 && e0.text) || ''), nm0 = String(obj.def.name || '').split(',')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          if (e0 && e0.op === 'play_from_zone' && e0.zone_from === 'exile' && nm0 && new RegExp('\\bexiled with (?:this \\w+|~|' + nm0 + ')\\b', 'i').test(t0)
            && !(g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o.exiledWith === obj))) continue; }
        // a213 game 6 (Sneak Attack's "{R}: You may put a creature card from your hand onto the battlefield" activated with no creature
        // card in hand): a put from hand with no card there it could put does nothing
        if (effs[0] && effs[0].op === 'play_from_zone' && effs[0].zone_from === 'hand' && effs[0].zone_to === 'battlefield' && /\bcreature card from your hand\b/i.test(String(effs[0].text || ''))
          && !g.you.hand.some(h => h !== obj && h.def && (h.def.isCreature || (h.def.types && h.def.types.has('creature'))))) continue;
        // a209 game 4 (Isochron Scepter activated six times with nothing imprinted: "{2}, {T}: You may copy the exiled card …"): a copy of
        // the card exiled with this permanent, with none there, does nothing
        if (effs[0] && effs[0].op === 'copy_spell' && effs[0].rd && effs[0].rd.form === 'cast_copy' && effs[0].rd.of === 'exiled_with'
          && !(g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o.exiledWith === obj || obj.imprinted === o))) continue;
        // r7 game 90 (Proteus Staff, "{2}{U}, {T}: Put target creature on the bottom of its owner's library. That creature's controller
        // reveals cards …", activated with every opponent's creature hexproof: no target was taken and the reveal had no player): a
        // targeted tuck or destroy of any player's creature, with no opponent's creature it may target, is not activated
        if (effs[0] && (effs[0].op === 'tuck' || effs[0].op === 'destroy') && effs[0].target && effs[0].target.who === 'any' && effs[0].target.n_targets === 1 && effs[0].target.object
          && !effs[0].target.object.all && !effs[0].target.object.controller && !effs[0].target.object.zone && (effs[0].target.object.types || []).includes('creature') && g.table
          && !g.foreignBf().some(x => { const h = x.home || g; if (x.zone !== 'battlefield' || x.phasedOut || !h.isCreature(x) || h.hasKw(x, 'hexproof') || h.hasKw(x, 'shroud')) return false;
            try { if (require('./table').protectedFrom(h, x, { def: obj.def, home: g, zone: 'battlefield' })) return false; return F.matches(g, Object.assign({}, effs[0].target.object, { controller: null }), x, obj); } catch (_) { return false; } })) continue;
        // a304 game 85 (Sliver Queen's "{2}: Create a 1/1 colorless Sliver creature token" activated a dozen times beside Dormant Sliver's
        // "All Slivers have 'When this permanent enters, draw a card'", library 12, until it drew from an empty one): the draws other
        // permanents' granted enters-abilities give the tokens it makes
        { const tk = effs.filter(e => e && e.op === 'create_token' && e.token && (!e.n || e.n.kind === 'fixed'));
          if (tk.length) { const dr = tk.reduce((k, e) => k + (e.n ? +e.n.value || 1 : 1) * grantedEtbDraws(g, e.token), 0); if (dr > 0 && wouldDeck(g, dr)) continue; } }
        // a303 game 8 (Mimic Vat activated the turn it was cast: "{3}, {T}: Create a token that's a copy of a card exiled with this
        // artifact"): a copy of a card exiled with it, with none there, makes nothing (effects.js tokenCopies 'exiled_with')
        if (effs[0] && effs[0].op === 'create_token' && effs[0].rd && effs[0].rd.copy && effs[0].rd.copy.of === 'exiled_with'
          && !(g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o.exiledWith === obj || obj.imprinted === o || (obj.exileUntil || []).some(x => x.o === o)))) continue;
        // a304 game 6 (Isochron Scepter holding An Offer You Can't Refuse, "{2}, {T}: You may copy the exiled card. If you do, you may cast
        // the copy", activated in its own main phase each turn: "the copy cannot be cast"): a copy of the card exiled with it, nothing
        // exiled with it or a counterspell with no spell on the stack, casts nothing
        if (effs[0] && effs[0].op === 'copy_spell' && effs[0].target && effs[0].target.object && effs[0].target.object.zone === 'exile') {
          const ex = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(o => o.exiledWith === obj || obj.imprinted === o);
          const stack = g.table ? (g.table.stack || []) : [];
          if (!ex.length || (ex.every(o => counterEffect(o.def)) && !stack.some(it => it && !it.trigger && it.g !== g))) continue; }
        // a303 game 97 (Conduit of Worlds: "Choose target nonland permanent card in your graveyard. If you haven't cast a spell this turn,
        // you may cast that card", activated the turn it was cast, five times a game): with a spell cast this turn it does nothing
        if (/\bif you haven'?t cast a spell this turn, you may cast\b/i.test(String(a.text || '')) && (g.you.spellsThisTurn || 0) > 0) continue;
        // a303 game 74 (Arachnus Spinner: "Search your graveyard and/or library for a card named Arachnus Web and put it onto the
        // battlefield …" activated again with its one Web already out): a search for a named card, none of it where it searches
        { const nm = /\bsearch your (graveyard and\/or library|library and\/or graveyard|library|graveyard) for a card named (.+?)(?: and | then |, |\.|$)/i.exec(String(a.text || ''));
          if (nm && effs.every(e => e && (e.op === 'search_library' || e.op === 'shuffle'))) { const nmLc = nm[2].trim().toLowerCase(), zs = [].concat(/library/i.test(nm[1]) ? g.you.library : [], /graveyard/i.test(nm[1]) ? g.you.graveyard : []);
            // (u mix285 g15: Renowned Weaponsmith's "a card named Heart-Piercer Bow or Vial of Dragonfire": either name, the whole words first)
            const nms = [nmLc].concat(/ or /.test(nmLc) ? nmLc.split(/,? or |, /).map(x => x.trim()) : []);
            if (!zs.some(o => o.def && (nms.includes(o.def.name.toLowerCase()) || nms.includes(String(o.def.frontName || '').toLowerCase())))) continue; } }
        // a303 games 61 / 45 (Spymaster's Vault "Target creature you control connives X, where X is the number of creatures that died
        // this turn"; Ellyn Harbreeze "Look at the top X cards of your library, where X is the number of tokens you created this turn",
        // each activated at X = 0): an ability that opens on drawing or looking at a counted number of cards, 0 now, does nothing
        { const e0 = effs[0], fm = e0 && (e0.op === 'draw' || e0.op === 'look_at') && e0.n && (e0.n.kind === 'variable' || e0.n.kind === 'x') && /^(?:x,? where x is )?(the number of .+)$/i.exec(String(e0.n.formula || '').trim());
          if (fm && !/\{X\}/i.test(String(c.mana || ''))) { let v = null; try { v = F.quantity(g, { kind: 'variable', formula: fm[1] }, { src: obj, announcing: true }, null); } catch (_) { v = null; } if (v === 0) continue; } }
        // (mix56, Orcish Artillery at 3 life: "deals 2 damage to any target and 3 damage to you"): an ability whose fixed damage or
        // life loss to us, with its life cost, is all of our life
        { const self = effs.filter(e => e && !e.condition && e.n && e.n.kind === 'fixed' && ((e.op === 'damage' && ((e.rd && e.rd.to === 'you') || (e.target && e.target.who === 'you' && !e.target.object))) || (e.op === 'lose_life' && (!e.target || e.target.who === 'you'))))
            .reduce((n, e) => { const v = +e.n.value || 0; if (e.op !== 'damage') return n + v; let m = v; try { m = g.modDamage ? g.modDamage(v, obj, { to: g }) : v; } catch (_) { m = v; } return n + (m > 0 ? m : 0); }, 0) + (+c.life || 0);   // (the damage as the modifiers make it: mix141)
          // (mix73, Netherborn Altar activated at 8 life with five soul counters: "Then you lose 3 life for each soul counter on this
          // artifact", after its cost added a sixth): N life for each counter of a kind on this, counted with the ones this ability adds
          const perCtr = effs.reduce((k, e) => { const m = e && e.op === 'lose_life' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'variable' && /^(\d+) life for each (\S+) counter on (?:this|~)\b/i.exec(String(e.n.formula || '')); if (!m) return k;
            const kind = m[2].toLowerCase(), adds = effs.filter(x => x && x.op === 'put_counter' && String(x.counter_kind || '').toLowerCase() === kind && x.target && x.target.object && x.target.object.or_self).reduce((q, x) => q + (+(x.n && x.n.value) || 0), 0) + (new RegExp('\\b' + kind + ' counter', 'i').test(String(c.other || '')) && !effs.some(x => x && x.op === 'put_counter' && String(x.counter_kind || '').toLowerCase() === kind) ? 1 : 0);
            return k + (+m[1]) * (((obj.counters || {})[kind] || 0) + adds); }, 0);
          // (mix76, Castle Locthwain activated at 1 life: "Draw a card, then you lose life equal to the number of cards in your hand";
          // mix95, The Darkhold at 3 life: "Put a sin counter on The Darkhold. Draw a card for each sin counter on it, then you lose 1
          // life for each card in your hand"): the hand after the ability's draws, its counter draws counted with the counter it adds
          const ctrAfter = kind => ((obj.counters || {})[kind] || 0) + effs.filter(x => x && x.op === 'put_counter' && String(x.counter_kind || '').toLowerCase() === kind && x.target && x.target.object && x.target.object.or_self).reduce((q, x) => q + (x.n && x.n.kind === 'fixed' ? +x.n.value || 0 : 1), 0);
          const hm = effs.map(e => e && e.op === 'lose_life' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind !== 'fixed' && /\b(?:number of cards in your hand|(\d+) life for each card in your hand)\b/i.exec(String(e.n.formula || e.text || ''))).find(Boolean);
          const handLoss = hm ? (hm[1] ? +hm[1] : 1) * (g.you.hand.length + effs.filter(e => e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n).reduce((k, e) => { if (e.n.kind === 'fixed') return k + (+e.n.value || 0);
            const cm = /^a card for each (\S+) counter on (?:it|this|~)\b/i.exec(String(e.n.formula || '')); return k + (cm ? ctrAfter(cm[1].toLowerCase()) : 0); }, 0)) : 0;
          // (mix75, Swiftfoot Boots' equip {1} at 1 life under an opponent's Manabarbs): the lands its mana cost taps, as tapToll prices them
          const per = tapToll(g), mm = per > 0 ? (String(a.text || '').split(':')[0].match(/\{(?:\d+|[WUBRGC](?:\/[WUBRGP])?)\}/g) || []) : [];
          const barbs = per > 0 ? per * Math.min(mm.reduce((k, m) => k + (/^\{\d+\}$/.test(m) ? +m.slice(1, -1) : 1), 0), g.bf.filter(o => o.def.isLand && !o.tapped && !o.phasedOut).length) : 0;
          // (mix85, Reveka and Sandstorm Salvager activated at 2 life under an opponent's Harsh Mentor, "Whenever an opponent activates an
          // ability of an artifact, creature, or land …, this creature deals 2 damage to that player")
          const mentor = actToll(g, obj);
          // (mix98, Clues cracked at 2 and 1 life under an opponent's Kederekt Parasite): the draws' toll, as drawToll prices one draw
          // (a575 g2, Gleaming Splendor's "Two target players each draw a card" at 1 life under an opponent's Orcish Bowmasters: the AI
          // names itself, effects.js PLAYER_SELF_OPS): a target player's draw is ours too
          const dpc = drawToll(g), drew = dpc > 0 ? effs.filter(e => e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you' || e.target.who === 'target_player') && e.n).reduce((k, e) => { if (e.n.kind === 'fixed') return k + (+e.n.value || 0);
            const cm = /^a card for each (\S+) counter on (?:it|this|~)\b/i.exec(String(e.n.formula || '')); return k + (cm ? ctrAfter(cm[1].toLowerCase()) : 0); }, 0) : 0;
          // (mix198 g33, Alexander, Ship's Fool with Illusionist's Bracers beside Black Widow and Trouble in Pairs under Kederekt Parasite):
          // an "each player draws" is ours too and every opponent's, the copies of the ability draw again, and our draw triggers add theirs
          const eachDr = dpc > 0 ? effs.filter(e => e && e.op === 'draw' && !e.condition && e.target && e.target.who === 'each_player' && e.n && e.n.kind === 'fixed').reduce((k, e) => k + (+e.n.value || 0), 0) : 0;
          const cpN = dpc > 0 && (drew + eachDr) > 0 ? 1 + actCopies(g, obj, a) : 1, drewAll = dpc > 0 ? drawChain(g, (drew + eachDr) * cpN, eachDr * cpN) : 0;
          // (house70, Perpetual Timepiece's "Mill two cards" at 4 life under an opponent's Bloodchief Ascension): the cards it puts into
          // our graveyard, at gyToll's price each
          const gpc = gyToll(g), toGy = gpc > 0 ? effs.filter(e => e && e.op === 'mill' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed').reduce((k, e) => k + (+e.n.value || 0), 0) + (c.sacrifice ? 1 : 0) + (c.discard ? 1 : 0) : 0;
          // (mix141 game 44, Heartless Hidetsugu activated at 35 life beside Obosh, the Preypiercer and Tor Wauki the Younger: "deals damage
          // to each player equal to half that player's life total, rounded down", doubled and plus 1 for us too): damage this ability deals
          // to every player, a fixed number or half our life, as the damage modifiers make it (Game#modDamage)
          const eachDmg = effs.reduce((k, e) => { if (!(e && e.op === 'damage' && !e.condition && e.target && e.target.who === 'each_player' && e.n)) return k;
            const hm2 = e.n.kind === 'variable' && /^(?:equal to )?half that player'?s life total, rounded (down|up)$/i.exec(String(e.n.formula || '').trim());
            const v = e.n.kind === 'fixed' ? +e.n.value || 0 : hm2 ? (hm2[1].toLowerCase() === 'down' ? Math.floor(g.you.life / 2) : Math.ceil(g.you.life / 2)) : 0;
            let m = v; try { m = g.modDamage ? g.modDamage(v, obj, { to: g }) : v; } catch (_) { m = v; } return k + (m > 0 ? m : 0); }, 0);
          // (mix146 game 25, Asmodeus the Archfiend's "{B}: Return all cards exiled with Asmodeus to their owner's hand and you lose that much
          // life" at 37 life with 57 cards under it): the cards exiled with this permanent, one life each
          const backLoss = effs.some(e => e && e.op === 'return_from_gy' && e.zone_from === 'exile' && e.target && e.target.object && e.target.object.all && /\bexiled with\b/i.test(String(e.target.object.text || '')))
            && effs.some(e => e && e.op === 'lose_life' && !e.condition && (!e.target || e.target.who === 'you') && e.n && /^that much(?: life)?$/i.test(String(e.n.formula || '').trim()))
            ? (g.table ? g.table.games : [g]).reduce((k, h) => k + h.you.exile.filter(o => o.exiledWith === obj).length, 0) : 0;
          // (a308 game 47: Asmodeus the Archfiend's "{B}: Return all cards exiled with Asmodeus …" activated twelve times with nothing
          // exiled with it, each {B} paid with 2 life under K'rrik, from 22 life to 2): a return of the cards exiled with this permanent,
          // with none there, does nothing
          { const backOf = e => e && e.op === 'return_from_gy' && e.zone_from === 'exile' && e.target && e.target.object && e.target.object.all && /\bexiled with\b/i.test(String(e.target.object.text || ''));
            if (effs.length && effs.some(backOf) && effs.every(e => backOf(e) || (e && e.op === 'lose_life' && e.n && /^that much(?: life)?$/i.test(String(e.n.formula || '').trim())))
              && !(g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o.exiledWith === obj))) continue; }
          const srch = effs.some(e => e && e.op === 'search_library' && !e.condition && (!e.target || e.target.who === 'you')) ? searchToll(g) : 0;   // (mix157: a fetch under Ob Nixilis, Unshackled)
          const gac = gyAnyToll(g), allGy = gac > 0 ? effs.filter(e => e && e.op === 'mill' && !e.condition && e.target && e.target.who === 'each_player' && e.n && e.n.kind === 'fixed').reduce((k, e) => k + (+e.n.value || 0) * (g.table ? g.livingOpps().length + 1 : 1), 0) : 0;
          // (mix206 g12, Twitching Doll's two Spiders made at 4 life under an opponent's Authority of the Consuls, Soul Warden and Starscape
          // Clerics): the creature tokens it makes us, at what each one entering costs (enterToll, ownEnterToll)
          const mkTok = madeToks(g, effs, obj), tokT = mkTok > 0 ? mkTok * (enterToll(g, null) + ownEnterToll(g)) : 0;
          // (mix221 g37, Agatha's Soul Cauldron's "Exile target card from a graveyard" activated at 1 life beside our own Ketramose, the New
          // Dawn): the fixed life our own exile triggers take from us for a card this ability exiles (exileToll, as a cast's)
          const exl = exilesIn(effs) ? exileToll(g) : 0;
          // (a819 g78, Loran of the Third Path's "You and target opponent each draw a card" at 2 life into that opponent's Niv-Mizzet,
          // Parun, "Whenever you draw a card, Niv-Mizzet deals 1 damage to any target"): the target opponent's draw pings, the worst one's
          const oppDr = effs.filter(e => e && e.op === 'draw' && !e.condition && e.target && e.target.who === 'target_opponent' && e.n && e.n.kind === 'fixed').reduce((k, e) => k + (+e.n.value || 0), 0);
          const oppPing = oppDr > 0 && g.table ? oppDr * Math.max(0, ...g.table.games.filter(h => h !== g && !h.eliminated).map(h => { try { return theirDrawPing(h, g); } catch (_) { return 0; } })) : 0;
          const tot = self + perCtr + handLoss + barbs + mentor + dpc * drewAll + gpc * toGy + eachDmg + backLoss + srch + gac * allGy + tokT + exl + oppPing;
          // (a525 g20, Asmodeus the Archfiend's return of four cards at 6 life, its {B} paid with 2 life through K'rrik: dead): the life the
          // activation's own cost pays (Phyrexian mana, Game#activatable cost.life) comes off first
          // (a551 g6, Castle Locthwain at 5 life with three cards in hand, its {B} paid by Talisman of Indulgence's 1 damage): the damage
          // its mana plan takes too (Game#planHurt)
          const payL = tot > 0 ? (() => { try { const i0 = g.activatable(obj, rec); if (!i0) return 0; let h0 = +((i0.cost && i0.cost.life) || 0);
            if (i0.plan) h0 += g.planHurt(i0.plan, g.sourcesFor({ abilityOf: obj, rec })) || 0; return h0; } catch (_) { return 0; } })() : 0;
          if (tot > 0 && tot + payL >= woundLife(g) && !lossMoot(g)) continue;   // (Wound Reflection: woundLife)
          // (mix96 g14, Vislor Turlough at 2 life: "At the beginning of your end step, draw a card, then you lose life equal to the number
          // of cards in your hand"): the cards this ability adds to our hand raise this turn's end-step loss (endToll); held when that
          // makes it lethal and it was not already
          const net = effs.reduce((k, e) => !e || e.condition || !e.n || e.n.kind !== 'fixed' || (e.target && e.target.who && e.target.who !== 'you') ? k : e.op === 'draw' ? k + (+e.n.value || 0) : e.op === 'discard' ? k - (+e.n.value || 0) : k, 0) - (c.discard ? 1 : 0);
          if (net > 0 && g.table && g.table.active === g) { const W = woundLife(g), eb = endToll(g); if (eb < W && endToll(g, { hand: g.you.hand.length + net }) + tot >= W) continue; }
          // (mix175 g2, Golem Foundry's "Create a 3/3 colorless Golem artifact creature token" activated with an empty library beside its
          // own Fateful Discovery, "Whenever an artifact you control enters, draw a card"): the ability's own draws and those our enters
          // triggers take for the tokens it makes are not more than our library holds
          // (mix192 g10, Transmutation Font's "Create your choice of a Blood token, a Clue token, or a Food token" with three cards left beside
          // Fateful Discovery and Parallel Lives): a modal choice of tokens counts its least-drawing option, a token with no count is one,
          // and the token multipliers in play (Game#tokenMultFor) multiply it
          const tokOne = e => { if (!e || e.op !== 'create_token' || e.condition || (e.n && e.n.kind !== 'fixed') || !e.token) return null;
            let m = 1; try { const tt0 = String(e.token.types || '').toLowerCase(); m = g.tokenMultFor ? g.tokenMultFor({ types: new Set(tt0.split(/\s+/).filter(Boolean)) }) || 1 : 1; } catch (_) { m = 1; }
            return Object.assign({}, e, { n: { kind: 'fixed', value: (e.n ? +e.n.value || 0 : 1) * m } }); };
          // (Academy Manufactor, "If you would create a Clue, Food, or Treasure token, instead create one of each"; Chatterfang, "those tokens
          // plus that many 1/1 green Squirrel creature tokens"): the tokens our replacements add (Game#rules tokenSets / tokenExtra, as
          // effects.js makeTokens makes them), each multiplied as it is made
          const tokAll = e => { const one = tokOne(e); if (!one) return [one];
            let R = null; try { R = g.rules(); } catch (_) { R = null; } if (!R) return [one];
            const mult = spec => { try { const tt = String((spec && spec.types) || '').toLowerCase(); return g.tokenMultFor({ types: new Set(tt.split(/\s+/).filter(Boolean)) }) || 1; } catch (_) { return 1; } };
            const base = e.n ? +e.n.value || 0 : 1, nm = String(e.token.name || '').toLowerCase(), words = String(e.token.types || '').toLowerCase().split(/[\s\u2014-]+/);
            const out = [one];
            for (const x of R.tokenSets || []) { if (!(x.only || []).some(w => nm === w || words.includes(w))) continue;
              for (const spec of x.tokens || []) { if (!x.plus && String(spec.name || '').toLowerCase() === nm) continue; out.push({ op: 'create_token', token: spec, n: { kind: 'fixed', value: (x.plus ? 1 : base) * mult(spec) } }); } }
            for (const x of R.tokenExtra || []) if (x && x.token) out.push({ op: 'create_token', token: x.token, n: { kind: 'fixed', value: (x.per ? base : +x.n || 0) * mult(x.token) } });
            return out; };
          const tokEffs = effs.flatMap(e => e && e.op === 'modal' && e.modes && (e.modes.options || []).length && (e.modes.choose === 1 || e.modes.choose == null) ? [{ op: '_modal', opts: e.modes.options.map(o => [].concat(o).flatMap(tokAll)) }] : tokAll(e));
          const tokDraw1 = e => { if (!e) return 0;
            const tt = String(e.token.types || '').toLowerCase();
            return (+e.n.value || 0) * g.bf.reduce((q, src) => src.phasedOut || src.neutered ? q : q + (src.def.triggers || []).reduce((z, r) => { const t = r.a && r.a.trigger; if (!t || t.event !== 'etb' || t.controller_scope === 'opponent' || t.condition || t.once_each_turn) return z;
              const sub = t.subject || {}; if (sub.or_self || sub.controller === 'opp' || !(sub.types || []).length || !sub.types.some(x => x === 'permanent' || tt.includes(x))) return z;
              return z + (r.a.effects || []).reduce((y, x) => y + (x && x.op === 'draw' && !x.condition && !optional(r, x) && (!x.target || x.target.who === 'you') && x.n && x.n.kind === 'fixed' ? +x.n.value || 0 : 0), 0); }, 0), 0); };
          const tokDraw = tokEffs.reduce((k, e) => k + (e && e.op === '_modal' ? Math.min(...e.opts.map(o => o.reduce((q, x) => q + tokDraw1(x), 0))) : tokDraw1(e)), 0);
          // (mix198 g22, Wizard Class's "{2}{U}: Level 2" with one card left: "When this Class becomes level 2, draw two cards"): the draws of
          // the level_up trigger for the level this ability gains
          const lvM = /:\s*level (\d+)\s*$/i.exec(String(a.text || '').trim());
          const lvDraw = !lvM ? 0 : (obj.def.triggers || []).reduce((k, r) => { const t = r.a && r.a.trigger; if (!t || t.event !== 'level_up' || !t.condition) return k;
            const cm = /^(?:when this class )?becomes level (\d+)$/i.exec(String(t.condition.text || '').trim()); if (!cm || cm[1] !== lvM[1]) return k;
            return k + (r.a.effects || []).reduce((z, x) => z + (x && x.op === 'draw' && !x.condition && !optional(r, x) && (!x.target || x.target.who === 'you') && x.n && x.n.kind === 'fixed' ? +x.n.value || 0 : 0), 0); }, 0);
          if ((tokDraw > 0 || lvDraw > 0) && Math.max(0, net) + tokDraw + lvDraw > g.you.library.length) continue; }
        // Outlast (702.107, K7c): tap the creature for a counter only when it would not attack this turn anyway — after
        // combat (second main phase), or summoning sick without haste — and the mana is spare (cheapest ability last).
        if (rec.outlast) {
          if (obj.tapped || !(g.phase === 'main2' || (obj.sick && !g.hasKw(obj, 'haste')) || g.hasKw(obj, 'defender'))) continue;
          const info = g.activatable(obj, rec);
          if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj, rec, info, v: 1 / (1 + info.cost.generic + info.cost.pips.length) });
          continue;
        }
        // Level up (702.87, K7e): a level counter when the mana is spare, never past the top striation (more changes nothing).
        if (rec.levelUpKw) {
          if (((obj.counters || {}).level || 0) >= require('./k7e').levelTop(obj.def)) continue;
          const info = g.activatable(obj, rec);
          if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj, rec, info, v: 1.2 / (1 + info.cost.generic + info.cost.pips.length) });
          continue;
        }
        if (rec.levelUp) {                                       // Class: level up when it can be afforded
          // (a211 g33: Cleric Class to level 3, "When this Class becomes level 3, return target creature card from your graveyard to
          // the battlefield", with an empty graveyard) a level that adds only "when this Class becomes level N" triggers, none with a
          // target now, waits
          const gained = [].concat(obj.def.triggers || [], obj.def.statics || [], obj.def.activated || [], obj.def.manaAbilities || [], obj.def.replacements || []).filter(r => r && r.minLevel === rec.levelUp);
          if (gained.length && gained.every(r => r.a && r.a.trigger && r.a.trigger.event === 'level_up') && !gained.some(r => g.targetsAvailable(r.a.effects || [], obj, { words: r.a.text || '' }))) continue;
          const info = g.activatable(obj, rec);
          if (info && !(reserve && avail - info.cost.generic - info.cost.pips.length < reserve)) out.push({ obj, rec, info, v: 1.5 / (1 + info.cost.generic + info.cost.pips.length) });
          continue;
        }
        // Never sacrifice other permanents for value, never cash in a permanent for a card —
        // except a land that turns itself into another land (fetch lands, Evolving Wilds).
        // The land searched for is in the object's types, or only in the text ("a basic land card": Escape Tunnel).
        const findsLand = searchFindsLand;
        const fetch = obj.def.isLand && c.sacrifice && /\bsacrifice this\b/i.test(a.text || '') && effs.some(e => findsLand(e) && landLeftFor(g, e, obj));   // (house C68: with a land left to find)
        // …and a permanent built to be cashed in: Wayfarer's Bauble, Burnished Hart and Sakura-Tribe Elder for lands,
        // Seal of Primordium or Haywire Mite when an opponent has something worth the trade.
        const selfSac = ex('cashin') && c.sacrifice && c.sacrifice.or_self && !obj.isCommander;
        const rampSac = selfSac && effs.some(e => findsLand(e) && e.zone_to === 'battlefield' && landLeftFor(g, e, obj));
        const answerSac = selfSac && g.table && effs.length === 1 && (effs[0].op === 'destroy' || effs[0].op === 'exile') && effects.isPhantom(effs[0])
          && g.foreignBf().some(o => F.matches(g, Object.assign({}, effs[0].target.object, { controller: null }), o, obj) && !g.hasKw(o, 'hexproof') && !g.hasKw(o, 'shroud') && threat(g, o) >= 6);
        // A combo deck: a sacrifice outlet that puts a wanted piece into the graveyard.
        const comboSac = c.sacrifice && comboPlan(g) && comboState(g).missing.length && g.bf.some(o => o !== obj && comboWanted(g, o.def) && F.matches(g, Object.assign({}, c.sacrifice, { other: false }), o, obj));
        // A permanent that cashes itself in for tokens (Crowded Crypt: a 2/2 for each corpse counter): when it makes at least two
        // (none at all with no counters: F.quantity reads the count as the ability would resolve).
        const tokenSac = selfSac && effs.length && effs.every(e => e.op === 'create_token') && effs.reduce((n, e) => n + (F.quantity(g, e.n, { src: obj }, 1) || 0), 0) >= 2;
        // P49: a Clue or Food token (111.10b/f) is made to be cashed in: a Clue with the mana spare after the main play (second main
        // phase), a Food when the life is wanted (20 or less). A Treasure is mana (Game#sources), not an ability here.
        const cashTok = obj.isToken && c.sacrifice && c.sacrifice.or_self && g.phase === 'main2'
          && (F.hasSub(g, obj, 'clue') || (F.hasSub(g, obj, 'food') && g.you.life <= 20));
        // house C12 (The Odd Acorn Gang: every Squirrel tapped to give another +2/+2 and trample, then no attack, two turns running):
        // a creature that could attack is not tapped in our own main phase for a pump or keyword that lasts the turn: the
        // attacker is worth more than the bonus on another
        if (c.tap && g.isCreature(obj) && g.table && g.table.active === g && (g.phase === 'main1' || g.phase === 'main2') && effs.length > 0 && effs.every(e => e.op === 'pump' || e.op === 'grant_keyword') && (g.phase === 'main2' || canAttack(g, obj))) continue;
        // (a204 game 2: Akiri, Fearless Voyager, "{W}: You may unattach an Equipment from a creature you control. If you do, tap that
        // creature and it gains indestructible until end of turn", used four times a main phase between equips: every creature
        // tapped, no attack, the mana gone): an ability that taps a creature of ours for a protection that lasts the turn is an
        // answer to a threat, not a main-phase play while nothing is on the stack
        if (g.table && g.table.active === g && (g.phase === 'main1' || g.phase === 'main2') && !(g.table.stack || []).length && effs.length > 1
          && effs.some(e => e.op === 'tap' && e.target && e.target.object && e.target.object.controller === 'you')
          && effs.some(e => e.op === 'grant_keyword' && PROTECT_KW.test(e.keyword || ''))
          && effs.every(e => e.op === 'tap' || e.op === 'attach' || (e.op === 'grant_keyword' && PROTECT_KW.test(e.keyword || '')))) continue;
        // house C15 (Sensei's Divining Top: "{T}: Draw a card, then put this artifact on top of its owner's library", drawn back and
        // recast every turn, five turns running): a draw that puts its own source on top of the library is the same card back
        // next draw step: nothing gained, a mana and the draw step lost
        if (effs.some(e => e.op === 'draw') && effs.some(e => e.op === 'tuck' && e.zone_to === 'library' && e.library_position === 'top' && e.target && e.target.object && e.target.object.or_self) && effs.every(e => e.op === 'draw' || e.op === 'tuck')) continue;
        // house C32 (Tekuthal: five indestructible counters bought in one turn, 20 life and 15 counters, when one does the job): a
        // keyword counter on the source itself is worth nothing once it has one
        if (effs.length === 1 && effs[0].op === 'put_counter' && effs[0].target && effs[0].target.object && effs[0].target.object.or_self && /^(?:indestructible|flying|first strike|double strike|deathtouch|hexproof|lifelink|menace|reach|trample|vigilance|haste|shield)$/i.test(String(effs[0].counter_kind || '')) && ((obj.counters || {})[String(effs[0].counter_kind).toLowerCase()] || 0) > 0) continue;
        // house C14 (Magda, Brazen Outlaw: 14 Treasures made, "Sacrifice five Treasures: Search your library for an artifact or
        // Dragon card, put that card onto the battlefield" never used): tokens given up to put a card from the library onto the
        // battlefield are spent, when the library holds a card of mana value 4 or more to find
        const tokTutor = c.sacrifice && c.sacrifice.token && !c.sacrifice.or_self && effs.some(e => e.op === 'search_library' && e.zone_to === 'battlefield' && !searchFindsLand(e) && tutorFinds(g, e, obj, 4));
        // house C5 (Mind Stone 62 rounds, Commander's Sphere 43, Hedron Archive 17, never cashed): a mana rock that sacrifices itself
        // for cards is cashed in once its mana no longer matters and the hand has run dry: eight lands out, at most one card in
        // hand, after the turn's main play (second main phase)
        const drawSac = selfSac && !g.isCreature(obj) && g.phase === 'main2' && effs.length > 0 && effs.every(e => e.op === 'draw' && (!e.target || e.target.who === 'you' || e.target.who === 'controller'))
          && (obj.def.manaAbilities || []).length > 0 && landsInPlay(g) >= 8 && g.you.hand.length <= 1;
        if (c.sacrifice && !fetch && !rampSac && !answerSac && !comboSac && !tokenSac && !cashTok && !drawSac && !tokTutor) continue;
        // online decks 24 Dec (Faerie Mastermind's "{3}{U}: Each player draws a card" at every spare mana): a draw for every
        // player is a card for each opponent too: only with our "whenever an opponent draws" permanents to pay for it (estimate)
        if (g.table && effs.length && effs.every(e => e.op === 'draw' && e.target && e.target.who === 'each_player') && effects.estimate(g, effs, { src: obj }) <= 0) continue;
        // online decks 24 Dec (Scavenging Ooze exiled our own Rampant Growth, Kodama's Reach): "exile target card from a graveyard. If
        // it was a creature card, …" only at a creature card, or a card of an opponent's
        if (effs[0] && effs[0].op === 'exile' && effs[0].target && effs[0].target.object && effs[0].target.object.zone === 'graveyard' && /\bif it was a creature card\b/i.test(String(a.text || ''))) {
          const gys = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]);
          if (!gys.some(h => h.you.graveyard.some(o => o.def.isCreature || h !== g))) continue;
        }
        // Not when drawing or milling yourself would run the library out.
        // r9 game 64 (Gleaming Splendor "{2}{W}: Two target players each draw a card" at a library of four, one opponent left): more
        // target players than there are opponents makes us one of them
        const liveOpps = g.table ? g.table.games.filter(h => !h.eliminated && h !== g).length : 1;
        const drawsUs = drawsOwn(effs) || effs.some(e => e && e.op === 'draw' && e.target && e.target.who === 'target_player' && (+e.target.n_targets || 1) > liveOpps);
        if (drawsUs && (g.you.library.length <= 20 || wouldDeck(g, 2) || (effs.every(e => e.op !== 'mill') && g.you.hand.length >= 10))) continue;   // (house C62: a draw inside a branch counts, Thrasios; C70: no more cards drawn into a hand of ten)
        // (mix210 g7, Wight of the Reliquary's "{T}, Sacrifice another creature: Search your library for a land card" with an empty library
        // beside its own Moldervine Reclamation, "Whenever a creature you control dies, you gain 1 life and draw a card"): the draws our
        // dies triggers take for the creature the cost sacrifices (the one that draws least) are not more than our library holds
        if (c.sacrifice && (c.sacrifice.types || []).includes('creature')) {
          const cands = g.bf.filter(o => o !== obj && !o.phasedOut && (o.home || g) === g && g.isCreature(o));
          const least = cands.length ? Math.min(...cands.map(o2 => dieDraws(g, o2))) : 0;
          if (least > 0 && least > g.you.library.length) continue;
        }
        // A discard cost (Anje, rummaging): only with cards to spare — madness cards we can then cast, extra lands.
        // …and on a combo plan, a discard that puts a wanted piece in the graveyard, or pays for a tutor.
        const comboDisc = c.discard && comboPlan(g) && comboState(g).missing.length && typeof c.discard === 'number'
          && (g.you.hand.some(o => comboWanted(g, o.def)) || (effs.some(e => e.op === 'search_library') && cheapDiscard(g, obj, c.discard)));
        // "Discard a card at random": the card is not ours to pick, so only when EVERY card in hand is one we would let go (cheapDiscard
        // on the whole hand: spare lands, madness cards, dead cards). Never with an empty hand (it cannot be paid).
        const rdA = RA.read(a, obj.def);
        const randDisc = rdA.parts.some(p => p.k === 'discard_random');
        if (randDisc && !(g.you.hand.length && cheapDiscard(g, null, g.you.hand.length))) continue;
        // "Return a land you control to its owner's hand": only while a land drop is still unused this turn, so the land can be replayed
        // at once (the ability costs a land's worth of tempo, never a land); and never the last land.
        const retLand = rdA.parts.find(p => p.k === 'return_own' && p.f.types.includes('land') || p.k === 'return_own' && p.f.subs.some(x => ['plains', 'island', 'swamp', 'mountain', 'forest'].includes(x)));
        if (retLand && !(g.you.landsPlayed < g.landPlays() && g.bf.filter(o => g.isLandObj(o)).length > 1)) continue;
        // "Return an artifact you control to its owner's hand: you may put an artifact card from your hand onto the battlefield" (Master
        // Transmuter): only to put in a card that costs clearly more than what goes back, and never by returning the source itself.
        const retOwn = !retLand && ex('bounceput') && rdA.parts.find(p => p.k === 'return_own');
        const putHand = retOwn && effs.length === 1 && effs[0].op === 'play_from_zone' && effs[0].zone_from === 'hand' && effs[0].zone_to === 'battlefield' ? effs[0] : null;
        if (putHand) {
          const back = returnPick(g, g.bf.filter(o => o !== obj && !o.phasedOut && RA.fits(g, F, retOwn.f, o)), obj);
          const want = (putHand.target && putHand.target.object) || {};
          const price = back ? (back.isToken ? 2 : back.def.mv || 0) : 99;
          if (!g.you.hand.some(h => !h.def.isLand && F.matches(g, Object.assign({}, want, { zone: null, controller: null }), h, obj) && (h.def.mv || 0) >= price + 3)) continue;
        }
        if (c.discard && !comboDisc && !randDisc && !(ex('loot') && typeof c.discard === 'number' && effs.some(e => e.op === 'draw') && cheapDiscard(g, obj, c.discard))) continue;
        if (c.life && !(fetch && c.life <= 2 && g.you.life > 10)) continue;
        const isAttach = effs.some(e => e.op === 'attach');
        const hasteHost = isAttach && comboPlan(g) && grantsHaste(obj.def) && g.bf.find(o => isHost(g, o.def) && o.sick && o !== obj.attachedTo && (comboState(g).own || comboState(g).missing).length === 0);
        const clamp = isAttach && ex('clamp') && clampHosts(g, obj).length > 0 && !(obj.attachedTo && clampHosts(g, obj).includes(obj.attachedTo));
        // A myriad equipment on a host whose copies do nothing moves once a host worth copying is there.
        const myriadMove = isAttach && obj.attachedTo && grantsMyriad(obj.def) && !myriadHost(g, obj.attachedTo) && g.bf.some(o => o !== obj.attachedTo && myriadHost(g, o));
        if (isAttach && obj.attachedTo && !hasteHost && !clamp && !myriadMove) continue;
        if (isAttach && g.table && g.bf.some(o => g.isCreature(o) && targetDoomed(g, o)) && !g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o) && !g.isForeign(o) && o !== obj && !targetDoomed(g, o))) continue;
        // …and it stays off a creature it would only weaken: it waits for a token.
        if (isAttach && !obj.attachedTo && !hasteHost && ex('clamp') && clampPays(g, obj) && !clampHosts(g, obj).length) continue;
        // (v, mix760 g1, mix628 g11, mix635: Balan, Wandering Knight's "{1}{W}: Attach all Equipment you control to Balan." activated
        // again with every Equipment already on it): an attach of all of a kind we control to the source moves nothing when none of
        // them is attached elsewhere (or there is none)
        if (isAttach && effs.every(e => e.op !== 'attach' || (e.target && e.target.object && e.target.object.all && e.target.object.controller === 'you'))
          && !effs.some(e => { const f = e.op === 'attach' && e.target && e.target.object; if (!f) return false;
            try { return g.bf.some(o => o !== obj && o.zone === 'battlefield' && !o.phasedOut && !g.isForeign(o) && o.attachedTo !== obj && F.matches(g, Object.assign({}, f, { all: null, controller: null }), o, obj)); } catch (_) { return true; } })) continue;
        if (isAttach && !g.bf.some(o => g.isCreature(o) && o !== obj)) continue;
        if (!effs.length) continue;
        // (u mix375 g10, 50 activations in the mix logs, every one resolving as nothing: Forge of Heroes' "Choose target commander that
        // entered this turn" with none; Sanctum of Eternity's "Return target commander you own" the same): a target the data files by its
        // words alone, a commander, with no permanent on any battlefield those words fit (602.2b: no legal target, no activation)
        if (g.targetsAvailable && effs.some(e => e.target && e.target.n_targets && !e.target.up_to && e.target.object && !(e.target.object.types || []).length && !(e.target.object.sub || []).length && !e.target.object.zone && /\btarget commanders?\b/i.test(String(e.target.object.text || ''))) && !g.targetsAvailable(effs, obj, { words: (rec.a && rec.a.text) || '' })) continue;
        // (u mix301 g15, 188 activations in the mix logs that did nothing: Goblin Welder's "Choose target artifact a player controls and
        // target artifact card in that player's graveyard" with an artifact on one player's battlefield and the card in another's
        // graveyard, or no swap worth making): the pair effects.js 'swap' would choose, none, nothing happens
        { const sw = effs.flatMap(e => (e && e.op === 'branch' ? e.sub || [] : [e])).find(e => e && e.op === 'sacrifice_forced');
          let rdS = null; if (sw) { try { rdS = sw.rd && sw.rd.form ? sw.rd : require('./read/sacrifice_forced').read(sw, rec.a || null, obj.def, undefined); } catch (_) { rdS = null; } }
          if (rdS && rdS.form === 'swap') {
            const ty = rdS.type, PT = new Set(['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle']), seats = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
            const permOk = o => o.zone === 'battlefield' && !o.phasedOut && (ty === 'permanent' || F.matches(o.home || g, { types: [ty] }, o, obj));
            const cardOk = c => (ty === 'permanent' ? [...c.def.types].some(t => PT.has(t)) : c.def.types.has(ty));
            const cardsOf = o => ((o.home || g).you.graveyard || []).filter(cardOk);
            const perms = seats.flatMap(h => h.bf.filter(o => permOk(o) && effects.legalTarget(g, o, { src: obj }) && cardsOf(o).length));
            if (!perms.length || !(g.pilot.chooseSwapPair ? g.pilot.chooseSwapPair(g, perms, cardsOf, obj) || [] : []).length) continue; } }
        // (u mix307 g10, 41 activations in the mix logs that did nothing: Scroll Rack's "Exile any number of cards from your hand face down.
        // Put that many cards from the top of your library into your hand" with our hand empty): a step that takes any number of cards
        // from our hand, the rest counted on it, with no card there
        if (effs[0] && effs[0].zone_from === 'hand' && (effs[0].op === 'exile' || effs[0].op === 'tuck' || effs[0].op === 'discard') && effs[0].n && effs[0].n.kind === 'variable' && /^any number of cards$/i.test(String(effs[0].n.formula || '').trim()) && !g.you.hand.some(h => h !== obj)) continue;
        // (u mix402-409, Captain Sisay's "{T}: Search your library for a legendary card, reveal that card, put it into your hand" with no
        // legendary card left, 15 activations finding nothing; Marvin, Murderous Mimic copying it, 7 more): an ability that only searches
        // our own library, with no card there its words fit (landLeftFor: a player knows their own deck list), does nothing
        if (effs.some(e => e && e.op === 'search_library') && effs.every(e => e && (e.op === 'shuffle' || (e.op === 'search_library' && (!e.zone_from || e.zone_from === 'library') && (!e.target || !e.target.who || e.target.who === 'you') && !e.condition))) && effs.filter(e => e.op === 'search_library').every(e => !landLeftFor(g, e, obj))) continue;
        // (u mix401 g8, Emry, Lurker of the Loch's "{T}: Choose target artifact card in your graveyard. You may cast that card this turn"
        // aimed at Nettlecyst after the turn's mana went on a commander, four turns running; 259 of 551 aimed Emry activations in the mix
        // logs never cast their card): a permission to cast a target card from a graveyard this turn (read/play_from_zone.js gy_target),
        // with no such card the mana left after the ability's own cost pays for, does nothing
        if (effs.length === 1 && effs[0].op === 'play_from_zone' && effs[0].zone_from === 'graveyard' && effs[0].target && effs[0].target.n_targets) {
          let rdG = null; try { rdG = effs[0].rd && effs[0].rd.form ? effs[0].rd : require('./read/play_from_zone').read(effs[0], rec.a || null, obj.def); } catch (_) { rdG = null; }
          if (rdG && rdG.form === 'gy_target' && rdG.verb !== 'play' && !rdG.free) {
            const pips = String((rec.a && rec.a.cost && rec.a.cost.mana) || '').match(/\{[^}]*\}/g) || [];
            const left = g.available() - pips.reduce((n, q) => n + (/^\{\d+\}$/.test(q) ? +q.slice(1, -1) : /^\{x\}$/i.test(q) ? 0 : 1), 0);
            const fo = Object.assign({}, effs[0].target.object || {}, { zone: null, controller: null });
            const gys = rdG.anyGy && g.table ? g.table.games.filter(h => !h.eliminated).map(h => h.you.graveyard) : [g.you.graveyard];
            let fits = true; try { fits = gys.flat().some(c => c !== obj && !c.def.isLand && F.matches(g, fo, c, obj) && (c.def.mv || 0) <= left); } catch (_) { fits = true; }
            if (!fits) continue; } }
        // (u mix194 g18, 44 activations in 8 games: Essence Bottle's "{T}, Remove all elixir counters from this artifact: You gain 2 life
        // for each elixir counter removed this way" with none; Sage of Hours' "For each five counters removed this way, take an extra turn"
        // with four): an ability counted only on the counters its cost removes from the source, with too few there, does nothing
        // (mix269 g4: Hankyu's granted "{T}, Remove all aim counters from Hankyu: This creature deals damage … equal to the number of aim
        // counters removed this way" activated by Ohabi Caleria just after the equip, no aim counter: the counters of the granting permanent)
        { const rm = /^all ([+\-\w/]+) counters( from the granting permanent)?$/i.exec(String(c.remove_counter || '').trim());
          if (rm && effs.every(e => e.n && e.n.kind === 'variable' && /\bremoved this way\b/i.test(String(e.n.formula || '')))) {
            const on = rm[2] ? rec.granter : obj; if (!on) continue;
            const have = (on.counters || {})[rm[1].toLowerCase()] || 0, per = effs.some(e => /\bfor each five\b/i.test(String(e.n.formula || ''))) ? 5 : 1;
            if (have < per) continue; } }
        // "{0}: If this creature is tapped, …" (Eater of the Dead): nothing happens while the condition is false.
        if (effs.length === 1 && effs[0].op === 'branch' && effs[0].condition && F.condition(g, effs[0].condition, { src: obj }) !== true) continue;
        // tw a16 (Incubation Druid's "Adapt 3" with counters on it, six times a turn): the one effect's own condition false now
        // ("If this creature has no +1/+1 counters on it"): nothing happens (an unread condition, null, is left to the rest)
        if (effs.length === 1 && effs[0].op !== 'branch' && effs[0].condition) { let cv = null; try { cv = F.condition(g, effs[0].condition, { src: obj }); } catch (_) { cv = null; } if (cv === false) continue; }
        // tw a34 game 169 (Shalai, Voice of Plenty under Solemnity): an ability that only puts counters, none of which can be put (deadNow)
        // (u mix423 g17, Guinan, Ancient Advisor's "{1}, {T}: Put a +1/+1 counter on each creature you control that entered this turn. If you
        // put two or more +1/+1 counters on creatures this way, draw a card" with none entered, 6 activations a game): a branch after
        // them that rides on what they did (deadNow judges it) is no reason either
        if (effs.every((e, i) => e.op === 'put_counter' || (e.op === 'grant_keyword' && e.target && e.target.object && e.target.object.all) || (i > 0 && e.op === 'branch')) && g.you && deadNow(g, effs, { src: obj })) continue;   // (tw r9 game 176: Goro-Goro and Satoru's mass haste, all of them hasty already)
        // (u: Cloudspire Coordinator, Maturation Chamber: an ability that only makes tokens, none now (deadNow); Kilnmouth Dragon's "{T}:
        // This creature deals damage equal to the number of +1/+1 counters on it to any target" with none: one that only deals, draws,
        // gains or drains an amount that is 0 now)
        if (effs.every(e => e.op === 'create_token' || (DEAD_MAG.has(e.op) && e.op !== 'add_mana')) && g.you && deadNow(g, effs, { src: obj })) continue;
        if (effs[0] && effs[0].op === 'search_library' && g.you && deadNow(g, effs, { src: obj })) continue;   // (a381 g20: Oriq Loremage under Ashiok, Dream Render)
        if (effs.length >= 2 && effs[0].op === 'discard' && effs.slice(1).every(e => e.op === 'draw' || (e.op === 'branch' && e.condition && /^if you do\b/i.test(String(e.condition.text || '').trim()))) && g.you && deadNow(g, effs, { src: obj })) continue;   // (u mix428 g7: Gristle Glutton with an empty hand)
        if (effs.length >= 2 && effs[0].op === 'draw' && effs[1].op === 'discard' && effs.every(e => e.op === 'draw' || e.op === 'discard' || e.op === 'put_counter') && g.you && deadNow(g, effs, { src: obj })) continue;
        if (effs.length && effs.every(e => (e.op === 'pump' || e.op === 'grant_keyword') && e.target && e.target.object && String(e.target.object.text || '').trim().toLowerCase() === 'attacking') && g.you && deadNow(g, effs, { src: obj })) continue;   // (u mix398 g21: Suki, Kyoshi Captain before combat)
        if (effs[0] && effs[0].op === 'play_from_zone' && effs[0].rd && (effs[0].rd.pool === 'hand_suspend' || (effs[0].rd.pool === 'hand' && effs[0].rd.form === 'put')) && g.you && deadNow(g, effs, { src: obj })) continue;   // (u mix339 g23: The Face of Boe with no suspend card it can cast)   // (connive X at 0: Spymaster's Vault)
        // (u mix222 g18 and 114 more in the mix logs: Nesting Grounds' "Move a counter from target permanent you control onto a second
        // target permanent" aimed at a Plains with nothing on it; Goldberry, River-Daughter the same): a move of counters from a target
        // when nothing it may take them from has a counter moves nothing
        { const mv = effs[0] && effs[0].op === 'remove_counter' && effs[1] && effs[1].op === 'put_counter' && effs[0].target && effs[0].target.n_targets && effs[0].target.object;
          if (mv && !mv.or_self) { let any = true; try { const ff = Object.assign({}, mv, { controller: null, text: null }); any = (g.table ? g.table.games : [g]).some(h => (mv.controller === 'you' ? h === g : mv.controller === 'opp' ? h !== g : true) && h.bf.some(o => o.zone === 'battlefield' && Object.values(o.counters || {}).some(v => v > 0) && F.matches(h, ff, o, obj))); } catch (_) { any = true; }
            if (!any) continue;
            // (u mix299 g24, mix155 g29 and five more: Nesting Grounds moving a +1/+1 counter off our only creature onto a Plains): a move
            // of one counter needs a pair, a permanent it may take from and a second one where that counter does something: a P/T counter
            // on a creature, loyalty on a planeswalker, lore on a Saga, any other kind on a permanent whose words name it; a good counter
            // onto ours, a harmful one onto an opponent's (mix29x: Resourceful Defense's "any number of counters" from Out of Time's time
            // counters onto a Plains, none moved: the same, as pilot chooseCountersToMove picks)
            const to = effs[1].target && effs[1].target.n_targets && effs[1].target.object, one = effs[0].rdMove && ['one', 'n', 'any', 'some'].includes(effs[0].rdMove.amount);
            if (to && one && !to.or_self) { let pair = true; try {
              const gs = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]), ff = Object.assign({}, mv, { controller: null, text: null }), ft = Object.assign({}, to, { controller: null, text: null });
              const matters = (k, d, h) => /^[+-]\d+\/[+-]\d+$/.test(k) ? h.isCreature(d) : k === 'loyalty' ? d.def.types.has('planeswalker') : k === 'lore' ? (d.def.subtypes || []).includes('Saga') : String(d.def.text || '').toLowerCase().includes(k.toLowerCase() + ' counter');
              const kindOk = k => !(effs[0].rdMove && effs[0].rdMove.kind) || k === effs[0].rdMove.kind;
              pair = gs.some(hs => (mv.controller === 'you' ? hs === g : mv.controller === 'opp' ? hs !== g : true) && hs.bf.some(src => src.zone === 'battlefield' && F.matches(hs, ff, src, obj) && Object.entries(src.counters || {}).some(([k, n]) => n > 0 && kindOk(k)
                && gs.some(hd => (to.controller === 'you' ? hd === g : to.controller === 'opp' ? hd !== g : true) && (COUNTERS_BAD.has(k) ? hd !== g : hd === g) && hd.bf.some(d => d !== src && d.zone === 'battlefield' && F.matches(hd, ft, d, obj) && matters(k, d, hd))))));
            } catch (_) { pair = true; }
              if (!pair) continue; } } }
        // (u mix286 g17, mix272 g9 and 7 more in the current build: The Darkness Crystal's "Put target creature card exiled with The Darkness
        // Crystal onto the battlefield" activated with no card exiled with it, or only a commander gone home): a target "card exiled with
        // <this>" needs a card in an exile that this exiled (obj.exiledWith), of the kind named
        // (Sisters of Stone Death's "{2}{B}: Put a creature card exiled with Sisters of Stone Death onto the battlefield", no target: the same)
        { const xw = effs.find(e => e && e.target && !e.target.up_to && e.target.object && e.target.object.zone === 'exile' && /^(?:[a-z]+ cards? )?exiled with (.+)$/i.test(String(e.target.object.text || '').trim()));
          if (xw) { const m = /^(?:[a-z]+ cards? )?exiled with (.+)$/i.exec(String(xw.target.object.text).trim()), who = m && m[1].trim();
            if (!who || /^(?:~|it|this (?:artifact|creature|enchantment|permanent|land))$/i.test(who) || who.toLowerCase() === String(obj.def.name || '').toLowerCase()) {
              const ts = xw.target.object.types || [];
              const any = (g.table ? g.table.games : [g]).some(h => h.you.exile.some(c => c.exiledWith === obj && ts.every(t => c.def.types.has(t))));
              if (!any) continue; } } }
        if (effs.some(e => e.op === 'phase_out')) continue;        // phasing your own creature out is a response, not a main-phase play
        if (effs.some(e => e.op === 'transform_flip') && /\bface[- ]down\b/i.test(a.text || '')) continue;   // Kaust: used in combat (combatFlips)
        const untapOnly = effs.every(e => e.op === 'untap');
        // A combo piece the plan wants in the graveyard that can kill itself with its own -1/-1 counters (Devoted Druid).
        if (untapOnly && comboPlan(g) && comboWanted(g, obj.def) && minusSelf(rec, obj.def)) {
          const info = g.activatable(obj, rec);
          if (info) { out.push({ obj, rec, info, v: 50 }); continue; }
        }
        if (untapOnly) {
          // Worth it only to re-use a tapped creature's tap ability (Krenko + Thousand-Year Elixir).
          const f = effs[0].target && effs[0].target.object;
          if (!f || !(f.types || []).some(t => /creature|permanent/.test(t))) continue;
          if (!g.bf.some(o => o !== obj && o.tapped && g.isCreature(o) && reuseTap(g, o) && F.matches(g, f, o, obj))) continue;
          // T205: a per-turn guard as well: the same untap-only ability twice a turn at most, so no pair of untappers can cycle.
          if (untapUses(g, obj, rec) >= 2) continue;
        }
        let v = isAttach ? 2 : effects.estimate(g, effs, { src: obj });
        if (!isAttach && v <= 0) v = Math.max(v, ownBounceWorth(g, effs, obj), exileToPlayWorth(g, effs, obj));
        // mix370 g17 (Rogue's Passage's "{4}, {T}: Target creature can't be blocked this turn" left up with six Forests, an 80/79 Titanbones
        // and the last opponent at 15 behind one blocker, no attack): making a creature of ours unblockable is worth it when its hit then kills
        if (!isAttach && v <= 0 && unblockKill(g, effs, obj, c)) v = 6;
        if (v <= 0 || !effects.graveyardReady(g, effs, { src: obj })) continue;
        // Tapping an attacker to mill instead: only when it mills far more than it would hit for.
        if (c.tap && g.isCreature(obj) && effs.every(e => e.op === 'mill')) {
          const ch = g.chars(obj);
          if (g.phase === 'main1' && canAttack(g, obj) && ch.power * 2.3 >= ch.toughness) continue;
        }
        // Team pumps are only worth mana before attackers are declared.
        // (an evasion rider on our own creatures — "can't be blocked [except by ...]" — is part of the pump: a203 game 15, Agility
        // Bobblehead's haste + "can't be blocked except by creatures with haste" activated with no creature at all)
        const pumpLike = e => e.op === 'pump' || e.op === 'grant_keyword' || (e.op === 'restriction' && /^(?:cant_be_blocked|blocked_only_by)$/.test(e.restriction_kind || '') && e.target && e.target.object && e.target.object.controller === 'you');
        if (g.phase !== 'main1' && effs.every(pumpLike)) continue;
        // (a563 g9, Viscid Lemures' "{0}: This creature gets -1/-0 and gains swampwalk until end of turn" activated twenty times a turn,
        // to -1 power): on itself only, a keyword it already has and no pump up gains it nothing
        if (effs.length && effs.every(e => e && (e.op === 'pump' || e.op === 'grant_keyword') && e.target && !e.target.n_targets && e.target.object && e.target.object.or_self && !e.target.object.all)
          && effs.some(e => e.op === 'grant_keyword')   // (house mix465: Charix's "+X/-X" alone is a pump, an X amount is not "nothing up")
          && effs.every(e => e.op === 'pump' ? [(e.pump || {}).p, (e.pump || {}).t].every(v => v == null || v === '' || (/^[+-]?\d+$/.test(String(v).trim()) && +v <= 0)) : !!e.keyword && (() => { try { return g.hasKw(obj, String(e.keyword).toLowerCase()); } catch (_) { return false; } })())) continue;
        if (effs.every(pumpLike) && !g.bf.some(o => g.isCreature(o) && canAttack(g, o))) continue;
        // a303 game 57 (Mishra's Factory's "{T}: Target Assembly-Worker creature gets +1/+1 until end of turn" activated every turn with
        // no Assembly-Worker creature out): a targeted pump with no creature it could target does nothing
        if (effs.length && effs.every(pumpLike) && effs[0].target && effs[0].target.n_targets && !effs[0].target.up_to && effs[0].target.object && !effs[0].target.object.all) {
          const f = Object.assign({}, effs[0].target.object, { zone: null, text: null }); let any = true;
          try { any = (f.controller === 'you' || !g.table ? [g] : g.table.games.filter(h => !h.eliminated)).some(h => h.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && h.isCreature(o) && F.matches(h, Object.assign({}, f, { controller: null }), o, obj) && effects.legalTarget(g, o, { src: obj }))); } catch (_) { any = true; }
          if (!any) continue; }
        // (u mix328 g24: Azula, Ruthless Firebender, back from the graveyard that turn, summoning sick, pumped "Until end of turn, Azula
        // gets +1/+1 … and gains menace" with the mana, then not attacking): a pump or keyword only on the creature itself, before our
        // combat, is worth nothing on one that can't attack (unless it is haste it gains)
        // (a310 game 48: Nirkana Revenant's "{B}: This creature gets +1/+1 until end of turn", read with no target at all, pumped sixteen
        // times the turn it was cast): a pump with no target whose text names the source itself ("This creature", its name) too
        if (effs.length && g.isCreature(obj) && g.table && g.table.active === g && effs.every(e => (e.op === 'pump' || e.op === 'grant_keyword') && ((!e.target && selfSubject(a.text, obj)) || (e.target && !e.target.n_targets && e.target.object && e.target.object.or_self && !e.target.object.all)))
          && !effs.some(e => e.op === 'grant_keyword' && /\bhaste\b/i.test(String(e.keyword || ''))) && !canAttack(g, obj)) continue;
        // (u mix465 g9: Charix, the Raging Isle's "{3}: Charix gets +X/-X until end of turn, where X is the number of Islands you
        // control" activated twice, 4/18 to 24/-2, dead; Hermitic Nautilus, Flowstone Hellion the same on a probe): a pump of the creature
        // itself that takes away toughness is not activated when what it leaves is lethal (toughness at or under its damage)
        if (effs.length && g.isCreature(obj) && obj.zone === 'battlefield') { let dt = 0;
          for (const e of effs) { if (!e || e.op !== 'pump' || !((!e.target && selfSubject(a.text, obj)) || (e.target && !e.target.n_targets && e.target.object && e.target.object.or_self && !e.target.object.all))) continue;
            if (e.pump && Number.isFinite(+e.pump.t)) dt += +e.pump.t;
            else if (e.n && /\+X\/-X\b/.test(String(e.text || a.text || ''))) { let q = 0; try { q = F.quantity(g, e.n, { src: obj }, 0); } catch (_) { q = 0; } if (Number.isFinite(q) && q > 0) dt -= q; } }
          if (dt < 0 && g.chars(obj).toughness + dt <= (obj.damage || 0)) continue; }
        // (u mix425 g7, Rograkh, Son of Rohgahh's "{R}: This creature gets +1/+0 until end of turn" activated eight times a game in the
        // first main phase, then left home; Nirkana Revenant, Rosnakht, Steel Hellkite, Chameleon Colossus the same): a fixed pump or
        // keyword only on the creature itself, before our attack, is tried on our own attack choice first (pumpAttacks, as crewAttacks
        // tries a crew): a creature that still stays home is not pumped
        if (effs.length && g.isCreature(obj) && g.phase === 'main1' && !obj.attacking && g.table && g.table.active === g && effs.every(e => (e.op === 'pump' || e.op === 'grant_keyword') && e.target && !e.target.n_targets && e.target.object && e.target.object.or_self && !e.target.object.all)
          && !pumpAttacks(g, obj, effs)) continue;
        // (a302 game 47 / a303 game 18, Inkmoth Nexus: "{1}: This land becomes a 1/1 … creature with flying and infect until end of
        // turn" activated twice a turn, after combat, the turn it was played, or paid for by tapping itself, and it never attacked):
        // a noncreature permanent that makes itself a creature until end of turn, on our own turn, does so to attack: once, before
        // combat, not summoning sick, with other untapped lands to pay for it (on another player's turn it may still block)
        { const selfE = e => e && e.target && !e.target.n_targets && e.target.object && e.target.object.or_self && !e.target.object.all;
          const anim = e => selfE(e) && e.duration === 'eot' && (e.op === 'set_pt' || (e.op === 'change_type' && (((e.becomes || {}).types) || []).includes('creature')));
          if (effs.some(anim) && effs.every(e => anim(e) || (selfE(e) && (e.op === 'grant_keyword' || e.op === 'change_type' || e.op === 'pump'))) && !(obj.shape ? obj.shape.def0 : obj.def).isCreature && g.table && g.table.active === g) {
            const mana = (String(c.mana || '').match(/\{[^}]+\}/g) || []).reduce((n, x) => n + (/^\{\d+\}$/.test(x) ? +x.slice(1, -1) : 1), 0);
            const others = g.bf.filter(o => o !== obj && o.zone === 'battlefield' && g.isLandObj(o) && !o.tapped).length;
            if (g.isCreature(obj) || g.phase !== 'main1' || obj.tapped || c.tap || (obj.sick && !effs.some(e => e.op === 'grant_keyword' && /\bhaste\b/i.test(String(e.keyword || '')))) || others < mana) continue;
          } }
        // a384 game 15 (Agility Bobblehead: "Up to X target creatures you control each gain haste …", the one creature under Lightning
        // Greaves): with no creature of ours it could target, the activation does nothing (up to zero targets)
        if (/^[^:]*:\s*up to (?:x|\w+) target creatures? you control\b/i.test(String(a.text || '')) && !g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o) && !g.isForeign(o) && effects.legalTarget(g, o, { src: obj }))) continue;
        const info = g.activatable(obj, rec);
        if (!info) continue;
        if (isAttach && info.cost && payBurnsGear(g, info.cost, obj)) continue;
        // a312 game 35 (Prosperous Partnership's "Tap three untapped creatures you control: Create a Treasure token" nineteen times in
        // the first main phase, 57 creatures tapped, no attack at an opponent on 5 life): before our combat, a cost that taps other
        // creatures of ours the attack choice would send waits for the second main phase
        if (info.tapOther && g.table && g.table.active === g && g.phase === 'main1' && a.kind !== 'mana') {
          const tapped = [].concat(info.tapOther).filter(o => o && o !== obj && g.isCreature(o) && canAttack(g, o));
          if (tapped.length) { const ap = g.attackPlan, wp = g.walkerPlan; let plan = null;
            try { plan = expertAttack(g); } catch (_) { plan = null; } finally { g.attackPlan = ap; g.walkerPlan = wp; }
            if (plan && tapped.some(o => plan.includes(o))) continue; } }
        // (a306 seed-77306 g24, Moltensteel Dragon, "{R/P}: This creature gets +1/+0 until end of turn", pumped fourteen times from 30
        // life to 2 with no mana, for a hit that killed nobody): a pump's Phyrexian pips paid in life (choosePhyrexian: all life from
        // 20 up, else what the mana left cannot cover: the cost's life) only while that leaves 20 life or more
        if (effs.every(pumpLike) && info.cost && (info.cost.phy || []).length && (+info.cost.life || 0) > 0 && g.you.life - (+info.cost.life || 0) < 20) continue;
        // (a305 game 11, Mindless Automaton: "Remove two +1/+1 counters from this creature: Draw a card" with only its two counters, a
        // 0/0 after it: died for a card): removing the source's own +1/+1 counters to its death only for an ability that does more
        // than draw, gain life or look at cards
        if (g.isCreature(obj) && !obj.isToken && effs.length && effs.every(e => /^(?:draw|gain_life|scry|surveil|discard|mill)$/.test(e.op))) {
          let rc = null; try { rc = RA.read(a, obj.def).counter; } catch (_) { rc = null; }
          if (rc && rc.kind === '+1/+1' && rc.n > 0 && !rc.from && !rc.granter && !rc.x && !rc.any && g.chars(obj).toughness - (obj.damage || 0) - rc.n <= 0) continue;
        }
        // (a305 game 37, Ghave, Guru of Spores: "{1}, Remove a +1/+1 counter from a creature you control: Create a 1/1 Saproling"
        // with only its own last counter left: the commander died for a Saproling): never when each creature that could pay dies of it
        { let rc = null; try { rc = RA.read(a, obj.def).counter; } catch (_) { rc = null; }
          if (rc && rc.from && !rc.from.among && rc.kind === '+1/+1' && !rc.x && !rc.oneOrMore && rc.n > 0) {
            const cp = g.counterPay(obj, rc), dies = o => g.isCreature(o) && g.chars(o).toughness - (o.damage || 0) - rc.n <= 0;
            if (cp && cp.cands && cp.cands.length && cp.cands.every(dies)) continue;
          } }
        // (a305 rerun game 98, Isochron Scepter: "{2}, {T}: You may copy the exiled card. If you do, you may cast the copy …" paid for
        // four times with nothing imprinted): a copy of the card exiled with it only while there is one
        if (effs.length && effs[0] && effs[0].op === 'copy_spell' && effs[0].rd && effs[0].rd.form === 'cast_copy' && effs[0].rd.of === 'exiled_with'
          && !(g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o && o.exiledWith === obj))) continue;
        // (a305 game 21, Scavenging Ooze: "{G}: Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on
        // this creature and you gain 1 life", twenty times a turn, its own Finale of Devastation and Forests among them): our own
        // graveyard's cards only for the creature rider; with no opponent's card and no creature card of ours, no activation
        { const x0 = effs[0], xf = x0 && x0.op === 'exile' && x0.target && x0.target.object;
          if (xf && xf.zone === 'graveyard' && !xf.all && (x0.target.n_targets || 1) === 1 && !(xf.types || []).length && !xf.controller && g.table) {
            const rider = effs.slice(1).some(e => e && e.op === 'branch' && /\bcreature card\b/i.test(String((e.condition && e.condition.text) || '')));
            if (!g.livingOpps().some(p => p.game.you.graveyard.length) && !(rider && g.you.graveyard.some(o => o.def.isCreature))) continue;
          } }
        // (a305 game 9, Destiny Spinner: "Target land you control becomes an X/X Elemental creature with trample and haste until end
        // of turn" activated three times on one Plains tapped to pay for it, and it never attacked): a land made a creature until end
        // of turn attacks only untapped, so before our combat, with an untapped land left after the cost that is no creature yet,
        // and not while a land so made is still waiting untapped (the next cost would tap it)
        { const ct = effs[0]; const tf = ct && ct.op === 'change_type' && ct.duration === 'eot' && ct.target && ct.target.object;
          if (tf && !tf.all && (tf.types || []).includes('land') && (((ct.becomes || {}).types) || []).includes('creature')) {
            const mana = (info.cost.generic || 0) + (info.cost.pips || []).length;
            const lands = g.bf.filter(o => o.zone === 'battlefield' && g.isLandObj(o) && !o.tapped);
            if (g.phase !== 'main1' || (g.table && g.table.active !== g) || lands.some(o => g.isCreature(o)) || lands.length - (c.tap && g.isLandObj(obj) ? 1 : 0) <= mana) continue;
          } }
        // (mix160 g39, Steel Hellkite's "{2}: This creature gets +1/+0 until end of turn" activated three times before combat behind an
        // opponent's Ghostly Prison, then no mana to attack): a pump before our combat leaves the mana for one attacker's tax, the
        // cheapest opponent's
        if (effs.length && effs.every(e => e.op === 'pump' || e.op === 'grant_keyword') && g.table && g.table.active === g && g.phase === 'main1' && g.table.attackTax && info.cost) {
          let dead = false; try { const opps = g.livingOpps(), left = g.available() - (info.cost.generic || 0) - (info.cost.pips || []).length;
            dead = opps.length > 0 && opps.every(p => { const t = g.table.attackTax(g, p.game); return t > 0 && t > left; }); } catch (_) { dead = false; }
          if (dead) continue; }
        // (a356 game 11: Steel Hellkite's "{2}: This creature gets +1/+0 until end of turn" five times before combat, then only Master of
        // Etherium attacked): a pump of the creature itself before our combat only on one the attack choice sends; after it (the second
        // main phase, no further combat) never
        if (effs.length && g.isCreature(obj) && g.table && g.table.active === g && g.phase === 'main2' && !(g.extraCombats > 0) && effs.every(e => e.op === 'pump' && e.duration === 'eot' && ((!e.target && selfSubject(a.text, obj)) || (e.target && !e.target.n_targets && e.target.object && e.target.object.or_self && !e.target.object.all)))) continue;
        if (effs.length && g.isCreature(obj) && g.table && g.table.active === g && g.phase === 'main1' && effs.every(e => (e.op === 'pump' || e.op === 'grant_keyword') && ((!e.target && selfSubject(a.text, obj)) || (e.target && !e.target.n_targets && e.target.object && e.target.object.or_self && !e.target.object.all)))
          && !effs.some(e => e.op === 'grant_keyword' && /\bhaste\b/i.test(String(e.keyword || '')))) {
          // (u-105 row on the merge: Charix, the Raging Isle, 0/17, "+X/-X … where X is the number of Islands you control", never in the
          // plan unpumped): the plan is asked as it is first (as before: the same draws of the game's rng); only for a creature with no
          // power now, which no plan sends unpumped, is it asked again with this activation's pump on it (a fixed pump or an +X/-X read
          // off its count, one keyword; the rng held at 0.5 so no draw is taken)
          const ap = g.attackPlan, wp = g.walkerPlan; let plan = null;
          try { plan = expertAttack(g); } catch (_) { plan = null; } finally { g.attackPlan = ap; g.walkerPlan = wp; }
          if (plan && !plan.includes(obj) && !(Math.max(0, g.combatPower ? g.combatPower(obj) : g.chars(obj).power) > 0)) {
            const mod = { p: 0, t: 0 }; let kws = 0;
            for (const e of effs) {
              if (e.op === 'pump') { if (e.pump && Number.isFinite(+e.pump.p) && Number.isFinite(+e.pump.t)) { mod.p += +e.pump.p; mod.t += +e.pump.t; }
                else if (e.n && /\+X\/-X\b/.test(String(e.text || a.text || ''))) { let q = 0; try { q = F.quantity(g, e.n, { src: obj }, 0); } catch (_) { q = 0; } if (Number.isFinite(q) && q > 0) { mod.p += q; mod.t -= q; } } }
              else if (e.keyword && !kws++) mod.kw = String(e.keyword).toLowerCase(); }
            if (mod.p > 0) { const had = obj.mods, rng = g.rng, pulled = g._pulled;
              try { obj.mods = (obj.mods || []).concat([mod]); g.rng = () => 0.5; g.dirty(); plan = expertAttack(g); } catch (_) { plan = null; } finally { obj.mods = had; g.rng = rng; g._pulled = pulled; g.attackPlan = ap; g.walkerPlan = wp; g.dirty(); } } }
          if (plan && !plan.includes(obj)) continue;
          // (a3604 game 22: Nirkana Revenant pumped nineteen times before combat, then chump-blocked by a Saproling): a pump paid with
          // mana alone waits for blockers (P.selfPumpAfterBlocks) unless the creature is hard to block or no opponent has a blocker
          if (selfPumpOnly(a, obj, effs) && !evasiveNow(g, obj)) continue; }
        // (u mix475 g19: Dwarven Provisioner's "{3}{W}: Creatures you control get +1/+1 until end of turn" before combat, then no attack;
        // Castle Embereth mix466 g14 the same): a fixed pump of all our creatures, on our own turn before combat, only when the attack
        // plan, asked with that pump on each of them, sends one; after combat (no further combat) never
        if (effs.length && g.table && g.table.active === g && (g.phase === 'main1' || g.phase === 'main2') && effs.every(e => e && e.op === 'pump' && e.duration === 'eot' && e.pump && Number.isFinite(+e.pump.p) && Number.isFinite(+e.pump.t)
          && ((e.target && e.target.object && e.target.object.all && e.target.object.controller === 'you' && (e.target.object.types || []).includes('creature') && !(e.target.object.text || '').trim()) || (!e.target && /^creatures you control get [+-]\d+\/[+-]\d+ until end of turn\.?$/i.test(String(e.text || '').trim()))))) {
          if (g.phase === 'main2' && !(g.extraCombats > 0)) continue;
          const mod = { p: effs.reduce((k, e) => k + +e.pump.p, 0), t: effs.reduce((k, e) => k + +e.pump.t, 0) };
          const ours = g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o) && (o.home || g) === g), had = new Map(ours.map(o => [o, o.mods]));
          const ap = g.attackPlan, wp = g.walkerPlan, rng = g.rng, pulled = g._pulled; let plan = null;
          try { for (const o of ours) o.mods = (o.mods || []).concat([mod]); g.rng = () => 0.5; g.dirty(); plan = expertAttack(g); } catch (_) { plan = null; } finally { for (const [o, m] of had) o.mods = m; g.rng = rng; g._pulled = pulled; g.attackPlan = ap; g.walkerPlan = wp; g.dirty(); }
          if (plan && !plan.length) continue; }
        // tw a186 g2 (Yue, the Moon Spirit: "Waterbend {5}, {T}: You may cast a noncreature spell from your hand without paying its mana
        // cost" activated with only Fierce Guardianship, nothing to counter, and Mox Diamond, no land to discard): a cast from hand only
        // with a card there worth casting now
        if (effs.length && effs.every(e => e.op === 'play_from_zone' && e.zone_from === 'hand' && (e.zone_to === 'stack' || /\bcast\b/i.test(String(e.text || a.text || ''))))) {
          const t = String((((effs[0].target || {}).object) || {}).text || '') + ' ' + String(a.text || '');
          const worth = h => { if (powerDamageNone.busy) return true; powerDamageNone.busy = true; try { return priority(g, h) > 0; } finally { powerDamageNone.busy = false; } };
          if (!g.you.hand.some(h => h !== obj && !h.def.isLand && !(/\bnoncreature\b/i.test(t) && h.def.isCreature) && worth(h))) continue;
        }
        // a212 game 12 (Walking Ballista cast for X=4 and shot four times at a player on 24 life until it died): a creature's own +1/+1
        // counters spent on fixed damage in our main phase only for a kill: a player those counters can finish, or a creature or
        // planeswalker of an opponent's that one shot kills
        if (g.table && g.table.active === g && (g.phase === 'main1' || g.phase === 'main2') && g.isCreature(obj) && effs.length && effs.every(e => e.op === 'damage' && e.n && e.n.kind === 'fixed' && !e.condition)) {
          let rc = null; try { const r = require('./read/activated').read(a, obj.def); rc = r && r.counter && !r.counter.energy && r.counter.kind === '+1/+1' && (r.counter.n === 1 || r.counter.n == null) ? r.counter : null; } catch (_) { rc = null; }
          if (rc) {
            const d = effs.reduce((k, e) => k + (+e.n.value || 0), 0), shots = ((obj.counters || {})['+1/+1'] || 0) * d;
            const kill = g.livingOpps().some(p => (p.game ? p.game.you.life : p.life) <= shots)
              || g.foreignBf().some(o => { const h = o.home || g; if (o.zone !== 'battlefield' || o.phasedOut || h.hasKw(o, 'hexproof') || h.hasKw(o, 'shroud') || h.hasKw(o, 'indestructible')) return false;
                if (h.isCreature(o)) return h.chars(o).toughness - (o.damage || 0) <= d; return !!(o.def.isPlaneswalker && ((o.counters || {}).loyalty || 0) <= shots); });
            if (!kill) continue;
          }
        }
        // a326 game 83 (Hermit Druid activated the turn our own Yawgmoth's Will exiled what would go to our graveyard: no basic land left,
        // 87 cards exiled, decked out the next draw): an ability that mills our own library is left while those cards would be exiled instead
        if (effs.some(e => e && e.op === 'mill' && e.target && e.target.who === 'you' && (e.zone_to || 'graveyard') === 'graveyard') && g.you.library.length && g.gyExiled && g.gyExiled(g.you.library[0])) continue;
        // a306 game 83 (Stuffy Doll, "{T}: This creature deals 1 damage to itself", tapped after Jace, its chosen player, had lost): damage to
        // itself is worth only what its "whenever this is dealt damage, it deals that much damage to the chosen player" does, so none
        // once that player has left the game
        if (/\bdeals? \w+ damage to (?:itself|this creature)\b/i.test(String(a.text || '')) && /\bdealt damage\b[^.]*\bto the chosen player\b/i.test(String(obj.def.text || ''))) {
          const cp = obj.chosenPlayer, cg = cp && (cp.game || cp);
          if (!cg || cg === g || cg.eliminated || cp.dead) continue;
        }
        // (u mix295 g11 and some 40 more: Isochron Scepter's "{2}, {T}: You may copy the exiled card. … cast the copy without paying its
        // mana cost" activated with Flash Flood, Counterspell, Swan Song imprinted and nothing for them to aim at, "the copy cannot be
        // cast"): a copy of the card exiled with it (read/copy_spell cast_copy of 'exiled_with') is worth the mana only when one such
        // copy could be cast now (Game#castable, as Game#castCopyOf asks)
        if (effs.length && effs[0].op === 'copy_spell' && effs[0].rd && effs[0].rd.form === 'cast_copy' && effs[0].rd.of === 'exiled_with' && !effs[0].rd.paid && g.castable) {
          const ex = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(o => o && o.def && o.exiledWith === obj);
          let ok = true; try { const C = require('./cards'); ok = ex.some(c => { const cp = g.newObj(C.copyFace(c.def), 'exile'); cp.isCopy = false; cp.castCopy = true; cp.copyOf = c; return !!g.castable(cp, 'free'); }); } catch (_) { ok = true; }
          if (!ok) continue; }
        // house19 (Hoard-Smelter Dragon activated with no artifact of an opponent's it could destroy: no target, its pump read nothing)
        if (g.aiRemovalAim && !g.aiRemovalAim(effs, obj)) continue;
        // Exiling from the graveyard: only cards it can spare (and never the last one under Immortal Coil).
        if (info.extra && info.extra.gyExile && !info.extra.gyExile.x && gySpare(g, info.extra.gyExile.cands).length < info.extra.gyExile.n + (gyLossGuard(g) ? 1 : 0)) continue;
        // Discarding the hand: only a hand with nothing in it worth keeping.
        if (info.extra && info.extra.discardHand && g.you.hand.length && !g.pilot.wantsDiscard(g, g.you.hand.length)) continue;
        const mana = info.cost.generic + info.cost.pips.length;
        if (reserve && mana && avail - mana < reserve) continue;
        { const dr = ownDraws(g, effs, obj); if (dr > 0 && cleanupLoss(g, dr) >= g.you.life) continue;
          // (a305 game 37, Atreus, Impulsive Son: "Draw a card for each experience counter you have, then discard a card", 24 drawn with
          // 26 left, decked two turns later): no activation that draws the library down below three cards
          // (a306 game 16, Gleaming Splendor: "{2}{W}: Two target players each draw a card" with two players left and two cards in
          // the library: decked) a draw for "N target players" when there are no more players than that is ours too
          const tp = effs.filter(e => e && e.op === 'draw' && !e.condition && e.target && e.target.who === 'target_player' && (e.target.n_targets || 1) > g.livingOpps().length && e.n && e.n.kind === 'fixed').reduce((k, e) => k + (+e.n.value || 0), 0);
          // (a306 game 72, Tam, the Possibility: "Proliferate X times" with X 20 beside our Ezuri, Stalker of Spheres, "Whenever you
          // proliferate, draw a card", and 16 cards left: decked) each proliferate draws a card per such trigger of ours
          let pd = 0; { const per = g.bf.reduce((k, o) => k + (o.phasedOut ? 0 : (o.def.triggers || []).filter(r => /^whenever you proliferate, draw a card\.?$/i.test(String((r.a && r.a.text) || '').trim())).length), 0);
            if (per) for (const e of effs) if (e && e.op === 'proliferate' && !e.condition) { let t = 1; if (e.n) { try { t = F.quantity(g, e.n, { src: obj }, 1); } catch (_) { t = 1; } } pd += per * (Number.isFinite(t) ? t : 1); } }
          if ((dr > 1 || tp > 0 || pd > 1) && g.you.library.length - dr - tp - pd < 3) continue; }   // (cleanupLoss: The One Ring's draws, discarded at cleanup into a punisher)
        { const bh = branchHurt(effs); if (bh > 0 && bh >= g.you.life && !g.lifeFrozen?.()) continue; }
        // (a321 game 73, Sliver Overlord taken by Insurrection into a deck with no Sliver: "{3}: Search your library for a Sliver card,
        // reveal that card, put it into your hand, then shuffle", "finds nothing"): an ability that only searches our own library, with
        // no card there its search fits
        { const ss = effs.filter(e => e && e.op === 'search_library');
          if (ss.length && effs.every(e => e && !e.condition && (e.op === 'search_library' || e.op === 'shuffle' || e.op === 'reveal')) && ss.every(e => searchEmpty(g, e, obj))) continue; }
        // (a321 game 31, Shepherd of Rot at 2 life with four Zombies out: "{T}: Each player loses 1 life for each Zombie on the
        // battlefield"): an unconditional loss of ours (each player's or our own, fixed or a count read now) as large as our life
        if (!lossMoot(g)) { let own = 0;
          // (a329 game 37, Xantcha, Sleeper Agent activated by its own controller at 1 life: "{3}: Xantcha's controller loses 2 life and you
          // draw a card"): "its controller" is us when the source is ours
          const ctlUs = (obj.home || g) === g && !(g.isForeign && g.isForeign(obj));
          for (const e of effs) { if (!e || e.condition || !e.n || !e.target || !((e.op === 'lose_life' && (e.target.who === 'each_player' || e.target.who === 'you' || (ctlUs && e.target.who === 'controller'))) || (e.op === 'damage' && e.target.who === 'each_player' && !e.target.object))) continue;
            let q = 0; if (e.n.kind === 'fixed') q = +e.n.value || 0; else if (e.n.kind === 'count') { try { q = F.quantity(g, e.n, { src: obj, phantom: true }, 0); } catch (_) { q = 0; } }
            own += Number.isFinite(q) ? Math.max(0, q) : 0; }
          if (own > 0 && own >= g.you.life) continue; }
        // (ownDeathToll: a token it makes that we must sacrifice, Kiki-Jiki's copy under an opponent's Massacre Wurm)
        if (effs.some(e => e && (e.op === 'copy_permanent' || e.op === 'create_token')) && effs.some(e => e && e.op === 'sacrifice_forced' && e.target && e.target.who === 'you' && e.target.object && e.target.object.token) && !g.lifeFrozen?.()) { const dt = ownDeathToll(g); if (dt > 0 && dt >= g.you.life) continue; }   // (branchHurt: Fires of Mount Doom at 1 life)   // (cleanupLoss: The One Ring's draws, discarded at cleanup into a punisher)
        out.push({ obj, rec, info, v: v / (1 + mana) + (c.tap && !mana ? 1 : 0) });
      }
    }
    return out;
  }
  // T205: a tap ability worth untapping for: an untap-only one (Kiora's Follower) is not, two of them would untap each other forever.
  const reuseTap = (g, o) => o.def.activated.some(r => r.a.cost && r.a.cost.tap && !(r.a.effects || []).every(e => e.op === 'untap') && effects.estimate(g, r.a.effects, { src: o }) > 0)
    || (ex('swarm') && o.def.manaAbilities.some(r => r.a.cost && r.a.cost.tap));
  // T205: how often an untap-only ability was used this turn (kept off the game objects; reset each turn); bump adds one.
  const untapLog = new WeakMap();
  const untapUses = (g, o, rec, bump) => { let u = untapLog.get(o); if (!u || u.k !== g.turnKey) untapLog.set(o, u = { k: g.turnKey, n: {} }); return (u.n[rec.idx] = (u.n[rec.idx] || 0) + (bump ? 1 : 0)); };
  /**
   * Equipment that draws when its creature dies and shrinks it ("gets +1/-1 … whenever equipped creature dies, draw two cards"):
   * the creatures of ours it would kill outright that we can spare — tokens with nothing else to do. Empty when the
   * library could not take the draws.
   */
  const clampPays = (g, eq) => g.you.library.length > 20 && /equipped creature gets [+-]\d+\/-(\d+)/i.test(eq.def.text || '')
    && eq.def.triggers.some(r => r.a.trigger && r.a.trigger.event === 'dies' && /equipped creature/i.test(((r.a.trigger.subject || {}).text || '') + ' ' + (r.a.text || '')) && (r.a.effects || []).some(e => e.op === 'draw'));
  function clampHosts(g, eq) {
    const m = /equipped creature gets [+-]\d+\/-(\d+)/i.exec(eq.def.text || '');
    if (!m || !clampPays(g, eq)) return [];
    return g.bf.filter(o => g.isCreature(o) && o.isToken && !o.isCommander && o !== eq.attachedTo && g.chars(o).toughness - (o.damage || 0) <= +m[1] && !hasTapAbility(g, o));
  }
  /**
   * The permanent of ours returned to hand to pay a cost that is not a land's (Master Transmuter): never the source while another
   * will do; first a cheap card whose enters trigger we get again, then the cheapest card to recast, a spare token before
   * anything that costs three or more. Never the commander, or a permanent carrying our Auras, Equipment or counters, while another will do.
   */
  function returnPick(g, cands, src) {
    const pool = cands.filter(o => o !== src);
    if (!pool.length) return null;
    const score = o => {
      if (o.isToken) return g.isCreature(o) && g.chars(o).power <= 1 && !hasTapAbility(g, o) ? 20 : 200;
      let v = (o.def.mv || 0) * 10 + (o.isCommander ? 1000 : 0);
      if (o.def.triggers.some(r => r.a.trigger && r.a.trigger.event === 'etb' && effects.estimate(g, r.a.effects, { src: o }) > 0)) v -= 15;
      v += 25 * g.bf.filter(a => a.attachedTo === o).length + 5 * Object.values(o.counters || {}).reduce((t, n) => t + (+n || 0), 0);
      return v;
    };
    return pool.slice().sort((a, b) => score(a) - score(b))[0];
  }
  const hasTapAbility = (g, o) => o.def.activated.some(r => r.a.cost && r.a.cost.tap && effects.estimate(g, r.a.effects, { src: o }) > 0)
    || (ex('swarm') && o.def.manaAbilities.some(r => r.a.cost && r.a.cost.tap));
  // twin (tw a116, Memnarch, the Warden: "Whenever Memnarch attacks, draw a card for each artifact you control" drew 36 of a shorter
  // library): its own mandatory attack draw would empty our library: it stays home
  function attackDecks(g, o) {
    for (const rec of o.def.triggers || []) {
      const tr = rec.a && rec.a.trigger; if (!tr || tr.event !== 'attack' || !(tr.subject && tr.subject.or_self && !tr.subject.types)) continue;
      for (const e of rec.a.effects || []) {
        if (!e || e.op !== 'draw' || e.condition || optional(rec, e) || (e.target && e.target.who && e.target.who !== 'you')) continue;
        let n = null; try { n = F.quantity(g, e.n, { src: o }, 1); } catch (_) { n = null; }
        if (Number.isFinite(n) && n >= g.you.library.length) return true;
      }
    }
    // (mix171 g48, Seshiro the Anointed attacking with an empty library beside its own Ohran Frostfang, "Whenever a creature you control
    // deals combat damage to a player, draw a card"): the mandatory draws its hit on a player sets off, its own trigger or our permanents'
    let hit = 0;
    for (const src of g.bf) { if (src.phasedOut || src.neutered) continue;
      for (const rec of src.def.triggers || []) { const tr = rec.a && rec.a.trigger; if (!tr || tr.event !== 'deal_combat_damage' || tr.controller_scope !== 'you' || tr.condition || tr.once_each_turn || !tr.subject) continue;
        if (!/\bcombat damage to (?:a player|an opponent|one or more (?:players|opponents))\b/i.test(String(rec.a.text || ''))) continue;
        // (a305 seed-77305 g53, Love on the Battlefield's "Whenever either of those creatures deals combat damage to a player this combat":
        // a delayed trigger its attack trigger arms, read/trigger_damage.js bound; its words name no creature here, and it draws nothing)
        if (/^(?:that creature|either of those creatures|those creatures|one of those creatures)$/i.test(String(tr.subject.text || '').trim()) || !(rec.a.effects || []).some(e => e && e.op === 'draw')) continue;
        let fit = false; if (tr.subject.or_self) fit = src === o; else if (tr.subject.controller === 'you') { try { fit = F.matches(g, Object.assign({}, tr.subject, { zone: null }), o, src) !== false; } catch (_) { fit = false; } }
        if (!fit) continue;
        for (const e of rec.a.effects || []) { if (!(e && e.op === 'draw' && !e.condition && !optional(rec, e) && (!e.target || !e.target.who || e.target.who === 'you') && e.n)) continue;
          if (e.n.kind === 'fixed') hit += +e.n.value || 0;
          // (mix174 g30, Sergeant John Benton at 68 power with double strike and 49 cards: "Whenever Sergeant John Benton deals combat
          // damage to a player, you and that player each draw that many cards"): its own hit's damage, all of its power (twice with
          // double strike), unless that hit ends the game
          else if (src === o && /^(?:that many|that much|equal to (?:the|that) damage(?: dealt)?)(?: cards)?$/i.test(String(e.n.formula || '').trim())) {
            let pw = 0; try { pw = Math.max(0, g.combatPower(o)) * (g.chars(o).keywords.has('double strike') ? 2 : 1); } catch (_) { pw = 0; }
            const opps = g.livingOpps(); if (!(opps.length === 1 && pw >= opps[0].life)) hit += pw; } } } }
    return hit > 0 && hit >= g.you.library.length;
  }
  /**
   * The creature of ours an ability or spell whose one effect is "target creature can't be blocked this turn" should go on in our
   * first main phase: one that can attack and whose hit kills an opponent who has a creature able to block it (its power at least that
   * player's life, or as a commander its damage reaching 21), no attack tax on that player. Not the source when the cost taps it. Else null.
   */
  const unblockKill = (g, effs, src, cost) => {
    const e = effs && effs.length === 1 && effs[0], f = e && e.target && e.target.object;
    if (!e || e.op !== 'restriction' || e.restriction_kind !== 'cant_be_blocked' || !e.target.n_targets || !f || f.all || f.zone || f.controller === 'opp' || (f.types || []).join() !== 'creature') return null;
    const T = g.table; if (!T || T.active !== g || g.phase !== 'main1' || !g.livingOpps) return null;
    let best = null, bp = 0;
    for (const a of g.bf) {
      if (a.zone !== 'battlefield' || a.phasedOut || (a.home || g) !== g || !g.isCreature(a) || !canAttack(g, a) || (a === src && cost && cost.tap) || a.cantBeBlocked || g.hasKw(a, 'unblockable')) continue;
      const ap = Math.max(0, g.combatPower(a));
      if (ap <= 0) continue;
      const kills = g.livingOpps().some(p => !p.dead && T.attackTax(g, p.game) === 0 && (ap >= p.life || (a.isCommander && (p.cmdDmg || 0) + ap >= 21))
        && p.game.bf.some(b => p.game.isCreature(b) && p.game.blockReady(b) && T.canBlock(p.game, b, g, a)));
      if (kills && ap > bp) { best = a; bp = ap; }
    }
    return best;
  };
  const canAttack = (g, o) => !o.tapped && (!o.sick || g.hasKw(o, 'haste')) && (!g.hasKw(o, 'defender') || g.defenderMayAttack(o)) && !o.def.cantAttack && !o.pacified && !g.hasKw(o, 'cant_attack') && !(g.cardAttackWhy && g.cardAttackWhy(o)) && !attackDecks(g, o);   // P44d: printed rules

  // Planeswalkers: the most useful loyalty ability that does not throw the walker away for little.
  /** house C66: a creature of ours that could attack now whose combat damage copies a planeswalker's next ability (Jaya's Phoenix,
   *  Leori, Sparktouched Hunter), with a planeswalker of ours to copy. */
  function copiesWalkerLater(g) {
    if (!g.bf.some(o => o.def.loyaltyAbilities && o.def.loyaltyAbilities.length)) return false;
    return g.bf.some(o => g.isCreature(o) && canAttack(g, o) && (o.def.triggers || []).some(r => r.a && r.a.trigger && /^deal_combat_damage|deals_damage$/.test(r.a.trigger.event || '')
      && /\bcopy the next loyalty ability\b|\bactivate an ability of a planeswalker\b[^.]*\bcopy\b|\bloyalty abilit(?:y|ies)\b[^.]*\bcopy\b/i.test(r.a.text || '')));
  }
  function loyaltyOption(g) {
    let best = null;
    for (const obj of g.bf) {
      if (!obj.def.loyaltyAbilities.length || (CARDS && (lesson(obj) || {}).activate === false)) continue;
      const have = (obj.counters || {}).loyalty || 0;
      // T21: a "−X" ability is weighed at the X this pilot would choose (chooseLoyaltyX); L is the loyalty it costs
      const opts = g.loyaltyOptions(obj).map(rec => { const x = rec.loyaltyX === -1 ? (g.pilot.chooseLoyaltyX ? +g.pilot.chooseLoyaltyX(g, obj, rec, have) || 0 : have) : null, c = x != null ? { src: obj, x, xChosen: true } : { src: obj };
        // tw a144 g16 (Jace, Multiverse Architect at 25 loyalty: "+1: Draw two cards, then put a card from your hand on the bottom of
        // your library" used again and again into a library of 5, decked at the next draw): a draw of our own that leaves the library
        // nearly empty is no option, not even to tick up
        const nd = (rec.a.effects || []).reduce((n, e) => n + (e && e.op === 'draw' && !e.condition && (!e.target || !e.target.who || e.target.who === 'you') && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0);
        // r4 game 31 (Dihada, Binder of Wills "−3: Reveal the top four cards of your library. Put any number of legendary cards from
        // among them into your hand and the rest into your graveyard" at a library of four, decked at the next draw): the top cards
        // a look or reveal of our own library sends on to the graveyard ("the rest"), and a fixed mill of our own, leave it too
        const own = e => !e.target || !e.target.who || e.target.who === 'you' || e.target.who === 'controller';
        const effL = rec.a.effects || [], restMill = effL.some(e => e && e.op === 'mill' && own(e) && e.n && /^the rest$/i.test(String(e.n.formula || '').trim()));
        const nm = effL.reduce((n, e) => n + (!e || e.condition || !own(e) || !e.n || e.n.kind !== 'fixed' ? 0 : e.op === 'mill' ? +e.n.value || 0 : (e.op === 'reveal' || e.op === 'look') && e.zone_from === 'library' && restMill ? +e.n.value || 0 : 0), 0);
        if (nm > 0 && g.you.library.length <= nd + nm + 4) return { obj, rec, L: x != null ? -x : rec.loyalty, v: -1 };
        if (nd > 0 && (wouldDeck(g, nd) || g.you.library.length <= nd + 4)) return { obj, rec, L: x != null ? -x : rec.loyalty, v: -1 };
        // mix202 g44 (Professor Onyx's "+1: You lose 1 life. Look at the top three cards …" at 1 life): a fixed loss of our own life
        // (and what its draws cost under a draw punisher) as large as our life is no option either
        // mix200 g13 (Onyx's +1 at 2 life, "put the rest into your graveyard", under an opponent's Bloodchief Ascension): the cards it
        // mills us, at gyToll's price each
        const nm2 = (rec.a.effects || []).reduce((n, e) => n + (e && e.op === 'mill' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0);
        const nl = (rec.a.effects || []).reduce((n, e) => n + (e && e.op === 'lose_life' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0) + nd * drawToll(g) + (nm2 ? nm2 * gyToll(g) : 0);
        if (nl > 0 && nl >= g.you.life && !lossMoot(g)) return { obj, rec, L: x != null ? -x : rec.loyalty, v: -1 };
        return { obj, rec, L: x != null ? -x : rec.loyalty, v: (x == null || x > 0) && effects.graveyardReady(g, rec.a.effects, c) ? effects.estimate(g, rec.a.effects, c) : 0 }; });
      // (a319 game 68, Tibalt, the Fiend-Blooded: "−4: Tibalt deals damage equal to the number of cards in target player's hand to that
      // player", never used on an opponent it would kill): an ability whose damage or loss to an opponent it may aim at is that
      // opponent's life, the most an opponent is worth
      if (g.table && g.livingOpps) for (const op of opts) { if (!(op.v > -1) || !op.rec || !op.rec.a) continue;
        for (const e of op.rec.a.effects || []) { if (!e || e.condition || !(e.op === 'damage' || e.op === 'lose_life') || !e.n || !e.target || !/^(?:target_player|target_opponent|any)$/.test(String(e.target.who || '')) || (e.target.object && e.target.who !== 'any')) continue;
          const kills = g.livingOpps().some(p => { const h = p.game; if (!h || h.eliminated || (h.playerHexproof && h.playerHexproof(g))) return false; let q = 0;
            try { q = e.n.kind === 'fixed' ? +e.n.value || 0 : F.quantity(g, e.n, { src: op.obj, tpPick: new Map([[e, { opp: p }]]), phantom: true }, 0); } catch (_) { q = 0; }
            return Number.isFinite(q) && q > 0 && q >= h.you.life && !(h.lifeFrozen && h.lifeFrozen()); });
          if (kills && have + op.L >= 0) { op.v = Math.max(op.v, 0) + 20; break; } } }
      if (!opts.length) continue;
      // A walker with only minus abilities (Ashiok, Dream Render) has nothing else to do: use one while it survives.
      const onlyMinus = ex('walkerminus') && !opts.some(o => o.L >= 0);
      const good = opts.filter(o => o.v > 0 && (o.L >= 0 || o.v >= 2 || (onlyMinus && have + o.L > 0)) && (have + o.L > 0 || o.v >= 3))
        .sort((a, b) => (b.v + (b.L > 0 ? 0.5 : 0)) - (a.v + (a.L > 0 ? 0.5 : 0)));
      // Nothing useful here: tick up anyway.
      const pick = good[0] || opts.filter(o => o.L > 0 && o.v >= 0).sort((a, b) => b.L - a.L)[0];
      if (pick && (!best || pick.v > best.v)) best = pick;
    }
    return best;
  }

  // (mix289 g11, a second Cid, Timeless Artificer held in hand for turns beside the first, never cycled): a legendary permanent card
  // whose name we already control is dead in hand too (Game#castable refuses it; the legend rule would bin one anyway)
  const dupLegend = (g, o) => !!(o.def.isPermanent && o.def.isLegendary && g.bf.some(x => x !== o && !x.phasedOut && (x.home || g) === g && x.def && x.def.name === o.def.name));
  const isDead = (g, o) => (o.def.isLand ? landsInPlay(g) >= 6 : !held(g, o) && (priority(g, o) <= 0 || o.def.mv > landsInPlay(g) + 3 || dupLegend(g, o)));

  // "Discard this card: …" abilities (cycling variants, channel): used on cards that are dead in hand,
  // or to fetch a land when short.
  function handAbilityOption(g) {
    for (const o of g.you.hand) {
      for (const rec of g.handAbilitiesOf ? g.handAbilitiesOf(o) : o.def.handAbilities) {   // T114: granted cycling too
        const effs = rec.a.effects || [];
        const fetchesLand = effs.some(searchFindsLand);
        const short = landsInPlay(g) + g.you.hand.filter(x => x.def.isLand).length < 4;
        if (!isDead(g, o) && !(fetchesLand && short && !o.def.isLand)) continue;
        if (effects.estimate(g, effs, { src: o }) <= 0) continue;
        if (drawsOwn(effs) && (g.you.library.length <= 20 || wouldDeck(g, 2) || (effs.every(e => e.op !== 'mill') && g.you.hand.length >= 10))) continue;   // (house C62: a draw inside a branch counts, Thrasios; C70: no more cards drawn into a hand of ten)
        const info = g.handActivatable(o, rec);
        // (a621 g66, Ziatora's Proving Ground cycled for {3} at 1 life under an opponent's Manabarbs: dead): the life its cost pays,
        // the damage its mana plan takes (Game#planHurt), the lands it taps under a tapped-for-mana toll (tapToll) and its draw's toll
        if (info && g.table && !lossMoot(g)) {
          let hurt = +((info.cost && info.cost.life) || 0) + +((rec.cycInst && rec.cycInst.cost && rec.cycInst.cost.life) || 0);
          try { if (info.plan) hurt += g.planHurt(info.plan, g.sourcesFor({ abilityOf: o, rec })) || 0; } catch (_) { /* none */ }
          const per = tapToll(g); if (per > 0) hurt += per * Math.min(((info.cost && info.cost.generic) || 0) + ((info.cost && info.cost.pips) || []).length, g.bf.filter(x => x.def.isLand && !x.tapped && !x.phasedOut).length);
          if (drawsOwn(effs)) hurt += drawToll(g);
          if (hurt > 0 && hurt >= g.you.life) continue;
        }
        if (info) return { obj: o, rec, info };
      }
    }
    return null;
  }
  function graveyardAbilityOption(g) {
    for (const o of g.you.graveyard) {
      for (const rec of o.def.gyAbilities) {
        if (effects.estimate(g, rec.a.effects || [], { src: o }) <= 0) continue;
        const info = g.graveyardActivatable(o, rec);
        if (info) return { obj: o, rec, info };
      }
    }
    // Abilities that work from the command zone (Derevi: "Put Derevi onto the battlefield from the command zone"), on the same path.
    // (trip3 Karn, Living Legacy: an emblem's activated ability, used when what it does is worth it, after the main phase's spells)
    for (const em of g.emblems || []) { const o = em.obj; if (!o || !o.def.cmdAbilities) continue; for (const rec of o.def.cmdAbilities) {
      if (effects.estimate(g, rec.a.effects || [], { src: o }) <= 0) continue;
      const info = g.graveyardActivatable(o, rec);
      if (info) return { obj: o, rec, info };
    } }
    for (const o of g.you.command || []) for (const rec of o.def.cmdAbilities || []) {
      const info = g.graveyardActivatable(o, rec);
      if (info) return { obj: o, rec, info };
    }
    // T3: abilities that work from exile (Torrent Elemental: "Put this card from exile onto the battlefield tapped")
    for (const o of g.you.exile || []) for (const rec of o.def.exileAbilities || []) {
      if (effects.estimate(g, rec.a.effects || [], { src: o }) <= 0) continue;
      const info = g.graveyardActivatable(o, rec);
      if (info) return { obj: o, rec, info };
    }
    return null;
  }

  // trip3 (Q, Stacking the Deck; Game#exileCopyAct): an exiled card's "Exile a card from your hand: Create a copy of this card. You
  // may cast the copy." when the copy can be paid now and is worth more than the card it costs (a land once this turn's is played)
  function exileCopyOption(g) {
    for (const o of g.you.exile || []) {
      if (!g.exileCopyOk || !g.exileCopyOk(o)) continue;
      const pr = priority(g, o);
      if (!(pr > 0) || !g.exileCopyMake(o, false)) continue;
      const worth = x => (x.def.isLand ? (g.you.landsPlayed >= g.landPlays() ? 0 : 3) : Math.max(0, priority(g, x)));
      const fodder = g.you.hand.slice().sort((a, b) => worth(a) - worth(b))[0];
      if (fodder && worth(fodder) < pr) return { obj: o, fodder };
    }
    return null;
  }
  function cycleOption(g) {
    // P50: every read cycling instance is a hand ability (read/keyword.js cyclingRecords; handAbilityOption uses it). A cycling
    // keyword whose words are unread is not cycled from its parameter (Edge of Autumn's "Sacrifice a land" was free).
    for (const o of []) {
      const cyc = o.def.keywords.get('cycling');
      if (!cyc || o.def.handAbilities.length) continue;
      if (!isDead(g, o)) continue;
      const cost = parseCost(cyc);
      const plan = g.planPay(cost);
      if (plan) return { obj: o, cost, plan };
    }
    return null;
  }

  /**
   * Attacks, played to win a four-player game: first look for a player who dies this turn and
   * commit exactly what that takes; send the rest where they get through, at whoever is most
   * dangerous; and keep enough blockers home that no single opponent kills us on the swing back.
   */
  function expertAttack(g) {
    const T = g.table, plan = g.attackPlan = new Map();
    const dmg = a => { const c = g.chars(a); return Math.max(0, g.combatPower(a)) * (c.keywords.has('double strike') ? 2 : 1); };
    // tw a3650 game 35 (Merieke Ri Berit, "doesn't untap during your untap step. {T}: Gain control of target creature …", attacked on
    // turn 4 and never tapped for her steal): a creature that does not untap and has a {T} ability of its own stays home for it
    const stuck = o => { let u = false; try { u = !!RS.rdr(o.def).untapSelf; } catch (_) { u = false; } return u && (o.def.activated || []).some(r => r.a && r.a.cost && r.a.cost.tap); };
    const all = g.bf.filter(o => g.isCreature(o) && canAttack(g, o) && dmg(o) > 0 && !stuck(o)).sort((a, b) => dmg(b) - dmg(a));
    // A player no damage can reach (Solitary Confinement) is not worth attacking.
    // tw r6 game 49 (Avacyn's player at -57 life under Platinum Angel, attacked into Avacyn and the Angel): nor is one at 0 or less
    // life who can't lose the game, since the damage changes nothing
    const deadIn = p => p.game.you.life <= 0 && !!T.cantLose(p.game, 'life total reached 0') && !!T.cantLose(p.game, 'commander damage');
    const opps = g.livingOpps().filter(p => !p.game.you.protected && !deadIn(p) && !p.game.bf.some(o => /prevent all damage that would be dealt to you\./i.test(o.def.text || '')));
    if (!all.length || !opps.length) return [];
    const blockersOf = new Map(opps.map(p => [p, p.game.bf.filter(o => p.game.isCreature(o) && p.game.blockReady(o))]));
    const taxOf = new Map(opps.map(p => [p, T.attackTax(g, p.game)]));
    let budget = g.available();
    // Damage that reaches p if these attack and p blocks as well as it can (each blocker stops the biggest attacker it may block).
    const through = (p, atts) => {
      const bl = blockersOf.get(p).slice(); let n = 0, cmd = 0;
      for (const a of atts) {
        const A = g.chars(a), need = A.keywords.has('menace') ? 2 : 1;
        const can = bl.filter(b => T.canBlock(p.game, b, g, a));
        if (can.length >= need) {
          can.sort((x, y) => p.game.chars(y).toughness - p.game.chars(x).toughness);
          const took = can.slice(0, need);
          for (const b of took) bl.splice(bl.indexOf(b), 1);
          if (A.keywords.has('trample')) n += Math.max(0, dmg(a) - took.reduce((s, b) => s + Math.max(1, p.game.chars(b).toughness - b.damage), 0));
        } else { n += dmg(a); if (a.isCommander) cmd += dmg(a); }
      }
      return { n, cmd };
    };
    const kills = (p, atts) => { const r = through(p, atts); return r.n >= p.life || (r.cmd > 0 && (p.cmdDmg || 0) + r.cmd >= 21); };
    const ranked = opps.slice().sort((a, b) => playerThreat(g, b) - playerThreat(g, a));
    const leader = ranked[0];
    let pool = all.slice();
    // 1. Anyone who dies this turn: the most dangerous first, with no more than it takes.
    for (const p of ex('kill') ? ranked : []) {
      const tax = taxOf.get(p);
      let set = tax ? pool.slice(0, Math.floor(budget / tax)) : pool.slice();
      if (!set.length || !kills(p, set)) continue;
      for (let i = set.length - 1; i >= 0; i--) { const less = set.slice(0, i).concat(set.slice(i + 1)); if (less.length && kills(p, less)) set = less; }
      for (const a of set) plan.set(a, p);
      budget -= tax * set.length;
      pool = pool.filter(a => !set.includes(a));
    }
    const dying = new Set(plan.values());
    // An attacker that a blocker simply stops (toughness above its power, no trample) achieves nothing and ends up tapped.
    const walled = (p, a, bl, ap, A) => !A.keywords.has('trample') && !A.keywords.has('deathtouch') && bl.some(b => p.game.chars(b).toughness - b.damage > ap);
    // Under pressure: some opponent's creatures add up to half our life or more.
    const pressure = opps.some(p => p.game.bf.reduce((n, o) => n + (p.game.isCreature(o) ? Math.max(0, p.game.combatPower(o)) : 0), 0) * 2 >= g.you.life);
    // 2. The rest: where each one gets through, leaning on the most dangerous player.
    const cand = [];
    const total = pool.reduce((n, a) => n + dmg(a), 0);
    for (const a of pool) {
      // (a double striker's first-strike hit is one hit, not both: a 2/1 double strike kills no 3/3 before it strikes back)
      const A = g.chars(a), ap = dmg(a), ap1 = Math.max(0, g.combatPower(a));
      // (a302 game 47: an Inkmoth Nexus made a creature for the attack is no mana creature kept home: it was animated to attack)
      if (ex('dork') && hasTapAbility(g, a) && ap <= 2 && !A.keywords.has('vigilance') && (a.shape ? a.shape.def0 : a.def).isCreature) continue;            // a mana creature or an engine is not a 1/1 attacker
      let best = null, bestScore = -Infinity;
      for (const p of opps) {
        const tax = taxOf.get(p) + T.attackTaxEach(g, p.game, a);   // (T326 Nils: the attacker's own part)
        if (tax > budget || (tax && ap < 2)) continue;
        const bl = blockersOf.get(p).filter(b => T.canBlock(p.game, b, g, a));
        // tw a32 game 32 (Karlov of the Ghost Council, 2/2, into Knight of the White Orchid, 2/2 first strike): first strike decides who
        // deals damage at all (510.4): a first-striking blocker that kills ours takes none back; ours that kills it first is never hit
        const fsOf = C => C.keywords.has('first strike') || C.keywords.has('double strike'), fsA = fsOf(A);
        const killers = bl.filter(b => { const B = p.game.chars(b); if (fsA && !fsOf(B) && !B.keywords.has('indestructible') && (ap1 >= B.toughness - b.damage || A.keywords.has('deathtouch'))) return false; const bp = Math.max(0, p.game.combatPower(b)); return bp >= A.toughness - a.damage || (B.keywords.has('deathtouch') && bp > 0); });   // (tw r2 game 29: Axebane Guardian, 0/3, under Doran, the Siege Tower, deals 3: Game#combatPower)
        // tw r14 game 108 (Grave Titan, deathtouch, into Darksteel Colossus): deathtouch kills no indestructible blocker
        const freeKill = killers.filter(b => { const B = p.game.chars(b); return (fsOf(B) && !fsA) || B.keywords.has('indestructible') || (ap < B.toughness - b.damage && !A.keywords.has('deathtouch')); });
        const alpha = total >= p.life + bl.reduce((n, b) => n + Math.max(1, p.game.chars(b).toughness), 0);
        const indestructible = A.keywords.has('indestructible');
        // A commander or an engine creature also dies to two blockers together.
        // …unless attacking is what it is for (Gornog, Yuriko): a creature whose own abilities trigger on attacking or connecting.
        const fighter = ex('fighter') && a.def.triggers.some(r => r.a.trigger && /^(attack|deal_combat_damage|deals_damage)$/.test(r.a.trigger.event) && (!r.a.trigger.subject || r.a.trigger.subject.or_self || (r.a.trigger.subject.sub || []).some(x => a.def.subLc.includes(String(x).toLowerCase()))));
        const precious = (a.isCommander || profile(g, a.def).engine) && !fighter;
        const gang = ex('gang') && precious && !killers.length && !A.keywords.has('menace') && bl.length >= 2
          && bl.map(b => Math.max(0, p.game.chars(b).power)).sort((x, y) => y - x).slice(0, 2).reduce((n, v) => n + v, 0) >= A.toughness - a.damage;
        // A swarm: the defender has far fewer blockers than we have attackers, so most of it gets through.
        // A real card that a blocker eats for free stays out of it; tokens and small creatures are the swarm.
        const plain = a.isToken || !(a.def.triggers.length || a.def.activated.length || a.def.manaAbilities.length || a.def.statics.length);
        const fodder = (oldFodder ? plain : a.isToken) || !freeKill.length;
        const wide = ex('wide') && !a.isCommander && (fodder || !ex('swarm')) && pool.length >= bl.length + 2 && through(p, pool).n >= Math.max(3, Math.min(6, p.life / 6));
        let score;
        if (!bl.length) score = 30;
        else if (alpha) score = 25;
        else if (gang && !indestructible) score = -Infinity;
        else if (wide) score = 22;
        else if (ex('wall') && !indestructible && !killers.length && walled(p, a, bl, ap, A)) score = precious || pressure ? -Infinity : 6;   // it would only bounce off a blocker
        else if (!killers.length || indestructible) score = 20;
        else if (!freeKill.length && (a.isToken || (!ex('wall') && a.def.mv <= 2))) score = 5;
        // (a356 Steel Hellkite row, house report: a 5/5 sent at two untapped 5/5 fliers of each opponent, on the rng draws where it was
        // not pumped first: a real card facing two or more blockers that each kill it is no trade on offer, the defender picks the
        // block) a trade only against one killer
        else if (ex('trade') && !freeKill.length && !a.isCommander && (a.isToken || killers.length < 2) && killers.every(b => threat(p.game, b) >= threat(g, a) * P.trade)) score = 4;   // any block is a trade we are happy with
        else score = -Infinity;
        if (score > -Infinity) {
          score += (cursedAttacked(g, p) ? 2 : 0) + (dying.has(p) ? 3 : 0) + (p === leader && ex('lead') ? P.lead : 0) + (p.life <= total ? 8 : 0) + g.rng() * 2 - tax * 4;
          if (a.isCommander && (p.cmdDmg || 0) + ap >= 21) score += 40;
          else if (a.isCommander && (p.cmdDmg || 0) >= 10) score += 4;
        }
        if (score > bestScore) { bestScore = score; best = p; }
      }
      if (process.env.DEBUG_ATTACK === '2' && !(best && bestScore > -Infinity)) g.note(`      [home] ${a.def.name} ${ap}/${A.toughness} dork:${hasTapAbility(g, a)} cmd:${!!a.isCommander} engine:${profile(g, a.def).engine} pool:${pool.length} vs ${opps.map(p => { const bl = blockersOf.get(p).filter(b => T.canBlock(p.game, b, g, a)); return bl.length + 'bl/thr' + through(p, pool).n + '/tax' + taxOf.get(p); }).join(' ')}`);
      if (best && bestScore > -Infinity) { cand.push({ a, p: best, score: bestScore }); budget -= taxOf.get(best) + T.attackTaxEach(g, best.game, a); }
    }
    // 3. The swing back: would any one opponent who survives kill us through the blockers we leave home?
    const survivors = opps.filter(p => !dying.has(p));
    const attackPower = p => p.game.bf.filter(o => p.game.isCreature(o) && !p.game.hasKw(o, 'defender') && !p.game.hasKw(o, 'cant_attack') && !o.def.cantAttack).map(o => { const c = p.game.chars(o); return Math.max(0, c.power) * (c.keywords.has('double strike') ? 2 : 1); }).sort((x, y) => y - x);
    const swings = survivors.map(attackPower);
    const dead = home => swings.some(ps => ps.slice(home).reduce((n, v) => n + v, 0) * P.guard >= g.you.life);
    const stays = a => g.chars(a).keywords.has('vigilance');
    g._pulled = 0;
    const idle = g.bf.filter(o => g.isCreature(o) && !o.tapped && !plan.has(o) && !cand.some(c => c.a === o)).length;
    const homeCount = () => idle + [...plan.keys()].filter(stays).length + cand.filter(c => stays(c.a)).length;
    const crowd = g.bf.length + survivors.reduce((n, p) => n + p.game.bf.length, 0);
    if (ex('evasion') && survivors.length && crowd <= 160) {
      // Who can block what: a ground creature kept home does nothing against fliers, so it is not kept home for them.
      const pw = (p, o) => { const c = p.game.chars(o); return Math.max(0, c.power) * (c.keywords.has('double strike') ? 2 : 1); };
      const theirs = new Map(survivors.map(p => [p, p.game.bf.filter(o => p.game.isCreature(o) && !p.game.hasKw(o, 'defender') && !p.game.hasKw(o, 'cant_attack') && !o.def.cantAttack && pw(p, o) > 0).sort((x, y) => pw(p, y) - pw(p, x))]));
      const swing = (p, home) => { const free = home.slice(); let n = 0; for (const a of theirs.get(p)) { const k = free.findIndex(b => T.canBlock(g, b, p.game, a)); if (k >= 0) free.splice(k, 1); else n += pw(p, a); } return n; };
      const worst = home => Math.max(0, ...survivors.map(p => swing(p, home)));
      const homeList = () => g.bf.filter(o => g.isCreature(o) && !o.tapped && (stays(o) || (!plan.has(o) && !cand.some(c => c.a === o))));
      // Pull back, least useful first, only attackers whose staying home actually lowers the worst swing back.
      const pull = (factor, list) => {
        for (const c of list()) {
          const home = homeList(), now = worst(home);
          if (now * factor < g.you.life) break;
          if (worst(home.concat([c.a])) < now) { cand.splice(cand.indexOf(c), 1); g._pulled++; }
        }
      };
      const byUse = f => () => cand.filter(c => !stays(c.a) && f(c)).sort((x, y) => x.score - y.score || dmg(x.a) - dmg(y.a));
      if (ex('crack') && worst(homeList()) * P.guard >= g.you.life && worst(homeList().concat(cand.filter(c => !stays(c.a)).map(c => c.a))) * P.guard < g.you.life) pull(P.guard, byUse(() => true));
      if (ex('guard2')) pull(1.5, byUse(c => c.score < 25 && !(c.a.isCommander && c.score >= 40)));
      if (ex('hold')) pull(1.2, byUse(c => !(c.a.isCommander && c.score >= 40) && c.p.life > total));
    } else {
      if (ex('crack') && survivors.length && dead(homeCount()) && !dead(homeCount() + cand.filter(c => !stays(c.a)).length)) {
        // Pull back the least useful attackers until the table cannot kill us; racing is only right when blocking would not save us anyway.
        const back = cand.filter(c => !stays(c.a)).sort((x, y) => x.score - y.score || dmg(x.a) - dmg(y.a));
        g._pulled = 0;
        while (back.length && dead(homeCount())) { const c = back.shift(); cand.splice(cand.indexOf(c), 1); g._pulled++; }
      }
      if (ex('guard2') && survivors.length) {
        // Short of dead but close: with an opponent able to take most of our life, attackers that are not simply
        // getting through stay home as blockers. And when we are dead on board either way, only free damage goes.
        const soft = home => swings.some(ps => ps.slice(home).reduce((n, v) => n + v, 0) * 1.5 >= g.you.life);
        const weak = () => cand.filter(c => !stays(c.a) && c.score < 25 && !(c.a.isCommander && c.score >= 40)).sort((x, y) => x.score - y.score || dmg(x.a) - dmg(y.a));
        for (let w = weak(); w.length && soft(homeCount()); w = weak()) { cand.splice(cand.indexOf(w[0]), 1); g._pulled++; }
        if (ex('hold')) {
          // Nearly dead on the swing back even so: free damage stays home too, unless the attack is winning the race.
          const near = home => swings.some(ps => ps.slice(home).reduce((n, v) => n + v, 0) * 1.2 >= g.you.life);
          const rest = () => cand.filter(c => !stays(c.a) && !(c.a.isCommander && c.score >= 40) && c.p.life > total).sort((x, y) => x.score - y.score || dmg(x.a) - dmg(y.a));
          for (let w = rest(); w.length && near(homeCount()); w = rest()) { cand.splice(cand.indexOf(w[0]), 1); g._pulled++; }
        }
      }
    }
    if (process.env.DEBUG_ATTACK) g.note(`    [attack] able ${all.length} · kill-set ${plan.size} · candidates ${cand.length} · home ${all.length - plan.size - cand.length} · pulledBack ${g._pulled || 0} · life ${g.you.life} · opp blockers ${opps.map(p => blockersOf.get(p).length).join('/')} · opp power ${swings.map(ps => ps.reduce((n, v) => n + v, 0)).join('/')}`);
    for (const c of cand) plan.set(c.a, c.p);
    // 4. Planeswalkers: spare attackers already headed at a player who is not dying this turn finish off
    //    that player's walker instead, smallest attackers first, when together they can.
    g.walkerPlan = new Map();
    if (ex('walker')) for (const p of survivors) {
      const walkers = p.game.bf.filter(o => p.game.attackable(o)).sort((x, y) => x.counters.loyalty - y.counters.loyalty);
      if (!walkers.length) continue;
      // …and attackers headed at someone else's face, when this player has nothing that can block them and that
      // other player is not about to die: a planeswalker left alone wins the game by itself.
      const spare = ex('walker2') ? cand.filter(c => c.p !== p && !c.a.isCommander && !g.walkerPlan.has(c.a) && c.p.life > total * 2
        && !blockersOf.get(p).some(b => T.canBlock(p.game, b, g, c.a)) && taxOf.get(p) <= taxOf.get(c.p)) : [];
      const mine = cand.filter(c => c.p === p && !c.a.isCommander).concat(spare).sort((x, y) => (x.p === p ? 0 : 1) - (y.p === p ? 0 : 1) || dmg(x.a) - dmg(y.a));
      for (const w of walkers) {
        let need = w.counters.loyalty; const use = [];
        for (const c of mine) { if (need <= 0) break; use.push(c); need -= dmg(c.a); }
        if (need > 0) continue;
        for (const c of use) { g.walkerPlan.set(c.a, w); if (c.p !== p) { c.p = p; plan.set(c.a, p); } mine.splice(mine.indexOf(c), 1); }
      }
    }
    // 5. T113 (310.8b): battles of our own (a defeated Siege is ours to cast transformed): spare attackers headed at a player who
    //    is not dying this turn defeat it instead when together they can, smallest first; its protector is the defending player.
    if (ex('battle') && g.battlesToAttack) for (const { b, p } of g.battlesToAttack().filter(x => x.b.home === g || g.bf.includes(x.b)).sort((x, y) => x.b.counters.defense - y.b.counters.defense)) {
      if (!survivors.includes(p)) continue;
      // the protector's untapped creatures may block (blocked damage is lost): it is enough only if what they cannot stop is
      const bls = blockersOf.get(p), stoppable = c => bls.some(bl => T.canBlock(p.game, bl, g, c.a));
      const free = cand.filter(c => !c.a.isCommander && !g.walkerPlan.has(c.a) && (c.p === p || c.p.life > total * 2)).sort((x, y) => (stoppable(x) ? 1 : 0) - (stoppable(y) ? 1 : 0) || dmg(x.a) - dmg(y.a));
      const through = us => { const st = us.filter(stoppable).map(c => dmg(c.a)).sort((x, y) => y - x); return us.reduce((n, c) => n + dmg(c.a), 0) - st.slice(0, bls.length).reduce((n, v) => n + v, 0); };
      const use = [];
      for (const c of free) { if (through(use) >= b.counters.defense) break; use.push(c); }
      if (!use.length || through(use) < b.counters.defense) continue;
      for (const c of use) { g.walkerPlan.set(c.a, b); if (c.p !== p) { c.p = p; plan.set(c.a, p); } }
    }
    return all.filter(a => plan.has(a));
  }

  /**
   * A sacrifice outlet with something to feed it: a creature that comes straight back
   * (persist, undying), one that can be bought back from the graveyard, or spare tokens when
   * deaths pay (Blood Artist). Played out one activation at a time, so a loop that really is
   * unbounded runs until it wins and one that is not stops when its fuel does.
   */
  function sacEngine(g) {
    const outs = g.sacOutlets(ex('sacval') ? { artifacts: true } : null);
    if (!outs.length) return false;
    if (g.sacKey !== g.turnKey) { g.sacKey = g.turnKey; g.sacCount = 0; }
    if (g.sacCount >= 400) return false;
    let deathValue = 0, drainPer = 0;
    for (const src of g.bf) for (const rec of src.def.triggers) {
      const tr = rec.a.trigger;
      if (tr.event !== 'dies' || !g.active(src, rec)) continue;
      const sub = tr.subject || {};
      if (sub.or_self && !sub.types && !sub.sub && !sub.other) continue;                       // "when this dies" only
      deathValue += Math.max(0, effects.estimate(g, rec.a.effects, { src }));
      for (const e of rec.a.effects) if ((e.op === 'drain' || e.op === 'lose_life' || e.op === 'damage') && e.target && /opponent|any|player/.test(e.target.who || '')) drainPer += F.quantity(g, e.n, { src }, 1) || 0;
    }
    // "Whenever you sacrifice a token, each opponent loses 1 life" (Mirkwood Bats) pays for a sacrificed token the way a death trigger does.
    if (ex('sacval')) for (const src of g.bf) for (const rec of src.def.triggers) {
      const tr = rec.a.trigger;
      if (tr.event !== 'sacrifice' || !(tr.subject && tr.subject.token) || !g.active(src, rec)) continue;
      for (const e of rec.a.effects) if ((e.op === 'drain' || e.op === 'lose_life' || e.op === 'damage') && e.target && /opponent|any|player/.test(e.target.who || '')) drainPer += F.quantity(g, e.n, { src }, 1) || 0;
    }
    const comesBack = o => { const cs = o.counters || {}; return !o.isToken && ((g.hasKw(o, 'persist') && !(cs['-1/-1'] > 0)) || (g.hasKw(o, 'undying') && !(cs['+1/+1'] > 0))); };
    const buyBack = o => !o.isToken && o.def.gyAbilities.some(r => /return (this card|it|.{0,40}) from your graveyard to the battlefield/i.test(r.a.text || '') && g.available() + 2 >= parseCostMv((r.a.cost || {}).mana));
    const creatures = g.bf.filter(o => g.isCreature(o) && !o.isCommander);
    for (const o of outs.sort((a, b) => (b.mana ? 1 : 0) - (a.mana ? 1 : 0))) {
      // (mix210 g7): not a creature whose death draws, with the outlet's own draws, past our library
      const outDr = o.mana ? 0 : (o.rec.a.effects || []).reduce((z, x) => z + (x && x.op === 'draw' && !x.condition && (!x.target || x.target.who === 'you') && x.n && x.n.kind === 'fixed' ? +x.n.value || 0 : 0), 0);
      const cands = creatures.filter(c => c !== o.obj && (outDr + dieDraws(g, c) === 0 || outDr + dieDraws(g, c) <= g.you.library.length));
      const est = o.mana ? 0 : effects.estimate(g, o.rec.a.effects, { src: o.obj });
      const worth = deathValue > 0 || (o.mana ? cands.some(comesBack) : est > 0);
      if (ex('sacval')) {
        const f = sacValueFodder(g, o, cands, deathValue + drainPer > 0 || est > 0);
        if (f && g.useSacOutlet(o, f)) { g.sacCount++; return true; }
      }
      if (!worth) continue;
      // a308 game 87 (Ashnod's Altar fed Woodfall Primus 32 times under Hardened Scales, Garruk's Uprising and The Great Henge: with no
      // noncreature permanent of an opponent's left, its "destroy target noncreature permanent" took our Forests, Sol Ring and the Henge,
      // and the two draws each return drew the library out): a creature that comes back is fed only while its return draws us no
      // closer to an empty library than wouldDeck allows and its enters-removal has an opponent's permanent to take
      const loopSafe = c => {
        const f = forcedDraws(g); let own = 0;
        for (const rec of c.def.triggers) { const tr = rec.a.trigger; if (tr.event !== 'etb' || !tr.subject || !tr.subject.or_self) continue;
          for (const e of rec.a.effects || []) {
            if (e && e.op === 'draw' && !e.condition && !optional(rec, e) && (!e.target || e.target.who === 'you')) own += e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 1;
            const t = e && (e.op === 'destroy' || e.op === 'exile' || e.op === 'bounce') && !optional(rec, e) && e.target && e.target.object;
            if (t && !t.all && t.controller !== 'you' && (!e.target.who || e.target.who === 'any') && !g.foreignBf().some(x => { try { return F.matches(g, t, x, c); } catch (_) { return false; } })
              && g.bf.some(x => x !== c && (() => { try { return F.matches(g, t, x, c); } catch (_) { return false; } })())) return false;
          } }
        return !((f.etb + own) > 0 && wouldDeck(g, own));
      };
      // r5 game 23 (Umbral Collar Zealot, "Sacrifice another creature or artifact: Surveil 1", fed Lesser Masticore under Mikaeus, the
      // Unhallowed 400 times a turn, 1,600 activations, each "1 on top"): with no death payoff, an outlet whose only effect is a scry or
      // surveil looks at the same card again: once a turn
      if (!o.mana && deathValue <= 0 && drainPer <= 0 && (o.rec.a.effects || []).length && o.rec.a.effects.every(e => e && (e.op === 'scry' || e.op === 'surveil'))) {
        const k = g.turnKey, u = g._sacLook && g._sacLook.k === k ? g._sacLook : (g._sacLook = { k, n: new Map() });
        if ((u.n.get(o.obj) || 0) >= 1) continue;
        const f0 = cands.find(c => comesBack(c) && loopSafe(c)); if (f0 && g.useSacOutlet(o, f0)) { u.n.set(o.obj, (u.n.get(o.obj) || 0) + 1); g.sacCount++; return true; }
        continue;
      }
      let fodder = cands.find(c => comesBack(c) && loopSafe(c));
      if (!fodder && deathValue > 0) fodder = cands.find(buyBack);
      if (!fodder && drainPer > 0 && g.phase !== 'main1') {
        // Spare tokens into a drain: all of them when that kills someone, otherwise only what is beyond a working board.
        const spare = cands.filter(c => c.isToken && g.chars(c).power <= 1 && !hasTapAbility(g, c));
        const low = Math.min(...g.livingOpps().map(p => p.life));
        if (spare.length * drainPer >= low || spare.length > 6) fodder = spare[0];
      }
      if (!fodder) continue;
      if (g.useSacOutlet(o, fodder)) { g.sacCount++; return true; }
    }
    return false;
  }
  /**
   * Fodder a sacrifice outlet takes for plain value (none of it a loop):
   *  - a token that is sacrificed at the end step anyway (mobilize Warriors, Fire Navy Trebuchet's boulder), once it has attacked;
   *  - a small creature whose own death is worth more than its body (Myr Retriever with a better artifact in the graveyard);
   *  - for a mana outlet, a spare token when its mana is what casts a real card from hand this turn.
   * `pays` — the sacrifice itself already gives something (a death payoff in play, or the outlet's own effect).
   */
  function sacValueFodder(g, o, cands, pays) {
    if (o.many) return null;   // a cost of several sacrifices is not paid with one
    const fits = cands.filter(c => F.matches(g, Object.assign({}, o.filter, { controller: null }), c, o.obj));
    if (!fits.length) return null;
    const made = o.mana ? Math.max(1, ...o.rec.a.effects.filter(e => e.op === 'add_mana').map(e => (String(e.mana || '').replace(/[^WUBRGC]/g, '').length || 1) * ((e.n && e.n.kind === 'fixed' && e.n.value) || 1))) : 0;
    // The best card in hand (or the commander) that is out of reach now and within reach with `n` more mana.
    const reach = n => {
      const avail = g.available();
      const list = g.you.hand.filter(c => !c.def.isLand).concat(g.commander && g.commander.zone === 'command' ? [g.commander] : []);
      return list.some(c => { const mv = c.def.mv + (c.isCommander ? 2 * g.you.commanderCasts : 0), pips = ((c.def.cost && c.def.cost.pips) || []).length; return mv > avail && mv <= avail + n && pips <= avail && !g.castable(c, c.isCommander ? 'command' : 'hand') && priority(g, c) >= 50; });
    };
    const spare = fits.filter(c => c.isToken && g.chars(c).power <= 1 && !hasTapAbility(g, c));
    const useful = pays || (o.mana && reach(made));
    // 1. doomed anyway
    if (useful && g.phase !== 'main1') { const d = fits.find(c => c.endSac && c.isToken); if (d) return d; }
    // 2. its death is the point
    if (useful) {
      const own = fits.find(c => {
        if (c.isCommander || c.isToken || g.chars(c).power > 1 || hasTapAbility(g, c)) return false;
        return c.def.triggers.some(rec => {
          const tr = rec.a.trigger || {}, sub = tr.subject || {};
          if (tr.event !== 'dies' || !sub.or_self || sub.types || sub.sub || sub.other || !g.active(c, rec)) return false;
          const back = (rec.a.effects || []).filter(e => e.op === 'return_from_gy' || e.op === 'reanimate');
          if (!back.length) return false;
          return back.some(e => e.target && e.target.object && g.you.graveyard.some(x => x !== c && x.def.mv > c.def.mv && F.matches(g, Object.assign({}, e.target.object, { zone: null, controller: null, other: false }), x, c)));
        });
      });
      if (own) return own;
    }
    // 3. mana that casts something now
    if (o.mana && spare.length && reach(made * spare.length)) return spare[0];
    return null;
  }
  const parseCostMv = m => { let n = 0; for (const x of String(m || '').match(/\{[^}]+\}/g) || []) { const k = x.slice(1, -1); n += /^\d+$/.test(k) ? +k : 1; } return n; };

  // Would putting `other` onto the battlefield (or casting it) trigger one of `d`'s abilities? Landfall for a land,
  // "whenever a creature enters" for a creature or a token maker, "whenever you cast a creature spell" for a creature.
  function paysOff(d, other) {
    for (const rec of d.triggers || []) {
      const tr = rec.a.trigger || {}, sub = tr.subject || {};
      if (tr.controller_scope && tr.controller_scope !== 'you') continue;
      if (sub.controller && sub.controller !== 'you') continue;
      if (tr.event === 'landfall') { if (other.isLand) return true; continue; }
      if (tr.event !== 'etb' && tr.event !== 'cast_spell') continue;
      if (sub.or_self && !(sub.types && sub.types.length)) continue;                 // its own "when this enters"
      if (other.isLand && tr.event === 'cast_spell') continue;
      const types = (sub.types || []).map(lc), subs = (sub.sub || []).map(lc);
      const typeOk = !types.length || types.some(t => other.types.has(t));
      const subOk = !subs.length || subs.some(x => other.subLc.includes(x));
      if (typeOk && subOk && (tr.event === 'cast_spell' ? !other.isLand : other.isPermanent)) return true;
      // A spell or permanent that makes creature tokens feeds "whenever a creature enters".
      if (tr.event === 'etb' && types.includes('creature') && !subs.length && /create [^.]*creature token/i.test(other.text || '')) return true;
    }
    return false;
  }
  const lc = x => String(x).toLowerCase();
  const LAND_STUB = { isLand: true, isPermanent: true, types: new Set(['land']), subLc: [], text: '' };

  /** house C46: this seat's turn is controlled by another seat's AI (Table#_ctlTurn): its turn is played to waste it. */
  const ctlWaste = g => !!(g.turnCtl && g.turnCtl.by !== g && !g.turnCtl.by.eliminated && !g.turnCtl.by._person);
  const lossDueF = (g, f) => !!(f && f.losesGame && (f.losesGame.when === 'that_turn_end' ? !!g.extraTurnNow && (g.turnSeq || 0) > f.losesGame.made : (g.turnSeq || 0) >= f.losesGame.want));
  const endLossDue = g => (g.endStep || []).some(f => lossDueF(g, f));
  function endTheTurn(g) {
    for (const o of g.bf) { if (o.phasedOut || o.neutered) continue;
      for (const rec of o.def.activated || []) { if (!rec || !rec.a || !/\b(?:may )?end the turn\b/i.test(String(rec.a.text || '')) || !(rec.a.effects || []).some(e => e && e.op === 'skip_step')) continue;
        let info = null; try { info = g.activatable(o, rec); } catch (_) { info = null; } if (!info) continue;
        for (const f of g.endStep || []) if (lossDueF(g, f) && f.losesGame.ended == null) f.losesGame.ended = g.turnSeq || 0;   // (effects.js: gone once this turn is over)
        g.activate(o, rec, info); return true; } }
    return false;
  }
  // The spells a cap still lets us cast this turn that this one counts against ("can't cast more than one spell each turn": Rule of Law,
  // Table#cantCastWhy max_one; "only one more spell this turn": a castBans cap), or Infinity with no cap on it
  function castsLeft(g, obj) {
    const T = g.table; if (!T || !obj || !obj.def) return Infinity;
    const TBL = require('./table'); let left = Infinity;
    try { for (const { l } of T.locksOn(g) || []) if (l.kind === 'max_one' && TBL.typesOk(obj.def, l.types)) left = Math.min(left, (l.n || 1) - g.castsThisTurn(x => TBL.typesOk(x, l.types))); } catch (_) { /* no locks read */ }
    for (const b of T.castBans || []) if (b.cap != null && (!b.turn || b.turn === T.turnId()) && (b.seats ? b.seats.has(g.seat) : b.only ? b.only === g : !(b.opps && b.by === g))) left = Math.min(left, b.cap - g.castsThisTurn());
    return left;
  }
  // (mix284 g12, Stature, Size Shifter, {U}, with an Island and Nykthos: Preordain cast first "while both fit", then no blue for the
  // commander; the next turn Ponder and Pym Particles the same): two casts fit together when one payment covers both costs, colours too
  function bothPay(g, a, b) {
    const ca = a.info && a.info.cost, cb = b.info && b.info.cost; if (!ca || !cb) return true;
    let ok = true; try { ok = !!g.planPay(Object.assign({}, cb, { generic: (ca.generic || 0) + (cb.generic || 0), pips: (ca.pips || []).concat(cb.pips || []) })); } catch (_) { ok = true; }
    return ok;
  }
  function mainPhase(g) {
    if (ctlWaste(g)) return;
    g.comboPieces = comboNames; g.comboNear = name => comboBonus(g, name) >= 60;
    for (let guard = 0; guard < 1500 && !g.over; guard++) {
      if (g.table && g.table.loopCapTurn != null && g.table.loopCapTurn === g.table.turnId()) break;   // tw (a15 hang): a loop the sim cut off this turn: nothing more that could start it again
      comboWatch(g);
      if (g._pairFail !== g.turnKey) { const ap = pairStates(g).find(x => x.ready && x.plan.kind === 'altar'); if (ap) { g._pairFail = g.turnKey; if (COMBO.goOffAltar(g, ap.plan)) { if (g.over) break; continue; } } }
      if (comboPlan(g) && g._comboFail !== g.turnKey) {
        const st = comboState(g);
        if (st.ready) { g.comboKill = g.comboKill || null; const k0 = g.comboKill; if (COMBO.goOffExtra(g, st.plan || comboPlan(g))) { if (g.comboKill !== k0 || g.over) g._comboWon = g.turnKey; else g._comboValue = g.turnKey; if (g.over) break; continue; } g._comboFail = g.turnKey; }
        else comboNote(g);
      }
      if (ex('payoff') && g.you.landsPlayed < g.landPlays() && g.you.hand.some(o => o.def.isLand)) {
        // Landfall payoff first: when it is affordable before the land drop, the land then triggers it.
        // (mix391 g11, Grolnok's deck under an opponent's Archon of Emeria, "can't cast more than one spell each turn", with 4 mana and the
        // commander and Pond Prophet castable: Hedron Crab cast first for the land drop, the turn's one spell): not while a cap counts the
        // spell; the cast choice below, which weighs what the cap leaves, picks
        const first = castOptions(g).filter(c => c.obj.def.isPermanent && c.pr > 0 && paysOff(c.obj.def, LAND_STUB) && castsLeft(g, c.obj) === Infinity).sort((x, y) => y.pr - x.pr)[0];
        if (first) { if (first.mark) first.mark(); g.cast(first.obj, first.info); continue; }
      }
      if (playLand(g)) continue;
      // house C66 (Jaya's Phoenix / Leori: every turn the walkers were used first, and the combat trigger that copies their next
      // ability had nothing to copy): before combat, with such a creature able to attack, the loyalty abilities wait for main 2
      const pw = g.phase === 'main1' && copiesWalkerLater(g) ? null : loyaltyOption(g);
      if (pw) { g.activateLoyalty(pw.obj, pw.rec); continue; }
      const casts = castOptions(g).filter(c => !(g._castNo && g._castNo.key === g.turnKey && g._castNo.s.has(c.obj)));
      // house C56 (Crown of Gondor equipped to Éowyn after she had attacked): before combat, an Equipment lying unattached is
      // equipped ahead of the turn's spells when a creature of ours can attack and the best spell still fits in the mana left
      if (g.table && g.phase === 'main1' && g.bf.some(o => g.isCreature(o) && canAttack(g, o))) {
        const eqs = abilityOptions(g).filter(x => x.obj.def.isEquipment && !x.obj.attachedTo && (x.rec.a.effects || []).some(e => e.op === 'attach') && !(g._dudActs && g._dudActs.key === g.turnKey && g._dudActs.list.some(d => d.obj === x.obj && d.rec === x.rec)));
        const top = casts.slice().sort((x, y) => y.pr - x.pr)[0], paidOf = c => c.info.cost.generic + c.info.cost.pips.length;
        // (a3646: Helm of the Host cast four times and never equipped, its {5} always going to the turn's spells; 24 begin-combat
        // triggers with nothing to copy): an Equipment that copies the creature it is on each turn goes on first, whatever the spells
        const copier = x => (x.obj.def.triggers || []).some(r => ((r.a && r.a.effects) || []).some(e => e && (e.op === 'copy_permanent' || e.op === 'create_token') && /\bcopy of equipped creature\b/i.test(String(e.text || r.a.text || ''))));
        const cpEq = eqs.find(x => copier(x) && paidOf(x) <= g.available() && g.bf.some(o => !o.isToken && g.isCreature(o) && (o.home || g) === g));
        const eq = cpEq || eqs.sort((x, y) => paidOf(x) - paidOf(y))[0];
        if (eq && (eq === cpEq || !top || paidOf(eq) + paidOf(top) <= g.available())) { const sig0 = boardSig(g, eq.obj); g.activate(eq.obj, eq.rec, eq.info); if (!g.over && boardSig(g, eq.obj) === sig0) { if (!g._dudActs || g._dudActs.key !== g.turnKey) g._dudActs = { key: g.turnKey, list: [] }; g._dudActs.list.push({ obj: eq.obj, rec: eq.rec }); } continue; }
      }
      if (casts.length) {
        casts.sort((a, b) => b.pr - a.pr || b.obj.def.mv - a.obj.def.mv);
        let pick = casts[0];
        if (ex('mana') && casts.length > 1 && pick.pr < 80) {
          // Use the mana: when the first choice would strand mana nothing else fits into, a nearly-as-good spell that spends more is the better play.
          const avail = g.available(), left = avail - pick.obj.def.mv;
          if (left > 0 && !casts.some(c => c !== pick && c.obj.def.mv <= left)) {
            const bigger = casts.find(c => c !== pick && c.obj.def.mv > pick.obj.def.mv && c.obj.def.mv <= avail && c.pr >= pick.pr - 10);
            if (bigger) pick = bigger;
          }
        }
        if (ex('rocks')) {
          // Mana rocks first: an artifact that taps for mana right away goes down before the spell it helps pay for,
          // as long as that spell is still affordable afterwards (Sol Ring always is; a Signet when there is one to spare).
          const paid = c => c.info.cost.generic + c.info.cost.pips.length;
          const makes = d => Math.max(0, ...d.manaAbilities.map(r => {
            const e = (r.a.effects || []).find(x => x.op === 'add_mana'); if (!e || !(r.a.cost && r.a.cost.tap)) return 0;
            const per = RM.perRep(e, r.a.text);
            return per * ((e.n && e.n.kind === 'fixed' && e.n.value) || 1) - parseCostMv(r.a.cost.mana);
          }));
          const avail = g.available();
          const rock = casts.filter(c => c !== pick && c.obj.def.isPermanent && !c.obj.def.isCreature && !c.obj.def.isLand && c.obj.def.manaAbilities.length
              && !RS.rdr(c.obj.def).entersTapped && !RS.rdr(c.obj.def).anyEntersTapped)
            .map(c => ({ c, net: makes(c.obj.def) - paid(c) }))
            .filter(r => r.net > -3 && paid(r.c) <= avail && avail + r.net >= paid(pick))
            .sort((x, y) => y.net - x.net)[0];
          if (rock) pick = rock.c;
        }
        // (mix265 follow-up: with the land drop made, the cards a draw spell finds can still take the other spell's mana: draws first too;
        // a land search only while the land drop is open)
        const dropOpen = g.you.landsPlayed < g.landPlays() && !g.you.hand.some(o => o.def.isLand && o !== pick.obj);
        if (casts.length > 1) {
          // mix231/002, mix230/024 (Sword of Light and Shadow then Ponder, Forgotten Ancient then Growth Spiral, with the land drop unused and
          // no land in hand): a spell that draws us cards or finds a land goes first while both still fit; what it finds can be this
          // turn's land drop (not ahead of a mana rock or a spell that finds a land itself)
          const paid = c => c.info.cost.generic + c.info.cost.pips.length, avail = g.available();
          const digs = d => !d.isPermanent && !spellEffects(d).some(e => e.op === 'discard') && spellEffects(d).some(e => (e.op === 'draw' && (!e.target || e.target.who === 'you')) || (dropOpen && searchFindsLand(e)));   // (no loot: it could bin the other spell)
          const ramps = d => d.manaAbilities.length > 0 || digs(d);
          if (!ramps(pick.obj.def)) {
            const dig = casts.filter(c => c !== pick && c.pr > 0 && digs(c.obj.def) && paid(c) + paid(pick) <= avail && bothPay(g, c, pick)).sort((x, y) => y.pr - x.pr)[0];
            if (dig) pick = dig;
          }
        }
        if (ex('payoff') && casts.length > 1) {
          // Payoff before the thing that triggers it (Purphoros before the token maker, Chulane before the creature),
          // when both still fit in this turn's mana.
          const paid = c => c.info.cost.generic + c.info.cost.pips.length, avail = g.available();
          const first = casts.filter(c => c !== pick && c.obj.def.isPermanent && paid(c) + paid(pick) <= avail && bothPay(g, c, pick) && paysOff(c.obj.def, pick.obj.def) && !paysOff(pick.obj.def, c.obj.def))
            .sort((x, y) => y.pr - x.pr)[0];
          if (first) pick = first;
        }
        // Reading open mana (P.wary): into a likely counterspell, the turn's other spells first and the key spell last; a
        // counter spent on them, or one held, is known before the key spell is cast.
        if (ex('wary') && P.wary && casts.length > 1 && keySpell(g, pick) && counterRisk(g) >= P.wary) {
          const bait = casts.filter(c => c !== pick && !keySpell(g, c) && c.pr > 0).sort((x, y) => y.pr - x.pr)[0];
          if (bait) pick = bait;
        }

        // (mix270 g14, Rorix Bladewing's deck under an opponent's Rule of Law, "Each player can't cast more than one spell each turn", with
        // 8 mana: Burnished Hart first, Wrathful Red Dragon and Count on Luck then stranded; its Linvala opponent the same with Aura of
        // Silence before Cursed Totem): when this cast is the last one a cap lets us make this turn, the orderings above (rocks, draws,
        // payoffs, bait first) have no second spell to serve: of the spells nearly as good under the same cap, the one that spends the most
        // (mix278 g17, Fires of Invention, "no more than two spells each turn", the spells free up to our land count: an Arcane Signet
        // cast as one of the two): the same while the cap leaves fewer casts than the spells that want them, the size by mana value too
        // (a spell Fires casts free pays nothing)
        if (g.table && casts.length > 1) { const left = castsLeft(g, pick.obj);
          const capped = left >= 1 && left < Infinity ? casts.filter(c => c.pr > 0 && castsLeft(g, c.obj) === left) : [];
          if (capped.length > left) { const size = c => Math.max(c.info.cost.generic + c.info.cost.pips.length, +c.obj.def.mv || 0);
            // (a mana rock's worth is the spells it pays for, and the cap allows few more: it counts 30 less here)
            const val = c => c.pr - (c.obj.def.isPermanent && !c.obj.def.isLand && (c.obj.def.manaAbilities || []).length ? 30 : 0);
            const best = Math.max(...capped.map(val));
            const big = capped.filter(c => val(c) >= best - 25).sort((x, y) => size(y) - size(x) || y.pr - x.pr)[0];
            if (big) pick = big; } }
        if (process.env.DEBUG_CMD && g.commander && g.commander.zone === 'command' && pick.obj !== g.commander && casts.some(c => c.obj === g.commander)) g.note(`    [cmd-skip] ${pick.obj.def.name} (pr ${Math.round(pick.pr)}, mv ${pick.obj.def.mv}) over commander (pr ${Math.round(casts.find(c => c.obj === g.commander).pr)}) avail ${g.available()}`);
        if (pick.mark) pick.mark();
        const z0 = pick.obj.zone, n0 = (g.you.castLog || []).length;
        g.cast(pick.obj, pick.info);
        // (mix209 g7: Vandalblast overloaded, refused by Game#cast with nothing to destroy, picked again 1,500 times, the turn's other
        // spells never cast): a cast Game#cast refused (the card still where it was) is not picked again this turn
        // (mix271 g2, Rishkar's Expertise cast, sent back to hand by an opponent's Reprieve and never cast again with 8 mana open): a cast
        // that went through (the turn's cast log grew) and came back is no refusal
        if (!g.over && pick.obj.zone === z0 && z0 !== 'battlefield' && z0 !== 'stack' && (g.you.castLog || []).length === n0) { if (!g._castNo || g._castNo.key !== g.turnKey) g._castNo = { key: g.turnKey, s: new Set() }; g._castNo.s.add(pick.obj); }
        continue;
      }
      // house C3 / C10 / C65 (Sage of Hours forty times with no counters, adapt with counters on, a Reconfigure granted to a creature
      // that is no Equipment): an ability whose activation changed nothing anywhere is not activated again this turn
      const duds = g._dudActs && g._dudActs.key === g.turnKey ? g._dudActs.list : [];
      // house23 (Satya's Aethergeode Miner, "Pay {E}{E}: exile it, then return it", its energy paid back each time: 1,200 blinks in one
      // turn, the game never ended): the same ability of the same card is activated at most 20 times a turn
      const actN = g._actN && g._actN.key === g.turnKey ? g._actN.m : null, actK = x => x.obj.def.name + '|' + String((x.rec.a && x.rec.a.text) || '');
      // (a cost of the card's own counters runs out by itself: Walking Ballista's sixty pings are no loop; energy is refundable, not exempt)
      const ownCtr = x => { try { const r = require('./read/activated').read(x.rec.a, x.obj.def); return !!(r && r.counter && !r.counter.energy); } catch (_) { return false; } };
      // (a granted ability's record is made again each time it is listed, Marvin's copy of Emiel's: the same text on the same card is the same ability)
      const sameAb = (d, x) => d.obj === x.obj && (d.rec === x.rec || (!!(d.rec.a && d.rec.a.text) && String(d.rec.a.text) === String((x.rec.a && x.rec.a.text) || '')));
      const acts = abilityOptions(g).filter(x => !duds.some(d => sameAb(d, x)) && !(actN && (actN.get(actK(x)) || 0) >= 20 && !ownCtr(x)));
      if (acts.length) {
        acts.sort((a, b) => b.v - a.v);
        const a0 = acts[0];
        if (a0.rec.a.effects && a0.rec.a.effects.length && a0.rec.a.effects.every(e => e.op === 'untap')) untapUses(g, a0.obj, a0.rec, true);
        const sig0 = boardSigPaid(g, a0.obj), pool0 = (g.you.pool || []).length, loose0 = boardSigLoose(g), cast0 = g.you.spellsThisTurn || 0;
        g.activate(a0.obj, a0.rec, a0.info);
        // (a591 g19, Sunforger's "{R}{W}, Unattach this Equipment: Search your library for a red or white instant card … and cast it
        // without paying its mana cost" re-equipped and activated 33 times, each search casting nothing): a search-and-cast that cast
        // nothing does nothing again this turn, whatever its cost moved
        if (!g.over && /\bsearch your library for\b[^.]*\bcard\b[^]*\bcast (?:it|that card) without paying its mana cost\b/i.test(String((a0.rec.a && a0.rec.a.text) || '')) && (g.you.spellsThisTurn || 0) <= cast0) {
          if (!g._dudActs || g._dudActs.key !== g.turnKey) g._dudActs = { key: g.turnKey, list: [] }; g._dudActs.list.push({ obj: a0.obj, rec: a0.rec }); continue; }
        { if (!g._actN || g._actN.key !== g.turnKey) g._actN = { key: g.turnKey, m: new Map() }; const k = actK(a0); g._actN.m.set(k, (g._actN.m.get(k) || 0) + 1); }
        const loose1 = g.over ? null : boardSigLoose(g);
        if (!g.over && ((boardSigPaid(g, a0.obj) === sig0 && (g.you.pool || []).length <= pool0) || (loose1.s === loose0.s && loose1.mana <= loose0.mana && (g.you.pool || []).length <= pool0))) { if (!g._dudActs || g._dudActs.key !== g.turnKey) g._dudActs = { key: g.turnKey, list: [] }; g._dudActs.list.push({ obj: a0.obj, rec: a0.rec }); }
        continue;
      }
      { const un = g.unlockOptions()[0]; if (un) { g.unlock(un); continue; } }
      if (ex('sac') && sacEngine(g)) continue;
      { // a prepared creature's spell
        // (a315 game 68, Eiganjo Dynastorian's Replenish, "Return all enchantment cards from your graveyard to the battlefield", cast for 4
        // twice a turn with no enchantment card there): the copy is cast only when its spell does something now (deadNow, graveyardReady)
        const prepLive = o => { const es = spellEffects(o.def.prepDef).filter(e => e && e.op !== 'cost_increase' && e.op !== 'cost_reduction'); if (!es.length) return true;
          try { return !deadNow(g, es, { src: o }) && effects.graveyardReady(g, es, { src: o }) !== false; } catch (_) { return true; } };
        // (a406 g100, Arc of Fortune cast off a prepared Variable Chaser at 2 life into an opponent's Spellshock: dead): the cast gates,
        // as for the spell cast from the hand (castGate)
        const prepGate = o => { try { return castGate(g, Object.assign(Object.create(o), { def: o.def.prepDef, isCommander: false })); } catch (_) { return false; } };
        const pc = g.bf.find(o => o.prepared && o.def.prepDef && g.planPay(g.preparedCost(o)) && prepLive(o) && !prepGate(o));
        // (mix213 g22, Braingeyser cast off a prepared Dirgur Focusmage for X=11 with five cards left): our own cast, its X capped as
        // handCast's is (Game#castable _xCapAsk)
        if (pc) { const was = g._xCapAsk; g._xCapAsk = true; let ok = false; try { ok = g.castPrepared(pc); } finally { g._xCapAsk = was; } if (ok) continue; }
      }
      const ha = handAbilityOption(g);
      if (ha) { g.activateFromHand(ha.obj, ha.rec, ha.info); continue; }
      { // unearth / encore: when the mana has nothing better to do and the creature gets to attack
        // (house91 g70, Champion of Wits eternalized at 1 life under an opponent's Manabarbs): the lands its cost taps hurt us (tapToll)
        const barbsOk = o => { const per = tapToll(g); if (!g.table || per <= 0 || lossMoot(g)) return true; const mv = ((o.cost && o.cost.generic) || 0) + ((o.cost && o.cost.pips) || []).length;
          return per * Math.min(mv, g.bf.filter(x => x.def.isLand && !x.tapped && !x.phasedOut).length) < g.you.life; };
        // (a593 g25, Triarch Praetorian unearthed at 1 life: "When this creature enters, you draw two cards and you lose 2 life"): its own
        // enters loss, as for a cast (lethalSelfLoss)
        const gyEtb = o => (o.def.triggers || []).reduce((n, r) => { const t = r && r.a && r.a.trigger; if (!t || t.event !== 'etb' || !t.subject || !t.subject.or_self || !t.condition || !/\benters from (?:a|your) graveyard\b/i.test(String(t.condition.text || ''))) return n;
          return n + (r.a.effects || []).reduce((k, x) => k + (x && x.op === 'lose_life' && !x.condition && (!x.target || x.target.who === 'you') && x.n && x.n.kind === 'fixed' ? +x.n.value || 0 : 0), 0); }, 0);
        // (twin-a1 a725 g6, Timeless Witness eternalized at 1 life into an opponent's Suture Priest, "Whenever a creature enters under an
        // opponent's control, you may have that player lose 1 life": dead): the enters tolls of the creature it puts in play, as for a cast
        const gyIn = o => gyEtb(o) + (o.def.isCreature ? enterToll(g, o) + ownEnterToll(g) : 0);
        const gk = g.graveyardKeywordOptions().filter(o => g.phase === 'main1' && barbsOk(o) && !lethalSelfLoss(g, o.obj) && !(gyIn(o.obj) > 0 && gyIn(o.obj) >= g.you.life && !lossMoot(g))).sort((a, b) => b.obj.def.mv - a.obj.def.mv)[0];
        if (gk && g.useGraveyardKeyword(gk)) continue;
      }
      const ga = graveyardAbilityOption(g);
      if (ga) { g.activateFromGraveyard(ga.obj, ga.rec, ga.info); continue; }
      { const qc = exileCopyOption(g); if (qc && g.exileCopyAct(qc.obj, qc.fodder)) continue; }
      const cyc = cycleOption(g);
      if (cyc) { g.cycle(cyc.obj, cyc.cost, cyc.plan); continue; }
      break;
    }
    // (a306 seed-77306 g32, Obeka, Brute Chronologist's controller lost to its own Final Fortune, "At the beginning of that turn's end
    // step, you lose the game", with Obeka untapped: "{T}: The player whose turn it is may end the turn"): a turn whose end step would
    // cost us the game is ended first, by an ability of ours that ends the turn
    if (!g.over && g.phase === 'main2' && g.table && g.table.active === g && endLossDue(g)) endTheTurn(g);
    if (process.env.DEBUG_CMD && g.you.landsPlayed < g.landPlays() && g.you.hand.some(o => o.def.isLand)) g.note(`    [land-idle] ${g.you.landsPlayed}/${g.landPlays()} played, holding ${g.you.hand.filter(o => o.def.isLand).map(o => o.def.name).join(', ')} (${g.phase})`);
    if (process.env.DEBUG_CMD && g.commander && g.commander.zone === 'command') { const info = g.castable(g.commander, 'command'); if (info) g.note(`    [cmd-idle] ${g.commander.def.name} castable for ${info.cost.generic + info.cost.pips.length}, priority ${priority(g, g.commander)}, avail ${g.available()}, phase ${g.phase}`); }
    comboWatch(g);
  }

  const api = {
    mainPhase,
    keepHand(g, hand, mulligans) {
      const lands = hand.filter(o => o.def.isLand).length;
      g.comboPieces = comboNames;
      if (mulligans >= 3) return true;
      if (!ex('mull') || P.mull === 0) return lands >= 2 && lands <= 5;
      const spells = hand.filter(o => !o.def.isLand);
      const cheap = spells.filter(o => o.def.mv <= 2).length, ramp = spells.filter(o => o.def.mv <= 3 && profile(g, o.def).ramp).length;
      const early = spells.filter(o => o.def.mv <= 4).length;
      if (mulligans === 0) {
        // The first mulligan is free: ask for a hand that does something.
        if (lands === 3 || lands === 4) return early >= 1;
        if (P.mull >= 2) return false;
        if (lands === 2) return ramp >= 1 || cheap >= 2;
        if (lands === 5) return early >= 2 || ramp >= 1;
        return false;
      }
      if (lands === 2) return mulligans >= 2 || cheap >= 1;
      return lands >= 2 && lands <= 5;
    },
    /** P54d: "You may choose not to untap this <permanent> during your untap step" (502.3): keep it tapped when a control effect
     * that lasts "for as long as it remains tapped" (Vedalken Shackles) would end if it untapped. */
    /** P54j (510.1c): assign a blocked creature's combat damage as though it weren't blocked? Yes, unless its damage would kill
     *  a blocker worth more (mana value 3 or more) and the player it attacks is not within reach of it. */
    chooseAsUnblocked(g, att, block) {
      const dg = block && block.dg, p = Math.max(0, g.combatPower(att));
      const pl = att.defending && att.defending.game, life = pl && pl.you ? pl.you.life : 99;
      if (p >= life) return true;
      const kills = (block.blockers || []).filter(b => b.zone === 'battlefield' && dg && p >= Math.max(1, dg.chars(b).toughness - (b.damage || 0)) && (b.def.mv || 0) >= 3);
      return !kills.length;
    },
    /** e3e415 (Cunning Giant): unblocked, assign its combat damage to one of the defending player's creatures? The one of mana value 3
     *  or more it kills (the costliest), unless the player is within reach of it; otherwise none (the player takes it). */
    chooseUnbCreature(g, att, cands, dmg, opp) {
      const life = opp && opp.game ? opp.game.you.life : 99;
      if (dmg >= life) return null;
      const kills = cands.filter(c => { const h = c.home || g; return !h.hasKw(c, 'indestructible') && dmg >= Math.max(1, h.chars(c).toughness - (c.damage || 0)) && (c.def.mv || 0) >= 3; });
      return kills.sort((x, y) => (y.def.mv || 0) - (x.def.mv || 0))[0] || null;
    },
    /** T123: "can't untap more than N <kind>" (Static Orb, Smoke): which N untap. Lands first (mana), then the biggest creatures. */
    chooseUntapCapped(g, cands, n) {
      const v = o => (o.def.isLand ? 100 : 0) + (g.isCreature(o) ? 10 + Math.max(0, g.chars(o).power) : 0) + ((o.def.activated || []).length ? 5 : 0);
      return cands.slice().sort((a, b) => v(b) - v(a)).slice(0, n);
    },
    chooseKeepTapped(g, obj) {
      const holds = n => { if (!n.stolen || !n.stolen.while) return false; const was = obj.tapped; obj.tapped = false; let r; try { r = n.stolen.while(); } finally { obj.tapped = was; } return !r; };
      if (g.bf.some(holds)) return true;
      // e3 (Tawnos's Coffin, effects.js src.coffinRec): its untap would return the creature it exiled: kept while that is another player's
      if (obj.coffinRec && obj.coffinRec.card && obj.coffinRec.card.zone === 'exile' && !g.you.exile.includes(obj.coffinRec.card)) return true;
      // T326 (Coffin Queen): its untap would exile the creature its return put onto the battlefield (putWith)
      const T = g.table ? g.table.games : [g];
      if (T.some(h => h.bf.some(o => o.putWith && o.putWith.src === obj && o.putWith.entry === (obj.bfEntries || 0)))) return true;
      // T326 (Lwaxana Troi): a creature's triggers doubled while it stays tapped (effects.js extra_trigger tapped_target)
      if ((g.table ? g.table.games : [g]).some(h => h !== g && h.bf.some(o => (o.drainMarks || []).some(m => m.src === obj && g.drainHolds(m))))) return true;   // T326 (Giant Oyster): an opponent's creature it drains
      return g.bf.some(o => (o.trigExtraWhile || []).some(l => l.by === obj && l.untaps === (obj.untaps || 0)));
    },
    /** Dredge instead of drawing? When the card is one we would cast again: an Aura needs a host, a land-recursion spell needs lands to return. */
    wantsDredge(g, obj) {
      const d = obj.def;
      const dn = ((g.gyKw ? g.gyKw(obj, 'dredge') : require('./read/keyword').kw(d, 'dredge')) || {}).param || 0;
      if (g.you.library.length < dn + 10) return false;   // the AI keeps ten cards in its library (Game#draw checks the rule, 702.52b)
      if (obj.dredgeKey === g.turnKey || g.you.hand.some(o => o.def.name === d.name)) return false;
      if (d.isAura && !g.bf.some(o => g.isCreature(o))) return false;
      if (spellEffects(d).some(e => e.op === 'return_from_gy') && !g.you.graveyard.some(o => o.def.isLand) && dn < 2) return false;
      if (d.mv > landsInPlay(g) + 1) return false;
      obj.dredgeKey = g.turnKey;
      return true;
    },
    chooseBottom(g, n) { return g.you.hand.slice().sort((a, b) => keepValue(g, a) - keepValue(g, b)).slice(0, n); },
    /** "Pay any amount of life. If you do, draw that many cards" (Necrodominance): fill the hand to its maximum, keeping 15 life and half of it. */
    chooseLifeToPay(g, ctx) {
      // T326: "As this artifact enters, pay any amount of life" (Phyrexian Processor: the token's size): down to 20 life, at most 10
      if (ctx && ctx.entering) return Math.max(0, Math.min(10, g.you.life - 20));
      const want = Math.max(0, (g.maxHandSize ? g.maxHandSize() : 7) - g.you.hand.length);
      const spare = Math.max(0, Math.min(g.you.life - 15, Math.floor(g.you.life / 2)));
      return Math.min(want, spare, Math.max(0, g.you.library.length - 3));
    },
    /** K6b: the creature a mutating spell targets (702.140a): the commander, then the biggest, ready to attack. */
    chooseMutateHost(g, cands, obj) {
      return cands.slice().sort((a, b) => (b.isCommander ? 3 : 0) + g.chars(b).power + (b.sick ? 0 : 2) - ((a.isCommander ? 3 : 0) + g.chars(a).power + (a.sick ? 0 : 2)))[0] || null;
    },
    /** K6b: put the mutating card over the host (true) or under it (702.140c): the bigger card on top. */
    chooseMutateOnTop(g, obj, host) {
      const card = obj.def, under = host.def;
      return (card.basePower || 0) + (card.baseToughness || 0) >= (under.basePower || 0) + (under.baseToughness || 0);
    },
    chooseDiscard(g, n, except, opts) {
      { const pay = n === 1 && discardWayPick(g, opts && opts.src, opts && opts.only); if (pay && pay !== except) return [pay]; }   // house33: the card that pays for a reflexive "this way" trigger
      return g.you.hand.filter(o => o !== except && (!opts || !opts.only || opts.only(o))).sort((a, b) => keepValue(g, a) - keepValue(g, b) || b.def.mv - a.def.mv).slice(0, n);
    },
    /** "Discard up to two cards, then draw that many" / "discard any number of cards": only cards it would not miss (P18). */
    chooseDiscardUpTo(g, n, opts) {
      const only = opts && opts.only;
      const cheap = g.you.hand.filter(o => (!only || only(o)) && keepValue(g, o) <= 3).sort((a, b) => keepValue(g, a) - keepValue(g, b));
      // tw a3652 game 78 (Steal the Show's "Target player discards any number of cards, then draws that many", chosen for the spare land
      // in hand, effects.estimate, then nothing discarded): the lands beyond the six a hand wants in play go too
      { const inPlay = g.bf.filter(o => o.def.isLand && !g.isForeign(o)).length, src = opts && opts.src;
        const lands = g.you.hand.filter(o => o !== src && o.def.isLand && (!only || only(o)) && !cheap.includes(o)).sort((a, b) => keepValue(g, a) - keepValue(g, b));
        const spare = Math.max(0, lands.length + cheap.filter(o => o.def.isLand).length - Math.max(0, 6 - inPlay)) - cheap.filter(o => o.def.isLand).length;
        if (spare > 0) cheap.push(...lands.slice(0, spare)); }
      cheap.splice(n);
      const pay = discardWayPick(g, opts && opts.src, only);
      return pay && !cheap.some(o => o === pay) ? [pay].concat(cheap).slice(0, n) : cheap;
    },
    /** "You choose a nonland card from it. That player discards that card" (Thoughtseize): the card that player would miss most
     * (P18; `owner` is the discarding player's game, `pool` the cards that may be chosen). */
    chooseFromHand(g, owner, pool, n, opts) {
      if (opts && opts.upTo && owner === g) return [];
      const v = o => keepValue(owner, o) + (o.def.isLand ? 0 : (o.def.mv || 0) * 0.1);
      return (owner === g ? pool.slice().sort((a, b) => v(a) - v(b)) : pool.slice().sort((a, b) => v(b) - v(a))).slice(0, n);
    },
    /** "Reveals three cards from their hand" (Blackmail): the ones it would miss least (P18). */
    chooseReveal(g, n) { return this.chooseDiscard(g, n); },
    /** "Discard two cards unless you discard an artifact card": one such card instead, when that card is worth less than the n
     * cards it would otherwise lose (P18). Returns the card, or null for the n cards. */
    chooseUnlessDiscard(g, alt, n) {
      const sorted = alt.slice().sort((a, b) => keepValue(g, a) - keepValue(g, b));
      const rest = this.chooseDiscard(g, n);
      const lose = rest.reduce((t, o) => t + keepValue(g, o), 0);
      return sorted.length && (rest.length < n || keepValue(g, sorted[0]) <= lose) ? sorted[0] : null;
    },
    /**
     * The land returned to its owner's hand to pay "Return a land you control to its owner's hand" (Meloku, the Soratami): a land
     * already tapped for this very cost first (nothing is lost by it), then the one that matters least: never the only source of a
     * colour the hand still needs, nonbasics and lands carrying our Auras last. Ties: the cheapest.
     */
    chooseReturnLand(g, cands, src) {
      if (ex('bounceput') && cands.some(o => !g.isLandObj(o))) return returnPick(g, cands, src) || cands[0];
      const colours = o => { const set = new Set(); for (const u of (o.def.intrinsicMana || [])) if (/^[WUBRG]$/.test(u)) set.add(u);
        for (const r of (o.def.manaAbilities || [])) for (const m of String((r.a && r.a.text) || '').matchAll(/\{([WUBRG])\}/g)) set.add(m[1]); return set; };
      const need = new Set(); for (const h of g.you.hand) if (!h.def.isLand) for (const p of ((h.def.cost && h.def.cost.pips) || [])) for (const ch of String(p)) if (/^[WUBRG]$/.test(ch)) need.add(ch);
      const score = o => {
        let v = o.tapped ? 0 : 100;
        const mine = colours(o);
        for (const col of mine) if (!cands.some(x => x !== o && colours(x).has(col))) v += need.has(col) ? 60 : 10;      // the only source of a colour
        if (!o.def.supertypes || !o.def.supertypes.has('basic')) v += 30;
        v += 25 * g.bf.filter(a => a.attachedTo === o).length;
        v += Object.values(o.counters || {}).reduce((s, n) => s + (+n || 0), 0) * 5;
        return v;
      };
      return cands.slice().sort((a, b) => score(a) - score(b))[0];
    },
    /**
     * "Target land becomes the basic land type of your choice": the land to change (only reached when this is activated at all) and the type.
     * Policy: an opponent's untapped land (its colour taken away), else none; the type is the one that opponent's other lands make least.
     */
    chooseLandToChange(g, ctx) {
      const c = g.foreignBf().filter(o => (o.home || g).isLandObj(o) && !o.tapped && !(o.home || g).hasKw(o, 'hexproof') && !(o.home || g).hasKw(o, 'shroud'));
      return c[0] || null;
    },
    chooseBasicLandType(g, land, ctx) {
      // (e3, Roots of Life ctx.opts: only the types the card lists)
      const types = ctx && ctx.opts ? ctx.opts.slice() : ['plains', 'island', 'swamp', 'mountain', 'forest'];
      if (ctx && ctx.own) {   // P48b: our own land / lands take the type (Thran Portal, Multiversal Passage, Realmwright): the colour our deck needs that our lands make least
        const col = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' }, id = g.identity || [];
        const n = t => g.bf.filter(o => o !== land && g.isLandObj(o) && F.hasSub(g, o, t)).length;
        const ok = types.filter(t => id.includes(col[t]));
        return (ok.length ? ok : types).slice().sort((a, b) => n(a) - n(b))[0];
      }
      // T326 (Shimmer, "each land of the chosen type has phasing"): the type the opponents' lands have most, net of ours
      if (ctx && ctx.phase) { const all = g.table ? g.table.games.filter(h => !h.eliminated) : [g]; const n = t => all.reduce((s, h) => s + (h === g ? -1.5 : 1) * h.bf.filter(o => h.isLandObj(o) && F.hasSub(h, o, t)).length, 0); return types.slice().sort((a, b) => n(b) - n(a))[0]; }
      // T326 (Traveler's Cloak, "landwalk of the chosen type"): the type the opponents' lands have most
      if (ctx && ctx.walk) { const opps = g.table ? g.table.games.filter(h => h !== g && !h.eliminated) : []; const n = t => opps.reduce((s, h) => s + h.bf.filter(o => h.isLandObj(o) && F.hasSub(h, o, t)).length, 0); return types.slice().sort((a, b) => n(b) - n(a))[0]; }
      if (!land) return types[0];
      const h = land.home || g, cur = F.subsOf(h, land)[0];
      const count = t => h.bf.filter(o => o !== land && h.isLandObj(o) && F.hasSub(h, o, t)).length;
      return types.filter(t => t !== cur).sort((a, b) => count(a) - count(b))[0];
    },
    /**
     * "Target creature an opponent controls attacks during its controller's next combat phase if able" (Trench Behemoth): the creature we can
     * kill when it attacks (one of our untapped creatures blocks and deals lethal damage), the most threatening of those; else the one whose
     * absence as a blocker costs them most (the strongest): it is tapped from attacking.
     */
    chooseMustAttackTarget(g, cands) {
      const mine = g.bf.filter(o => g.isCreature(o) && !o.tapped);
      const killable = o => { const h = o.home || g, ch = h.chars(o); return mine.some(m => g.chars(m).power >= ch.toughness - (o.damage || 0) && !h.hasKw(o, 'first strike') && !h.hasKw(o, 'trample') && !h.hasKw(o, 'flying')); };
      return cands.slice().sort((a, b) => (killable(b) ? 1 : 0) - (killable(a) ? 1 : 0) || threat(g, b) - threat(g, a))[0];
    },
    /** "Each opponent must attack with at least one creature each combat if able" (Seeker of Slaanesh): the creature we would sacrifice first. */
    // mix26 (Salinae's 1/1 token copy of Tecton, Malignant Ruin entered first: the 5/5 card went to the graveyard): the legend rule
    // (704.5j) keeps the best of them: its size and counters, what is attached to it, a body that can attack now, a card before a token
    chooseLegend(g, all) {
      const score = o => { let c; try { c = g.chars(o); } catch (_) { c = { power: 0, toughness: 0 }; }
        return Math.max(0, c.power || 0) + Math.max(0, c.toughness || 0) + Object.values(o.counters || {}).reduce((t, n) => t + Math.max(0, n || 0), 0)
          + 3 * g.bf.filter(x => x.zone === 'battlefield' && x.attachedTo === o).length + (o.sick ? 0 : 1) + (o.isToken ? 0 : 2) + (o.isCommander ? 1 : 0); };
      return all.slice().sort((a, b) => score(b) - score(a))[0] || null;
    },
    chooseForcedAttacker(g, cands, src) { return this.chooseSacrifice(g, cands, 1, src)[0] || cands[0]; },
    /** "…unless a player has this creature deal N damage to them" (Barbarian Bully): the AI never takes it (a pump is not worth life). */
    // (T326 w.card, Pia's Revolution: a card it would get back: the damage taken to deny a costly one, with life to spare)
    chooseUnlessDamage(g, ctx, w) { return !!(w && w.card && w.card.def && (w.card.def.mv || 0) >= 3 && g.you.life > (w.n || 0) * 3 + 5); },
    /** "Return three creatures you control to their owner's hand" (Dust Elemental): the ones a sacrifice would give up first. */
    chooseReturnOwn(g, cands, n, src) { return this.chooseSacrifice(g, cands, n, src); },
    // T326 (Jötun Grunt's cumulative upkeep): n cards from one graveyard: an opponent's fullest one, its creature cards and
    // highest mana values first (what they could get back); its own only when no opponent's has enough
    chooseGraveyardCards(g, piles, n) {
      const theirs = piles.filter(gy => gy !== g.you.graveyard).sort((a, b) => b.length - a.length);
      const gy = theirs[0] || piles[0]; if (!gy) return [];
      const own = gy === g.you.graveyard, val = o => (o.def.isCreature ? 10 : 0) + (o.def.mv || 0);
      return gy.slice().sort((a, b) => own ? val(a) - val(b) : val(b) - val(a)).slice(0, n);
    },
    chooseExileCost(g, cands, n, src) { return this.chooseSacrifice(g, cands, n, src); },   // T326: "Exile a land you control" as a cost: the one it would sacrifice
    // T326 (Flooded Woodlands, Table#payAttackTax attack_sac): the AI sacrifices lands for an attacker only with five or more left after,
    // or when the attack could finish a defender it is planned at
    payAttackSac(g, a, n, lands) {
      if (lands.length - n >= 5) return true;
      const p = g.attackPlan && g.attackPlan.get(a); return !!(p && p.game && !p.dead && p.game.you && p.game.you.life <= (g.chars(a).power || 0));
    },
    chooseSacrifice(g, cands, n, src) {
      // A creature grown with counters (an Army, a +1/+1 engine) is worth its counters; a decayed token is the cheapest
      // thing to give up (it can't block and leaves after attacking anyway).
      const grown = o => (ex('sacval') && o.counters ? 2 * Math.max(0, (o.counters['+1/+1'] || 0) - (o.counters['-1/-1'] || 0)) : 0);
      const doomed = o => (ex('sacval') && g.hasKw(o, 'decayed') ? -3 : 0);
      // tw a301 game 48 (Merciless Executioner's "When this creature enters, each player sacrifices a creature" gave up Sephiroth, our
      // commander, to keep the Executioner): a creature whose own enters trigger is resolving is weighed like any other
      const R = g.table && g.table.resolving, rec = R && R.src === src && R.ctx ? (R.ctx.triggerRec || R.ctx.rec) : null;
      const ownEtb = !!(rec && rec.a && rec.a.trigger && rec.a.trigger.event === 'etb' && (rec.a.effects || []).some(e => e && e.op === 'sacrifice_forced'));   // (a sacrifice only: Dust Elemental's own "return three creatures you control" keeps it, p20 bounce)
      // (a371 g15, Dreadfeast Demon's "At the beginning of your end step, sacrifice a non-Demon creature" at 2 life gave up a Zombie token
      // beside our own Undead Augur, "Whenever this creature or another Zombie you control dies, you draw a card and you lose 1 life", with
      // a Human to spare): one whose death our own dies triggers make cost all our life is given up last
      const ownLoss = o => { if (!g.isCreature(o)) return 0; let k = 0;
        for (const x of g.bf) { if (x.phasedOut) continue;
          for (const r of x.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'dies' || t.condition || t.controller_scope === 'opponent') continue;
            const sub = t.subject || {}; if (sub.controller && sub.controller !== 'you') continue;
            const loss = (r.a.effects || []).reduce((z, e) => z + (e && e.op === 'lose_life' && !e.condition && e.n && e.n.kind === 'fixed' && e.target && e.target.who === 'you' ? +e.n.value || 0 : 0), 0);
            if (!loss) continue;
            let fit = false; try { fit = x === o ? !!sub.or_self : F.matches(g, Object.assign({}, sub, { or_self: false }), o, x, o) !== false; } catch (_) { fit = false; }
            if (fit) k += loss; } }
        return k; };
      const lethal = o => { if (lossMoot(g)) return 0; const k = ownLoss(o); return k > 0 && k >= g.you.life ? 3000 : 0; };
      const worth = o => lethal(o) + (o === src && !ownEtb ? 1000 : 0) + (comboPlan(g) && comboWanted(g, o.def) ? -1000 : 0) + (o.isCommander ? 500 : 0) + (o.isToken ? 0 : 50) + o.def.mv * 5 + (g.isCreature(o) ? g.chars(o).power : 0) + grown(o) + doomed(o) + landWorth(o);
      // (house C23, Korvold: a land costs nothing to cast and was the first thing given up, turn after turn, until none were left: a
      // land is worth a cheap creature while lands are few, and still something once there are plenty)
      // (one permanent given up at a time: where a mass sacrifice keeps only a few, Balancing Act, a creature is kept over a spare land)
      function landWorth(o) { return n === 1 && g.isLandObj && g.isLandObj(o) ? (g.landCount() <= 6 ? 45 : 18) : 0; }
      // mix23 (Morbid Curiosity: "draw cards equal to the mana value of the sacrificed permanent", paid with a Treasure; Tend the Pests
      // with a Birds of Paradise): a spell that counts its sacrificed permanent's stat gives up the one with the most of it, a
      // commander last (Game#sacStatOf)
      const st = n === 1 && src && src.zone !== 'battlefield' && g.sacStatOf ? g.sacStatOf(src.def) : null;
      if (st) { const sv = o => g.sacStatVal(o, st); return cands.slice().sort((a, b) => ((a.isCommander ? 1 : 0) - (b.isCommander ? 1 : 0)) || (sv(b) - sv(a)) || (worth(a) - worth(b))).slice(0, n); }
      return cands.slice().sort((a, b) => worth(a) - worth(b)).slice(0, n);
    },
    /** "Put any number of / up to N … cards": the AI takes as many as chooseCards would (none is allowed; human.js asks). */
    chooseUpTo(g, cands, n, to) {
      const picks = this.chooseCards(g, cands, n, to);
      // (mix394 g11, Last March of the Ents: "draw cards equal to the greatest toughness …, then put any number of creature cards from your
      // hand onto the battlefield", Regal Force put in with ten cards left: its "draw a card for each green creature you control" drew 14
      // and decked us): a permanent from our hand whose entering draws (its own enters-trigger, our "whenever a creature enters, draw")
      // would leave too few cards for the turns ahead stays in hand
      if (to !== 'battlefield' || !g.you || !picks.some(o => o && o.zone === 'hand')) return picks;
      let f = null; try { f = forcedDraws(g); } catch (_) { return picks; }
      const entryDraws = o => entryDrawsOf(g, o);
      let drawn = 0; const keep = [];
      for (const o of picks) {
        if (!o || !o.def || o.zone !== 'hand') { keep.push(o); continue; }
        // (a351 g19, Strefan, Maurer Progenitor's "you may put a Vampire card from your hand onto the battlefield" at 1 life: Champion of
        // Dusk, "you draw X cards and you lose X life, where X is the number of Vampires you control"): one whose own enters-trigger loss
        // takes all our life stays in hand
        { let L = 0; try { L = etbLoss(g, o); } catch (_) { L = 0; } if (L > 0 && L >= g.you.life && !lossMoot(g)) continue; }
        let own = 0; try { own = (o.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self) ? forcedDrawsOf(g, o.def, o).chain : 0; } catch (_) { own = 0; }
        let other = 0; try { other = entryDraws(o); } catch (_) { other = o.def.isCreature ? f.etb : 0; }
        const extra = own + other;
        if (extra > 0 && g.you.library.length - drawn - extra < 2 * f.turn + 1) continue;
        drawn += extra; keep.push(o);
      }
      return keep;
    },
    /** T115 (Sylvan Library): which N cards drawn this turn to choose: the ones it wants least (each is paid for or put back). */
    chooseDrawnBack(g, cands, n) { return this.chooseCards(g, cands, cands.length).slice(-n); },
    /** T115: pay `life` to keep this card rather than put it on top of the library: only with plenty of life to spare. */
    choosePayLifeKeep(g, o, life) { return g.you.life - life >= 20; },
    chooseCards(g, cands, n, to) {
      // house35 (Reanimate at 3 life on a mana value 7 creature card: "You lose life equal to that card's mana value"): never a card
      // whose counted stat would take our life to 0 (the spell being cast or resolving; house37: or announced, its target picked as it
      // goes on the stack, before g.casting is set: Reanimate on Hordewing Skaab at 4 beside a Gravecrawler)
      { const T = g.table, sp = (g.announcingSrc && g.announcingSrc.def ? g.announcingSrc : null) || (g.casting && g.casting.obj) || (T && T.resolving && T.resolving.g === g && T.resolving.obj), lossStat = sp && sp.def ? selfLossStat(sp.def) : null;
        if (lossStat && cands.some(o => o && o.def && o.zone === 'graveyard')) cands = cands.filter(o => !(o && o.def) || statOf(o, lossStat) < g.you.life); }
      const want = o => !comboPlan(g) ? (to !== 'graveyard' ? pairWant(g, o.def) : 0) : comboWanted(g, o.def) ? 1000 + comboWant(g, o.def) : (to !== 'graveyard' && isHost(g, o.def) && o.zone !== 'battlefield' && !g.bf.some(x => isHost(g, x.def))) ? 900 : (to !== 'graveyard' && comboWant(g, o.def) > 0) ? 600 + comboWant(g, o.def) : 0;
      const fix = ex('fetchcol') && (to === 'battlefield' || to === 'hand') && cands.length > 1 && cands.every(o => o.def.isLand) ? colourFixes(g) : null;   // a land search only: a tutor's best card is not a land for colour
      const score = o => want(o) + (o.def.isLand ? (to === 'battlefield' ? 75 : keepValue(g, o)) + (fix ? 20 * fix(o) : 0) : keepValue(g, o) + (to === 'battlefield' ? o.def.mv * 3 : 0));
      return cands.slice().sort((a, b) => score(b) - score(a)).slice(0, n);
    },
    chooseCreatures(g, cands, n, purpose, ctx, op) {
      if (/^(?:attach|pump|counters)$/.test(purpose || '') && cands.some(o => !g.isForeign(o) && targetDoomed(g, o))) { cands = cands.filter(o => g.isForeign(o) || !targetDoomed(g, o)); if (!cands.length) return []; }
      // T326 (effects.js lifeOp aimStat): "life equal to target creature's power": the greatest, an opponent's first on a tie
      if (purpose === 'stat_toxic') return cands.slice().sort((a, b) => g.toxicTotal(b) - g.toxicTotal(a)).slice(0, n);   // T326 (Goliath Hatchery: the most toxic)
      if (/^stat_(?:power|toughness)$/.test(purpose || '')) { const st = o => (o.home || g).chars(o)[purpose.slice(5)] || 0; return cands.slice().sort((a, b) => st(b) - st(a) || (g.isForeign(b) ? 1 : 0) - (g.isForeign(a) ? 1 : 0)).slice(0, n); }
      // "Return up to one target nonland permanent" (Psychic Pickpocket) with nothing of an opponent's to take: none (it may
      // choose no target), never a permanent of its own
      if (purpose === 'permanent_optional' && /^(bounce|exile|destroy|sacrifice|tuck|put_library)$/.test(op || '')) return cands.filter(o => g.isForeign(o)).slice(0, n);
      // house C16 (Ripples of Potential in its own main phase: its four largest creatures phased out with nothing aimed at them,
      // and the opponent attacked into what was left): "any number of permanents you control … phase out" saves them from
      // something: chosen only on another player's turn or with an opponent's spell or ability on the stack; else none
      if (purpose === 'permanent_optional' && op === 'phase_out' && g.table) {
        const threat0 = g.table.active !== g || (g.table.stack || []).some(it => it && it.g && it.g !== g);
        return threat0 ? cands.filter(o => !g.isForeign(o)).slice(0, n) : [];
      }
      // Backup (702.165, K7c): on our turn before combat, another creature of ours that can attack now — the one with the
      // most power (it gets the counters and the abilities) — else the creature with backup itself (the counters stay).
      if (purpose === 'backup') {
        const src = ctx && ctx.src, T = g.table, early = (!T || T.active === g) && (g.phase === 'main1' || g.phase === 'upkeep' || g.phase === 'draw');
        const can = o => o !== src && !g.isForeign(o) && !o.tapped && (!o.sick || g.hasKw(o, 'haste')) && !g.hasKw(o, 'defender') && g.chars(o).power > 0;
        const best = early ? cands.filter(can).sort((a, b) => g.chars(b).power - g.chars(a).power)[0] : null;
        return [best || (cands.includes(src) ? src : cands.filter(o => !g.isForeign(o))[0] || cands[0])].filter(Boolean);
      }
      // Tamiyo's +1 ("whenever either of those creatures deals combat damage, you draw a card"): our creatures most likely to deal
      // combat damage — power, not a defender.
      if (purpose === 'draw_watch') return cands.filter(o => !g.isForeign(o) && g.chars(o).power > 0 && !g.hasKw(o, 'defender')).sort((a, b) => g.chars(b).power - g.chars(a).power).slice(0, n);
      // T315 (Portal Mage): an attacking creature whose attack we want somewhere else: one attacking us first (the biggest), else
      // our own whose defender has the most untapped creatures; 'pick_lesser' (Kamiz's double strike): our biggest
      if (purpose === 'reattack') {
        const atMe = o => { const h = o.home || g, p = h.attackPlan && h.attackPlan.get(o); return !!p && p.game === g; };
        const guards = o => { const h = o.home || g, p = h.attackPlan && h.attackPlan.get(o); return p ? p.game.bf.filter(x => !x.tapped && p.game.isCreature(x)).length : 0; };
        const pw = o => (o.home || g).chars(o).power;
        return cands.filter(o => atMe(o)).sort((a, b) => pw(b) - pw(a)).concat(cands.filter(o => !g.isForeign(o)).sort((a, b) => guards(b) - guards(a) || pw(b) - pw(a))).slice(0, n);
      }
      if (purpose === 'pick_lesser') return cands.slice().sort((a, b) => (g.isForeign(a) ? 1 : 0) - (g.isForeign(b) ? 1 : 0) || (b.home || g).chars(b).power - (a.home || g).chars(a).power).slice(0, n);
      const copier = ctx && ctx.src ? ctx.src.def.name : null;
      const score = o => {
        // Copying another copy of the copier only breeds more copiers.
        if (purpose === 'copy' && o.def.name === copier) return -1000;
        // Fell the Mighty: aim at the power that kills the most of theirs for the least of ours.
        // T16 Mandate of Abaddon: one of ours; every creature with less power dies: theirs killed, ours spared
        if (purpose === 'power_ceiling') { const p = (o.home || g).chars(o).power; return g.foreignBf().filter(x => (x.home || g).isCreature(x) && (x.home || g).chars(x).power < p).length - 1.5 * g.bf.filter(x => g.isCreature(x) && g.chars(x).power < p).length; }
        if (purpose === 'power_floor') { const p = (o.home || g).chars(o).power; return g.foreignBf().filter(x => (x.home || g).isCreature(x) && (x.home || g).chars(x).power > p).length - 1.5 * g.bf.filter(x => g.isCreature(x) && g.chars(x).power > p).length; }
        // house C7 / C25 (Extravagant Replication on its own commander three upkeeps running; Aurora Shifter becoming a second Satya):
        // a copy of a legendary permanent we control dies to the legend rule at once, unless the copy isn't legendary: last choice
        // (r11 game 41: Romana II copied an opponent's Belladonna Took token beside our own Belladonna Took: the copies died to the legend
        // rule) an opponent's legend whose name we already control is the same
        if (purpose === 'copy' && o.def.isLegendary && (!g.isForeign(o) || g.bf.some(x => x !== o && !g.isForeign(x) && x.zone === 'battlefield' && x.def.name === o.def.name)) && !/\bisn'?t legendary\b/i.test(String((ctx && (ctx.abilityText || (ctx.rec && ctx.rec.a && ctx.rec.a.text))) || '') + ' ' + String((ctx && ctx.src && ctx.src.def.text) || ''))) return -900 + profile(g, o.def).value;
        if (purpose === 'copy' || purpose === 'populate') return o.def.triggers.reduce((s, r) => s + (r.a.trigger.event === 'etb' ? effects.estimate(g, r.a.effects, {}) * 3 : 0), 0) + profile(g, o.def).value;
        // "Whenever you cast a spell that targets only this creature, copy it for each other creature" (Zada): aim there.
        const fanOut = /spell that targets only /i.test(o.def.text || '') ? 500 : 0;
        if (purpose === 'attach' && ctx && ctx.src && grantsHaste(ctx.src.def) && comboPlan(g) && isHost(g, o.def) && o.sick) return 2000;
        if (purpose === 'attach' && ctx && ctx.src && grantsMyriad(ctx.src.def) && myriadHost(g, o)) return 1000 + (canAttack(g, o) ? 100 : 0) + etbValue(g, o) + g.chars(o).power;
        // Skullclamp: on a creature it kills at once (a spare token), for the cards.
        if (purpose === 'attach' && ctx && ctx.src && ex('clamp') && clampHosts(g, ctx.src).includes(o)) return 3000 - keepVal(g, o);
        // house C41 / C63 (Rev's deathtouch and Théoden's double strike given to a creature at home while others attacked): once
        // attackers are declared, a bonus for the turn goes to a creature in the combat. house C24 (Surrak's haste given to a
        // creature that could attack anyway): haste goes to a creature that came this turn and has none
        const inCombat = !!(g.combat && (g.combat.attackers || []).length && g.table && g.table.active === g);
        if (inCombat && (purpose === 'grant_keyword' || purpose === 'pump')) return fanOut + (o.attacking ? 150 : 0) + (o.isCommander ? 20 : 0) + g.chars(o).power + (o.isToken ? 0 : 2);
        if (purpose === 'grant_keyword' && op === 'haste' && !g.isForeign(o) && g.isCreature(o)) return fanOut + (o.sick && !o.tapped && !g.hasKw(o, 'haste') ? 200 : 0) + (o.isCommander ? 20 : 0) + g.chars(o).power + (o.isToken ? 0 : 2);
        return fanOut + (canAttack(g, o) ? 100 : 0) + (o.isCommander ? 20 : 0) + g.chars(o).power + (o.isToken ? 0 : 2);
      };
      return cands.slice().sort((a, b) => score(b) - score(a)).filter(o => score(o) > -1000).slice(0, n);
    },
    /** Is there a card in hand we would happily discard? */
    /** May this permanent pay a cost that kills it? Only a combo piece the plan wants in the graveyard. */
    willDie(g, obj) { return !!comboPlan(g) && comboWanted(g, obj.def); },
    // `opts.hand`: "each player may discard their hand and draw seven cards" (Ruin Grinder): a short hand, or one that is mostly
    // cards it would not miss
    // (mix30 Abandon Attachments, "You may discard a card. If you do, draw two cards.", cast and then declined with a full hand: the
    // discard a spell of ours offers as the price of what follows is paid, the worst card going)
    wantsDiscard(g, n, opts) {
      // r11 game 98 (Balin, Loremaster: "you may discard your hand. Draw X cards, where X is the number of cards discarded this way",
      // 45 cards in hand, fewer in the library: drew from an empty library): a discard of our hand whose draws after it count the cards
      // discarded, more than the library holds, is declined
      if (opts && opts.hand && opts.e && opts.ctx) {
        const whole = (opts.ctx.rec && opts.ctx.rec.a) || (opts.ctx.triggerRec && opts.ctx.triggerRec.a), es = (whole && whole.effects) || [], i = es.indexOf(opts.e);
        if ((i >= 0 ? es.slice(i + 1) : []).some(x => x && x.op === 'draw' && (!x.target || /^(?:you|controller)$/.test(String(x.target.who || ''))) && x.n && /\bcards? discarded this way\b/i.test(String(x.n.formula || '')))
          && g.you.hand.length > g.you.library.length) return false;
      }
      if (opts && opts.ifDo && g.you.hand.length >= n) return true; if (n === 1 && discardWayPick(g, opts && opts.src)) return true; const low = g.you.hand.filter(o => keepValue(g, o) <= 3).length; return opts && opts.hand ? n <= 3 || low * 2 >= n : low >= n; },
    /**
     * "Exile X cards from your graveyard: target creature gets -X/-X": X is the toughness left on the opposing creature
     * worth killing most (the one chooseEnemyTargets would aim at), if that many spare graveyard cards can pay it; else 0 (the
     * ability is not used). Any other X ability is not used.
     */
    chooseGyX(g, obj, a, max, gy) {
      const cap = Math.min(max, gySpare(g, gy.cands).length - (gyLossGuard(g) ? 1 : 0));
      if (cap < 1) return 0;
      // c5c34c (Ludevic, Necrogenius): "Exile X creature cards …: Transform" into a copy with a counter per card exiled: all it can spare
      if ((a.effects || []).some(x => x && x.op === 'transform_flip') && obj && obj.def.backDef && /\bcounters? on [^.]* equal to the number of creature cards exiled with it\b/i.test(String(obj.def.backDef.text || ''))) return cap;
      const e = (a.effects || []).find(x => x.op === 'pump' && /-X\/-X/i.test(x.text || ''));
      if (!e || !g.table) return 0;
      const left = o => o.home.chars(o).toughness - (o.damage || 0);
      const cands = g.foreignBf().filter(o => o.home.isCreature(o) && !g.hasKw(o, 'hexproof') && !g.hasKw(o, 'shroud') && left(o) >= 1 && left(o) <= cap);
      if (!cands.length) return 0;
      const pick = this.chooseEnemyTargets(g, cands, 1, 'destroy', () => cands)[0];
      return pick ? left(pick) : 0;
    },
    /** "Exile target … card from a graveyard": an opponent's card worth the most to them first, then the cheapest of your own. */
    chooseGraveyardTargets(g, cands, n, src) {
      const worth = o => (o.def.alternative.some(a => a.name === 'flashback') || o.def.gyAbilities.length ? 50 : 0) + (o.def.isCreature ? 5 : 0) + o.def.mv;
      const mine = o => g.you.graveyard.includes(o), taken = stackGyTaken(g), tk = o => (taken.has(o) ? 1 : 0);
      // (a305 game 21, Scavenging Ooze: "Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on this
      // creature and you gain 1 life"): with that rider, an opponent's creature card first, then a creature card of ours over an
      // opponent's other card, our own other cards last
      const rider = !!(src && src.def && /\bexile target card from a graveyard\. if it was a creature card\b/i.test(String(src.def.text || '')));
      const rk = o => !rider ? 0 : (mine(o) ? 0 : 2) + (o.def.isCreature ? 3 : 0);
      return cands.slice().sort((a, b) => tk(a) - tk(b) || rk(b) - rk(a) || (mine(a) ? 1 : 0) - (mine(b) ? 1 : 0) || (mine(a) ? worth(a) - worth(b) : worth(b) - worth(a))).slice(0, n);
    },
    /** Exile N cards from this player's own hand because an effect makes them: the ones it values least. */
    chooseExileFromHand(g, cands, n, src) {
      // house64 (Arcane Artisan: "If a creature card is exiled this way, that player creates a token that's a copy of that card"):
      // the creature card whose copy is worth most (a token copy, free), else the least useful card
      if (src && src.def && /\bif a creature card is exiled this way, that player creates a token that'?s a copy of (?:that card|it)\b/i.test(String(src.def.text || ''))) {
        const cr = cands.filter(o => o.def.isCreature).sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0));
        if (cr.length) return cr.slice(0, n);
      }
      // trip3 (Alaundo the Seer): a card exiled with time counters equal to its mana value that it casts free when the last comes off
      // (read/grant_ability.js exile_tick_cast free): a spell, the costliest that is back within four ticks, else the cheapest
      if (src && src.def && /time counters on it equal to its mana value\. it gains "when the last time counter is removed from this card, if it's exiled, you may cast it without paying its mana cost/i.test(String(src.def.text || ''))) {
        const nl = cands.filter(o => !o.def.isLand && (o.def.mv || 0) > 0), soon = nl.filter(o => o.def.mv <= 4);
        if (nl.length) return (soon.length ? soon.sort((a, b) => b.def.mv - a.def.mv) : nl.sort((a, b) => a.def.mv - b.def.mv)).slice(0, n);
      }
      return cands.slice().sort((a, b) => keepValue(g, a) - keepValue(g, b)).slice(0, n);
    },
    /** T177 (Aminatou's Augury): a spell of several card types cast with "one spell of each card type" permissions uses up ONE
     * of its types, the caster's choice: the type that leaves the most of the other cards still castable (`others`: the other
     * cards of the group, `slots`: the types still unused). */
    chooseSlotType(g, obj, types, others, slots) {
      const left = t => others.filter(o => [...o.def.types].some(x => x !== t && slots.has(x))).length;
      return types.slice().sort((a, b) => left(b) - left(a))[0];
    },
    /** T10 forage (701.61a) when both ways are open: 'exile' (three graveyard cards) unless the graveyard holds a card worth
     * keeping there (flashback, a graveyard ability) among its three least worth, then 'food'. */
    chooseForage(g, foods, src) {
      const three = this.chooseExileFromGraveyard(g, g.you.graveyard.slice(), 3);
      return three.some(o => o.def.alternative.some(a => a.name === 'flashback') || o.def.gyAbilities.length) ? 'food' : 'exile';
    },
    chooseExileFromGraveyard(g, cands, n) {
      const worth = o => (o.def.alternative.some(a => a.name === 'flashback') ? 50 : 0) + (o.def.gyAbilities.length ? 50 : 0) + (o.def.alternative.length || o.def.castSelfFrom || (comboPlan(g) && comboWanted(g, o.def)) ? 100 : 0) + (o.def.isCreature ? 5 : 0) + o.def.mv;
      return cands.slice().sort((a, b) => worth(a) - worth(b)).slice(0, n);
    },
    /**
     * Blink / self-bounce: which of your own permanents to pick. Worth it for an enters-trigger;
     * a forced pick with nothing worth re-using takes the cheapest loss.
     */
    chooseOwnTargets(g, cands, max, info) {
      /* tw a68 game 26 (Ephemerate took Entity Tracker over Hei Bai, Forest Guardian): the spell's targets are asked twice (a cast is
         announced as a try first), and the first answer marked Hei Bai blinked: a mark left by the same source is no earlier blink */
      // (mix162 g44, Chief Kyle's landfall made twice by Starfield Vocalist: both exiled Wall of Omens, the second fizzled): a creature
      // another exile of ours on the stack already aims at is not picked again
      // (a204 game 30, Charming Prince's enters-trigger made twice by Elesh Norn: the exile is one of its modes, so the stack item's
      // effects show 'modal': both exiled Sun Titan, the second fizzled): an exile among the item's modes counts too
      const exiles = es => (es || []).some(e => e && (e.op === 'exile' || (e.op === 'modal' && e.modes && (e.modes.options || []).some(o => exiles([].concat(o))))));
      // (tw a3650 game 80: Displacer Kitten, off a cipher copy of Stolen Identity aimed at our Cloud of Faeries, blinked the Cloud: the copy
      // fizzled, twice): nor one a spell of ours on the stack aims at (the blink would leave it with no target)
      const pend = new Set(); if (info && info.op === 'exile' && g.table) for (const it of g.table.stack || []) if (it && it.g === g && it.ctx && (exiles(it.effs) || it.kind === 'spell')) for (const o of g.aimedBy(it.ctx)) pend.add(o);
      const fresh = cands.filter(o => !pend.has(o) && (o.blinkKey !== g.turnKey || (info && info.src && o.blinkBy === info.src)));
      let picks;
      if (cands.length && cands.every(o => o.def.isLand)) {
        // Bounce lands: return a land that has already been tapped, never the bounce land itself if avoidable.
        const others = fresh.filter(o => o !== info.src);
        const colours = o => new Set(o.def.intrinsicMana.concat(o.def.manaAbilities.map(r => (r.a.effects[0] && r.a.effects[0].mana) || '')).join('')).size;
        picks = others.sort((a, b) => (b.tapped ? 1 : 0) - (a.tapped ? 1 : 0) || colours(a) - colours(b)).slice(0, max);
        if (!picks.length && !info.optional) picks = cands.slice(0, 1);
      } else {
        // a blink also sets off your own "whenever a creature is exiled" (Soulherder's counter)
        // (online decks 24 Dec: Hero of Bretagard's "… or a spell or ability you control exiles one or more permanents from the
        // battlefield" was tested as a filter and logged as a gap on every blink pick): the exiled trigger's own reading decides
        const TEXL = require('./read/trigger_exiled');
        const hears = (r, s, o) => { const rd = TEXL.read(r, s.def); if (!rd || rd.unread || rd.dup) return false; try { return !!TEXL.fits(g, rd, { obj: o, from: 'battlefield', by: g, controller: 'you', event: 'exiled' }, s, F); } catch (_) { return false; } };
        const fed = o => (info.op === 'exile' ? g.bf.reduce((n, s) => n + s.def.triggers.filter(r => r.a.trigger.event === 'exiled' && !r.keyword && hears(r, s, o)).length, 0) : 0);
        // (T326: returned tapped and attacking (The Neutrinos): a creature not attacking yet adds its power to the attack)
        const joins = o => (info.attackBack && g.isCreature(o) && !o.attacking && !o.tapped && o !== info.src ? Math.max(0, g.chars(o).power) : 0);
        // (T326 The Master, Formed Anew: exiled with the counter its own "enter as a copy of a creature card in exile with a <kind> counter"
        // names: it comes back as that creature (Game#_entered k.exCtr), so a good creature of ours is worth it)
        const cloneBack = info.op === 'exile' && info.src && !info.src.isToken && (info.src.def.replacements || []).some(r => { const k = RULES.classifyReplacement(r); return !!(k && k.kind === 'clone' && k.exCtr); });
        // (mix364 g11, Ephemerate's cast set off Displacer Kitten, which blinked Crescent Island Temple with an empty library beside
        // Eidolon of Blossoms, "Whenever an enchantment you control enters, draw a card": out at once): a blink whose return sets off
        // more mandatory draws (its own enters-trigger, our others' by type, our emblems') than the library holds beyond the next draw
        // step is not taken
        const decks = o => { if (info.op !== 'exile' || !g.you || !g.you.library) return false; let n = 0, f = null;
          try { f = forcedDraws(g); n = entryDrawsOf(g, o) + ((o.def.triggers || []).some(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self) ? forcedDrawsOf(g, o.def, o).chain : 0); } catch (_) { return false; }
          return n > 0 && g.you.library.length - n < 1 + (f ? f.turn : 1); };
        const worth = o => (info.op === 'bounce' ? rebuyWorth(g, o, info.src) : o.isToken ? -100 : decks(o) ? -50 : etbValue(g, o) + fed(o) + joins(o) + (cloneBack && g.isCreature(o) ? 1 + (o.def.mv || 0) : 0) - (o === info.src ? 0.25 : 0));
        const good = fresh.filter(o => worth(o) > 0).sort((a, b) => worth(b) - worth(a));
        picks = good.slice(0, max);
        if (!picks.length && !info.optional && cands.length) {
          // (house C64, Emiel the Blessed on an Orc Army token: a token exiled or returned to hand is simply gone, so of our own
          // permanents a token is the last one a required blink or bounce takes)
          const cost = o => (info.op === 'bounce' && ownBounceFine(g, o, info.src) ? -20 : 0) + (info.op === 'bounce' && g.isLandObj(o) && !o.tapped ? 0.5 : 0) + (o === info.src && info.op === 'bounce' ? -5 : 0) + (o.isToken ? (info.op === 'exile' || info.op === 'bounce' ? 60 : 1) : 2 + o.def.mv) + (g.isCreature(o) ? Math.max(0, g.chars(o).power) : 0);   // (a212 game 1: ownBounceFine ahead of the source)
          picks = cands.slice().sort((a, b) => cost(a) - cost(b)).slice(0, 1);
        }
      }
      // e3e415 (Temporal Tribulation: "exile two target permanents you control"): a fixed number of targets is that many (601.2c), the
      // least costly of the rest filling it out
      if (info && info.exact && picks.length < Math.min(max, cands.length)) {
        // (mix18 Waterbender's Restoration X=18 filled out with five Ally tokens: a token exiled or bounced is gone, so it is the last one taken)
        const cost = o => (o.isToken ? (info.op === 'exile' || info.op === 'bounce' ? 60 : 1) : 2 + (o.def.mv || 0)) + (g.isCreature(o) ? Math.max(0, g.chars(o).power) : 0);
        picks = picks.concat(cands.filter(o => !picks.includes(o)).sort((a, b) => cost(a) - cost(b)).slice(0, Math.min(max, cands.length) - picks.length));
      }
      for (const o of picks) { o.blinkKey = g.turnKey; o.blinkBy = info && info.src; }
      return picks;
    },
    /** Oko's −5 exchanges two targets with different controller and type rules. */
    // T187: Goblin Welder's pair (a permanent a player controls + a card in that player's graveyard): on its own side the
    // cheapest permanent for the dearest card worth more; on an opponent's the dearest permanent for their cheapest card worth less
    chooseSwapPair(g, perms, cardsOf, src) {
      let best = null, gain = 0;
      for (const o of perms) { if (o === src) continue; const mine = (o.home || g) === g, pv = o.def.mv || 0;
        for (const c of cardsOf(o)) { const d = mine ? (c.def.mv || 0) - pv : pv - (c.def.mv || 0); if (d > gain) { gain = d; best = [o, c]; } } }
      return best || [];
    },
    /** T201: "exchange control of two target <kind>" with no other words (Shifting Grift, Switcheroo): your weakest for an
     *  opponent's strongest; none of yours, no exchange worth making. */
    chooseExchangeTwo(g, cands, src) {
      const pw = o => { const h = o.home || g; return h.isCreature(o) ? h.chars(o).power : (o.def.mv || 0); };
      const mine = cands.filter(o => (o.home || g) === g).sort((a, b) => pw(a) - pw(b)), theirs = cands.filter(o => (o.home || g) !== g).sort((a, b) => pw(b) - pw(a));
      return mine.length && theirs.length ? [mine[0], theirs[0]] : [];
    },
    /** An exchange of two targets sharing a type (Role Reversal, Shifting Loyalties): the one of ours and the opponent's, sharing a
     *  type (share), whose swap gains the most (their threat less ours); none that gains, none. */
    chooseExchangePair(g, cands, share, src) {
      let best = [], gain = 0;
      const mine = cands.filter(o => (o.home || g) === g), theirs = cands.filter(o => (o.home || g) !== g);
      // (t326, The Trickster-God's Heist: the Saga itself, its last chapter to come, is not ours to offer; none that gains, the
      // resolution's own pair)
      for (const a of mine) { if (a === src) continue; const ta = threat(g, a); for (const b of theirs) { if (!share(a, b)) continue; const d = threat(g, b) - ta; if (d > gain) { gain = d; best = [a, b]; } } }
      return best;
    },
    chooseOkoExchange(g, own, opposing, src) {
      const a = this.chooseOwnTargets(g, own, 1, { op: 'gain_control', src });
      const b = this.chooseEnemyTargets(g, opposing, 1, 'exchange');   // (theirs gets one of mine back: no aimLead/aimFoe)
      return a.length && b.length ? [a[0], b[0]] : [];
    },
    /** Combat, attackers declared and unblocked: swap ninjas in for the least useful attackers. */
    ninjutsu(g) {
      const hitValue = o => o.def.triggers.some(r => (r.a.trigger.event === 'deal_combat_damage' || r.a.trigger.event === 'deals_damage') && effects.estimate(g, r.a.effects, {}) > 0) ? 3 : 0;
      for (let guard = 0; guard < 8 && !g.over; guard++) {
        const opts = g.ninjutsuOptions();
        if (!opts.length) break;
        const score = o => Math.max(0, o.def.basePower || 0) + hitValue(o) + (o.isCommander ? 5 : 0);
        opts.sort((a, b) => score(b.obj) - score(a.obj));
        const ninja = opts[0];
        const value = o => Math.max(0, g.chars(o).power) + hitValue(o) + (o.isCommander ? 5 : 0) + (o.isToken ? 0.5 : o.def.mv > 2 ? 1 : 0);
        const back = g.combat.attackers.filter(o => o.zone === 'battlefield' && o.ninjutsuKey !== g.turnKey && !(g.combat.blocked && g.combat.blocked.has(o))).sort((a, b) => value(a) - value(b))[0];
        if (!back || score(ninja.obj) <= value(back)) break;
        if (!g.ninjutsu(ninja.obj, back, ninja)) break;
      }
    },
    /** Before attackers: crew Vehicles when that adds more power than it taps down. */
    crew(g) {
      for (const v of g.bf.filter(o => o.def.isVehicle && g.crewOf(o) && !o.tapped && (!o.sick || g.hasKw(o, 'haste')) && o.crewedKey !== g.turnKey)) {   // (house C54: a Vehicle with haste that came this turn, Greasefang's)
        const idle = g.bf.filter(o => g.isCreature(o) && !o.tapped && !canAttack(g, o)).sort((a, b) => g.chars(b).power - g.chars(a).power);
        const able = g.bf.filter(o => g.isCreature(o) && !o.tapped && canAttack(g, o)).sort((a, b) => g.chars(a).power - g.chars(b).power);
        const crew = []; let sum = 0, lost = 0;
        for (const o of idle.concat(able)) { if (sum >= g.crewOf(v)) break; const p = g.crewPower ? g.crewPower(o) : Math.max(0, g.chars(o).power); if (!p) continue; crew.push(o); sum += p; if (able.includes(o)) lost += p; }
        // trip3 (Heart of Kiran): a loyalty counter from a planeswalker that keeps one, rather than tapping creatures that could attack
        const pwPay = lost > 0 || sum < g.crewOf(v) ? (g.crewLoyaltyFrom ? g.crewLoyaltyFrom(v) : []).filter(o => o.counters.loyalty >= 2).sort((a, b) => b.counters.loyalty - a.counters.loyalty)[0] : null;
        if (pwPay) { const gain0 = Math.max(0, g.chars(v).power); if (gain0 > 0) g.crew(v, [], { loyaltyFrom: pwPay }); continue; }
        if (sum < g.crewOf(v)) continue;
        const gain = Math.max(0, g.chars(v).power) + (v.def.triggers.some(r => r.a.trigger.event === 'attack' && effects.estimate(g, r.a.effects, {}) > 0) ? 2 : 0);
        if (gain > lost && this.crewAttacks(g, v, crew)) g.crew(v, crew);
      }
    },
    /** house C55: would the attack chooser send this Vehicle if it were crewed by these creatures? Tried without paying: the
     *  Vehicle is marked crewed and the crew tapped, the attackers are chosen, and everything is put back. A Vehicle that would
     *  stay home (a blocker kills it for free) is not crewed: the crew stays untapped to block. */
    crewAttacks(g, v, crew) {
      if (!g.table || g._loopTurn === g.turnKey || !(this.chooseAttackers && this.chooseAttackers.own)) return true;
      const was = crew.map(o => o.tapped), key = v.crewedKey, plan = g.attackPlan, pulled = g._pulled, rng = g.rng;
      let ok = true;
      try {
        v.crewedKey = g.turnKey; for (const o of crew) o.tapped = true; g.rng = () => 0.5; g.dirty();
        ok = (this.chooseAttackers(g) || []).includes(v);
      } catch (e) { ok = true; } finally {
        v.crewedKey = key; crew.forEach((o, i) => { o.tapped = was[i]; }); g.rng = rng; g.attackPlan = plan; g._pulled = pulled; g.dirty();
      }
      return ok;
    },
    /** End of the first main phase: saddle a Mount that will attack when it has a "while saddled" ability, tapping only
     *  creatures that could not attack anyway (summoning sick, defender, …). */
    saddle(g) {
      if (!g.saddle) return;
      for (const m of g.bf.filter(o => g.saddleOf(o) && !o.tapped && canAttack(g, o) && !g.isSaddled(o))) {
        const rk = require('./read/keyword').kw(m.def, 'saddle'), wants = !!(rk && rk.wants);   // K4: read/keyword.js
        if (!wants) continue;
        const idle = g.bf.filter(o => o !== m && g.isCreature(o) && !o.tapped && !canAttack(g, o)).sort((a, b) => g.crewPower(b) - g.crewPower(a));
        const riders = []; let sum = 0;
        for (const o of idle) { if (sum >= g.saddleOf(m)) break; const p = g.crewPower(o); if (!p) continue; riders.push(o); sum += p; }
        if (sum >= g.saddleOf(m)) g.saddle(m, riders);
      }
    },
    // (a308 game 46: Legolas's Quick Reflexes, its reach, hexproof and tap trigger riding on the untap, aimed at an opponent's tapped
    // Elvish Archdruid beside two untapped creatures of its own): ours before anyone else's
    chooseUntap(g, cands, n) {
      const score = o => (g.isForeign(o) ? 0 : 100) + (g.isCreature(o) && hasTapAbility(g, o) ? 30 : 0) + (o.def.manaAbilities.length || o.def.intrinsicMana.length ? 10 : 0) + (g.isCreature(o) ? 1 : 0);
      return cands.slice().sort((a, b) => score(b) - score(a)).slice(0, n);
    },
    /**
     * Optional costs (K2). Returns how many times to pay (0/1 for buyback and entwine; up to `max` for replicate).
     * - Parts other than mana: life only down to 15 or more; lands sacrificed only with 7 or more left after; cards discarded
     *   only with two more cards than that in hand; energy and tapping a creature are paid.
     * - Buyback: an instant or sorcery whose buyback the spare mana pays (a permanent spell gains nothing from it).
     * - Entwine: when no mode is estimated to hurt us (effects.estimate >= 0) and together they are worth something.
     * - Replicate: as many copies as the spare mana pays, at most 3 (2 with other spells in hand); never for a spell that
     *   counters (there is one spell to aim at) or for one with no effect worth repeating.
     */
    /**
     * Splice, cipher, casualty (K3), the AI's rules:
     * - Splice (wantsOptional 'splice', `card` the splice card): spliced when the card's own effects are worth something
     *   (effects.estimate > 0) and the spare mana pays it (castable checks); splicing keeps the card, so it is preferred to
     *   casting it. Other parts: never "return a creature to hand" (it costs a card's worth of tempo); "exile N cards from
     *   your graveyard" only with N + 2 there; "an opponent gains N life" when the spliced effect is worth more than 1;
     *   life, discard and sacrifice as for the K2 costs below; tapping a creature is paid.
     * - Casualty (chooseCasualty): the least valuable eligible creature (tokens first, then the smallest mana value; never a
     *   commander), and only when it is worth less than the spell (its mana value at most the spell's) and the copy is worth
     *   having (estimate > 0; never a counterspell's copy with one spell to aim at). Casualty X (Ob Nixilis): the creature
     *   with the most power among those cheap enough (the copy's loyalty), power 1 or more.
     * - Cipher (chooseCipherHost): the creature most likely to connect: evasion (flying, shadow, menace, horsemanship,
     *   fear, intimidate, can't be blocked) first, then power; a defender or a 0-power creature only when nothing else.
     * - "An opponent gains N life" (chooseLifeGiftOpp): the opponent with the most life.
     */
    /** K8b conspire (702.78a): two creatures to tap when the copy is worth having (estimate > 0), the two least useful
     * (not able to attack now, lowest power), never a mana source; none otherwise. */
    chooseConspire(g, obj, cands) {
      const d = obj.def, effs = d.statics.flatMap(r => r.a.effects || []);
      if (effs.some(e => e.op === 'counter_spell') && !(g.table && g.table.stack.filter(it => it.kind === 'spell' && it.g !== g).length > 1)) return null;
      if (!d.isPermanent && effects.estimate(g, effs, { src: obj, spell: true }) <= 0) return null;
      const mana = new Set(g.sources().map(s => s.obj));
      const ok = cands.filter(o => !mana.has(o)).sort((a, b) => g.chars(a).power - g.chars(b).power);
      return ok.length >= 2 ? ok.slice(0, 2) : null;
    },
    chooseCasualty(g, obj, cands) {
      const d = obj.def, c = g.casualtyOf ? g.casualtyOf(obj, d) : d.casualty;   // (T133: granted casualty too)
      if (!c) return null;
      const effs = d.statics.flatMap(r => r.a.effects || []);
      if (effs.some(e => e.op === 'counter_spell') && !(g.table && g.table.stack.filter(it => it.kind === 'spell' && it.g !== g).length > 1)) return null;
      if (!d.isPermanent && effects.estimate(g, effs, { src: obj, spell: true }) <= 0) return null;
      // (mix213 g31, Frantic Search cast at 9 life with casualty from Anhelo, the Painter under an opponent's Razorkin Needlehead and
      // Torbran: "Draw two cards", 3 damage a draw): the copy draws and pays its toll again, so the spell's toll twice must leave us alive
      if (!d.isPermanent && g.table && !g.lifeFrozen?.()) { const ct = castToll(g, obj), W = woundLife(g); if (ct > 0 && (2 * ct >= W || (2 * ct >= 3 && W - 2 * ct <= 2))) return null; }
      const worth = o => (o.isCommander ? 99 : o.isToken ? 0 : (o.def.mv || 0));
      const ok = cands.filter(o => !o.isCommander && worth(o) <= Math.max(1, d.mv || 0));
      if (!ok.length) return null;
      if (c.n === 'X') { const best = ok.slice().sort((a, b) => g.chars(b).power - g.chars(a).power || worth(a) - worth(b))[0]; return g.chars(best).power >= 1 ? best : null; }
      return ok.slice().sort((a, b) => worth(a) - worth(b) || g.chars(a).power - g.chars(b).power)[0];
    },
    chooseCipherHost(g, card, cands) {
      const evade = o => ['flying', 'shadow', 'menace', 'horsemanship', 'fear', 'intimidate', 'unblockable'].some(k => g.hasKw(o, k)) || !!(o.cantBeBlocked);
      const score = o => (g.hasKw(o, 'defender') ? -100 : 0) + (evade(o) ? 20 : 0) + Math.max(0, g.chars(o).power) * 2 + (g.chars(o).power > 0 ? 5 : 0) - (o.isToken ? 1 : 0);
      return cands.slice().sort((a, b) => score(b) - score(a))[0] || null;
    },
    chooseLifeGiftOpp(g, opps) { return opps.slice().sort((a, b) => b.game.you.life - a.game.you.life)[0] || null; },
    /** T326 "Redistribute any number of players' life totals" (Reverse the Sands): rows [{ me, life, up, down }] → the new life of
     *  each row (the same order). The AI trades its own total for the highest one an opponent has, when that is higher. */
    chooseRedistribute(g, rows) {
      const out = rows.map(r => r.life), i = rows.findIndex(r => r.me), me = rows[i];
      if (!me || !me.up) return out;
      let j = -1; rows.forEach((r, k) => { if (!r.me && r.down && r.life > me.life && (j < 0 || r.life > rows[j].life)) j = k; });
      if (j >= 0) { out[i] = rows[j].life; out[j] = me.life; }
      return out;
    },
    /** Gift (702.174a): which opponent gets it — the one with the least life (the least able to turn it against us). */
    /** "Choose an opponent. You and that player each draw three cards." (Intellectual Offering): what that player gets helps them,
     *  so the one with the least life (the least able to turn it against us). */
    // "As this enters, choose a player" whose damage it is (Stuffy Doll): the opponent with the least life
    chooseDamagedPlayer(g, seats, obj, c) {
      const opps = seats.filter(s => s !== g), crs = s => s.game.bf.filter(o => s.game.isCreature(o)).length;
      // P48c: a choice that counts the chosen player's creatures (read/choose.js c.prefer: Canker Abomination's -1/-1 counters): fewest / most, then lowest life
      if (c && c.prefer) { const sg = c.prefer === 'fewest_creatures' ? 1 : -1; return opps.slice().sort((a, b) => sg * (crs(a) - crs(b)) || a.game.you.life - b.game.you.life)[0] || seats[0] || null; }
      return opps.sort((a, b) => a.game.you.life - b.game.you.life)[0] || seats[0] || null; },
    // P25c: target Equipment / Auras to attach ("any number of target Equipment"): the AI moves its own, unattached ones first
    /** T103: "attach any number of Auras and Equipment you control to target permanent or player" (Ardenn): its own creature
     *  that can attack with the most power (a voltron), else its own creature with the most power, else nobody worth it (itself). */
    /** T326 (Enchantment Alteration): which Aura to move: one that hurts my permanent, else a helpful one on another player's. */
    // T326 (Rescuer Sphinx: "As this creature enters, you may return a nonland permanent you control to its owner's hand"): a
    // nontoken permanent of mine with an enters trigger that my lands can cast again (the most expensive); else none is returned
    // T326 (Aether Rift: "return it … unless any player pays 5 life"): an opponent's creature card of mana value 4 or more, with
    // life to spare (more than twice the price plus 5)
    payToStopReturn(g, card, n) {
      return !!card && card.def && card.def.types && card.def.types.has('creature') && (card.def.mv || 0) >= 4 && g.you.life > n * 2 + 5;
    },
    chooseEnterReturn(g, cands, src) {
      const lands = g.bf.filter(o => o.zone === 'battlefield' && o.def.types && o.def.types.has('land')).length;
      const etb = o => !o.isToken && (o.def.triggers || []).some(r => r && r.a && r.a.trigger && r.a.trigger.event === 'etb' && !r.keyword);
      const ok = cands.filter(o => (o.home || g) === g && etb(o) && (o.def.mv || 0) <= lands).sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0));
      return ok[0] || null;
    },
    chooseAuraMove(g, cands) { const bad = o => shutsDown(o.def) || hurtsHost(o.def), mineOn = o => (o.attachedTo.home || g) === g;
      return cands.find(o => bad(o) && mineOn(o)) || cands.find(o => !bad(o) && !mineOn(o)) || cands[0] || null; },
    /** … and where: a hurtful Aura onto another player's strongest, a helpful one onto my strongest (power; a land counts 0). */
    chooseAuraMoveHost(g, aura, cands) { const bad = shutsDown(aura.def) || hurtsHost(aura.def), pw = o => ((o.home || g).isCreature(o) ? (o.home || g).chars(o).power : 0);
      const mine = cands.filter(o => (o.home || g) === g).sort((a, b) => pw(b) - pw(a)), theirs = cands.filter(o => (o.home || g) !== g).sort((a, b) => pw(b) - pw(a));
      return (bad ? theirs[0] || mine[mine.length - 1] : mine[0] || theirs[theirs.length - 1]) || null; },
    chooseAttachHost(g, perms, seats) {
      const mine = perms.filter(o => (o.home || g) === g && g.isCreature(o)).sort((a, b) => (+(!a.tapped && !a.sick) - +(!b.tapped && !b.sick)) || (g.chars(a).power - g.chars(b).power)).reverse();
      return mine[0] || (seats.includes(g) ? g : perms.find(o => (o.home || g) === g) || seats[0] || perms[0] || null);
    },
    /** T326 (Liberated Livestock): an Aura card to put onto its own creature: none that shuts it down, hurts it or goads it. */
    chooseOwnAura(g, cands, host) { return cands.find(o => o.def && !shutsDown(o.def) && !hurtsHost(o.def) && !o.def.goadsHost) || null; },
    chooseWearers(g, cands, n, info) { const c = cands.filter(o => (o.home || g) === g);
      // T103 anyNumber (chosen as it resolves, onto info.host): onto its own creature, every Equipment and every Aura that is
      // not on an opponent's permanent (a Pacifism it controls stays where it is); onto anything else, nothing.
      if (info && info.anyNumber) { const h = info.host; if (!h || h.you || (h.home || g) !== g || !g.isCreature(h)) return []; return c.filter(o => o.def.isEquipment || !o.attachedTo || (o.attachedTo.home || g) === g); } const free = c.filter(o => !o.attachedTo).concat(cands.filter(o => (o.home || g) !== g && o.def.isEquipment), c.filter(o => o.attachedTo));   /* (a330 game 37, Magnetic Theft: an opponent's Equipment before ours already worn) */ return free.slice(0, n === Infinity ? free.length : n); },
    // P25c: players tied for a rule ("the player with the lowest life total … you choose one of them", Loxodon Peacekeeper)
    // gain control of o: keep it if you are among them, else the opponent with the most life
    chooseTiedPlayer(g, seats) { return seats.includes(g) ? g : seats.slice().sort((a, b) => b.game.you.life - a.game.you.life)[0] || null; },
    chooseNamedOpp(g, opps) { return opps.slice().sort((a, b) => (a.game ? a.game.you.life : a.life) - (b.game ? b.game.you.life : b.life))[0] || null; },
    chooseGiftOpp(g, opps) { return opps.slice().sort((a, b) => (a.game ? a.game.you.life : a.life) - (b.game ? b.game.you.life : b.life))[0] || null; },
    // mix203 g42 (Breath of Darigaaz kicked at 3 life: "If this spell was kicked, it deals 4 damage to each creature without flying and each
    // player instead"): the fixed damage to each player or loss of our life an "if this spell was <paid>" branch deals, when that is
    // all of our life (Game#castable asks before a mana kicker; wantsOptional before the other optional costs). `what`: kicked, bargained, …
    kickHurts(g, obj, what) { return kickHurts(g, obj, what); },
    wantsOptional(g, obj, kind, spec, max, card) {
      // tw a29 (Chorus of the Conclave: "you may pay any amount of mana" for that many +1/+1 counters): what is spare after the
      // cheapest other nonland card in hand
      if (kind === 'chorus') { const keep = Math.min(Infinity, ...g.you.hand.filter(o => o !== obj && !o.def.isLand).map(o => o.def.mv || 0)); return Math.max(0, max - (Number.isFinite(keep) ? keep : 0)); }
      const d = obj.def;
      if (kind === 'sticker_kicker') return 0;   // trip3 (Wicker Picker): no sticker sheet in these games, a ticket counter buys nothing
      // Bargain (K7): only with a token of little worth to give (a non-creature token — Treasure, Clue, Food, a Role — or a
      // creature token with power 1 or less); never a card. chooseSacrifice then takes the cheapest (tokens first).
      if ((kind === 'bargain' || kind === 'offspring' || kind === 'kicker') && kickHurts(g, obj, kind === 'bargain' ? 'bargained' : kind === 'kicker' ? 'kicked' : kind)) return 0;
      if (kind === 'bargain') return F.select(g, { bargain: true }, obj).some(o => o !== obj && o.isToken && !o.isCommander && (!g.isCreature(o) || g.chars(o).power <= 1)) ? 1 : 0;
      // T246: an optional blight / collect evidence cost: blight only onto a creature of ours that survives it; evidence when the graveyard holds enough
      // T326: exile a card from the graveyard (Redemptor Dreadnought): when there is one (its line reads it: the pump is the card's power)
      // T326: an optional sacrifice only of something cheap: a token, or a noncreature nonland of mana value 2 or less
      if (kind === 'opt_kw' && spec.act === 'sac') return g.bf.some(o => o !== obj && o.zone === 'battlefield' && (o.home || g) === g && (!spec.type || F.matches(g, { types: [spec.type] }, o, obj)) && (o.isToken || (!g.isCreature(o) && !F.matches(g, { types: ['land'] }, o, obj) && (o.def.mv || 0) <= 2))) ? 1 : 0;
      if (kind === 'opt_kw' && spec.act === 'exile_gy') return g.you.graveyard.some(o => !spec.type || o.def.types.has(spec.type)) ? 1 : 0;
      // T326: a kicker that is not mana: a sacrifice of a token or of a creature of little worth (power 1 or less), a creature tapped
      // (not in combat: our own main phase), a land returned only with plenty of them, life while well above 15
      if (kind === 'kicker' && spec.parts) return spec.parts.every(p => p.kind === 'sacrifice' ? F.select(g, p.what, obj).filter(o => o !== obj && o.zone === 'battlefield' && !o.isCommander && (o.isToken || (g.isCreature(o) ? g.chars(o).power <= 1 : !o.def.isLand && (o.def.mv || 0) <= 2))).length >= p.n
        : p.kind === 'tap' ? true : p.kind === 'return' ? g.bf.filter(o => o.def.isLand).length >= 6 + p.n : p.kind === 'life' ? g.you.life - p.n >= 15 : p.kind === 'discard' ? g.you.hand.filter(o => o !== obj).length >= p.n + 2 : false) ? 1 : 0;
      if (kind === 'opt_kw') return spec.act === 'blight' ? (g.bf.some(o => o.zone === 'battlefield' && g.isCreature(o) && !o.isCommander && g.chars(o).toughness - (o.damage || 0) > spec.n) ? 1 : 0) : 1;
      if (kind === 'splice') {
        if (!card) return 0;
        const v = effects.estimate(g, card.def.statics.flatMap(r => r.a.effects || []), { src: obj, spell: true });
        if (!(v > 0)) return 0;
        return spec.parts.every(p => p.kind === 'return' ? false : p.kind === 'exile_gy' ? g.you.graveyard.filter(o => o !== obj).length >= p.n + 2
          : p.kind === 'opp_life' ? v > 1 : p.kind === 'life' ? g.you.life - p.n >= 15 : p.kind === 'discard' ? g.you.hand.filter(o => o !== obj && o !== card).length >= p.n + 2
          : p.kind === 'sacrifice' ? g.bf.filter(o => o.def.isLand).length - p.n >= 7 : true) ? 1 : 0;
      }
      const partsOk = k => spec.parts.every(p => {
        const n = p.n * k;
        if (p.kind === 'life') return g.you.life - n >= 15;
        if (p.kind === 'sacrifice') return !(p.what.types || []).includes('land') && !(p.what.sub || []).length ? false : g.bf.filter(o => o.def.isLand).length - n >= 7;
        if (p.kind === 'discard') return g.you.hand.filter(o => o !== obj).length >= n + 2;
        return true;
      });
      const effs = d.statics.flatMap(r => r.a.effects || []), ctx = { src: obj, spell: true };
      if (kind === 'buyback') return !d.isPermanent && partsOk(1) ? 1 : 0;
      // A cut "if it targets a tapped creature" (Game#_castable fullCost): paid in full when the opponents' creature most
      // worth removing is not one the cut allows (spare mana: castable plans the full cost or keeps the cut).
      if (kind === 'full_cost') {
        // (T326, Monastery Siege: a spell that may target no opponent unless the full cost is paid)
        if (obj.targetIf && obj.targetIf.players && !g.livingOpps().some(p => obj.targetIf.players(p.game))) return 1;
        // (e3e415, Kaervek's Torch: a spell of another player's on the stack it may not target unless the tax is paid)
        if (obj.targetIf && obj.targetIf.tax && obj.targetIf.stack && g.table && g.table.stack.some(x => x && x.kind === 'spell' && x.obj && x.obj !== obj && x.g !== g && !obj.targetIf.stack(x))) return 1;
        const fits = obj.targetIf && obj.targetIf.fits; if (!fits) return 0;
        const cs = g.foreignBf().filter(o => g.isCreature(o));
        const best = cs.reduce((b, o) => (!b || threat(g, o) > threat(g, b) ? o : b), null);
        return best && !fits(best) ? 1 : 0;
      }
      // Offspring / squad (K7c): copies of a legendary creature die to the legend rule — never then. Offspring: paid when the
      // spare mana allows it (castable checks). Squad: as many copies as the spare mana pays, at most 3 (2 with other spells
      // in hand), its other parts as above.
      if (kind === 'offspring') return !d.isLegendary && partsOk(1) ? 1 : 0;
      if (kind === 'squad') {
        if (d.isLegendary) return 0;
        let k = Math.min(max, 3);
        if (k > 2 && g.you.hand.some(o => o !== obj && !o.def.isLand)) k = 2;
        while (k > 0 && !partsOk(k)) k--;
        return k;
      }
      if (kind === 'entwine') {
        const m = effs.find(e => e.op === 'modal' && e.modes && e.modes.options);
        if (!m || !partsOk(1)) return 0;
        // a mode aimed at a target (any controller) is aimed at an opponent's: not harmful to us whatever estimate says
        const aimed = o => o.length && o.every(e => e.target && e.target.n_targets && e.target.object && !e.target.object.controller && /\btarget\b/i.test(String(e.text || 'target')));
        const vs = m.modes.options.map(o => { const v = effects.estimate(g, o, ctx); return v <= 0 && aimed(o) ? 0.5 : v; });
        return vs.every(v => v >= 0) && vs.reduce((a, b) => a + b, 0) > 0 ? 1 : 0;
      }
      // Escalate (702.120a): one more mode for each payment, as many as there are modes worth having (estimate > 0, or a mode
      // aimed at a target that is there) beyond the first, its parts other than mana as above.
      if (kind === 'escalate') {
        const m = effs.find(e => e.op === 'modal' && e.modes && e.modes.options);
        if (!m) return 0;
        const aimed = o => o.length && o.some(e => e.target && e.target.n_targets) && (!g.targetsAvailable || g.targetsAvailable(o, obj));
        const good = m.modes.options.filter(o => effects.estimate(g, o, ctx) > 0 || aimed(o)).length;
        let k = Math.min(max, Math.max(0, good - 1));
        while (k > 0 && !partsOk(k)) k--;
        return k;
      }
      if (kind === 'replicate') {
        if (effs.some(e => e.op === 'counter_spell') || (!d.isPermanent && effects.estimate(g, effs, ctx) < 0)) return 0;
        let k = Math.min(max, 3);
        if (k > 2 && g.you.hand.some(o => o !== obj && !o.def.isLand)) k = 2;
        // tw a210 game 10 (Shattering Spree replicated twice with one artifact on the table: both copies aimed at the Twitching Doll the
        // original destroyed, and fizzled): a copy of a spell that destroys, exiles or bounces its target is paid for only when it has a
        // target of its own (a damage copy may stack on one creature)
        if (!d.isPermanent && effs.length && effs.every(e => REMOVAL_OPS.has(e.op)) && g.wordTargetsOk) while (k > 0 && !g.wordTargetsOk(d.text || '', obj, { times: k + 1, foeOnly: true })) k--;
        while (k > 0 && !partsOk(k)) k--;
        return k;
      }
      return 0;
    },
    /** Awaken's land: one that is not already a creature, a basic first; untapped in the first main phase (haste: it can attack now). */
    /** K4: earthbend's target land (701.66a): one already earthbent first (it grows), else a tapped one, else a basic. */
    chooseEarthbendLand(g, cands) {
      const basic = o => (o.def.supertypes && o.def.supertypes.has('basic') ? 1 : 0);
      return cands.slice().sort((a, b) => (b.earthbent ? 1 : 0) - (a.earthbent ? 1 : 0) || (b.tapped ? 1 : 0) - (a.tapped ? 1 : 0) || basic(b) - basic(a))[0] || null;
    },
    chooseAwakenLand(g, cands) {
      const basic = o => (o.def.supertypes.has('basic') ? 2 : 0) + (o.def.activated.length ? 0 : 1);
      const ready = o => (g.phase === 'main1' && !o.tapped ? 1 : 0);
      return cands.slice().sort((a, b) => (g.isCreature(a) ? 1 : 0) - (g.isCreature(b) ? 1 : 0) || ready(b) - ready(a) || basic(b) - basic(a))[0] || null;
    },
    /**
     * Which modes (effects.pickModes sets e.modes: legal, min, max, repeat, against; read/modal.js e.rd). The modes worth
     * most by effects.estimate, at least `min` and at most `max`; a mode that may be chosen more than once (repeat) is
     * taken again while it is the best. Chosen for an opponent's spell ("An opponent chooses one", `against`): the mode
     * worth least to its controller. "Up to" / "any number": only modes worth something (none is legal).
     */
    chooseModes(g, e, ctx) {
      const rd = e.rd || {}, M = e.modes || {};
      // Spree: the modes were chosen, and paid for, as the spell was cast.
      if ((rd.cost === 'spree' || rd.cost === 'tiered') && ctx && ctx.src && ctx.src.spreePicks) return ctx.src.spreePicks;
      let legal = M.legal || (M.options || []).map((_, i) => i);
      // tw a39 game 7 (Boros Charm's "4 damage to target player or planeswalker" chosen at the one opponent left, under Glacial Chasm's
      // "Prevent all damage that would be dealt to you"): a mode that only damages a player, with every opponent shielded from damage
      // and no planeswalker of theirs to hit, is left when there is another
      if (g.table && legal.length > 1) {
        const shielded = p => !!p.game.you.protected || p.game.bf.some(o => /prevent all damage that would be dealt to you\./i.test(o.def.text || ''));
        const opps = g.livingOpps(), walkers = opps.some(p => p.game.bf.some(o => o.def.isPlaneswalker));
        const faceOnly = i => { const os = [].concat((M.options || [])[i]).filter(Boolean); return os.length > 0 && os.every(x => x.op === 'damage' && /\btarget (?:player|opponent)(?: or planeswalker)?\b/i.test(String(x.text || '')) && !/\b(?:creature|any target)\b/i.test(String(x.text || ''))); };
        if (opps.length && opps.every(shielded) && !walkers) { const kept = legal.filter(i => !faceOnly(i)); if (kept.length) legal = kept; }
      }
      // (u mix490 g15: Endling's "+1/-1 or -1/+1" taken +1/-1 at toughness 1): a mode that only pumps the source itself into toughness
      // at or under its damage is left when there is another
      { const src = ctx && ctx.src;
        if (src && src.zone === 'battlefield' && legal.length > 1 && g.isCreature && (src.home || g).isCreature(src)) { const h = src.home || g, left = h.chars(src).toughness - (src.damage || 0);
          const dies = i => { const os = [].concat((M.options || [])[i]).filter(Boolean); return os.length > 0 && os.every(x => x.op === 'pump' && !x.target && x.pump && Number.isFinite(+x.pump.t)) && left + os.reduce((k, x) => k + +x.pump.t, 0) <= 0; };
          const kept = legal.filter(i => !dies(i)); if (kept.length && kept.length < legal.length) legal = kept; } }
      // tw a29 game 30 (Plunge into Darkness): a mode that opens with a payment of life the AI would make 0 of is left when there is
      // another (choose one) (only that: a quantity the probe cannot see yet reads 0, Cemetery Desecrator's -X/-X)
      if ((M.choose || 1) === 1 && legal.length > 1 && g.table) { let lv = legal; try { lv = legal.filter(i => { const os = [].concat((M.options || [])[i]); return !(payAnyLife(os[0]) && deadNow(g, os, ctx)); }); } catch (_) { lv = legal; } if (lv.length && lv.length < legal.length) legal = lv; }
      // r16 games 84 / 92 (Mob Rule's "Gain control of all creatures with power 4 or greater" with none of an opponent's that big;
      // Inscription of Abundance's life gain with no creature anywhere): a mode that does nothing now (deadNow) is left when another
      // does something (choose one)
      if ((M.choose || 1) === 1 && legal.length > 1 && g.table) { let lv = legal; try { lv = legal.filter(i => { const xs = [].concat((M.options || [])[i]).filter(Boolean); return xs.every(x => x.op === 'add_mana') /* a mana mode is deadMana's to weigh (Jeska's Will, twin-a3) */ || !(xs[0].op === 'gain_control' || xs[0].op === 'gain_life' || (xs[0].op === 'untap' && xs.length === 1)) /* only those kinds (a313 g50, Rude Awakening: an untap of our lands that buys nothing, deadStep): Cemetery Desecrator's "-X/-X" reads as dead before X, its exiled card's mana value, is known */ || !deadNow(g, xs, ctx); }); } catch (_) { lv = legal; } if (lv.length && lv.length < legal.length) legal = lv; }
      // r6 game 54 (Thorin's Last Stand cast for its "Destroy target artifact or enchantment" mode, then "Creatures you control get
      // +2/+1 until end of turn" chosen as it resolved, at 8 life with no attack after it): a team pump no attack will use is left
      // when there is another mode (choose one)
      if ((M.choose || 1) === 1 && legal.length > 1 && g.table) { let lv = legal; try { lv = legal.filter(i => { const os = [].concat((M.options || [])[i]).filter(Boolean); return !(os.length && os.every(x => teamPumpIdle(g, x))); }); } catch (_) { lv = legal; } if (lv.length && lv.length < legal.length) legal = lv; }
      // house mix65 game 41 (Test of Priorities at sorcery speed: "Exile target creature you control. Return that card … at the beginning
      // of the next end step" taken on a commander with no enters-trigger over "Surveil 2, then draw a card"): a mode that blinks a
      // creature of ours is left, when there is another, while none it could take has an enters-trigger to re-use and nothing on the
      // stack is aimed at one of ours (a blink that saves it)
      if ((M.choose || 1) === 1 && legal.length > 1) {
        const blinkMode = i => { const os = [].concat((M.options || [])[i]).filter(Boolean), x = os[0], y = os[1]; return !!(x && x.op === 'exile' && x.target && x.target.object && x.target.object.controller === 'you' && !x.target.object.all && y && y.zone_from === 'exile' && y.zone_to === 'battlefield'); };
        const worth = i => { const f = [].concat((M.options || [])[i])[0].target.object; return g.bf.some(o => o.blinkKey !== g.turnKey && etbValue(g, o) > 0 && (() => { try { return F.matches(g, f, o, ctx && ctx.src); } catch (_) { return false; } })()); };
        const aimedAtOurs = !!(g.table && g.table.stack && g.table.stack.some(it => it && it.g !== g && it.ctx && it.ctx.picked && [...it.ctx.picked.values()].some(v => [].concat(v || []).some(o => o && o.def && (o.home || null) === g))));
        if (!aimedAtOurs) { const kept = legal.filter(i => !blinkMode(i) || worth(i)); if (kept.length) legal = kept; }
      }
      // house60 game 50 (Rankle's Prank cast at 3 life, "Each player loses 4 life" taken with the other two): a mode whose fixed life
      // loss to us is all of our life is left when there is another
      if (!M.against && legal.length > 1 && !lossMoot(g)) {
        const selfLoss = i => [].concat((M.options || [])[i]).filter(Boolean).reduce((k, x) => k + (x.op === 'lose_life' && !x.condition && x.n && x.n.kind === 'fixed' && (!x.target || x.target.who === 'you' || x.target.who === 'each_player') ? +x.n.value || 0 : 0), 0);
        const kept = legal.filter(i => !(selfLoss(i) > 0 && selfLoss(i) >= g.you.life)); if (kept.length) legal = kept;
      }
      // T323: "tap or untap target …" chosen as it resolves (Elder Druid): by the target's state (chooseTapOrUntap), never
      // untapping an untapped permanent
      { const ops = (M.options || []).map(o => [].concat(o).map(x => x && x.op).join());
        if (ops.length === 2 && ops.includes('tap') && ops.includes('untap') && ctx && ctx.picked) {
          const tgt = (M.options || []).flatMap(o => [].concat(o)).map(x => ctx.picked.get(x)).find(v => v && v.length);
          if (tgt && tgt[0] && tgt[0].def) { const i = ops.indexOf(this.chooseTapOrUntap(g, tgt[0], ctx)); if (i >= 0 && legal.includes(i)) return [i]; } } }
      // T326: "tap all untapped <X> or untap all tapped <X>" (Faces of the Past): the one that does more for us: tapping theirs
      // and not ours, untapping ours and not theirs (each creature the option's filter covers, as it resolves)
      { const os = M.options || [], one = o => [].concat(o).length === 1 ? [].concat(o)[0] : null;
        const ti = os.findIndex(o => one(o) && one(o).op === 'tap'), ui = os.findIndex(o => one(o) && one(o).op === 'untap');
        if (os.length === 2 && ti >= 0 && ui >= 0 && [ti, ui].every(i => one(os[i]).target && one(os[i]).target.object && one(os[i]).target.object.all)) {
          const games = g.table ? g.table.games.filter(h => !h.eliminated) : [g], ref = ctx && ctx.evt && ctx.evt.obj;
          const hit = i => { const f = Object.assign({}, one(os[i]).target.object, { controller: null, all: null }); try { return games.flatMap(h => h.bf.filter(o => F.matches(h, f, o, ctx && ctx.src, ref))); } catch (_) { return []; } };
          const val = (i, tap) => hit(i).filter(o => !!o.tapped !== tap).reduce((k, o) => k + ((o.home || g) === g ? (tap ? -1 : 1) : (tap ? 1 : -1)), 0);
          const vt = val(ti, true), vu = val(ui, false);
          if ((vt > 0 || vu > 0) && legal.includes(vt >= vu ? ti : ui)) return [vt >= vu ? ti : ui];
        } }
      // T326: "put a charge counter on it or remove one from it" (Immard, the Stormcleaver; Jinxed Choker): remove one when there
      // is one and removing does something ("When you remove a counter this way, choose one") or the counters hurt us ("deals
      // damage to you equal to the number of charge counters on it"); else put one
      { const os = M.options || [], src = ctx && ctx.src, f = o => [].concat(o)[0];
        const pi = os.findIndex(o => f(o) && f(o).op === 'put_counter' && [].concat(o).length === 1), ri = os.findIndex(o => f(o) && f(o).op === 'remove_counter');
        const selfT = x => !!(x && x.target && x.target.object && x.target.object.or_self);
        if (os.length === 2 && pi >= 0 && ri >= 0 && src && f(os[ri]).counter_kind && f(os[pi]).counter_kind === f(os[ri]).counter_kind && selfT(f(os[ri])) && selfT(f(os[pi]))) {
          const k = String(f(os[ri]).counter_kind).toLowerCase(), have = ((src.counters || {})[k] || 0) > 0;
          const hurts = new RegExp('deals damage to you equal to the number of ' + k + ' counters').test(String(src.def.text || '').toLowerCase());
          const pays = [].concat(os[ri]).length > 1;
          const want = have && (hurts || pays) ? ri : pi;
          if (legal.includes(want)) return [want];
        } }
      // Transmutation Font: its tutor needs tokens with different names: make one it does not have yet.
      if (rd.diffNames && rd.form === 'choice') {
        const have = new Set(g.bf.filter(o => o.isToken).map(o => o.def.name.toLowerCase()));
        const i = M.options.findIndex(opt => opt.some(x => x.op === 'create_token' && x.token && !have.has(String(x.token.name || '').toLowerCase())));
        if (i >= 0) return [i];
      }
      // A Treasure is mana and fixing; a Food is 3 life for {2}: between otherwise equal modes take the Treasure,
      // unless the deck is one that eats (a permanent out that cares about Food).
      const foodDeck = g.bf.some(o => /\bfood\b/i.test(o.def.text || '') && !/create a food token\.?$/i.test((o.def.text || '').trim()) && o.def.name !== (ctx && ctx.src && ctx.src.def.name));
      const tie = o => { const t = o.length === 1 && o[0].op === 'create_token' && o[0].token ? String(o[0].token.name || '') : ''; return /^treasure$/i.test(t) ? (foodDeck ? 0 : 0.5) : /^food$/i.test(t) && foodDeck ? 0.5 : 0; };
      const sign = M.against ? -1 : 1;
      // T120: a mode that destroys / exiles / bounces ONE target permanent is worth it when an opponent has one it can take
      // (estimate scores targeted removal 0, so "choose one or more" (Casualties of War) took a single mode and left the rest)
      const hits = o => !M.against && removalHits(g, o, ctx && ctx.src);   // (worth 2: Collective Effort's "destroy target enchantment" on Rhystic Study over counters on two creatures)
      const lostFight = o => { const xs = [].concat(o); return !M.against && xs.length === 1 && xs[0] && xs[0].op === 'fight' && !fightKills(g, xs[0], ctx && ctx.src && ctx.src.def); };   // (house C53: a fight that kills nothing is no mode to add)
      // A mode that sweeps (modalTolls): worth what it costs the opponents against what it costs us, not estimate()'s flat -50.
      const src = ctx && ctx.src && ctx.src.def && !ctx.src.def.isPermanent ? ctx.src.def : null;
      const toll = o => { if (!src || !ex('sweepmode') || !g.table) return null; const t = sweepToll(g, src, [].concat(o)); return t ? (M.against ? (t.theirs - 2 * t.mine) / 2 : modeWorth(g, t)) : null; };
      // house C34 (Rankle with Tergrid on its side took only the draw mode): "each player / each opponent discards / sacrifices" is
      // worth more with a permanent of ours that profits when an opponent sacrifices or discards (Tergrid takes the card)
      const profits = kind => g.bf.some(x => (x.def.triggers || []).some(r => { const t = r.a && r.a.trigger; if (!t || (t.subject || {}).controller !== 'opp') return false;
        return t.event === kind || (kind === 'discard' && t.event === 'sacrifice' && /\bor discards\b/i.test(r.a.text || '')); }));
      const feeds = o => { if (M.against || !g.table) return 0; let v = 0; for (const x of [].concat(o)) { const w = x && x.target && x.target.who; if (!x || (w !== 'each_player' && w !== 'each_opponent')) continue;
        if (x.op === 'sacrifice_forced' && profits('sacrifice')) v += 2 * g.livingOpps().filter(p => p.game.bf.some(c => p.game.isCreature(c))).length;
        if (x.op === 'discard' && profits('discard')) v += 1.5 * g.livingOpps().filter(p => p.game.you.hand.length).length; } return v; };
      // tw a23 (Spellweaver Volute's copy of Temur Charm countered its own Farseek): a counter mode with no opponent's spell on the stack
      const deadCounter = o => !M.against && [].concat(o).some(x => x && x.op === 'counter_spell') && !(g.table && g.table.stack.some(it => it.kind === 'spell' && it.g !== g && it.obj && it.obj.zone === 'stack'));
      // (u mix287 g7: Golgari Charm's "Destroy target enchantment" chosen with the only opponent's enchantment hexproof (Nine Lives)
      // and one of ours the only legal target: no target, a dead card): only an opponent's permanent it may target counts
      // house81 game 76 (Ertai Resurrected's "Destroy another target creature or planeswalker. Its controller draws a card." chosen,
      // of "choose up to one", with no creature or planeswalker of an opponent's left): a mode that opens with removal of one target
      // permanent any player controls, when no opponent's permanent fits it, would take one of ours
      // (mix384 g1, Will of the Mardu with both modes free: "deals damage to target creature" taken onto our own creature with no
      // opponent's creature left: damage to one target permanent counts as removal here)
      const deadRemoval = o => { const x = [].concat(o)[0]; if (M.against || !x || !(REMOVAL_OPS.has(x.op) || (x.op === 'damage' && x.target && x.target.object && (x.target.object.types || []).length && !/\b(?:player|opponent|any target)\b/i.test(String(x.text || '')))) || !x.target || !x.target.n_targets || x.target.up_to || !x.target.object || x.target.object.controller || x.target.object.all || x.target.object.zone || (x.zone_from && x.zone_from !== 'battlefield') || !g.foreignBf) return false;
        // (v, mix412 g23: Spectacular Tactics' "Destroy target creature with power 4 or greater" chosen with only an indestructible Hyperion,
        // Supreme Hero of theirs to take): a destroy finds nothing in an indestructible permanent
        const f = Object.assign({}, x.target.object, { controller: null }); return !g.foreignBf().some(p => { try { return p.zone === 'battlefield' && !(x.op === 'destroy' && (p.home || g).hasKw(p, 'indestructible')) && F.matches(p.home || g, f, p, ctx && ctx.src) && effects.legalTarget(g, p, { src: ctx && ctx.src }); } catch (_) { return true; } }); };
      // tw a210 game 16 (Jeska's Will: "Add {R} for each card in target opponent's hand" chosen over "Exile the top three cards of your
      // library. You may play them this turn", with only Stroke of Genius, a blue spell, in hand: seven red mana spent on nothing): a mode
      // that only adds mana is worth nothing when there is another and no card in hand (nor the commander) it would let us cast now
      const deadMana = o => { const xs = [].concat(o).filter(Boolean); if (M.against || !g.table || !xs.length || !xs.every(x => x.op === 'add_mana') || M.options.length < 2 || (M.max != null ? M.max : (M.choose || 1)) >= 2) return false;   // (both may be chosen: the mana is extra, not instead)
        let made = 0; for (const x of xs) { let n = null; try { n = x.n ? F.quantity(g, x.n, ctx || {}, null) : 1; } catch (_) { n = null; }
          // (a target opponent's zone, no target chosen yet as the mode is: the fullest opponent's)
          const of = x.n && x.n.of; if (!n && of && of.controller === 'opp' && /^(?:hand|graveyard|library)$/.test(String(of.zone || ''))) n = Math.max(0, ...g.livingOpps().map(p => ((p.game && p.game.you[of.zone]) || []).length));
          if (n == null || !Number.isFinite(+n)) return false; made += +n; }
        if (made <= 0) return true;
        const cols = new Set(xs.map(x => String(x.mana || '')).join('').replace(/[^WUBRGC]/g, '').split('').filter(Boolean)), avail = g.available();
        const off = c => ((c.def.cost && c.def.cost.pips) || []).filter(pp => ![...cols].some(ch => String(pp).includes(ch))).length;
        const mvOf = c => (c.def.mv || 0) + (c.isCommander ? 2 * (g.you.commanderCasts || 0) : 0);
        const reach = c => c && c.def && !c.def.isLand && c !== (ctx && ctx.src) && mvOf(c) <= avail + made && (!cols.size || off(c) <= avail);
        return !(g.you.hand.some(c => reach(c) && priority(g, c) > 0) || (g.commander && g.commander.zone === 'command' && reach(g.commander))); };
      // tw a210 game 17 (Pharika's Libation: "Target opponent sacrifices a creature of their choice" chosen over "… an enchantment", with no
      // opponent controlling a creature): a mode that only makes an opponent sacrifice a kind of permanent none of them controls
      // (a3614 game 56: Angrath's Rampage's "Target player sacrifices an artifact of their choice" chosen on turn 2 with no artifact
      // anywhere and a Soul Warden to take: the data kept no object on "target player"; its words name it, read/sacrifice_forced.js)
      const sacObj = x => { if (x.target.object && (x.target.object.types || []).length) return x.target.object; if (x.target.who !== 'target_player') return null;
        let rf = null; try { rf = (require('./read/sacrifice_forced').read(x, { text: x.text || '' }, ctx && ctx.src && ctx.src.def) || {}).f; } catch (_) { rf = null; } return rf && (rf.types || []).length ? rf : null; };
      const deadSac = o => { const xs = [].concat(o).filter(Boolean); if (M.against || !g.table || !xs.length || !xs.every(x => x.op === 'sacrifice_forced' && x.target && /^(?:target_opponent|each_opponent|target_player)$/.test(String(x.target.who || '')) && sacObj(x))) return false;
        return xs.every(x => { const f = Object.assign({}, sacObj(x), { controller: null, text: null });
          return !g.livingOpps().some(p => p.game && p.game.bf.some(c => { if (c.zone !== 'battlefield' || c.phasedOut) return false; try { return F.matches(p.game, f, c, ctx && ctx.src) !== false; } catch (_) { return false; } })); }); };
      // (u mix272 g8 and five more: Sheoldred's Edict's "Each opponent sacrifices a nontoken creature of their choice" chosen with each
      // opponent holding only creature tokens): an edict mode is worth one for each opponent with a permanent it makes them sacrifice
      const edictHits = o => { const xs = [].concat(o).filter(Boolean); if (M.against || !g.table || !xs.length || !xs.every(x => x.op === 'sacrifice_forced' && x.target && (x.target.who === 'each_opponent' || x.target.who === 'target_opponent' || x.target.who === 'target_player') && sacObj(x) && (!x.n || x.n.kind === 'fixed'))) return 0;
        // (a311 game 53, Riveteers Charm: "… sacrifices a creature or planeswalker they control with the greatest mana value among creatures
        // and planeswalkers they control": the words are the choice, not a filter, read as one they were a gap; with any of that kind it hits)
        const t0 = sacObj(xs[0]).text, choice = /(?:^|\bwith )the (?:greatest|highest|least|lowest) (?:mana value|power|toughness)\b/i.test(String(t0 || ''));   // (a359 g8, Gix's Command: the data's words begin at "the greatest power")
        const f = Object.assign({}, sacObj(xs[0]), { controller: null }, choice ? { text: null } : {}); return g.livingOpps().filter(p => p.game.bf.some(c => { try { return c.zone === 'battlefield' && !c.phasedOut && F.matches(p.game, f, c, ctx && ctx.src); } catch (_) { return true; } })).length; };
      // (r1 replay of a307 game 75: Cathartic Pyre's "Discard up to two cards, then draw that many cards" chosen on turn 2 with a hand of
      // lands and spells it would keep: nothing discarded, nothing drawn): a loot of "up to" cards with no card it would give up
      const deadLoot = o => { const xs = [].concat(o).filter(Boolean); if (M.against || xs.length !== 2 || xs[0].op !== 'discard' || !(xs[0].target && xs[0].target.up_to && xs[0].target.who === 'you') || xs[1].op !== 'draw' || !/^that many/i.test(String((xs[1].n || {}).formula || ''))) return false;
        let pk = null; try { pk = this.chooseDiscardUpTo ? this.chooseDiscardUpTo(g, +(xs[0].n || {}).value || 1, { src: ctx && ctx.src, only: c => c !== (ctx && ctx.src) }) : null; } catch (_) { pk = null; } return !!pk && !pk.length; };
      // (u mix384 g14: Federation Probe's "Target creature gets +1/+1 until end of turn" chosen over "Surveil 1" on turn 1, the Probe
      // itself its only creature, summoning sick): a pump until end of turn in a main phase of our own, with no creature of ours that
      // can still attack this turn, helps nothing
      const idlePump = o => { const xs = [].concat(o).filter(Boolean); if (M.against || !g.table || g.table.active !== g || !/^main[12]$/.test(String(g.phase || '')) || !xs.length) return false;
        if (!xs.every(x => x.op === 'pump' && x.target && x.target.n_targets && x.target.object && (x.target.object.types || []).includes('creature') && !x.target.object.all && x.pump && +x.pump.p >= 0 && +x.pump.t >= 0)) return false;
        return g.phase === 'main2' || !g.bf.some(c => (c.home || g) === g && c.zone === 'battlefield' && !c.phasedOut && g.isCreature(c) && canAttack(g, c)); };
      // (u mix372 g17: Venser, Corpse Puppet's "If you don't control a creature named The Hollow Sentinel, create The Hollow Sentinel …"
      // chosen three times with the Sentinel in play, over flying and lifelink for it): a mode that is only a branch whose condition is
      // false now does nothing
      const falseBranch = o => { const xs = [].concat(o).filter(Boolean); if (M.against || xs.length !== 1 || xs[0].op !== 'branch' || !xs[0].condition || xs[0].else) return false; try { return F.condition(g, xs[0].condition, ctx) === false; } catch (_) { return false; } };
      // tw a318 game 42 (Hullbreaker Horror's "Return target spell you don't control to its owner's hand" chosen as our own Pact of
      // Negation was cast at Hour of Revelation, the only spell: Hour back in its caster's hand, the Pact fizzled, over bouncing a
      // creature of theirs): a mode aimed at a spell is worth nothing when each opponent's spell on the stack is one our own
      // counterspell already takes
      const takenSpell = o => { const x = [].concat(o)[0]; if (M.against || !g.table || !x || !x.target || !x.target.object || !(x.target.object.types || []).includes('spell')) return false;
        const ours = g.table.stack.filter(it => it && it.kind === 'spell' && it.g === g && it.obj && it.obj.zone === 'stack' && counterEffect(it.obj.def) && it.ctx && it.ctx.picked);
        const taken = t => ours.some(it => [...it.ctx.picked.values()].some(v => [].concat(v || []).some(x => x && (x === t || x === t.obj || x.obj === t.obj))));   // (a spell's target is its stack item)
        const theirs = g.table.stack.filter(it => it && it.kind === 'spell' && it.g !== g && it.obj && it.obj.zone === 'stack');
        return theirs.length > 0 && theirs.every(taken); };
      const opts = M.options.map((o, i) => { const t = toll(o); return { i, v: lostFight(o) || deadCounter(o) || takenSpell(o) || deadRemoval(o) || deadMana(o) || deadSac(o) || deadLoot(o) || idlePump(o) || falseBranch(o) ? -1 : t != null ? sign * t : sign * (effects.estimate(g, o, ctx) + tie(o)) + (hits(o) ? 2 : 0) + feeds(o) + edictHits(o) }; }).filter(o => legal.includes(o.i)).sort((a, b) => b.v - a.v || a.i - b.i);
      const max = M.max != null ? M.max : Math.max(1, M.choose || 1), min = M.min != null ? Math.min(M.min, max) : max;
      const picks = [];
      // a308 game 87 (Riveteers Confluence: "You may put a land card from your hand or graveyard onto the battlefield tapped" chosen three
      // times with no land card in either): a mode that puts a card of ours from a zone onto the battlefield is chosen no more times
      // than there are such cards; the rest go to the next best mode
      // (r2 replay of a308 game 84: Unite the Coalition, "Exile target player's graveyard" chosen five times): a mode that exiles a target
      // player's whole graveyard is chosen once per opponent with a card in it
      const capOf = o => { const xs = [].concat(M.options[o.i] || []).filter(Boolean);
        if (xs.length === 1 && xs[0].op === 'exile' && xs[0].target && /^target_(?:player|opponent)$/.test(String(xs[0].target.who || '')) && xs[0].target.object && xs[0].target.object.all && xs[0].target.object.zone === 'graveyard')
          return g.table ? g.livingOpps().filter(p => p.game && p.game.you.graveyard.length).length : 1;
        if (xs.length !== 1 || xs[0].op !== 'reanimate' || !xs[0].target || xs[0].target.who !== 'you') return Infinity;
        const t = String(xs[0].text || '').toLowerCase(), m = /\bfrom your (hand or graveyard|graveyard or hand|hand|graveyard)\b/.exec(t); if (!m) return Infinity;
        const f = Object.assign({}, xs[0].target.object || {}, { controller: null, zone: null });
        const zs = m[1].split(' or '), fits = c => { try { return F.matches(g, f, c, ctx && ctx.src) !== false; } catch (_) { return true; } };
        return zs.reduce((k, z) => k + (g.you[z] || []).filter(c => c !== (ctx && ctx.src) && fits(c)).length, 0); };
      // (mix207 g17 / g43 / g46, Fiery Confluence's "destroy target artifact" chosen three times with one artifact to take): a repeated
 // removal mode is chosen no more often than there are opponents' permanents it could take
        const capR = o => { const x = [].concat(M.options[o.i] || [])[0]; if (!x || !REMOVAL_OPS.has(x.op) || !x.target || !x.target.n_targets || x.target.up_to || !x.target.object || x.target.object.all || x.target.object.zone) return Infinity;
          const f = Object.assign({}, x.target.object, { controller: null }); return g.foreignBf().filter(p => { try { return p.zone === 'battlefield' && F.matches(p.home || g, f, p, ctx && ctx.src); } catch (_) { return false; } }).length; };
      if (M.repeat) { const used = new Map(), take = o => { picks.push(o); used.set(o, (used.get(o) || 0) + 1); };
        for (const o of opts) { const cap = Math.min(capOf(o), capR(o)); while (picks.length < max && (used.get(o) || 0) < cap && o.v > 0) take(o); }
        for (const o of opts) { const cap = Math.min(capOf(o), capR(o)); while (picks.length < min && (used.get(o) || 0) < cap) take(o); }   // (the required rest: the next best mode not yet used up)
        while (picks.length < min && opts[0]) take(opts[0]); }
      else {
        // house C13 / C36 / C61 (Black Market Connections at 6 and at 3 life, Caesar's "draw a card and lose 1 life" at 1 life): the
        // life a mode costs its own chooser is counted: a mode that is not required is left when it takes the life total under a
        // floor (8; 12 when the opponents' creatures could deal what is left), and of the required ones a lethal mode comes last
        const lifeOf = o => { let k = 0; for (const x of [].concat(M.options[o.i] || [])) if (x && (x.op === 'lose_life' || x.op === 'pay_life') && (!x.target || x.target.who === 'you' || x.target.who === 'controller')) { const q = x.n && x.n.kind === 'fixed' ? +x.n.value : F.quantity(g, x.n, ctx || {}, 0); if (Number.isFinite(q) && q > 0) k += q; } return k; };
        const facing = g.table && !M.against ? g.foreignBf().filter(c => (c.home || g).isCreature(c)).reduce((s, c) => s + Math.max(0, (c.home || g).chars(c).power || 0), 0) : 0;
        const floor = facing >= g.you.life ? 12 : 8;
        let life = g.you.life;
        for (const o of opts) if (picks.length < max && o.v > 0) { const L = M.against ? 0 : lifeOf(o); if (L > 0 && life - L < floor && picks.length >= min) continue; if (L > 0 && life - L <= 0) continue; picks.push(o); life -= L; }
        for (const o of opts.slice().sort((x, y) => (life - lifeOf(x) <= 0 ? 1 : 0) - (life - lifeOf(y) <= 0 ? 1 : 0))) if (picks.length < min && !picks.includes(o)) { picks.push(o); life -= M.against ? 0 : lifeOf(o); }
        // "you may choose two instead" (Flame of Anor): a second mode costs nothing, so take it unless it hurts
        if (M.free) for (const o of opts) if (picks.length < max && !picks.includes(o) && o.v >= 0) picks.push(o);
      }
      return picks.map(o => o.i);
    },
    /** Satya's copy: keep it for its mana value in energy when that leaves some energy for the rest of the deck. */
    keepTokenForEnergy(g, o, need) { const e = (g.you.pcounters || {}).energy || 0; return e >= need && (e - need >= 2 || o.def.mv >= 4); },
    /**
     * "Choose a creature you control; destroy the rest" (Divine Reckoning): keep the one worth most. An
     * indestructible creature survives anyway, so the choice goes to the best of the others; the commander
     * (back to the command zone for more tax) and engines (abilities) count above raw size.
     */
    /** "Enchant player": a curse on an opponent (the one we attack most for "is attacked", the shortest library for mill), anything else on us. */
    choosePlayerForAura(g, aura) {
      const d = aura.def, t = d.text || '';
      const opps = g.targetableOpps ? g.targetableOpps() : g.livingOpps();     // an Aura spell targets: not an opponent with hexproof
      // "Enchant opponent" (Tenuous Truce: you and that player each draw at their end step; it is sacrificed when either of you
      // attacks the other): the opponent we are least likely to fight, the one whose board threatens us least.
      if (opps.length && /(^|\n)enchant opponent\b/i.test(t)) return opps.slice().sort((a, b) => playerThreat(g, a) - playerThreat(g, b))[0].game;
      if (!opps.length || (!d.subtypes.includes('Curse') && !/enchanted player (loses|mills|is attacked|draws|can'?t)|whenever enchanted player [^.]*, (?:they|that player) (?:lose|mill|sacrifice|discard)/i.test(t))) return g;   // T111: Grievous Wound (not a Curse) harms the enchanted player
      if (/\bmills?\b/i.test(t)) return opps.slice().sort((a, b) => a.library - b.library)[0].game;
      if (/is attacked/i.test(t)) return opps.slice().sort((a, b) => boardPower(a.game) - boardPower(b.game) || a.life - b.life)[0].game;
      return opps.slice().sort((a, b) => playerThreat(g, b) - playerThreat(g, a))[0].game;
    },
    /** Which face-down permanent to turn face up for free: the best real card, a creature first. */
    /**
     * "As this enters, choose a color." Protection: the colour most of the other players' nonland
     * permanents are; anything else (Caged Sun, Heraldic Banner): the colour most of our deck is.
     */
    /**
     * The Ring tempts you: the Ring-bearer is the creature the Ring helps most. It can't be blocked by anything with more
     * power, so a small creature slips past the big blockers, and one with deathtouch kills whatever small thing does block —
     * a Nazgûl rather than a 7/6 that the Ring adds nothing to. Ties go to evasion, to power, and to the bearer we have.
     * First of all, a creature whose own text rewards it for being the Ring-bearer (Sauron, the Necromancer keeps his tokens).
     */
    /** X for a spell being cast, at most `max`: a sweeper sized to the table (0 = do not cast it now); anything else takes all of it. */
    chooseCastX(g, obj, max) { return g.table && xSweeper(obj.def) ? sweepX(g, obj.def, max) : max; },
    chooseRingBearer(g, cands) {
      const help = ex('ringhelp'), theirs = help && g.table ? g.foreignBf().filter(o => (o.home || g).isCreature(o)) : [];
      let best = null, bv = -1e9;
      for (const o of cands) {
        const ch = g.chars(o), p = Math.max(0, ch.power);
        const evade = (ch.keywords.has('flying') || ch.keywords.has('menace') || ch.keywords.has('trample') ? 2 : 0) + (o === g.ringBearer ? 0.5 : 0) + (o.def.isCreature && !o.isToken ? 0.5 : 0);
        const past = theirs.length ? theirs.filter(x => (x.home || g).chars(x).power > p).length / theirs.length : 1;
        const v = !help ? p + evade : 6 * past + (ch.keywords.has('deathtouch') ? 4.5 : 0) + Math.min(p, 4) * 0.5 + evade + (/\bis your ring-bearer\b/i.test(o.def.text || '') ? 100 : 0);
        if (v > bv) { bv = v; best = o; }
      }
      return best;
    },
    /**
     * "Choose a creature type": the type most of our creatures still to come (library, hand) and on the
     * battlefield share, the commander's counting double — usually the deck's tribe.
     */
    chooseCreatureType(g, obj, c) {
      const n = new Map(), not = c && c.not;   // P48: "a creature type other than Wall" (read/choose.js)
      // T326 (Callous Oppressor, c.byOpp: another player's permanent steals creatures not of the type this player chooses): the type
      // that keeps the most of this player's creatures on the battlefield, by value
      if (c && c.byOpp) { const b = new Map(); for (const o of g.bf) if (g.isCreature(o)) for (const s of F.subsOf(g, o)) if (s !== not) b.set(s, (b.get(s) || 0) + 1 + (o.def.mv || 0) / 10); const top = [...b].sort((x, y) => y[1] - x[1])[0]; if (top) return top[0]; }
      // a sweeper of every other type (Kindred Dominance, Raise the Palisade): the type that keeps the most of ours and the fewest of theirs
      if (c && c.spare && g.foreignBf) { for (const o of g.bf) if (g.isCreature(o)) for (const s of F.subsOf(g, o)) if (s !== not) n.set(s, (n.get(s) || 0) + 1 + threat(g, o) / 10); for (const o of g.foreignBf()) if ((o.home || g).isCreature(o)) for (const s of o.def.subLc) if (n.has(s)) n.set(s, n.get(s) - 1); const best = [...n].sort((a, b) => b[1] - a[1])[0]; if (best && best[1] > 0) return best[0]; n.clear(); }
      if (c && c.harm && g.foreignBf) { for (const o of g.foreignBf()) if ((o.home || g).isCreature(o)) for (const s of o.def.subLc) if (s !== not) n.set(s, (n.get(s) || 0) + 1 + threat(g, o) / 10); for (const o of g.bf) if (g.isCreature(o)) for (const s of o.def.subLc) if (n.has(s)) n.set(s, n.get(s) - 1); const best = [...n].sort((a, b) => b[1] - a[1])[0]; if (best && best[1] > 0) return best[0]; n.clear(); }
      // T326 (Peer Pressure): "if you control more creatures of that type than each other player, you gain control of all creatures
      // of that type": a type we lead every other player in, the one that takes the most of theirs
      if (obj && obj.def && /more creatures of that type than each other player/i.test(obj.def.text || '') && g.foreignBf) {
        const cnt = (bf, gg) => { const m = new Map(); for (const o of bf) if (gg(o).isCreature(o)) for (const s of F.subsOf(gg(o), o)) if (s !== not) m.set(s, (m.get(s) || 0) + 1); return m; };
        const mine = cnt(g.bf, () => g), opps = g.table ? g.livingOpps().map(p => cnt(p.game.bf, () => p.game)) : [];
        let pick = null, pv = -1;
        for (const [s, v] of mine) { if (!opps.every(m => (m.get(s) || 0) < v)) continue; const take = opps.reduce((a, m) => a + (m.get(s) || 0), 0) + v / 100; if (take > pv) { pv = take; pick = s; } }
        if (pick) return pick;
      }
      // T120: "returns all creature cards of a type chosen this way from their graveyard" (Patriarch's Bidding): the type most of our graveyard's creature cards share
      if (c && c.gy) { for (const o of g.you.graveyard) if (o.def.isCreature) for (const s of o.def.subLc) if (s !== not) n.set(s, (n.get(s) || 0) + 1 + (o.def.mv || 0) / 100); const best = [...n].sort((a, b) => b[1] - a[1])[0]; if (best) return best[0]; }
      const add = (o, w) => { if (o.def.isCreature) for (const s of o.def.subLc) if (s !== not && (!c || !c.opts || c.opts.includes(s))) n.set(s, (n.get(s) || 0) + w); };
      for (const o of g.you.library) add(o, 1);
      for (const o of g.you.hand) add(o, 1.5);
      for (const o of g.bf) add(o, 1);
      for (const o of g.you.command) add(o, 3);
      // P48c: a choice that counts our creatures of the type now (Banner of Kinship, c.count 'battlefield'): the type with the most of them, if any
      if (c && c.count === 'battlefield') { const b = new Map(); for (const o of g.bf) if (g.isCreature(o)) for (const s of F.subsOf(g, o)) if (s !== not && (!c.opts || c.opts.includes(s))) b.set(s, (b.get(s) || 0) + 1 + (n.get(s) || 0) / 1000); const top = [...b].sort((x, y) => y[1] - x[1])[0]; if (top) return top[0]; }
      let best = g.chosenType !== not ? g.chosenType : null, bv = best ? (n.get(best) || 0) : -1;
      for (const [s, v] of n) if (v > bv) { bv = v; best = s; }
      if (c && c.opts && !c.opts.includes(best)) best = null;
      return best || (c && c.opts ? c.opts[0] : not === 'human' ? 'elf' : 'human');
    },
    /**
     * P48: "Choose a card name" (read/choose.js rd: nonland, creature, …). A ban (Pithing Needle, Phyrexian Revoker,
     * Nevermore: the source's printed lock reads the chosen name) names the opponents' best card it would stop: a
     * permanent with an ability the ban stops, a commander, a card seen in their graveyard; never one of our own. Otherwise
     * (Demonic Consultation, Tamiyo) the best card still in our library. Always a name that fits the words.
     */
    chooseCardName(g, src, rd, ctx) {
      const CH = require('./read/choose'), fits = o => o && o.def && !o.isToken && CH.nameFits(rd || {}, o.def);
      const locks = src && src.def ? (require('./read/restriction').rdr(src.def).locks || []) : [];
      const ban = locks.find(l => l.kind === 'no_activate_named' || l.kind === 'no_cast_named');
      // a name chosen against one player (Memoricide: ctx.nameFrom, the searched player): that player's cards
      const opps = ctx && ctx.nameFrom && ctx.nameFrom !== g ? [ctx.nameFrom] : g.table ? g.livingOpps().map(p => p.game) : [];
      const harm = !!(ctx && ctx.nameFrom && ctx.nameFrom !== g) || !!(rd && (rd.against || rd.harm));   // (c5c34c Conjurer's Ban: read/choose.js harm, a name against the others)   // a name for searching an opponent's zones (read/search_library.js): their card
      const mine = new Set(g.bf.concat(g.you.hand, g.you.command).map(o => o.def.name));
      const worth = o => (o.isCommander ? 20 : 0) + (o.def.mv || 0) + threat(g, o);
      // T326 (Cheering Fanatic): a name our own spells gain by (a cost cut): the costliest nonland card in hand, then in the library
      // T326 (Alhammarret): a name only among the cards revealed (ctx.onlyFrom): the most threatening of them
      if (ctx && ctx.onlyFrom) { const c = ctx.onlyFrom.filter(fits); return c.length ? c.slice().sort((a, b) => worth(b) - worth(a))[0].def.name : null; }
      // twin a129 (Demonic Consultation named an opponent's commander and exiled its whole library on turn 1): "reveal cards from the top
      // of your library until you reveal a card with the chosen name": a card in our own library (its order unknown: the best of them)
      // (a597 g23, Spoils of the Vault, "… until you reveal a card with that name", named Zilortha, an opponent's commander: 40 to -51)
      if (!(ctx && ctx.nameFrom && ctx.nameFrom !== g) && /\breveal cards from the top of your library until you reveal a card with (?:the chosen|that) name\b/i.test(String((src && src.def && src.def.text) || ''))) {
        const own = g.you.library.filter(fits), pool = own.some(o => !o.def.isLand) ? own.filter(o => !o.def.isLand) : own;
        if (pool.length) return pool.slice().sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0))[0].def.name; }
      if (rd && rd.help) { const own = g.you.hand.filter(o => fits(o) && !o.def.isLand).concat(g.you.library.filter(o => fits(o) && !o.def.isLand)); if (own.length) return own.slice().sort((a, b) => (g.you.hand.includes(b) - g.you.hand.includes(a)) || ((b.def.mv || 0) - (a.def.mv || 0)))[0].def.name; }
      if (ban || !(ctx && ctx.spell) || opps.length) {
        const seen = [];
        for (const h of opps) for (const o of h.bf.concat(h.you.command, h.you.graveyard, h.you.exile || [])) if (fits(o) && !mine.has(o.def.name)) seen.push(o);
        for (const o of (ctx && ctx.seenHand) || []) if (fits(o) && !mine.has(o.def.name) && !o.def.isLand) seen.push(o);   // T326 (Anointed Peacekeeper): the hand it looked at
        const stops = o => !ban || ban.kind === 'no_cast_named' ? true : (o.def.activated || []).concat(o.def.loyaltyAbilities || []).length > 0 || (!ban.nonmana && (o.def.manaAbilities || []).length > 0);
        const pool = seen.filter(stops);
        if (ban && pool.length) return pool.sort((a, b) => worth(b) - worth(a))[0].def.name;
        if (!ban && ctx && ctx.spell && !harm) { /* fall through to our library */ } else if (seen.length) return seen.sort((a, b) => worth(b) - worth(a))[0].def.name;
      }
      const lib = g.you.library.filter(fits);
      if (lib.length) return lib.slice().sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0))[0].def.name;
      const any = g.you.library.concat(g.you.graveyard, g.you.hand, g.bf).find(fits);
      return any ? any.def.name : null;
    },
    // ── alternative casts and attack choices a live table offers the AI seats (engine2/live/driver.js asks these) ──
    /**
     * Emerge (ex('emerge')): when the reduced cost brings the spell down now (it can't be cast the ordinary way) and the
     * creature sacrificed is worth less than what the spell gains: a token or a small creature, never the commander.
     */
    emergeWanted(g, obj, sac) {
      if (!ex('emerge') || !sac || sac.isCommander || priority(g, obj) <= 0) return false;
      if (handCast(g, obj)) return false;
      const worth = sac.isToken ? 0 : (sac.def.mv || 0) + Math.max(0, g.chars(sac).power || 0) / 2 + (sac.def.triggers.some(r => r.a.trigger && r.a.trigger.event === 'dies') ? -1 : 0);
      return worth < (obj.def.mv || 0) - 2;
    },
    /** c5: offering (702.48, ex('offering')): as emerge, the permanent sacrificed worth less than what the spell gains */
    offeringWanted(g, obj, sac) {
      if (!ex('offering') || !sac || sac.isCommander || priority(g, obj) <= 0 || handCast(g, obj)) return false;
      const worth = sac.isToken ? 0 : (sac.def.mv || 0) + (g.isCreature(sac) ? Math.max(0, g.chars(sac).power || 0) / 2 : 0);
      return worth < (obj.def.mv || 0) - 2;
    },
    /**
     * Warp (ex('warp')): a turn or more early, for a creature whose entering, haste or attack is worth having for a turn
     * (it is exiled at the end step and cast again later from exile).
     */
    warpWanted(g, obj) {
      if (!ex('warp') || priority(g, obj) <= 0 || handCast(g, obj)) return false;
      const d = obj.def;
      const etb = d.triggers.some(r => r.a.trigger && (r.a.trigger.event === 'etb' || r.a.trigger.event === 'attack'));
      return etb || d.keywords.has('haste') || /\bwhen (this creature|~|it) enters\b/i.test(d.text || '');
    },
    /**
     * Exert as it attacks (ex('exert')): when the bonus is worth the missed untap: this attack can be lethal to the player
     * it is aimed at, or nobody at the table has the power to punish an open board next turn.
     */
    exertWanted(g, a, target, attackers) {
      if (!ex('exert')) return false;
      const atk = (attackers || (g.combat && g.combat.attackers) || []).reduce((n, o) => n + Math.max(0, g.chars(o).power), 0);
      if (target && target.life != null && target.life <= atk + 2) return true;
      const theirs = g.table ? Math.max(0, ...g.livingOpps().map(p => boardPower(p.game))) : 0;
      return theirs * 3 < g.you.life;
    },
    /** Venture (ex('venture')): the dungeon and, at each fork, the room worth most on this board. */
    chooseDungeon(g, names, maps) {
      if (!ex('venture')) return 0;
      // a deck that cares about completing one: the shortest; otherwise the most value per room
      const finish = g.bf.concat(g.you.hand, g.you.library).some(o => o.def.rdDungeonPayoff);   // read/venture.js
      const len = n => { let k = 0, i = 0; while (maps[n][i] && maps[n][i].next.length) { i = maps[n][i].next[0]; k++; } return k; };
      const val = n => maps[n].reduce((t, r) => t + Math.max(0, effects.estimate(g, r.effects || [], {})), 0) / maps[n].length;
      let best = 0;
      for (let i = 1; i < names.length; i++) if (finish ? len(names[i]) < len(names[best]) : val(names[i]) > val(names[best])) best = i;
      return best;
    },
    chooseRoom(g, rooms) {
      if (!ex('venture')) return 0;
      let best = 0, bv = -Infinity;
      rooms.forEach((r, i) => { const v = effects.estimate(g, r.effects || [], {}); if (v > bv) { bv = v; best = i; } });
      return best;
    },
    /** "Add N mana of any one color" as it resolves: the colour among `opts` that the cards in hand (and the commander) ask for most. */
    chooseManaColour(g, obj, opts, n) {
      const want = {}; for (const c of opts) want[c] = 0;
      const cards = g.you.hand.concat((g.you.command || []));
      for (const o of cards) { if (o === obj || !o.def || o.def.isLand) continue; for (const p of ((o.def.cost && o.def.cost.pips) || [])) for (const c of p) if (c in want) want[c] += 1 / p.length; }
      let best = null; for (const c of opts) if (c !== 'C' && (best == null || want[c] > want[best])) best = c;
      return best && want[best] > 0 ? best : ([...opts].find(c => g.identity.includes(c)) || opts[0]);
    },
    /**
     * Protection from one quality among `opts` ('from colorless' / 'from artifacts' or a colour letter), for `targets`
     * (Giver of Runes, Angelic Intervention): the quality most of the opponents' nonland permanents have.
     */
    /**
     * A card type (Pippin's "protection from the card type of your choice", Serra's Emissary's "choose a card type"): the type
     * most of the opponents' nonland permanents have (creatures on a tie; instants when they have none).
     */
    /** One keyword of a choice ("your choice of vigilance, lifelink, or indestructible"): the first of a fixed preference. */
    /** 616.1 (P14): the order of the life replacements that apply to this player; `outs` the different results ({ on, n, path }), `best` the one best for its life total. */
    chooseLifeOrder(g, outs, best) { return best; },
    /** T326 (Mercurial Transformation): which of a shape's descriptions ("your choice of a blue Frog … or a blue Octopus …"): the default. */
    chooseShapePick(g, src, labels, targets, dflt) { return dflt; },
    chooseKeyword(g, src, opts, targets) {
      const PREF = ['indestructible', 'double strike', 'protection', 'hexproof', 'first strike', 'deathtouch', 'flying', 'menace', 'trample', 'shadow', 'lifelink', 'haste', 'vigilance', 'reach'];
      const rank = o => { const i = PREF.findIndex(k => o === k || o.startsWith(k + ' ')); return i < 0 ? 99 : i; };
      return opts.slice().sort((a, b) => rank(a) - rank(b))[0];
    },
    chooseCardType(g, src, opts, targets, how) {
      const n = new Map(opts.map(o => [o, 0]));
      if (how && how.own) {   // P48b: "spells you cast of the chosen type cost {1} less" (Cloud Key, Stenn): the type most of our spells still to cast have
        for (const o of g.you.library.concat(g.you.hand)) if (!o.def.isLand) for (const t of o.def.types) if (n.has(t)) n.set(t, n.get(t) + 1);
        const b = [...n].sort((a, c) => c[1] - a[1])[0]; return b && b[1] > 0 ? b[0] : opts[0];
      }
      // T326 day D (Alrund, God of the Cosmos: "choose a card type, then reveal the top two cards of your library. Put all cards of
      // the chosen type revealed this way into your hand"): the type most cards left in its library have (its list, not their order)
      if (how && how.lib) { for (const o of g.you.library) for (const t of o.def.types) if (n.has(t)) n.set(t, n.get(t) + 1); const b = [...n].sort((a, c) => c[1] - a[1])[0]; return b && b[1] > 0 ? b[0] : opts[0]; }
      // T326 (Creeping Renaissance): "return all cards of the chosen type from your graveyard": the type most of them have
      // c5c34c (Arachne, Psionic Weaver: "spells of the chosen type cost {1} more", everyone's): the type the hand it looked at has most
      // nonland cards of, less half its own hand's
      if (how && how.seenHand) { for (const o of how.seenHand) if (!o.def.isLand) for (const t of o.def.types) if (n.has(t)) n.set(t, n.get(t) + 1);
        for (const o of g.you.hand) if (!o.def.isLand) for (const t of o.def.types) if (n.has(t)) n.set(t, n.get(t) - 0.5);
        const b = [...n].sort((a, c) => c[1] - a[1])[0]; return b && b[1] > 0 ? b[0] : (opts.includes('instant') ? 'instant' : opts[0]); }
      // t326 (Blood Oath): an opponent's hand it hasn't seen: lands are the card type a hand most often holds
      if (how && how.oppHand) return opts.includes('land') ? 'land' : opts.includes('creature') ? 'creature' : opts[0];
      if (how && how.gy) { for (const o of g.you.graveyard) for (const t of o.def.types) if (n.has(t)) n.set(t, n.get(t) + 1); const b = [...n].sort((a, c) => c[1] - a[1])[0]; return b ? b[0] : opts[0]; }
      for (const o of g.foreignBf ? g.foreignBf() : []) if (!o.def.isLand) for (const t of o.def.types) if (n.has(t)) n.set(t, n.get(t) + 1);
      // T29: "destroy all permanents of the chosen type" (Season of Gathering): what it costs the opponents less what it costs us
      if (how && how.wipe) { for (const o of g.bf) for (const t of o.def.types) if (n.has(t)) n.set(t, n.get(t) - 1); return [...n].sort((a, b) => b[1] - a[1])[0][0]; }
      if (n.has('creature')) n.set('creature', n.get('creature') + 0.5);
      const best = [...n].sort((a, b) => b[1] - a[1])[0];
      return best && best[1] >= 1 ? best[0] : (opts.includes('instant') ? 'instant' : opts[0]);
    },
    chooseProtectionQuality(g, src, opts, targets) {
      const n = new Map(opts.map(o => [o, 0]));
      for (const o of g.foreignBf ? g.foreignBf() : []) {
        if (o.def.isLand) continue;
        for (const c of o.def.colors || []) if (n.has(c)) n.set(c, n.get(c) + 1);
        if (!(o.def.colors || []).length && n.has('from colorless')) n.set('from colorless', n.get('from colorless') + 1);
        if (o.def.types.has('artifact') && n.has('from artifacts')) n.set('from artifacts', n.get('from artifacts') + 1);
        if (o.def.isCreature && n.has('from creatures')) n.set('from creatures', n.get('from creatures') + 1);
      }
      return [...n].sort((a, b) => b[1] - a[1])[0][0];
    },
    // 603.3b, our own simultaneous triggers: the engine's order, but one creature's renown instances (each "if it isn't renowned",
    // 603.4) resolve biggest first: mix181 g30, Valeron Wardens' renown 2 and Aragorn, Hornburg Hero's granted renown 1 (the 1 put on top: one counter, not two)
    orderTriggers(g, queue) {
      const by = new Map(); queue.forEach((q, i) => { if (q && q.rec && q.rec.renownN != null && q.src) { const l = by.get(q.src) || []; l.push(i); by.set(q.src, l); } });
      for (const ix of by.values()) if (ix.length > 1) { const qs = ix.map(i => queue[i]).sort((a, b) => a.rec.renownN - b.rec.renownN); ix.forEach((i, k) => { queue[i] = qs[k]; }); }   // the last put on the stack resolves first
      // (u mix463 g20 twice, mix464 g11: Tibor and Lumia's two cast triggers off one blue-red spell, "target creature gains flying" and
      // "deals 1 damage to each creature without flying": the damage resolved first and killed Tibor, the flying target, and the
      // flying trigger fizzled): a sweep of creatures among our triggers goes on the stack first (resolves last) while another of them
      // grants or pumps a target creature, so what that one saves is saved first
      const effsOf = q => (q && q.rec && q.rec.a && q.rec.a.effects) || [];
      const sweeps = q => effsOf(q).some(e => e && (e.op === 'damage' || e.op === 'destroy' || (e.op === 'pump' && e.rd && e.rd.shrink)) && e.target && e.target.object && e.target.object.all && (e.target.object.types || []).includes('creature'));
      const boosts = q => effsOf(q).some(e => e && (e.op === 'grant_keyword' || e.op === 'pump' || e.op === 'add_counters') && e.target && e.target.n_targets && !(e.target.object || {}).all);
      if (queue.length > 1 && queue.some(sweeps) && queue.some(q => !sweeps(q) && boosts(q))) { const sw = queue.filter(sweeps), rest = queue.filter(q => !sweeps(q)); queue.length = 0; queue.push(...sw, ...rest); }
    },
    chooseColor(g, obj, ctx) {
      // T326 (Selective Obliteration): the colour that keeps the most of its own (nonland, by mana value) of what is only that colour
      if (ctx && ctx.keepOwn) { const n = { W: 0, U: 0, B: 0, R: 0, G: 0 }; for (const o of g.bf) { const cs = (g.chars(o).colors || o.def.colors || []).filter(c => /^[WUBRG]$/.test(c)); if (cs.length === 1) n[cs[0]] += 1 + (o.def.mv || 0); } return Object.keys(n).sort((a, b) => n[b] - n[a] || g.identity.includes(b) - g.identity.includes(a))[0]; }
      const not = ctx && ctx.choice && ctx.choice.not;   // P48: "a color other than blue" (read/choose.js)
      if (not) { const c = this.chooseColor(g, obj, Object.assign({}, ctx, { choice: null })); if (c !== not) return c; const n = { W: 0, U: 0, B: 0, R: 0, G: 0 }; for (const o of g.you.library.concat(g.you.hand, g.bf)) for (const k of o.def.colors || []) n[k]++; return 'WUBRG'.split('').filter(k => k !== not).sort((a, b) => n[b] - n[a] || g.identity.includes(b) - g.identity.includes(a))[0]; }
      // P48: a choice whose effect harms what has the colour (Sudden Demise: read/choose.js rd.harm): the opponents' most common colour
      if (ctx && ctx.choice && ctx.choice.harm) { const n = { W: 0, U: 0, B: 0, R: 0, G: 0 }; for (const o of g.foreignBf ? g.foreignBf() : []) if (!o.def.isLand) for (const c of o.def.colors || []) n[c] += 1 + (g.isCreature ? 0 : 0); for (const o of g.bf) if (!o.def.isLand) for (const c of o.def.colors || []) n[c] -= 0.75; const best = 'WUBRG'.split('').sort((a, b) => n[b] - n[a])[0]; if (n[best] > 0) return best; }
      // "Choose a color. Add … of that color equal to your devotion to that color" (Nykthos): the colour that makes the most.
      const am = ctx && ctx.ability && (ctx.ability.effects || []).find(e => e && e.op === 'add_mana' && e.rd && e.rd.colours === 'choose');
      if (am) { let best = null, bn = -1; for (const c of 'WUBRG') { const k = F.quantity(g, am.n, Object.assign({}, ctx, { chosenColor: c }), 1) || 0; if (k > bn || (k === bn && g.identity.includes(c) && !g.identity.includes(best))) { best = c; bn = k; } } if (best) return best; }
      const n = { W: 0, U: 0, B: 0, R: 0, G: 0 };
      let avoid = new Set();
      // protection chosen for these permanents (Gods Willing): the colour of an opponent's spell or ability on the stack that
      // targets one of them, the latest first; else (below) the opponents' permanents
      if (ctx && ctx.forProtection && g.table) {
        const prot = new Set(ctx.forProtection);
        for (const it of g.table.stack.slice().reverse()) {
          if (it.g === g || !it.ctx || !it.ctx.picked) continue;
          if (![...it.ctx.picked.values()].some(xs => (xs || []).some(x => prot.has(x)))) continue;
          const so = it.obj || it.src, cs = (so && so.def && so.def.colors) || [];
          if (cs.length) return cs[0];
        }
        // never a colour of our own spell that is resolving or still targets them (Spiritual Visit with Blessed Breath and Lifted by
        // Clouds spliced: protection from white would leave the rest of the white spell without its target)
        avoid = new Set((obj && obj.def && obj.def.colors) || []);
        for (const it of g.table.stack) if (it.g === g && it.ctx && it.ctx.picked && [...it.ctx.picked.values()].some(xs => (xs || []).some(x => prot.has(x)))) { const so = it.obj || it.src; for (const c of (so && so.def && so.def.colors) || []) avoid.add(c); }
        for (const o of g.foreignBf ? g.foreignBf() : []) if (!o.def.isLand) for (const c of o.def.colors || []) n[c]++;
        let b = null; for (const c of 'WUBRG') if (n[c] > 0 && !avoid.has(c) && (!b || n[c] > n[b])) b = c;
        if (b) return b;
        for (const c of 'WUBRG') n[c] = 0;
      }
      // the opponents' colour: protection / hexproof from it, or unblockable by their creatures of it (Skrelv)
      if (/protection from the chosen colou?r|hexproof from that colou?r|can'?t be blocked by creatures of that colou?r/i.test(obj.def.text || '')) {
        for (const o of g.foreignBf ? g.foreignBf() : []) if (!o.def.isLand) for (const c of o.def.colors || []) n[c]++;
      } else {
        for (const o of g.you.library.concat(g.you.hand, g.bf, g.you.graveyard)) if (!o.def.isLand) for (const c of o.def.colors || []) if (g.identity.includes(c)) n[c]++;
      }
      let best = null;
      for (const c of 'WUBRG') if (n[c] > 0 && !avoid.has(c) && (!best || n[c] > n[best])) best = c;
      return best || [...(g.identity || '')].find(c => !avoid.has(c)) || [...'WUBRG'].find(c => !avoid.has(c)) || 'W';
    },
    chooseFlip(g, cands) {
      const v = o => { const d = o.faceDown.def; return (d.isCreature ? 20 + (d.basePower || 0) + (d.baseToughness || 0) : 0) + (flipValue(d) ? 8 : 0) + d.mv; };
      return cands.slice().sort((a, b) => v(b) - v(a))[0] || null;
    },
    /** Which card to manifest: a creature card that is cheap to turn face up; from hand, the card the hand needs least. */
    chooseManifest(g, cands, fromHand) {
      if (!cands.length) return null;
      const v = o => (o.def.isCreature ? 30 - Math.max(0, o.def.mv - 4) * 3 : 0) + (fromHand ? -keepValue(g, o) / 4 : 0);
      return cands.slice().sort((a, b) => v(b) - v(a))[0];
    },
    /** In combat, after attackers: free "turn target face-down attacking creature face up" abilities (Kaust). */
    combatFlips(g) {
      for (const obj of g.bf.slice()) for (const rec of obj.def.activated) {
        if (!(rec.a.effects || []).some(e => e.op === 'transform_flip') || !/\bface[- ]down\b/i.test(rec.a.text || '')) continue;
        if (!g.bf.some(o => o.faceDown && o.attacking && o.faceDown.def.isCreature)) return;
        const info = g.activatable(obj, rec);
        if (info && info.cost.generic + info.cost.pips.length === 0) g.activate(obj, rec, info);
      }
    },
    /**
     * "Move any number of +1/+1 counters from this creature onto other creatures" (Forgotten Ancient): all of them onto the
     * biggest creature that gets through (flying, trample, can't be blocked) when the source itself does not; else none.
     */
    /**
     * "Remove up to N counters from target permanent" (Glissa Sunslayer): which permanent. Counters that hurt their controller
     * (-1/-1, stun, time, bounty, doom) are worth removing from our own permanents; any other kind from an opponent's
     * (loyalty most). The permanent where that removes the most, else the first.
     */
    chooseCounterRemoval(g, cands, src, opts) {
      // (a move onto a permanent of ours, opts.toOurs: the counters worth having there, the good kinds, from one of ours)
      const toOurs = !!(opts && opts.move && opts.toOurs);
      const gain = o => { const mine = (o.home || g) === g; let v = 0; for (const [k, c] of Object.entries(o.counters || {})) { if (c <= 0) continue; const bad = COUNTERS_BAD.has(k); if (toOurs ? !bad : mine ? bad : !bad) v += c * (k === 'loyalty' ? 2 : 1); } return v; };
      return cands.slice().sort((a, b) => gain(b) - gain(a))[0] || null;
    },
    /** …and which counters: on our own permanent the harmful kinds, on an opponent's the others; [[kind, n]…], at most n in all. */
    /** (P11b) A remove-counter cost from other permanents of ours (Game#counterPay rc.from): [[obj, kind, n]…] (read/activated.js counterPlan). */
    chooseCostCounters(g, rc, obj) {
      // (a305 game 37, Ghave) +1/+1 counters from a creature that survives losing them, when one can pay
      if (rc && rc.cands && !rc.from.among && (rc.kind === '+1/+1')) { const live = rc.cands.filter(o => !(g.isCreature(o) && g.chars(o).toughness - (o.damage || 0) - rc.n <= 0)); if (live.length && live.length < rc.cands.length) return RA.counterPlan(Object.assign({}, rc, { cands: live })); }
      return RA.counterPlan(rc); },
    /** (P11b) A cost that takes cards or permanents of ours: 'exile' (a creature you control: tokens, then the cheapest, never the
     *  commander first) or 'top' (a card from hand on top of the library: the hand's least useful card, as a discard). */
    chooseCostCards(g, cands, n, obj, verb, k) {
      // T15: blight N: a creature that survives the counters first (not the commander), the least valuable
      if (verb === 'blight') { const live = o => g.chars(o).toughness - (o.damage || 0) > (k || 1); return cands.slice().sort((a, b) => (live(b) ? 1 : 0) - (live(a) ? 1 : 0) || (a.isCommander ? 1 : 0) - (b.isCommander ? 1 : 0) || (b.isToken ? 1 : 0) - (a.isToken ? 1 : 0) || (a.def.mv || 0) - (b.def.mv || 0)).slice(0, n); }
      if (verb === 'top') { const d = this.chooseDiscard(g, n, null, { only: o => cands.includes(o) }) || []; return d.filter(o => cands.includes(o)).slice(0, n); }
      return cands.slice().sort((a, b) => (a.isCommander ? 1 : 0) - (b.isCommander ? 1 : 0) || (a === obj ? 1 : 0) - (b === obj ? 1 : 0) || (b.isToken ? 1 : 0) - (a.isToken ? 1 : 0) || (a.def.mv || 0) - (b.def.mv || 0)).slice(0, n);
    },
    chooseCountersToRemove(g, o, n, upTo) {
      const mine = (o.home || g) === g, out = []; let left = n;
      const kinds = Object.entries(o.counters || {}).filter(([k, c]) => c > 0 && (mine ? COUNTERS_BAD.has(k) : !COUNTERS_BAD.has(k))).sort((a, b) => (b[0] === 'loyalty') - (a[0] === 'loyalty') || b[1] - a[1]);
      for (const [k, c] of kinds) { const m = Math.min(c, left); if (m > 0) { out.push([k, m]); left -= m; } }
      return out;
    },
    chooseMoveCounters(g, src, kind, have, cands) {
      if (kind !== '+1/+1') return [];
      const evades = o => ['flying', 'trample', 'unblockable', 'menace', 'shadow'].some(k => g.hasKw(o, k));
      if (g.isCreature(src) && evades(src)) return [];
      const best = cands.filter(o => evades(o) && !o.isToken).sort((a, b) => g.chars(b).power - g.chars(a).power)[0] || cands.filter(evades)[0];
      return best ? [[best, have]] : [];
    },
    /** Which opponent's ability on the stack to counter (Tishana's Tidebinder): a permanent's over a bare trigger, the newest first. */
    /** "When this creature enters, counter target spell" (Mystic Snake, Transcendent Dragon): of opponents' spells, the most threatening. */
    /** "Choose target creature. When that creature dies this turn, …" (Rushed Rebirth, Fatal Fissure): one of ours most likely to
     *  die (damaged, attacking or blocking, then the cheapest), else an opponent's biggest. */
    chooseDelayedDies(g, cands) {
      const mine = cands.filter(o => (o.home || g) === g), risk = o => (o.damage > 0 ? 2 : 0) + (o.attacking || g.blockingNow(o) ? 1 : 0);
      if (mine.length) return mine.slice().sort((a, b) => risk(b) - risk(a) || a.def.mv - b.def.mv)[0];
      return cands.slice().sort((a, b) => b.def.mv - a.def.mv)[0] || null;
    },
    /**
     * Which colour a unit of mana that could be several is spent as, for a spell whose effect depends on it (adamant, "if
     * {G} was spent"): the colour the spell's conditions still need most; for "N of the same colour", the colour already
     * spent most. Deterministic: ties go to the first option.
     */
    /**
     * Phyrexian mana (107.4f): how many Phyrexian pips to pay with mana (the rest 2 life each); `ks` are the counts that
     * can be paid. Rule: at 20 life or more life is the cheaper resource (fewest mana: the mana stays for other spells);
     * below 20 it pays with as much mana as it can.
     */
    choosePhyrexian(g, obj, cost, ks) { return g.you.life >= 20 ? ks[0] : ks[ks.length - 1]; },
    chooseSpendColour(g, obj, opts, needs, sofar) {
      const count = c => sofar.filter(x => x === c).length;
      let best = opts[0], score = -1;
      for (const c of opts) {
        let sc = 0;
        for (const n of needs) {
          if (n.all && n.all.includes(c)) sc += count(c) < n.all.filter(x => x === c).length ? 10 : 0;
          if (n.c === c) sc += count(c) < n.n ? 10 : 0;
          if (n.same) sc += 1 + count(c);
        }
        if (sc > score) { best = c; score = sc; }
      }
      return best;
    },
    /**
     * "…unless [this player] pays {N}" (pilot ablation key unless): pay when what is lost unpaid is worth more than the
     * mana's best other use this turn. Lost (unlessLoss): our spell being countered = its threat (spellThreat); our
     * permanent sacrificed / exiled / bounced = its threat (a land: 4 while we have under seven, else 1.5); life = a third
     * per point (all of it when it would kill us); a card or token for an opponent = 1.5 each; anything else 1.5. Best
     * other use (manaAlt): the most valuable spell in hand we could cast now but not after paying (on another player's turn
     * only instants and flash: held-up interaction), by spellThreat; 0 when none. Ties: don't pay.
     */
    payUnless(g, n, info) {
      if (!ex('unless')) return undefined;          // a plain pilot: the table's silent policy (opponent.js), or pay when able
      if (!(n > 0)) return true;
      if (g.available() < n) return false;
      // house C21 (Mystic Remora: {4} paid to deny one draw, then nothing left for the next two): mana spent to keep an opponent
      // from a card or token is worth at least 0.4 a mana, used or not (Rhystic Study's {1} and Smothering Tithe's {2} paid)
      const op = info && info.effect && info.effect.op, gift = info && info.who !== 'self' && (op === 'draw' || op === 'create_token');
      return unlessLoss(g, info || {}) > Math.max(manaAlt(g, n), gift ? 0.4 * n : 0);
    },
    /**
     * Ward (702.21): our spell or ability targeted a permanent with ward; `payable` are the ways to pay that we can afford
     * (concrete parts, ward.js). Pay with the cheapest when what is countered unpaid (wardLoss) is worth more than what
     * paying costs (wardCostValue); ties don't pay. Never pay to save a spell that can't be countered. A plain pilot pays
     * whenever it can without losing the game.
     */
    payWard(g, payable, info) {
      if (info.uncounterable) return null;
      // (twin-a1 a721 g21, Coercive Impetus at 2 life into Valgavoth, Terror Eater's "Ward—Sacrifice three nonland permanents", paid with two
      // creature tokens under an opponent's Massacre Wurm, "Whenever a creature an opponent controls dies, that player loses 2 life":
      // dead): a payment whose life, or whose sacrificed creatures' death tolls, take all our life is not made
      const hurtOf = a => { if (!g.table || lossMoot(g)) return 0; let n = 0;
        for (const p of a) { if (p.kind === 'life') n += p.n || 0;
          else if (p.kind === 'sacrifice') { let k = 0; try { const cs = g.bf.filter(x => p.fits(g, x)); k = (api.chooseSacrifice(g, cs, p.n, info.src) || []).filter(x => g.isCreature(x)).length; } catch (_) { k = 0; } if (k) n += k * (deathToll(g, null) + ownDeathToll(g)); } }
        return n; };
      payable = payable.filter(a => { const n = hurtOf(a); return !(n > 0 && n >= g.you.life); });
      if (!payable.length) return null;
      const priced = payable.map(a => ({ a, v: wardCostValue(g, a) })).sort((x, y) => x.v - y.v);
      if (!ex('unless')) return priced[0].v < 99 ? priced[0].a : null;
      return wardLoss(g, info.item, info.src) > priced[0].v ? priced[0].a : null;
    },
    /** Blight N as a payment: a creature that survives the counters, the least valuable; else the least valuable. */
    chooseBlight(g, cands, n) {
      const lives = o => g.chars(o).toughness - (o.damage || 0) > n;
      return [cands.slice().sort((a, b) => (lives(b) ? 1 : 0) - (lives(a) ? 1 : 0) || threat(g, a) - threat(g, b))[0]].filter(Boolean);
    },
    /** Collect evidence N: graveyard cards adding up to N, the fewest of the least wanted (no flashback/escape cards first). */
    chooseEvidence(g, n, not) {
      const keep = c => (c.def.castSelfFrom || (c.def.alternative || []).some(a => /flashback|escape|unearth|embalm|eternalize|disturb/i.test(a.name || '')) ? 1 : 0);
      const gy = g.you.graveyard.filter(c => c !== not).sort((a, b) => keep(a) - keep(b) || (b.def.mv || 0) - (a.def.mv || 0));   // (T326: not the card exiled with it, Lamplight Phoenix)
      const out = []; let s = 0;
      for (const c of gy) { if (s >= n) break; out.push(c); s += c.def.mv || 0; }
      return out;
    },
    /** Hinder: "on your choice of the top or bottom of its owner's library" — an opponent's card to the bottom, ours on top. */
    /** Rebound (702.88a): the free cast at our upkeep, lost if declined (a403, a328: World at War, Prey's Vengeance, Invisible Force Field
     *  left in exile): what priority wants, or a pump / protection spell with a creature of ours to take it. */
    reboundCast(g, obj) {
      if (priority(g, obj) > 0) return true;
      const d = obj.def;
      return !!((trickOf(d, g) || protection(d)) && g.bf.some(o => (o.home || g) === g && o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o)));
    },
    tuckOnTop(g, obj, owner, o) { return owner === g && !(o && o.hurt && (g.you.life <= o.hurt + 6 || (obj.isToken))); },   // (Clash of Elements: the top costs o.hurt damage)
    /** "Tap or untap target permanent" (Twiddle, Derevi): tap another player's untapped permanent, untap one of our own tapped ones. */
    chooseTapOrUntap(g, o, ctx) { const mine = !g.isForeign(o); return mine ? (o.tapped ? 'untap' : 'tap') : (o.tapped ? 'untap' : 'tap'); },
    chooseStackSpell(g, items) {
      const theirs = items.filter(it => it.g !== g && !(g.table && g.table.uncounterable(it)));
      return theirs.slice().sort((a, b) => spellThreat(g, b.obj) - spellThreat(g, a.obj))[0] || null;
    },
    /** "Copy target activated or triggered ability you control" (Weaver of Harmony): the newest one (the one just put there). */
    chooseCopyAbility(g, items) { return items[0] || null; },
    /**
     * "Copy target [creature / instant or sorcery] spell [you control]" (Double Major, Reverberate): our own newest spell that
     * is not itself a copier or a copy, else another player's (a copy of their spell is ours, with targets of our choosing).
     */
    /**
     * T342 (Game#spentRiderOptions): activate a mana ability first whose mana, spent on this, sets off a trigger (Sunken Palace's
     * copy). The AI takes it for a spell of mana value 3 or more that is not legendary (a token copy of a legendary permanent goes
     * to the graveyard, 704.5j), and for an ability whose mana cost is 3 or more; else not.
     */
    chooseSpendRider(g, opts, on, kind, cost) {
      if (kind === 'cast') { const d = on && on.def; if (!d || (d.mv || 0) < 3 || d.isLegendary) return null; }
      else if (!cost || cost.generic + cost.pips.length < 3) return null;
      return opts[0] || null;
    },
    chooseCopySpell(g, items) {
      const copier = it => (it.effs || []).some(z => z.op === 'copy_spell');
      const rank = it => (it.g === g ? 0 : 2) + (copier(it) ? 4 : 0) + (it.copy ? 1 : 0);
      return items.map((it, i) => ({ it, i })).sort((a, b) => rank(a.it) - rank(b.it) || a.i - b.i)[0]?.it || null;
    },
    /**
     * A copy "may choose new targets" (707.10c): choose them again — the AI's own choosers then aim at what suits it (never at
     * its own things for a harmful effect: chooseEnemyTargets), spread over targets not yet aimed at; anything it finds no
     * other target for keeps the original's.
     */
    chooseNewTargets(g, item, copy, ctx) { return true; },
    chooseStackAbility(g, items) {
      const perm = it => it.src && it.src.zone === 'battlefield' && (it.src.def.isCreature || it.src.def.types.has('artifact') || it.src.def.isPlaneswalker);
      const theirs = items.filter(it => it.g !== g);
      return (theirs.length ? theirs : []).slice().reverse().sort((a, b) => (perm(b) ? 1 : 0) - (perm(a) ? 1 : 0))[0] || null;
    },
    /** Hydroelectric Specimen: redirect an opponent's spell aimed at one of our creatures (the most valuable) onto the Specimen. */
    /**
     * Redirect Lightning, Deflecting Swat: of `opts` ([{ it, aims: [{ k, was, cands }] }]), the spell aimed at something of
     * ours, moved to the best thing of an opponent's it can take (the caster's own first). `aim`: the spell it was cast at.
     */
    /** Redirect Lightning / Deflecting Swat as it is cast: the spell or ability it targets (its new target comes on resolution). */
    chooseRetargetItem(g, opts, src, aim) {
      const p = this.chooseRetarget(g, opts, src, aim);
      if (p) return p.it;
      // cast anyway (the card pass, or a person's choice to cast it): the latest opponent's spell or ability it can take
      const theirs = opts.filter(o => o.it.g !== g);
      return aim && opts.some(o => o.it === aim) ? aim : (theirs.length ? theirs[theirs.length - 1].it : null);
    },
    /** Hydroelectric Specimen's trigger as it goes on the stack: the spell it targets. */
    chooseRedirectItem(g, items) { return this.chooseRedirect(g, items); },
    /** T326 (Mizzium Meddler): move one target of an opponent's spell or ability to `me` when it was aimed at something of ours
     *  worth more (or at us): { it, k, was, to: me } or null. */
    chooseRetargetSelf(g, opts, me) {
      const ctl = o => (o.player ? o.player : (o.home || g));
      const val = o => (o.player ? 2.5 : threat(g, o));
      let best = null;
      for (const { it, aims } of opts) {
        if (it.g === g) continue;
        for (const a of aims) if (ctl(a.was) === g && val(a.was) > val(me) && (!best || val(a.was) > val(best.was))) best = { it, k: a.k, was: a.was, to: me };
      }
      return best;
    },
    chooseRetarget(g, opts, src, aim) {
      // a target is a permanent or { player } (effects.retargetAims)
      const ctl = o => (o.player ? o.player : (o.home || g)), mine = o => ctl(o) === g;
      const val = o => (o.player ? 2.5 : threat(g, o));
      let best = null;
      for (const { it, aims } of opts) {
        if (it.g === g) continue;
        if (aim && it !== aim) continue;
        for (const a of aims) {
          if (!mine(a.was)) continue;
          const to = a.cands.filter(o => !mine(o)).sort((x, y) => ((ctl(y) === it.g ? 1 : 0) - (ctl(x) === it.g ? 1 : 0)) || (val(y) - val(x)))[0];
          if (to && (!best || val(a.was) > val(best.was))) best = { it, k: a.k, was: a.was, to };
        }
      }
      return best;
    },
    /** Snapcaster Mage: the graveyard card to give flashback — the costliest one the mana left still casts, else the costliest. */
    chooseFlashbackGrant(g, cands) {
      const left = g.available();
      const by = cands.slice().sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0));
      return by.find(o => (o.def.mv || 0) <= left) || by[0] || null;
    },
    chooseRedirect(g, items) {
      const hit = it => [...it.ctx.picked.values()].flat()[0];
      return items.filter(it => it.g !== g && g.bf.includes(hit(it))).sort((a, b) => threat(g, hit(b)) - threat(g, hit(a)))[0] || null;
    },
    /**
     * "As this enchantment enters, choose Mardu or Jeskai" (the Sieges): the option whose abilities this board uses more —
     * an attack-trigger doubler only with three or more attack triggers around, else the one that makes or draws things.
     */
    chooseNamedMode(g, obj, names) {
      const recs = n => obj.def.abilities ? [...obj.def.triggers, ...obj.def.statics, ...obj.def.replacements].filter(r => new RegExp('^\\s*•\\s*' + n + ' —', 'i').test(r.a.text || '')) : [];
      const attackTrigs = g.bf.concat(g.you.hand).filter(o => o.def.triggers.some(r => r.a.trigger && /attack/.test(r.a.trigger.event || ''))).length;
      const score = n => recs(n).reduce((k, r) => { const t = String(r.a.text || '').toLowerCase();
        if (/creature attacking causes a triggered ability/.test(t)) return k + (attackTrigs >= 3 ? 3 : 0);
        return k + (r.a.kind === 'triggered' ? 2 : 1); }, 0);
      return names.slice().sort((a, b) => score(b) - score(a))[0];
    },
    /**
     * "Choose a number between 0 and 10. Destroy all creatures with power greater than or equal to the chosen number."
     * (Expel the Interlopers): the number that kills the most of the opponents' threat for the least of ours.
     */
    /** Enlist (702.154): tap a non-attacking creature to add its power — one that would not attack anyway, keeping a blocker back. */
    chooseEnlist(g, attacker, cands) {
      const untappedLeft = g.bf.filter(o => g.isCreature(o) && !o.tapped && !o.attacking).length;
      const best = cands.filter(o => g.chars(o).power > 0).sort((a, b) => g.chars(b).power - g.chars(a).power)[0];
      return best && (untappedLeft > 1 || !g.table) ? best : null;
    },
    /**
     * Exploit (702.110a): "you may sacrifice a creature" as the trigger resolves — the cheapest creature it has (chooseSacrifice's
     * order), only when that is a token or a creature of mana value 2 or less and not its commander; else none.
     */
    /**
     * "You may sacrifice a <kind>" with something riding on it (Braids, Arisen Nightmare): the permanent, or null for none.
     * info.why 'braids': only a token, a cheap creature or a spare basic land (nine lands or more), never the commander or src.
     * info.why 'braids_answer' (the opponent's side: else lose 2 life and the other player draws): only a token.
     */
    /**
     * P37: an optional effect of its own ("you may …", read/optional.js e.rdMay), asked once as it resolves (608.2d).
     * Yes, unless taking it only hurts this seat and declining is free: no "if you do" rides on it and the effect is
     * worth less than nothing here (effects.estimate) or makes this seat lose life, discard, sacrifice or take damage.
     */
    // T190 (Abundance): instead of a draw, 'land' or 'nonland' (or null: draw). A land while short of them, else a nonland.
    // T190 (Eladamri, Korvecdal): the biggest creature card in hand, else null (the top card, unseen)
    chooseRevealHandTop(g, hand, top, src) { const best = hand.filter(o => o.def.isCreature).sort((x, y) => (y.def.mv || 0) - (x.def.mv || 0))[0] || null; return top && top.def.isCreature && (!best || (top.def.mv || 0) > (best.def.mv || 0)) ? null : best; },   // (Eladamri lets its controller look at the top card any time)
    chooseDrawKind(g, src) { const lands = g.bf.filter(o => (o.home || g) === g && o.def.isLand).length, inHand = g.you.hand.filter(o => o.def.isLand).length; return lands + inHand < 5 ? 'land' : 'nonland'; },
    chooseOptional(g, ctx, may, e) {
      // (u mix466 g10: Hikari, Twilight Guardian's "Whenever you cast a Spirit or Arcane spell, you may exile Hikari. If you do, return it
      // … at the beginning of the next end step" taken while the Arcane spell, Hundred-Talon Strike, was aimed at Hikari: the spell
      // fizzled and Hikari missed the attack): an optional exile of the source itself is declined while a spell or ability of ours
      // on the stack targets it (an opponent's aimed at it is the reason to take it)
      { const src = ctx && ctx.src;
        if (src && e && e.op === 'exile' && e.target && e.target.object && e.target.object.or_self && !e.target.n_targets && src.zone === 'battlefield' && g.table && Array.isArray(g.table.stack)
          && g.table.stack.some(it => it && it.g === g && it.ctx && it.ctx.picked && [...it.ctx.picked.values()].some(v => [].concat(v || []).includes(src)))
          && !g.table.stack.some(it => it && it.g !== g && it.ctx && it.ctx.picked && [...it.ctx.picked.values()].some(v => [].concat(v || []).includes(src)))) return false; }
      // mix55 (Mister Negative at 46 life: "you may exchange life totals with target opponent" with one at 7, then drew 39 and decked):
      // a life exchange with a target opponent is taken only when an opponent it may name has more life than ours
      if (e && [].concat(e, e.sub || []).some(x => x && x.op === 'gain_life' && x.rd && x.rd.form === 'exchange' && x.rd.with === 'aim') && g.table) {
        const top = Math.max(-Infinity, ...g.livingOpps().filter(o => o.game).map(o => o.game.you.life));
        if (!(top > g.you.life)) return false;
      }
      // twin (a28 game 18: two Enduring Scalelords, "you may put a +1/+1 counter on this creature", feeding each other 20,000
      // times into a drawn game): an optional loop is one its player ends when they like (732.2a): the same source's same
      // "you may" taken more than 50 times in one turn is declined from then on
      { const src = ctx && ctx.src, T = g.table;
        if (src && e && T) { const k = T.turnId(), m = src._mayLoop && src._mayLoop.k === k && src._mayLoop.e === e ? src._mayLoop : (src._mayLoop = { k, e, n: 0 });
          if (++m.n > 50) return false;
          // tw a35 game 93 (Ondu Spiritdancer, "you may create a token that's a copy of it. Do this only once each turn", copying
          // itself: each copy a new source, doubled by a token doubler): the same card name's same "you may", counted for the seat
          const nk = (src.def && src.def.name) + '|' + (e.text || e.op), mm = g._mayName && g._mayName.k === k ? g._mayName : (g._mayName = { k, n: new Map() });
          const nn = (mm.n.get(nk) || 0) + 1; mm.n.set(nk, nn); if (nn > 50) return false; } }
      // trip3 (Elektra, Femme Fatale: "you may have her deal 2 damage to you. When you do, …"): a fixed damage to this seat is paid
      // only with life to spare (more than it plus 5), even when something rides on it
      if (e && e.op === 'damage' && e.rd && e.rd.to === 'you' && e.n && e.n.kind === 'fixed' && !(g.you.life > e.n.value + 5)) return false;
      // mix187 g20: an optional draw of ours whose cards the cleanup discard turns into lethal tolls (cleanupLoss)
      if (e && [].concat(e, e.sub || []).some(x => x && x.op === 'draw')) { const dr = ownDraws(g, [].concat(e, e.sub || []), ctx && ctx.src); if (dr > 0 && cleanupLoss(g, dr) >= g.you.life) return false; }
      // house C27 (Sauron's "you may discard your hand. If you do, draw four" taken three times under an opponent's Bloodchief
      // Ascension, 2 life a card: 29 life to dead in two turns): a discard or mill of our own that an opponent's permanent punishes
      // card by card is declined when the toll is 6 life or more, or leaves us at 5 or less
      if (e && may && may.ifDo && (e.op === 'discard' || e.op === 'mill')) {
        const toll = gyToll(g);
        if (toll > 0) { const k = e.op === 'discard' ? (f0 => (f0 && f0.all) ? g.you.hand.length : e.n && e.n.kind === 'fixed' ? +e.n.value : 1)(e.target && e.target.object) : e.n && e.n.kind === 'fixed' ? +e.n.value : 1;
          if (toll * k >= 6 || g.you.life - toll * k <= 5) return false; }
      }
      // (mix179 g21, Yawgmoth at 1 life: Pawn of Ulamog's "you may create a 0/1 colorless Eldrazi Spawn creature token" into an
      // opponent's Suture Priest, "Whenever a creature enters the battlefield under an opponent's control, you may have that player lose
      // 1 life"): an optional creature token whose entering costs us all our life (enterToll, ownEnterToll) is declined
      if (e && e.op === 'create_token' && e.token && /\bcreature\b/i.test(String(e.token.types || '')) && g.table && !lossMoot(g)) {
        const k = e.n && e.n.kind === 'fixed' ? Math.max(1, +e.n.value || 1) : 1; let t = 0; try { t = (enterToll(g, null) + ownEnterToll(g)) * k; } catch (_) { t = 0; }
        if (t > 0 && t >= g.you.life) return false; }
      // a308 game 3 (Foot Chopper: "Whenever equipped creature deals combat damage to a player, you may sacrifice it. If you do, draw
      // cards equal to its power", a 6-power Laelia with 3 cards left: drew from an empty library): the "if you do" draws after this
      // optional step, more than the library holds, lose the game (704.5b): declined
      if (e && may && may.ifDo) {
        const whole = ctx && ((ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a)), es = (whole && whole.effects) || [], i = es.indexOf(e);
        const it = ctx && ctx.src && (/\bequipped creature\b|\benchanted creature\b/i.test(String((e.target && e.target.object && e.target.object.text) || '')) ? ctx.src.attachedTo : ctx.src);
        let n = 0;
        for (const x of i >= 0 ? es.slice(i + 1) : []) {
          if (!x || x.op !== 'draw' || !x.condition || !/^if you do\b/i.test(String(x.condition.text || '').trim()) || (x.target && !/^(?:you|controller)$/.test(String(x.target.who || '')))) continue;
          if (x.n && x.n.kind === 'fixed') n += +x.n.value || 0;
          else if (x.n && /^equal to its power$/i.test(String(x.n.formula || '').trim()) && it && g.isCreature(it)) n += Math.max(0, g.chars(it).power);
          else n += 1;
        }
        if (n > g.you.library.length) return false;
      }
      if (!e || (may && may.ifDo)) return true;
      const E = require('./effects');
      // T81: one choice over the whole ability (read/optional.js span 'all': "you may have it deal damage equal to its power to
      // you and any target"): weigh every effect of it, not the first alone
      const whole = ctx && ((ctx.rec && ctx.rec.a) || (ctx.triggerRec && ctx.triggerRec.a));
      if (may && may.span === 'all' && whole && Array.isArray(whole.effects)) { let w = 0; try { w = E.estimate(g, whole.effects, ctx); } catch (_) { w = 0; } return w >= 0; }
      let v = 0; try { v = E.estimate(g, [e], ctx || {}); } catch (_) { v = 0; }
      if (v < 0) return false;
      const w = e.target && e.target.who, f = e.target && e.target.object;
      const onMe = w === 'you' || (!w && !f);
      if (onMe && ['lose_life', 'discard', 'sacrifice_forced', 'mill'].includes(e.op) && !(e.rd && e.rd.who && e.rd.who !== 'you')) {
        // house C28 (nine "you may mill three cards" taken on a library a wipe had already halved: decked three turns later): an
        // optional mill of its own library is taken only while a real library is left after it (25 cards, and more than it mills)
        if (e.op === 'mill') { const k = e.n && e.n.kind === 'fixed' ? +e.n.value : 3; return g.you.library.length - k >= 25; }
        return false;
      }
      if (e.op === 'damage' && e.rd && e.rd.to === 'you') return false;
      // a required target chosen on announce (601.2c) that is only this seat's own: destroying / damaging / sacrificing it
      // is free to decline ("you may destroy target artifact" with only its own artifacts)
      const picks = ctx && ctx.picked && ctx.picked.get(e);
      if (picks && picks.length && ['destroy', 'damage', 'tuck', 'sacrifice_forced'].includes(e.op) && picks.every(o => o && o.def && o.zone === 'battlefield' && (o.home || g) === g)) return false;   // (a card in its own graveyard put on top of its library is not hurt: Mortuary Mire)
      return true;
    },
    /**
     * Devour (702.82a, K3): which of `cands` (the permanents of the devoured kind it may sacrifice) to sacrifice as `ctx.src`
     * enters. Creatures: tokens weaker than the N counters each gives, with no mana ability. Foods: all. Artifacts: noncreature
     * artifact tokens. Lands: the tapped ones beyond the first six lands.
     */
    chooseDevour(g, cands, ctx) {
      const rd = (ctx && ctx.rd) || {}, k = typeof rd.param === 'number' ? rd.param : 1;
      if (rd.what === 'creature') { const c = cands.filter(o => o.isToken && !o.isCommander && g.chars(o).power < Math.max(k, rd.param === 'devoured' ? 2 : k) && !(o.def.manaAbilities || []).length);
        // T326 (Thromok the Insatiable, 0/0): with none of those, a creature that would die as it enters devours the weakest one
        const src = ctx && ctx.src, t0 = src && src.def ? +(src.def.baseToughness != null ? src.def.baseToughness : src.def.toughness) : NaN;
        if (!c.length && Number.isFinite(t0) && t0 <= 0) { const w = cands.filter(o => !o.isCommander).sort((a, b) => (g.chars(a).power + g.chars(a).toughness) - (g.chars(b).power + g.chars(b).toughness))[0]; return w ? [w] : []; }
        return c; }
      if (rd.what === 'food') return cands.slice();
      if (rd.what === 'untapped_forest') { const lands = g.bf.filter(o => o.def.isLand).length; return cands.slice(0, Math.max(Math.min(cands.length, 1), Math.min(cands.length, lands - 4))); }   // e3e415 (Wood Elemental): one at least, keeping four lands when it can
      if (rd.what === 'artifact') return cands.filter(o => o.isToken && !g.isCreature(o));
      if (rd.what === 'land') { const lands = g.bf.filter(o => o.def.isLand).length; return cands.filter(o => o.tapped).slice(0, Math.max(0, lands - 6)); }
      return [];
    },
    /** T6: "You may repeat this process any number of times" (Ad Nauseam): once more while there is a card to take and life to spare. */
    /** T176: "you may put that card into your hand" in an exile-until loop (Tainted Pact): a nonland card, or a land while the hand has none. */
    chooseKeepExiled(g, c) { return !c.def.types.has('land') || !g.you.hand.some(o => o.def.types.has('land')); },
    /** T176: "may discard a card. If they don't, they lose N life" (Professor Onyx): the card it misses least, unless life is plentiful and the hand is short. */
    chooseDiscardOrLife(g, n) { if (!g.you.hand.length) return null; if (g.you.life - n > 15 && g.you.hand.length <= 2) return null; return this.chooseDiscard(g, 1)[0] || null; },
    chooseRepeat(g, ctx) { return g.you.library.length > 0 && g.you.life > 12 && g.you.hand.length < 12; },
    /**
     * T6: Reckless Endeavor's two d12: true = a is the damage to each creature (b the Treasures), false = the other way. The
     * creatures each order kills (the opponents' worth 3 each, yours -3 each, by power + toughness when it is close) plus the Treasures.
     */
    chooseEndeavor(g, ctx, a, b) {
      const atx = String((ctx && (ctx.abilityText || (ctx.src && ctx.src.def && ctx.src.def.text))) || '');
      // T326 (Valiant Endeavor): "Destroy each creature with power greater than or equal to that result … Knight tokens equal to the
      // other result": the creatures each floor kills (as below) plus the Knights
      if (/\bdestroy each creature with power greater than or equal to that result\b/i.test(atx)) {
        const all = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).flatMap(h => h.bf.filter(o => h.isCreature(o)).map(o => [h, o]));
        const worth = (d, k) => all.reduce((s, [h, o]) => { const ch = h.chars(o); if (ch.power < d || h.hasKw(o, 'indestructible')) return s; return s + (h === g ? -1 : 1) * (3 + (ch.power + ch.toughness) / 10); }, 0) + 1.5 * k;
        return worth(a, b) >= worth(b, a);
      }
      if (!/\bdeals damage equal to that result to each creature\b/i.test(atx)) return a >= b;   // (Grave Endeavor: the greater is the counters)
      const all = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).flatMap(h => h.bf.filter(o => h.isCreature(o)).map(o => [h, o]));
      const worth = (d, k) => all.reduce((s, [h, o]) => { const ch = h.chars(o); if (ch.toughness - (o.damage || 0) > d || h.hasKw(o, 'indestructible')) return s; return s + (h === g ? -1 : 1) * (3 + (ch.power + ch.toughness) / 10); }, 0) + k;
      return worth(a, b) >= worth(b, a);
    },
    /**
     * T193: "you may sacrifice a <type> or discard a card. If you do, …": { way, obj } or null for none. A token (or a creature
     * worth two mana or less) to sacrifice first; else the card the hand misses least while it holds two or more cards.
     */
    // (a304 game 3: Highway Robbery cast with its caster's hand empty, five lands out, declined: a spell that does only this is
    // cast for it, so with five or more lands one of them, a basic or a tapped one first, is given up for the cards)
    choosePayEither(g, ways, src) {
      const lands = g.bf.filter(o => o.def.isLand).length;
      const spellOnly = !!(src && src.def && !src.def.isPermanent && src.zone !== 'battlefield');
      const worth = o => (o.isToken ? 0 : g.isCreature(o) && o.def.mv <= 2 ? 1 + o.def.mv : o.def.isLand && lands >= 9 && o.def.supertypes.has('basic') ? 4
        : o.def.isLand && spellOnly && lands >= 5 ? 5 + (o.def.supertypes.has('basic') ? 0 : 1) + (o.tapped ? 0 : 0.5) : null);
      let best = null;
      ways.forEach((w, i) => {
        if (w.act === 'sacrifice') { for (const o of w.cands) { const v = o === src || o.isCommander ? null : worth(o); if (v != null && (!best || v < best.v)) best = { way: i, obj: o, v }; } }
        // tw a408 game 63 (Vision of Love cast with Bedlam the one card left: "Magar declines", the spell did nothing): a spell
        // whose whole point is the payment discards the last card too, when there is no land or small creature to give up instead
        else if (w.cands.length && (g.you.hand.length >= 2 || spellOnly)) { const d = (this.chooseDiscard(g, 1, null, { only: o => w.cands.includes(o) }) || []).find(o => w.cands.includes(o)) || w.cands[0]; const v = g.you.hand.length >= 2 ? 2 : 7; if (!best || best.v > v) best = { way: i, obj: d, v }; }
      });
      return best ? { way: best.way, obj: best.obj } : null;
    },
    /** a821 game 63 (Corpse Connoisseur's "you may search your library for a creature card, put that card into your graveyard" at 2
     *  life under an opponent's Bloodchief Ascension, 2 life a card): an optional search of our own library (effects.js search_library
     *  rd.may) whose known tolls take all our life (the opponents' search triggers, searchToll; the card it puts into our graveyard,
     *  gyToll) is declined. True: decline. */
    declineSearch(g, e, rd, ctx) {
      if (!g.table || lossMoot(g) || !rd || (rd.whose && rd.whose !== 'you')) return false;
      let t = 0; try { t = searchToll(g) + (rd.to === 'graveyard' ? gyToll(g) : 0); } catch (_) { t = 0; }
      return t > 0 && t >= g.you.life;
    },
    chooseMaySacrifice(g, cands, src, info) {
      const why = info && info.why;
      // T19: and when 2 life would kill it, the least valuable permanent rather than losing the game
      if (why === 'braids_answer') return cands.find(o => o.isToken) || (g.you.life <= 2 && cands.length ? cands.slice().sort((a, b) => (a.def.cmc || 0) - (b.def.cmc || 0))[0] : null);
      // house C29 (Desecration Demon: Mother of Runes sacrificed on its own turn so a 2/2 could attack): "any opponent may sacrifice
      // a creature. If a player does, tap ~": on its controller's turn that stops an attack; on our own it only clears a blocker,
      // worth a small token at most
      if (why === 'edict_may' && g.table && g.table.active === g) return cands.find(o => o !== src && o.isToken && g.isCreature(o) && g.chars(o).power <= 1) || null;
      const lands = g.bf.filter(o => o.def.isLand).length;
      const worth = o => (o.isToken ? 0 : g.isCreature(o) && o.def.mv <= 2 ? 1 + o.def.mv : o.def.isLand && lands >= 9 && o.def.supertypes.has('basic') ? 4 : null);
      return cands.filter(o => o !== src && !o.isCommander && worth(o) != null).sort((x, y) => worth(x) - worth(y))[0] || null;
    },
    /** "Sacrifice any number of creatures" as an effect (P16): only what costs nothing to lose (tokens with power 1 or less). */
    // (lands: every one: "sacrifice any number of lands. Search for up to that many land cards", Scapeshift)
    // T187: "you may exile any number of <colour> cards from your hand" (the March cycle): the AI keeps its cards and pays in full
    chooseExileHandAny(g, cands, src) { return []; },
    /** T214: "you may tap any number of untapped creatures you control" for a cut (Explosive Singularity): the ones that are not attacking or blocking. */
    chooseTapAny(g, cands, src) { return cands.filter(o => !o.attacking && !g.blockingNow(o)); },
    // back: the token each one sacrificed pays back ("create that many 4/4 … tokens", Angelic Aberration): then any creature
    // clearly smaller than it (a token, or a cheap nontoken creature with no mana ability) goes too
    chooseSacAny(g, cands, src, max, back) {
      // mix28 (Landslide: nine Mountains for 9 damage to a player at 37): lands given up for damage only when it kills, and no more than it needs
      if (cands.length && cands.every(o => o.def.isLand) && src && src.def && !src.def.isPermanent && spellEffects(src.def).some(e => e.op === 'damage') && g.opps) {
        const lives = g.opps.filter(p => !p.dead && p.game && !p.game.eliminated).map(p => p.game.you.life); const need = lives.length ? Math.min(...lives) : Infinity;
        return cands.length >= need ? cands.slice(0, Math.min(need, max || Infinity)) : []; }
      if (cands.length && cands.every(o => o.def.isLand)) return cands.slice(0, max || Infinity);
      // mix27 (Renounce at 30 life: fourteen Foods and 1/1 Humans for 28 life): a spell whose only payoff is life gives up nothing
      // while its caster's life is healthy (15 or more)
      if (src && src.def && !src.def.isPermanent && g.you.life >= 15) { const es = spellEffects(src.def);
        if (es.length && es.some(e => e.op === 'gain_life') && es.every(e => e.op === 'gain_life' || e.op === 'sacrifice_forced' || e.op === 'sacrifice')) return []; }
      // (house78, Plumb the Forbidden at 6 life: fourteen creatures sacrificed, "copy it for each creature sacrificed this way. You draw a card
      // and you lose 1 life"): each copy is another loss of ours: no more copies than our life (and library) bears
      let cap = max || Infinity;
      if (src && src.def && !src.def.isPermanent && /\bcopy (?:it|this spell) for each [a-z ]*?sacrificed this way\b/i.test(String(src.def.text || ''))) {
        const es = spellEffects(src.def), per = es.reduce((k, e) => k + (e && e.op === 'lose_life' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0) + es.reduce((k, e) => k + (e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' ? (+e.n.value || 0) * drawToll(g) : 0), 0);
        const dr = es.reduce((k, e) => k + (e && e.op === 'draw' && !e.condition && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 0), 0);
        if (per > 0) cap = Math.min(cap, Math.max(0, Math.floor((g.you.life - 1) / per) - 1));
        if (dr > 0) cap = Math.min(cap, Math.max(0, Math.floor(g.you.library.length / dr) - 1)); }
      const worth = back ? back.power + back.toughness : 0;
      const small = o => back && g.isCreature(o) && g.chars(o).power + g.chars(o).toughness <= worth - 2 && (o.isToken || ((o.def.mv || 0) <= 2 && !o.def.manaAbilities.length));
      return cands.filter(o => o !== src && !o.isCommander && ((o.isToken && (!g.isCreature(o) || g.chars(o).power <= 1)) || small(o))).slice(0, cap);
    },
    /** K5 soulbond (702.95a): the creature to pair `src` with (cands: the unpaired creatures the trigger allows), or null.
     *  The AI pairs with the creature with the most power (both share the bonus). */
    chooseSoulbond(g, src, cands) { return cands.slice().sort((a, b) => g.chars(b).power - g.chars(a).power)[0] || null; },
    /** K5 tribute (702.104a): the opponent to name: the one with the most life (the likeliest to pay). */
    /** Demonstrate (POOLA): the opponent who also copies the spell: the one furthest behind (least life, then fewest permanents). */
    chooseDemonstrateOpp(g, obj, opps) { return opps.slice().sort((a, b) => a.game.you.life - b.game.you.life || a.game.bf.length - b.game.bf.length)[0] || null; },
    /** T113 (310.11a): the opponent to protect a Siege we cast: the one with the least to block with. */
    chooseProtector(g, obj, opps) { const pw = p => p.game.bf.filter(o => p.game.isCreature(o)).reduce((n, o) => n + Math.max(0, p.game.chars(o).power), 0); return opps.slice().sort((a, b) => pw(a) - pw(b) || b.game.you.life - a.game.you.life)[0] || null; },
    chooseTributeOpp(g, obj, opps) { return opps.slice().sort((a, b) => b.game.you.life - a.game.you.life)[0] || null; },
    /** K5 tribute (702.104a), asked of the opponent named: put N +1/+1 counters on `obj` (its controller's game `og`)? The AI
     *  pays up to 3 counters whenever the "if tribute wasn't paid" trigger does its owner any good (effects.estimate > 0),
     *  and never more than 3. */
    chooseTribute(g, obj, n, og) { const recs = (obj.def.triggers || []).filter(r => r.a && r.a.trigger && /tribute wasn'?t paid/i.test(String((r.a.trigger.condition || {}).text || ''))); let v = 0; try { for (const r of recs) v += effects.estimate(og || g, r.a.effects || [], { src: obj }); } catch (_) { v = 2; } return n <= 3 && v > 0; },
    /** K5 unleash (702.98a): enter with a +1/+1 counter (and never block while it has one)? The AI takes it unless the
     *  creature is its only blocker against a board that out-powers it. */
    chooseUnleash(g, obj) { const mine = g.bf.filter(o => o !== obj && g.isCreature(o)).length, theirs = (g.opps || []).reduce((s, p) => s + p.game.bf.filter(o => p.game.isCreature(o)).length, 0); return mine > 0 || theirs === 0 || g.you.life > 20; },
    /** K5 graft (702.58a): move a +1/+1 counter from `src` onto `onto` (the creature that entered)? The AI moves it onto its own
     *  creatures only, and keeps the last counter on a creature graft keeps alive (toughness 1 without it). */
    chooseGraft(g, src, onto) { if (!g.bf.includes(onto)) return false; const left = ((src.counters || {})['+1/+1'] || 0) - 1; return !(g.isCreature(src) && g.chars(src).toughness - 1 <= 0 && left >= 0); },
    chooseExploit(g, src, cands) {
      const pick = this.chooseSacrifice(g, cands.filter(o => !o.isCommander), 1, src)[0];
      return pick && pick !== src && (pick.isToken || pick.def.mv <= 2) ? pick : null;
    },
    /**
     * Fabricate N (702.123, K7c): the +1/+1 counters when the permanent is a creature whose damage gets through — evasion
     * (flying, trample, menace, shadow, horsemanship, fear, intimidate, can't be blocked), lifelink, double strike, infect or
     * toxic, where each counter adds to what connects — or when it is not a creature that could use the Servos as well
     * (never: a non-creature permanent makes the Servos). Otherwise the Servos (more bodies: blockers, sacrifice fodder).
     */
    chooseFabricate(g, src, n) {
      if (!g.isCreature(src)) return 'tokens';
      // (u mix425 g18, Marionette Apprentice under an opponent's Ascendant Evincar: its Servo died as it entered, 0/0): a 1/1 Servo that
      // our board's statics leave at toughness 0 or less is nothing; the counters are kept
      { let dead = false; try { const C = require('./cards'), sh = g.newObj(C.tokenDef({ name: 'Servo', types: 'Artifact Creature — Servo', pt: '1/1', colors: [] }), 'gone'); sh.isToken = true; sh.zone = 'battlefield'; const c = g.chars(sh); dead = !!c && c.toughness <= 0; } catch (_) { dead = false; }
        if (dead) return 'counters'; }
      const kws = ['flying', 'trample', 'menace', 'shadow', 'horsemanship', 'fear', 'intimidate', 'unblockable', 'lifelink', 'double strike', 'infect', 'toxic'];
      return kws.some(k => g.hasKw(src, k)) || src.cantBeBlocked || /\bthis creature can'?t be blocked\b/i.test(src.def.text || '') ? 'counters' : 'tokens';
    },
    /** Partner with (702.124j): the named card is taken when it is in the library (it is the partner the deck was built with). */
    choosePartnerWith(g, name, card) { return !!card; },
    /** A token put onto the battlefield attacking (mobilize): the player its maker attacks. */
    chooseTokenDefender(g, tok, opps, dflt) { return dflt; },
    /**
     * T315: what attacking creature `o` attacks now (Portal Mage): opts [{ p, w }] (w a planeswalker or battle, else the player);
     * null keeps it. Ours: the player with the fewest untapped creatures, then the least life, when that beats where it goes
     * now. Another's attacking us or our planeswalker: away from us, at the most dangerous other player. Else kept.
     */
    chooseReattack(g, o, opts, src) {
      const ag = o.home || g, cur = ag.attackPlan && ag.attackPlan.get(o), curW = ag.walkerPlan && ag.walkerPlan.get(o);
      const guards = p => p.game.bf.filter(x => !x.tapped && p.game.isCreature(x)).length;
      if (ag === g) {
        const ps = opts.filter(x => !x.w).sort((a, b) => guards(a.p) - guards(b.p) || a.p.life - b.p.life);
        const best = ps[0];
        if (!best) return null;
        if (cur && !curW && (guards(cur) < guards(best.p) || (guards(cur) === guards(best.p) && cur.life <= best.p.life))) return null;
        return best;
      }
      const atMe = cur && cur.game === g;
      if (!atMe) return null;
      const away = opts.filter(x => x.p.game !== g).sort((a, b) => playerThreat(g, b.p) - playerThreat(g, a.p));
      return away.find(x => !x.w) || away[0] || null;
    },
    /**
     * Counter replacements in an order (616.1: the affected permanent's controller, or the affected player, chooses): the
     * most counters, unless they are counters it does not want on its own permanent or itself (-1/-1, stun, poison …).
     * opts: [{ n, order: [card names] }]
     */
    chooseCounterOrder(g, obj, kind, opts) {
      const bad = /^-|\/-/.test(kind) || ['stun', 'poison', 'rad', 'age', 'doom', 'bounty', 'hit', 'depletion', 'corpse', 'blight'].includes(kind);
      return opts.reduce((a, b) => ((bad ? b.n < a.n : b.n > a.n) ? b : a));
    },
    /** "Distribute N counters among …" (601.2d): as evenly as possible (null: the engine's even split). */
    chooseDistribution(g, targets, n, src) { return null; },
    /**
     * Several damage targets of any kind (Arc Lightning: "one, two, or three targets"; Fireball: "any number of targets"):
     * what this much damage kills among opponents' creatures and planeswalkers (the biggest first), then the opponent it is
     * after, then other opponents, at least `spec.min`. Divided damage is split as they are chosen (effects.js lethalFirst).
     */
    chooseDamageTargets(g, ctx, spec) {
      const cs0 = spec.cands || [], out = [];
      let per = spec.amount != null ? spec.amount : 0;
      // (a322 game 91, a310 game 46: Walking Ballista cast for X=13, all thirteen counters shot at an opponent on 50 life, their 1/1s
      // left): a creature's own +1/+1 counters spent on damage to one target in our main phase (abilityOptions lets them go only for
      // a kill) aim at a creature of an opponent's that one shot kills, when they can't finish a player
      if (spec.amount == null && spec.n === 1 && !spec.divided && ctx && ctx.activated && ctx.src && ctx.removedCounters && g.table && g.table.active === g && /^main[12]$/.test(String(g.phase || ''))) {
        const m = /^remove (?:a|one) \+1\/\+1 counter from (?:this creature|it)[^:]*: (?:it|this creature) deals (\d+) damage to any target\.?$/i.exec(String(ctx.abilityText || '').trim());
        if (m) { const d = +m[1], shots = (((ctx.src.counters || {})['+1/+1'] || 0) + 1) * d;
          if (!g.livingOpps().some(p => (p.game ? p.game.you.life : p.life) <= shots)) per = d; }
      }
      // (u mix329 g4: Olivia's Attendants' "{2}{R}: This creature deals 1 damage to any target" aimed at the opponent behind Gisela, Blade
      // of Goldnight, "Prevent all damage that would be dealt to you and permanents you control", with another opponent open): a target
      // all of this damage to would be prevented by a shield that does nothing else (prevent.js full, or a standing one's peek) is
      // passed over while there is another; the minimum is filled from all of them
      const dsrc = spec.src || (ctx && ctx.src) || null;
      const walled = p => { if (!p || p.self || !g.table) return false; try { const h = p.obj ? (p.obj.home || g) : (p.opp && (p.opp.game || p.opp)); if (!h || !h.you) return false;
        const PV = require('./prevent'), rec = p.obj ? { obj: p.obj } : { pl: h }, n = Math.max(1, per || 1);
        if (PV.full(h, dsrc, rec, false)) return true;
        // (a standing prevention that takes all of this much: Gisela's "prevent half that damage, rounded up" of 1; not a turn's shield,
        // a redirect, a mirror or a "may": those are the opponent's to spend or choose, and do something else)
        if (PV.temp(h).some(sh => PV.fits(h, sh, dsrc, rec, false, n)) || PV.standing(h).some(sh => (sh.rd.redirect || sh.rd.mirror || sh.rd.then || sh.rd.may) && PV.fits(h, sh, dsrc, rec, false, n))) return false;
        return PV.apply(h, n, dsrc, rec, { peek: true }) <= 0; } catch (_) { return false; } };
      const cs = cs0.some(p => !p.self && !walled(p)) ? cs0.filter(p => !walled(p)) : cs0;
      const pw = o => { const h = o.home || g; return h.isCreature(o) ? h.chars(o).power : (o.counters || {}).loyalty || 0; };
      const need = o => { const h = o.home || g; return h.isCreature(o) ? Math.max(1, h.chars(o).toughness - (o.damage || 0)) : Math.max(1, (o.counters || {}).loyalty || (o.counters || {}).defense || 1); };
      // (a312 game 8, a314 games 3 and 6: Captain America's "damage … divided as you choose among one, two, or three targets" copied by
      // Illusionist's Bracers, the copy at the same creature, the ability then fizzling): a copy's targets (g.spreadTargets, those the
      // original aims at) come after the others
      const spread = g.spreadTargets, sp = o => (spread && spread.has(o) ? 1 : 0);
      const theirs = cs.filter(p => p.obj && (p.obj.home || g) !== g).sort((a, b) => sp(a.obj) - sp(b.obj) || pw(b.obj) - pw(a.obj));
      let left = per;
      for (const p of theirs) { if (out.length >= spec.n) break; const k = spec.divided ? need(p.obj) : per; if ((spec.divided ? left - k >= 0 : need(p.obj) <= per) && out.length < spec.n) { out.push(p); if (spec.divided) left -= k; } }
      const opp = g.targetOpp && g.targetOpp(), players = cs.filter(p => p.opp);
      let first = players.find(p => opp && p.opp === opp) || players[0];
      /* a45 game 11 (Grapeshot's 25 storm copies all at one opponent on 8 life, 17 fizzled): the damage our copies of this spell on
         the stack already aim at a player counts; one they will already kill is passed over for the opponent closest to dying */
      if (first && first.opp && g.table && ctx && ctx.src && ctx.src.def && !spec.divided) {
        const d0 = ctx.src.def, base = d0 && (ctx.src.copyOf ? ctx.src.copyOf.def : null);
        const amt = per || ((spellEffects(d0).find(e => e.op === 'damage' && e.n && e.n.kind === 'fixed') || {}).n || {}).value || 0;
        const gameOf = p => (p.opp && (p.opp.game || p.opp)) || null;
        const aimed = p => amt * g.table.stack.filter(it => it.g === g && it.obj && it.obj !== ctx.src && (it.obj.def === d0 || (base && it.obj.def === base) || (it.obj.copyOf && it.obj.copyOf.def === d0)) && it.ctx && it.ctx.anyPick)
          .reduce((n, it) => n + [...it.ctx.anyPick.values()].filter(q => q && q.opp && gameOf(q) === gameOf(p)).length, 0);
        const left = p => { const h = gameOf(p); return h && h.you ? h.you.life - aimed(p) : 1; };
        if (amt > 0 && (gameOf(first).you || {}).life > 0 && aimed(first) > 0 && left(first) <= 0) { const alt = players.filter(p => p !== first && left(p) > 0).sort((a, b) => left(a) - left(b))[0]; if (alt) first = alt; }
      }
      /* a210 game 28 (Fire Magic's 3 to each creature: 42 Toralf, God of Fury triggers, 2 excess damage each to "any other target", all at one
         opponent on 31 life; the 27 after the 16th fizzled): the damage any of our spells and abilities on the stack already aim at a player,
         as announced (effects.js ctx.anyDmg); a player that much kills is passed over for the one closest to dying */
      if (first && first.opp && g.table && !spec.divided) {
        const gameOf = p => (p.opp && (p.opp.game || p.opp)) || null;
        const pend = p => g.table.stack.reduce((n, it) => { if (!it || it.g !== g || it.ctx === ctx || !it.ctx || !it.ctx.anyPick || !it.ctx.anyDmg) return n;
          for (const [k, q] of it.ctx.anyPick) if (q && q.opp && gameOf(q) === gameOf(p)) n += it.ctx.anyDmg.get(k) || 0; return n; }, 0);
        const left = p => { const h = gameOf(p); return h && h.you ? h.you.life - pend(p) : 1; };
        if ((gameOf(first).you || {}).life > 0 && left(first) <= 0) { const alt = players.filter(p => p !== first && left(p) > 0).sort((a, b) => left(a) - left(b))[0]; if (alt) first = alt; }
      }
      /* v302 game 65 (Boros Charm's "4 damage to target player or planeswalker" at Teval, whose Glacial Chasm prevents all damage that
         would be dealt to them, beside two opponents it would reach): a player all of whose damage a standing shield of theirs prevents is passed over for one it reaches (a one-time,
         partial or redirecting shield is not this) */
      if (first && first.opp && players.length > 1) {
        const PV = require('./prevent'), gameOf = p => (p.opp && (p.opp.game || p.opp)) || null;
        const shut = p => { const h = gameOf(p); if (!h || !h.you) return false; try { return PV.standing(g).some(sh => sh.h === h && sh.rd.amount === 'all' && sh.rd.to && sh.rd.to.k === 'you' && !sh.rd.redirect && !sh.rd.then && !sh.rd.from && sh.rd.combat == null) && PV.apply(g, Math.max(1, per || 1), (ctx && ctx.src) || null, { pl: h }, { peek: true }) <= 0; } catch (_) { return false; } };
        if (shut(first)) { const alt = players.find(p => p !== first && !shut(p)); if (alt) first = alt; }
      }
      if (first && out.length < spec.n && (!spec.divided || left > 0 || out.length < (spec.min || 0))) out.push(first);
      for (const p of players) if (out.length < (spec.min || 0) && !out.includes(p)) out.push(p);
      // (a831 game 29: Lightning Bolt, tripled by City on Fire, its every opponent and their creatures out of reach, aimed at our own Rose
      // Room Treasurer over an Iron Myr): the minimum is filled from the others' permanents first, then ours that live through it, then
      // ours worth least
      { const amt = per > 0 ? per : 1, h0 = o => o.home || g;
        const lives = o => { const h = h0(o); try { return h.isCreature(o) ? (h.hasKw(o, 'indestructible') || h.chars(o).toughness - (o.damage || 0) > amt) : !((o.counters || {}).loyalty > 0 || (o.counters || {}).defense > 0) || ((o.counters || {}).loyalty || (o.counters || {}).defense || 0) > amt; } catch (_) { return false; } };
        const rank = p => !p.obj ? 0 : h0(p.obj) !== g ? 0 : lives(p.obj) ? 1 : 2;
        const worth = p => (p.obj && h0(p.obj) === g ? (p.obj.def.isLand ? 4 : threat(g, p.obj)) : 0);
        const fill = cs0.filter(p => !p.self).map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || (rank(a.p) ? worth(a.p) - worth(b.p) : 0) || a.i - b.i).map(x => x.p);
        for (const p of fill) if (out.length < (spec.min || 0) && !out.includes(p)) out.push(p); }
      return out.slice(0, spec.n);
    },
    /** 616.1: damage dealt to this player (or a permanent of theirs) with several replacements: the lesser. */
    chooseDamageOrder(g, opts) { return Math.min(...opts); },
    /**
     * A counter kind from `kinds`: "enters with your choice of …" (Denry Klin), "choose a counter on …" (why 'another': a
     * kind to add one more of), "move a counter" (why 'move'). On its own permanent (or itself) the AI wants more of the
     * good kinds; from an opponent's it takes the good kinds; a +1/+1 counter when it is one of them.
     */
    chooseCounterKind(g, src, kinds, why) {
      const mine = !src || !src.def || (src.home || g) === g;
      if (why === 'move' && mine) { const bad = kinds.find(k => COUNTERS_BAD.has(k)); if (bad) return bad; }
      // (why 'remove': one to take off its own permanent: a harmful one, then any but +1/+1 and loyalty)
      if (why === 'remove' && mine) return kinds.find(k => COUNTERS_BAD.has(k)) || kinds.find(k => k !== '+1/+1' && k !== 'loyalty') || kinds[0];
      const good = kinds.filter(k => !COUNTERS_BAD.has(k));
      if (why === 'another' && !mine) return kinds.find(k => COUNTERS_BAD.has(k)) || kinds[0];
      return good.includes('+1/+1') ? '+1/+1' : good.includes('loyalty') ? 'loyalty' : good[0] || kinds[0];
    },
    /**
     * "Move any number of counters from A onto B" (Resourceful Defense, Slippery Bogbonder): which of `have` ([[kind, n]…],
     * on `from`) to move onto `to`: every good one onto its own permanent; the harmful ones only onto an opponent's.
     */
    chooseCountersToMove(g, from, to, have, src) {
      const toFoe = !!to && (to.home || g) !== g;
      return have.filter(([k]) => (toFoe ? COUNTERS_BAD.has(k) : !COUNTERS_BAD.has(k)));
    },
    /**
     * "Choose a counter on target permanent or player. Give it another counter of that kind" (Animation Module, Maulfist
     * Revolutionary): its own permanent with the most good counters, else an opponent's with the most harmful ones, else
     * itself (energy, experience), else an opponent with poison. With orRemove (Quarry Hauler, Clockspinning) an opponent's
     * permanent with good counters will do too (one is removed). Returns a permanent or a Game (a player).
     */
    chooseCounterTarget(g, perms, players, src, orRemove) {
      const score = o => { if (o.zone === 'exile') return 1; const mine = (o.home || g) === g; let v = 0;   // (a suspended card: off its owner's, on an opponent's)
 for (const [k, c] of Object.entries(o.counters || {})) if (c > 0) v += (mine ? !COUNTERS_BAD.has(k) : COUNTERS_BAD.has(k) || !!orRemove) ? 1 : -1; return v; };
      const best = perms.slice().sort((a, b) => score(b) - score(a))[0];
      if (best && score(best) > 0) return best;
      if (players.includes(g) && Object.entries(g.you.pcounters || {}).some(([k, v]) => v > 0 && k !== 'rad')) return g;
      const foe = players.find(h => h !== g && h.you.poison > 0);
      return foe || best || players[0] || null;
    },
    /** "Put another counter of that kind on it or remove one from it" (Quarry Hauler): add good kinds on its own permanents and harmful ones on an opponent's. */
    chooseAddOrRemove(g, o, kind, src) { if (o.zone === 'exile') return g.you.exile.includes(o) ? 'remove' : 'add'; const mine = (o.home || g) === g; return mine === !COUNTERS_BAD.has(kind) ? 'add' : 'remove'; },
    /** Read ahead (702.155): the chapter to start at — the first, unless a later one is worth more on its own (here: the first). */
    chooseReadAhead(g, saga, last) { return 1; },
    /**
     * Riot (702.136): haste when it can attack this turn and it matters (our turn before combat, an opponent to attack, a
     * creature with power that can attack and lacks haste); otherwise the +1/+1 counter (it lasts).
     */
    chooseRiot(g, obj) {
      const T = g.table, mine = T ? T.active === g : true;
      const before = g.phase === 'main1' || g.phase === 'upkeep' || g.phase === 'draw' || g.phase === 'untap';
      const canSwing = !g.hasKw(obj, 'haste') && !g.hasKw(obj, 'defender') && !obj.def.cantAttack && g.chars(obj).power > 0 && (!T || g.livingOpps().length > 0);
      return mine && before && canSwing ? 'haste' : 'counter';
    },
    /**
     * Harmonize (702.180, K7b): tap the creature with the greatest power among those with nothing else to do this turn — on
     * our own turn, one that cannot attack now (summoning sick without haste, defender) or any once combat is over; never a
     * mana creature with power under 2 (its mana is worth as much); never on another player's turn (a blocker). None when no
     * creature has power above 0 (no saving).
     */
    chooseHarmonize(g, obj, cands, cost) {
      const T = g.table, mine = T ? T.active === g : true;
      if (!mine) return null;
      const late = g.phase === 'main2' || g.phase === 'end';
      const mana = new Set(g.sources().map(s => s.obj));
      const idle = cands.filter(o => { const p = g.chars(o).power; return p > 0 && !(mana.has(o) && p < 2) && (late || (o.sick && !g.hasKw(o, 'haste')) || g.hasKw(o, 'defender') || o.def.cantAttack); });
      return idle.sort((a, b) => g.chars(b).power - g.chars(a).power)[0] || null;
    },
    /** Umbra armor with a regeneration shield too (616.1): keep the Aura and regenerate when it can. */
    chooseUmbra(g, obj, auras, canRegen) { return canRegen ? null : auras[0]; },
    /**
     * Several replacement or prevention effects apply to one event (616.1): which first? `options` are their labels, in the
     * order the AI would apply them; returns an index. (prevent.js, Game#move, Game#draw)
     */
    chooseReplacement(g, info, options) { return 0; },
    /** "A source of your choice" (a prevention shield, 609.7): the opposing source that threatens most. */
    chooseSource(g, cands, ctx) {
      const foe = cands.filter(o => o.home && o.home !== g), pow = o => (o.zone === 'battlefield' && o.home && o.home.isCreature(o) ? o.home.chars(o).power : 0);
      const pool = foe.length ? foe : cands;
      return pool.slice().sort((a, b) => (b.attacking ? 100 : 0) + (b.zone !== 'battlefield' ? 50 : 0) + pow(b) - ((a.attacking ? 100 : 0) + (a.zone !== 'battlefield' ? 50 : 0) + pow(a)))[0] || null;
    },
    /** Join forces: the player who cast it pays everything it can; another seat pays nothing (it would feed everyone). */
    chooseJoinForces(g, src, max, caster) { return g === caster ? max : 0; },
    /** T69: a vote (701.38; effects.js voteAt). A choice: each option scored by what its sentences do (harm, cards, things); the
     *  caster votes for the most, another seat for the least. An object: the caster's opponents' best permanent (highest mana
     *  value), another seat avoids its own permanents and votes for the caster's or another player's. */
    chooseVote(g, src, v) {
      const me = g === v.caster;
      // T326 (Custodi Squire): a card in the caster's graveyard: the caster votes for the best, an opponent for the least
      if (v.kind === 'object' && v.cands.length && v.cands.every(o => o.zone === 'graveyard')) { const by = v.cands.slice().sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0)); return me ? by[0] : by[by.length - 1]; }
      if (v.kind === 'object') {
        const pool = v.cands.filter(o => (o.home || g) !== g), list = pool.length ? pool : v.cands;
        const notCaster = me ? list : (list.filter(o => (o.home || g) === v.caster).length ? list.filter(o => (o.home || g) === v.caster) : list);
        return notCaster.slice().sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0))[0];
      }
      const t = String(v.text || '').toLowerCase(), esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // T326 (Elrond of the White Council): "For each <opt> vote, the voter chooses a creature they control. You gain control of each
      // creature chosen this way …": the sentence after it is that option's (joined); the caster's own such vote takes nothing (worth 0)
      const sens = t.split(/(?<=\.)\s+/).reduce((L, x) => { if (L.length && /^you gain control of each creature chosen this way\b/.test(x) && /\bthe voter chooses a creature they control\.$/.test(L[L.length - 1])) L[L.length - 1] += ' ' + x; else L.push(x); return L; }, []);
      const score = o => { let sc = 0; for (const sen of sens) if (!(me && new RegExp('\\b' + esc(o) + ' vote, the voter chooses a creature they control\\b').test(sen)) && new RegExp('\\b(?:' + esc(o) + ') (?:vote|gets more votes)|\\bwho chose (?:' + esc(o) + ')\\b').test(sen)) {   // (T344: a choice round)
        if (/\b(?:destroy|sacrifices?|loses?|discards?|damage|extra turn|gain control|exile)\b/.test(sen)) sc += 3;
        if (/\bdraws?\b/.test(sen)) sc += 2;
        if (/\b(?:treasures?|tokens?|counters?|life|investigate|search)\b/.test(sen)) sc += 1; }
        if (/\bor the vote is tied\b/.test(t) && new RegExp('\\b' + esc(o) + ' gets more votes or the vote is tied').test(t)) sc += 0.5;
        return sc; };
      const sorted = v.opts.slice().sort((a, b) => score(b) - score(a));
      return me ? sorted[0] : sorted[sorted.length - 1];
    },
    /** T69: "While voting, you may vote an additional time": yes. */
    chooseVoteExtra() { return true; },
    /** P48c: "choose odd or even" (read/choose.js kind 'parity'). own (Ashling's Prerogative: that quality gets haste): the parity of
     *  most of our creature cards; otherwise (Twins of Discord: can't block, Lavabrink Venturer: protection, Gollum: their spells)
     *  the parity of most of the opponents' permanents, their creatures when the choice stops blockers. */
    /** T245: "Choose land or nonland" (Abundant Harvest): a land while short of lands (fewer than 5 on the battlefield and in hand), else a nonland. */
    chooseLandOrNonland(g, src) {
      const lands = g.bf.filter(o => o.def.isLand).length + g.you.hand.filter(o => o.def.isLand).length;
      return lands < 5 ? 'land' : 'nonland';
    },
    chooseParity(g, src, c) {
      const n = { odd: 0, even: 0 }, add = o => { n[(o.def.mv || 0) % 2 ? 'odd' : 'even']++; };
      if (c && c.own) { for (const o of g.you.library.concat(g.you.hand, g.bf)) if (o.def.isCreature) add(o); }
      else for (const h of g.table ? g.livingOpps().map(p => p.game) : []) for (const o of h.bf) if (!o.def.isLand && (!(c && c.blockers) || h.isCreature(o))) add(o);
      return n.odd > n.even ? 'odd' : 'even';
    },
    /** T344: "Each player secretly chooses a number 0 or greater" (Wheel of Misfortune): the highest bidders take that much damage,
     *  everyone above the lowest wheels their hand. A thin hand wants the new seven (1, rarely the highest); otherwise 0. */
    chooseBid(g, src, offer) {
      // a204 (Itazura, Lingering Wick: offer.cards): the highest number takes that much damage and may cast one of the cards free:
      // 1 for a spell worth casting (mana value 3 or more) with life to spare, else 0
      if (offer && offer.cards) return g.you.life > 12 && offer.cards.some(o => !o.def.isLand && (o.def.mv || 0) >= 3 && !(g.pilot.priority && g.pilot.priority(g, o) <= 0)) ? 1 : 0;
      return g.you.hand.length <= 2 && g.you.life > 6 ? 1 : 0;
    },
    /** trip3 (Rites of Initiation: "Discard any number of cards at random. Creatures you control get +1/+0 … for each card discarded
     *  this way"): the whole hand when two or more creatures can still attack this turn, else none. */
    chooseRandomDiscardN(g, n, src) {
      const myTurn = !g.table || g.table.active === g, beforeCombat = !g.combat && /^main1|^upkeep|^draw|^main$/.test(g.phase || 'main1');
      const able = g.bf.filter(o => g.isCreature(o) && !o.tapped && (!o.sick || g.hasKw(o, 'haste')) && !g.cantAttackWhy(o)).length;
      return myTurn && beforeCombat && able >= 2 ? n : 0;
    },
    chooseNumber(g, src, lo, hi) {
      // c5c34c (By Invitation Only "Each player sacrifices that many creatures of their choice"): each player loses their weakest that
      // many; the number that costs the opponents the most against what it costs me (mine count 1.2 each)
      if (/\beach player sacrifices that many creatures\b/i.test(String((src && src.def && src.def.text) || ''))) {
        const seats = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
        const vals = seats.map(h => ({ me: h === g, v: h.bf.filter(o => o.zone === 'battlefield' && (o.home || h) === h && h.isCreature(o)).map(o => threat(h, o) + 1).sort((a, b) => a - b) }));
        let best = lo, bestV = 0;
        for (let k = Math.max(lo, 1); k <= hi; k++) { const v = vals.reduce((s, x) => s + (x.me ? -1.2 : 1) * x.v.slice(0, k).reduce((a, b) => a + b, 0), 0); if (v > bestV) { bestV = v; best = k; } }
        return best;
      }
      // T326 (Void): "Destroy all artifacts and creatures with mana value equal to that number": the mana value that costs the
      // opponents the most and me the least (their artifacts and creatures +1 each, mine -1.2)
      if (/\bdestroy all artifacts and creatures with mana value equal to that number\b/i.test(String((src && src.def && src.def.text) || ''))) {
        const ps = g.bf.concat(g.table ? g.foreignBf() : []).filter(o => o.zone === 'battlefield' && ((o.home || g).isCreature(o) || o.def.types.has('artifact')) && !(o.home || g).hasKw(o, 'indestructible'));
        let best = lo, bestV = -Infinity;
        for (let k = lo; k <= Math.min(hi, 16); k++) { const v = ps.filter(o => (o.def.mv || 0) === k).reduce((s, o) => s + (o.home && o.home !== g ? 1 : -1.2) * (threat(g, o) + 1), 0); if (v > bestV) { bestV = v; best = k; } }
        return best;
      }
      // (u mix2xx, 14 casts: Squall, Gunblade Duelist's "As Squall enters, choose a number" chose 0, and its "if any of those creatures have
      // power or toughness equal to the chosen number" never fired; Nyota Uhura, Communications' "Whenever an opponent casts a spell with
      // mana value equal to the chosen number" the same): a number matched against our creatures' power / toughness is the one most of
      // our creatures (on the battlefield and in hand) have; one matched against the opponents' spells' mana value, the commonest among
      // their nonland cards seen (battlefield and graveyards), else 2
      { const t = String((src && src.def && src.def.text) || ''), mode = xs => { const c = new Map(); for (const x of xs) if (Number.isFinite(x) && x >= lo && x <= hi) c.set(x, (c.get(x) || 0) + 1); let b = null, bn = 0; for (const [k, n] of c) if (n > bn || (n === bn && k > b)) { b = k; bn = n; } return b; };
        if (/\b(?:power or toughness|power|toughness) equal to the chosen number\b/i.test(t)) {
          const ours = g.bf.filter(o => o.zone === 'battlefield' && g.isCreature(o) && o !== src).flatMap(o => { const c = g.chars(o); return [c.power, c.toughness]; })
            .concat(g.you.hand.filter(o => o.def.isCreature).flatMap(o => [o.def.basePower, o.def.baseToughness]));
          const b = mode(ours); return b != null ? b : Math.max(lo, Math.min(hi, 2)); }
        if (/\bopponent casts an? (?:[a-z]+ )?spell with mana value equal to the chosen number\b/i.test(t)) {
          const seen = (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).flatMap(h => h.bf.concat(h.you.graveyard)).filter(o => o.def && !o.def.isLand && !o.isToken).map(o => o.def.mv || 0);
          const b = mode(seen); return b != null ? b : Math.max(lo, Math.min(hi, 2)); } }
      const all = g.bf.concat(g.table ? g.foreignBf() : []).filter(o => (o.home || g).isCreature(o) && !(o.home || g).hasKw(o, 'indestructible'));
      let best = hi, bestV = -Infinity;
      for (let k = lo; k <= hi; k++) {
        const v = all.filter(o => (o.home || g).chars(o).power >= k).reduce((s, o) => s + (o.home && o.home !== g ? 1 : -1.2) * (threat(g, o) + 1), 0);
        if (v > bestV) { bestV = v; best = k; }
      }
      return best;
    },
    /** "You may pay any amount of {R}" (Leyline Tyrant): all of it — the mana is otherwise unspent at a death. */
    chooseManaAmount(g, src, color, max) { return max; },
    /** "You may pay {X}. When you do, …" (Rose Room Treasurer): how much X (0 = decline). The AI pays all it can. */
    choosePayX(g, src, max, why) { return max; },
    /** T140: "You may pay {1}{W} any number of times" (Intrepid Adversary): how many times. The AI pays all it can. */
    choosePayTimes(g, src, cost, max) { return max; },
    /** Restless Vinestalk: whose creature gets base P/T p/t this turn — the opponents' biggest it shrinks, else nothing. */
    /** "Transform any number of …" (Tovolar): which of them turn — all of them. */
    chooseTransforms(g, cands, src) { return cands.slice(); },
    /**
     * P23: the target(s) of an effect that changes what a permanent is (read/change_type.js). info: { harm, upTo, src, pt }.
     * A change that hurts (abilities lost, a small base size, "isn't a creature") goes on the opponents' most dangerous
     * permanent; one that helps (a land or artifact made a creature, a type added) on its own, untapped ones first.
     */
    chooseShapeTargets(g, cands, n, info) {
      const foreign = o => !!(o.home && o.home !== g);
      // house C22 (Abigale aimed at an opponent's vanilla creature): "loses all abilities" takes nothing from a creature with none.
      // With keyword counters after it, one of our own creatures with no abilities gains them; else an opponent's creature that
      // has abilities to lose; else none (an "up to" target)
      if (info && info.loseAbi) {
        const bare = o => { const d = o.def; return !(d.triggers || []).length && !(d.activated || []).length && !(d.statics || []).length && !(d.manaAbilities || []).length && !((o.home || g).chars(o).keywords || new Set()).size; };
        const own = info.givesKw ? cands.filter(o => !foreign(o) && g.isCreature(o) && bare(o)).sort((a, b) => g.chars(b).power - g.chars(a).power) : [];
        if (own.length) return own.slice(0, n);
        if (info.harm && !info.pt) { const t = cands.filter(o => foreign(o) && !bare(o)).sort((a, b) => threat(g, b) - threat(g, a)); if (t.length || info.upTo) return t.slice(0, n); }
      }
      if (info && info.harm) {
        const size = o => { const ch = (o.home || g).chars(o); return (ch.power || 0) + (ch.toughness || 0); };
        const theirs = cands.filter(foreign).sort((a, b) => (threat(g, b) - threat(g, a)) || (size(b) - size(a)));
        return theirs.slice(0, n);
      }
      const mine = cands.filter(o => !foreign(o));
      // only a base size is set ("has base power and toughness 3/3"): an opponent's creature it shrinks, else one of its own it grows
      if (info && info.onlyPT && typeof info.pt.p === 'number' && typeof info.pt.t === 'number') {
        const size = o => { const ch = (o.home || g).chars(o); return (ch.power || 0) + (ch.toughness || 0); }, to = info.pt.p + info.pt.t;
        const shrink = cands.filter(o => foreign(o) && size(o) > to).sort((a, b) => size(b) - size(a));
        if (shrink.length) return shrink.slice(0, n);
        return mine.filter(o => size(o) < to).sort((a, b) => (size(a) - size(b)) || (threat(g, b) - threat(g, a))).slice(0, n);
      }
      // a land or artifact made a creature: one that is not a creature yet; a tapped basic land first (its mana is spent, and
      // the lands that still make mana stay out of combat). Made one only until end of turn, a tapped one can't attack or block:
      // an untapped one, one that has been here since the turn began first (a305 game 9: Destiny Spinner animated the tapped
      // Plains that paid for it, three times, and none attacked)
      if (info && info.animate) {
        const basic = o => (o.def.supertypes && o.def.supertypes.has('basic') ? 1 : 0);
        const pool = mine.filter(o => !g.isCreature(o));
        const tap = info.eot ? (o => (o.tapped ? 0 : 2) + (o.sick ? 0 : 1)) : (o => (o.tapped ? 1 : 0));
        return (pool.length ? pool : mine).sort((a, b) => (tap(b) - tap(a)) || (basic(b) - basic(a))).slice(0, n);
      }
      mine.sort((a, b) => ((a.tapped ? 1 : 0) - (b.tapped ? 1 : 0)) || ((a.sick ? 1 : 0) - (b.sick ? 1 : 0)));
      // (house playtest A15) a target that must be chosen (601.2c) and can only be another player's: theirs, the biggest threat first
      if (!mine.length && info && !info.upTo && !info.animate && cands.length) return cands.slice().sort((a, b) => threat(g, b) - threat(g, a)).slice(0, n);
      return mine.slice(0, n);
    },
    /** Unstable Glyphbridge, The Eternal Wanderer, Tragic Arrogance (T179: any kind): which permanent of `h`'s survives — your best, an opponent's least. */
    /** "You may choose a creature. ... each creature not chosen this way" (Thunderwave): your best creature, or none. */
    chooseSparedAny(g, cands) {
      const mine = cands.filter(o => (o.home || g) === g && !o.stolen);
      return mine.length ? this.chooseKeep(g, mine) : null;
    },
    chooseSpared(g, h, cands) {
      if (h === g) return this.chooseKeep(g, cands);
      return cands.slice().sort((a, b) => threat(g, a) - threat(g, b))[0] || null;
    },
    /**
     * Slaughter the Strong: the creatures kept, total power at most `cap` (every other one is sacrificed). The set worth the
     * most (keepValue below: commander first, then size and abilities); exact search up to 16 creatures, else by value per power.
     */
    chooseKeepPower(g, cs, cap) {
      const pw = o => g.chars(o).power, v = o => keepVal(g, o);
      if (cs.length <= 16) {
        let best = [], bv = 0;
        for (let mask = 1; mask < (1 << cs.length); mask++) {
          let p = 0, val = 0; const pick = [];
          for (let i = 0; i < cs.length; i++) if (mask & (1 << i)) { p += pw(cs[i]); val += v(cs[i]); pick.push(cs[i]); }
          if (p <= cap && val > bv) { bv = val; best = pick; }
        }
        return best;
      }
      const out = []; let p = 0;
      for (const o of cs.slice().sort((a, b) => v(b) / Math.max(1, pw(b)) - v(a) / Math.max(1, pw(a)))) if (p + pw(o) <= cap) { out.push(o); p += pw(o); }
      return out;
    },
    /** "Sacrifice three artifact tokens with different names": one of each name, the least worth keeping of that name (tapped, then a Food before a Clue). */
    chooseSacDistinct(g, cands, n) {
      const worth = o => keepVal(g, o) + (o.tapped ? -1 : 0);
      const byName = new Map();
      for (const o of cands) { const b = byName.get(o.def.name); if (!b || worth(o) < worth(b)) byName.set(o.def.name, o); }
      return [...byName.values()].sort((a, b) => worth(a) - worth(b)).slice(0, n);
    },
    /**
     * Fabrication Foundry: which other artifacts to exile (total mana value X) to return an artifact card with mana value X or
     * less. The best artifact card in the graveyard it can reach (by mana value), then the cheapest set of artifacts (least
     * worth keeping, tokens first) whose total reaches its mana value; none worth it: the cheapest single one.
     */
    chooseExileArtX(g, cands, src) {
      const worth = o => (o.isToken ? 0 : 2 + (o.def.mv || 0)) + (g.sources().some(s => s.obj === o) ? 2 : 0);
      const most = cands.reduce((n, o) => n + (o.def.mv || 0), 0);
      const goal = g.you.graveyard.filter(o => o.def.types.has('artifact') && (o.def.mv || 0) <= most).sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0))[0];
      if (!goal) return cands.slice().sort((a, b) => worth(a) - worth(b)).slice(0, 1);
      const need = goal.def.mv || 0;
      let best = null, bw = Infinity;
      const xs = cands.slice(0, 14);
      for (let mask = 1; mask < (1 << xs.length); mask++) {
        let mv = 0, w = 0; const pick = [];
        for (let i = 0; i < xs.length; i++) if (mask & (1 << i)) { mv += xs[i].def.mv || 0; w += worth(xs[i]); pick.push(xs[i]); }
        if (mv >= need && w < bw) { bw = w; best = pick; }
      }
      return best || cands.slice(0, 1);
    },
    /**
     * Proliferate (701.34a): which permanents and players get one more counter of each kind they have. Its own permanents
     * whose counters help it, opponents' permanents whose counters only hurt them, its own player counters other than
     * poison, and opponents' poison.
     */
    chooseProliferate(g, perms, players) {
      const HARM = new Set(['-1/-1', 'stun', 'age', 'doom', 'bounty', 'blight', 'fade', 'time', 'depletion', 'slumber', 'ice', 'pressure', 'infection', 'rot']);
      const kinds = o => Object.entries(o.counters || {}).filter(([, v]) => v > 0).map(([k]) => k);
      const mine = o => !g.isForeign(o);
      return {
        perms: perms.filter(o => { const ks = kinds(o); return mine(o) ? ks.some(k => !HARM.has(k)) && !ks.includes('-1/-1') : ks.every(k => HARM.has(k)); }),
        players: players.filter(h => (h === g ? Object.entries(h.you.pcounters || {}).some(([k, v]) => v > 0 && k !== 'poison' && k !== 'rad') && !(h.you.poison > 0) : (h.you.poison || 0) > 0 || ((h.you.pcounters || {}).rad || 0) > 0)),   // (house C31: an opponent's rad counters are worth one more, as poison is)
      };
    },
    /** "For each kind of counter on target permanent or player, another counter of that kind" (Powerful Broker): a poisoned
     *  opponent first, then its own permanent with the most helpful counters, else nothing worth doing (null). */
    chooseCounterBoost(g, perms, seats) {
      const HARM = new Set(['-1/-1', 'stun', 'age', 'doom', 'bounty', 'blight', 'fade', 'time', 'depletion', 'slumber', 'ice', 'pressure', 'infection', 'rot']);
      const opp = seats.find(h => h !== g && (h.you.poison || 0) > 0);
      if (opp) return opp;
      const good = o => Object.entries(o.counters || {}).filter(([k, v]) => v > 0 && !HARM.has(k)).reduce((n, [, v]) => n + v, 0);
      const mine = perms.filter(o => !g.isForeign(o) && good(o) > 0 && !((o.counters || {})['-1/-1'] > 0)).sort((a, b) => good(b) - good(a));
      if (mine[0]) return mine[0];
      return seats.includes(g) && Object.entries(g.you.pcounters || {}).some(([k, v]) => v > 0 && k !== 'poison' && k !== 'rad') && !(g.you.poison > 0) ? g : null;
    },
    /** Time travel (701.55a), for one card: a suspended card comes sooner (remove); a permanent keeps its time counters
     *  working longer (add: vanishing lasts, Rotating Fireplace makes more mana). */
    chooseTimeTravel(g, o) { return o.zone === 'exile' ? 'remove' : 'add'; },
    /** Craft: the default set (graveyard cards first, then tokens, then the cheapest permanents; the minimum number). */
    chooseCraft(g, obj, spec, cands, dflt) { return dflt; },
    /** "Each player chooses three nonland permanents they control" / "Choose up to one creature" (any controller: opts.any):
     * the n it keeps, most valuable first; with `any`, only its own (an opponent's creature is not worth sparing). */
    chooseKeepN(g, cs, n, src, opts) {
      const pool = opts && opts.any ? cs.filter(o => !g.isForeign(o)) : cs;
      // T120: permanents are ranked as the sacrifice chooser ranks them (most valuable kept); keepValue is a HAND value (what
      // it would cost to cast now) and kept Llanowar Elves over Shivan Dragon (Single Combat, Divine Reckoning)
      if (pool.length && pool.every(o => o.zone === 'battlefield')) { const r = (this.chooseSacrifice(g, pool, pool.length) || []).filter(o => pool.includes(o)); if (r.length === pool.length) return r.slice().reverse().slice(0, n); }
      return pool.slice().sort((a, b) => keepValue(g, b) - keepValue(g, a)).slice(0, n);
    },
    chooseKeep(g, cs) {
      const mortal = cs.filter(o => !g.hasKw(o, 'indestructible'));
      const pool = mortal.length ? mortal : cs;
      const val = o => { const ch = g.chars(o), d = o.def; return (o.isCommander ? 40 + 6 * g.you.commanderCasts : 0) + ch.power + ch.toughness
        + 3 * (d.triggers.length + d.activated.length + d.statics.length + d.manaAbilities.length) + (o.isToken ? -2 : 0); };
      return pool.slice().sort((a, b) => val(b) - val(a))[0];
    },
    /** How much the pilot wants this card in hand (the hand-management value). */
    cardValue(g, obj) { return keepValue(g, obj); },
    /** Would the pilot cast this at all (worth a free cast)? */
    wouldCast(g, obj) { return priority(g, obj) > 0; },
    /** Cast what cascade hit? Yes, unless it would do nothing now (a counterspell with nothing to counter…). */
    // (a631 g71, Boltwave cascaded off Deadly Rollick at 3 life into an opponent's Roiling Vortex, "if no mana was spent to cast it, …
    // deals 5 damage to that player": dead): the free cast's gates first (freeCastGate)
    castCascade(g, obj) { if (this.freeCastGate && this.freeCastGate(g, obj)) return false; return obj.def.isPermanent || priority(g, obj) > 0; },
    // the last time counter is off a suspended card: cast it (it was suspended to be cast)
    // (house77, Ancestral Vision off suspend at Jhoira's 3 life: "draw three cards" under an opponent's Razorkin Needlehead and Ghyrson
    // Starn): the may of a suspended (or ticked-off) card meets the cast gates
    castSuspended(g, obj) { return !castGate(g, obj); },
    /** a306 seed-66306 g13: what one creature of ours dying costs us now (Game#sourcesFor: no sacrifice of a creature for mana while it costs life) */
    deathTollNow(g) { return deathToll(g, null) + ownDeathToll(g); },   // (a339 g14: an opponent's Massacre Wurm, "that player loses 2 life", too)
    /** a331 g38 (Sephiroth, Fabled SOLDIER's "you may sacrifice another creature. If you do, draw a card" at 2 life under an opponent's
     *  Sephiroth emblem and Orcish Bowmasters): what an optional sacrifice of k creatures and its "if you do" draws cost us now */
    sacTollNow(g, k, draws) { if (!g.table || lossMoot(g)) return 0; let t = 0; try { t = k * (deathToll(g, null) + ownDeathToll(g)) + (draws > 0 ? draws * drawToll(g) : 0); } catch (_) { t = 0; } return t; },
    /** tw (Circular Logic by madness, aimed at its own Archmage's Charm): a madness counterspell only with an opponent's spell on the
     *  stack; any other madness card as before (Game#discard madness) */
    madnessOk(g, obj) { return !(counterEffect(obj.def) && !(g.table && g.table.stack.some(it => it.kind === 'spell' && it.g !== g && it.obj && it.obj.zone === 'stack'))); },
    /** Spree: the modes worth their extra cost ("+ {1} —"), best first, as far as the spare mana goes. */
    chooseSpree(g, obj, e, spare, opt) {
      const costs = g.spreeCosts(obj.def, e);
      const one = !!(opt && opt.one);   // tiered: exactly one mode (702.183)
      // tw a301 game 23 (Great Train Heist on turn 2 with no creature: "+ {R} — Choose target opponent. Whenever a creature you control
      // deals combat damage to that player this turn, create a tapped Treasure token"): a mode that only pays off this turn's combat
      // damage by our creatures is worth nothing on another player's turn, after combat, or with no creature of ours to attack
      const combatPayoff = o => o.length && o.every(x => x && /^whenever (?:a|one or more) creatures? you control deals? combat damage\b[^.]*\bthis turn$/i.test(String((x.condition && x.condition.text) || '').trim()));
      const hitsThisTurn = () => !!g.table && g.table.active === g && ((g.phase === 'main1' || g.phase === 'upkeep' || g.phase === 'draw') ? g.bf.some(c => (c.home || g) === g && c.zone === 'battlefield' && g.isCreature(c) && !c.phasedOut && canAttack(g, c) && g.chars(c).power > 0)
        : g.phase === 'combat' ? !!(g.combat && (g.combat.attackers || []).some(c => c.zone === 'battlefield' && g.chars(c).power > 0)) : false);
      const opts = e.modes.options.map((o, i) => {
        const c = costs[i];
        if (c && combatPayoff(o) && !hitsThisTurn()) return { i, c, v: 0 };
        return { i, c, v: c ? effects.estimate(g, o, { src: obj, spell: true }) + (removalHits(g, o, obj) ? 1 : 0) : -Infinity };   // T120: see removalHits
      });
      if (opts.some(o => !o.c)) { g.skip(obj.def.name, 'spree mode cost unreadable (never cast)'); return null; }
      const picks = [], cost = { generic: 0, pips: [] };
      let left = spare;
      for (const o of opts.filter(o => o.v > 0.5).sort((a, b) => b.v - a.v)) {
        const n = o.c.generic + o.c.pips.length;
        if (n > left || (one && picks.length)) continue;
        left -= n; picks.push(o.i); cost.generic += o.c.generic; cost.pips.push(...o.c.pips);
      }
      // tiered: one mode must be chosen; when the estimate cannot tell them apart, the dearest one it can pay whose target is there
      if (one && !picks.length) {
        const legal = effects.legalModes(g, e, { src: obj, spell: true }) || opts.map(o => o.i);
        const o = opts.filter(o => legal.includes(o.i) && o.c.generic + o.c.pips.length <= spare).sort((a, b) => (b.c.generic + b.c.pips.length) - (a.c.generic + a.c.pips.length))[0];
        if (o) { picks.push(o.i); cost.generic += o.c.generic; cost.pips.push(...o.c.pips); }
      }
      return { picks: picks.sort((a, b) => a - b), cost };
    },
    /** house C57, C42: a "you may attach it to …" move. A hostile Aura (it shuts its creature down or hurts it) goes only onto an
     *  opponent's creature; a helpful Aura or an Equipment only onto our own, and off one of our creatures only onto a better one
     *  (Ajani's Chosen moved Rancor off a 69/69 onto its 2/2 Cat token). */
    wantsAttach(g, w, host) {
      if (!w || !host || !w.def) return true;
      const mine = (host.home || g) === g;
      if (w.def.isAura && (hurtsHost(w.def) || shutsDown(w.def))) return !mine;
      if (!mine) return false;
      const cur = w.attachedTo;
      if (!cur || !cur.def || cur.zone !== 'battlefield' || (cur.home || g) !== g || !(cur.home || g).isCreature(cur)) return true;
      // (each creature as it is without this Aura: printed size and +1/+1 counters, so the Aura's own bonus does not hold it where it is)
      const num = x => (x == null || isNaN(+x) ? 0 : +x), ctr = o => num((o.counters || {})['+1/+1']) - num((o.counters || {})['-1/-1']);
      const val = o => (o.isCommander ? 50 : 0) + Math.max(0, num(o.def.basePower != null ? o.def.basePower : o.def.power) + ctr(o)) + Math.max(0, num(o.def.baseToughness != null ? o.def.baseToughness : o.def.toughness) + ctr(o)) / 2;
      return val(host) > val(cur);
    },
    /** house C49: "each player may put counters on a creature they control. For each opponent who does, you gain protection from
     *  that player": the counters are taken unless the caster is the only opponent left (no attack could then reach anyone). */
    /** house C25 (Aurora Shifter paid {E}{E} to become a copy of Satya, its own commander, and died to the legend rule): a "you may
     *  pay … When you do / If you do, <copy target creature you control>" is paid only when there is a creature worth copying. */
    wantsPayFor(g, ctx, list) {
      const walk = es => (es || []).flatMap(e => (e && typeof e === 'object' ? [e].concat(walk([].concat(e.sub || [], e.then || [], e.else || []))) : []));
      // (a211 g9: Call of the Ring, "you may pay 2 life. If you do, draw a card", paid with an empty library: Sauron lost the game)
      // no payment for draws the library can't give (704.5b)
      { const dr = walk(list).filter(e => e.op === 'draw' && (!e.target || e.target.who === 'you')).reduce((k, e) => k + (e.n && e.n.kind === 'fixed' ? +e.n.value || 0 : 1), 0);
        if (dr > 0 && dr > g.you.library.length) return false; }
      // (a306 seed-99406 g33, Eye of Vecna at 1 life: "you may pay {2}. If you do, you draw a card and you lose 2 life", paid: dead):
      // no payment for our own fixed loss (and the draws' tolls) that reaches our life
      { const ws = walk(list), own = e => !e.condition && e.n && e.n.kind === 'fixed' && (!e.target || e.target.who === 'you') && !(e.target && e.target.object);
        const loss = ws.filter(e => (e.op === 'lose_life' || e.op === 'damage') && own(e)).reduce((k, e) => k + (+e.n.value || 0), 0);
        const dr = ws.filter(e => e.op === 'draw' && own(e)).reduce((k, e) => k + (+e.n.value || 0), 0);
        let dt = 0; if (dr > 0 && g.table) { try { dt = dr * drawToll(g); } catch (_) { dt = 0; } }
        if (loss + dt > 0 && loss + dt >= g.you.life && !lossMoot(g)) return false; }
      // (a305 game 38, Meathook Massacre II: "Whenever a creature you control dies, you may pay 3 life. If you do, return that card",
      // 3 life paid for each of four Harpy tokens): nothing paid to return a card that is no longer in the graveyard
      { const it = ctx && ctx.evt && ctx.evt.obj;
        if (it && it.zone !== 'graveyard' && walk(list).some(e => e.op === 'reanimate' || e.op === 'return_from_gy') && /\bif you do, (?:put|return) (?:it|that card)\b/i.test(String((ctx && ctx.abilityText) || ''))) return false; }
      // r5 game 88 (Nadir Kraken, "Whenever you draw a card, you may pay {1}. If you do, … create a 1/1 blue Tentacle creature token",
      // beside Marneus Calgar, "Whenever one or more tokens you control enter, draw a card": each payment drew the next card, paid again
      // until the library was empty): a token made for the payment draws through our token triggers; none when that nears an empty library
      { const tk = walk(list).filter(e => e.op === 'create_token' && e.token);
        if (tk.length) { let n = 0;
          for (const o of g.bf) { if (o.phasedOut || o.neutered) continue; for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'token_created' || t.controller_scope === 'opponent' || t.condition) continue;
            for (const e of r.a.effects || []) if (e && e.op === 'draw' && !e.condition && !optional(r, e) && (!e.target || e.target.who === 'you') && e.n && e.n.kind === 'fixed') n += +e.n.value || 0; } }
          n += tk.reduce((k, e) => k + grantedEtbDraws(g, e.token), 0) + (/\bcreature\b/i.test(String(tk[0].token.types || '')) ? forcedDraws(g).etb : 0);
          if (n > 0 && wouldDeck(g, n)) return false; } }
      // tw a301 game 3 (Asgardian Inspiration: "Whenever a source you control deals noncombat damage to an opponent, you may pay {2}.
      // If you do, return this card from your graveyard to your hand", three triggers from one Reckless Fireweaver ping, {2} paid
      // three times): a payment that only moves this card out of a zone it has already left buys nothing
      { const src = ctx && ctx.src, steps = walk(list).filter(e => e.op !== 'branch');
        if (src && steps.length && steps.every(e => e.target && e.target.object && e.target.object.or_self && e.target.object.zone && (e.zone_from || e.target.object.zone) === e.target.object.zone)
          && steps.every(e => src.zone !== e.target.object.zone)) return false; }
      // tw r178 g64 (Brilliant Wings: "Whenever a creature you control enters, you may pay {1}. If you do, attach this Aura to that
      // creature"): moved off its host only onto a creature worth more (the commander first, then a card over a token, then power)
      { const src = ctx && ctx.src, to = ctx && ctx.evt && ctx.evt.obj, h = src && src.zone === 'battlefield' ? src.attachedTo : null;
        // (only a move between creatures already in play: Nim Deathmantle's "return that card … and attach" is a reanimation)
        if (src && to && to.zone === 'battlefield' && (src.def.isAura || src.def.isEquipment) && walk(list).some(e => e.op === 'attach') && walk(list).every(e => e.op === 'attach' || e.op === 'branch')) {
          if (h === to) return false;
          if (h && h.zone === 'battlefield' && (h.home || g) === g && g.isCreature(h)) {
            const val = o => (o.isCommander ? 50 : 0) + (o.isToken ? 0 : 3) + Math.max(0, (o.home || g).chars(o).power);
            return val(to) > val(h); } } }
      // mix161 g1 (Rings of Brighthearth: "you may pay {2}. If you do, copy that ability" on Lightning Greaves' Equip {0}): a copy of an
      // ability that only attaches gains nothing (the object ends attached once, either way; the original then fizzles on shroud)
      if (walk(list).some(e => e.op === 'copy_spell') && g.table) {
        const ev = (ctx && ctx.evt) || {}, it = g.table.stack.slice().reverse().find(x => x.kind === 'ability' && x.g === g && !x.manaAbility && (!ev.obj || x.src === ev.obj));
        if (it && (it.effs || []).length && it.effs.every(e => e && e.op === 'attach')) return false;
        // mix183 g33 (Rings of Brighthearth copying Arcum Dagsson's "Target artifact creature's controller sacrifices it" onto the same
        // lone target, twice): a copy of a one-target ability that removes or takes its object, with no other legal object to aim at,
        // only makes the original fizzle
        const tg = it ? (it.effs || []).filter(e => e && e.target && e.target.n_targets) : [], cur = it ? effects.itemTargets(it).objs : [];
        if (tg.length === 1 && ONE_OBJ_OPS.has(tg[0].op) && cur.length === 1) {
          const f = Object.assign({}, tg[0].target.object || {}, { controller: null }), ctl = (tg[0].target.object || {}).controller;
          const others = g.bf.concat(g.foreignBf ? g.foreignBf() : []).filter(o => o !== cur[0] && o.zone === 'battlefield' && !o.phasedOut && (ctl === 'you' ? (o.home || g) === g : ctl === 'opp' ? (o.home || g) !== g : true)
            && F.matches(o.home || g, f, o, it.src) && effects.legalTarget(g, o, it.ctx));
          if (!others.length) return false;
        }
      }
      const cp = walk(list).find(e => (e.op === 'copy_permanent' || e.op === 'clone') && e.target && e.target.object && e.target.object.controller === 'you');
      if (!cp) return true;
      // (a copy of a legend of ours dies to the legend rule at once: not worth paying for)
      const src = ctx && ctx.src, cands = g.bf.filter(o => o !== src && o.zone === 'battlefield' && g.isCreature(o) && !o.phasedOut && !(o.def.isLegendary && !g.isForeign(o)));
      return (this.chooseCreatures(g, cands, 1, 'copy', ctx) || []).length > 0;
    },
    /** house C67: return our own blocked creature to hand only to save it: a card (a token returned ceases to exist) that its
     *  blockers would kill. */
    wantsBounceOwn(g, o) {
      if (!o || o.isToken || !g.isCreature(o)) return false;
      const C = g.chars(o), bl = g.blockersOf ? g.blockersOf(o) : [];
      if (C.keywords.has('indestructible')) return false;
      const dmg = bl.reduce((n, b) => n + Math.max(0, (b.home || g).chars(b).power), 0), dt = bl.some(b => (b.home || g).chars(b).keywords.has('deathtouch') && (b.home || g).chars(b).power > 0);
      return dt || dmg >= C.toughness - (o.damage || 0);
    },
    wantsVow(g, caster, info) {
      if (!info || !info.protects) return true;
      return g.livingOpps().some(p => p.game !== caster);
    },
    chooseAuraHost(g, aura) {
      let r = this.chooseAuraHost1(g, aura);
      // (mix221 g38, Amphibian Downpour at 3 life on Thunderbreak Regent: aimBlow) a host whose controller's becomes-target triggers
      // would take our life is passed over for another on the same side, or none
      const blows = o => !!o && !aura.def.bestowed && o.zone === 'battlefield' && !!o.home && o.home !== g && !g.lifeFrozen?.() && aimBlow(g, o, aura, true) >= g.you.life;
      if (blows(r)) { const val = o => (o.home || g).isCreature(o) ? threat(g, o) : 0;
        r = (g.enchantHosts ? g.enchantHosts(aura) : []).filter(o => o.zone === 'battlefield' && (o.home || g) !== g && !blows(o)).sort((a, b) => val(b) - val(a))[0] || null; }
      // (mix16 Changing Loyalty replicated: copies of an Aura spell each go to a host the others are not aimed at, on the same side,
      // while there is one, Game#auraCopyTarget g.spreadTargets)
      if (r && g.spreadTargets && g.spreadTargets.has(r) && g.enchantHosts && !aura.def.bestowed) {
        const side = (r.home || g) === g, val = o => ((o.home || g).isCreature(o) ? (o.home || g).chars(o).power : 1) + (o.isCommander ? 50 : 0);
        const alt = g.enchantHosts(aura).filter(o => o.zone === 'battlefield' && !g.spreadTargets.has(o) && ((o.home || g) === g) === side).sort((a, b) => val(b) - val(a))[0];
        if (alt) return alt; }
      return r;
    },
    chooseAuraHost1(g, aura) {
      // A bestowed Aura: on our own creature that gains most from it, the commander first.
      if (aura.def.bestowed) return bestowPick(g, aura);
      // P38c: only what its enchant line allows (read/keyword.js rdKw.enchant; targeted when cast, Game#enchantHosts)
      const pick = this.chooseAuraHost0(g, aura);
      if (!RKWp.enchantOf(aura.def) || !g.enchantHosts) return pick;
      const hs = g.enchantHosts(aura);
      if (!hs.length || hs.includes(pick)) return hs.length ? pick : null;
      const val = o => (o.zone !== 'battlefield' ? 0 : (o.isCommander ? 50 : 0) + ((o.home || g).isCreature(o) ? (o.home || g).chars(o).power : 1));
      const mine = hs.filter(o => (o.home || g) === g), theirs = hs.filter(o => (o.home || g) !== g);
      const pool = hurtsHost(aura.def) ? (theirs.length ? theirs : mine) : (mine.length ? mine : theirs);
      return pool.sort((a, b) => val(b) - val(a))[0] || null;
    },
    chooseAuraHost0(g, aura) {
      // "Enchant creature card in a graveyard" (Animate Dead, Dance of the Dead): the card it will bring back, from any graveyard.
      if ((RKWp.enchantOf(aura.def) || {}).card) {
        const cands = g.enchantHosts(aura);
        return cands.length ? this.chooseCards(g, cands, 1, 'battlefield')[0] || null : null;
      }
      // A goad Aura (the Impetus cycle): on an opponent's biggest creature, which must then attack someone else.
      if (g.table && aura.def.isAura && aura.def.goadsHost === 'enchanted') {
        const cands = g.foreignBf().filter(o => o.home.isCreature(o) && !o.goad && !o.home.hasKw(o, 'hexproof') && !o.home.hasKw(o, 'shroud'));
        const best = cands.sort((a, b) => b.home.chars(b).power - a.home.chars(a).power)[0];
        if (best) return best;
      }
      // A removal Aura (Pacifism, Darksteel Mutation…): the most dangerous creature an opponent controls.
      if (g.table && shutsDown(aura.def)) {
        const cands = g.foreignBf().filter(o => g.isCreature(o) && !o.pacified && !o.neutered && !o.blank && !g.hasKw(o, 'hexproof') && !g.hasKw(o, 'shroud'));
        // (copies of the Aura spell — storm — go to creatures the others are not already aimed at, while there are any)
        const fresh = g.spreadTargets ? cands.filter(o => !g.spreadTargets.has(o)) : cands;
        return (fresh.length ? fresh : cands).sort((a, b) => threat(g, b) - threat(g, a))[0] || null;
      }
      // A land Aura (Utopia Sprawl, Wild Growth): on a land of ours it may enchant, one not already carrying one, untapped first.
      if (aura.def.enchantLand) {
        const cands = landAuraHosts(g, aura.def);
        const load = o => g.bf.filter(x => x.attachedTo === o && x.def.isAura).length;
        return cands.sort((a, b) => load(a) - load(b) || (a.tapped ? 1 : 0) - (b.tapped ? 1 : 0))[0] || null;
      }
      // "Enchant creature or planeswalker you control" (Kaya's Ghostform): only what the enchant line allows; our own first,
      // the commander, then the biggest creature, then a planeswalker
      if (g.enchantHosts && g.enchantHosts(aura).length) {
        const hs = g.enchantHosts(aura), mine = hs.filter(o => (o.home || g) === g);
        const val = o => (o.isCommander ? 50 : 0) + (g.isCreature(o) ? g.chars(o).power : ((o.counters || {}).loyalty || 0) / 2);
        if (hurtsHost(aura.def)) { const theirs = hs.filter(o => (o.home || g) !== g); if (theirs.length) return theirs.sort((a, b) => threat(g, b) - threat(g, a))[0]; }   // T293
        return (mine.length ? mine : hs).sort((a, b) => val(b) - val(a))[0] || null;
      }
      if (!wantsHost(aura.def)) return null;
      const cands = g.bf.filter(o => g.isCreature(o));
      return cands.sort((a, b) => (b.isCommander ? 50 : 0) + g.chars(b).power - (a.isCommander ? 50 : 0) - g.chars(a).power)[0] || null;
    },
    /** Explore (701.44a): the revealed nonland card goes to the graveyard unless it is one worth drawing next (keepOnTop). */
    chooseExploreGraveyard(g, explorer, card) { return !this.keepOnTop(g, card); },
    /**
     * A search (P17, 701.23): which of `cands` to find, up to `n`; at least `opts.must` (701.23d "a card": as many as there are;
     * with a stated quality none is required, 701.23b, but the AI always takes the best it can). opts { to, must, src, reveal,
     * lib (another player's library being searched), looked (a pick among cards looked at) }.
     */
    chooseSearch(g, cands, n, opts) {
      const to = opts && opts.to;
      // searching another player's library to exile / bin it: their best card, not ours
      if (opts && opts.lib && (to === 'exile' || to === 'graveyard')) return cands.slice().sort((a, b) => keepValue(opts.lib, b) - keepValue(opts.lib, a)).slice(0, n);
      return this.chooseCards(g, cands, n, to === 'top' ? 'hand' : to || 'hand');
    },
    /** "Put it into your hand or graveyard" (Dina's Guidance): the hand, unless the graveyard is where the deck wants it. */
    chooseZone(g, card, choices, src) { return choices.includes('graveyard') && g.you.hand.length > 6 ? 'graveyard' : choices[0]; },
    /** "… in any order": the order `cards` go (first = top / first put on the bottom). The AI keeps the given order, best first for the top. */
    chooseOrder(g, cards, where) { return where === 'library_top' ? cards.slice().sort((a, b) => priority(g, b) - priority(g, a)) : cards.slice(); },
    /** Scry / surveil: the cards worth drawing next stay on top (in their order), the rest go away. */
    chooseScry(g, cards, away) {
      const top = cards.filter(o => this.keepOnTop(g, o));
      return { top, away: cards.filter(o => !top.includes(o)) };
    },
    keepOnTop(g, obj) {
      if (obj.def.isLand) return landsInPlay(g) + g.you.hand.filter(o => o.def.isLand).length < 5;
      return priority(g, obj) > 0 && obj.def.mv <= landsInPlay(g) + 2;
    },
    /** Turn down a "you may draw"? Yes when it would run the library down for cards that would only be discarded. */
    /** "Two target players each draw a card" / "any number of target players each draw" (read/draw.js 'target_players'):
     * `legal` [{ self } | { opp }], min..max picks. The AI takes itself first, then (for a forced second) the opponent with the
     * smallest hand; "any number" or "up to": only itself. */
    chooseTargetPlayers(g, legal, min, max, ctx, e) {
      const self = legal.filter(p => p.self), opps = legal.filter(p => p.opp).sort((a, b) => (a.opp.game ? a.opp.game.you.hand.length : a.opp.hand || 0) - (b.opp.game ? b.opp.game.you.hand.length : b.opp.hand || 0));
      if (e && (e.op === 'mill' || e.op === 'discard' || e.op === 'lose_life' || e.op === 'exile')) return opps.slice(0, max);
      // house C38 (Communal Brewing: "any number of target opponents each draw a card … an ingredient counter on it for each card
      // drawn this way"): when the ability pays its controller for each card the opponents draw, every opponent is named
      if (e && e.op === 'draw' && !self.length && opps.length) { const effs = (((ctx && (ctx.triggerRec || ctx.rec)) || {}).a || {}).effects || [];
        if (effs.some(x => x && x !== e && x.n && /drawn this way/i.test(String((x.n.of && x.n.of.text) || x.n.formula || '')))) return opps.slice(0, max); }
      // c5c34c (Officious Interrogation, read/create_token.js tpAll): Clues for each creature the chosen players control: the most first
      // (a3648 game 18: Call the Coppercoats, "Choose any number of target opponents. Create X … where X is the number of creatures those
      // opponents control", aimed at an opponent with none, Willie Lumpkin's player passed over: nothing made): the opponents with the
      // most creatures, one with none only to fill the minimum
      if (e && e.op === 'create_token' && e.rd && e.rd.tpStrive && !e.rd.tpAll) { const n = p => { const h = p.opp && p.opp.game; return h ? h.bf.filter(o => !o.phasedOut && h.isCreature(o)).length : 0; };
        const by = opps.slice().sort((a, b) => n(b) - n(a)), some = by.filter(p => n(p) > 0); return (some.length >= min ? some : by.slice(0, Math.max(min, some.length))).slice(0, max); }
      if (e && e.op === 'create_token' && e.rd && e.rd.tpAll) { const n = p => { const h = p.self ? g : p.opp.game; return h ? h.bf.filter(o => h.isCreature(o)).length : 0; }; return legal.slice().sort((a, b) => n(b) - n(a)).slice(0, max); }
      // T326 (Soul Conduit, Axis of Mortality: two target players exchange life totals): itself and the opponent with the most life,
      // only when that is more than its own; otherwise none
      if (e && e.op === 'gain_life' && e.rd && e.rd.form === 'exchange' && e.rd.with === 'two') {
        const lifeO = p => (p.opp.game ? p.opp.game.you.life : p.opp.life || 0), top = opps.slice().sort((a, b) => lifeO(b) - lifeO(a))[0];
        return self.length && top && lifeO(top) > g.you.life ? [self[0], top] : [];
      }   // P46: "any number of target players each mill …" (T75: and discard; T71: lose life, exile): the opponents
      // (a821 game 74: Parker Luck's "two target players each reveal the top card of their library. They each lose life equal to the
      // mana value of the card revealed by the other player" aimed at itself on 3 life, a 3 revealed: dead): when a later effect of the
      // same ability makes the chosen players lose an unknown amount of life and we are on 10 or less, the opponents fill the targets
      if (self.length && opps.length >= Math.max(1, min) && g.you.life <= 10) { const effs = (((ctx && (ctx.triggerRec || ctx.rec)) || {}).a || {}).effects || [];
        if (effs.some(x => x && x.op === 'lose_life' && !x.condition && x.target && x.target.who === 'target_player' && x.n && x.n.kind !== 'fixed')) return opps.slice(0, max); }
      const out = self.slice(0, Math.min(1, max));
      for (const p of opps) if (out.length < min) out.push(p);
      return out.slice(0, max);
    },
    /** "Choose a second player to draw a card" (Gluntch): any player, not a target; the AI picks itself. */
    choosePlayerFor(g, seats, why, ctx) { return seats.find(s => s === g) || seats[0] || null; },
    /** T19: "They put two +1/+1 counters on a creature they control" (Gluntch): which of its creatures gets them (the best). */
    /** T19: "An opponent separates those cards into two piles" (Fact or Fiction): the split that leaves the chooser least. */
    chooseSeparatePiles(g, cards, forG, src) { return require('./effects').pileSplit(forG, cards); },
    /** T172: "Target opponent chooses N of those cards. Put the chosen cards into your <zone> …" (Gifts Ungiven, Intuition): the
     *  cards that serve forG least: its worst N when they go to its hand, its best N when they go elsewhere (graveyard). */
    chooseForOther(g, cards, n, forG, to, src) { const ranked = forG.pilot.chooseCards(forG, cards.slice(), cards.length, 'hand') || cards.slice(); return to === 'hand' ? ranked.slice(-n) : ranked.slice(0, n); },
    /** T19: which pile goes to the hand: 0 or 1, the more valuable. */
    choosePile(g, a, b, src, purpose, forG) { const E = require('./effects');
      // T326 'other_hand_facedown' (Riddles in the Dark): forG's piles, a face down; the pile for forG's hand: the one forG would not take
      if (purpose === 'other_hand_facedown') return 1 - this.choosePile(forG || g, a, b, src, 'hand_facedown');
      // T344 'hand_facedown' (Sauron's Ransom): pile a is face down: worth its count at the face-up pile's average card (unseen)
      if (purpose === 'hand_facedown') { const per = b.length ? E.pileValue(g, b) / b.length : 1; return E.pileValue(g, b) >= a.length * per && b.length >= a.length ? 1 : 0; }
      const more = E.pileValue(g, b) > E.pileValue(g, a) ? 1 : 0; return purpose === 'sacrifice' ? 1 - more : more; },   // ('they_sacrifice', Make an Example: the pile worth more, so the opponent loses it)   // T40: 'sacrifice': the pile worth less
    chooseCounterHome(g, cs, n, kind, src) { return cs.length ? this.chooseKeep(g, cs) : null; },
    /** "Draw up to N cards": how many (0..max). As many as it can without running its library too low. */
    // "…pay any amount of {E}. It deals that much damage to that permanent" (Galvanic Discharge): enough to kill it, else all
    // "…an amount of damage of your choice to you and target creature" (Volcano Hellion): enough to kill the target, if it leaves
    // more than 5 life; else nothing
    chooseDamageAmount(g, ctx, w) { const o = (w && w.targets || [])[0]; if (!o) return 0; const h = o.home || g; const need = h.isCreature(o) ? Math.max(1, h.chars(o).toughness - (o.damage || 0)) : Math.max(1, (o.counters || {}).loyalty || 1); return (o.home || g) !== g && g.you.life - need > 5 ? need : 0; },
    // T15: "Remove any number of <kind> counters" as a cost (storage lands): all of them
    chooseCountersRemoved(g, obj, kind, have) { return have; },
    // T15: an X paid in energy / cards: the planned X (Game#activatable)
    chooseEnergyX(g, obj, max, dflt) { return dflt; },
    // T21: X for a "−X" loyalty ability (0 to its loyalty): the X whose effects are worth the most, a walker kept alive unless
    // spending all of it is worth 3 more; ties: the smaller X
    chooseLoyaltyX(g, obj, rec, max) {
      // T326 (Ashiok, Nightmare Weaver): "−X: Put a creature card with mana value X exiled with <it> onto the battlefield": X is the
      // mana value of the best such card it can pay for (the estimate sees no card for any X)
      { const pz = (rec.a.effects || []).find(e => e && e.op === 'play_from_zone' && e.rd && e.rd.pool === 'exiled_with' && e.rd.mvX);
        if (pz) { const cs = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile.filter(o => o.exiledWith === obj && o.def.isPermanent && (!pz.rd.types || pz.rd.types.some(t => t === 'permanent' || o.def.types.has(t))) && (o.def.mv || 0) <= max));
          const keep = cs.filter(o => (o.def.mv || 0) < max), pick = (keep.length ? keep : cs).sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0))[0];
          if (pick) return pick.def.mv || 0; } }
      // T326 (Sorin, Vengeful Bloodlord): "−X: Return target creature card with mana value X from your graveyard to the battlefield":
      // X is the mana value of the best such card in this player's graveyard it can pay for (one that leaves it alive first)
      { const rn = (rec.a.effects || []).find(e => e && e.op === 'reanimate' && e.rd && e.rd.gy && e.rd.from === 'you' && /^creature card with mana value x$/.test(e.rd.what || ''));
        if (rn) { const cs = g.you.graveyard.filter(o => o.def.isCreature && (o.def.mv || 0) >= 1 && (o.def.mv || 0) <= max);
          const keep = cs.filter(o => (o.def.mv || 0) < max), pick = (keep.length ? keep : cs).sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0))[0];
          if (pick) return pick.def.mv || 0; } }
      // (a309 game 6, Tezzeret the Seeker: "−X: Search your library for an artifact card with mana value X or less, put it onto the
      // battlefield" used at X = 1 four times running with no such artifact left, the last one at 1 loyalty): X is the mana value of
      // the best card of that kind in the library it can pay for (one that leaves it alive first); with none, 0 (no such option)
      { const se = (rec.a.effects || []).find(e => e && e.op === 'search_library' && e.zone_to === 'battlefield' && /\bmana value x or less\b/i.test(String(e.text || '')) && e.target && e.target.object && (e.target.object.types || []).length);
        if (se) { const ts = se.target.object.types, cs = g.you.library.filter(o => o.def && ts.some(t => t === 'permanent' ? o.def.isPermanent : o.def.types.has(t)) && (o.def.mv || 0) <= max);
          const keep = cs.filter(o => (o.def.mv || 0) < max), pick = (keep.length ? keep : cs).sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0))[0];
          return pick ? Math.max(1, pick.def.mv || 0) : 0; } }
      let best = 0, bv = -Infinity;
      for (let x = 1; x <= max; x++) { let v = 0; try { v = effects.estimate(g, rec.a.effects, { src: obj, x, xChosen: true }); } catch (_) { v = 0; } if (x === max) v -= 3; if (v > bv) { bv = v; best = x; } }
      return best;
    },
    chooseDiscardX(g, obj, max, dflt) { return dflt; },
    /** T135: X of a spell's X additional cost ("discard X cards", "sacrifice X lands"): verb discard | exile_gy | return | sacrifice. */
    chooseSpellCostX(g, obj, verb, max, dflt) { return dflt; },
    /** Game#castable's X cap on a spell's own X loss: no more X than leaves us alive after the life other players' graveyard triggers
     *  take as the spell goes to our graveyard, and (`draws`: it draws us X) the cleanup discard of the X cards drawn (cleanupLoss). */
    spellXCap(g, obj, x, draws) {
      if (!obj || !obj.def || obj.def.isPermanent) return x;
      const toll = gyToll(g), held = obj.zone === 'hand' ? 1 : 0;
      while (x > 0 && x + toll + (draws ? cleanupLoss(g, x - held) : 0) >= g.you.life) x--;
      return x;
    },
    chooseRevealX(g, obj, max, dflt) { return dflt; },   // T54: "Reveal X <colour> cards from your hand": all of them
    chooseDiscardMvX(g, obj, mvs, dflt) { return dflt; },
    // T15: "loses N life unless they discard": the table's policy (Table#discardInstead) decides for the AI
    chooseDiscardInstead(g, cards, life, dflt) { return !!dflt; },
    // T151: "counter that spell unless its controller discards a card / exiles their graveyard": keep the spell
    // (T326 Molten Influence: damage instead only with 10 life left after it)
    chooseUnlessAct(g, act, info) { if (act && (act.act === 'damage' || act.act === 'life')) return g.you.life - act.n >= 10; return true; },
    // T27: "loses N life unless they sacrifice a nonland permanent or discard a card": Table#punishInstead's choice ('life' | 'sacrifice' | 'discard')
    choosePunish(g, ways, w, dflt) { return ways.includes(dflt) ? dflt : ways[0]; },
    chooseEnergyPay(g, have, ctx, w) {
      // a sweeper limited by the energy paid (Wrath of the Skies): the amount that takes most of the opponents' and least of its own
      if (w && w.mvWipe) { const F = require('./filter'); const all = (g.table ? g.table.games : [g]).flatMap(h => h.bf.filter(o => F.matches(h, Object.assign({}, w.mvWipe, { all: false, controller: null }), o, null)));
        let best = 0, bv = 0; for (let k = 0; k <= have; k++) { const v = all.reduce((s, o) => s + ((o.def.mv || 0) <= k ? (g.isForeign(o) ? 1 : -1.2) : 0), 0); if (v > bv) { bv = v; best = k; } } return best; }
      const o = w && w.target; if (!o || o.zone !== 'battlefield') return have; const h = o.home || g; const need = h.isCreature(o) ? Math.max(0, h.chars(o).toughness - (o.damage || 0)) : ((o.counters || {}).loyalty || (o.counters || {}).defense || 0); return Math.min(have, need > 0 ? need : have); },
    chooseDrawCount(g, max, ctx) { let k = max; while (k > 0 && this.declineDraw(g, k)) k--; return k; },
    /** "You may have target opponent draw a card. If you do, …" / "Target opponent may have you draw": let `seat` draw n? The AI
     * lets another player draw only when its own ability needs it (the "if you do" after it); an opponent's offer is refused. */
    letOppDraw(g, seat, n, ctx, alt) {
      if (seat === g) return true;
      // (twin-a1 a699 g19, an opponent's Combustible Gearhulk at 3 life: "target opponent may have you draw three cards. If the player
      // doesn't, you mill three cards, then this creature deals damage to that player equal to the total mana value of those cards",
      // refused, 10 damage, dead): the draw is let through when the other mode's damage or life loss to us takes all our life (an
      // amount only known as it resolves: once we are at 10 or less)
      let hurt = 0, unknown = false;
      for (const x of alt || []) if (x && (x.op === 'damage' || x.op === 'lose_life') && x.target && /^target_(?:opponent|player)$/.test(x.target.who || '')) { if (x.n && x.n.kind === 'fixed') hurt += x.n.value || 0; else unknown = true; }
      return (hurt > 0 && hurt >= g.you.life) || (unknown && g.you.life <= 10);
    },
    declineDraw(g, n) {
      // (mix192 g27, Seshiro the Anointed at 2 life: "Whenever a Snake you control deals combat damage to a player, you may draw a card"
      // under an opponent's Scrawling Crawler, "Whenever an opponent draws a card, that player loses 1 life"): an optional draw whose
      // draw tolls take all our life is declined
      if (g.table && !lossMoot(g)) { let t = 0; try { t = drawToll(g) * Math.max(1, n || 1); } catch (_) { t = 0; } if (t > 0 && t >= g.you.life) return true; }
      const lib = g.you.library.length, f = forcedDraws(g);
      // Mandatory draws still to come this combat (one per attacker) are spoken for first.
      const pending = g.combat && g.combat.attackers ? f.hit * g.combat.attackers.length : 0;
      if (lib - n < Math.max(12, 2 * f.turn + 2 + pending)) return true;
      return g.you.hand.length >= 9 && lib < 40 && !(g.noMaxHand && g.noMaxHand());
    },
    /** Counter this spell? Returns { obj, info } for the cheapest counterspell that can, or null. */
    /**
     * Gift ("you may promise an opponent a gift"): promised only when the spell needs it — a gift counterspell aimed at a
     * spell its plain mode can't counter. Otherwise the opponent's card is not worth handing over.
     */
    chooseGift(g, obj, opts) {
      // A board wipe whose promised gift returns "a creature card put into your graveyard this way" (Starfall Invocation):
      // worth an opponent's card when a nontoken creature of ours with mana value 3 or more would die.
      if (spellEffects(obj.def).some(e => e.op === 'branch' && /gift was promised/i.test((e.condition && e.condition.text) || '') && (e.sub || []).some(x => x.op === 'reanimate' && x.rd && x.rd.form === 'this_way' && x.rd.yours)))
        return g.bf.some(o => g.isCreature(o) && !o.isToken && (o.def.mv || 0) >= 3);
      const ce = counterEffect(obj.def), aim = opts && opts.aim;
      if (!ce || !aim || aim.kind !== 'spell' || !aim.obj) return false;
      // A spell sent back to its owner's hand (Bilbo's Gambit) whose promised gift stops everyone casting spells this turn: worth
      // a Treasure on another player's turn (their spell can't be cast again; we cast nothing more on their turn anyway).
      if (ce.op === 'bounce') return aim.g !== g && !!g.table && g.table.active !== g && spellEffects(obj.def).some(e => e.op === 'restriction' && e.restriction_kind === 'cant_cast' && /gift was promised/i.test((e.condition && e.condition.text) || ''));
      return !spellFits(ce.target && ce.target.object, aim.obj, aim, g) && giftCounterFits(obj.def, aim.obj, aim, g);
    },
    chooseCounter(g, item) {
      const spell = item.obj, aim = item.aim;
      // (a317 game 86, Vodalian Hexcatcher: "Sacrifice a Merfolk: Counter target noncreature spell unless its controller pays {1}",
      // activated five times into Blasphemous Act, its caster paying {1} each time): a counter whose fixed mana tax the spell's
      // controller has the mana for is not spent
      const taxPaid = (ce, a, d) => { let rd = null; try { rd = RD_CS.read(ce, a || null, d || null); } catch (_) { rd = null; }
        const u = rd && rd.unless; if (!u || u.act || typeof u.mana !== 'number' || u.per || u.q || u.life || u.orPip || u.pip) return false;
        const h = item.g; if (!h || h === g || h.isHuman || !h.available) return false;
        let m = 0; try { m = h.available(); } catch (_) { return false; } return m >= u.mana * (u.times || 1); };
      // A counterspell: only the player whose spell it would stop fights back.
      let hitsMine = 0;
      // t326 (Equinox: an Aura's "{T}: Counter target spell if it would destroy a land you control"): a counter whose whole cost is {T}
      // costs nothing to spend, so it is spent on any spell it would counter (effects.js counterLands holds its "if …")
      if (!g.table.uncounterable(item)) for (const o of g.bf) for (const rec of (g.grantedAbilities ? g.grantedAbilities(o) : [])) {
        const ce = rec && rec.a && (rec.a.effects || []).find(e => e && e.op === 'counter_spell'), c = (rec && rec.a && rec.a.cost) || {};
        if (!ce || !c.tap || Object.keys(c).some(k => k !== 'tap' && c[k])) continue;
        if (!effects.counterLands(ce, item, g, { src: o, g })) continue;
        const info = g.activatable(o, rec); if (info) return { obj: o, rec, info };
      }
      if (ex('counter') && !aim && item.ctx && item.ctx.picked) for (const [e, xs] of item.ctx.picked) for (const x of xs) if (!x.kind && x.home === g && x.zone === 'battlefield' && REMOVES.has(e.op)) hitsMine = Math.max(hitsMine, threat(g, x));
      if (hitsMine < 9 && (aim ? aim.g !== g || !aim.obj || spellThreat(g, aim.obj) < 5 : spellThreat(g, spell) < 5)) return null;   // (a spell aimed at an ability on the stack: no card of ours to save)
      if (g.table.uncounterable(item)) return null;
      let best = null;
      for (const o of g.you.hand) {
        const ce = counterEffect(o.def);
        if (!ce || !((ce.op === 'counter_spell' ? effects.counterLands(ce, item, g) : spellFits(ce.target && ce.target.object, spell, item, g)) || giftCounterFits(o.def, spell, item, g))) continue;   // (a counter's reading: read/counter_spell.js)
        if (ce.op === 'counter_spell' && taxPaid(ce, null, o.def)) continue;
        const info = handCast(g, o);
        if (info && (!best || o.def.mv < best.obj.def.mv)) best = { obj: o, info };
      }
      // T326 cleave (Wash Away): the words in square brackets removed, a counter that lands where its printed words do not
      if (!best) for (const o of g.you.hand) {
        const cd = require('./cards').cleaveDef(o.def), ce = cd && counterEffect(cd);
        if (!ce || ce.op !== 'counter_spell' || !effects.counterLands(ce, item, g)) continue;
        const info = g.castable(o, 'cleave');
        if (info && (!best || o.def.mv < best.obj.def.mv)) best = { obj: o, info };
      }
      // e3e415 (Mindreaver): no counterspell in hand: an activated ability of a permanent that counters it ("{U}{U}, Sacrifice this
      // creature: Counter target spell …"), its reading judged with its source (effects.js counterLands)
      // (t326 Equinox: one an Aura gave the permanent, "Enchanted land has '{T}: Counter target spell if …'": Game#grantedAbilities)
      if (!best) for (const o of g.bf) for (const rec of (o.def.activated || []).concat(g.grantedAbilities ? g.grantedAbilities(o).filter(r => r && r.a && (r.a.effects || []).some(e => e && e.op === 'counter_spell')) : [])) {
        const ce = rec && rec.a && (rec.a.effects || []).find(e => e && e.op === 'counter_spell');
        if (!ce || !effects.counterLands(ce, item, g, { src: o, g })) continue;
        if (taxPaid(ce, rec.a, o.def)) continue;
        const info = g.activatable(o, rec);
        if (info) return { obj: o, rec, info };
      }
      return best;
    },
    /** Answer removal aimed at `target` (or a sweeper, target null) with a protection spell? */
    chooseProtection(g, target, op, amount) {
      if (target ? threat(g, target) < 5 : boardPower(g) < 6) return null;
      let best = null;
      // Damage-based removal: making the creature big enough answers it too.
      if (target && op === 'damage' && amount != null) {
        const need = amount - (g.chars(target).toughness - target.damage) + 1;
        for (const o of g.you.hand) {
          const tk = trickNow(g, o.def, o);
          if (!tk || !(tk.t >= need || tk.kws.includes('indestructible'))) continue;
          const info = handCast(g, o);
          if (info && (!best || o.def.mv < best.obj.def.mv)) best = { obj: o, info };
        }
        if (best) return best;
      }
      if (!target) for (const o of g.you.hand) {
        if (!phasesAll(o.def)) continue;
        const info = handCast(g, o);
        if (info) return { obj: o, info };
      }
      for (const o of g.you.hand) {
        const pr = protection(o.def);
        if (!pr || (target ? pr.mass && false : !pr.mass)) continue;
        // tw r6 game 25 (Flawless Maneuver, "Creatures you control gain indestructible", cast to answer a Vandalblast on Helm of the Host):
        // a mass grant covers only its kind too
        if (target && pr.types.length && !pr.types.some(t => t === 'permanent' || (t === 'creature' ? (target.home || g).isCreature(target) : target.def.types.has(t)))) continue;
        const stops = op === 'destroy' || op === 'damage' ? (pr.kws.has('indestructible') || pr.kws.has('hexproof') || pr.kws.has('shroud') || pr.kws.has('protection') || pr.kws.has('returns')) : (pr.kws.has('hexproof') || pr.kws.has('shroud') || pr.kws.has('protection'));
        // tw r7 game 85 (Heroic Intervention cast for a Desynchronization, "return all nonland permanents"): a sweeper targets nothing,
        // so hexproof, shroud and protection stop none of it; only indestructible against destroy or damage, or coming back
        if (!stops || (!target && !((op === 'destroy' || op === 'damage') && (pr.kws.has('indestructible') || pr.kws.has('returns'))))) continue;
        const info = handCast(g, o);
        if (info && (!best || o.def.mv < best.obj.def.mv)) best = { obj: o, info };
      }
      return best;
    },
    /** Removal: the most dangerous thing an opponent controls. */
    chooseEnemyTargets(g, cands, n, op, legal, _exact, _opt, src) {
      // house33 mix46 (Devour in Shadow at 2 life: "Destroy target creature. … You lose life equal to that creature's toughness", aimed
      // at a 4-toughness commander): a target whose stat that loss counts would take our life to 0 is never chosen
      { const sp = src || (g.announcingSrc && g.announcingSrc.def ? g.announcingSrc : null) || (g.casting && g.casting.obj), lossStat = sp && sp.def ? selfLossStat(sp.def) : null;
        if (lossStat) cands = cands.filter(o => !(o && o.def && !o.kind) || statOf(o, lossStat) + wardLife(g, o) < g.you.life); }
      // mix137: a target whose controller's gain from the spell comes back to us as a loss as large as our life is never chosen
      { const sp = src || (g.announcingSrc && g.announcingSrc.def ? g.announcingSrc : null) || (g.casting && g.casting.obj), gk = sp && sp.def ? giftStat(sp.def) : null;
        if (gk) cands = cands.filter(o => !(o && o.def && !o.kind) || !giftKills(g, o, gk)); }
      // house44 (Lazotep Sliver's enters destroy, at 10 life, aimed at Scuttling Doom Engine, "When this creature dies, it deals 6 damage
      // to target opponent or planeswalker"): an opponent's creature whose own dies trigger would take our life is not killed
      if ((op === 'destroy' || op === 'damage' || op === 'exile' || op === 'bounce') && !lossMoot(g)) cands = cands.filter(o => !(o && o.def && !o.kind && o.home && o.home !== g && o.zone === 'battlefield') || deathBlow(o, op === 'exile' || op === 'bounce') < g.you.life);
      // mix221 g38 (Amphibian Downpour aimed at Thunderbreak Regent at 3 life, "Whenever a Dragon you control becomes the target of a spell
      // or ability an opponent controls, this creature deals 3 damage to that player"): a permanent whose controller's becomes-target
      // triggers would take our life is not aimed at
      if (!lossMoot(g)) { const sp = src || (g.announcingSrc && g.announcingSrc.def ? g.announcingSrc : null) || (g.casting && g.casting.obj);
        cands = cands.filter(o => !(o && o.def && !o.kind && o.home && o.home !== g && o.zone === 'battlefield') || aimBlow(g, o, sp) < g.you.life); }
      // (a831 game 8: Unsubstantiate at King of the Oathbreakers, which phased out and the spell fizzled): an opponent's permanent that
      // phases out as our spell or ability aims at it (aimDodge) is passed over while there is another
      if (!g.isHuman && g.table) { const sp = src || (g.announcingSrc && g.announcingSrc.def ? g.announcingSrc : null) || (g.casting && g.casting.obj);
        const dodge = o => !!(o && o.def && !o.kind && o.home && o.home !== g && o.zone === 'battlefield') && aimDodge(g, o, sp);
        if (cands.some(dodge)) { const rest = cands.filter(o => !dodge(o)); cands = rest; } }
      const want = g.wantTarget                                // cast at instant speed with one thing in mind
        || (op === 'tap' && g.tapWant && g.table && g.tapWant.key === g.table.turnId() && cands.includes(g.tapWant.o) ? g.tapWant.o : null);   // (tapAttacker)
      if ((op === 'destroy' || op === 'exile') && typeof legal === 'function' && src && src.def && copiesBack(src.def)) {
        const own = copyBackPick(g, legal()); if (own) return [own];
      }
      // a3620 game 24 (Flicker of Fate, "Exile target creature or enchantment, then return it to the battlefield under its owner's
      // control", cast at an opponent's tapped Ancient Gold Dragon beside 31 Faerie Dragon tokens of theirs and our own Wall of Omens):
      // a blink is removal only for what does not come back as it was: a token, one with counters or an Aura of its controller's, an
      // attacker (out of combat); else one of ours with an enters-trigger worth having again, else as before
      if (op === 'exile' && !g.isHuman && src && src.def && !src.def.isPermanent && blinkSpell(src.def)) {
        const gone = cands.filter(o => o && o.def && !o.kind && (o.isToken || Object.values(o.counters || {}).some(v => v > 0) || (o.home || g).bf.some(a => a.attachedTo === o && (a.home || g) === (o.home || g) && a.def.isAura) || o.attacking));
        if (gone.length) cands = gone;
        else if (typeof legal === 'function') {
          const mine = legal().filter(o => o && o.def && !o.kind && (o.home || g) === g && o.zone === 'battlefield' && o.blinkKey !== g.turnKey && etbValue(g, o) > 0).sort((a, b) => etbValue(g, b) - etbValue(g, a));
          if (mine.length) return [mine[0]];
        }
      }
      let lead = null;
      if (ex('target') && g.table) { const ps = g.livingOpps(); lead = ps.length > 1 ? ps.slice().sort((a, b) => playerThreat(g, b) - playerThreat(g, a))[0].game : null; }
      // Ward (702.21): a permanent whose ward we could not pay is a wasted target (last); one we can pay costs that much
      // less (the cheapest way of each instance, on the "unless" scale). The mana the spell itself takes is held back.
      // (y301: the spell itself still in hand, not yet paid, as its castable check announces it: its mana is held back too)
      const sp0 = src && src.def && !src.def.isPermanent && src.zone !== 'stack' && src.zone !== 'battlefield' ? src : null;
      const reserve = g.casting && g.casting.obj && g.casting.obj.def ? g.casting.obj.def.mv || 0 : sp0 ? sp0.def.mv || 0 : 0;
      const wardV = new Map();
      for (const o of cands) { const c = o && !o.kind && o.home && o.home !== g ? WARD.costFor(g, o, reserve) : []; wardV.set(o, c === null ? Infinity : c.reduce((s, alts) => s + Math.min(...alts.map(a => wardCostValue(g, a, reserve))), 0)); }
      // Who it hurts: the most dangerous opponent's permanents (aimLead), and the creatures of an opponent who attacked us on
      // their last turn (aimFoe: they are the ones coming at us; Game#attackedMeLast). Not an exchange of control: that hands
      // its controller one of ours.
      if (op === 'exchange') lead = null;
      const foes = op !== 'exchange' && ex('aimfoe') && g.table && P.aimFoe ? new Set(g.livingOpps().filter(p => g.attackedMeLast(p)).map(p => p.game)) : null;
      const val = o => threat(g, o) + (lead && o.home === lead ? P.aimLead : 0) + (foes && foes.has(o.home) && (o.home || g).isCreature(o) ? P.aimFoe : 0) - (wardV.get(o) === Infinity ? 0 : wardV.get(o) || 0);
      // house C60: "destroy" spent on an indestructible permanent does nothing (and may still pay its controller: Beast Within);
      // house C58: a creature already shut down by an Aura (it can't attack or block, or has lost its abilities) is the last thing
      // to spend removal on
      const mvCap = op === 'destroy' && src && src.def ? destroyMvCap(g, src.def, src) : Infinity;
      const noUse = o => (op === 'destroy' && o && !o.kind && o.zone === 'battlefield' && ((o.home || g).hasKw(o, 'indestructible') || (o.def.mv || 0) > mvCap) ? 1 : 0);
      const shut = o => (o && !o.kind && (o.pacified || o.neutered) ? 1 : 0);
      const spSrc = src || (g.announcingSrc && g.announcingSrc.def ? g.announcingSrc : null) || (g.casting && g.casting.obj), bySpell = !!spSrc && spSrc.zone !== 'battlefield' && !spSrc.def.isLand;
      const lost = o => (wardV.get(o) === Infinity || noUse(o) || (bySpell && o && !o.kind && o.zone === 'battlefield' && dodgesSpells(o)) ? 1 : 0);   // (a209: Norin the Wary)
      const spread = g.spreadTargets;                          // replicate's copies: each at something not yet aimed at, when there is one
      // house C18: what our own items on the stack already remove comes last (mix185 g12: for any pick of ours, Kefnet's Monument's
      // "doesn't untap" aimed at the creature Hammerhead Tyrant's bounce, announced with it, was taking; a damage pick: a pending fight too)
      // (a205 game 7: Hostage Taker's exile and Coercive Recruiter's "gain control of target creature until end of turn", both off one
      // Pirate entering, aimed at Q, Stacking the Deck; the steal fizzled with Fiendish Duo and Barrowgoyf there): for a steal or a
      // removal, a pending steal of ours counts too
      const steal = REMOVAL_OPS.has(op) || op === 'gain_control';
      const taken = stackTaken(g, op === 'damage' ? FIGHT_OPS : steal ? TAKE_OPS : REMOVAL_OPS);
      const aimed = o => ((spread && spread.has(o)) || (taken && taken.has(o)) ? 1 : 0);
      // y301 games 27, 73 and others (Snap, Swords to Plowshares, Curse of the Swine cast at Vren, the Relentless or Jin-Gitaxias with
      // nothing left over for their Ward {2}: each countered): a spell of ours whose every target would be a ward we can't pay is not
      // aimed (no target: its castable check fails, and it is not cast)
      { const sp = (g.casting && g.casting.obj) || src; if (sp && sp.def && !sp.def.isPermanent && sp.zone !== 'battlefield' && !g.isHuman && cands.length && cands.every(o => wardV.get(o) === Infinity)) return []; }
      // (a509 g1, Green Slime flashed in at 4 life as U.S.S. Enterprise-D, a 4/5 artifact, attacked us: its enters destroy aimed at Traxos,
      // Scourge of Kroog, and the attack killed us): while the creatures attacking us would deal all our life, a removal goes at one of them
      // first (the greatest power)
      const atMe = o => { if (!o || o.kind || !o.attacking || o.zone !== 'battlefield') return false; const h = o.home; if (!h || h === g) return false; const p = h.attackPlan && h.attackPlan.get(o); return !!p && p.game === g && !(h.walkerPlan && h.walkerPlan.get(o)); };
      let doom = null;
      if ((op === 'destroy' || op === 'exile' || op === 'bounce') && g.table && !lossMoot(g)) {
        let inc = 0; const hs = new Set(); for (const o of cands) if (atMe(o)) hs.add(o.home);
        for (const h of hs) for (const o of h.bf) if (atMe(o)) { try { inc += Math.max(0, h.combatPower ? h.combatPower(o) : h.chars(o).power); } catch (_) { /* none */ } }
        if (inc >= g.you.life) doom = o => atMe(o) ? -((o.home.combatPower ? o.home.combatPower(o) : o.home.chars(o).power) || 0) - 1 : 0; }
      return cands.slice().sort((a, b) => (b === want) - (a === want) || lost(a) - lost(b) || (doom ? doom(a) - doom(b) : 0) || shut(a) - shut(b) || aimed(a) - aimed(b) || val(b) - val(a)).slice(0, n);
    },
    /**
     * You have priority. `v.top` is the top of the stack (null when it is empty), `v.step` the
     * step of the turn, `v.active` whose turn it is. Returns { obj, info, target?, aim? } for an
     * instant or flash spell to cast now, or null to pass. Sorcery-speed play is `mainPhase`.
     */
    /** A free cast the engine offers (effects castFreeNow): held when a hand cast of it would be (castGate). */
    /** Game#hurtLife: the life a payment's damage may reach (woundLife; already cut inside a life gate). */
    hurtLife(g) { return woundOn ? g.you.life : woundLife(g); },
    freeCastGate(g, obj) { if (obj && freeExiles(obj.def)) return true; freeCastNow = true; try { return castGate(g, obj); } finally { freeCastNow = false; } },   // (castToll: a cast with no mana spent)
    respond(g, v) {
      const r = this.respond0(g, v);
      // (house77, Anguished Unmaking at Queen Marchesa's 4 life off a painland at an opponent's end step: the life the payment leaves; at 9 poison, a proliferate answer)
      if (r && r.obj && !r.rec && r.obj.def && (lethalSelfLoss(g, r.obj) || tollBlocks(g, r.obj) || decksUs(g, r.obj) || (g.table && deadOnArrival(g, r.obj)) || lethalAfterPay(g, r.obj, r.info && r.info.mode) || poisonCast(g, r.obj))) return null;   // (mix59: the cast gates hold off-turn too; mix63: Cathar Commando flashed in as a 2/0 under M.O.D.O.K.)
      return r;
    },
    respond0(g, v) {
      const top = v.top, P = this;
      if (top) {
        if (top.g === g) {
          // T326 (Synthesis Pod): an ability whose cost exiles a spell of yours (read/activated.js 'exile_spell') trades it for a card of
          // one more mana value from an opponent's library, cast free: the AI trades a cheap spell of its own (mana value 3 or less, not
          // a copy, not its commander)
          if (top.kind === 'spell' && !top.copy && top.obj && (top.obj.def.mv || 0) <= 3 && !top.obj.isCommander) for (const o of g.bf) for (const rec of o.def.activated || []) {
            const rd = rec.a && RA.read(rec.a, o.def);
            if (!rd || !(rd.parts || []).some(p => p.k === 'exile_spell')) continue;
            const info = g.activatable(o, rec);
            if (info) return { obj: o, rec, info };
          }
          // Holding priority: with your own spell on the stack, cast a spell that copies it.
          if (top.kind !== 'spell' || top.copy || top.obj.def.isPermanent) return null;
          const st = spellThreat(g, top.obj);
          // (a311 game 21, Anhelo, the Painter sacrificed for Flare of Duplication to copy its own Blasphemous Act, "13 damage to each
          // creature"): a copy of a sweeper that only hits every permanent of a kind takes nothing the spell itself doesn't
          const sweepOnly = (() => { const es = spellEffects(top.obj.def).filter(e => e && !/^(?:cost_reduction|cost_increase)$/.test(e.op)); return es.length > 0 && es.every(e => /^(?:destroy|damage|exile|bounce|tuck)$/.test(e.op) && e.target && e.target.object && e.target.object.all && !(e.rd && e.rd.each && e.rd.each.players)); })();
          // (a312 game 23: Reverberate cast on our own Taunt from the Rampart, "Goad all creatures you don't control. Until your next turn,
          // those creatures can't block": the copy goaded the same nineteen creatures again): a spell that only sets a state on all of
          // a kind (goad, a restriction, a keyword, tapped) does nothing more a second time
          const IDEM = new Set(['goad', 'restriction', 'grant_keyword', 'tap']), effT = spellEffects(top.obj.def);
          if (effT.length && effT.every(e => e && IDEM.has(e.op) && !e.condition && e.target && e.target.object && e.target.object.all && !e.target.n_targets)) return null;
          if (st >= 4 && !sweepOnly) for (const o of g.you.hand) {
            if (o.def.isPermanent || !isInstant(o.def) || !spellEffects(o.def).some(e => e.op === 'copy_spell')) continue;
            const info = handCast(g, o);
            if (info) return { obj: o, info };
          }
          // (mix268 g6, Naru Meha, Master Wizard: "Flash. When Naru Meha enters, copy target instant or sorcery spell you control",
          // held out of the main phase for its copy and never cast in response either, so it sat in the command zone all game): a flash
          // permanent whose own enters-trigger copies a spell of ours comes down on top of one, from hand or the command zone; the body
          // is the card, so any spell worth a little copies
          if (st >= 2) for (const o of g.you.hand.concat(g.you.command.filter(x => x.isCommander))) {
            const d = o.def; if (!d.isPermanent || !RKWp.hasFlash(d)) continue;
            const etb = (d.triggers || []).filter(r => r.a.trigger && r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.or_self && !(r.a.trigger.subject.types || []).length).flatMap(r => r.a.effects || []);
            if (!etb.some(e => e && e.op === 'copy_spell' && !(e.rd && e.rd.what === 'ability') && e.target && e.target.object && e.target.object.zone === 'stack')) continue;
            const info = o.zone === 'command' ? g.castable(o, 'command') : handCast(g, o);
            if (info) return { obj: o, info };
          }
          return null;                                            // otherwise let it resolve
        }
        // t326 (Red Herring, effects.js herringSwap): an opponent's spell or ability aims at a permanent or spell of ours: exchange
        // Red Herring from hand with it (the target moves to Red Herring)
        for (const o of g.you.hand) for (const rec of (g.handAbilitiesOf ? g.handAbilitiesOf(o) : o.def.handAbilities) || []) {
          if (!(rec.a.effects || []).some(e => e && e.op === 'bounce' && e.rd && e.rd.form === 'herring')) continue;
          const pick = effects.herringAimed(g, o); if (!pick) continue;
          const info = g.handActivatable(o, rec); if (info) return { obj: o, rec, info: Object.assign(info, { herringPick: pick }), hand: true };
        }
        if (top.kind === 'spell') { const c = P.chooseCounter(g, top); if (c) { g.countersCast = (g.countersCast || 0) + 1; return c.rec ? { obj: c.obj, rec: c.rec, info: c.info } : { obj: c.obj, info: c.info, aim: top }; } }   // (counterRisk: seen by the other seats)
        // An opponent's instant or sorcery worth having too: copy it (Twincast, Reverberate, Fork: "target instant or sorcery
        // spell", any player's; Game#castable refuses a copy spell that reads "you control"). Worth it when the copy does
        // something for its new controller: cards, tokens, lands, an extra turn, or removal it aims itself. Never a sweeper
        // (the original does that already) and never a counterspell.
        if (top.kind === 'spell' && !top.copy && top.obj && !top.obj.def.isPermanent && (top.obj.def.mv || 0) >= 3 && ex('counter')) {
          const effs = spellEffects(top.obj.def);
          const GOOD = new Set(['draw', 'create_token', 'search_library', 'extra_turn', 'reanimate', 'return_from_gy', 'gain_life', 'add_mana']);
          const AIMED = new Set(['destroy', 'exile', 'damage', 'bounce', 'gain_control']);
          const worth = effs.length && !effs.some(e => e.op === 'counter_spell' || (e.target && e.target.object && e.target.object.all))
            && effs.some(e => GOOD.has(e.op) || AIMED.has(e.op)) && effs.every(e => GOOD.has(e.op) || AIMED.has(e.op) || e.op === 'lose_life' || e.op === 'scry' || e.op === 'surveil' || e.op === 'branch');
          if (worth) for (const o of g.you.hand) {
            if (o.def.isPermanent || !isInstant(o.def) || !spellEffects(o.def).some(e => e.op === 'copy_spell')) continue;
            const info = handCast(g, o);
            if (info) return { obj: o, info, aim: top };
          }
        }
        // Something of yours is its target: send it elsewhere (Redirect Lightning), or protect it.
        if (top.ctx && top.ctx.picked && [...top.ctx.picked.values()].flat().some(x => x && !x.kind && x.home === g && x.zone === 'battlefield')) {
          for (const o of g.you.hand) {
            if (o.def.isPermanent || !isInstant(o.def) || !/\b(?:change the target of|choose new targets for) target (?:spell|instant or sorcery spell)\b/i.test(o.def.text || '')) continue;
            // Bolt Bend / Redirect Lightning: "… spell or ability with a single target" can't target an item with two or more
            if (/\bwith a single target\b/i.test(o.def.text || '') && effects.targetCount(top) !== 1) continue;
            // free when its condition holds (Deflecting Swat with a commander out), else paid
            const info = handCast(g, o);
            if (info) return { obj: o, info, aim: top };
          }
        }
        if (top.ctx && top.ctx.picked) for (const [e, xs] of top.ctx.picked) for (const x of xs) {
          if (x.kind || x.home !== g || x.zone !== 'battlefield') continue;
          const amount = e.op === 'damage' ? F.quantity(top.g, e.n, top.ctx, 1) : null;
          const pr = P.chooseProtection(g, x, e.op, amount);
          if (pr) return { obj: pr.obj, info: pr.info, target: x };
        }
        // A sweeper: protect the board.
        const sweep = (top.effs || []).find(e => (e.op === 'destroy' || e.op === 'exile' || e.op === 'bounce') && e.target && e.target.object && e.target.object.all && e.target.object.controller !== 'you' && (!e.zone_from || e.zone_from === 'battlefield'));
        if (sweep) { const pr = P.chooseProtection(g, null, sweep.op); if (pr) return { obj: pr.obj, info: pr.info }; }
        return null;
      }
      if (!v.active) return null;
      // trip3 (Tempting Licid, Game#licidEnd): in our own end step, a Licid of ours enchanting a creature (its lure done for the turn)
      // is a creature again, for {G}, when the mana is there: a blocker for their turns and its ability back for our next
      // (T326 Dominating Licid: never one whose Aura gives us its creature, def.rdSteal: ending it would hand the creature back)
      if (v.step === 'end' && g === v.active && !v.top) for (const o of g.bf) if (o.def.licid && o.attachedTo && !o.def.rdSteal && g.licidEnd(o)) break;
      { const aa = P.anyActOption(g, v); if (aa) return aa; }
      if (v.step === 'blockers' && v.fights) {
        const fs = v.fights, mine = g === fs.ag;
        if (!mine && ex('fog')) { const f = P.chooseFog(g, fs) || P.chooseGambit(g, fs); if (f) return f; }
        // T326 (Mirror Match): a spell that makes a token copy blocking each creature attacking us (effects.js 'mirror_block'), cast
        // once blockers are declared when at least one attacker is ours to face
        if (!mine && fs.assign && fs.assign.some(([a, p]) => a && a.zone === 'battlefield' && a.attacking && p && !p.dead && p.game === g)) {
          const RRF = require('./read/repeat_for_each');
          for (const o of g.you.hand) {
            if (o.def.isPermanent || !spellEffects(o.def).some(e => e.op === 'repeat_for_each' && (RRF.read(e, { text: o.def.text || '' }, o.def) || {}).form === 'mirror_block')) continue;
            const info = handCast(g, o); if (info) return { obj: o, info };
          }
        }
        if (!mine && ![...fs.blocks.values()].some(b => b.dg === g)) return null;
        if (!mine) { const bo = P.bandingBlock(g, fs); if (bo) return bo; }   // trip3 (banding)
        const pairs = [...fs.blocks].filter(([a]) => a.zone === 'battlefield').map(([att, block]) => ({ att, block }));
        const unblocked = mine ? fs.assign.filter(([a, p]) => a.zone === 'battlefield' && p && !p.dead && !fs.blocks.has(a)).map(([att, opp]) => ({ att, opp })) : [];
        if (mine) { const sp = P.selfPumpAfterBlocks(g, pairs, unblocked); if (sp) return sp; }
        return P.chooseTrick(g, { role: mine ? 'attack' : 'block', ag: fs.ag, pairs, unblocked });
      }
      if (g === v.active) return null;
      if (v.step === 'combat' && !v.top) { const ta = P.tapAttacker(g, v.active); if (ta) return ta; }
      if (v.step === 'end_combat') return P.endCombatAct(g, v.active);   // T326 (Desert)
      if (v.step === 'attackers') return P.instantAction(g, { kind: 'attack', active: v.active });
      if (v.step === 'end') return P.instantAction(g, { kind: 'end', active: v.active, next: g.table.nextLiving(v.active) === g });
      return null;
    },
    /**
     * T158: an ability any player may activate (read/any_activate.js), with the stack empty:
     *  - "only during their draw step" (Well of Knowledge): in our own draw step, once, when it is worth it (effects.estimate) and
     *    the library is not running low; whoever controls the permanent.
     *  - "this creature loses <keyword> until end of turn" on an OPPONENT's creature fighting us (its controller never wants it):
     *    flying, as it attacks us and we have a creature that could block it then; first strike / trample / its damage
     *    prevention (Glittering Lynx), once blocks are declared and it is in a fight with ours where the loss changes the result.
     * Once per creature per turn; never with mana the ability cannot be paid with (Game#activatable).
     */
    /** T326: in another player's end of combat step, an ability "activate only during the end of combat step" that deals
     *  damage to an attacking creature (Desert): when an attacker of theirs still there would die of it. */
    /** trip3 (banding, 702.22j): blocks declared, two or more of ours block one attacker (no trample) and none has banding: give one
     *  of them banding (an ability of ours: Baton of Morale, Helm of Chatzuk, Soraya) when our dividing its damage loses fewer of them
     *  than its controller's would (Table#duel predicts it; Table bandSplit). */
    bandingBlock(g, fs) {
      const T = g.table; if (!T || !fs || !fs.blocks) return null;
      const RGK = require('./read/grant_keyword');
      const offers = [];
      for (const o of g.bf) for (const rec of o.def.activated || []) {
        const e = (rec.a.effects || []).find(x => x && x.op === 'grant_keyword' && x.target && x.target.object);
        if (!e || (rec.a.effects || []).length !== 1) continue;
        const rd = RGK.read(e, rec.a, o.def); if (!rd || rd.unread || rd.kw !== 'banding') continue;
        offers.push({ o, rec, e });
      }
      if (!offers.length) return null;
      for (const [att, block] of fs.blocks) {
        if (block.dg !== g || att.zone !== 'battlefield') continue;
        const ag = fs.ag, live = block.blockers.filter(b => b.zone === 'battlefield' && g.bf.includes(b));
        if (live.length < 2 || ag.chars(att).keywords.has('trample') || live.some(b => g.chars(b).keywords.has('banding'))) continue;
        const now = T.duel(ag, att, block, false).killed.length;
        const parts = T.bandSplitOf(g, live, Math.max(0, ag.combatPower(att)), ag.chars(att).keywords.has('deathtouch'));
        const after = live.filter((b, i) => parts[i] > 0 && (ag.chars(att).keywords.has('deathtouch') || parts[i] + (b.damage || 0) >= g.chars(b).toughness)).length;
        if (after >= now) continue;
        for (const { o, rec, e } of offers) {
          const b = live.find(x => F.matches(g, Object.assign({}, e.target.object, { controller: null }), x, o));
          if (!b) continue;
          const info = g.activatable(o, rec); if (!info) continue;
          return { obj: o, rec, info, target: b };
        }
      }
      return null;
    },
    endCombatAct(g, ag) {
      if (!ag || !ag.combat) return null;
      for (const o of g.bf) for (const rec of o.def.activated || []) {
        const rd = rec.a && RA.read(rec.a, o.def);
        if (!rd || rd.unread || rd.t.step !== 'end_combat') continue;
        const e = (rec.a.effects || []).find(x => x && x.op === 'damage');
        const n = e && e.n && e.n.kind === 'fixed' ? e.n.value : 0;
        if (!n || !/\battacking\b/i.test(rec.a.text || '')) continue;
        const kill = ag.bf.filter(a => a.attacking && ag.isCreature(a) && ag.chars(a).toughness - (a.damage || 0) <= n && !ag.hasKw(a, 'indestructible'));
        if (!kill.length) continue;
        const info = g.activatable(o, rec);
        if (info) return { obj: o, rec, info, target: kill.sort((x, y) => (y.def.mv || 0) - (x.def.mv || 0))[0] };
      }
      return null;
    },
    /** a3604 game 22: blockers declared, an attacker of ours with a self pump paid with mana (selfPumpOnly): unblocked, pumped
     *  with the mana there is (damage to the player); blocked, pumped when one more makes it survive or kill its blocker. */
    selfPumpAfterBlocks(g, pairs, unblocked) {
      const T = g.table; if (!T || !T.duel) return null;
      const recOf = o => (o.def.activated || []).find(r => r && r.a && selfPumpOnly(r.a, o, (r.a.effects || []).filter(Boolean)));
      for (const { att } of unblocked) { if (att.home && att.home !== g) continue; const rec = recOf(att); if (!rec) continue; const info = g.activatable(att, rec); if (info) return { obj: att, rec, info }; }
      for (const { att, block } of pairs) {
        if (att.home && att.home !== g) continue; const rec = recOf(att); if (!rec) continue;
        const pm = (rec.a.effects || [])[0].pump || {}; const r0 = T.duel(g, att, block, false);
        const each = Math.max(1, (/^((?:\{[^}]+\})+)/.exec(String(rec.a.text || '')) || ['', '{1}'])[1].match(/\{/g).length), most = Math.min(10, Math.floor(g.available() / each));
        let worth = false; const before = att.mods;
        try { for (let n = 1; n <= most && !worth; n++) { att.mods = (before || []).concat([{ p: (pm.p || 0) * n, t: (pm.t || 0) * n, until: 'eot' }]); g.dirty(); const r1 = T.duel(g, att, block, false); worth = !!r1 && ((r0.attDies && !r1.attDies) || r1.killed.length > r0.killed.length); } }
        finally { att.mods = before; g.dirty(); }
        if (worth) { const info = g.activatable(att, rec); if (info) return { obj: att, rec, info }; }
      }
      return null;
    },
    anyActOption(g, v) {
      const T = g.table; if (!T) return null;
      const key = T.turnId();
      const cands = T.games.filter(h => !h.eliminated).flatMap(h => h.bf.filter(o => RAA.ofDef(o.def)).map(o => ({ o, h, r: RAA.ofDef(o.def) })));
      if (!cands.length) return null;
      const used = o => o.anyActBy && o.anyActBy.key === key && o.anyActBy.seats.has(g);
      const mark = o => { if (!o.anyActBy || o.anyActBy.key !== key) o.anyActBy = { key, seats: new Set() }; o.anyActBy.seats.add(g); };
      const tryAct = o => { const rec = o.def.activated.find(x => RAA.of(x.a, o.def)); const info = rec && g.activatable(o, rec); if (!info) return null; mark(o); return { obj: o, rec, info }; };
      for (const { o, r } of cands) {
        if (used(o)) continue;
        const effs = r.a.effects || [];
        // T162: "Only your opponents may activate this ability" (Soul Ransom: discard two cards, the Aura's controller sacrifices
        // it and draws two): an opponent's Aura holding a creature we own, worth it when that creature costs 3 or more and we
        // keep a card after discarding two; on our own turn with the stack empty
        if (r.oppsOnly) {
          const h = o.home, c = o.attachedTo;
          if (!h || h === g || !c || c.zone !== 'battlefield' || v.active !== g || v.top) continue;
          if ((c.home || h).ownerSeat(c) !== g || (c.def.mv || 0) < 3 || g.you.hand.length < 3) continue;
          const x = tryAct(o); if (x) return x;
          continue;
        }
        // trip3 (Capricopian): the player it attacks, in the declare attackers step, sends it at another player (its +1/+1 counter
        // then fights someone else); only with such a player and when it would deal us damage
        if (r.attacked) {
          if (v.step !== 'attackers' || v.top || !o.attacking) continue;
          const h = T.games.find(x => x.bf.includes(o)); if (!h || h === g) continue;
          const at = h.attackPlan && h.attackPlan.get(o); if (!at || at.game !== g || (h.walkerPlan && h.walkerPlan.get(o))) continue;
          if (!h.livingOpps().some(p => p.game !== g && h.mayAttackAt(o, p))) continue;
          const x = tryAct(o); if (x) return x;
          continue;
        }
        if (r.drawStep) {
          if (v.step !== 'draw' || g !== v.active) continue;
          if (effs.some(e => e.op === 'draw') && g.you.library.length <= 20) continue;
          if (!(effects.estimate(g, effs, { src: o }) > 0)) continue;
          const x = tryAct(o); if (x) return x;
          continue;
        }
        // c5c34c (Mercenaries): "{3}: The next time this creature would deal damage to you this turn, prevent that damage. Any player may
        // activate this ability.": an opponent's creature attacking us, unblocked once blocks are declared, that would hurt us
        if (effs.length === 1 && effs[0].op === 'prevent_damage' && effs[0].rd && effs[0].rd.once && effs[0].rd.from && effs[0].rd.from.self && effs[0].rd.to && effs[0].rd.to.k === 'you') {
          const h2 = o.home; if (!h2 || h2 === g || !o.attacking || v.top || v.step !== 'blockers' || !v.fights || !v.fights.blocks || v.fights.ag !== h2) continue;
          const p = h2.attackPlan && h2.attackPlan.get(o); if (!p || p.game !== g || (h2.walkerPlan && h2.walkerPlan.get(o))) continue;
          if (((v.fights.blocks.get(o) || {}).blockers || []).some(b => b.zone === 'battlefield') || !(h2.combatPower(o) > 0) || o.mercKey === key) continue;
          const x = tryAct(o); if (x) { o.mercKey = key; return x; }
          continue;
        }
        const h = o.home; if (!h || h === g || !h.isCreature(o)) continue;
        const lose = effs.filter(e => e.op === 'restriction').map(e => RS.of(e, { text: r.a.text }, 'activated'));
        if (lose.length !== 1 || effs.length !== 1) continue;
        const rd = lose[0], kws = rd.form === 'lose_kw' ? rd.loseKw || [] : [];
        const ch = h.chars(o);
        if (v.step === 'attackers' && g !== v.active && h === v.active && o.attacking) {
          const p = h.attackPlan && h.attackPlan.get(o);
          if (!p || p.game !== g || !kws.includes('flying') || !ch.keywords.has('flying')) continue;
          // a creature of ours that could block it once it loses flying, and none that could block it now
          const could = g.bf.filter(b => g.isCreature(b) && !b.tapped);
          if (!could.length || could.some(b => { const k = g.chars(b).keywords; return k.has('flying') || k.has('reach'); })) continue;
          const x = tryAct(o); if (x) return x;
          continue;
        }
        if (v.step !== 'blockers' || !v.fights || !v.fights.blocks) continue;
        const fs = v.fights;
        // the creatures of ours it fights: it attacks and our creatures block it, or it blocks an attacker of ours
        const vs = o.attacking && fs.ag === h ? ((fs.blocks.get(o) || {}).blockers || []).filter(b => b.zone === 'battlefield' && g.bf.includes(b))
          : fs.ag === g ? [...fs.blocks].filter(([, b]) => (b.blockers || []).includes(o)).map(([a2]) => a2).filter(a2 => a2.zone === 'battlefield') : [];
        if (!vs.length) continue;
        let worth = false;
        if (kws.includes('first strike') && ch.keywords.has('first strike') && !ch.keywords.has('double strike')) worth = vs.some(b => !g.chars(b).keywords.has('first strike'));
        if (kws.includes('trample') && ch.keywords.has('trample') && o.attacking) worth = true;
        if (rd.form === 'lose_prev' && o.prevLostKey !== key) worth = vs.reduce((n, b) => n + Math.max(0, g.combatPower(b)), 0) >= Math.max(1, ch.toughness - (o.damage || 0));
        if (!worth) continue;
        const x = tryAct(o); if (x) return x;
      }
      return null;
    },
    /**
     * Another player's attackers are blocked: a fog (an instant, or Spore Frog's sacrifice) when the
     * combat damage coming at us is lethal, or most of our life, or would kill several of our creatures.
     */
    chooseFog(g, fs) {
      if (g.table.fog && g.table.fog.key === g.table.turnId()) return null;
      const FOG = /prevent all combat damage that would be dealt this turn/i;
      if (!this.combatHurts(g, fs)) return null;
      for (const o of g.you.hand) if (!o.def.isPermanent && FOG.test(o.def.text || '')) { const info = handCast(g, o); if (info) return { obj: o, info }; }
      for (const o of g.bf) for (const rec of o.def.activated) if (FOG.test(rec.a.text || '')) { const info = g.activatable(o, rec); if (info) return { obj: o, rec, info }; }
      return null;
    },
    /** Illusionist's Gambit: the same danger as a fog, and the attackers go at someone else in an extra combat. */
    chooseGambit(g, fs) {
      if (!this.combatHurts(g, fs)) return null;
      for (const o of g.you.hand) if (!o.def.isPermanent && /remove all attacking creatures from combat/i.test(o.def.text || '')) { const info = handCast(g, o); if (info) return { obj: o, info }; }
      return null;
    },
    /** The combat damage coming at us is lethal, or most of our life, or would kill several of our creatures. */
    combatHurts(g, fs) {
      let incoming = 0, cmd = 0, losses = 0;
      for (const [att, p] of fs.assign) {
        if (att.zone !== 'battlefield' || !p || p.game !== g) continue;
        const ch = fs.ag.chars(att), n = Math.max(0, ch.power) * (ch.keywords.has('double strike') ? 2 : 1);
        if (fs.blocks.has(att)) { const r = g.table.duel(fs.ag, att, fs.blocks.get(att), false); incoming += r.through; losses += r.killed.reduce((s, b) => s + threat(g, b), 0); continue; }
        incoming += n; if (att.isCommander) cmd = Math.max(cmd, n + (p.cmdDmg || 0));
      }
      return incoming >= g.you.life || cmd >= 21 || (incoming >= 7 && incoming * 2 >= g.you.life) || losses >= 8;
    },
    /**
     * (v: Icy Manipulator, Gideon's Lawkeeper and the like were worth nothing on an opponent's turn, the pilot had no window before
     * their attack) Another player's beginning of combat, nothing declared yet: an activated ability of ours that only taps one target
     * creature (riders on it allowed, no cost but mana and {T}) taps their strongest creature that could attack us, 3 power or more
     * (a commander 2), when the mana it takes leaves enough for the instant-speed cards in hand.
     */
    tapAttacker(g, ag) {
      if (!g.table || !ag || ag === g || !ag.combat || (ag.combat.declared || []).length || (ag.combat.attackers || []).length || ag.eliminated) return null;
      const me = ag.livingOpps().find(p => p.game === g); if (!me) return null;
      const pw = a => { const c = ag.chars(a); return Math.max(0, c.power) * (c.keywords.has('double strike') ? 2 : 1); };
      const ready = ag.bf.filter(a => a.zone === 'battlefield' && !a.phasedOut && ag.isCreature(a) && !ag.cantAttackWhy(a) && (!ag.mayAttackAt || ag.mayAttackAt(a, me)) && pw(a) >= (a.isCommander ? 2 : 3)
        && !ag.hasKw(a, 'hexproof') && !ag.hasKw(a, 'shroud')).sort((x, y) => pw(y) - pw(x));
      if (!ready.length) return null;
      const RIDER = new Set(['put_counter', 'restriction', 'draw', 'scry']);
      const tapOne = e => e && e.op === 'tap' && e.target && e.target.n_targets === 1 && e.target.object && !e.target.object.all && !e.target.object.or_self && e.target.object.controller !== 'you' && !e.target.object.zone && !(e.rd && e.rd.toggle) && !e.condition
        && (!(e.target.object.types || []).length || e.target.object.types.includes('creature') || e.target.object.types.includes('permanent'));
      const keep = Math.max(0, ...g.you.hand.filter(o => o.def && !o.def.isLand && isInstant(o.def)).map(o => o.def.mv || 0));
      for (const o of g.bf) {
        if (o.phasedOut || o.zone !== 'battlefield') continue;
        for (const rec of o.def.activated || []) {
          const a = rec.a, es = (a && a.effects) || [], c = (a && a.cost) || {};
          if (!es.length || es.filter(tapOne).length !== 1 || !es.every(e => tapOne(e) || (e && RIDER.has(e.op) && !(e.target && e.target.n_targets)))) continue;
          if (Object.keys(c).some(k => k !== 'mana' && k !== 'tap' && c[k])) continue;
          const f = Object.assign({}, es.find(tapOne).target.object, { controller: null });
          const want = ready.find(x => { try { return F.matches(ag, f, x, o) !== false; } catch (_) { return false; } });
          if (!want) continue;
          const info = g.activatable(o, rec); if (!info) continue;
          const spent = info.cost ? (info.cost.generic || 0) + (info.cost.pips || []).length : 0;
          if (spent && g.available() - spent < keep) continue;
          g.tapWant = { o: want, key: g.table.turnId() };
          return { obj: o, rec, info };
        }
      }
      return null;
    },
    /**
     * Another player's turn, at one of the table's windows. `w.kind` is 'attack' (their attackers
     * are declared) or 'end' (their end step; `w.next` when our turn is the next one).
     * Returns { obj, info, target? } for one spell to cast now, or null.
     */
    instantAction(g, w) {
      const ag = w.active;
      if (w.kind === 'attack') {
        const plan = ag.attackPlan;
        const mine = (ag.combat ? ag.combat.attackers : []).filter(a => a.zone === 'battlefield' && plan && plan.get(a) && plan.get(a).game === g);
        // (mix405 g16 / mix407 g5, Saavik, Stoic Student: "Flash. When Saavik enters, she deals X damage to target attacking or blocking
        // creature an opponent controls", never cast from the command zone: no attack came at us): a flash permanent whose own
        // enters-trigger removes an attacking creature comes down at an attack on another player too, when it takes one worth it
        if (!mine.length) { const fl = flashEtbKill(g, 5, true); return fl; }
        const pw = a => { const c = ag.chars(a); return Math.max(0, c.power) * (c.keywords.has('double strike') ? 2 : 1); };
        const lethal = mine.reduce((n, a) => n + pw(a), 0) >= g.you.life;
        // Kill the attacker that matters.
        for (const a of mine.slice().sort((x, y) => pw(y) - pw(x))) {
          if (!(lethal || pw(a) >= 5 || (a.isCommander && pw(a) >= 3))) continue;
          const r = removalFor(g, a);
          if (r) return Object.assign(r, { target: a });
        }
        // (a340 game 35: Solitude evoked at 2 life after a lethal attack, its enters exile aimed at a creature that was not attacking):
        // a flash permanent whose own enters-trigger removes a creature, aimed at the attacker that matters (etbWant, Table#run)
        for (const a of mine.slice().sort((x, y) => pw(y) - pw(x))) {
          if (!(lethal || pw(a) >= 5 || (a.isCommander && pw(a) >= 3))) continue;
          if (ag.hasKw(a, 'hexproof') || ag.hasKw(a, 'shroud')) continue;
          for (const o of offTurnFlash(g)) {
            const etb = selfEtbOf(o.def);
            if (!etb.some(e => e && (e.op === 'exile' || e.op === 'destroy' || e.op === 'bounce') && e.target && e.target.object && (e.target.object.types || []).includes('creature') && e.target.object.controller !== 'you' && F.matches(g, Object.assign({}, e.target.object, { controller: null }), a, o))) continue;
            const info = o.zone === 'command' ? g.castable(o, 'command') : handCast(g, o);
            if (info) return { obj: o, info, etbWant: a };
          }
        }
        // A flash creature, when it makes a good blocker.
        for (const o of g.you.hand) {
          const d = o.def;
          if (!d.isCreature || !d.isPermanent || !require('./read/keyword').hasFlash(d)) continue;
          const bp = d.basePower || 0, bt = d.baseToughness || 0;
          const good = lethal || mine.some(a => {
            const c = ag.chars(a);
            if (c.keywords.has('flying') && !d.keywords.has('flying') && !d.keywords.has('reach')) return false;
            return (bp >= c.toughness - a.damage && pw(a) < bt) || (pw(a) >= 3 && bt > pw(a));
          });
          if (!good) continue;
          const info = handCast(g, o);
          if (info) return { obj: o, info };
        }
        // (mix303 g9, Sigrid, God-Favored: "Flash. When Sigrid enters, exile up to one target attacking or blocking creature", held
        // out of our own main phases for that moment and never cast when it came, so it sat in the command zone all game): a flash
        // permanent whose own enters-trigger takes an attacking creature comes down once one attacks us, from hand or the command zone
        for (const o of offTurnFlash(g)) {
          const etb = selfEtbOf(o.def);
          if (!etb.some(e => e && e.target && e.target.object && /\battacking\b/i.test(String(e.target.object.text || '')) && (REMOVAL_OPS.has(e.op) || e.op === 'damage' || e.op === 'tap'))) continue;
          if (deadNow(g, etb, { src: o })) continue;
          const info = o.zone === 'command' ? g.castable(o, 'command') : handCast(g, o);
          if (info) return { obj: o, info };
        }
        // (mix373 g8, Tuvok, Chief Tactical Officer: "Flash. When Tuvok enters during the declare attackers step, choose up to two target
        // attacking creatures. For each of them, you may reselect which player or permanent that creature is attacking", held in the command
        // zone while an attack took us from 15 to 1): a flash permanent whose own enters-trigger sends attackers elsewhere comes down when the
        // attack at us is lethal or heavy (5 power, or a commander's 3) and another opponent is there to take it
        if ((lethal || mine.some(a => pw(a) >= 5 || (a.isCommander && pw(a) >= 3))) && g.livingOpps().some(p => p.game && p.game !== ag))
          for (const o of offTurnFlash(g)) {
            if (!selfEtbOf(o.def).some(e => e && /\breselect which player\b/i.test(String(e.text || '')))) continue;
            const info = o.zone === 'command' ? g.castable(o, 'command') : handCast(g, o);
            if (info) return { obj: o, info };
          }
        return null;
      }
      // End of another player's turn: the mana is about to untap anyway if ours is next.
      const need = w.next ? 5 : 9;
      let best = null;
      for (const o of g.you.hand) {
        if (!holdRemoval(g, o.def)) continue;
        // tw a301 game 1 (Saw in Half at the end of a turn on an opponent's Overlord of the Mistmoors: two copies, four Insects): a removal
        // whose target's controller gets copies back is no end-step answer to an opponent's creature (copyBackPick aims it at our own)
        if (copiesBack(o.def)) continue;
        let target = null;
        for (const x of g.foreignBf()) if (canHit(g, o.def, x) && (x.isToken || !blinkSpell(o.def)) && (!target || threat(g, x) > threat(g, target))) target = x;
        if (!target || threat(g, target) < need) continue;
        const info = handCast(g, o);
        if (info && (!best || threat(g, target) > best.v)) best = { obj: o, info, target, v: threat(g, target) };
      }
      if (best) return best;
      // (mix405 g1, Red Guardian, Super-Soldier: "Flash. When Red Guardian enters, destroy target creature an opponent controls that dealt
      // damage this turn", never cast in nine rounds): at any other player's end step, a flash permanent whose own enters-trigger
      // removes a creature of theirs worth it that is there now
      { const fl = flashEtbKill(g, w.next ? 3 : 5, false); if (fl) return fl; }   // (it leaves a body too: a lower bar than a removal spell's)
      if (w.next) for (const o of offTurnFlash(g)) {   // (mix303 g9: a flash commander too)
        if (priority(g, o) <= 0) continue;
        const info = o.zone === 'command' ? g.castable(o, 'command') : handCast(g, o);
        if (info) return { obj: o, info };
      }
      if (w.next && ex('spareprot')) { const sp = this.spareGuard(g); if (sp) return sp; }
      return null;
    },
    /**
     * The turn before ours, with mana that untaps anyway: a spare protection or pump instant whose effect lasts — a +1/+1
     * counter (Snakeskin Veil, Biosynthic Burst), a Role token (Royal Treatment), life (Tamiyo's Safekeeping) — on our best
     * creature. Spare: another protection card stays in hand, or the hand is big enough that cards go at cleanup. Judged on
     * Helga: her protection spells were cast only against targeted removal, sat in hand all game and were discarded to hand size.
     */
    spareGuard(g) {
      const guards = g.you.hand.filter(o => !o.def.isLand && !o.def.isPermanent && (protection(o.def) || trickOf(o.def, g)));
      const full = g.you.hand.length >= 7;
      if (!(guards.length >= 2 || (full && guards.length))) return null;
      const lasting = d => spellEffects(d).some(e => ((e.op === 'put_counter' && (e.counter_kind || '+1/+1') === '+1/+1') || e.op === 'create_token' || e.op === 'gain_life' || e.op === 'draw'));
      const mine = g.bf.filter(x => g.isCreature(x) && !x.phasedOut && !g.hasKw(x, 'shroud')).sort((a, b) => threat(g, b) - threat(g, a));
      if (!mine.length) return null;
      for (const o of guards.filter(x => lasting(x.def)).sort((a, b) => a.def.mv - b.def.mv)) {
        // tw r11 game 3 (Inspiring Call at an opponent's end step, no creature with a +1/+1 counter: no card drawn, and indestructible
        // until a turn that is ending): a spell every step of which does nothing now
        if (deadNow(g, spellEffects(o.def), { src: o })) continue;
        if (sacLeavesNone(g, o)) continue;   // (twin a132, Duty Beyond Death: its sacrifice would leave no creature to get it)
        const pr = protection(o.def);
        const t = mine.find(x => !pr || pr.mass || !pr.types.length || pr.types.some(ty => ty === 'permanent' || x.def.types.has(ty)));
        if (!t) continue;
        const info = handCast(g, o);
        if (info) return { obj: o, info, target: t };
      }
      return null;
    },
    /**
     * Blockers are declared. `w.role` is 'attack' (our attackers) or 'block' (our blockers);
     * `w.pairs` the blocked fights, `w.unblocked` our attackers nobody blocked.
     * Returns { obj, info, target } for a trick that wins a fight or adds real damage, or null.
     */
    chooseTrick(g, w) {
      const T = g.table, ag = w.ag, cards = [];
      for (const o of g.you.hand) { const tk = trickNow(g, o.def, o); if (!tk) continue; const info = handCast(g, o); if (info) cards.push({ o, tk, info }); }
      if (!cards.length) return null;
      const withMod = (obj, tk, fn) => {
        const add = [{ p: tk.p, t: tk.to1 ? 1 - g.chars(obj).toughness : tk.t, until: 'eot' }].concat(tk.kws.map(kw => ({ kw, until: 'eot' })));
        const before = obj.mods;
        obj.mods = (before || []).concat(add); g.dirty();
        const r = fn();
        obj.mods = before; g.dirty();
        return r;
      };
      let best = null;
      const offer = (c, target, gain) => { gain -= c.o.def.mv * 0.25; if (gain >= 2 && (!best || gain > best.gain)) best = { obj: c.o, info: c.info, target, gain }; };
      for (const { att, block } of w.pairs) {
        if (w.role === 'attack') {
          const r0 = T.duel(ag, att, block, false);
          for (const c of cards) {
            const r1 = withMod(att, c.tk, () => T.duel(ag, att, block, false));
            offer(c, att, (r0.attDies && !r1.attDies ? threat(g, att) : 0) + r1.killed.filter(b => !r0.killed.includes(b)).reduce((n, b) => n + 1.5 + threat(g, b) * 0.5, 0) + (r1.through - r0.through) * 0.5);
          }
        } else if (block.dg === g) {
          const r0 = T.duel(ag, att, block, false);
          for (const b of block.blockers) for (const c of cards) {
            const r1 = withMod(b, c.tk, () => T.duel(ag, att, block, false));
            offer(c, b, (r0.killed.includes(b) && !r1.killed.includes(b) ? threat(g, b) : 0) + (!r0.attDies && r1.attDies ? threat(ag, att) * 0.75 : 0));
          }
        }
      }
      if (w.role === 'attack') {
        const dmg = a => { const c = g.chars(a); return Math.max(0, g.combatPower(a)) * (c.keywords.has('double strike') ? 2 : 1); };
        for (const { att, opp } of w.unblocked) {
          const total = w.unblocked.filter(u => u.opp === opp).reduce((n, u) => n + dmg(u.att), 0);
          for (const c of cards) {
            const extra = withMod(att, c.tk, () => dmg(att)) - dmg(att);
            if (extra <= 0) continue;
            // A protection spell is not spent on a few extra points of damage.
            offer(c, att, total < opp.life && total + extra >= opp.life ? 20 : extra >= 2 && !protection(c.o.def) ? 1.5 + extra * 0.5 : 0);
          }
        }
      }
      return best;
    },
    /**
     * Blocks, as the defending player. Take a block that kills the attacker and survives; trade
     * when the attacker is worth more than the blocker; chump only to stay alive.
     */
    /** A creature blocking several attackers divides its combat damage (510.1d): lethal to each in turn (Table#blockShare). */
    chooseBlockSplit(g, blocker, attackers, power, dflt) { return dflt; },
    /**
     * T28: a cost to block (509.1d, Archangel of Tithes: {n} for each blocking creature, Table#blockTax). Which of the declared
     * blockers to pay for: as many as the mana (not the blockers' own) pays for, in the order chooseBlocks declared them.
     * The person's twin is human.js chooseBlockTax.
     */
    chooseBlockTax(g, blockers, n) {
      const { planPayment } = require('./mana');
      const srcs = g.sourcesFor(null).filter(x => !blockers.includes(x.obj));
      let k = blockers.length;
      while (k > 0 && !planPayment({ generic: n * k, pips: [] }, g.you.pool, srcs)) k--;
      return blockers.slice(0, k);
    },
    chooseBlocks(g, attackers, info) {
      const ag = info.attacker, T = info.table, out = new Map();
      const free = g.bf.filter(o => g.isCreature(o) && g.blockReady(o));
      const used = new Set();
      const stat = a => { const c = ag.chars(a); return { p: Math.max(0, ag.combatPower(a)) * (c.keywords.has('double strike') ? 2 : 1), t: c.toughness - a.damage, k: c.keywords }; };
      const order = attackers.slice().sort((a, b) => stat(b).p - stat(a).p);
      const able = a => free.filter(b => !used.has(b) && T.canBlock(g, b, ag, a));
      const tapN = tapNKind(g);   // (ex('tapnhome')) the creatures a "tap N <kind>" ability waits on: no trades, no spare chumps (blocks that keep us alive still)
      for (const a of order) {
        const A = stat(a);
        if (A.k.has('menace')) continue;                                   // two blockers for one attacker: only as a chump, below
        let pick = null, pickScore = -Infinity;
        for (const b of able(a)) {
          const B = g.chars(b);
          const bp = g.combatPower(b); let kills = bp >= A.t || (B.keywords.has('deathtouch') && bp > 0);
          const dies = (A.p >= B.toughness - b.damage || (A.k.has('deathtouch') && A.p > 0)) && !B.keywords.has('indestructible');
          const fsA = A.k.has('first strike') || A.k.has('double strike'), fsB = B.keywords.has('first strike') || B.keywords.has('double strike');
          // mix210/006 (Lightning Runner, double strike, blocked by Coiling Oracle), mix204/025: an attacker's first-strike hit that kills
          // the blocker means the blocker deals no damage back (510.4): not a trade, just a dead blocker
          const a1 = Math.max(0, ag.combatPower(a));
          if (fsA && !fsB && dies && (a1 >= B.toughness - b.damage || (A.k.has('deathtouch') && a1 > 0))) kills = false;
          // mix200/025 (Toski, Bearer of Secrets, blocked by a Relic Retriever at 40 life): nothing kills an indestructible attacker by damage
          if (A.k.has('indestructible')) kills = false;
          const firstStrikeSaves = fsB && kills && !fsA;
          if (tapN && dies && !firstStrikeSaves && tapN.fits(b)) continue;
          let score = -Infinity;
          if (kills && (!dies || firstStrikeSaves)) score = 100 - threat(g, b);                    // eat it for free: cheapest blocker that does
          else if (kills && dies && !b.isCommander && threat(ag, a) >= threat(g, b) * P.blockTrade) score = 50 + threat(ag, a) - threat(g, b);   // a good trade
          else if (!dies && (A.p >= 3 || A.k.has('indestructible'))) score = 20 - threat(g, b);   // a wall: stop the damage (an indestructible one is only ever walled)
          if (score > pickScore) { pickScore = score; pick = b; }
        }
        if (pick && pickScore > -Infinity) { out.set(a, [pick]); used.add(pick); }
      }
      if (ex('dblock')) {
        // Two blockers that together kill a big attacker, losing at most the lesser of them.
        for (const a of order) {
          if (out.has(a)) continue;
          const A = stat(a);
          if (A.p < 4 || A.k.has('first strike') || A.k.has('double strike') || A.k.has('deathtouch') || A.k.has('indestructible')) continue;
          const bl = able(a).filter(b => !b.isCommander).map(b => ({ b, c: g.chars(b) })).filter(x => x.c.power > 0).sort((x, y) => y.c.power - x.c.power);
          let done = false;
          for (let i = 0; i < bl.length && !done; i++) for (let j = i + 1; j < bl.length && !done; j++) {
            const x = bl[i], y = bl[j];
            if (x.c.power + y.c.power < A.t) continue;
            const tx = x.c.toughness - x.b.damage, ty = y.c.toughness - y.b.damage;
            const lost = A.p >= tx + ty ? threat(g, x.b) + threat(g, y.b) : A.p >= Math.min(tx, ty) ? Math.max(A.p >= tx ? threat(g, x.b) : 0, A.p >= ty ? threat(g, y.b) : 0) : 0;
            if (lost < threat(ag, a)) { out.set(a, [x.b, y.b]); used.add(x.b); used.add(y.b); done = true; }
          }
        }
      }
      // Still dying? Chump the biggest attackers with the least valuable creatures.
      const incoming = () => order.filter(a => !out.has(a)).reduce((n, a) => n + stat(a).p, 0);
      const lethal = () => incoming() >= g.you.life || order.some(a => !out.has(a) && a.isCommander && (info.cmdDmg.get(a) || 0) + stat(a).p >= 21);
      for (const a of order) {
        if (!lethal()) break;
        if (out.has(a)) continue;
        const bl = able(a).sort((x, y) => threat(g, x) - threat(g, y));
        const need = stat(a).k.has('menace') ? 2 : 1;
        if (bl.length >= need) { out.set(a, bl.slice(0, need)); for (const b of bl.slice(0, need)) used.add(b); }
      }
      if (lethal()) {
        // The blocks worth making leave us dead (a blocker spent eating a small attacker while the big ones connect): give
        // them up and block only to stay alive, the biggest attackers first. Kept only if it does keep us alive.
        const was = new Map(out), wasUsed = new Set(used);
        out.clear(); used.clear();
        for (const a of order) {
          if (!lethal()) break;
          const bl = able(a).sort((x, y) => threat(g, x) - threat(g, y));
          const need = stat(a).k.has('menace') ? 2 : 1;
          if (bl.length >= need) { out.set(a, bl.slice(0, need)); for (const b of bl.slice(0, need)) used.add(b); }
        }
        if (lethal()) { out.clear(); used.clear(); for (const [a, bs] of was) out.set(a, bs); for (const b of wasUsed) used.add(b); }
      }
      if (ex('chump')) {
        // Not dead yet, but a hit this size leaves us in range of the rest of the table: spare tokens take the big ones.
        for (const a of order) {
          const inc = incoming();
          if (inc < 4 || g.you.life - inc > P.chump) break;
          if (out.has(a) || stat(a).p < 3 || stat(a).k.has('menace') || stat(a).k.has('trample')) continue;
          const bl = able(a).filter(b => b.isToken && !hasTapAbility(g, b) && Math.max(0, g.chars(b).power) <= 1 && !(tapN && tapN.fits(b)));
          if (bl.length) { out.set(a, [bl[0]]); used.add(bl[0]); }
        }
      }
      return out;
    },
    // (a306 seed-77306 g32): a creature whose {T} ends the turn stays home on a turn whose end step would cost us the game (endTheTurn)
    chooseAttackers(g) { let l = this.endAttackers(g, this.chooseAttackersT(g));
      // (a305 seed-88305 g15, Atla Palani at 1 life attacking into an opponent's Gilded Goose beside its Bastion of Remembrance,
      // "Whenever a creature you control dies, each opponent loses 1 life": the Goose chumped; a306 seed-77306 g41, Breya at 2 life into
      // Poison-Tip Archer): when one creature dying costs us our life, no attacker a creature of theirs can block
      if (Array.isArray(l) && l.length && g.table && g.table.active === g && !lossMoot(g)) { const per = deathToll(g, null);
        // (a306 seed-99406 g57, The Fantastic Four at 2 life attacking into two blockers under that emblem: both died, 2 life): each
        // attacker a creature of theirs can block is one death at least; only as many of them as our life outlasts, the strongest kept
        if (per > 0 && per * l.length >= g.you.life) { const T = g.table;
          const blockable = a => { const p = g.attackPlan && g.attackPlan.get && g.attackPlan.get(a), hs = p && p.game ? [p.game] : g.livingOpps().map(x => x.game);
            return hs.some(h => h && !h.eliminated && h.bf.some(b => !b.phasedOut && h.isCreature(b) && !b.tapped && (() => { try { return T.canBlock(h, b, g, a); } catch (_) { return true; } })())); };
          // (no more deaths than there are creatures of theirs to block)
          const B = new Set(); for (const a of l) { const p = g.attackPlan && g.attackPlan.get && g.attackPlan.get(a), hs = p && p.game ? [p.game] : g.livingOpps().map(x => x.game);
            for (const h of hs) if (h && !h.eliminated) for (const b of h.bf) if (!b.phasedOut && h.isCreature(b) && !b.tapped && (() => { try { return T.canBlock(h, b, g, a); } catch (_) { return true; } })()) B.add(b); }
          const bl = l.filter(blockable).sort((x, y) => g.combatPower(y) - g.combatPower(x));
          const room = Math.min(bl.length, B.size) * per < g.you.life ? bl.length : Math.max(0, Math.ceil(g.you.life / per) - 1), go = new Set(bl.slice(0, room));
          const keep = l.filter(a => !bl.includes(a) || go.has(a)); for (const a of l) if (!keep.includes(a) && g.attackPlan && g.attackPlan.delete) g.attackPlan.delete(a); l = keep; } }
      if (!Array.isArray(l) || !g.table || g.table.active !== g || !endLossDue(g)) return l;
      const ender = o => (o.def.activated || []).some(rec => rec && rec.a && rec.a.cost && rec.a.cost.tap && /\b(?:may )?end the turn\b/i.test(String(rec.a.text || '')) && (rec.a.effects || []).some(e => e && e.op === 'skip_step'));
      const keep = l.filter(o => ender(o)); if (!keep.length) return l;
      const k = keep[0]; if (g.attackPlan && g.attackPlan.delete) g.attackPlan.delete(k); return l.filter(o => o !== k); },
    // mix160 g39 (Silumgar held 19 creatures back at 15 life under an opponent's Angel's Trumpet, endToll): when the end-step toll on the
    // creatures that stay home is our life, more of those that can attack do, the biggest first, until it is less (or none is left)
    endAttackers(g, list) {
      if (!g.table || !Array.isArray(list) || lossMoot(g) || g.table.active !== g) return list;
      const idle = l => g.bf.filter(c => g.isCreature(c) && !c.tapped && !c.phasedOut && c.attackedKey !== g.turnKey && !l.includes(c)).length;
      const toll = l => endToll(g, { idle: idle(l) });
      if (toll(list) < g.you.life || toll([]) === toll(g.bf)) return list;
      // (mix160 g39: behind Ghostly Prison, each one sent pays its tax out of the mana left)
      const T = g.table, opps = g.livingOpps(), out = list.slice(), plan = g.attackPlan = g.attackPlan || new Map();
      const tax = (c, p) => { try { return (T.attackTax(g, p.game) || 0) + (T.attackTaxEach(g, p.game, c) || 0); } catch (_) { return 0; } };
      let budget = g.available(); for (const c of out) { const p = plan.get(c); if (p && p.game) budget -= tax(c, p); }
      const more = g.bf.filter(c => g.isCreature(c) && !out.includes(c) && canAttack(g, c) && opps.some(p => g.mayAttackAt(c, p))).sort((x, y) => g.combatPower(y) - g.combatPower(x));
      for (const c of more) { if (toll(out) < g.you.life) break;
        const p = opps.filter(q => g.mayAttackAt(c, q) && tax(c, q) <= budget).sort((a, b) => tax(c, a) - tax(c, b) || a.life - b.life)[0]; if (!p) continue;
        budget -= tax(c, p); out.push(c); plan.set(c, p); if (g.walkerPlan) g.walkerPlan.delete(c); }
      return out;
    },
    // mix147 game 30 (The Ur-Sphinx at 5 life attacking with five Sphinxes under its own Kindred Discovery, "Whenever a creature you control
    // of the chosen type … attacks, draw a card", into an opponent's Razorkin Needlehead, "Whenever an opponent draws a card, … deals 1
    // damage to that player"): our own attack triggers' forced draws (drawToll each) and fixed life losses are counted against our life;
    // the weakest attackers that set them off stay home until what is left is less than our life (an attacker's own combat-damage
    // trigger too)
    chooseAttackersT(g) {
      const list = this.chooseAttackers0(g);
      if (!g.table || !Array.isArray(list) || !list.length) return list;
      const per = drawToll(g);
      // (mix267 g10, Black Tom Cassidy with ten huge creatures and two cards left beside its own Toski, Bearer of Secrets, "Whenever a
      // creature you control deals combat damage to a player, draw a card", against a last opponent at 1 life: sent Toski alone each
      // turn and decked): when the swing kills the last opponent through every blocker, the hit's draws and life never come (the
      // game ends on the damage), so only "whenever you attack" tolls count
      const opps = g.livingOpps(), last = opps.length === 1 ? opps[0] : null;
      const ends = !!last && (() => { const bl = last.game.bf.filter(b => last.game.isCreature(b) && last.game.blockReady(b)).length;
        const pw = list.map(a => Math.max(0, g.combatPower(a))).sort((x, y) => y - x).slice(bl);
        return pw.reduce((n, v) => n + v, 0) >= last.life; })();
      const tollOf = (a, cards) => { let n = 0;
        // (a211 g9 replay: Sauron's Orc Army, its Ring-bearer, attacked with an empty library: "Whenever your Ring-bearer attacks, draw a
        // card, then discard a card" decked it) the Ring's loot from level 2 on is a forced draw of the Ring-bearer's attack
        if (a === g.ringBearer && (g.ringLevel || 0) >= 2) n += cards ? 1 : per;
        for (const o of g.bf) { if (o.phasedOut) continue;
          for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.controller_scope !== 'you' || t.condition || t.once_each_turn) continue;
            // (mix170 g9, Barbed Servitor attacking at 1 life: "Whenever this creature deals combat damage to a player, you draw a card and
            // you lose 1 life"): its own hit on a player, counted as if it connects
            // (mix171 g48, Ohran Frostfang: "Whenever a creature you control deals combat damage to a player, draw a card"): our
            // permanents' triggers on the hit of a creature of ours that fits, each attacker's counted
            const dmgT = t.event === 'deal_combat_damage' && t.subject && /\bcombat damage to (?:a player|an opponent|one or more (?:players|opponents))\b/i.test(String(r.a.text || ''));
            const hit = dmgT && o === a && t.subject.or_self, other = dmgT && !t.subject.or_self && t.subject.controller === 'you';
            if (t.event !== 'attack' && !hit && !other) continue;
            if (ends && t.event !== 'attack') continue;
            let k = 0;
            // (tw a214 game 11: Memnarch, the Warden, "Whenever Memnarch attacks, draw a card for each artifact you control", attacking with
            // ten cards left and eight artifacts under its own Windcrag Siege, attack triggers twice: 16 drawn): a count our permanents
            // give (F.quantity), and each extra time an attack makes our triggers trigger (Game#rules attackTrigExtra)
            // (r7 game 51, Ancient Silver Dragon: "Whenever this creature deals combat damage to a player, roll a d20. Draw cards equal to
            // the result", attacking with 13 cards left: drew 14): a die's result, at the most it can roll
            const die = (r.a.effects || []).find(x => x && x.op === 'roll_die' && x.sides);
            const amt = e => { if (e.n.kind === 'fixed') return +e.n.value || 0; if (die && /^equal to the result$/i.test(String(e.n.formula || '').trim())) return +die.sides || 0; if (e.n.kind !== 'count' || !e.n.of || e.n.of.zone || e.n.of.controller !== 'you') return 0;
              let v = null; try { v = F.quantity(g, e.n, { src: o }, null); } catch (_) { v = null; } return v == null || !Number.isFinite(+v) ? 0 : +v; };
            for (const e of r.a.effects || []) {
              // (r15 game 51: two Dragonhawk, Fate's Tempest, "Whenever ~ enters or attacks, exile the top X cards of your library, where X
              // is the number of creatures you control with power 4 or greater", attacking beside Kindred Discovery with 43 cards left:
              // decked mid-combat) the top cards our own attack triggers exile or mill leave the library too (the step's own words
              // say "may" or not: the ability's later "You may play those cards" is not this step's)
              if (cards && e && !e.condition && e.n && (e.op === 'mill' || (e.op === 'exile' && e.zone_from === 'library')) && (!e.target || e.target.who === 'you') && !(e.target && e.target.object)
                && !(e.rd && e.rd.may) && !/\bmay\b/i.test(String(e.text || ''))) { k += amt(e); continue; }
              // (mix211 g18, The Ur-Sphinx attacking with five cards left beside its own Raffine, Scheming Seer, "Whenever you attack, target
              // attacking creature connives X, where X is the number of attacking creatures"): a draw counted on the attackers is one each
              // (a309 game 77, The Ur-Dragon: "Whenever one or more Dragons you control attack, draw that many cards", nineteen Dragons sent
              // beside Dragonhawk's exile with 34 cards left: decked mid-combat) "that many" is one card for each attacker that fits
              // (the ability's later "then you may put a permanent card …" is not this step's "may")
              if (e && e.op === 'draw' && !e.condition && !/\bmay\b/i.test(String(e.text || '')) && e.n && e.n.kind === 'count' && e.n.of && /^(?:attacking creatures|that attacked)$/i.test(String(e.n.of.text || '').trim()) && (!e.target || e.target.who === 'you')) { k += cards ? 1 : per; continue; }
              if (!e || e.condition || optional(r, e) || !e.n) continue;
              if (e.op === 'draw' && (!e.target || e.target.who === 'you')) k += (cards ? 1 : per) * amt(e);
              else if (e.op === 'lose_life' && !cards && (!e.target || e.target.who === 'you') && e.n.kind === 'fixed') k += +e.n.value || 0; }
            if (!k) continue;
            if (t.event === 'attack') { const rr = g.rules(); k *= 1 + (rr.attackTrigExtra || 0) + (rr.attackTrigExtraAny || 0); }
            // (mix149 Krydle of Baldur's Gate, "whenever you attack": a subject this check cannot read is not a gap of the card)
            const s0 = g.skip; let fit = hit; if (!hit) { g.skip = () => {}; try { fit = !t.subject || F.matches(g, other ? Object.assign({}, t.subject, { zone: null }) : t.subject, a, o) !== false; } catch (_) { fit = false; } finally { g.skip = s0; } }
            if (fit) n += k; } }
        // (a305 seed-77305 g13, Aminatou at 10 life attacking with six Zombies and The Void into an opponent's Elesh Norn, "Whenever a
        // source an opponent controls deals damage to you or a permanent you control, that source's controller loses 2 life unless they
        // pay {1}"): each attacker sent at that player deals it damage, blocked or not (unlessPay: the mana that buys them off)
        if (!cards) { const p = g.attackPlan && g.attackPlan.get && g.attackPlan.get(a), h = p && p.game;
          if (h && !h.eliminated) for (const o of h.bf) { if (o.phasedOut) continue;
            for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'dealt_damage' || t.controller_scope !== 'opponent' || t.condition || t.once_each_turn) continue;
              for (const e of r.a.effects || []) { if (!e || e.op !== 'lose_life' || e.condition || !e.n || e.n.kind !== 'fixed') continue;
                const m = /^that source's controller loses \d+ life(?: unless they pay \{(\d+)\})?$/i.exec(String(e.text || '').trim()); if (!m) continue;
                n += +e.n.value || 0; if (m[1]) unlessPay.push({ a, cost: +m[1], v: +e.n.value || 0 }); } } } }
        // (a305 seed-66305 g64, Kaalia at 2 life attacking with three creatures into an opponent's Marchesa's Decree, "Whenever a creature
        // attacks you or a planeswalker you control, that creature's controller loses 1 life"): each attacker sent at that player
        if (!cards) { const p = g.attackPlan && g.attackPlan.get && g.attackPlan.get(a), h = p && p.game;
          if (h && h !== g && !h.eliminated) for (const o of h.bf) { if (o.phasedOut) continue;
            for (const r of o.def.triggers || []) { const t = r.a && r.a.trigger; if (!t || t.event !== 'attack' || t.controller_scope !== 'opponent' || t.condition || t.once_each_turn || !/^attacks you\b/i.test(String((t.subject || {}).text || ''))) continue;
              for (const e of r.a.effects || []) if (e && e.op === 'lose_life' && !e.condition && !optional(r, e) && e.n && e.n.kind === 'fixed' && e.target && e.target.who === 'controller') n += +e.n.value || 0; } } }
        return n; };
      const unlessPay = [];
      // (mix172 g32, Faramir, Prince of Ithilien attacking with a dozen Soldiers beside its own Kindred Discovery, "Whenever a creature you
      // control of the chosen type enters or attacks, draw a card", and 32 cards left: decked): the same trim for the cards those
      // forced draws take, against our library
      const trim = (l, cards, cap) => { unlessPay.length = 0; const tolls = new Map(l.map(a => [a, tollOf(a, cards)]));
        // (the mana we hold pays the cheapest "unless they pay" tolls off, the biggest loss first)
        if (!cards && unlessPay.length) { let m = g.available(); for (const u of unlessPay.slice().sort((x, y) => y.v / y.cost - x.v / x.cost)) { if (m < u.cost) break; m -= u.cost; tolls.set(u.a, tolls.get(u.a) - u.v); } }
        let tot = [...tolls.values()].reduce((k, v) => k + v, 0); if (tot < cap) return l;
        const out = l.slice(), drop = out.filter(a => tolls.get(a) > 0).sort((x, y) => g.combatPower(x) - g.combatPower(y));
        for (const a of drop) { if (tot < cap) break; out.splice(out.indexOf(a), 1); tot -= tolls.get(a); if (g.attackPlan && g.attackPlan.delete) g.attackPlan.delete(a); }
        return out; };
      return trim(lossMoot(g) ? list : trim(list, false, g.you.life), true, g.you.library.length);
    },
    chooseAttackers0(g) {
      if (ctlWaste(g)) return [];
      if (g.table && comboPlan(g)) {
        // a loop ran this turn (combo.js engine / alarmwide): its shortcut makes every attacker lethal now
        if (g._loopTurn === g.turnKey && g._loopKit && g._loopPumped !== g.turnKey) { g._loopPumped = g.turnKey; COMBO.pumpAttackers(g, g._loopKit); }
        return comboAttacks(g, ex('attack') ? expertAttack(g) : null);
      }
      if (g.table && ex('attack')) {
        const list = expertAttack(g), k = tapNKind(g);
        if (!k) return list;
        // (ex('tapnhome')) the creatures a "tap N <kind>" ability is waiting on attack only where no blocker can meet them or the hit finishes the player
        const T = g.table, plan = g.attackPlan || new Map();
        return list.filter(a => {
          if (!k.fits(a)) return true;
          const p = plan.get(a); if (!p || !p.game) return false;
          const ap = Math.max(0, g.combatPower(a));
          return p.life <= ap || !p.game.bf.some(b => p.game.isCreature(b) && p.game.blockReady(b) && T.canBlock(p.game, b, g, a));
        });
      }
      if (g.table) {
        // Send each creature at the opponent it gets through best; keep home what would only die.
        const T = g.table, plan = g.attackPlan = new Map();
        const mine = g.bf.filter(o => g.isCreature(o) && canAttack(g, o)).sort((a, b) => g.chars(b).power - g.chars(a).power);
        const opps = g.livingOpps();
        if (!mine.length || !opps.length) return [];
        const blockersOf = new Map(opps.map(p => [p, p.game.bf.filter(o => p.game.isCreature(o) && p.game.blockReady(o))]));
        const totalPower = mine.reduce((n, o) => n + Math.max(0, g.combatPower(o)), 0);
        const leader = opps.slice().sort((a, b) => (boardPower(b.game) + b.life / 4) - (boardPower(a.game) + a.life / 4))[0];
        // Under pressure (someone could kill us within two of their turns): the better blockers stay home.
        const pressure = Math.max(...opps.map(p => boardPower(p.game)));
        const guard = pressure * 2 >= g.you.life;
        const winsNow = opps.every(p => totalPower >= p.life + blockersOf.get(p).length * 2) && opps.length === 1;
        // Propaganda and its kind: each creature sent at that player costs mana.
        const taxOf = new Map(opps.map(p => [p, T.attackTax(g, p.game)]));
        let budget = g.available();
        for (const a of mine) {
          const A = g.chars(a), ap = Math.max(0, g.combatPower(a));   // (house33: the damage it assigns, Loot's negative power too)
          if (ap <= 0) continue;
          if (guard && !winsNow && !A.keywords.has('vigilance') && A.toughness >= ap && !a.isToken) continue;
          let best = null, bestScore = -Infinity;
          for (const p of opps) {
            const tax = taxOf.get(p) + T.attackTaxEach(g, p.game, a);   // (T326 Nils)
            if (tax > budget || (tax && ap < 2)) continue;
            const bl = blockersOf.get(p).filter(b => T.canBlock(p.game, b, g, a));
            const killers = bl.filter(b => { const B = p.game.chars(b); const bp = Math.max(0, p.game.combatPower(b)); return bp >= A.toughness - a.damage || (B.keywords.has('deathtouch') && bp > 0); });
            const freeKill = killers.filter(b => { const B = p.game.chars(b); return B.keywords.has('indestructible') || (ap < B.toughness - b.damage && !A.keywords.has('deathtouch')); });
            const alpha = totalPower >= p.life + bl.reduce((n, b) => n + Math.max(1, p.game.chars(b).toughness), 0);   // enough to kill them through blocks
            let score;
            if (!bl.length) score = 30;                                     // nobody can block it
            else if (alpha) score = 25;
            else if (!killers.length) score = 20;                           // it survives any block
            else if (!freeKill.length && (a.isToken || a.def.mv <= 2)) score = 5;   // cheap, and takes something with it
            else score = -Infinity;                                         // it would just die
            // Finish a player who is nearly dead; otherwise lean on whoever is furthest ahead.
            if (score > -Infinity) score += (p.life <= totalPower ? 8 : 0) + (p === leader ? 6 : 0) + g.rng() * 2 - tax * 4;
            if (score > bestScore) { bestScore = score; best = p; }
          }
          if (best && bestScore > -Infinity) { plan.set(a, best); budget -= taxOf.get(best) + T.attackTaxEach(g, best.game, a); }
        }
        return mine.filter(a => plan.has(a));
      }
      const all = g.bf.filter(o => g.isCreature(o) && canAttack(g, o)).sort((a, b) => g.chars(b).power - g.chars(a).power);
      // "Whenever a creature you control deals combat damage to a player, draw a card": do not
      // swing so wide that the draws empty the library — unless the swing wins the game.
      const f = forcedDraws(g);
      if (f.hit > 0 && all.length) {
        const lethal = all.reduce((n, o) => n + Math.max(0, g.combatPower(o)), 0) >= g.livingOpps().reduce((n, o) => n + o.life, 0) + 2 * all.length;
        const room = g.you.library.length - 2 * f.turn - 1;  // keep this turn's other draws and next turn's
        const safe = Math.max(0, Math.floor(room / f.hit));
        if (!lethal && safe < all.length) return all.slice(0, safe);
      }
      return all;
    },
    /** Point an attacker at an opponent: finish someone off with the least waste, else pile onto the weakest. */
    /** tw r13 game 25 (a goaded Laboratory Maniac, 2/2, sent at the player with an untapped Sharuum the Hegemon, 5/5, past one with
     *  nothing untapped): a creature that must attack someone other than its goader goes where nothing blocks it, else where no
     *  blocker kills it for free, the lowest life first. */
    chooseForcedDefender(g, o, cands, dflt) {
      const T = g.table; if (!T) return dflt;
      const A = g.chars(o), ap = Math.max(0, g.combatPower(o)), dt = A.keywords.has('deathtouch'), hard = A.keywords.has('indestructible');
      const rank = p => {
        const bl = p.game.bf.filter(b => p.game.isCreature(b) && p.game.blockReady(b) && T.canBlock(p.game, b, g, o));
        if (!bl.length) return 0;
        return !hard && bl.some(b => { const B = p.game.chars(b); return Math.max(0, p.game.combatPower(b)) >= A.toughness - (o.damage || 0) && (B.keywords.has('indestructible') || (!dt && ap < B.toughness - (b.damage || 0))); }) ? 2 : 1;
      };
      return cands.slice().sort((a, b) => rank(a) - rank(b) || a.life - b.life)[0] || dflt;
    },
    chooseDefender(g, attacker, dmg) {
      if (g.table && g.attackPlan && g.attackPlan.has(attacker) && !g.attackPlan.get(attacker).dead) return g.attackPlan.get(attacker);
      const alive = g.livingOpps();
      if (!alive.length) return null;
      const killable = alive.filter(o => o.life <= dmg);
      if (killable.length) return killable.sort((a, b) => b.life - a.life)[0];
      return alive.sort((a, b) => a.life - b.life)[0];
    },
    priority,
  };
  api.chooseAttackers.own = true;   // (house C55: crewAttacks tries the crew only with this pilot's own attack choice, not a scripted one)
  return api;
}

// What an activation could have changed, as one string (mainPhase: an ability that leaves it the same did nothing): every seat's life,
// counters and zone sizes, and each permanent's size, counters, keywords and state (the tapping of lands and of the source is the
// cost, so it is left out).
/** tw a16 (Incubation Druid's "Adapt 3" six times a turn with counters on it): the activation's own payment is no change: the mana
 *  creatures and other mana sources it tapped, and the pool it spent (a pool that grew is one: boardSig's caller compares it). */
function boardSigPaid(g, src) { return boardSig(g, src, true); }
/**
 * house25 (Marvin, Murderous Mimic with Emiel's "{3}: exile another target creature you control, then return it", Emiel's own
 * enters trigger putting back the counter the blink took: 14 blinks of one Delighted Halfling in a turn, Treasures spent on each):
 * the board by name, not object, with the mana tokens spent on it left out. { s, mana }: an activation after which s is the same
 * and the mana tokens are no more changed nothing.
 */
function boardSigLoose(g) {
  const seats = g.table ? g.table.games : [g], out = []; let mana = 0;
  for (const h of seats) {
    const y = h.you;
    if (h.eliminated) { out.push('x'); continue; }
    out.push([y.life, y.poison || 0, y.hand.length, y.library.length, y.graveyard.length, (h.emblems || []).length, JSON.stringify(y.pcounters || {}), y.extraTurns || 0, h.extraCombats || 0].join(','));
    const objs = [];
    for (const o of h.bf) {
      if (o.isToken && manaSourceOf(o) && !h.isCreature(o)) { mana++; continue; }
      const c = o.def.isLand && !h.isCreature(o) ? null : h.chars(o);
      objs.push(o.def.name + ':' + (c ? c.power + '/' + c.toughness + '/' + [...c.keywords].sort().join('.') : '') + ':' + JSON.stringify(o.counters || {}) + ':' + (o.attachedTo ? o.attachedTo.def.name : '') + ':' + (o.faceDown ? 'f' : '') + (o.transformed ? 'T' : '') + (o.goad ? 'g' : ''));
    }
    out.push(objs.sort().join(';'));
  }
  if (g.table) out.push('s' + g.table.stack.length);
  return { s: out.join('|'), mana };
}
const manaSourceOf = o => !!o && !!o.def && ((o.def.manaAbilities || []).length > 0 || !!o.def.tokenMana || (o.def.intrinsicMana || []).length > 0);
function boardSig(g, src, paid) {
  const seats = g.table ? g.table.games : [g], out = [];
  for (const h of seats) {
    const y = h.you;
    out.push(h.eliminated ? 'x' : [y.life, y.poison || 0, y.hand.length, y.library.length, y.graveyard.length, y.exile.length, h.bf.length, y.extraTurns || 0, h.extraCombats || 0, (h.emblems || []).length, JSON.stringify(y.pcounters || {}), paid ? 0 : (y.pool || []).length, (h.endStep || []).length, (h.queue || []).length].join(','));
    for (const o of h.bf) {
      const c = o.def.isLand && !h.isCreature(o) ? null : h.chars(o);
      out.push((o.id || o.def.name) + ':' + (c ? c.power + '/' + c.toughness + '/' + [...c.keywords].sort().join('.') : '') + ':' + JSON.stringify(o.counters || {}) + ':' + (o === src || o.def.isLand || (paid && manaSourceOf(o)) ? '' : o.tapped ? 't' : 'u') + ':' + (o.attachedTo ? o.attachedTo.id || 1 : '') + ':' + (o.mods ? o.mods.length : 0) + ':' + (o.damage || 0) + ':' + (o.faceDown ? 'f' : '') + (o.transformed ? 'T' : '') + (o.goad ? 'g' : '') + (o.crewedKey === h.turnKey ? 'c' : ''));
    }
  }
  if (g.table) out.push('s' + g.table.stack.length);
  return out.join('|');
}

// Whether an ability's effects draw from, or mill, its controller's own library, at any depth ("reveal the top card … otherwise,
// draw a card": Thrasios, Triton Hero). A draw the words give another player does not count.
function drawsOwn(effs) {
  const theirs = e => e.target && /^(?:target_player|target_opponent|each_opponent)$/.test(String(e.target.who || ''));
  const walk = list => (list || []).some(e => e && ((e.op === 'draw' && !theirs(e)) || (e.op === 'mill' && !theirs(e)) || walk(e.sub) || (e.modes && (e.modes.options || []).some(o => walk([].concat(o))))));
  return walk(effs);
}


module.exports = { makePilot, PARAM_DEFAULTS, PARAM_CANDIDATES, pitchCast, handCast, pactUnpayable };
