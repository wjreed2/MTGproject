'use strict';
// The per-card pass of the deck check (docs/30-playtest-vs-ai.md, "Deck check"): every distinct card of the deck is
// exercised once, deterministically, whether or not a test game would have drawn it.
//
// Why: the static pass (deck-check.js staticRecords) only sees what Game#audit reads when a card first appears and
// whether an effect op has a handler at all. Most of what the engine cannot do is decided inside a handler as it runs:
// a filter's words ("toughness X or less"), a quantity ("total mana value X or less"), a condition ("when you spend
// this mana to cast a Dragon"), a choice or a redirect the op's text asks for, an activation cost. Those are only
// logged (Game#skip) when the card actually resolves, so the 24-game sweep found them only when a game drew the card.
//
// For each card, on a fresh 4-seat table (the deck and three sparring decks) with a stocked board — lands, creatures and
// other permanents on every side, cards in every hand and graveyard — the card is:
//   cast (for its cost when the mana allows, else without paying it, X = 3) or played, and resolved; put onto the
//   battlefield if it is a permanent that could not be cast; every activated, loyalty, hand and graveyard ability
//   activated once; each other way to cast it (flashback, escape…) tried from its zone; then a full round of turns is
//   played, and every triggered ability that did not trigger in it is set off once with an event of its kind.
// Everything the engine skipped on the deck's own seat is collected, as the sweep does, plus any throw.
const sim = require('../../engine2/sim');
const coverage = require('../../engine2/sim/coverage');
const RA = require('../../engine2/sim/read/activated');   // P11: ability costs and timing (a.rd)
/**
 * The table an activated ability's timing asks for while the card pass tries it (P11, read/activated.js rd.t): its controller's
 * main phase for "as a sorcery" / "during your turn", an opponent's turn, the upkeep, a combat (declared attackers, blocks) for
 * the combat-only ones; a {Q} ability's permanent tapped. Returns the undo.
 */
function timeFor(t, g, c, rec) {
  const rd = RA.read(rec.a, c.def), tm = rd.t;
  const save = { active: t.active, step: t.step, phase: g.phase, combat: g.combat };
  const opp = (t.games || []).find(x => x !== g && !x.eliminated);
  let ag = g, aSave = null;
  if (tm.oppTurn && opp) { ag = opp; t.active = opp; }
  else if (tm.sorcery || tm.yourTurn || tm.step || tm.combat || tm.beforeAttackers || tm.afterBlockers || tm.beforeBlockers || rd.boast) t.active = g;
  if ((tm.sorcery && !t.stack.length) || (tm.beforeAttackers && ag === g)) g.phase = 'main1';
  if (tm.step === 'upkeep') { t.step = 'upkeep'; if (tm.stepOf === 'opp' && opp) { ag = opp; t.active = opp; } }
  if (tm.combat || tm.afterBlockers || tm.step === 'declare_blockers' || tm.step === 'declare_attackers') {
    aSave = { phase: ag.phase, combat: ag.combat };
    ag.phase = 'combat'; ag.combat = { attackers: [], declared: [], index: 1, synthetic: true, blocked: tm.afterBlockers || tm.step === 'declare_blockers' ? new Set() : undefined };
    if (tm.step) t.step = tm.step === 'declare_blockers' ? 'blockers' : 'attackers';
  }
  if (rd.boast) c.attackedKey = g.turnKey;
  if (rd.parts.some(p => p.k === 'untap_self')) c.tapped = true;
  return () => { t.active = save.active; t.step = save.step; g.phase = save.phase; if (aSave) { ag.phase = aSave.phase; ag.combat = aSave.combat; } else g.combat = save.combat; };
}

const X_FOR_PASS = 3;
const PHASE_EVENTS = new Set(['upkeep', 'draw_step', 'end_step', 'begin_combat', 'turn_begins', 'main_phase', 'postcombat_main', 'precombat_main', 'cleanup', 'end_combat']);

function pick(arr, n, test) {
  const out = [];
  for (const o of arr) { if (out.length >= n) break; if (test(o)) out.push(o); }
  return out;
}

/** Stock a seat: lands, a few creatures and other permanents on the battlefield, cards in hand and graveyard. */
function stock(g, avoid) {
  const lib = g.you.library;
  // placed, not moved: nothing triggers from the stocking itself
  const take = (n, test, zone) => { for (const o of pick(lib.filter(o => !avoid.has(o.def.name)), n, test)) { g._remove(o); o.zone = zone; g.you[zone].push(o); if (zone === 'battlefield') { o.sick = false; o.tapped = false; o.enteredTurn = 0; } } };
  take(9, o => o.def.isLand, 'battlefield');
  take(3, o => o.def.isCreature && !o.def.isLegendary, 'battlefield');
  take(1, o => o.def.isPermanent && !o.def.isCreature && !o.def.isLand && !o.def.isPlaneswalker && !o.def.isLegendary && !o.def.isAura, 'battlefield');
  take(3, o => !o.def.isLand, 'hand');
  take(1, o => o.def.isLand, 'hand');
  take(2, o => o.def.isCreature, 'graveyard');
  take(2, () => true, 'graveyard');
  for (const o of g.bf) if (o.def.isPlaneswalker) o.counters = Object.assign({}, o.counters, { loyalty: +o.def.loyalty || 3 });
  g.dirty();
}

/** A fresh table for one card: the deck at seat 0 with three sparring decks, all stocked, seat 0 in its main phase. */
function freshTable(mine, others, seed, card, trace) {
  const seats = [{ deck: mine, name: 'deck', pilot: sim.makePilot({ interaction: 'fire' }) }]
    .concat(others.map(x => ({ deck: x.deck, name: x.name, pilot: sim.makePilot({ interaction: 'fire' }) })));
  const t = new sim.Table(seats, { rng: sim.mulberry32(seed), maxTurns: 3, trace: !!trace });
  t.round = 1;
  for (const g of t.games) { g.turn = 1; g.turnSeq = 1; g.turnKey = g.seat === 0 ? 'y1' : 'o0:1'; g._phase(g.seat === 0 ? 'main1' : 'opp'); }
  t.active = t.games[0];
  for (const g of t.games.slice(1)) g.actingOpp = g.opps.find(p => p.game === t.games[0]);
  for (const g of t.games) stock(g, g.seat === 0 ? new Set([card]) : new Set());
  return t;
}

// P31e: a main phase trigger filed as main_phase / turn_begins is heard as the main phase it names
const mainEv = (rec, def, ev) => { const TMN = require('../../engine2/sim/read/trigger_main_phase'); return (rec && TMN.EVENTS.has(ev) && !rec.keyword && TMN.synthEvent(rec, def)) || ev; };
const settle = (t, g) => { g.flush(); if (t.settle) t.settle(); g.flush(); };

/** The trigger's event as the kernel emits it, with a payload of the right kind. */
function synthEvent(g, src, rec) {
  const tr = rec.a.trigger || {};
  let ev = tr.event;
  if (!ev) return null;
  // P27: a leaving head the reader files under another engine event ("one or more land cards are put into your graveyard
  // from anywhere", which the data calls dies): that event (read/trigger_leave.js rd.hear)
  { const TL = require('../../engine2/sim/read/trigger_leave'); if (TL.EVENTS.has(ev) && !rec.keyword) { const rd = TL.read(rec, src.def); if (rd.hear && !rd.hear.includes(ev === 'put_into_graveyard' ? 'to_graveyard' : ev)) ev = rd.hear[0]; } }
  // P28: an attack head the reader files under another engine event ("whenever you attack", "enchanted player is attacked")
  { const TA = require('../../engine2/sim/read/trigger_attack'); if (TA.EVENTS.has(ev) && !rec.keyword) { const rd = TA.read(rec, src.def); if (rd.hear && !rd.hear.length) return null; if (rd.hear && !rd.hear.includes(ev)) ev = rd.hear[0]; } }   // (an attack reading that hears no event, Guardian of New Benalia's "enlists a creature": none to set off; an undefined event reached every saga chapter at the table)
  // "deals damage" / "is dealt damage": a damage record among the objects and players at the table that sets it off
  // (engine2/sim/damage-events.js synth), dispatched like real damage. None can be made: the trigger is not tried.
  if ((ev === 'deals_damage' || ev === 'dealt_damage' || ev === 'deal_combat_damage') && !rec.keyword) {   // P30: combat damage too
    const batch = require('../../engine2/sim/damage-events').synth(g, src, rec);
    if (!batch) { g.skip(src.def.frontName || src.def.name, 'damage trigger: no damage event at the table sets it off (not tried): ' + String(rec.a.text || '').slice(0, 60)); return null; }
    return { h: g, ev: 'damage_batch', payload: { batch } };
  }
  // P31c: a tap trigger: a permanent at the table its head names (read/trigger_tap.js synth)
  { const TT = require('../../engine2/sim/read/trigger_tap'); if (TT.EVENTS.has(ev) && !rec.keyword) { const s = TT.synth(g, src, rec, require('../../engine2/sim/filter')); if (s) return s; } }
  // P31e: a main phase trigger the data files as main_phase / turn_begins: the main phase it names (read/trigger_main_phase.js)
  { const TMN = require('../../engine2/sim/read/trigger_main_phase'); if (TMN.EVENTS.has(ev) && !rec.keyword) { const e2 = TMN.synthEvent(rec, src.def); if (e2) ev = e2; } }
  // P31e: a counter trigger: a counter event on a permanent its head names, put by whom it says (read/trigger_counter_placed.js synth)
  { const TC = require('../../engine2/sim/read/trigger_counter_placed'); if (TC.EVENTS.has(ev) && !rec.keyword) { const s = TC.synth(g, src, rec, require('../../engine2/sim/filter')); if (s) return s; } }
  // P31f: a token / exile / activation / shuffle / end-of-combat trigger: the event its head names (read/trigger_<event>.js synth)
  if (['token_created', 'exiled', 'activates_ability', 'shuffles', 'turn_ends', 'state_trigger', 'connives', 'becomes_attached', 'counter_removed'].includes(ev) && !rec.keyword) { const RX = require('../../engine2/sim/read/trigger_' + ev); const rd = RX.read(rec, src.def); if (!rd.unread && !rd.foreign) { const s = RX.synth(g, src, rec); if (s) return s; } }
  { const TG = require('../../engine2/sim/read/trigger_leaves_graveyard'); if (TG.EVENTS.has(ev) && !rec.keyword) { const s = TG.synth(g, src, rec); if (s) return s; } }   // P31e
  // P31d: a discard trigger: a card of the kind its head names, discarded the way it says (read/trigger_discard.js synth)
  { const TD = require('../../engine2/sim/read/trigger_discard'); if (TD.EVENTS.has(ev) && !rec.keyword) { const s = TD.synth(g, src, rec); if (s) return s; } }
  // "becomes the target of": something the head names, aimed at by a spell or ability of the kind and controller it names
  // (read/trigger_becomes_target.js synth); none at the table: the plain event below.
  if (ev === 'becomes_target' && !rec.keyword) {
    const s = require('../../engine2/sim/read/trigger_becomes_target').synth(g, src, rec, require('../../engine2/sim/filter'));
    if (s) return s;
  }
  // "blocks" / "becomes blocked": a declaration of blockers at the table that sets it off (engine2/sim/block-events.js synth),
  // with the creatures in combat as declared; dispatched like the real one (Game#dispatchBlocks).
  if (ev === 'block' || ev === 'becomes_blocked') {
    if (src.zone !== 'battlefield' && src.def.isPermanent) { g.move(src, 'battlefield'); settle(g.table || g, g); }
    const BE = require('../../engine2/sim/block-events');
    const info = BE.synth(g, src, rec);
    if (!info) { g.skip(src.def.frontName || src.def.name, 'block trigger: no declaration of blockers at the table sets it off (not tried): ' + String(rec.a.text || '').slice(0, 60)); return null; }
    return { h: g, ev: 'block_declared', payload: { info } };
  }
  const opp = g.opps.find(p => p.game && !p.game.eliminated);
  const theirs = tr.controller_scope === 'opponent' || (tr.subject && tr.subject.controller === 'opp');
  const h = theirs && opp ? opp.game : g;
  const sub = tr.subject || null;
  const want = o => !sub || !(sub.types || sub.sub) || sim.cards && require('../../engine2/sim/filter').matches(h, Object.assign({}, sub, { controller: null, zone: null, text: null }), o, src);
  const onBf = h.bf.filter(o => o !== src && want(o));
  const obj = sub && sub.or_self ? src : (onBf[0] || (h === g ? src : h.bf[0]) || null);
  const handObj = h.you.hand.find(o => !o.def.isLand && want(o)) || h.you.hand[0] || obj;
  const payload = { controller: 'you' };
  // a step or phase of the turn carries no object (Game#upkeep, #drawStep…): its subject is the player whose step it is
  if (PHASE_EVENTS.has(ev)) return { h, ev, payload };
  if (/cast|copy/.test(ev)) Object.assign(payload, { obj: sub && sub.or_self ? src : handObj, index: 2, from: 'hand', targets: [] });
  else if (/draw/.test(ev)) Object.assign(payload, { obj: h.you.hand[0] || null, index: 2 });
  else if (/damage|life|lose/.test(ev)) Object.assign(payload, { obj, amount: 2, opp: h === g ? opp : g.opps.find(p => p.game === g) });
  else if (/discard/.test(ev)) Object.assign(payload, { obj: h.you.hand[0] || obj });
  else Object.assign(payload, { obj, opp: h === g ? opp : null, amount: 1 });
  if (ev === 'ltb' && obj && obj.zone === 'battlefield') payload.to = 'hand';   // t326 (Taeko: "leaves …, if it didn't die"): a stand-in still here left for its owner's hand
  // a Class's "When this Class becomes level N" (Game#activate emits level_up with the level): that level
  if (ev === 'level_up') { const m = /\bbecomes level (\d+)/i.exec(rec.a.text || ''); if (m) payload.level = +m[1]; }
  return { h, ev, payload };
}

/**
 * The primed scenario of the coverage pass: what the plain pass leaves to chance, set up so a card's usual conditions hold.
 *   mana()   floating mana of every colour for seat 0 (the pass's decks are not built for colours)
 *   table()  an artifact and an enchantment on seat 0's battlefield, a cheap creature and an instant or sorcery in its
 *            hand (from its library, once); every creature on the table was dealt damage this turn, every card in a graveyard was put there from the
 *            battlefield this turn, seat 0 has a creature with power 4 or greater
 *   hurt(c)  the card itself dealt damage this turn to every other creature ("dealt damage by this creature this turn")
 *   event()  for a trigger set off in step 5, the real thing where it can be done: a creature that dies is destroyed (an
 *            opponent's when the trigger allows), a creature that attacks attacks alone, a spell cast was kicked
 */
function primer(t, g, find, cov) {
  const all = () => t.games.filter(s => !s.eliminated).flatMap(s => s.bf.map(o => [s, o]));
  let undo = [], stocked = false;
  const d0 = find() && find().def, effs = d0 ? flatEffects(d0) : [];
  const untaps = effs.some(e => e.op === 'untap');
  const aimsAtSpell = d0 && !d0.isPermanent && (effs.some(e => e.op === 'counter_spell' || e.op === 'copy_spell') || /\btarget (?:instant or sorcery |activated or triggered ability or )?spell\b/i.test(d0.text || ''));
  // a permanent whose activated ability counters a spell (Soratami Savant): one on the stack for the ability to aim at
  // an activated ability that counters a spell, or copies a target spell (Twinning Staff: "Copy target instant or sorcery spell you control")
  const abilityAimsAtSpell = d0 && (d0.activated || []).some(r => flatEffects({ abilities: [r.a] }).some(e => e.op === 'counter_spell'
    || (e.op === 'copy_spell' && !/\bability\b/i.test((r.a.text || '') + ' ' + (e.text || '')) && /\btarget\b[^.]*\bspell\b/i.test(r.a.text || ''))));
  // a permanent whose own activated ability counters a spell (Null Brooch, Unyaro Griffin): one on the stack for it to aim at
  const counters = !!d0 && d0.isPermanent && (d0.activated || []).some(r => (r.a.effects || []).some(e => e.op === 'counter_spell'));
  // "put all cards exiled with this …": cards its own exile ability took, there to be put back
  const exilesWith = !!d0 && /\bcards? exiled with (?:this (?:artifact|creature|enchantment|permanent)|~)\b/i.test(d0.text || '');
  return {
    mana() { g.you.pool = g.you.pool.concat(new Array(12).fill('WUBRGC')); },
    table() {
      if (!stocked) {
        stocked = true;
        // placed, not moved (as stock() does): an artifact and an enchantment on the battlefield, a cheap creature and an
        // instant or sorcery in hand, where the library has them
        const card = find(), lib = () => g.you.library.filter(o => o !== card && (!card || o.def.name !== card.def.name));
        const place = (o, zone) => { if (!o) return; g._remove(o); o.zone = zone; g.you[zone].push(o); if (zone === 'battlefield') { o.sick = false; o.tapped = false; o.enteredTurn = 0; } };
        for (const ty of ['artifact', 'enchantment']) if (!g.bf.some(o => o.def.types.has(ty))) place(lib().find(o => o.def.types.has(ty) && !o.def.isCreature && !o.def.isAura && !o.def.isLegendary && !o.def.isPlaneswalker), 'battlefield');
        place(lib().find(o => o.def.isCreature && o.def.mv <= 3), 'hand');
        place(lib().find(o => o.def.types.has('instant') || o.def.types.has('sorcery')), 'hand');
        // and one card of each type in the graveyard, for what returns, exiles or counts them
        for (const ty of ['artifact', 'creature', 'land', 'instant', 'sorcery', 'enchantment']) if (!g.you.graveyard.some(o => o.def.types.has(ty))) place(lib().find(o => o.def.types.has(ty)), 'graveyard');
        if (d0) stockFor(t, g, d0);
        // "destroy target artifact that player controls" (Dreadmaw's Ire's granted trigger, on a player dealt combat damage): an
        // artifact (else an enchantment, as it names) on each opponent's battlefield, from that seat's library
        { const pm = d0 && /\btarget (artifact|enchantment)[^."]* that player controls\b/i.exec(d0.text || '');
          if (pm) for (const s of t.games) if (s !== g && !s.eliminated && !s.bf.some(o => o.def.types.has(pm[1].toLowerCase()))) {
            const o = s.you.library.find(x => x.def.types.has(pm[1].toLowerCase()) && !x.def.isCreature && !x.def.isAura && !x.def.isPlaneswalker && !x.def.isLegendary);
            if (o) { s._remove(o); o.zone = 'battlefield'; s.you.battlefield.push(o); o.sick = false; o.tapped = false; o.enteredTurn = 0; }
          } }
        // (coverage, gyKind) "If an artifact card was exiled this way" (Mastermind Plum): every graveyard holds only cards of that
        // type, so the card the ability takes from one is of it (the others go under their owner's library)
        if (cov && cov.gyKind) for (const s of t.games) for (const o of s.you.graveyard.slice()) if (!o.def.types.has(cov.gyKind)) { s._remove(o); o.zone = 'library'; s.you.library.push(o); }
        // (coverage, itIs) "If it's legendary" (Gimli's Fury), "If it's an artifact creature" (Built to Smash): every creature on
        // the table is of that kind for this scenario, so the target the card picks is
        if (cov && cov.itIs) for (const [, o] of all()) if (o.def.isCreature) {
          const d = Object.create(o.def);
          if (cov.itIs === 'legendary') { d.supertypes = new Set([...(o.def.supertypes || []), 'legendary']); d.isLegendary = true; }
          else { d.types = new Set([...o.def.types, cov.itIs]); if (cov.itIs === 'artifact') d.isArtifact = true; }
          o.def = d;
        }
      }
      for (const [s, o] of all()) if (s.isCreature(o)) { s.noteDamage(o, null); o.dealtKey = s.dmgKey(); }
      const now = t.turnId();
      for (const s of t.games) for (const o of s.you.graveyard) o.gyFromBf = now;
      const big = g.bf.find(o => g.isCreature(o) && g.chars(o).power >= 4) || g.bf.find(o => g.isCreature(o) && o !== find());
      if (big && g.chars(big).power < 4) g.addCounter(big, '+1/+1', 4 - g.chars(big).power);
      for (const s of t.games) s.dirty();
    },
    /**
     * "…the discarded card was multicolored" (Stormscale Anarch): after the first activation (whatever the random discard found), the hand
     * is only a two-colour card (one from the deck, else any card made two-colour for this scenario) and the ability is activated again.
     */
    second(c) {
      // a counter "unless its controller pays": again with the other seats unable to pay, and a spell on the stack
      if (c && abilityAimsAtSpell) {
        for (const s of t.games) if (s !== g) { s.you.pool = []; for (const o of s.bf) o.tapped = true; s.dirty(); }
        return !!this.stackSpell(c.def, true) || t.stack.length > 0;
      }
      if (!c || !/\bdiscarded card was multicolou?red\b/i.test(c.def.text || '')) return false;
      const lib = g.you.library.filter(o => o !== c);
      let multi = lib.find(o => (o.def.colors || []).length > 1);
      if (!multi) { multi = lib.find(o => !o.def.isLand); if (multi) multi.def = Object.assign(Object.create(multi.def), { colors: ['R', 'G'] }); }
      if (!multi) return false;
      for (const o of g.you.hand.slice()) { g._remove(o); o.zone = 'library'; g.you.library.push(o); }
      g._remove(multi); multi.zone = 'hand'; g.you.hand.push(multi);
      return true;
    },
    hurt(c) { if (!c || c.zone !== 'battlefield') return; for (const [s, o] of all()) if (o !== c && s.isCreature(o)) s.noteDamage(o, c); },
    event(src, rec, e) {
      const ev = e.ev, p = e.payload, tr = rec.a.trigger || {}, sub = tr.subject || {};
      if (ev === 'dies' && !sub.or_self) {
        const F = require('../../engine2/sim/filter');
        const ok = (s, o) => o !== src && s.isCreature(o) && F.matches(s, Object.assign({}, sub, { controller: null, zone: null }), o, src);
        const mineOnly = sub.controller === 'you' || tr.controller_scope === 'you';
        const pool = all().filter(([s, o]) => ok(s, o) && (mineOnly ? s === g : true)).sort((a, b) => (a[0] === g ? 1 : 0) - (b[0] === g ? 1 : 0));
        if (!pool.length) return false;
        const [s, o] = pool[0];
        s.destroy(o) || s.move(o, 'graveyard');
        return true;
      }
      if (ev === 'cast_spell' && p.obj && /\bkicked\b/i.test(rec.a.text || '')) { const o = p.obj; undo.push(() => { o.kicked = 0; }); o.kicked = 1; }
      if (ev === 'attack' && p.obj && p.obj.zone === 'battlefield') this.attack(p.obj, e.h);
      return false;
    },
    /** `o` attacks alone, at the first living opponent of its controller. */
    attack(o, h0) {
      // (house lock, Kazuul "if you're the defending player": an opponent's creature attacks seat 0, the card's controller)
      const h = o.home || h0, was = h.combat, plan = h.attackPlan, opp = (h !== g && h.opps.find(p => p.game === g)) || h.livingOpps()[0], dw = o.defending;
      o.attacking = true; h.combat = { attackers: [o], declared: [o], index: 1 };
      h.attackPlan = new Map(plan || []); if (opp) { h.attackPlan.set(o, opp); o.defending = { game: opp.game, turn: h.dmgKey ? h.dmgKey() : null }; }
      undo.push(() => { o.attacking = false; h.combat = was; h.attackPlan = plan; o.defending = dw; });
    },
    /** While the card is cast: an opponent's creature attacking seat 0 (for "target attacking creature"). */
    combat() {
      const s = t.games.find(x => x !== g && !x.eliminated && x.bf.some(o => x.isCreature(o)));
      const o = s && s.bf.find(x => s.isCreature(x));
      if (!o) return;
      const was = s.combat, plan = s.attackPlan, me = s.opps.find(p => p.game === g);
      o.attacking = true; s.combat = { attackers: [o], declared: [o], index: 1 }; s.attackPlan = new Map(plan || []); if (me) s.attackPlan.set(o, me);
      undo.push(() => { o.attacking = false; s.combat = was; s.attackPlan = plan; });
    },
    after() { for (const f of undo.splice(0)) f(); },
    /** For a card that untaps things: everything else of seat 0 tapped (it pays from floating mana here). */
    // (the itIs scenario: only the creatures, the ones of that kind, so an untap aims at one: Tezzeret, Cruel Captain's "If it's an artifact creature")
    tapAll(c) { if (!untaps) return; for (const o of g.bf) if (o !== c && !(cov && cov.itIs && !g.isCreature(o))) o.tapped = true; g.dirty(); },
    /**
     * For a spell that counters, copies or redirects a spell: one on the stack for it to aim at. An opponent's (their
     * instant first), or seat 0's own instant or sorcery when it says "you control". Returns the stack item, or null.
     */
    /** (coverage) for an ability that puts back "cards exiled with this": the top card of the library, exiled with the card. */
    exiledWith(c) {
      if (!exilesWith || !c || g.you.exile.some(o => o.exiledWith === c)) return;
      const top = g.you.library.find(o => o !== c); if (top) { g.move(top, 'exile'); top.exiledWith = c; }
    },
    stackSpell(d, forAbility, realOnly = false, force = false, targetText = '') {
      const mine = flatEffects(d);
      // a permanent whose "enters" trigger aims at a spell (Hydroelectric Specimen, Mystic Snake): the spell is there as it enters
      const etb = d.isPermanent ? (d.triggers || []).filter(r => (r.a.trigger || {}).event === 'etb' && SPELL_TARGET.test(r.a.text || '')) : [];
      const aims = force || (!d.isPermanent && (mine.some(e => e.op === 'counter_spell' || e.op === 'copy_spell') || SPELL_TARGET.test(d.text || ''))) || (!forAbility && etb.length > 0);
      if (!aims && !aimsAtSpell && !counters && !(forAbility && abilityAimsAtSpell)) return null;
      const own = /\b(?:instant or sorcery |)spell you control\b/i.test(targetText || d.text || '');
      // the kind of spell it can aim at: what each counter / copy clause of it names (Swan Song: enchantment, instant or
      // sorcery; Long River's Pull: creature), one "with a single target" when it changes targets
      const E = require('../../engine2/sim/effects');
      const ops = (forAbility || counters ? (d.activated || []).flatMap(r => flatEffects({ abilities: [r.a] })) : etb.length ? etb.flatMap(r => flatEffects({ abilities: [r.a] })) : mine).filter(e => e.op === 'counter_spell' || e.op === 'copy_spell');
      const single = /\bwith a single target\b/i.test(d.text || '');
      // "Choose new targets for / change the target of target spell" (Deflecting Swat, Redirect Lightning): a spell that has a
      // target to change (an instant or sorcery whose own text says "target", not one aimed at a spell)
      const redirect = /\b(?:choose new targets for|change the target of) target\b/i.test(d.text || '');
      // "Counter target spell or ability that targets you or a creature you control" (Siren Stormtamer): an opponent's spell
      // that targets a creature, aimed (as a redirect's) at one of this player's creatures
      const aimsAtMine = !redirect && ops.some(e => e.rd && (e.rd.aimsAt || []).includes('creature_you')) && g.bf.some(o => g.isCreature(o));
      const fits = o => !o.def.isLand && o.def.name !== d.name && (!ops.length || ops.some(e => E.counterFits(e, { kind: 'spell', obj: o })))
        && (!redirect || ((o.def.types.has('instant') || o.def.types.has('sorcery')) && /\btarget (?:creature|artifact|enchantment|permanent|nonland permanent|planeswalker)\b/i.test(o.def.text || '') && !SPELL_TARGET.test(o.def.text || '')
          // (not a modal spell: its owner may choose a mode with no permanent target, Boros Charm's "4 damage to target player")
          && !/\bchoose (?:one|two|three|one or more|any number)\b/i.test(o.def.text || '')))
        && (!aimsAtMine || ((o.def.types.has('instant') || o.def.types.has('sorcery')) && /\btarget (?:creature|permanent|nonland permanent)\b/i.test(o.def.text || '') && !SPELL_TARGET.test(o.def.text || '')
          && !/\bchoose (?:one|two|three|one or more|any number)\b/i.test(o.def.text || '') && !/\btarget creature you control\b/i.test(o.def.text || '')))
        && (!single ||((o.def.types.has('instant') || o.def.types.has('sorcery')) && (String(o.def.text || '').match(/\btarget\b/gi) || []).length === 1
          && !SPELL_TARGET.test(o.def.text || '') && !/\btarget (?:player|opponent)\b/i.test(o.def.text || '')));
      const seats = own ? [g] : t.games.filter(x => x !== g && !x.eliminated);
      let s = null, card = null;
      for (const z of ['hand', 'library', 'graveyard']) {
        for (const x of seats) { const pool = x.you[z].filter(fits); card = (realOnly && pool.find(o => o.def.isCreature && !o.def.isAura && !o.def.isLegendary)) || pool.find(o => o.def.types.has('instant')) || pool.find(o => o.def.types.has('sorcery')) || pool[0]; if (card) { s = x; break; } }
        if (card) break;
      }
      if (!card) return null;
      if (card.zone !== 'hand') { s._remove(card); card.zone = 'hand'; s.you.hand.push(card); }
      // cast for real by its owner (targets chosen as it goes on the stack), held there for this card to answer
      const pool0 = s.you.pool; s.you.pool = (s.you.pool || []).concat(new Array(12).fill('WUBRGC'));
      const info = s.castable(card, 'hand') || s.castable(card, 'free');
      let item = null;
      if (info) {
        const was = t.running; t.running = true;
        // a redirect card: the opponent aims its spell at one of this player's permanents (what the card is played against)
        const ce0 = s.pilot.chooseEnemyTargets;
        if ((redirect || aimsAtMine) && s !== g) s.pilot.chooseEnemyTargets = function (gg, cands, n, op, legal) { const at = cands.filter(o => (o.home || gg) === g); return at.length ? at.slice(0, n) : ce0.call(this, gg, cands, n, op, legal); };
        try { s.cast(card, info); } finally { t.running = was; s.pilot.chooseEnemyTargets = ce0; }
        item = t.stack.find(x => x.kind === 'spell' && x.obj === card) || null;
      }
      s.you.pool = pool0 || []; s.dirty();
      if (!item) {
        if (realOnly || card.zone !== 'hand') return null;
        s.move(card, 'stack');
        item = { kind: 'spell', g: s, obj: card, label: card.def.name, ctx: {}, resolve: () => { if (card.zone === 'stack') s.move(card, card.def.isPermanent ? 'battlefield' : 'graveyard'); } };
        t.stack.push(item);
      }
      // "unless its controller pays": a controller who can't (lands tapped, no mana floating), so the clause runs
      if (s !== g && /\bunless its controller pays\b/i.test(d.text || '')) { s.you.pool = []; for (const o of s.bf) if (s.isLandObj(o)) o.tapped = true; s.dirty(); }
      undo.push(() => { const i = t.stack.indexOf(item); if (i >= 0) t.stack.splice(i, 1); if (card.zone === 'stack') s.move(card, 'hand'); });
      return item;
    },
  };
}

/** The permanent filters a card's text acts on: each effect's object and each activation cost's sacrifice, with the side. */
function filtersOf(d) {
  const out = [];
  const add = (f, who, op, spare) => { if (f && typeof f === 'object' && !f.or_self && (f.types || f.sub || f.token != null || f.text || f.colors)) out.push({ f, who, op, spare }); };
  for (const face of [d, d.backDef].filter(Boolean)) {
    for (const a of face.abilities || []) {
      if (a.cost && a.cost.sacrifice && typeof a.cost.sacrifice === 'object') add(Object.assign({ controller: 'you' }, a.cost.sacrifice), 'you', 'cost');
      // "you may sacrifice another creature": a player sacrifices only something spare, so the table holds a token that fits
      for (const e of flatEffects({ abilities: [a] })) if (e.target) add(e.target.object, e.target.who, e.op, e.op === 'sacrifice_forced' && !!(e.rd && e.rd.may && e.rd.who === 'you'));   // (read/sacrifice_forced.js)
      // "each opponent may sacrifice a permanent [that shares a card type with it]" (Braids, Arisen Nightmare): the AI gives up
      // only a spare token, so an opponent holds a spare token of each type the sacrifice before it names (else creature, artifact)
      for (const e of flatEffects({ abilities: [a] })) if (e.op === 'sacrifice_forced' && e.rd && ((e.rd.form === 'braids' && e.target && e.target.who === 'each_opponent') || (e.rd.may && (e.rd.who === 'each_opponent' || e.rd.who === 'any_opp') && e.rd.f && (e.rd.f.types || []).includes('permanent')))) {
        const first = flatEffects({ abilities: [a] }).find(x => x.op === 'sacrifice_forced' && x !== e && x.target && x.target.object && (x.target.object.types || []).length);
        for (const ty of first ? first.target.object.types : ['creature', 'artifact']) add({ types: [ty] }, 'each_opponent', e.op, true);
      }
      // a static's "Other enchantment creatures you control get +1/+1" (Weaver of Harmony): something it applies to
      if (a.kind === 'static' && a.applies_to && typeof a.applies_to === 'object') add(a.applies_to, a.applies_to.controller === 'opp' ? 'opponent' : 'you', 'static');
    }
  }
  return out;
}
// anaphors and the card's own attachments: nothing to put on the table for these
const NOT_STOCKED = /^(?:it|they|them|that [a-z]+|those [a-z]+|(?:equipped|enchanted) [a-z]+|this [a-z]+|the [a-z ]+ (?:exiled|destroyed|returned) this way|each of them)$/i;

/**
 * (primed) For every permanent the card's text names (a target, an "each"/"all" filter, a sacrifice cost): one that fits on
 * the side the text says (yours, an opponent's), placed from that player's own library, hand or graveyard when there is
 * one, else a token made for the scenario (a 1/1 creature token, a planeswalker token); counters it must have ("with a
 * stun counter on it") put on. Placed, not cast: nothing triggers from the stocking.
 */
function stockFor(t, g, d) {
  const F = require('../../engine2/sim/filter'), cards = sim.cards;
  const opp = t.games.find(s => s !== g && !s.eliminated);
  const quiet = (h, o) => { h._remove(o); o.zone = 'battlefield'; h.you.battlefield.push(o); o.sick = false; o.tapped = false; o.enteredTurn = 0; h.dirty(); return o; };
  const token = (h, f) => {
    const ty = f.types || [];
    // a predefined artifact token's subtype with no card type ("Sacrifice a Treasure", Professional Face-Breaker): that token
    const art = (f.sub || []).map(s => String(s)).find(s => /^(?:treasure|food|clue|blood|gold|powerstone|map|junk|incubator)$/i.test(s));
    if (art && !ty.length) { const o = h.newObj(cards.tokenDef({ name: art[0].toUpperCase() + art.slice(1).toLowerCase(), types: 'Artifact — ' + art[0].toUpperCase() + art.slice(1).toLowerCase() }), 'gone'); o.isToken = true; h.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; h.dirty(); return o; }
    const spec = ty.includes('planeswalker') ? { name: 'Scenario Walker', types: 'Legendary Planeswalker — Scenario' } : ty.includes('creature') || f.token ? { name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' } : ty.includes('artifact') ? { name: 'Treasure', types: 'Artifact — Treasure' } : null;
    if (!spec) return null;
    const o = h.newObj(cards.tokenDef(spec), 'gone'); o.isToken = true; h.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false;
    if (ty.includes('planeswalker')) o.counters = { loyalty: 3 };
    h.dirty(); return o;
  };
  for (const { f, who, op, spare } of filtersOf(d)) {
    if (NOT_STOCKED.test(String(f.text || '').trim()) || f.zone === 'graveyard' || f.zone === 'hand' || f.zone === 'library' || f.zone === 'stack') continue;
    if ((f.types || []).some(ty => /^(instant|sorcery|spell)$/.test(String(ty).toLowerCase()))) continue;
    // "attach up to one target Equipment to her" (Amy Rose): the card's controller attaches an Equipment of its own (an opponent's
    // keeps its controller and is not what a player picks), so it is stocked on that side
    const ownGear = op === 'attach' && !f.controller && (f.sub || []).some(x => /^equipment$/i.test(String(x)));
    // "Target legendary creature gains fear until end of turn" (Shizo, Death's Storehouse): a keyword or pump for any creature,
    // which the AI gives its own: one on each side
    const boon = (op === 'grant_keyword' || op === 'pump') && who === 'any' && !f.controller;
    const sides = boon ? [g, opp] : f.controller === 'you' || who === 'you' || ownGear ? [g] : f.controller === 'opp' || /opponent/.test(who || '') ? [opp] : (op === 'cost' ? [g] : [opp]);
    const want = Object.assign({}, f, { controller: null, all: null, zone: null, up_to: null });
    const cm = /\bwith (?:a|an|one or more) ([+\-\/\w]+) counters? on it\b/i.exec(f.text || '');
    for (const h of sides) {
      if (!h || h.eliminated) continue;
      const fits = o => { try { return F.matches(h, want, o, null); } catch (_) { return false; } };
      if (h.bf.some(o => o.def.name !== d.name && fits(o) && (!spare || o.isToken))) continue;
      if (spare) { const tk = token(h, f); if (tk && !fits(tk)) { h._remove(tk); tk.zone = 'gone'; h.dirty(); } continue; }
      // a counter it must carry: on a permanent that fits apart from it
      if (cm) { const bare = Object.assign({}, want, { text: String(f.text).replace(cm[0], '').trim() || null }); const o = h.bf.find(x => x.def.name !== d.name && (() => { try { return F.matches(h, bare, x, null); } catch (_) { return false; } })()); if (o) { o.counters = Object.assign({}, o.counters, { [cm[1].toLowerCase()]: 1 }); h.dirty(); if (fits(o)) continue; } }
      // "target tapped creature" (Reroute Systems): the one placed is tapped
      const from = ['library', 'hand', 'graveyard'].flatMap(z => h.you[z]).find(o => o.def.isPermanent && !o.def.isLand === !(f.types || []).includes('land') && o.def.name !== d.name && !o.def.isAura && fits(Object.assign(Object.create(Object.getPrototypeOf(o)), o, { zone: 'battlefield', tapped: !!f.tapped })));
      if (from) { quiet(h, from); if (f.tapped) { from.tapped = true; h.dirty(); } continue; }
      const tk = token(h, f);
      if (tk && f.tapped) { tk.tapped = true; h.dirty(); }
      if (tk && cm) { tk.counters = Object.assign({}, tk.counters, { [cm[1].toLowerCase()]: 1 }); }
      if (tk && !fits(tk)) { h._remove(tk); tk.zone = 'gone'; h.dirty(); }
    }
  }
  // "Tap ten untapped Elves you control" (Lathril): that many untapped ones of yours besides the card (tokens of that type)
  for (const face of [d, d.backDef].filter(Boolean)) for (const a of face.abilities || []) {
    if (!a.cost || !a.cost.other || (a.kind !== 'activated' && a.kind !== 'mana')) continue;
    const p = RA.read(a, face).parts.find(x => x.k === 'tap_others' && x.n > 1 && x.f.types.length + x.f.subs.length === 1 && !x.f.colours.length);
    if (!p) continue;
    const n = p.n, one = p.f.subs[0] || (p.f.types[0] === 'creature' ? null : p.f.types[0]);
    const fits = o => o.def.name !== d.name && !o.tapped && (one ? F.hasSub(g, o, one) || o.def.types.has(one) : g.isCreature(o));
    for (let k = g.bf.filter(fits).length; k < n; k++) { const sub = one && !/^(artifact|creature|land|enchantment)$/.test(one) ? one[0].toUpperCase() + one.slice(1) : 'Soldier'; const o = g.newObj(cards.tokenDef({ name: sub, types: 'Creature — ' + sub, pt: '1/1' }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; g.dirty(); }
  }
  // Populate (701.36): a creature token of yours to copy
  if (/\bpopulate\b/i.test(d.text + ' ' + ((d.backDef && d.backDef.text) || '')) && !g.bf.some(o => o.isToken && g.isCreature(o))) {
    const o = g.newObj(cards.tokenDef({ name: 'Citizen', types: 'Creature — Citizen', colors: ['G', 'W'], pt: '1/1' }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; g.dirty();
  }
  // "Untap two tapped creatures you control" (Halo Fountain): that many tapped creatures of yours besides the card
  // (enough for every such ability of the card in turn: each one paid untaps some)
  const untapPart = (a, face) => a.cost && a.cost.other && (a.kind === 'activated' || a.kind === 'mana') ? RA.read(a, face).parts.find(x => x.k === 'untap_others') : null;
  const untapAll = [d, d.backDef].filter(Boolean).flatMap(f => (f.abilities || []).map(a => untapPart(a, f))).reduce((k, p) => k + (p ? p.n : 0), 0);
  for (const face of [d, d.backDef].filter(Boolean)) for (const a of face.abilities || []) {
    const up = untapPart(a, face);
    if (!up) continue;
    const n = untapAll;
    const one = up.f.subs[0] || (up.f.types[0] && up.f.types[0] !== 'creature' ? up.f.types[0] : null);
    const fits = o => o.def.name !== d.name && o.tapped && (one ? F.hasSub(g, o, one) || o.def.types.has(one) : g.isCreature(o));
    for (let k = g.bf.filter(fits).length; k < n; k++) { const sub = one && !/^(artifact|creature|land|enchantment)$/.test(one) ? one[0].toUpperCase() + one.slice(1) : 'Soldier'; const o = g.newObj(cards.tokenDef({ name: sub, types: 'Creature — ' + sub, pt: '1/1' }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; o.tapped = true; g.dirty(); }
  }
  // "Mill four cards, then put up to two land cards from among them into your hand" (Silvan Rally): a card that fits on top
  // of the library, so "from among them" has something to find
  if (/\b(?:mill|reveal|look at) (?:the top )?(?:\w+ )?cards?\b/i.test(d.text + ' ' + ((d.backDef && d.backDef.text) || ''))) for (const e of flatEffects(d).concat(d.backDef ? flatEffects(d.backDef) : [])) {
    const f = e.target && e.target.object;
    if (!f || !(f.types || []).length || !/\bfrom among (?:them|those cards)\b|milled this way/i.test(e.text || '')) continue;
    const lib = g.you.library, fitsT = o => (f.types || []).some(ty => o.def.types.has(String(ty).toLowerCase()));
    // (a spell to cast from among them: one the AI would cast now, when the library has one)
    const keen = o => { try { return e.op === 'play_from_zone' && g.pilot.priority(g, o) > 0; } catch (_) { return false; } };
    const i = lib.findIndex(o => fitsT(o) && keen(o)) >= 0 ? lib.findIndex(o => fitsT(o) && keen(o)) : lib.findIndex(fitsT);
    // "look at the top seven cards" set off later (an attack, Velomachus Lorehold): the card is put as deep as the look reaches,
    // so the draws before it come first and it is still among them
    const all = flatEffects(d).concat(d.backDef ? flatEffects(d.backDef) : []), lk = all.find(x => /^(?:look_at|reveal|mill)$/.test(x.op) && x.n && x.n.kind === 'fixed' && x.zone_from === 'library');
    const at = lk && [d, d.backDef].filter(Boolean).some(fd => (fd.triggers || []).some(r => (r.a.effects || []).includes(lk))) ? Math.max(0, Math.min(+lk.n.value || 1, 7) - 1) : 0;
    if (i > at) { const [o] = lib.splice(i, 1); lib.splice(at, 0, o); }
  }
  // "Look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. Otherwise …"
  // (Fecund Greenshell): the library's lands on top (draws come first), so the land branch can be true (the plain pass
  // meets the other branch)
  if (/\btop card of your library\b[^]*?\bif it'?s a land card\b/i.test(d.text || '')) { const lib = g.you.library, ls = lib.filter(o => o.def.isLand); g.you.library = ls.concat(lib.filter(o => !o.def.isLand)); }
  // "… if you control a creature with the greatest power among creatures on the battlefield. Otherwise, …" (Primal Empathy):
  // an opponent's creature bigger than any, so the "otherwise" can happen (the plain pass meets the other branch)
  if (/\bif you control a creature with the greatest power among creatures on the battlefield\b/i.test(d.text || '') && opp) {
    const o = opp.newObj(cards.tokenDef({ name: 'Giant', types: 'Creature — Giant', pt: '20/20' }), 'gone'); o.isToken = true; opp.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; opp.dirty();
  }
  // A blink of your own creature ("Exile target creature you control, then return that card to the battlefield…", "exile
  // up to one target creature you own, then return it…", "exile target non-Angel creature you control, then return…", "exile up to one target creature you control without flying.
  // Return it to the battlefield … at the beginning of the next end step" (a delayed return)): the AI only blinks a creature whose enters ability is worth it,
  // and never one already blinked this turn — so on this table the card's own choice falls on a nontoken creature of yours
  // when the AI would take none (or a token, which would not come back). "If it's a Spirit, …" (Essence Flux) / "If that
  // creature is a Bird, Frog, Otter, or Rat, …" (Splash Portal): a creature card of that type, from this deck when it has
  // one, else a plain 2/2 card of that type, and that is the one blinked (the plain pass meets the other branch).
  { const bm = /\bexile (?:up to one )?target (?:non-?[A-Za-z]+ )?(?:creature|nonland permanent|permanent|artifact or creature) you (?:control|own)(?: with(?:out)? [a-z]+)?(?:, then|\.) return (?:it|that card) to the battlefield\b[^.]*\.(?:\s*If (?:it'?s|that creature is) an? ([A-Za-z, ]+?)(?=,? (?:put|draw|create|you|it|that)\b))?/i.exec(String(d.text || '').replace(/\([^)]*\)/g, ''));
    if (bm) {
      const kinds = bm[1] ? bm[1].split(/,? or |, /).map(w => w.replace(/^an? /i, '').trim().toLowerCase()).filter(Boolean) : null;
      const typed = o => !kinds || kinds.some(k => F.hasSub(g, o, k) || o.def.subLc.includes(k));
      let it = kinds ? g.bf.find(o => o.def.name !== d.name && !o.isToken && !o.isCommander && g.isCreature(o) && typed(o)) : null;
      if (kinds && !it) { const from = ['library', 'hand', 'graveyard'].flatMap(z => g.you[z]).find(o => o.def.isCreature && !o.def.isLand && o.def.name !== d.name && typed(o)); if (from) it = quiet(g, from); }
      if (kinds && !it) {
        const K = kinds[0][0].toUpperCase() + kinds[0].slice(1);
        const def = Object.assign(Object.create(cards.tokenDef({ name: 'Scenario ' + K, types: 'Creature — ' + K, pt: '2/2' })), { isToken: false });
        it = g.newObj(def, 'gone'); g.you.battlefield.push(it); it.zone = 'battlefield'; it.sick = false; g.dirty();
      }
      const p0 = g.pilot.chooseOwnTargets;
      g.pilot.chooseOwnTargets = function (gg, cands, max, info) {
        const own = gg === g && info && info.src && (info.src.def.name === d.name || (info.src.frontDef && info.src.frontDef.name === d.name));
        if (own && it && cands.includes(it)) return [it];
        const picks = p0.call(this, gg, cands, max, info);
        if (!own || (picks.length && picks.every(o => !o.isToken))) return picks;
        const alt = cands.find(o => !o.isToken && !o.isCommander && o !== info.src && gg.isCreature(o)) || cands.find(o => !o.isToken && o !== info.src);
        return alt ? [alt] : picks;
      };
    } }
  // "Whenever this attacks, exile up to one other target nonland permanent. At the beginning of the next end step, return that
  // card to the battlefield under its owner's control. If it entered under your control, …" (Phelia): the AI exiles an
  // opponent's permanent, so here, while the card is attacking, the exile falls on a nontoken nonland permanent of the card's
  // controller (the plain pass meets the other side)
  if (/\bwhenever [^.]* attacks, exile (?:up to one )?(?:other )?target nonland permanent\b[^]*\bif it entered under your control\b/i.test(String(d.text || '').replace(/\([^)]*\)/g, ''))) {
    const ce0 = g.pilot.chooseEnemyTargets;
    g.pilot.chooseEnemyTargets = function (gg, cands, n, op, ...rest) {
      const on = gg === g && op === 'exile' && gg.combat && (gg.combat.attackers || []).some(o => o.def.name === d.name);
      const mine = on ? gg.bf.filter(o => !o.isToken && !o.isCommander && o.def.name !== d.name && !o.def.isLand && !o.phasedOut) : [];
      return mine.length ? mine.slice(0, 1) : ce0.call(this, gg, cands, n, op, ...rest);
    };
  }
  // "For each token you control, create a token that's a copy of that permanent" (Second Harvest): tokens to copy — a
  // creature and a noncreature one.
  // "If you control a Wizard as you cast this spell, you may choose two instead" (Flame of Anor): a creature of that type on your side
  { const m = /\bif you control an? ([a-z]+) as you cast this spell\b/i.exec(d.text || ''); if (m && !g.bf.some(o => F.hasSub(g, o, m[1].toLowerCase()))) { const sub = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(); const o = g.newObj(cards.tokenDef({ name: sub, types: 'Creature — ' + sub, pt: '1/1' }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; g.dirty(); } }
  if (/\bfor each token you control\b/i.test(d.text || '') && !g.bf.some(o => o.isToken)) for (const spec of [{ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }, { name: 'Treasure', types: 'Artifact — Treasure' }]) { const o = g.newObj(cards.tokenDef(spec), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; g.dirty(); }
  // Connive ("draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature"): the
  // AI throws a spare land away first; here a nonland card is discarded when there is one (the plain pass meets the other).
  if (/\bconnives?\b/i.test(d.text || '')) { const p0 = g.pilot.chooseDiscard; g.pilot.chooseDiscard = function (gg, n, except, opts) { const nl = gg === g ? gg.you.hand.filter(o => !o.def.isLand && o !== except) : []; return nl.length >= n ? nl.slice(0, n) : p0.call(this, gg, n, except, opts); }; }
  // counters to count, double, move or remove: a +1/+1 counter on one creature of each seat
  if (/\bcounters?\b/i.test(d.text || '')) for (const s of t.games) { if (s.eliminated) continue; const o = s.bf.find(x => s.isCreature(x) && x.def.name !== d.name); if (o && !(o.counters && o.counters['+1/+1'])) { o.counters = Object.assign({}, o.counters, { '+1/+1': 1 }); s.dirty(); } }
}

/** Every effect of every ability of a def, sub-effects and modes included. */
function flatEffects(d) {
  const out = [];
  const walk = l => { for (const e of l || []) { if (!e || typeof e !== 'object') continue; out.push(e); walk(e.sub); if (e.modes && e.modes.options) for (const o of e.modes.options) walk(Array.isArray(o) ? o : [o]); } };
  for (const a of d.abilities || []) walk(a.effects);
  return out;
}

/** Did this trigger of `src` resolve at least once (Game#_resolveTrigger marks src.used)? */
const fired = (src, rec) => Object.keys(src.used || {}).some(k => k.startsWith('r' + rec.idx + ':'));

/** Exercise one card on its own table. Returns the seat's skip records (Map name → Set reasons). */
function exercise(mine, others, name, seed, dbg) {
  const t = freshTable(mine, others, seed, name, dbg && dbg.trace);
  const g = t.games[0];
  const zones = ['library', 'hand', 'graveyard', 'command', 'exile'];
  // (a transformed card shows its back face's name: its front face is the card)
  const named = x => x.def.name === name || !!(x.frontDef && x.frontDef.name === name);
  const find = () => { for (const z of zones) { const o = (g.you[z] || []).find(named); if (o) return o; } return g.bf.find(named) || null; };
  let c = find();
  if (!c) return g.skips;
  const d = c.def;
  const cov = dbg && dbg.coverage;
  if (cov) {
    coverage.begin(d, g);
    // a further scenario: every modal effect takes mode `forceMode` where it has one
    if (cov.forceMode != null) { const p0 = g.pilot.chooseModes; g.pilot.chooseModes = function (gg, e, ctx) { const n = (e.modes && e.modes.options || []).length; return cov.forceMode < n ? [cov.forceMode] : p0.call(this, gg, e, ctx); }; }
    // (…and a spree card's modes, each with its added cost: that one alone)
    if (cov.forceMode != null && g.pilot.chooseSpree) { const s0 = g.pilot.chooseSpree; g.pilot.chooseSpree = function (gg, obj, e, spare, o) { const c = gg === g && e && e.modes && cov.forceMode < e.modes.options.length ? gg.spreeCosts(obj.def, e)[cov.forceMode] : null; return c ? { picks: [cov.forceMode], cost: { generic: c.generic, pips: c.pips.slice() } } : s0.call(this, gg, obj, e, spare, o); }; }
    // (…and a zone its searcher chooses after it is found, "put it into your hand or graveyard" (Dina's Guidance): that one)
    if (cov.forceMode != null && g.pilot.chooseZone) { const z0 = g.pilot.chooseZone; g.pilot.chooseZone = function (gg, card, choices, src) { return gg === g && cov.forceMode < (choices || []).length ? choices[cov.forceMode] : z0.call(this, gg, card, choices, src); }; }
    // a gap the engine logs while an effect runs (Game#skip): that effect did not run as written
    // a further scenario: a gift (702.174) promised, or not, whatever the pilot would choose
    if (cov.gift != null) g.pilot.chooseGift = () => cov.gift;
    // a further scenario: a kicker spell cast without its kicker (what the kicked cast replaces — "create five of those tokens instead")
    g.noKick = !!cov.noKick;
    { const k0 = g.skip; g.skip = function () { coverage.COV.skipN++; return k0.apply(this, arguments); }; }
    // the events the game itself sends (not the stand-ins of step 5)
    for (const s of t.games) { const e0 = s._emit; s._emit = function (ev, p) { if (!coverage.COV.synthetic) cov.natural.add(ev); return e0.call(this, ev, p); }; }
  }
  try { return exerciseOn(t, g, find, c, d, cov, dbg); } finally { if (cov) coverage.end(); }
}

function exerciseOn(t, g, find, c, d, cov, dbg) {
  const tried = (cat, rec, ok) => { if (cov) { const k = cat + ':' + rec.idx; cov.attempts.set(k, (cov.attempts.get(k) || false) || !!ok); } };
  // the primed scenario (coverage only): mana of every colour, and the table set up so the usual conditions hold
  const prime = cov && cov.prime ? primer(t, g, find, cov) : null;
  if (prime) prime.table();
  // the other seats do not answer while the card is tried (a counterspell would hide what it does); they play in the round
  const responders = t.games.slice(1).map(s => [s, s.pilot.respond]);
  for (const [s] of responders) s.pilot.respond = null;
  // its abilities from the hand first (cycling, channel): the card comes back for the rest
  for (const rec of d.handAbilities || []) {
    c = find(); if (!c || c.zone === 'battlefield' || c.zone === 'command') break;
    g.move(c, 'hand');
    if (prime) prime.mana();
    const info = g.handActivatable(c, rec);
    tried('hand', rec, info);
    if (info) { g.activateFromHand(c, rec, info); settle(t, g); }
  }
  c = find();
  // 1. cast it (or play it), and resolve
  if (d.isLand) { if (c.zone !== 'battlefield') g.move(c, 'battlefield'); }
  else {
    if (c.zone !== 'command') g.move(c, 'hand');
    const from = c.zone === 'command' ? 'command' : 'hand';
    if (prime) prime.mana();
    let info = g.castable(c, from);
    // (primed) an X spell is cast with X = 3 even when the AI would choose 0 ("enters with X +1/+1 counters")
    if (!info || (prime && d.cost && d.cost.x && !info.x)) { const f = g.castable(c, 'free'); if (f && d.cost && d.cost.x) f.x = X_FOR_PASS; info = f || info; }
    // an aftermath half is cast only from its owner's graveyard (702.127a): the card goes there first
    if (!info && d.backDef) { if (d.backDef.keywords && d.backDef.keywords.has('aftermath')) { g.move(c, 'graveyard'); if (prime) prime.mana(); } info = g.castable(c, 'back'); }
    let aim = null;
    // (primed) "Reveal the top X cards … put any number of permanent cards with mana value X or less from among them onto the
    // battlefield. Then put all cards revealed this way that weren't …" (Genesis Wave): X = 3, a card of higher mana value on top
    // of the library, so the cap leaves one out and the "weren't put" clause has a card to move
    if (prime && info && d.cost && d.cost.x && /\bwith mana value x or less from among them\b/i.test(d.text || '')) {
      info.x = X_FOR_PASS;
      const big = g.you.library.find(o => o !== c && (o.def.mv || 0) > X_FOR_PASS);
      if (big) { g.you.library.splice(g.you.library.indexOf(big), 1); g.you.library.unshift(big); }
    }
    // "target attacking creature" (Built to Smash, Dreadmaw's Ire) can be cast only in a combat: one of seat 0's creatures
    // attacks (a pump aims there), and prime.combat() below has an opponent's attack seat 0 (removal aims there)
    if (prime && /\btarget attacking\b/i.test(d.text || '')) {
      const o = g.bf.find(x => x !== c && g.isCreature(x) && !x.attacking);
      if (o) { o.tapped = false; o.sick = false; prime.attack(o, g); }
      if (!info) { prime.combat(); prime.mana(); info = g.castable(c, from) || g.castable(c, 'free'); }
    }
    // "Copy target creature spell you control" (Double Major) and "Counter target spell" (Counterspell) can be cast only with
    // such a spell there (601.2c): it comes first
    if (prime && !info && (require('../../engine2/sim/effects').copySpellAim(d) || flatEffects(d).some(e => e.op === 'counter_spell'))) {
      prime.combat(); prime.tapAll(c); aim = prime.stackSpell(d); prime.mana();
      info = g.castable(c, from) || g.castable(c, 'free');
    } else if (prime && info) { prime.combat(); prime.tapAll(c); aim = prime.stackSpell(d); }
    if (info) { g.cast(c, info, aim ? { aim } : undefined); settle(t, g); }
    if (prime) prime.after();
    if (!info && d.isPermanent && (c.zone === 'hand' || c.zone === 'command')) { g.move(c, 'battlefield'); settle(t, g); }
  }
  // 2. its abilities on the battlefield
  c = find();
  if (c && c.zone === 'battlefield') {
    c.sick = false;
    if (prime) prime.hurt(c);
    for (const rec of c.def.activated || []) {
      if (c.zone !== 'battlefield') break;
      c.tapped = false;
      // an ability that untaps the card itself does something only when it is tapped
      if (prime) { prime.mana(); prime.tapAll(c); if (!(rec.a.cost && rec.a.cost.tap) && (rec.a.effects || []).some(e => e.op === 'untap' && e.target && e.target.object && e.target.object.or_self)) c.tapped = true; }
      if (prime) { prime.exiledWith(c); prime.stackSpell(d, true); }
      const undo = timeFor(t, g, c, rec);
      const info = g.activatable(c, rec);
      tried('activated', rec, info);
      if (info) {
        g.activate(c, rec, info); settle(t, g);
        if (prime && c.zone === 'battlefield' && prime.second(c)) { prime.mana(); c.tapped = false; const i2 = g.activatable(c, rec); if (i2) { g.activate(c, rec, i2); settle(t, g); } }
      }
      undo();
      if (prime) prime.after();
    }
    for (const rec of c.def.loyaltyAbilities || []) {
      if (c.zone !== 'battlefield') break;
      c.counters = Object.assign({}, c.counters, { loyalty: 10 }); c.used = {};
      g.activateLoyalty(c, rec); settle(t, g);
    }
  }
  // 3. other ways to cast it, and abilities from the hand and the graveyard
  c = find();
  if (c && !d.isLand) {
    for (const alt of d.alternative || []) {
      const z = alt.zone_cast_from === 'graveyard' ? 'graveyard' : alt.zone_cast_from === 'exile' ? 'exile' : 'hand';
      c = find(); if (!c || c.zone === 'battlefield' || c.zone === 'command') break;
      g.move(c, z);
      if (prime) prime.mana();
      const info = g.castable(c, alt.name);
      if (info) { g.cast(c, info); settle(t, g); }
    }
  }
  // 3a. plot (702.170): plotted from the hand as a sorcery ("when this card becomes plotted" triggers), then cast from exile
  // on a later turn without paying its mana cost.
  c = find();
  if (c && d.plot && c.zone !== 'command') {   // (a permanent cast in step 1 is taken back to hand for it)
    const was = { active: t.active, phase: g.phase, stack: t.stack.splice(0) };
    t.active = g; g.phase = 'main1';
    try {
      g.move(c, 'hand');
      for (const o of g.bf) if (g.isLandObj(o)) o.tapped = false;     // its lands again (step 1 may have tapped them)
      g.dirty();
      if (prime) prime.mana();
      let info = g.castable(c, 'plot_exile');
      tried('plot', { idx: 'plot' }, info);
      if (info) { g.cast(c, info); settle(t, g); }
      c = find();
      if (c && c.zone === 'exile' && c.plotted) {
        c.plotted = 'an earlier turn';
        if (prime) prime.mana();
        info = g.castable(c, 'plot');
        tried('plot', { idx: 'plotcast' }, info);
        if (info) { g.cast(c, info); settle(t, g); }
      }
    } finally { t.active = was.active; g.phase = was.phase; t.stack.unshift(...was.stack); }
  }
  // 3c. bargain (702.166): cast again with a token Treasure of its own sacrificed for it (the bargained sentences).
  c = find();
  if (c && d.opt && d.opt.bargain && c.zone !== 'command' && !d.isLand) {
    g.move(c, 'hand');
    for (const o of g.bf) if (g.isLandObj(o)) o.tapped = false;
    g.dirty();
    const tre = g.createToken(sim.cards.tokenDef({ name: 'Treasure', types: 'Artifact — Treasure' }));
    if (prime) prime.mana();
    const w0 = g.pilot.wantsOptional;
    g.pilot.wantsOptional = function (gg, o, kind) { return kind === 'bargain' ? 1 : w0 ? w0.apply(this, arguments) : 0; };
    let info;
    try { info = g.castable(c, 'hand') || g.castable(c, 'free'); if (info && !info.x && d.cost && d.cost.x) info.x = X_FOR_PASS; } finally { g.pilot.wantsOptional = w0; }
    tried('bargain', { idx: 'bargain' }, info && info.bargain);
    if (info && info.bargain) { g.cast(c, info); settle(t, g); }
    if (tre && tre.zone === 'battlefield') { g._remove(tre); tre.zone = 'gone'; }
  }
  // 3b. splice (702.47): the card spliced from the hand onto a second copy of itself cast as the host spell (an Arcane /
  // instant or sorcery card is one of its own kind); the host leaves the table afterwards.
  c = find();
  if (c && d.splice && (d.types.has('instant') || d.types.has('sorcery')) && c.zone !== 'battlefield' && c.zone !== 'command') {
    g.move(c, 'hand');
    const host = g.newObj(d, 'hand'); g.you.hand.push(host);
    if (prime) prime.mana();
    const w0 = g.pilot.wantsOptional;
    g.pilot.wantsOptional = function (gg, o, kind, spec, max, card) { return kind === 'splice' ? (card === c ? 1 : 0) : w0 ? w0.apply(this, arguments) : 0; };
    let info;
    try { info = g.castable(host, 'hand') || g.castable(host, 'free'); } finally { g.pilot.wantsOptional = w0; }
    tried('splice', { idx: 'splice' }, info && info.splice && info.splice.includes(c));
    if (info && info.splice && info.splice.includes(c)) { g.cast(host, info); settle(t, g); }
    if (host.zone !== 'gone') { g._remove(host); host.zone = 'gone'; }
  }
  for (const [zone, recs, able, act] of [['graveyard', d.gyAbilities, 'graveyardActivatable', 'activateFromGraveyard']]) {
    for (const rec of recs || []) {
      c = find(); if (!c || c.zone === 'command') break;
      // (a permanent card still on the battlefield, Kheru Goldkeeper's Renew: the primed pass puts it into the graveyard)
      if (c.zone === 'battlefield' && !prime) break;
      g.move(c, zone);
      if (prime) prime.mana();
      // "Activate only during your upkeep" (Shard Phoenix): the table is in its upkeep while it is tried; "Activate only as a
      // sorcery": its controller's main phase
      const step0 = t.step, act0 = t.active, ph0 = g.phase;
      const rdt = RA.read(rec.a, c.def).t;
      if (prime && rdt.step === 'upkeep' && rdt.stepOf !== 'opp') { t.step = 'upkeep'; t.active = g; }
      else if (prime && (rdt.sorcery || rdt.yourTurn)) { t.active = g; g.phase = 'main1'; }
      const info = g[able](c, rec);
      tried('graveyard', rec, info);
      if (info) { g[act](c, rec, info); settle(t, g); }
      t.step = step0; t.active = act0; g.phase = ph0;
    }
  }
  // 3z. (coverage, primed) what the steps above never set off, made to happen for real where the card's text says how
  if (prime && !t.over && !g.eliminated) scenarios(t, g, find, d, cov, tried, prime);
  // 4. a round of turns, from seat 0 (the card back on the battlefield when it is a permanent)
  c = find();
  if (c && d.isPermanent && c.zone !== 'battlefield' && c.zone !== 'command') { g.move(c, 'battlefield'); settle(t, g); c = find(); }
  for (const [s, r] of responders) s.pilot.respond = r;
  for (const s of t.games) { if (t.over) break; if (!s.eliminated) t.seatTurn(s); }
  for (const [s] of responders) s.pilot.respond = null;
  // 5. each trigger that did not trigger in that round, set off once
  c = find();
  const src = c || null;
  if (src && !t.over && !g.eliminated) {
    t.active = g;
    if (prime) prime.table();
    for (const rec of src.def.triggers || []) {
      if (fired(src, rec) || g.over) continue;
      if ((rec.a.trigger || {}).event === 'saga_chapter') { if (src.zone === 'battlefield' && !src._lored) { src._lored = true; for (let k = 0; k < 3 && src.zone === 'battlefield'; k++) { useGained(t, g, src); g.addCounter(src, 'lore', 1); settle(t, g); } } continue; }   // chapters: lore counters (Game#_lore)
      const e = synthEvent(g, src, rec);
      if (!e) continue;
      if (src.zone !== 'battlefield' && !/gy|graveyard|dies|ltb|leaves|put_into/.test(e.ev) && src.def.isPermanent) { g.move(src, 'battlefield'); settle(t, g); }
      if (prime) prime.hurt(src);
      if (cov) coverage.COV.synthetic = true;
      // c5c34c (Ancient Cellarspawn "if the amount of mana spent to cast it was less than its mana value"): the set-off spell, never
      // really cast, was cast without paying its mana cost (no mana spent; any trigger at the table that sees it reads that)
      const msObj = e.ev === 'cast_spell' && e.payload && e.payload.obj && e.payload.obj.manaSpent == null ? e.payload.obj : null;
      if (msObj) msObj.manaSpent = 0;
      try { if (!(prime && prime.event(src, rec, e))) e.h.emit(e.ev, e.payload); settle(t, g); } finally { if (msObj) delete msObj.manaSpent; if (cov) coverage.COV.synthetic = false; if (prime) prime.after(); if (e.payload && e.payload.undo) e.payload.undo(); }
    }
  }
  // 6. (coverage, primed) activated abilities again, after the round (Ayara's black creature, a token to sacrifice…)
  if (prime && !t.over && !g.eliminated) { t.active = g; retryActivated(t, g, find, d, cov, tried); }
  if (dbg && dbg.onLog) for (const l of t.log) dbg.onLog(l.text || String(l));
  return g.skips;
}

const SPELL_TARGET = /\btarget (?:[a-z]+(?:,| or| and\/or)? )*spell\b/i;
const COMBAT_EVENTS = new Set(['attack', 'deal_combat_damage', 'you_attack', 'player_attacks', 'player_attacked', 'unblocked', 'combat_damage_to_you']);
const OPP_ATTACKS = /\b(?:an opponent|enchanted (?:player|opponent)|they|that player|each opponent) attacks?\b|\bwhenever (?:a|one or more) creatures? (?:an opponent controls|your opponents control) attacks?\b|\battacks? you\b/i;
const canAttack = (h, o) => h.isCreature(o) && !o.tapped && !h.hasKw(o, 'defender') && !o.def.cantAttack && !o.pacified && !h.hasKw(o, 'cant_attack');

/** The abilities of `d` that have not fully run yet in this card's passes (coverage.summarize). */
function missingNow(d, cov) {
  const C = coverage.COV;
  const sum = coverage.summarize(d, { hits: C.hits, statics: C.statics, listed: C.listed, attempts: cov.attempts });
  const ab = new Map();
  for (const a of sum.abilities) if (a.status === 'missing' || a.status === 'partial') ab.set(a.ab, a);
  return ab;
}

/**
 * A real combat phase of `h` (Game#combatPhase): `attackers` attack `defender` (an entry of h.opps), every other seat's
 * players declare no blockers for it, so the attack connects.
 */
function realCombat(t, h, attackers, defender) {
  const p0 = h.pilot, was = { active: t.active, phase: h.phase, step: t.step }, kept = [];
  // the other players declare no blockers (their creatures stay as they are: "tap target creature defending player controls")
  for (const s of t.games) if (s !== h && !s.eliminated) { const q = s.pilot, np = Object.create(q); np.chooseBlocks = () => []; s.pilot = np; kept.push([s, q]); }
  const pilot = Object.create(p0);
  pilot.chooseAttackers = gg => { const l = attackers.filter(o => o.zone === 'battlefield' && canAttack(gg, o)); gg.attackPlan = new Map(l.map(o => [o, defender])); return l; };
  pilot.chooseDefender = () => defender;
  pilot.crew = null;
  h.pilot = pilot; t.active = h;
  try { for (const o of attackers) { o.sick = false; o.tapped = false; } h.dirty(); h.combatPhase(0); h.flush(); if (t.settle) t.settle(); h.flush(); }
  finally { h.pilot = p0; t.active = was.active; h.phase = was.phase; t.step = was.step; for (const [s, q] of kept) s.pilot = q; for (const s of t.games) s.dirty(); }
}

/**
 * Step 6 of a primed coverage pass: for each part of the card that has not run yet, the table the card's own text asks
 * for, and the event really made to happen (never a stand-in):
 *   other faces    the back face / prepared spell of the card cast as a spell of its own
 *   combat         a trigger about attacking or combat damage (the card's, its equipped or enchanted creature's, a creature
 *                  of yours): seat 0 attacks with every creature that can, unblocked; one about an opponent attacking: an
 *                  opponent attacks seat 0 with two creatures
 *   abilities      activated abilities that were not activatable in step 2, tried again after all that (counters gained in combat)
 */
function scenarios(t, g, find, d, cov, tried, prime) {
  let c = find();
  let miss = missingNow(d, cov);
  if (!miss.size) return;
  const mana = () => { g.you.pool = g.you.pool.concat(new Array(12).fill('WUBRGC')); };
  // other faces as spells
  for (const [face, fd] of [['b', d.backDef], ['p', d.prepDef]]) {
    if (!fd || ![...miss.values()].some(a => a.ab.startsWith(face + ':') && a.kind === 'spell')) continue;
    c = find(); if (!c || c.zone === 'command') continue;
    if (face === 'b') {
      g.move(c, fd.keywords && fd.keywords.has('aftermath') ? 'graveyard' : 'hand'); mana();   // aftermath: only from the graveyard (702.127a)
      const info = g.castable(c, 'back');
      let aim = null;
      if (info) { prime.combat(); aim = prime.stackSpell(fd); }
      if (info) { g.cast(c, info, aim ? { aim } : undefined); settle(t, g); }
      // the spell lost its target before it resolved (a creature it aimed at was killed by the triggers its own cast set off:
      // Steam Clean at a creature the deck's pingers then finish): once more, at a target damage does not remove
      c = find();
      if (info && !aim && c && c.zone === 'graveyard' && !(fd.keywords && fd.keywords.has('aftermath')) && [...missingNow(d, cov).values()].some(a => a.ab.startsWith('b:') && a.kind === 'spell')) {
        const keep = t.games.filter(h => h !== g).flatMap(h => h.bf).find(o => !o.def.isLand && !(o.home || g).isCreature(o));
        g.move(c, 'hand'); mana();
        const again = keep && g.castable(c, 'back');
        if (again) { g.cast(c, again, { target: keep }); settle(t, g); }
      }
      prime.after();
    } else {
      if (c.zone !== 'battlefield') { g.move(c, 'battlefield'); settle(t, g); }
      c = find(); if (!c || c.zone !== 'battlefield') continue;
      c.prepared = true; mana();
      const plan = g.planPay(fd.cost || { generic: 0, pips: [] });
      if (plan) { g.castPrepared(c, plan); settle(t, g); }
    }
  }
  if (t.over || g.eliminated) return;
  // "When that mana is spent to cast a creature spell that shares a creature type with your commander" (Path of Ancestry): such a
  // creature card of the deck really cast, with this permanent's mana really in the payment
  { const c = find();
    // (the same for "When you spend this mana to cast a Dragon creature spell, scry 2" (Lapis Orb of Dragonkind): a creature card
    // of that type)
    const anc = c && c.zone === 'battlefield' && g.commander && /when that mana is spent to cast a creature spell that shares a creature type with your commander/i.test(c.def.text || '');
    const typed = c && c.zone === 'battlefield' && /\b[Ww]hen you spend this mana to cast an? ([A-Z][a-z]+) creature spell\b/.exec(c.def.text || '');
    if (anc || (typed && missingNow(d, cov).size)) {
      const cmd = anc ? g.commander.def.subLc || [] : [typed[1].toLowerCase()];
      const fits = o => o.def.isCreature && o !== c && (o.def.subLc || []).some(x => cmd.includes(x));
      // the deck's creature cards that share a type (largest first: cost reductions — Herald's Horn — can bring a small one
      // to nothing, and then no mana is spent), each tried with the least floating mana, one unit more each time, for
      // which the payment needs this permanent's mana
      const cands = g.you.hand.concat(g.you.library, g.you.graveyard, g.bf).filter(o => fits(o) && o !== g.commander && !o.isToken).sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0)).slice(0, 8);
      const ph = g.phase, act = t.active; g.phase = 'main1'; t.active = g;
      try {
        let done = false;
        for (const card of cands) {
          if (done || t.over || g.eliminated || c.zone !== 'battlefield') break;
          if (card.zone !== 'hand') g.move(card, 'hand');
          // every other mana source tapped (lands, rocks, mana creatures, Treasures), so this permanent's mana is in the payment
          for (const o of g.bf) if (o.def.isLand || o.def.tokenMana || (o.def.manaAbilities || []).length) o.tapped = true;
          c.tapped = false;
          const mv = (card.def.cost && card.def.cost.mv) || card.def.mv || 0;
          for (let k = 0; k <= mv; k++) {
            g.you.pool = new Array(k).fill('WUBRGC');
            const info = g.castable(card, 'hand');
            if (info && info.plan && info.plan.tap.includes(c.id)) { g.cast(card, info); settle(t, g); done = true; break; }
            if (info) break;
          }
        }
        g.you.pool = [];
      } finally { g.phase = ph; t.active = act; }
    }
  }
  // abilities the card gave a permanent ("until end of turn, target creature gains 'When this creature dies, return it…'"):
  // their event made to happen to that permanent (it dies; it attacks)
  const mineRec = x => (x.rec.a.effects || []).some(e => { const m = coverage.INDEX.get(e); return m && m.card === coverage.COV.card; });
  for (const s of t.games) {
    if (s.eliminated) continue;
    for (const o of s.bf.slice()) {
      const gs = (o.gained || []).filter(mineRec);
      if (!gs.length || o.zone !== 'battlefield') continue;
      if (gs.some(x => x.event === 'dies')) { s.destroy(o) || s.sacrifice(o); settle(t, g); }
      else if (gs.some(x => COMBAT_EVENTS.has(x.event)) && s === g) { const opp = g.livingOpps()[0]; if (opp) realCombat(t, g, [o], opp); }
    }
  }
  if (t.over || g.eliminated) return;
  miss = missingNow(d, cov);
  // combat
  const combatRecs = (d.triggers || []).map(r => ['f', r]).concat(((d.backDef && d.backDef.triggers) || []).map(r => ['b', r]))
    .filter(([f, r]) => COMBAT_EVENTS.has((r.a.trigger || {}).event) && miss.has(f + ':a' + r.idx)).map(x => x[1]);
  if (combatRecs.length) {
    c = find();
    if (c && d.isPermanent && c.zone !== 'battlefield') { g.move(c, 'battlefield'); settle(t, g); c = find(); }
    const theirs = r => { const tr = r.a.trigger || {}; return tr.controller_scope === 'opponent' || (tr.subject && tr.subject.controller === 'opp') || OPP_ATTACKS.test(r.a.text || ''); };
    if (c && c.zone === 'battlefield') {
      // an Equipment or Aura of seat 0 that is not on a creature: on one (placed, as stock() places permanents)
      if (!g.isCreature(c) && (c.def.subLc.includes('equipment') || (c.def.isAura && /enchant creature/i.test(c.def.text || ''))) && !(c.attachedTo && c.attachedTo.zone === 'battlefield')) {
        const host = g.bf.find(o => o !== c && canAttack(g, o)); if (host) { c.attachedTo = host; g.dirty(); }
      }
      const defender = g.livingOpps()[0];
      // who attacks: the card or the creature it is on; every creature of seat 0 when the trigger counts attackers
      const host = g.isCreature(c) ? c : c.attachedTo && c.attachedTo.zone === 'battlefield' && c.attachedTo.home === g ? c.attachedTo : null;
      const many = combatRecs.some(r => !host || /\b(?:two|three|four|five|\d+) or more (?:attacking )?creatures\b|\battack with (?:one or more|two or more|creatures)|\battack with [^.]*? and another\b|\ba creature you control attacks\b|\bcreatures you control attack\b/i.test(r.a.text || ''));
      // "Whenever you attack with Merry and another legendary creature": a legendary creature of seat 0's own beside it (placed
      // from its library when none is out)
      if (combatRecs.some(r => /\battack with [^.]*? and another legendary creature\b/i.test(r.a.text || '')) && !g.bf.some(o => o !== c && g.isCreature(o) && o.def.isLegendary && canAttack(g, o))) {
        const o = g.you.library.concat(g.you.hand, g.you.command || []).find(x => x.def.isCreature && x.def.isLegendary && x.def.name !== d.name);   // (the commander too)
        if (o) { g._remove(o); o.zone = 'battlefield'; g.you.battlefield.push(o); o.sick = false; o.tapped = false; o.enteredTurn = 0; g.dirty(); }
      }
      const able = o => g.isCreature(o);
      // "three or more attacking creatures": that many of seat 0's own creatures there to attack (placed from its library)
      const need = Math.max(0, ...combatRecs.map(r => { const m = /\b(two|three|four|five|\d+) or more (?:attacking )?creatures\b/i.exec(r.a.text || ''); return m ? (({ two: 2, three: 3, four: 4, five: 5 })[m[1].toLowerCase()] || +m[1]) : 0; }));
      for (let k = g.bf.filter(o => able(o) && canAttack(g, Object.assign(Object.create(Object.getPrototypeOf(o)), o, { tapped: false }))).length; k < need; k++) { const o = g.you.library.find(x => x.def.isCreature && !x.def.isLegendary && x.def.name !== d.name); if (!o) break; g._remove(o); o.zone = 'battlefield'; g.you.battlefield.push(o); o.sick = false; o.tapped = false; o.enteredTurn = 0; g.dirty(); }
      // "Whenever a Zombie token you control with power 6 or greater attacks" (Dreadhorde Invasion): when no creature of seat 0
      // fits the trigger's subject, one that does (a token of those types, that big) is there to attack
      for (const r of combatRecs) {
        const sub = (r.a.trigger || {}).subject, Fm = require('../../engine2/sim/filter');
        if (theirs(r) || !sub || sub.or_self || (r.a.trigger.event !== 'attack') || !(sub.sub || sub.token || sub.power_cmp)) continue;
        if (g.bf.some(o => g.isCreature(o) && Fm.matches(g, sub, o, c))) continue;
        const subs = (sub.sub || []).map(x => x[0].toUpperCase() + x.slice(1).toLowerCase()), pw = sub.power_cmp && /^>=?$/.test(sub.power_cmp.op) ? sub.power_cmp.n + (sub.power_cmp.op === '>' ? 1 : 0) : 1;
        const o = g.newObj(sim.cards.tokenDef({ name: subs.join(' ') || 'Soldier', types: 'Creature — ' + (subs.join(' ') || 'Soldier'), pt: pw + '/' + pw }), 'gone');
        o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; g.dirty();
      }
      // T136: an Aura or Equipment of seat 0 on ANOTHER player's creature (a goad Aura attached for real, 303.4: Martial Impetus)
      // — "whenever enchanted / equipped creature attacks" is that creature attacking: its controller attacks with it (and its
      // other creatures), a goaded one a player other than the goader if it can (701.15b)
      const away = !g.isCreature(c) && c.attachedTo && c.attachedTo.zone === 'battlefield' && c.attachedTo.home && c.attachedTo.home !== g && !c.attachedTo.home.eliminated ? c.attachedTo : null;
      if (away && combatRecs.some(r => !theirs(r))) {
        const h = away.home, at = h.opps.filter(p => !p.dead && p.game && !p.game.eliminated), to = (away.goad ? at.find(p => p.game !== g) : null) || at[0];
        if (to) realCombat(t, h, [away].concat(h.bf.filter(o => o !== away && h.isCreature(o))), to);
      } else if (combatRecs.some(r => !theirs(r)) && defender) realCombat(t, g, many ? g.bf.filter(able) : [host].filter(Boolean), defender);
      const opp = t.games.find(s => s !== g && !s.eliminated && s.bf.filter(o => s.isCreature(o)).length >= 1);
      if (!t.over && !g.eliminated && opp && combatRecs.some(theirs)) {
        const me = opp.opps.find(p => p.game === g);
        if (me) realCombat(t, opp, opp.bf.filter(o => opp.isCreature(o) && !o.tapped).slice(0, 2), me);
      }
      // a curse ("Whenever enchanted player is attacked … Each opponent attacking that player does the same"): another
      // opponent of the card's controller attacks the enchanted player (so both the controller's and the attacker's parts happen)
      // (put onto the battlefield, not cast: it is attached to a player as it would be on resolving, 303.4f)
      if (c.def.isAura && !c.enchantsPlayer && /(^|\n)enchant player\b/i.test(c.def.text || '') && g.pilot.choosePlayerForAura) { c.enchantsPlayer = g.pilot.choosePlayerForAura(g, c) || null; if (c.enchantsPlayer && t) t.curses = true; }
      const ep = c.enchantsPlayer;
      if (!t.over && !g.eliminated && ep && ep !== g && !ep.eliminated && combatRecs.some(r => /\benchanted player is attacked\b|\battacking that player\b/i.test(r.a.text || ''))) {
        const atk = t.games.find(s => s !== g && s !== ep && !s.eliminated && s.bf.some(o => s.isCreature(o)));
        const vs = atk && atk.opps.find(p => p.game === ep);
        if (vs) realCombat(t, atk, atk.bf.filter(o => atk.isCreature(o)).slice(0, 2), vs);
      }
    }
  }
  // "reveal the top card of your library … equal to its mana value" at your upkeep (Darkstar Augur): if that part has not run
  // (a land was on top), a nonland card is put on top and your upkeep happens again
  miss = missingNow(d, cov);
  { const ups = (d.triggers || []).filter(r => (r.a.trigger || {}).event === 'upkeep' && miss.has('f:a' + r.idx) && /\breveal the top card of your library\b/i.test(r.a.text || '') && /\bits mana value\b/i.test(r.a.text || ''));
    c = find();
    if (ups.length && c && c.zone === 'battlefield' && !t.over && !g.eliminated) {
      const nl = g.you.library.find(o => !o.def.isLand && o.def.mv > 0 && o.def.mv < g.you.life);
      if (nl) { g.you.library.splice(g.you.library.indexOf(nl), 1); g.you.library.unshift(nl); const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was; }
    } }
  if (!t.over && !g.eliminated) realTriggers(t, g, find, d, cov, prime);
  if (!t.over && !g.eliminated) retryActivated(t, g, find, d, cov, tried);
  if (!t.over && !g.eliminated) textTables(t, g, find, d, cov, tried);
}

/**
 * Triggers of the card that have not fired yet, set off by making their event really happen (before the round of turns,
 * which may end the game): a spell of the kind it names cast by the player it names (twice for "second spell"); another
 * creature of the kind it names dying (prime.event); one entering from its controller's library; last, the card itself
 * dying ("when this creature dies").
 */
function realTriggers(t, g, find, d, cov, prime) {
  const F = require('../../engine2/sim/filter');
  let c = find();
  if (!c || c.zone !== 'battlefield') return;
  const miss = missingNow(d, cov);
  const face = c.def === d.backDef ? 'b' : 'f';
  // A "when this dies / leaves" trigger the pass only fired synthetically (the card still on the battlefield, so a copy of
  // "it" or a return of "it" had nothing to act on: partial) gets the real death too (Vaultborn Tyrant).
  const selfLeave = r => { const tr = r.a.trigger || {}; return (tr.event === 'dies' || tr.event === 'ltb') && !!(tr.subject && tr.subject.or_self); };
  // Another creature entering whose power/toughness picks a branch ("if its power is 3 or greater … Otherwise"): one side ran.
  const sizeCut = r => (r.a.trigger || {}).event === 'etb' && flatEffects({ abilities: [r.a] }).some(e => /^(power|toughness)(>=|<=|>|<)\d+$/.test(String((e.condition || {}).metric || '')));
  // "When this dies, return it … transformed" (Ojer Taq) while a part of the back face is still unseen: it really dies again, so
  // the back face is on the battlefield for the tables after this (its death may have run already in the plain pass)
  const backNeeded = face === 'f' && d.backDef && [...miss.keys()].some(k => k.startsWith('b:'));
  // A spell-cast trigger that fired only when its condition was false ("Whenever an opponent casts a spell during their turn",
  // Sandswirl Wanderglyph: the opponents' instants on this player's turn): a spell cast as the condition asks.
  const castWhen = r => (r.a.trigger || {}).event === 'cast_spell' && !!(r.a.trigger.condition && r.a.trigger.condition.text);
  const recs = (c.def.triggers || []).filter(r => { const a = miss.get(face + ':a' + r.idx); return (a && (a.status === 'missing' || (a.status === 'partial' && (selfLeave(r) || sizeCut(r) || castWhen(r) || (cov && cov.forceMode != null && (r.a.effects || []).some(e => e.op === 'modal')))))) || (backNeeded && selfLeave(r) && /\btransformed\b/i.test(r.a.text || '')); });
  const like = (h, sub, o) => { try { return F.matches(h, Object.assign({}, sub, { controller: null, zone: null, or_self: null }), o, c); } catch (_) { return false; } };
  let selfDeath = false;
  for (const rec of recs) {
    if (t.over || g.eliminated || c.zone !== 'battlefield') break;
    const tr = rec.a.trigger || {}, ev = tr.event, sub = tr.subject || {};
    const theirs = tr.controller_scope === 'opponent' || sub.controller === 'opp';
    if (/^whenever a spell or ability you control counters a spell\b/i.test(rec.a.text || '')) {
      const counter = g.you.hand.concat(g.you.library, g.you.graveyard).find(o =>
        o.def.types.has('instant') && /^counter target spell\.?$/i.test(o.def.text || ''));
      if (!counter) continue;
      if (counter.zone !== 'hand') g.move(counter, 'hand');
      const item = prime.stackSpell(counter.def, false, true);
      if (item) {
        prime.mana();
        const info = g.castable(counter, 'hand');
        if (info) { g.cast(counter, info, { aim: item }); settle(t, g); }
        prime.after();
      }
    } else if (ev === 'cast_spell' && /\byour first spell during each opponent'?s turn\b/i.test(rec.a.text || '')) {
      const op = t.games.find(h => h !== g && !h.eliminated);
      const spell = g.you.hand.concat(g.you.library).find(o => o.def.types.has('instant') && /^(?:draw |scry |surveil |look at )/i.test(o.def.text || ''));
      if (!op || !spell) continue;
      if (spell.zone !== 'hand') g.move(spell, 'hand');
      const was = t.active, count = g.you.spellsThisTurn, log = g.you.castLog;
      t.active = op;
      g.you.spellsThisTurn = 0; g.you.castLog = []; // start the opponent's turn with no previous casts by this player
      try {
        prime.mana();
        const info = g.castable(spell, 'hand');
        if (info) { g.cast(spell, info); settle(t, g); }
      } finally { t.active = was; g.you.spellsThisTurn = count; g.you.castLog = log; }
    } else if (ev === 'cast_spell') {
      const h = theirs ? t.games.find(s => s !== g && !s.eliminated) : g;
      if (!h) continue;
      // A triggered ability that targets a spell needs a different spell still on the stack as it triggers.
      // Seed one through a real opponent cast so target announcement exercises the ordinary stack path.
      if (SPELL_TARGET.test(rec.a.text || '')) {
        const held = prime.stackSpell(c.def, false, true, true, rec.a.text);
        if (!held) continue;
      }
      const n = /\bsecond spell\b/i.test(rec.a.text || '') ? 2 : 1;
      // T289: "… spell with a single target" / "that targets …" is the cast reader's (read/trigger_cast_spell.js targets), not a
      // filter word (filter.js would log a gap): the spell is picked by its types, one with a target; the cast decides the rest
      let csub = sub;
      if (sub.text && /^(?:with a single target|that targets\b)/i.test(String(sub.text).trim())) { const rc = require('../../engine2/sim/read/trigger_cast_spell').read(rec, d); if (rc && !rc.unread && rc.targets) csub = Object.assign({}, sub, { text: null }); }
      for (let k = 0; k < n; k++) {
        // (the first of them that can be cast now: a counterspell with nothing to aim at is passed over)
        // (train: T271's candidate list with T289's csub filter and its one-with-a-target condition)
        const os = h.you.hand.concat(h.you.library).filter(x => !x.def.isLand && x.def.name !== d.name && (!(csub.types || csub.sub || csub.text || csub.colors) || like(h, csub, x)) && (csub === sub || (x.def.statics || []).some(r => /\btarget\b/i.test((r.a && r.a.text) || '')))).slice(0, 12);
        if (!os.length) break;
        const p0 = h.you.pool; h.you.pool = (h.you.pool || []).concat(new Array(12).fill('WUBRGC'));
        // (an opponent's spell is cast in a main phase of that player's own turn: "during their turn", and a sorcery-speed card can be cast)
        const was = t.active, ph = h.phase; t.active = h; if (h !== g) h.phase = 'main1';
        try {
          for (const o of os) {
            if (o.zone !== 'hand') { h._remove(o); o.zone = 'hand'; h.you.hand.push(o); }
            const info = h.castable(o, 'hand') || h.castable(o, 'free');
            if (info) { h.cast(o, info); settle(t, g); break; }
          }
        } finally { t.active = was; if (h !== g) h.phase = ph; h.you.pool = p0 || []; h.dirty(); }
      }
    } else if (ev === 'dies' && !sub.or_self) {
      prime.event(c, rec, { ev: 'dies', payload: {} }); settle(t, g);
    } else if (ev === 'etb' && !sub.or_self && (sub.types || sub.sub)) {
      const h = theirs ? t.games.find(s => s !== g && !s.eliminated) : g;
      const o = h && h.you.library.find(x => x.def.isPermanent && x.def.name !== d.name && like(h, sub, x));
      // "… if they entered or were cast from a graveyard" / "enters from a graveyard": it comes from there
      if (o && /\bfrom (?:a|your|their) graveyard\b/i.test(String((tr.condition && tr.condition.text) || ''))) { h.move(o, 'graveyard'); h.flush(); }
      if (o) { h.move(o, 'battlefield'); settle(t, g); }
      // "draw a card if its power is 3 or greater. Otherwise, …": the entering creature decides a branch; a second one from
      // the other side of that line comes in too, so both branches are seen working.
      const cuts = flatEffects({ abilities: [rec.a] }).map(e => /^(power|toughness)(>=|<=|>|<)(\d+)$/.exec(String((e.condition || {}).metric || ''))).filter(Boolean);
      for (const cm of cuts.slice(0, 1)) {
        if (!o || !h) break;
        const val = x => { const ch = x.zone === 'battlefield' ? (x.home || h).chars(x) : null; const v = ch ? ch[cm[1]] : x.def[cm[1] === 'power' ? 'basePower' : 'baseToughness']; return typeof v === 'number' ? v : null; };
        const test = v => (cm[2] === '>=' ? v >= +cm[3] : cm[2] === '<=' ? v <= +cm[3] : cm[2] === '>' ? v > +cm[3] : v < +cm[3]);
        const v0 = o.def[cm[1] === 'power' ? 'basePower' : 'baseToughness'];
        if (typeof v0 !== 'number') break;
        const o2 = h.you.library.find(x => x.def.isPermanent && x.def.name !== d.name && like(h, sub, x) && val(x) !== null && test(val(x)) !== test(v0));
        if (o2) { h.move(o2, 'battlefield'); settle(t, g); }
      }
    } else if ((ev === 'dies' || ev === 'ltb') && sub.or_self) selfDeath = true;
  }
  c = find();
  if (selfDeath && c && c.zone === 'battlefield' && !t.over) { const h = c.home || g; h.destroy(c) || h.sacrifice(c); settle(t, g); }
}

/** Activated abilities of the card that have not run yet, tried once more on the table as it now is. */
/** Abilities a permanent gave itself ("This Saga gains '{2}, {T}: Create …'" / "'{T}: Add {C}'", Urza's Saga): used like its own. */
function useGained(t, g, c) {
  if (!c || c.zone !== 'battlefield' || !(c.gainedActs || c.gainedMana)) return;
  const ph = g.phase, act = t.active; g.phase = 'main1'; t.active = g;
  for (const rec of (c.gainedActs || []).slice()) {
    if (c.zone !== 'battlefield') break;
    c.tapped = false; g.you.pool = g.you.pool.concat(new Array(12).fill('WUBRGC'));
    const info = g.activatable(c, rec);
    if (info) { g.activate(c, rec, info); settle(t, g); }
  }
  if (c.zone === 'battlefield' && (c.gainedMana || []).length) {
    c.tapped = false;
    if (g.sources().some(s => s.obj === c && s.gainedRec)) g.pay({ tap: [c.id], poolAfter: g.you.pool.slice() });   // tapped for its own gained mana
  }
  g.phase = ph; t.active = act;
}
/**
 * The table a part's own words ask for, when that part has still not run (primed pass, last): the state is set up quietly
 * (cards moved between a player's own zones, as stockFor does) and then the real event happens (an attack, deaths, an end
 * step, a cast, an activation).
 *   "For each opponent who can't" (discard)            an opponent with an empty hand is attacked
 *   "as long as an opponent has eight or more cards in their graveyard"   an opponent's library milled to eight
 *   "if three or more creatures died this turn"        three creatures die, then an end step
 *   "At the beginning of each combat this turn"        the card cast in your main phase, then two combats with an attacker
 *   "Activate only if a player has one or fewer cards in hand"            an opponent's hand emptied
 *   "red sources you controlled dealt N or more noncombat damage"         your red damage spells cast at an opponent
 *   "Exile an instant or sorcery card from your graveyard" (graveyard ability)   such a card and this one in the graveyard
 */
const F = () => require('../../engine2/sim/filter');
function textTables(t, g, find, d, cov, tried) {
  const mana = () => { g.you.pool = g.you.pool.concat(new Array(12).fill('WUBRGC')); };
  const recs = () => { const m = missingNow(d, cov), out = [];
    for (const [fk, fd] of [['f', d], ['b', d.backDef]]) if (fd) for (const r of [].concat(fd.triggers || [], fd.statics || [], fd.activated || [], fd.gyAbilities || [])) if (m.has(fk + ':a' + r.idx)) out.push({ face: fk, rec: r, text: String(r.a.text || '') });
    return out; };
  const want = re => recs().find(x => re.test(x.text));
  const foe = () => g.livingOpps()[0];
  const emptyHand = h => { for (const o of h.you.hand.slice()) { h.you.hand.splice(h.you.hand.indexOf(o), 1); h.you.library.push(o); o.zone = 'library'; } h.dirty(); };
  const main = fn => { const ph = g.phase, act = t.active; g.phase = 'main1'; t.active = g; try { fn(); } finally { g.phase = ph; t.active = act; } };
  // a prepared creature (722) cast its prepared spell, so "… becomes prepared" can do something (Game#castPrepared)
  const unprep = o => { if (o && o.prepared && o.zone === 'battlefield') main(() => { mana(); if (!g.castPrepared(o)) { o.prepared = false; g.dirty(); } settle(t, g); }); };
  let c = find(), x;
  // Real land entries exercise both sides of a landfall card's land-count threshold.
  // Quietly set up the pre-entry count, then let Game#move emit and resolve the genuine landfall event.
  if (cov && (d.triggers || []).some(r => (r.a.trigger || {}).event === 'landfall')) {
    const rec = (d.triggers || []).find(r => (r.a.trigger || {}).event === 'landfall');
    const threshold = flatEffects({ abilities: [rec.a] }).map(e => /lands_count>=(\d+)/i.exec(String((e.condition && e.condition.metric) || ''))).filter(Boolean).map(m => +m[1])[0];
    if (threshold && c && c.zone === 'battlefield') {
      const setLands = want => {
        let ls = g.bf.filter(o => o.def.isLand && !o.def.isCreature);
        while (ls.length > want) { const o = ls.pop(); g._remove(o); o.zone = 'library'; g.you.library.push(o); }
        while (ls.length < want) { const o = g.you.library.find(o => o.def.isLand); if (!o) break; g._remove(o); o.zone = 'battlefield'; g.you.battlefield.push(o); o.sick = false; ls.push(o); }
        g.dirty();
      };
      const landfall = () => {
        const o = g.you.library.find(x => x.def.isLand) || g.you.hand.find(x => x.def.isLand);
        if (!o) return false;
        g.move(o, 'battlefield'); settle(t,g); return true;
      };
      setLands(Math.max(0, threshold - 2)); landfall();
      setLands(Math.max(0, threshold - 1)); landfall();
    }
  }
  // A landfall trigger that untaps creatures ("…there's an additional combat phase after this phase. At the beginning of that
  // combat, untap all creatures you control", Moraug, Fury of Akoum): this player's creatures tapped (as after an attack),
  // then a real land entry in a main phase of this player's turn
  c = find();
  if (cov && c && c.zone === 'battlefield' && (d.triggers || []).some(r => (r.a.trigger || {}).event === 'landfall' && flatEffects({ abilities: [r.a] }).some(e => e.op === 'untap' && e.target && e.target.object && (e.target.object.types || []).includes('creature')))) {
    const o = g.you.library.find(y => y.def.isLand) || g.you.hand.find(y => y.def.isLand);
    if (o) { for (const k of g.bf) if (g.isCreature(k)) k.tapped = true; g.dirty(); main(() => { g.move(o, 'battlefield'); settle(t, g); }); }
  }
  // A landfall trigger that works from the graveyard (cards.js rec.gy: "Landfall — Whenever a land you control enters, if this
  // card is in your graveyard and it's your turn, you may cast it from your graveyard this turn", Skyclave Shade): the card
  // put into its owner's graveyard, then a real land entry in a main phase of that player's turn
  c = find();
  if (cov && c && c.zone !== 'graveyard' && (d.triggers || []).some(r => r.gy && (r.a.trigger || {}).event === 'landfall')) {
    const o = g.you.library.find(y => y.def.isLand) || g.you.hand.find(y => y.def.isLand);
    if (o) main(() => { g.move(c, 'graveyard'); settle(t, g); if (c.zone === 'graveyard') { g.move(o, 'battlefield'); settle(t, g); } });
  }
  if (t.over || g.eliminated) return;
  // "…if creatures you control have total power 10 or greater" (Mosswort Bridge): creatures put in quietly from the library
  // (then +1/+1 counters on the biggest) until the total is there; the ability is then activated for real
  c = find();
  if ((x = want(/\bif creatures you control have total power (\d+) or greater\b/i)) && x.rec.a.kind === 'activated' && c && c.zone === 'battlefield') {
    const n = +/total power (\d+)/i.exec(x.text)[1];
    const total = () => g.bf.filter(o => g.isCreature(o)).reduce((s, o) => s + Math.max(0, g.chars(o).power), 0);
    for (const o of g.you.library.filter(y => y.def.isCreature && !y.def.isLegendary).slice(0, 6)) { if (total() >= n) break; g._remove(o); o.zone = 'battlefield'; g.you.battlefield.push(o); o.sick = false; o.enteredTurn = g.turn; g.dirty(); }
    const big = g.bf.filter(o => g.isCreature(o)).sort((a, b) => g.chars(b).power - g.chars(a).power)[0];
    if (big && total() < n) { big.counters = Object.assign({}, big.counters, { '+1/+1': ((big.counters || {})['+1/+1'] || 0) + (n - total()) }); g.dirty(); }
    if (total() >= n) main(() => { c.tapped = false; mana(); const info = g.activatable(c, x.rec); if (info) { g.activate(c, x.rec, info); settle(t, g); } });
  }
  if (t.over || g.eliminated) return;
  // an opponent who can't discard (again at the end: a card that was a land face here may be a creature by then)
  const cantDiscard = () => { const k = find(); if (want(/\bfor each opponent who can'?t\b/i) && k && k.zone === 'battlefield' && g.isCreature(k) && foe()) { const p = foe(); emptyHand(p.game); realCombat(t, g, [k], p); } };
  cantDiscard();
  if (t.over || g.eliminated) return;
  // "At the beginning of your upkeep, sacrifice this … unless you discard a card" (Solitary Confinement): an upkeep with
  // no card in hand, so it can't be kept
  c = find();
  if (want(/^at the beginning of your upkeep, sacrifice [^.]*\bunless you discard\b/i) && c && c.zone === 'battlefield') {
    emptyHand(g); const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was;
  }
  // "…sacrifice The Gitrog Monster unless you sacrifice a land": an upkeep with nothing of that type to give up (they go back
  // to the library), so the card itself is sacrificed
  c = find();
  if ((x = want(/^at the beginning of your upkeep, sacrifice [^.]*\bunless you sacrifice an? (land|creature|artifact|enchantment)\b/i)) && c && c.zone === 'battlefield') {
    const ty = /\bunless you sacrifice an? (\w+)/i.exec(x.text)[1].toLowerCase();
    for (const o of g.bf.filter(o => o !== c && (ty === 'land' ? o.def.isLand : ty === 'creature' ? g.isCreature(o) : o.def.types.has(ty)))) { g._remove(o); o.zone = 'library'; o.attachedTo = null; g.you.library.push(o); }
    g.dirty(); const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "At the beginning of your upkeep, sacrifice a creature. If you can't, sacrifice this artifact." (Eldrazi Monument): an upkeep
  // with none of that kind of yours left, so it can't be paid
  c = find();
  if ((x = want(/^at the beginning of your upkeep, sacrifice an? ([a-z]+)\. if you can'?t, sacrifice this\b/i)) && c && c.zone === 'battlefield') {
    const kind = /sacrifice an? ([a-z]+)\./i.exec(x.text)[1].toLowerCase();
    for (const o of g.bf.slice()) if (o !== c && (kind === 'creature' ? g.isCreature(o) : o.def.types.has(kind))) g.move(o, 'exile');
    settle(t, g);
    const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "Each player sacrifices a creature or planeswalker … Each player who can't discards a card" (Plaguecrafter): an opponent
  // with none of those (they go back to the library) and a card in hand, then the card enters again
  c = find();
  if ((x = want(/\beach (?:player|opponent) who can'?t\b/i)) && c && foe() && d.isPermanent && (x.rec.a.trigger || {}).event === 'etb') {
    const sac = flatEffects({ abilities: [x.rec.a] }).find(e => e.op === 'sacrifice_forced' && e.target && e.target.object && (e.target.object.types || []).length);
    const h = foe().game;
    if (sac) {
      const tys = sac.target.object.types;
      for (const o of h.bf.filter(o => tys.some(ty => ty === 'creature' ? h.isCreature(o) : o.def.types.has(ty)))) { h._remove(o); o.zone = 'library'; o.attachedTo = null; h.you.library.push(o); }
      if (!h.you.hand.length && h.you.library.length) h.move(h.you.library.find(o => !tys.some(ty => o.def.types.has(ty))) || h.you.library[0], 'hand');
      h.dirty();
      if (c.zone === 'battlefield') g.move(c, 'exile');
      g.move(c, 'battlefield'); c.sick = false; settle(t, g);
    }
  }
  if (t.over || g.eliminated) return;
  // "Draw seven cards. Then if your library has no cards in it, you win the game" (Jace, Wielder of Mysteries): the library cut
  // down to what the ability draws (moved to exile), then the ability again
  c = find();
  const libEmpty = c && c.zone === 'battlefield' && cov ? (c.def.loyaltyAbilities || []).concat(c.def.activated || []).find(r => /\bif your library has no cards in it\b/i.test(String(r.a.text || ''))) : null;
  if (libEmpty) {
    const lrec = libEmpty;
    const dm = /\bdraw (\w+) cards?\b/i.exec(String(lrec.a.text)), k = dm ? (F().WORD_NUM[dm[1].toLowerCase()] || +dm[1] || 0) : 0;
    if (lrec) {
      while (g.you.library.length > k) { const o = g.you.library.pop(); o.zone = 'exile'; g.you.exile.push(o); }
      g.dirty();
      main(() => {
        if (lrec.loyalty != null) { c.counters = Object.assign({}, c.counters, { loyalty: 10 }); c.used = {}; if (g.loyaltyOptions(c).includes(lrec)) { g.activateLoyalty(c, lrec); settle(t, g); } }
        else { mana(); c.tapped = false; const info = g.activatable(c, lrec); tried('activated', lrec, info); if (info) { g.activate(c, lrec, info); settle(t, g); } }
      });
    }
    if (t.over || g.eliminated) return;
  }
  // (a permanent card that left in an earlier step, e.g. by its own sacrifice ability, is put back for these tables)
  const backOnBf = () => { const k = find(); if (k && d.isPermanent && !d.isAura && k.zone !== 'battlefield' && k.zone !== 'command' && k.zone !== 'stack') { g.move(k, 'battlefield'); k.sick = false; settle(t, g); } return find(); };
  // The tables below make the event the card's text names happen at this table, so whether a part is seen does not depend on
  // which sparring decks were drawn as opponents (the first three seated house decks by name: seating a new deck changes them).
  // "At the beginning of [your|each] end step, … for each creature that died this turn" (Mahadi) / "… the number of creatures that
  // were exiled under your opponents' control this turn" (Vren): an opponent's creature destroyed (Vren's own replacement exiles
  // it), then an end step of this player
  c = want(/^at the beginning of (?:your|each) end step\b[^]*\b(?:died|were exiled under your opponents'? control) this turn\b/i) ? backOnBf() : find();
  if (want(/^at the beginning of (?:your|each) end step\b[^]*\b(?:died|were exiled under your opponents'? control) this turn\b/i) && c && c.zone === 'battlefield' && foe()) {
    const h = foe().game;
    let v = h.bf.find(o => h.isCreature(o) && !o.isCommander);
    if (!v) { const o = h.you.library.find(y => y.def.isCreature && !y.def.isLegendary); if (o) { h.move(o, 'battlefield'); settle(t, g); v = o.zone === 'battlefield' ? o : null; } }
    if (v) { if (!h.destroy(v)) h.sacrifice(v); settle(t, g); }
    const was = t.active; t.active = g; g.emit('end_step'); settle(t, g); t.active = was;
    if (t.over || g.eliminated) return;
  }
  // "Whenever an opponent casts a spell, if no mana was spent to cast it, counter that spell" (Boromir): an opponent casts a
  // spell of its library without paying its mana cost
  c = want(/\bwhenever an opponent casts a spell, if no mana was spent to cast it\b/i) ? backOnBf() : find();
  if (want(/\bwhenever an opponent casts a spell, if no mana was spent to cast it\b/i) && c && c.zone === 'battlefield' && foe()) {
    const h = foe().game, o = h.you.library.find(y => !y.def.isLand && (y.def.mv || 0) > 0 && !y.def.isAura && (y.def.isCreature || y.def.types.has('artifact')));
    if (o) {
      h.move(o, 'hand'); const was = t.active, ph = h.phase; t.active = h; h.phase = 'main1';
      try { const info = h.castable(o, 'free'); if (info) { h.cast(o, info); settle(t, h); } } finally { t.active = was; h.phase = ph; }
      if (t.over || g.eliminated) return;
    }
  }
  // "At the beginning of your upkeep, you may move any number of +1/+1 counters from this creature onto other creatures"
  // (Forgotten Ancient): counters on it, another creature of this player's, then an upkeep
  c = want(/^at the beginning of your upkeep, you may move any number of \+1\/\+1 counters from this creature\b/i) ? backOnBf() : find();
  if (want(/^at the beginning of your upkeep, you may move any number of \+1\/\+1 counters from this creature\b/i) && c && c.zone === 'battlefield') {
    g.addCounter(c, '+1/+1', 3);
    if (!g.bf.some(o => o !== c && g.isCreature(o))) { const o = g.you.library.find(y => y.def.isCreature && !y.def.isLegendary); if (o) { g.move(o, 'battlefield'); settle(t, g); } }
    // (the player chooses to move one counter onto another creature: a choice the person can make)
    const p0 = g.pilot, np = Object.create(p0); np.chooseMoveCounters = (gg, src, kind, have, cands) => [[cands[0], 1]]; g.pilot = np;
    const was = t.active; t.active = g;
    try { g.emit('upkeep'); settle(t, g); } finally { t.active = was; g.pilot = p0; }
    if (t.over || g.eliminated) return;
  }
  // An Aura on an opponent (Tenuous Truce): "at the beginning of enchanted opponent's end step" (that player's end step) and
  // "when you attack enchanted opponent" (this player attacks them)
  c = find();
  if (c && c.zone === 'battlefield' && c.enchantsPlayer && c.enchantsPlayer !== g) {
    const ep = c.enchantsPlayer, p = g.opps.find(q => q.game === ep);
    if (want(/^at the beginning of enchanted (?:opponent|player)'?s end step\b/i)) { const was = t.active; t.active = ep; ep.emit('end_step'); settle(t, g); t.active = was; }
    if (t.over || g.eliminated) return;
    if (want(/\bwhen(?:ever)? you attack enchanted (?:opponent|player)\b/i) && p && !p.dead) {
      let a = g.bf.find(o => g.isCreature(o) && canAttack(g, Object.assign(Object.create(Object.getPrototypeOf(o)), o, { sick: false, tapped: false })));
      if (!a) { const o = g.you.library.find(y => y.def.isCreature && !y.def.isLegendary && !y.def.keywords.has('defender')); if (o) { g.move(o, 'battlefield'); settle(t, g); a = o.zone === 'battlefield' ? o : null; } }
      if (a && c.zone === 'battlefield' && c.enchantsPlayer === ep) realCombat(t, g, [a], p);
    }
    if (t.over || g.eliminated) return;
  }
  // an opponent's graveyard of eight
  c = find();
  if ((x = want(/\ban opponent has (\w+) or more cards in their graveyard\b/i)) && c && c.zone === 'battlefield' && foe()) {
    const h = foe().game, n = F().WORD_NUM[/\ban opponent has (\w+) or more/i.exec(x.text)[1].toLowerCase()] || 8;
    while (h.you.graveyard.length < n && h.you.library.length) h.move(h.you.library[0], 'graveyard');
    h.flush(); g.dirty(); g.chars(c); settle(t, g);
  }
  if (t.over || g.eliminated) return;
  // three creatures die this turn, then an end step
  c = find();
  // (also "… for each creature that died this turn" at your end step, Mahadi, Emporium Master: three die, then the end step)
  if ((x = want(/\bif (\w+) or more creatures died this turn\b|\bfor each creature that died this turn\b/i)) && c && c.zone === 'battlefield') {
    const n = (F().WORD_NUM[((/\bif (\w+) or more/i.exec(x.text) || [])[1] || '').toLowerCase()]) || 3;
    if (/\bbecomes prepared\b/i.test(x.text)) unprep(c);   // "… this creature becomes prepared" (Emeritus of Woe enters prepared): its spell cast first
    for (let k = 0; k < n; k++) { const h = [g].concat(g.livingOpps().map(p => p.game)).find(s => s.you.library.some(o => o.def.isCreature && !o.def.isLegendary)); if (!h) break; const o = h.you.library.find(y => y.def.isCreature && !y.def.isLegendary); h.move(o, 'battlefield'); settle(t, h); if (o.zone === 'battlefield') { h.destroy(o) || h.sacrifice(o); settle(t, h); } }
    const was = t.active; t.active = g; g.emit('end_step'); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "Whenever you attack, put X +1/+1 counters on target attacking creature, where X is the number of permanents you've sacrificed
  // this turn. If X is three or more, …" (Obsessive Pursuit): that many of this player's permanents really sacrificed (tokens of
  // the kind counted, made for it), then a real attack with a creature, unblocked
  c = find();
  if ((x = want(/\bwhere x is the number of (permanents|creatures|artifacts) you'?ve sacrificed this turn\b[^]*?\bif x is (\w+) or more\b/i)) && c && c.zone === 'battlefield' && foe()) {
    const m = /\bwhere x is the number of (permanents|creatures|artifacts) you'?ve sacrificed this turn\b[^]*?\bif x is (\w+) or more\b/i.exec(x.text);
    const n = F().WORD_NUM[m[2].toLowerCase()] || +m[2] || 3;
    const tok = () => { const o = g.newObj(sim.cards.tokenDef(m[1].toLowerCase() === 'artifacts' ? { name: 'Clue', types: 'Artifact — Clue' } : { name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; g.dirty(); return o; };
    main(() => { for (let k = 0; k < n; k++) { g.sacrifice(tok()); settle(t, g); } });
    if (t.over || g.eliminated) return;
    const att = g.bf.find(o => o !== c && g.isCreature(o) && !o.tapped && canAttack(g, Object.assign(Object.create(Object.getPrototypeOf(o)), o, { sick: false })))
      || (m[1].toLowerCase() === 'artifacts' ? null : tok());
    if (att) realCombat(t, g, [att], foe());
  }
  if (t.over || g.eliminated) return;
  // "Whenever another creature dies, … If this is the fourth time this ability has resolved this turn, …" (Sephiroth, Fabled
  // SOLDIER): that many other creatures really die this turn (an opponent's and this player's in turn), each death resolving it
  c = find();
  if ((x = want(/\bif this is the (\w+) time this ability has resolved this turn\b/i)) && c && c.zone === 'battlefield' && /^whenever (?:another|a) creature dies\b/i.test(x.text)) {
    const ORD = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };
    const n = ORD[/\bthe (\w+) time\b/i.exec(x.text)[1].toLowerCase()] || 4;
    for (let k = 0; k < n && c.zone === 'battlefield'; k++) {
      const seats = [g].concat(g.livingOpps().map(p => p.game)), h = seats[(k + 1) % seats.length].you.library.some(o => o.def.isCreature && !o.def.isLegendary) ? seats[(k + 1) % seats.length] : seats.find(s => s.you.library.some(o => o.def.isCreature && !o.def.isLegendary));
      if (!h) break;
      const o = h.you.library.find(y => y.def.isCreature && !y.def.isLegendary); h.move(o, 'battlefield'); settle(t, h);
      if (o.zone === 'battlefield') { h.destroy(o) || h.sacrifice(o); settle(t, g); }
      if (t.over || g.eliminated) return;
      c = find() || c;
    }
  }
  if (t.over || g.eliminated) return;
  // "Whenever <this> attacks, you may sacrifice any number of other creatures. If you do, draw that many cards" (Sephiroth,
  // One-Winged Angel): the AI gives up only what costs nothing (pilot.chooseSacAny: creature tokens with power 1 or less), so
  // a 1/1 creature token of this player's is there, then the card attacks alone (no blocks)
  c = find();
  // (a back face's line, One-Winged Angel's: the card back on the battlefield and transformed first when the round left it dead
  // or untransformed, as in a deck where it is one of the 99 and an opponent killed it after it transformed)
  if ((x = want(/^whenever [^,]*\battacks\b[^]*\bsacrifice any number of (?:other )?creatures\b/i)) && x.face === 'b' && d.backDef && !(c && c.zone === 'battlefield' && c.frontDef)) {
    c = backOnBf();
    if (c && c.zone === 'battlefield' && !c.frontDef) { g.transform(c); settle(t, g); c = find(); }
  }
  if ((x = want(/^whenever [^,]*\battacks\b[^]*\bsacrifice any number of (?:other )?creatures\b/i)) && c && c.zone === 'battlefield' && g.isCreature(c) && foe() && x.face === (c.frontDef ? 'b' : 'f')) {
    g.createToken(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' })); settle(t, g);
    c.tapped = false; c.sick = false;
    if (canAttack(g, c)) realCombat(t, g, [c], foe());
  }
  if (t.over || g.eliminated) return;
  // "At the beginning of your upkeep, exile the top two cards of your library. … If you exiled a land card this way, …. If you
  // exiled a nonland card this way, …" (Bonehoard Dracosaur): a land card and a nonland card of this player's on top of the
  // library (moved there, nothing triggers), then this player's upkeep
  c = find();
  if ((x = want(/^at the beginning of your upkeep, exile the top (\w+) cards of your library\b[^]*\bif you exiled an? (?:non)?land card this way\b/i)) && c && c.zone === 'battlefield') {
    const lib = g.you.library, land = lib.find(o => o.def.isLand), non = lib.find(o => !o.def.isLand);
    for (const o of [non, land]) if (o) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
    const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "{2}{R}, {T}: Transform this land. Activate only if red sources you controlled dealt 4 or more noncombat damage this turn and
  // only as a sorcery." (Temple of Power, Ojer Axonil's back face): the card on the battlefield as that face (the creature face
  // really dies and its own trigger returns it transformed), a red creature token of this player's really deals that much
  // noncombat damage to an opponent (Game#damageOpp, Game#noteDealt counts it), then the ability in this player's main phase
  c = find();
  if ((x = want(/\bactivate only if red sources you controlled dealt (\w+) or more noncombat damage this turn\b/i)) && c && c.zone === 'battlefield' && foe() && (d.backDef && (d.backDef.activated || []).includes(x.rec))) {
    const n = F().WORD_NUM[/\bdealt (\w+) or more\b/i.exec(x.text)[1].toLowerCase()] || 4;
    if (!c.frontDef) { if (!g.destroy(c)) g.sacrifice(c); settle(t, g); c = find(); }
    if (c && c.zone === 'battlefield' && c.frontDef && !t.over && !g.eliminated) main(() => {
      const red = g.createToken(sim.cards.tokenDef({ name: 'Elemental', types: 'Creature — Elemental', pt: '1/1', colors: ['R'] })); settle(t, g);
      const src = [].concat(red || []).find(o => o && o.zone === 'battlefield') || g.bf.find(o => (o.def.colors || []).includes('R'));
      if (src) { g.damageOpp(foe(), n, { src, damage: true, combat: false }); settle(t, g); }
      if (t.over || g.eliminated) return;
      c.tapped = false; mana(); const info = g.activatable(c, x.rec); tried('activated', x.rec, info); if (info) { g.activate(c, x.rec, info); settle(t, g); }
    });
  }
  if (t.over || g.eliminated) return;
  // "When this creature dies, if it had a revival counter on it, return it to the battlefield with one fewer revival counter on
  // it at the beginning of the next end step" (Nine-Lives Familiar): it is on the battlefield with two counters of that kind,
  // really destroyed, then an end step of this player's
  c = want(/^when (?:this creature|~) dies, if it had an? ([a-z+\/0-9-]+) counters? on it\b/i) ? backOnBf() : find();
  if ((x = want(/^when (?:this creature|~) dies, if it had an? ([a-z+\/0-9-]+) counters? on it\b/i)) && c && c.zone === 'battlefield') {
    const kind = /\bif it had an? ([a-z+\/0-9-]+) counters? on it\b/i.exec(x.text)[1].toLowerCase();
    if (!((c.counters || {})[kind] > 0)) { g.addCounter(c, kind, 2); settle(t, g); }
    if (c.zone === 'battlefield') { if (!g.destroy(c)) g.sacrifice(c); settle(t, g); }
    if (t.over || g.eliminated) return;
    // (the end step as Game runs it: its triggers, then the delayed actions waiting for it, Game#runAt)
    const was = t.active; t.active = g; g.emit('end_step'); settle(t, g); g.runAt(g.endStep); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "{2}{B}, Sacrifice X artifacts: Return target creature card with power X or less from your graveyard to the battlefield"
  // (Ruthless Technomancer): two tokens of that kind (Treasures for artifacts) on this player's side and a creature card of
  // power 2 or less of the deck's in the graveyard, then the ability activated with mana in the pool (Game#activatable sac_x)
  c = find();
  if ((x = want(/^[^:]*\bsacrifice x ([a-z]+?)s\b[^:]*:[^]*\bcreature card with power x or less from your graveyard\b/i)) && c && c.zone === 'battlefield' && (c.def.activated || []).includes(x.rec)) {
    const kind = /\bsacrifice x ([a-z]+?)s\b/i.exec(x.text)[1].toLowerCase();
    const tok = kind === 'artifact' ? { name: 'Treasure', types: 'Artifact — Treasure' } : kind === 'creature' ? { name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' } : { name: kind[0].toUpperCase() + kind.slice(1), types: 'Artifact — ' + kind[0].toUpperCase() + kind.slice(1) };
    for (let k = 0; k < 2; k++) g.createToken(sim.cards.tokenDef(tok));
    if (!g.you.graveyard.some(o => o.def.isCreature && (o.def.basePower || 0) <= 2)) { const o = g.you.library.concat(g.you.hand).find(q => q.def.isCreature && (q.def.basePower || 0) <= 2 && q !== c); if (o) { g._remove(o); o.zone = 'graveyard'; g.you.graveyard.push(o); g.dirty(); } }
    settle(t, g);
    main(() => { c.tapped = false; mana(); const info = g.activatable(c, x.rec); tried('activated', x.rec, info); if (info) { g.activate(c, x.rec, info); settle(t, g); } });
  }
  if (t.over || g.eliminated) return;
  // "At the beginning of your upkeep, if you have four or more creature cards in your graveyard, …" (Oversold Cemetery) /
  // "At the beginning of your upkeep, surveil 1. Then if there are three or more creature cards in your graveyard, this creature
  // becomes prepared" (Grave Researcher): that many such cards of this player's moved from the library to the graveyard
  // (placed, nothing triggers), the creature unprepared when it is prepared, then that step of this player's turn
  c = find();
  if ((x = want(/^at the beginning of your (upkeep|end step)\b[^]*\bif (?:you have|there are) (\w+) or more ((?:[a-z]+ )*?)cards in your graveyard\b/i)) && c && c.zone === 'battlefield') {
    const m = /^at the beginning of your (upkeep|end step)\b[^]*\bif (?:you have|there are) (\w+) or more ((?:[a-z]+ )*?)cards in your graveyard\b/i.exec(x.text);
    const n = F().WORD_NUM[m[2].toLowerCase()] || +m[2] || 0, ws = m[3].trim().toLowerCase().split(/\s+/).filter(Boolean);
    const fits = o => ws.every(w => o.def.types.has(w) || (o.def.subLc || []).includes(w));
    for (let k = g.you.graveyard.filter(fits).length; k < n; k++) { const o = g.you.library.find(q => fits(q) && q !== c); if (!o) break; g._remove(o); o.zone = 'graveyard'; g.you.graveyard.push(o); }
    g.dirty();
    if (/\bbecomes prepared\b/i.test(x.text)) unprep(c);
    const was = t.active; t.active = g; g.emit(m[1].toLowerCase() === 'upkeep' ? 'upkeep' : 'end_step'); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "{3}, {T}: Target creature becomes prepared" (Skycoach Waypoint): a creature of this player's with a prepare spell, not
  // prepared (its spell cast first when it is), is on the battlefield, chosen as the target, and the ability activated
  c = find();
  if ((x = want(/\btarget creature becomes prepared\b/i)) && c && c.zone === 'battlefield' && (d.activated || []).includes(x.rec)) {
    let p = g.bf.find(o => o !== c && o.def.prepDef && g.isCreature(o) && !o.prepared) || g.bf.find(o => o !== c && o.def.prepDef && g.isCreature(o));
    if (!p) { const o = g.you.library.concat(g.you.hand, g.you.graveyard).find(q => q.def.prepDef && q.def.isCreature); if (o) { g.move(o, 'battlefield'); settle(t, g); p = o.zone === 'battlefield' ? o : null; } }
    if (p) {
      unprep(p);
      const p0 = g.pilot, np = Object.create(p0);
      np.chooseCreatures = function (gg, cs) { return cs.includes(p) ? [p] : p0.chooseCreatures.apply(this, arguments); };
      np.chooseTargets = function (gg, cs) { return cs.includes(p) ? [p] : p0.chooseTargets.apply(this, arguments); };
      g.pilot = np;
      try { main(() => { c.tapped = false; mana(); const info = g.activatable(c, x.rec); tried('activated', x.rec, info); if (info) { g.activate(c, x.rec, info); settle(t, g); } }); } finally { g.pilot = p0; }
    }
  }
  if (t.over || g.eliminated) return;
  // An Equipment's trigger about "equipped creature" (Blade of the Bloodchief: "Whenever a creature dies, put a +1/+1 counter
  // on equipped creature. If equipped creature is a Vampire, put two … instead"): the Equipment really equipped (its equip
  // ability, paid) to a creature of yours, then the trigger's event made to happen — once on a creature that is not of the
  // type the text names and once on one that is (a creature card of this deck, else a plain 2/2 creature made for the scenario).
  c = find();
  if (c && c.zone === 'battlefield' && c.def.subLc.includes('equipment') && (x = recs().find(y => y.face === 'f' && y.rec.a.trigger && /\bequipped creature\b/i.test(y.text)))) {
    const ev = (x.rec.a.trigger || {}).event, sm = /\bif equipped creature is an? ([a-z]+)\b/i.exec(x.text), ty = sm && sm[1].toLowerCase();
    const eq = (c.def.activated || []).find(r => /^equip\b/i.test(String(r.a.text || '')));
    const typed = o => F().hasSub(g, o, ty) || o.def.subLc.includes(ty);
    for (const ok of ty ? [o => !typed(o), typed] : [() => true]) {
      if (t.over || g.eliminated || c.zone !== 'battlefield' || !eq) break;
      let host = g.bf.find(o => o !== c && g.isCreature(o) && !o.isCommander && ok(o));
      if (!host) { const from = g.you.library.concat(g.you.hand, g.you.graveyard).find(o => o.def.isCreature && !o.def.isLegendary && ok(o)); if (from) { g._remove(from); from.zone = 'battlefield'; g.you.battlefield.push(from); from.sick = false; from.tapped = false; from.enteredTurn = 0; g.dirty(); host = from; } }
      if (!host && ty && ok === typed) { const K = ty[0].toUpperCase() + ty.slice(1); host = g.newObj(Object.assign(Object.create(sim.cards.tokenDef({ name: 'Scenario ' + K, types: 'Creature — ' + K, pt: '2/2' })), { isToken: false }), 'gone'); g.you.battlefield.push(host); host.zone = 'battlefield'; host.sick = false; g.dirty(); }
      if (!host && ty) { host = g.newObj(Object.assign(Object.create(sim.cards.tokenDef({ name: 'Scenario Beast', types: 'Creature — Beast', pt: '2/2' })), { isToken: false }), 'gone'); g.you.battlefield.push(host); host.zone = 'battlefield'; host.sick = false; g.dirty(); }
      if (!host) break;
      const p0 = g.pilot, np = Object.create(p0);
      np.chooseOwnTargets = (gg, cs, max, info) => cs.includes(host) ? [host] : p0.chooseOwnTargets.call(p0, gg, cs, max, info);
      np.chooseCreatures = (gg, cs, n, why, cx) => cs.includes(host) ? [host] : p0.chooseCreatures.call(p0, gg, cs, n, why, cx);
      g.pilot = np;
      try { main(() => { mana(); const info = g.activatable(c, eq); tried('activated', eq, info); if (info) { g.activate(c, eq, info); settle(t, g); } }); } finally { g.pilot = p0; }
      if (c.attachedTo !== host) continue;
      if (ev === 'dies') {
        const h = foe() && foe().game; let v = h && h.bf.find(o => h.isCreature(o) && !o.isCommander);
        if (h && !v) { v = h.newObj(sim.cards.tokenDef({ name: 'Scenario Beast', types: 'Creature — Beast', pt: '2/2' }), 'gone'); v.isToken = true; h.you.battlefield.push(v); v.zone = 'battlefield'; v.sick = false; h.dirty(); }
        if (v) { h.destroy(v) || h.sacrifice(v); h.flush(); settle(t, g); }
      } else if (PHASE_EVENTS.has(ev)) { const was = t.active; t.active = g; try { g.emit(mainEv(x.rec, c.def, ev)); settle(t, g); } finally { t.active = was; } }
    }
  }
  if (t.over || g.eliminated) return;
  // A phase trigger that puts a counter on its own permanent, "then if there are three or more bloodline counters on it, …"
  // (Edgar Markov's Coffin): that step of your turn again, until the counters it put there reach the number (the face it is
  // on now: a back face's trigger once the card has transformed).
  c = find();
  // (a back face's trigger while the card is on its front: it really dies first, when its own text returns it transformed)
  if (c && c.zone === 'battlefield' && !c.frontDef && d.backDef && recs().some(y => y.face === 'b' && /\bif there are \w+ or more [a-z0-9+\/-]+ counters on (?:it|this [a-z]+|~)\b/i.test(y.text))
      && /\bwhen [^.]* dies, return it to the battlefield transformed\b/i.test(d.text || '')) { g.destroy(c) || g.sacrifice(c); settle(t, g); c = find(); }
  for (const y of recs()) {
    if (t.over || g.eliminated || !c || c.zone !== 'battlefield') break;
    const ev = (y.rec.a.trigger || {}).event, cm = /\bif there are (\w+) or more ([a-z0-9+\/-]+) counters on (?:it|this [a-z]+|~)\b/i.exec(y.text);
    if (!cm || !PHASE_EVENTS.has(ev) || (y.face === 'b') !== !!c.frontDef) continue;
    const n = F().WORD_NUM[cm[1].toLowerCase()] || +cm[1], kind = cm[2].toLowerCase();
    if (!(n > 0)) continue;
    const start = c.def;
    for (let k = 0; k < n + 1 && !t.over && !g.eliminated && c.zone === 'battlefield' && c.def === start; k++) {
      const was = t.active; t.active = g;
      try { g.emit(ev); settle(t, g); } finally { t.active = was; }
      if (((c.counters || {})[kind] || 0) === 0 && k > 0) break;
    }
    c = find();
  }
  if (t.over || g.eliminated) return;
  // A combat trigger that puts a counter on its own creature, "… If there are four or more chorus counters on Malcolm, you may
  // cast the discarded card without paying its mana cost" (Malcolm, Alluring Scoundrel): one counter short of the number on it
  // (placed), the card discarded a nonland one when the hand has one, then it attacks unblocked
  c = find();
  for (const y of recs()) {
    if (t.over || g.eliminated || !c || c.zone !== 'battlefield' || !g.isCreature(c)) break;
    const ev = (y.rec.a.trigger || {}).event, nm = String(c.def.name).split(' // ')[0].split(',')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cm = new RegExp('\\bif there are (\\w+) or more ([a-z0-9+\\/-]+) counters on (?:it|this [a-z]+|~|' + nm + ')\\b', 'i').exec(y.text);
    if (!cm || !COMBAT_EVENTS.has(ev) || y.face !== 'f' || OPP_ATTACKS.test(y.text)) continue;
    const n = F().WORD_NUM[cm[1].toLowerCase()] || +cm[1], kind = cm[2].toLowerCase(), opp = foe();
    if (!(n > 1) || !opp) continue;
    c.counters = Object.assign({}, c.counters, { [kind]: Math.max((c.counters || {})[kind] || 0, n - 1) }); g.dirty();
    const p0 = g.pilot.chooseDiscard;
    if (/\bdiscard(?:ed)? (?:a )?card\b/i.test(y.text)) g.pilot.chooseDiscard = function (gg, k, except, opts) { const nl = gg === g ? gg.you.hand.filter(o => !o.def.isLand && o !== except) : []; return nl.length >= k ? nl.slice(-k) : p0.call(this, gg, k, except, opts); };
    try { realCombat(t, g, [c], opp); } finally { g.pilot.chooseDiscard = p0; }
    c = find();
  }
  // "At the beginning of your upkeep, if you control ten or more Treasures, you win the game" (Revel in Riches): that many
  // Treasures on this player's side (placed, nothing triggers), then this player's upkeep. The same for a card type ("Treasure
  // Hunter — … if you control thirty or more artifacts", Knuckles the Echidna: Treasures are artifacts), after an ability word.
  c = find();
  const UPK = /^(?:[^—.]{1,40} — )?at the beginning of your upkeep, if you control (\w+) or more ([a-z]+?)s, /i;
  if ((x = want(UPK)) && c && c.zone === 'battlefield') {
    const m = UPK.exec(x.text), n = Object.assign({ thirty: 30, forty: 40 }, F().WORD_NUM)[m[1].toLowerCase()] || +m[1] || 0;
    const S = m[2][0].toUpperCase() + m[2].slice(1).toLowerCase(), isTok = /^(?:treasure|food|clue|blood|gold)$/i.test(S), isArt = /^artifact$/i.test(S);
    if (n && n <= 30 && (isTok || isArt)) {
      const T = isTok ? S : 'Treasure', has = o => (isArt ? o.def.types.has('artifact') : F().hasSub(g, o, S.toLowerCase()));
      for (let k = g.bf.filter(has).length; k < n; k++) { const o = g.newObj(sim.cards.tokenDef({ name: T, types: 'Artifact — ' + T }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; }
      g.dirty(); const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was;
    }
  }
  if (t.over || g.eliminated) return;
  // "Whenever an opponent draws a card, that player may pay {2}. If the player doesn't, …" (Smothering Tithe): an opponent
  // with no mana (lands tapped, nothing floating) draws a card
  c = find();
  if (want(/^whenever an opponent draws a card, that player may pay \{/i) && c && c.zone === 'battlefield' && foe()) {
    const h = foe().game; h.you.pool = []; for (const o of h.bf) if (h.isLandObj(o) || (o.def.manaAbilities || []).length) o.tapped = true; h.dirty();
    h.draw(1); settle(t, g);
  }
  if (t.over || g.eliminated) return;
  // "Whenever an enchantment you control enters, … If that enchantment is an Aura, you may attach it to the token" (Ajani's
  // Chosen): an Aura of the deck's really cast by this player (put in hand, mana in the pool) onto a creature of theirs
  c = find();
  if (want(/^whenever an(?:other)? enchantment you control enters\b[^]*\bif that enchantment is an aura\b/i) && c && c.zone === 'battlefield') {
    const o = g.you.library.concat(g.you.graveyard, g.you.hand).find(y => y.def.isAura && /^enchant creature\b/im.test(y.def.text || ''));
    if (o) {
      if (!g.bf.some(y => g.isCreature(y))) { g.createToken(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' })); settle(t, g); }
      if (o.zone !== 'hand') { g._remove(o); o.zone = 'hand'; g.you.hand.push(o); g.dirty(); }
      main(() => { mana(); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(t, g); } });
    }
  }
  if (t.over || g.eliminated) return;
  // "At the beginning of your upkeep, if you control three or more creature tokens, you may transform this creature" (Poppet
  // Stitcher): 2/2 creature tokens of this player's until there are that many, then this player's upkeep
  c = find();
  if ((x = want(/^at the beginning of your upkeep, if you control (\w+) or more creature tokens\b/i)) && c && c.zone === 'battlefield') {
    const n = F().WORD_NUM[/ (\w+) or more creature tokens/i.exec(x.text)[1].toLowerCase()] || 0;
    if (n && n <= 20) {
      for (let k = g.bf.filter(o => o.isToken && g.isCreature(o)).length; k < n; k++) if (!g.createToken(sim.cards.tokenDef({ name: 'Zombie', types: 'Creature — Zombie', pt: '2/2' }))) break;
      settle(t, g); const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was;
    }
  }
  // "At the beginning of your end step, you may sacrifice …. If you do, each opponent may sacrifice a permanent … that shares a
  // card type with it" (Braids, Arisen Nightmare), when that part has not run (the spare tokens stocked earlier were used up or
  // went to one opponent only): a spare creature token for this player and for each opponent, then this player's end step
  c = find();
  if ((x = want(/\beach opponent may sacrifice a permanent\b/i)) && /^at the beginning of your end step\b/i.test(x.text) && c && c.zone === 'battlefield') {
    for (const h of [g].concat(g.livingOpps().map(p => p.game))) { const o = h.newObj(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }), 'gone'); o.isToken = true; h.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; h.dirty(); }
    const was = t.active; t.active = g; g.phase = 'end'; g.emit('end_step'); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "Whenever this creature … becomes the target of a spell" (Goldspan Dragon): an opponent casts, for real, a spell of theirs
  // that targets a creature, aimed at this one
  c = find();
  if (want(/\bbecomes the target of a spell\b/i) && c && c.zone === 'battlefield' && g.isCreature(c) && foe()) {
    const h = foe().game;
    const sp = ['hand', 'library', 'graveyard'].flatMap(z => h.you[z]).find(o => (o.def.types.has('instant') || o.def.types.has('sorcery')) && /\b(?:destroy|exile|return) target (?:nonland permanent|permanent|creature|artifact or creature|nonland permanent or creature)\b/i.test(o.def.text || '') && !SPELL_TARGET.test(o.def.text || ''));
    if (sp) {
      if (sp.zone !== 'hand') { h._remove(sp); sp.zone = 'hand'; h.you.hand.push(sp); }
      const pool0 = h.you.pool; h.you.pool = (h.you.pool || []).concat(new Array(12).fill('WUBRGC'));
      const info = h.castable(sp, 'hand') || h.castable(sp, 'free');
      const ce0 = h.pilot.chooseEnemyTargets;
      h.pilot.chooseEnemyTargets = function (gg, cands, n, op, legal) { return cands.includes(c) ? [c] : ce0.call(this, gg, cands, n, op, legal); };
      const act = t.active; t.active = h;
      try { if (info) { h.cast(sp, info); settle(t, h); } } finally { h.pilot.chooseEnemyTargets = ce0; h.you.pool = pool0 || []; t.active = act; h.dirty(); }
    }
  }
  if (t.over || g.eliminated) return;
  // A trigger whose condition is life lost this turn ("When this creature enters, if an opponent lost life this turn",
  // "At the beginning of your end step, if a player lost 4 or more life this turn"): an opponent really loses that much
  // life, then the trigger's event happens for real (its step of your turn; for "when this … enters", it leaves the
  // battlefield and is put onto it again).
  c = find();
  if ((x = recs().find(y => y.rec.a.trigger && /\bif (?:an opponent|a player) lost (?:(\w+) or more )?life this turn\b/i.test(y.text))) && c && c.zone === 'battlefield' && foe()) {
    const m = /\bif (?:an opponent|a player) lost (?:(\w+) or more )?life this turn\b/i.exec(x.text), n = m[1] ? (F().WORD_NUM[m[1].toLowerCase()] || +m[1] || 1) : 1;
    const h = foe().game, tr = x.rec.a.trigger || {};
    if (h.you.life > n) { h.loseLife(n); settle(t, g); }
    if (PHASE_EVENTS.has(tr.event)) { const was = t.active; t.active = g; try { g.emit(mainEv(x.rec, c.def, tr.event)); settle(t, g); } finally { t.active = was; } }
    else if (tr.event === 'etb' && tr.subject && tr.subject.or_self) { g.move(c, 'hand'); g.move(c, 'battlefield'); settle(t, g); }
  }
  if (t.over || g.eliminated) return;
  // "At the beginning of each combat this turn": cast it in your main phase, then attack twice
  c = find();
  if ((x = want(/^at the beginning of each combat this turn\b|\nat the beginning of each combat this turn\b/im)) && c && c.zone !== 'battlefield' && !d.isPermanent) {
    const cr = g.bf.find(o => g.isCreature(o) && canAttack(g, Object.assign(Object.create(Object.getPrototypeOf(o)), o, { tapped: false })));
    if (cr && foe()) {
      g.move(c, 'hand'); mana();
      main(() => { const info = g.castable(c, 'hand'); if (info) { g.cast(c, info); settle(t, g); } });
      const p = foe(); realCombat(t, g, [cr], p);
      // the next combat this turn: the creature that attacked (tapped) untaps at its beginning and attacks again
      const pilot = g.pilot, np = Object.create(pilot); np.chooseAttackers = gg => (cr.zone === 'battlefield' && !cr.tapped ? (gg.attackPlan = new Map([[cr, p]]), [cr]) : []); np.chooseDefender = () => p; np.crew = null;
      for (const s of t.games) if (s !== g) s.dirty();
      g.pilot = np; const was = t.active; t.active = g;
      try { g.combatPhase(1); settle(t, g); } finally { g.pilot = pilot; t.active = was; }
    }
  }
  if (t.over || g.eliminated) return;
  // "If you control a commander as you cast this spell, you may choose both instead" (Jeska's Will): cast it with the
  // commander on the battlefield
  c = find();
  if (want(/\bif you control a commander as you cast this spell\b/i) && c && c.zone !== 'battlefield' && !d.isPermanent && g.commander) {
    if (g.commander.zone !== 'battlefield') { g.move(g.commander, 'battlefield'); settle(t, g); }
    if (g.commander.zone === 'battlefield') { g.move(c, 'hand'); mana(); main(() => { const info = g.castable(c, 'hand'); if (info) { g.cast(c, info); settle(t, g); } }); }
  }
  if (t.over || g.eliminated) return;
  // "As long as this enchantment has seven or more quest counters on it, …" (Beastmaster Ascension): that many counters
  // on it (and a creature of yours for a creature-wide static), then the statics are read again
  c = find();
  if ((x = want(/^as long as this [a-z]+ has (\w+) or more ([a-z+\/0-9-]+) counters on it\b/i)) && c && c.zone === 'battlefield') {
    const m = /^as long as this [a-z]+ has (\w+) or more ([a-z+\/0-9-]+) counters on it\b/i.exec(x.text);
    const n = F().WORD_NUM[m[1].toLowerCase()] || +m[1], kind = m[2].toLowerCase(), have = (c.counters || {})[kind] || 0;
    if (n > have) g.addCounter(c, kind, n - have);
    if (/\bcreatures you control\b/i.test(x.text) && !g.bf.some(o => g.isCreature(o))) { const k = g.you.library.find(o => o.def.isCreature); if (k) { g.move(k, 'battlefield'); settle(t, g); } }
    g.dirty(); for (const o of g.bf) g.chars(o);
  }
  if (t.over || g.eliminated) return;
  // "At the beginning of your upkeep, if this enchantment has twenty or more growth counters on it, …" (Simic Ascendancy):
  // that many counters on it, then an upkeep (it may end the game: the last table here)
  c = find();
  if ((x = want(/^at the beginning of your upkeep, if this [a-z]+ has (\w+) or more ([a-z+\/0-9-]+) counters on it\b/i)) && c && c.zone === 'battlefield') {
    const m = /^at the beginning of your upkeep, if this [a-z]+ has (\w+) or more ([a-z+\/0-9-]+) counters on it\b/i.exec(x.text);
    const n = F().WORD_NUM[m[1].toLowerCase()] || +m[1], kind = m[2].toLowerCase(), have = (c.counters || {})[kind] || 0;
    if (n > have) g.addCounter(c, kind, n - have);
    const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "At the beginning of your upkeep, if you have exactly thirteen cards in your hand, …" (Triskaidekaphile): an upkeep
  // with exactly that many (it may end the game: the last table here)
  c = find();
  if ((x = want(/^at the beginning of your upkeep, if you have exactly (\w+) cards in your hand\b/i)) && c && c.zone === 'battlefield') {
    const n = F().WORD_NUM[/exactly (\w+) cards/i.exec(x.text)[1].toLowerCase()] || 13;
    while (g.you.hand.length > n) { const o = g.you.hand[g.you.hand.length - 1]; g.you.hand.pop(); o.zone = 'library'; g.you.library.push(o); }
    while (g.you.hand.length < n && g.you.library.length) { const o = g.you.library.shift(); o.zone = 'hand'; g.you.hand.push(o); }
    g.dirty();
    const was = t.active; t.active = g; g.emit('upkeep'); settle(t, g); t.active = was;
  }
  if (t.over || g.eliminated) return;
  // "This creature can't attack or block unless you have the city's blessing" (Wayward Swordtooth): the deck's table gives the
  // blessing at once (ten permanents). Quietly set up the other legal state — fewer than ten permanents, no blessing yet (the
  // way the landfall table sets its land count) — and let the engine read the static (and try a block with it).
  c = find();
  if (want(/\bunless you have the city'?s blessing\b/i) && c && c.zone === 'battlefield') {
    const spare = g.bf.filter(o => o !== c && !o.attachedTo && !(c.attachedTo === o));
    while (g.bf.length > 9 && spare.length) { const o = spare.pop(); g._remove(o); o.zone = 'library'; g.you.library.push(o); }
    if (g.bf.length < 10) { g.you.blessing = false; g.dirty(); g.chars(c); const p = foe(); if (p) { const a = p.game.bf.find(o => p.game.isCreature(o)); if (a) t.canBlock(g, c, p.game, a); } }
  }
  if (t.over || g.eliminated) return;
  // "Whenever one or more creatures attack, you may pay {1}{R}. If you do, …" (Roar of Resistance): an attack with this
  // player's lands untapped, so the payment can be made (earlier combats came after the mana was spent)
  c = find();
  if (want(/^whenever [^,]*\battacks?\b[^,]*, you may pay \{/i) && c && c.zone === 'battlefield' && foe()) {
    // a land of each colour the payment names (a basic land type from the library), placed quietly
    const pay = /you may pay ((?:\{[^}]+\})+)/i.exec(want(/^whenever [^,]*\battacks?\b[^,]*, you may pay \{/i).text);
    const BASIC = { W: 'plains', U: 'island', B: 'swamp', R: 'mountain', G: 'forest' };
    for (const col of new Set(((pay && pay[1]) || '').match(/[WUBRG]/g) || [])) {
      if (g.bf.some(o => o.def.isLand && F().hasSub(g, o, BASIC[col]))) continue;
      const l = g.you.library.find(o => o.def.isLand && (o.def.subLc || []).includes(BASIC[col]));
      if (l) { g._remove(l); l.zone = 'battlefield'; g.you.battlefield.push(l); l.sick = false; }
    }
    for (const o of g.bf) if (o.def.isLand) o.tapped = false;
    const cr = g.bf.filter(o => g.isCreature(o) && !o.pacified && !g.hasKw(o, 'defender') && !g.hasKw(o, 'cant_attack'));
    if (cr.length) { g.dirty(); realCombat(t, g, cr, foe()); }
  }
  if (t.over || g.eliminated) return;
  // "When this creature dies, create X … where X is the number of +1/+1 counters on this creature" (Chasm Skulker): it dies
  // with counters on it (placed quietly back on the battlefield if an earlier step already killed it)
  c = find();
  if ((x = want(/^when this creature dies, [^]*\bwhere x is the number of ([a-z+\/0-9-]+) counters on (?:this creature|it)\b/i)) && c && (c.zone === 'battlefield' || c.zone === 'graveyard')) {
    const kind = /where x is the number of ([a-z+\/0-9-]+) counters/i.exec(x.text)[1].toLowerCase();
    if (c.zone === 'graveyard') { g._remove(c); c.zone = 'battlefield'; g.you.battlefield.push(c); c.sick = false; g.dirty(); }
    g.addCounter(c, kind, 2); g.dirty();
    if (!g.destroy(c)) g.sacrifice(c);
    settle(t, g);
  }
  if (t.over || g.eliminated) return;
  // activation conditions of an ability of this card's face on the battlefield
  c = find();
  if (c && c.zone === 'battlefield') {
    const face = c.frontDef ? 'b' : 'f';
    for (const y0 of recs().filter(y => y.face === face && (face === 'b' ? (d.backDef.activated || []) : (d.activated || [])).includes(y.rec))) {
      const own = (c.def.activated || []).find(r => r.idx === y0.rec.idx && String(r.a.text) === String(y0.rec.a.text)); if (!own) continue;
      // (its printed line when the data cut the "Activate only if …" sentence off, as Game#activatable reads it)
      const full = String((c.def.faceText || '') + '\n' + (c.def.text || '')).split('\n').find(l => l.startsWith(y0.text.trim()) && /\bactivate only\b/i.test(l));
      const y = { face: y0.face, rec: own, text: full || y0.text };
      if (/\bactivate only if a player has one or fewer cards in hand\b/i.test(y.text) && foe()) emptyHand(foe().game);
      // "Activate only if a creature died this turn" (Barad-dur): an opponent's creature really destroyed first
      if (/\bactivate only if a creature died this turn\b/i.test(y.text) && foe()) {
        const h = foe().game;
        let v = h.bf.find(o => h.isCreature(o) && !o.isCommander);
        if (!v) { const o = h.you.library.find(q => q.def.isCreature && !q.def.isLegendary); if (o) { h.move(o, 'battlefield'); settle(t, g); v = o.zone === 'battlefield' ? o : null; } }
        if (v) { if (!h.destroy(v)) h.sacrifice(v); settle(t, g); }
        if (t.over || g.eliminated) return;
      }
      // "Activate only if you control five or more Vampires" (Bloodline Keeper): 1/1 creature tokens of that type until you do
      { const vm = /\bactivate only if you control (\w+) or more ([a-z]+?)s\b/i.exec(y.text);
        if (vm && !/^(?:land|artifact|enchantment|planeswalker|battle|permanent|card|token|other)$/.test(vm[2].toLowerCase())) {
          const n = F().WORD_NUM[vm[1].toLowerCase()] || +vm[1] || 0, sl = vm[2].toLowerCase(), sub = sl === 'creature' ? 'Soldier' : sl[0].toUpperCase() + sl.slice(1);
          const fits = o => g.isCreature(o) && (sl === 'creature' || F().hasSub(g, o, sl));
          for (let k = g.bf.filter(fits).length; k < n; k++) if (!g.createToken(sim.cards.tokenDef({ name: sub, types: 'Creature — ' + sub, pt: '1/1' }))) break;
          settle(t, g);
        } }
      // "Activate only if this creature's power is N or greater": +1/+1 counters on it until it is (as stockFor puts counters)
      { const pm = /\bactivate only if this creature'?s power is (\w+) or greater\b/i.exec(y.text);
        if (pm && g.isCreature(c)) { const n = F().WORD_NUM[pm[1].toLowerCase()] || +pm[1]; const k = n - g.chars(c).power; if (k > 0) { g.addCounter(c, '+1/+1', k); g.dirty(); } } }
      // "Activate only if you attacked with three or more creatures this turn" (Ojer Taq's land): a real attack with that many
      // of your creatures (tokens when the board has too few), no blocks
      { const am = /\bactivate only if you attacked with (\w+) or more creatures this turn\b/i.exec(y.text), p = foe();
        if (am && p) {
          const n = F().WORD_NUM[am[1].toLowerCase()] || +am[1] || 3;
          const ready = () => g.bf.filter(o => o !== c && g.isCreature(o) && !o.tapped && canAttack(g, Object.assign(Object.create(Object.getPrototypeOf(o)), o, { sick: false })));
          for (let k = ready().length; k < n; k++) { const o = g.newObj(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; g.dirty(); }
          const att = ready().slice(0, n); for (const o of att) o.sick = false;
          realCombat(t, g, att, p);
          if (t.over || g.eliminated) return;
        } }
      // "…only if there are at least three Zombie creature cards in your graveyard" (Tomb Tyrant): that many such cards of the
      // deck moved there (as stockFor moves cards between a player's own zones)
      { const gm = /\bonly if there are at least (\w+) ((?:[a-z]+ )*?)cards? in your graveyard\b/i.exec(y.text);
        if (gm) {
          const n = F().WORD_NUM[gm[1].toLowerCase()] || +gm[1] || 0, ws = gm[2].trim().toLowerCase().split(/\s+/).filter(Boolean);
          const fits = o => ws.every(w => o.def.types.has(w) || (o.def.subLc || []).includes(w));
          for (let k = g.you.graveyard.filter(fits).length; k < n; k++) { const o = g.you.library.concat(g.you.hand).find(x => fits(x) && x !== c); if (!o) break; g._remove(o); o.zone = 'graveyard'; g.you.graveyard.push(o); }
          g.dirty();
        } }
      const rm = /\bactivate only if red sources you controlled dealt (\w+) or more noncombat damage this turn\b/i.exec(y.text);
      if (rm) {
        const need = F().WORD_NUM[rm[1].toLowerCase()] || +rm[1] || 4, p = foe();
        const pilot = g.pilot, np = Object.create(pilot); np.chooseAnyTarget = () => ({ opp: p }); np.chooseEnemyTargets = (gg, cs, n, why, legal) => (legal ? legal() : cs).filter(o => o === p || o.game === p.game).slice(0, 1);
        g.pilot = np;
        try {
          for (let k = 0; k < 6 && p && !p.dead && !((g.redNcKey === t.turnId() ? g.redNc : 0) >= need); k++) {
            const burn = g.you.library.concat(g.you.graveyard).find(o => (o.def.colors || []).includes('R') && (o.def.types.has('instant') || o.def.types.has('sorcery')) && /\bdamage to any target\b|\bdamage to target (?:player|opponent)\b|\bdamage to each opponent\b/i.test(o.def.text || ''));
            if (!burn) break;
            g.move(burn, 'hand'); mana();
            main(() => { const info = g.castable(burn, 'hand'); if (info) { g.cast(burn, info); settle(t, g); } else g.move(burn, 'graveyard'); });
          }
        } finally { g.pilot = pilot; }
      }
      // "Create a token that's a copy of it … If the token is an Aura, …" (Yenna): an Aura of the deck's on one of your
      // creatures, and that Aura the one copied
      let aura = null;
      if (/\bif the token is an aura\b/i.test(y.text)) {
        const host = g.bf.find(o => g.isCreature(o));
        aura = host && (g.bf.find(o => o.def.isAura && o.attachedTo && !o.isToken) || (() => { const a = g.you.library.concat(g.you.hand, g.you.graveyard).find(o => o.def.isAura && /^enchant creature$/im.test(o.def.text || '') && !g.bf.some(b => b.def.name === o.def.name)); if (a) { g.move(a, 'battlefield', { attachTo: host }); if (!a.attachedTo) a.attachedTo = host; g.flush(); } return a && a.zone === 'battlefield' ? a : null; })());
      }
      const pilot0 = g.pilot;
      if (aura) { const np = Object.create(pilot0); np.chooseCreatures = function (gg, cs) { return cs.includes(aura) ? [aura] : pilot0.chooseCreatures.apply(this, arguments); }; g.pilot = np; }
      try { main(() => { c.tapped = false; mana(); const info = c.zone === 'battlefield' ? g.activatable(c, y.rec) : null; tried('activated', y.rec, info); if (info) { g.activate(c, y.rec, info); settle(t, g); } }); } finally { g.pilot = pilot0; }
      if (t.over || g.eliminated) return;
    }
  }
  // "Copy target activated or triggered ability you control from an enchantment source" (Weaver of Harmony): an
  // enchantment of the deck's with an activated ability (not a mana ability) activated, held on the stack, and then this
  // card's ability activated in response
  c = find();
  if ((x = want(/\bcopy target (?:activated or triggered|triggered or activated|activated|triggered) ability you control from an? enchantment source\b/i)) && c && c.zone === 'battlefield') {
    const own = (c.def.activated || []).find(r => r.idx === x.rec.idx && String(r.a.text) === String(x.rec.a.text));
    const ench = g.you.library.concat(g.you.hand, g.bf).find(o => o !== c && o.def.types.has('enchantment') && !o.def.isAura && (o.def.activated || []).length);
    if (own && ench) {
      if (ench.zone !== 'battlefield') { g.move(ench, 'battlefield'); ench.sick = false; g.flush(); }
      main(() => {
        mana(); const r0 = ench.def.activated[0], i0 = ench.zone === 'battlefield' ? g.activatable(ench, r0) : null;
        if (!i0) return;
        const run0 = t.run; t.run = () => {};                 // Game#activate flushes, which would resolve it at once
        try { g.activate(ench, r0, i0); } finally { t.run = run0; }
        c.tapped = false; mana();
        const info = g.activatable(c, own); tried('activated', own, info);
        if (info) g.activate(c, own, info);
        settle(t, g);
      });
      if (t.over || g.eliminated) return;
    }
  }
  // "Whenever combat damage is dealt to you, remove an indestructible counter from Risona" (Risona, Asari Commander): an opponent
  // attacks this player unblocked (a counter of the kind it removes placed on the card first when it has none)
  c = find();
  if ((x = want(/^whenever (?:combat )?damage is dealt to you\b/i)) && c && c.zone === 'battlefield') {
    const rm = (x.rec.a.effects || []).find(e => e.op === 'remove_counter' && e.counter_kind && e.target && e.target.object && e.target.object.or_self);
    if (rm && !((c.counters || {})[rm.counter_kind] > 0)) { c.counters = Object.assign({}, c.counters, { [rm.counter_kind]: 1 }); g.dirty(); }
    const h = t.games.find(s => s !== g && !s.eliminated && s.bf.some(o => canAttack(s, o)));
    const me = h && h.opps.find(p => p.game === g);
    if (me) realCombat(t, h, h.bf.filter(o => canAttack(h, o)).slice(0, 1), me);
    if (t.over || g.eliminated) return;
  }
  // "Activate only if you control an attacking modified creature" (Goro-Goro, Disciple of Ryusei): a creature of seat 0 attacking
  // (a +1/+1 counter on it when the words say modified), and the ability activated while it is
  c = find();
  if ((x = want(/\bactivate only if you control an attacking (?:(modified) )?creature\b/i)) && (d.activated || []).concat((d.backDef && d.backDef.activated) || []).includes(x.rec) && c) {
    if (c.zone !== 'battlefield' && d.isPermanent) { g.move(c, 'battlefield'); settle(t, g); c = find(); }
    const mod = /\battacking modified creature\b/i.test(x.text);
    let o = g.bf.find(y => y !== c && g.isCreature(y) && !y.isToken) || g.bf.find(y => g.isCreature(y));
    if (!o) { o = g.newObj(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; g.dirty(); }
    if (c && c.zone === 'battlefield' && o) {
      if (mod && !Object.values(o.counters || {}).some(n => n > 0)) { o.counters = Object.assign({}, o.counters, { '+1/+1': 1 }); g.dirty(); }
      const was = { combat: g.combat, plan: g.attackPlan, phase: g.phase, act: t.active, at: o.attacking }, opp = foe();
      o.attacking = true; g.combat = { attackers: [o], declared: [o], index: 1 }; g.attackPlan = new Map(opp ? [[o, opp]] : []); g.phase = 'combat'; t.active = g; g.dirty();
      try { c.tapped = false; mana(); const info = g.activatable(c, x.rec); tried('activated', x.rec, info); if (info) { g.activate(c, x.rec, info); settle(t, g); } }
      finally { o.attacking = was.at; g.combat = was.combat; g.attackPlan = was.plan; g.phase = was.phase; t.active = was.act; g.dirty(); }
      if (t.over || g.eliminated) return;
    }
  }
  // "When this creature enters, counter up to one target activated or triggered ability" (Tishana's Tidebinder): an opponent's
  // permanent's activated ability (not a mana ability) activated and held on the stack, then this card enters, so its enters
  // trigger has that ability to aim at (the opponent's creature with one put out from its library when it has none out)
  c = find();
  if ((x = want(/\bcounter (?:up to one )?target (?:activated or triggered|triggered or activated|activated) ability\b/i)) && (x.rec.a.trigger || {}).event === 'etb' && c && foe()) {
    const h = foe().game, wasA = t.active;
    const act = o => { t.active = h; try { return (o.def.activated || []).find(r => !r.station && h.activatable(o, r)); } finally { t.active = wasA; } };
    h.you.pool = h.you.pool.concat(new Array(12).fill('WUBRGC'));
    let src = h.bf.find(o => !o.isToken && o.def.isCreature && act(o));
    if (!src) { const o = h.you.library.concat(h.you.hand).find(y => y.def.isCreature && (y.def.activated || []).length); if (o) { h.move(o, 'battlefield'); o.sick = false; h.flush(); settle(t, g); if (o.zone === 'battlefield' && act(o)) src = o; } }
    c = find();
    if (src && c) {
      if (c.zone === 'battlefield') { g.move(c, 'hand'); settle(t, g); }
      const run0 = t.run; t.run = () => {};               // Game#activate flushes, which would resolve it at once
      try {
        t.active = h; const r = act(src); t.active = h;
        if (r) h.activate(src, r, h.activatable(src, r));
        t.active = wasA;
        c = find(); if (c && c.zone !== 'battlefield') { g.move(c, 'battlefield'); g.flush(); }
      } finally { t.run = run0; t.active = wasA; }
      settle(t, g);
      if (t.over || g.eliminated) return;
    }
  }
  // a tempting offer the opponents declined (a big X): cast again with X = 1, small enough for the AI to take it
  c = find();
  if (want(/\beach opponent may create\b/i) && c && !d.isPermanent && c.zone !== 'stack') {
    g.move(c, 'hand'); mana();
    main(() => { const info = g.castable(c, 'hand'); if (info && info.x != null) info.x = 1; if (info) { g.cast(c, info); settle(t, g); } });
    if (t.over || g.eliminated) return;
  }
  // a graveyard ability whose cost exiles an instant or sorcery card from there
  c = find();
  if ((x = recs().find(y => (d.gyAbilities || []).includes(y.rec) && y.rec.gyExileKinds)) && c) {
    if (c.zone !== 'graveyard') { if (c.zone === 'battlefield') { g.destroy(c) || g.sacrifice(c); settle(t, g); } else g.move(c, 'graveyard'); }
    c = find();
    if (c && c.zone === 'graveyard' && !g.you.graveyard.some(o => o !== c && x.rec.gyExileKinds.some(k => o.def.types.has(k)))) { const o = g.you.library.find(y => x.rec.gyExileKinds.some(k => y.def.types.has(k))); if (o) g.move(o, 'graveyard'); }
    if (c && c.zone === 'graveyard') { mana(); const info = g.graveyardActivatable(c, x.rec); tried('graveyard', x.rec, info); if (info) { g.activateFromGraveyard(c, x.rec, info); settle(t, g); } }
  }
  if (t.over || g.eliminated) return;
  // "At the beginning of each player's upkeep, if that player has no cards in hand" (Ghirapur Orrery): an opponent's hand
  // emptied, then that player's upkeep begins.
  c = find();
  if (want(/\beach player'?s upkeep, if that player has no cards in hand\b/i) && c && c.zone === 'battlefield' && foe()) {
    const h = foe().game, was = t.active;
    emptyHand(h); t.active = h;
    try { h.emit('upkeep'); h.flush(); settle(t, g); } finally { t.active = was; }
    if (t.over || g.eliminated) return;
  }
  // T153: "At the beginning of each opponent's upkeep, <effect> unless they sacrifice a <kind> of their choice" (Mogis, God of
  // Slaughter): an AI opponent with one to spare always sacrifices (Table#sacInstead), so whether the effect itself ever ran
  // depended on the sparring games; an opponent with none of that kind (they go back to the library), then its upkeep begins
  c = find();
  if ((x = want(/^at the beginning of each opponent'?s upkeep, [^.]*\bunless they sacrifice an? (creature|artifact|enchantment|land|permanent)\b/i)) && c && c.zone === 'battlefield' && foe()) {
    const h = foe().game, kind = /\bunless they sacrifice an? (\w+)/i.exec(x.text)[1].toLowerCase(), was = t.active;
    for (const o of h.bf.filter(o => kind === 'permanent' || (kind === 'creature' ? h.isCreature(o) : o.def.types.has(kind)))) { h._remove(o); o.zone = 'library'; o.attachedTo = null; h.you.library.push(o); }
    h.dirty(); t.active = h;
    try { h.emit('upkeep'); h.flush(); settle(t, g); } finally { t.active = was; }
    if (t.over || g.eliminated) return;
  }
  // "Choose an opponent. Untap all nonland permanents you control and all nonland permanents that player controls"
  // (Intellectual Offering): every opponent's nonland permanents tapped (a Treasure for one with none), then it is cast again.
  c = find();
  if (want(/\buntap all nonland permanents [^.]*\bthat player controls\b/i) && c && !d.isPermanent && c.zone !== 'stack' && foe()) {
    const { tokenDef } = require('../../engine2/sim/cards');
    for (const p of g.livingOpps()) {
      const h = p.game;
      if (!h.bf.some(o => !o.def.isLand)) h.createToken(tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }), {});
      for (const o of h.bf) if (!o.def.isLand) o.tapped = true;
      h.dirty();
    }
    g.move(c, 'hand'); mana();
    main(() => { const info = g.castable(c, 'hand'); if (info) { g.cast(c, info); settle(t, g); } });
    if (t.over || g.eliminated) return;
  }
  // "Cast this spell only during the declare blockers step on an opponent's turn. Remove all attacking creatures from combat …"
  // (Illusionist's Gambit): an opponent attacks this player with up to two creatures, and it is cast in that declare blockers step.
  c = find();
  if (want(/\bremove all attacking creatures from combat\b/i) && /\bcast this spell only during the declare blockers step on an opponent'?s turn\b/i.test(d.text || '') && c && c.zone !== 'stack' && foe()) {
    const h = foe().game, me = h.opps.find(p => p.game === g);
    if (!h.bf.some(o => canAttack(h, o))) { const cr = h.you.library.find(o => o.def.isCreature && !o.def.isLegendary); if (cr) { h.move(cr, 'battlefield'); settle(t, g); } }
    const att = h.bf.filter(o => canAttack(h, Object.assign(Object.create(Object.getPrototypeOf(o)), o, { sick: false, tapped: false }))).slice(0, 2);
    if (att.length && me) {
      g.move(c, 'hand');
      const q = g.pilot, np = Object.create(q);
      np.respond = (gg, v) => { if (c.zone !== 'hand' || !v || v.step !== 'blockers' || !v.fights || v.fights.ag === gg) return null; mana(); const info = gg.castable(c, 'hand'); return info ? { obj: c, info } : null; };
      g.pilot = np;
      try { realCombat(t, h, att, me); } finally { g.pilot = q; }
      if (t.over || g.eliminated) return;
    }
  }
  // An emblem "You may cast spells from your hand without paying their mana costs" (Tamiyo, Field Researcher's −7): a spell
  // from hand with a mana cost is cast for no mana in this player's main phase.
  if (want(/\byou may cast spells from your hand without paying their mana costs\b/i) && (g.emblems || []).some(em => /^you may cast spells from your hand without paying their mana costs/i.test(em.text || ''))) {
    const ok = x => !x.def.isLand && (x.def.mv || 0) > 0 && !x.def.noCost && x.def.name !== d.name;
    const o = g.you.hand.concat(g.you.library).filter(ok).sort((a, b) => (b.def.isCreature ? 1 : 0) - (a.def.isCreature ? 1 : 0))[0];
    if (o) { if (o.zone !== 'hand') g.move(o, 'hand'); main(() => { const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(t, g); } }); }
    if (t.over || g.eliminated) return;
  }
  // "At the beginning of your upkeep" of a card that gave itself away ("an opponent gains control of it", Akroan Horse):
  // the upkeep of the player who controls it now
  if ((x = want(/^at the beginning of your upkeep\b/i))) {
    const named = o => o.def.name === d.name || (o.frontDef && o.frontDef.name === d.name);
    const h = t.games.find(s => s !== g && !s.eliminated && s.bf.some(o => named(o) && o.stolen && o.stolen.from === g));
    if (h) { const was = t.active; t.active = h; h.emit('upkeep'); settle(t, h); t.active = was; }
  }
  // "When this creature dies, you may pay {X}. If you do, return another target Zombie creature card with mana value X from
  // your graveyard …" (Relentless Dead): a card that fits in the graveyard, mana to pay for it, then it really dies
  c = find();
  if (!t.over && !g.eliminated && c && c.zone !== 'command' && (x = want(/^when this creature dies, you may pay \{x\}\. if you do\b/i))) {
    if (c.zone !== 'battlefield') { g.move(c, 'battlefield'); settle(t, g); c = find(); }
  }
  if (!t.over && !g.eliminated && c && c.zone === 'battlefield' && x && /^when this creature dies, you may pay \{x\}\. if you do\b/i.test(x.text)) {
    const s0 = ((x.rec.a.effects || []).find(e => e.op === 'branch') || { sub: [] }).sub[0], f = s0 && s0.target && s0.target.object;
    const ws = f ? [].concat(f.sub || []).map(w => String(w).toLowerCase()) : [];
    const fits = o => o !== c && o.def.isCreature && ws.every(w => (o.def.subLc || []).includes(w));
    if (!g.you.graveyard.some(fits)) { const o = g.you.library.concat(g.you.hand).find(fits); if (o) { g._remove(o); o.zone = 'graveyard'; g.you.graveyard.push(o); g.dirty(); } }
    mana(); main(() => { g.destroy(c) || g.sacrifice(c); settle(t, g); });
  }
  // "At the beginning of your upkeep, you may transform this artifact" on the face the card is not showing now (Poppet
  // Factory, reached only after the front transformed): the card turned to that face, then your upkeep
  c = find();
  if (!t.over && !g.eliminated && c && c.zone === 'battlefield' && d.backDef && (x = recs().find(y => /^at the beginning of your upkeep\b/i.test(y.text) && (y.face === 'b') !== (c.def === d.backDef)))) {
    if (g.transform(c)) { settle(t, g); const was = t.active, ph = g.phase; t.active = g; g.phase = 'upkeep'; try { g.emit('upkeep'); settle(t, g); } finally { t.active = was; g.phase = ph; } }
  }
  if (t.over || g.eliminated) return;
  // "Roll a d20" result rows that never ran (Myrkul's Edict's 20): the spell again, the die coming up in that row
  c = find();
  if (c && !d.isPermanent && /\broll a d20\b/i.test(d.text || '')) {
    const rows = [];
    for (const y of recs().filter(y => y.face === 'f' && (d.statics || []).includes(y.rec))) {
      const walk = es => { for (const e of es || []) { const m = e && e.op === 'branch' && e.condition && /^(\d+)(?:\s*[—–-]\s*(\d+))?$/.exec(String(e.condition.text || '').trim()); if (m) rows.push(+m[1]); if (e && e.sub) walk(e.sub); } };
      walk(y.rec.a.effects);
    }
    const ran = new Set();
    for (const lo of rows) {
      c = find(); if (!c || t.over || g.eliminated || ran.has(lo)) continue;
      ran.add(lo);
      // (each other seat gets two creature tokens of different power to choose between first)
      for (const s of g.livingOpps().map(p => p.game)) for (const pt of ['1/1', '3/3']) { const o = s.newObj(sim.cards.tokenDef({ name: 'Scenario Beast', types: 'Creature — Beast', pt }), 'gone'); o.isToken = true; o.zone = 'battlefield'; o.sick = false; s.you.battlefield.push(o); s.dirty(); }
      if (c.zone !== 'hand') g.move(c, 'hand');
      const r0 = g.rng; g.rng = () => (lo - 0.5) / 20;
      try { main(() => { mana(); const info = g.castable(c, 'hand'); if (info) { g.cast(c, info); settle(t, g); } }); } finally { g.rng = r0; }
    }
  }
  if (t.over || g.eliminated) return;
  // "If you control a creature with power N or greater, instead …" (Entish Restoration): when the table always had such a
  // creature (a 4/4 commander), the sentence the "instead" replaces never ran. The spell again with this player's creatures of
  // power N or more set aside quietly (no events), then put back.
  c = find();
  if (c && !d.isPermanent && c.zone !== 'stack' && (x = recs().find(y => y.face === 'f' && /\bif you control an? creature with power (\d+) or greater, instead\b/i.test(y.text)))) {
    const n = +/\bwith power (\d+) or greater, instead\b/i.exec(x.text)[1], aside = g.bf.filter(o => g.isCreature(o) && (g.chars(o).power || 0) >= n);
    for (const o of aside) { g._remove(o); o.zone = 'aside'; }
    g.dirty();
    try { if (c.zone !== 'hand') g.move(c, 'hand'); main(() => { mana(); const info = g.castable(c, 'hand'); if (info) { g.cast(c, info); settle(t, g); } }); }
    finally { for (const o of aside) if (o.zone === 'aside') { o.zone = 'battlefield'; g.you.battlefield.push(o); } g.dirty(); }
  }
  if (t.over || g.eliminated) return;
  // "Whenever this creature attacks" on a face that became a creature after the pass's combat (a Saga's transformed back
  // face, Echo of Death's Wail): it attacks
  c = find();
  // (a Saga still front face up: its lore counters go on one at a time, its chapters resolving, until it has transformed)
  if ((x = want(/^whenever this creature attacks\b/i)) && x.face === 'b' && c && c.zone === 'battlefield' && !c.frontDef && c.def.subLc.includes('saga')) {
    for (let k = 0; k < 6 && c.zone === 'battlefield' && !c.frontDef && !t.over; k++) { g.addCounter(c, 'lore', 1); settle(t, g); c = find() || c; }
    c = find();
  }
  if ((x = want(/^whenever this creature attacks\b/i)) && c && c.zone === 'battlefield' && foe() && canAttack(g, Object.assign(Object.create(Object.getPrototypeOf(c)), c, { tapped: false }))) {
    c.tapped = false; c.sick = false;
    realCombat(t, g, [c], foe());
  }
  if (t.over || g.eliminated) return;
  // "When enchanted permanent dies or is put into exile" (Kaya's Ghostform), "When enchanted creature dies" (Journey to Eternity):
  // the Aura on a creature of yours, and that creature really destroyed, or really exiled, for whichever half has not run
  for (const y of recs().filter(y => y.face === 'f' && /^when enchanted (?:permanent|creature) dies(?: or is put into exile)?\b/i.test(y.text) && ['dies', 'exiled'].includes((y.rec.a.trigger || {}).event))) {
    c = find(); if (!c || t.over || g.eliminated) break;
    const host = g.bf.find(o => o !== c && g.isCreature(o) && !o.isToken && !o.isCommander) || (() => { const o = g.you.library.find(z => z.def.isCreature && !z.def.isLegendary); if (o) { g.move(o, 'battlefield'); settle(t, g); } return o && o.zone === 'battlefield' ? o : null; })();
    if (!host) break;
    if (c.zone !== 'battlefield') { g.move(c, 'battlefield', { attachTo: host }); settle(t, g); c = find(); }
    if (!c || c.zone !== 'battlefield') break;
    c.attachedTo = host; g.dirty();
    if (y.rec.a.trigger.event === 'dies') { if (!g.destroy(host)) g.sacrifice(host); } else g.move(host, 'exile');
    settle(t, g);
  }
  if (t.over || g.eliminated) return;
  // "If that card's mana value is less than or equal to the number of experience counters you have" (Meren of Clan Nel Toth):
  // the player has that many of the kind (as many as the greatest mana value in the graveyard), a creature card is there,
  // and the step that sets the trigger off comes again
  c = find();
  if ((x = want(/\bthe number of (\w+) counters you have\b/i)) && c && c.zone === 'battlefield' && PHASE_EVENTS.has((x.rec.a.trigger || {}).event)) {
    const kind = /\bthe number of (\w+) counters you have\b/i.exec(x.text)[1].toLowerCase();
    const ev = x.rec.a.trigger.event, step = () => { const was = t.active; t.active = g; g.emit(ev); settle(t, g); t.active = was; };
    // none (so the "Otherwise" half runs when the card costs anything), then enough for the greatest mana value there
    for (const none of [true, false]) {
      if (t.over || g.eliminated || find() !== c || c.zone !== 'battlefield') break;
      if (!g.you.graveyard.some(o => o.def.isCreature)) { const o = g.you.library.find(y => y.def.isCreature); if (o) g.move(o, 'graveyard'); }
      const most = Math.max(0, ...g.you.graveyard.filter(o => o.def.isCreature).map(o => o.def.mv || 0));
      g.you.pcounters = Object.assign({}, g.you.pcounters, { [kind]: none ? 0 : Math.max(most, (g.you.pcounters || {})[kind] || 0) });
      step();
    }
  }
  if (t.over || g.eliminated) return;
  // "When this creature enters, each player sacrifices a creature or planeswalker … Each player who can't discards a card"
  // (Plaguecrafter): an opponent with none of that kind and a card in hand, then the card enters again (a real entry)
  for (const y of recs().filter(y => y.face === 'f' && /\beach (?:player|opponent) who can'?t\b/i.test(y.text) && (y.rec.a.trigger || {}).event === 'etb' && ((y.rec.a.trigger || {}).subject || {}).or_self)) {
    c = find(); const p = foe(); if (!c || !p || t.over || g.eliminated) break;
    const sac = flatEffects({ abilities: [y.rec.a] }).find(e => e.op === 'sacrifice_forced' && e.target && e.target.object);
    if (!sac) continue;
    const h = p.game, f = Object.assign({}, sac.target.object, { controller: null });
    for (const o of h.bf.filter(o => F().matches(h, f, o, null))) { h._remove(o); o.zone = 'library'; h.you.library.push(o); }
    if (!h.you.hand.length) { const o = h.you.library.find(x => !x.def.isLand) || h.you.library[0]; if (o) { h._remove(o); o.zone = 'hand'; h.you.hand.push(o); } }
    h.dirty();
    if (c.zone === 'battlefield') g.move(c, 'exile');
    g.move(c, 'battlefield'); settle(t, g);
  }
  if (!t.over && !g.eliminated) cantDiscard();
}
function retryActivated(t, g, find, d, cov, tried) {
  const mana = () => { g.you.pool = g.you.pool.concat(new Array(12).fill('WUBRGC')); };
  const c = find();
  let miss;
  if (c && c.zone === 'battlefield') {
    miss = missingNow(d, cov);
    const ph = g.phase, act = t.active; g.phase = 'main1'; t.active = g;   // its own main phase, as step 2 had it
    for (const rec of c.def.activated || []) {
      const k = (c.def === d.backDef ? 'b' : 'f') + ':a' + rec.idx;
      if (c.zone !== 'battlefield' || !miss.has(k)) continue;
      c.tapped = false; mana();
      const info = g.activatable(c, rec);
      tried('activated', rec, info);
      if (info) { g.activate(c, rec, info); settle(t, g); }
    }
    useGained(t, g, c);
    g.phase = ph; t.active = act;
  }
}

/**
 * The per-card pass: Map name → Set reasons, the same records the sweep collects, for every distinct card of `snap`.
 * `sparring`: snapshots to sit at the table (the first three by name; the deck itself when there are none).
 */
/** The deck check's own benign / cap reasons (lib/playtest/deck-check.js): not a gap. */
function BENIGN_CP(r) { const DC = require('./deck-check'); return DC.BENIGN.test(String(r)) || DC.CAP.test(String(r)); }
const SPARRING_SEATS = 3;   // how many of `sparring` sit at the table (lib/playtest/decks.js housePoolFirst reads only those)
function cardPassRecords(snap, sparring, o) {
  const opt = Object.assign({ seed: 11 }, o);
  const out = new Map();
  const add = (n, r) => { let s = out.get(n); if (!s) out.set(n, (s = new Set())); s.add(r); };
  const t0 = Date.now();
  const mine = sim.loadDeck(snap);
  const sorted = (sparring || []).slice().sort((a, b) => String(a.name || a.commander).localeCompare(String(b.name || b.commander)));
  const others = (sorted.length ? sorted.slice(0, SPARRING_SEATS) : [snap, snap, snap]).map(s => ({ deck: sim.loadDeck(s), name: s.commander || s.name }));
  while (others.length < SPARRING_SEATS) others.push(others[others.length - 1]);
  const names = [...new Set((mine.unique || []).filter(d => d && !d.noIR && !(d.isLand && d.supertypes && d.supertypes.has('basic'))).map(d => d.name))].sort();
  let i = 0;
  const cov = opt.coverage ? new Map() : null, natural = (opt.coverage && opt.coverage.natural) || new Set();
  // T90: a gap recorded while a card is tried under a name that is no card of this deck or of the sparring decks (its token,
  // "Goblin token"): problemsOf drops it (no such card), so it is kept here under the card being tried (`played`).
  const known = new Set();
  for (const s of [snap].concat(sparring || [])) for (const c of (s && s.cards) || []) { known.add(c.name); known.add(String(c.name).split(' // ')[0]); if (c.row && c.row.name) known.add(c.row.name); }
  const played = new Map();
  // ...only when the card's own words name that object ("create a 1/1 Human Knight creature token"): a token another card
  // of the deck made while this one was tried (a commander's attack trigger) is not this card's
  const textOf = new Map((mine.unique || []).filter(Boolean).map(d => [d.name, [d.text, d.backDef && d.backDef.text].concat((d.otherFaces || []).map(f => f && f.text)).filter(Boolean).join('\n')]));
  const namesIt = (card, n) => { const w = String(n).replace(/ token$/, '').trim(); if (!w) return false; const re = new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i'); return re.test(textOf.get(card) || ''); };
  for (const name of names) {
    i++;
    if (opt.only && !opt.only.has(name)) continue;
    const state = cov ? { attempts: new Map(), natural } : null;
    if (state) coverage.reset();
    try {
      const skips = exercise(mine, others, name, opt.seed * 1009 + i, state && { coverage: state });
      for (const [n, rs] of skips) for (const r of rs) {
        add(n, r);
        if (!known.has(String(n).replace(/ token$/, '')) && !BENIGN_CP(r) && namesIt(name, n)) { let s = played.get(name); if (!s) played.set(name, (s = new Set())); s.add(n + ': ' + r); }
      }
    } catch (e) {
      add(name, 'the engine stopped while trying this card: ' + String((e && e.message) || e).slice(0, 160));
    }
    if (state) {
      const def = (mine.unique || []).find(d => d && d.name === name);
      try {
        const sum = coverOne(mine, others, name, def, opt.seed * 1009 + i, state);
        // gaps the further scenarios found that the pass itself did not
        sum.extra = sum.extra.filter(x => !(out.get(x.n) || new Set()).has(x.r)).map(x => x.r);
        cov.set(name, sum);
      } catch (e) { cov.set(name, { error: String((e && e.message) || e).slice(0, 160) }); }
    }
  }
  return { records: out, played, cards: names.length, ms: Date.now() - t0, coverage: cov, natural: cov ? natural : null };
}

/**
 * Effect coverage of one card (opt.coverage): what ran in its pass, plus further scenarios where the first left parts
 * unreached for reasons of the scenario: the primed scenario (primer), then each mode of a modal effect chosen once. Skips found in the further scenarios are
 * kept apart (`extra`), so the pass's own records stay as they were.
 */
function coverOne(mine, others, name, def, seed, state) {
  const C = coverage.COV;
  const snapshot = () => ({ hits: C.hits, statics: C.statics, listed: C.listed, attempts: state.attempts });
  let sum = coverage.summarize(def, snapshot());
  const extra = new Map();
  const further = (k, o) => {
    try { const sk = exercise(mine, others, name, seed + 7919 * k, { coverage: Object.assign(state, o) }); for (const [n, rs] of sk) for (const r of rs) extra.set(n + '\u0001' + r, { n, r }); }
    catch (e) { const r = 'the engine stopped in a further scenario: ' + String((e && e.message) || e).slice(0, 120); extra.set(name + '\u0001' + r, { n: name, r }); }
  };
  if (!sum.ok) { further(1, { prime: true }); sum = coverage.summarize(def, snapshot()); }
  const modes = Math.max(0, ...sum.abilities.flatMap(a => a.missing.filter(m => m.why === 'mode never chosen').map(m => +(/\.m(\d+)\.e\d+$/.exec(m.path) || [0, 0])[1] + 1)));
  for (let j = 0; j < Math.min(modes, 6); j++) further(j + 2, { prime: true, forceMode: j });
  delete state.forceMode;
  if (modes) sum = coverage.summarize(def, snapshot());
  // a gift card: once with the gift promised and once without (the "if the gift was promised" parts and the others)
  if (!sum.ok && def && (def.additional || []).some(ac => /^gift\b/i.test(ac.text || ''))) {
    further(20, { prime: true, gift: true }); further(21, { prime: true, gift: false });
    delete state.gift; sum = coverage.summarize(def, snapshot());
  }
  // a kicker card: once more without the kicker (the AI kicks whenever it has the mana)
  if (!sum.ok && def && (def.keywords.has('kicker') || (def.additional || []).some(ac => ac.kind === 'kicker'))) { further(22, { prime: true, noKick: true }); delete state.noKick; sum = coverage.summarize(def, snapshot()); }
  // "If an artifact card was exiled this way": once more with only cards of that type in the graveyards (primer gyKind)
  const wk = !sum.ok && def && /\bif an? (artifact|creature|land|enchantment|instant|sorcery|planeswalker) card was exiled this way\b/i.exec(def.text || '');
  if (wk) { further(23, { prime: true, gyKind: wk[1].toLowerCase() }); delete state.gyKind; sum = coverage.summarize(def, snapshot()); }
  // "If it's legendary" / "If it's an artifact creature": once more with every creature of that kind (primer itIs)
  const ik = !sum.ok && def && /\bif it's (?:an? )?(legendary|artifact|enchantment)\b/i.exec(def.text || '');
  if (ik) { further(24, { prime: true, itIs: ik[1].toLowerCase() }); delete state.itIs; sum = coverage.summarize(def, snapshot()); }
  delete state.prime;
  sum.extra = [...extra.values()].filter(x => x.n === name || x.n === name + ' token' || x.n === name.split(' // ')[0]);
  return sum;
}

module.exports = { cardPassRecords, exercise, synthEvent, SPARRING_SEATS };
