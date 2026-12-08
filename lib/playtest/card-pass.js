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

const settle = (t, g) => { g.flush(); if (t.settle) t.settle(); g.flush(); };

/** The trigger's event as the kernel emits it, with a payload of the right kind. */
function synthEvent(g, src, rec) {
  const tr = rec.a.trigger || {};
  const ev = tr.event;
  if (!ev) return null;
  // "deals damage" / "is dealt damage": a damage record among the objects and players at the table that sets it off
  // (engine2/sim/damage-events.js synth), dispatched like real damage. None can be made: the trigger is not tried.
  if (ev === 'deals_damage' || ev === 'dealt_damage') {
    const batch = require('../../engine2/sim/damage-events').synth(g, src, rec);
    if (!batch) { g.skip(src.def.frontName || src.def.name, 'damage trigger: no damage event at the table sets it off (not tried): ' + String(rec.a.text || '').slice(0, 60)); return null; }
    return { h: g, ev: 'damage_batch', payload: { batch } };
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
function primer(t, g, find) {
  const all = () => t.games.filter(s => !s.eliminated).flatMap(s => s.bf.map(o => [s, o]));
  let undo = [], stocked = false;
  const d0 = find() && find().def, effs = d0 ? flatEffects(d0) : [];
  const untaps = effs.some(e => e.op === 'untap');
  const aimsAtSpell = d0 && !d0.isPermanent && (effs.some(e => e.op === 'counter_spell' || e.op === 'copy_spell') || /\btarget (?:instant or sorcery |activated or triggered ability or )?spell\b/i.test(d0.text || ''));
  // a permanent whose activated ability counters a spell (Soratami Savant): one on the stack for the ability to aim at
  const abilityAimsAtSpell = d0 && (d0.activated || []).some(r => flatEffects({ abilities: [r.a] }).some(e => e.op === 'counter_spell'));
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
      const h = o.home || h0, was = h.combat, plan = h.attackPlan, opp = h.livingOpps()[0];
      o.attacking = true; h.combat = { attackers: [o], declared: [o], index: 1 };
      h.attackPlan = new Map(plan || []); if (opp) h.attackPlan.set(o, opp);
      undo.push(() => { o.attacking = false; h.combat = was; h.attackPlan = plan; });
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
    tapAll(c) { if (!untaps) return; for (const o of g.bf) if (o !== c) o.tapped = true; g.dirty(); },
    /**
     * For a spell that counters, copies or redirects a spell: one on the stack for it to aim at. An opponent's (their
     * instant first), or seat 0's own instant or sorcery when it says "you control". Returns the stack item, or null.
     */
    /** (coverage) for an ability that puts back "cards exiled with this": the top card of the library, exiled with the card. */
    exiledWith(c) {
      if (!exilesWith || !c || g.you.exile.some(o => o.exiledWith === c)) return;
      const top = g.you.library.find(o => o !== c); if (top) { g.move(top, 'exile'); top.exiledWith = c; }
    },
    stackSpell(d, forAbility) {
      if (!aimsAtSpell && !counters && !(forAbility && abilityAimsAtSpell)) return null;
      const own = /\b(?:instant or sorcery |)spell you control\b/i.test(d.text || '');
      const s = own ? g : t.games.find(x => x !== g && !x.eliminated && x.you.hand.some(o => !o.def.isLand));
      let pickFrom = s ? s.you.hand.filter(o => !o.def.isLand && o.def.name !== d.name) : [];
      // a permanent's own counter ability that names a kind of spell (Unyaro Griffin: red instant or sorcery): one of that kind, from hand or library
      if (counters && s) {
        const ops = (d.activated || []).flatMap(r => (r.a.effects || []).filter(e => e.op === 'counter_spell'));
        const fits = o => ops.some(e => require('../../engine2/sim/effects').counterFits(e, { kind: 'spell', obj: o }));
        const alt = s.you.hand.concat(s.you.library).find(o => !o.def.isLand && o.def.name !== d.name && fits(o));
        if (alt) { if (alt.zone === 'library') { s._remove(alt); alt.zone = 'hand'; s.you.hand.push(alt); } pickFrom = [alt]; }
      }
      const card = pickFrom.find(o => o.def.types.has('instant')) || pickFrom.find(o => o.def.types.has('sorcery')) || pickFrom[0];
      if (!card) return null;
      s.move(card, 'stack');
      const item = { kind: 'spell', g: s, obj: card, label: card.def.name, ctx: {}, resolve: () => { if (card.zone === 'stack') s.move(card, card.def.isPermanent ? 'battlefield' : 'graveyard'); } };
      t.stack.push(item);
      undo.push(() => { const i = t.stack.indexOf(item); if (i >= 0) t.stack.splice(i, 1); if (card.zone === 'stack') s.move(card, 'hand'); });
      return item;
    },
  };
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
  const find = () => { for (const z of zones) { const o = (g.you[z] || []).find(x => x.def.name === name); if (o) return o; } return g.bf.find(x => x.def.name === name) || null; };
  let c = find();
  if (!c) return g.skips;
  const d = c.def;
  const cov = dbg && dbg.coverage;
  if (cov) {
    coverage.begin(d, g);
    // a further scenario: every modal effect takes mode `forceMode` where it has one
    if (cov.forceMode != null) { const p0 = g.pilot.chooseModes; g.pilot.chooseModes = function (gg, e, ctx) { const n = (e.modes && e.modes.options || []).length; return cov.forceMode < n ? [cov.forceMode] : p0.call(this, gg, e, ctx); }; }
    // a gap the engine logs while an effect runs (Game#skip): that effect did not run as written
    { const k0 = g.skip; g.skip = function () { coverage.COV.skipN++; return k0.apply(this, arguments); }; }
    // the events the game itself sends (not the stand-ins of step 5)
    for (const s of t.games) { const e0 = s._emit; s._emit = function (ev, p) { if (!coverage.COV.synthetic) cov.natural.add(ev); return e0.call(this, ev, p); }; }
  }
  try { return exerciseOn(t, g, find, c, d, cov, dbg); } finally { if (cov) coverage.end(); }
}

function exerciseOn(t, g, find, c, d, cov, dbg) {
  const tried = (cat, rec, ok) => { if (cov) { const k = cat + ':' + rec.idx; cov.attempts.set(k, (cov.attempts.get(k) || false) || !!ok); } };
  // the primed scenario (coverage only): mana of every colour, and the table set up so the usual conditions hold
  const prime = cov && cov.prime ? primer(t, g, find) : null;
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
    if (!info) { info = g.castable(c, 'free'); if (info && d.cost && d.cost.x) info.x = X_FOR_PASS; }
    if (!info && d.backDef) info = g.castable(c, 'back');
    let aim = null;
    if (prime && info) { prime.combat(); prime.tapAll(c); aim = prime.stackSpell(d); }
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
      const info = g.activatable(c, rec);
      tried('activated', rec, info);
      if (info) {
        g.activate(c, rec, info); settle(t, g);
        if (prime && c.zone === 'battlefield' && prime.second(c)) { prime.mana(); c.tapped = false; const i2 = g.activatable(c, rec); if (i2) { g.activate(c, rec, i2); settle(t, g); } }
      }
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
      c = find(); if (!c || c.zone === 'battlefield' || c.zone === 'command') break;
      g.move(c, zone);
      if (prime) prime.mana();
      // "Activate only during your upkeep" (Shard Phoenix): the table is in its upkeep while it is tried
      const step0 = t.step, act0 = t.active;
      if (prime && /\bactivate only during your upkeep\b/i.test(rec.a.text || '')) { t.step = 'upkeep'; t.active = g; }
      const info = g[able](c, rec);
      tried('graveyard', rec, info);
      if (info) { g[act](c, rec, info); settle(t, g); }
      t.step = step0; t.active = act0;
    }
  }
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
      if ((rec.a.trigger || {}).event === 'saga_chapter') { if (src.zone === 'battlefield' && !src._lored) { src._lored = true; for (let k = 0; k < 3 && src.zone === 'battlefield'; k++) { g.addCounter(src, 'lore', 1); settle(t, g); } } continue; }   // chapters: lore counters (Game#_lore)
      const e = synthEvent(g, src, rec);
      if (!e) continue;
      if (src.zone !== 'battlefield' && !/gy|graveyard|dies|ltb|leaves|put_into/.test(e.ev) && src.def.isPermanent) { g.move(src, 'battlefield'); settle(t, g); }
      if (prime) prime.hurt(src);
      if (cov) coverage.COV.synthetic = true;
      try { if (!(prime && prime.event(src, rec, e))) e.h.emit(e.ev, e.payload); settle(t, g); } finally { if (cov) coverage.COV.synthetic = false; if (prime) prime.after(); if (e.payload && e.payload.undo) e.payload.undo(); }
    }
  }
  if (dbg && dbg.onLog) for (const l of t.log) dbg.onLog(l.text || String(l));
  return g.skips;
}

/**
 * The per-card pass: Map name → Set reasons, the same records the sweep collects, for every distinct card of `snap`.
 * `sparring`: snapshots to sit at the table (the first three by name; the deck itself when there are none).
 */
function cardPassRecords(snap, sparring, o) {
  const opt = Object.assign({ seed: 11 }, o);
  const out = new Map();
  const add = (n, r) => { let s = out.get(n); if (!s) out.set(n, (s = new Set())); s.add(r); };
  const t0 = Date.now();
  const mine = sim.loadDeck(snap);
  const sorted = (sparring || []).slice().sort((a, b) => String(a.name || a.commander).localeCompare(String(b.name || b.commander)));
  const others = (sorted.length ? sorted.slice(0, 3) : [snap, snap, snap]).map(s => ({ deck: sim.loadDeck(s), name: s.commander || s.name }));
  while (others.length < 3) others.push(others[others.length - 1]);
  const names = [...new Set((mine.unique || []).filter(d => d && !d.noIR && !(d.isLand && d.supertypes && d.supertypes.has('basic'))).map(d => d.name))].sort();
  let i = 0;
  const cov = opt.coverage ? new Map() : null, natural = (opt.coverage && opt.coverage.natural) || new Set();
  for (const name of names) {
    i++;
    const state = cov ? { attempts: new Map(), natural } : null;
    if (state) coverage.reset();
    try {
      const skips = exercise(mine, others, name, opt.seed * 1009 + i, state && { coverage: state });
      for (const [n, rs] of skips) for (const r of rs) add(n, r);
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
  return { records: out, cards: names.length, ms: Date.now() - t0, coverage: cov, natural: cov ? natural : null };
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
  delete state.forceMode; delete state.prime;
  if (modes) sum = coverage.summarize(def, snapshot());
  sum.extra = [...extra.values()].filter(x => x.n === name || x.n === name + ' token' || x.n === name.split(' // ')[0]);
  return sum;
}

module.exports = { cardPassRecords, exercise, synthEvent };
