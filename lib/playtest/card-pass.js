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
  // the other seats do not answer while the card is tried (a counterspell would hide what it does); they play in the round
  const responders = t.games.slice(1).map(s => [s, s.pilot.respond]);
  for (const [s] of responders) s.pilot.respond = null;
  // its abilities from the hand first (cycling, channel): the card comes back for the rest
  for (const rec of d.handAbilities || []) {
    c = find(); if (!c || c.zone === 'battlefield' || c.zone === 'command') break;
    g.move(c, 'hand');
    const info = g.handActivatable(c, rec);
    if (info) { g.activateFromHand(c, rec, info); settle(t, g); }
  }
  c = find();
  // 1. cast it (or play it), and resolve
  if (d.isLand) { if (c.zone !== 'battlefield') g.move(c, 'battlefield'); }
  else {
    if (c.zone !== 'command') g.move(c, 'hand');
    const from = c.zone === 'command' ? 'command' : 'hand';
    let info = g.castable(c, from);
    if (!info) { info = g.castable(c, 'free'); if (info && d.cost && d.cost.x) info.x = X_FOR_PASS; }
    if (!info && d.backDef) info = g.castable(c, 'back');
    if (info) { g.cast(c, info); settle(t, g); }
    else if (d.isPermanent && (c.zone === 'hand' || c.zone === 'command')) { g.move(c, 'battlefield'); settle(t, g); }
  }
  // 2. its abilities on the battlefield
  c = find();
  if (c && c.zone === 'battlefield') {
    c.sick = false;
    for (const rec of c.def.activated || []) {
      if (c.zone !== 'battlefield') break;
      c.tapped = false;
      const info = g.activatable(c, rec);
      if (info) { g.activate(c, rec, info); settle(t, g); }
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
      const info = g.castable(c, alt.name);
      if (info) { g.cast(c, info); settle(t, g); }
    }
  }
  for (const [zone, recs, able, act] of [['graveyard', d.gyAbilities, 'graveyardActivatable', 'activateFromGraveyard']]) {
    for (const rec of recs || []) {
      c = find(); if (!c || c.zone === 'battlefield' || c.zone === 'command') break;
      g.move(c, zone);
      const info = g[able](c, rec);
      if (info) { g[act](c, rec, info); settle(t, g); }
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
    for (const rec of src.def.triggers || []) {
      if (fired(src, rec) || g.over) continue;
      if ((rec.a.trigger || {}).event === 'saga_chapter') { if (src.zone === 'battlefield' && !src._lored) { src._lored = true; for (let k = 0; k < 3 && src.zone === 'battlefield'; k++) { g.addCounter(src, 'lore', 1); settle(t, g); } } continue; }   // chapters: lore counters (Game#_lore)
      const e = synthEvent(g, src, rec);
      if (!e) continue;
      if (src.zone !== 'battlefield' && !/gy|graveyard|dies|ltb|leaves|put_into/.test(e.ev) && src.def.isPermanent) { g.move(src, 'battlefield'); settle(t, g); }
      e.h.emit(e.ev, e.payload); settle(t, g);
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
  for (const name of names) {
    i++;
    try {
      const skips = exercise(mine, others, name, opt.seed * 1009 + i);
      for (const [n, rs] of skips) for (const r of rs) add(n, r);
    } catch (e) {
      add(name, 'the engine stopped while trying this card: ' + String((e && e.message) || e).slice(0, 160));
    }
  }
  return { records: out, cards: names.length, ms: Date.now() - t0 };
}

module.exports = { cardPassRecords, exercise, synthEvent };
