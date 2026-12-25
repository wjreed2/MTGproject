#!/usr/bin/env node
'use strict';
// engine2/sim part P50: the keywords that are another way to cast or use a card (read/keyword.js, P50 section): cycling and
// its typecycling / landcycling forms, kicker, multikicker, flashback, buyback, madness, unearth, foretell. The table
// (scripts/fixtures/parts/keyword-p50.json) gives each row a real card, a scene, steps and the outcome the rules give
// (each `expect` is an expression over the scene: g = seat 0, op = seat 1, t = the table, c(name) = seat 0's card).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RK = require('../engine2/sim/read/keyword');
const L = require('../engine2/live/legal');
const fx = require('./fixtures/parts/keyword-p50-cards.json').cards;
const table = require('./fixtures/parts/keyword-p50.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = n => { const r = fx.find(x => x.name === n); if (!r) throw new Error('no fixture row: ' + n); return r; };
const LANDS = ['Forest', 'Mountain', 'Island', 'Swamp', 'Plains'];
function deck(names, commander) {
  const cards = [...new Set([commander || 'Ornithopter', ...names])].map(n => Object.assign({}, row(n), { qty: names.filter(x => x === n).length || 1 }));
  for (const l of LANDS) cards.push(Object.assign({}, row(l), { qty: 12 }));
  return sim.loadDeck({ name: 'T', commander: commander || 'Ornithopter', cards });
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
/** A two-seat table: seat 0 (g) with 4 of each basic land in play; zones from the row's scene. */
function scene(r) {
  const s = r.scene || {};
  const mine = [].concat(s.hand || [], s.gy || [], s.bf || [], s.lib || [], s.exile || []);
  const theirs = [].concat(s.opBf || [], s.opHand || []);
  const t = new Table([0, 1].map(i => ({ deck: deck(i ? theirs : mine, i ? null : s.commander), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const g = t.games[0], op = t.games[1]; t.active = g;
  if (process.env.DBG) for (const x of t.games) { const n0 = x.note.bind(x); x.note = m => { console.log('      [' + x.name + '] ' + m); return n0(m); }; }
  const lands = s.lands || {}; for (const l of LANDS) for (let i = 0; i < (lands[l] != null ? lands[l] : 4); i++) g.move(g.you.library.find(o => o.def.name === l), 'battlefield');
  const take = (x, n) => { const o = x.you.library.find(c => c.def.name === n && !c._placed); if (!o) throw new Error('not in library: ' + n); o._placed = true; return o; };
  for (const n of s.bf || []) { const o = take(g, n); g.move(o, 'battlefield'); o.sick = false; }
  for (const n of s.gy || []) g.move(take(g, n), 'graveyard');
  for (const n of s.exile || []) g.move(take(g, n), 'exile');
  for (const n of s.hand || []) g.move(take(g, n), 'hand');
  for (const n of s.opBf || []) { const o = take(op, n); op.move(o, 'battlefield'); o.sick = false; }
  for (const n of s.opHand || []) op.move(take(op, n), 'hand');
  for (const l of LANDS) for (let i = 0; i < (s.opLands || 0); i++) op.move(op.you.library.find(o => o.def.name === l), 'battlefield');
  // library: `lib` on top in order, then lands
  const lib = g.you.library, top = (s.lib || []).map(n => lib.find(o => o.def.name === n && !o._placed && (o._placed = true)));
  const rest = lib.filter(o => !top.includes(o));
  lib.length = 0; lib.push(...top, ...(s.libNoLands ? rest.filter(o => !o.def.isLand) : rest));
  if (s.life != null) g.you.life = s.life;
  if (s.opInteraction === false) op.pilot.respond = () => null;
  for (const x of t.games) x.flush(); settle(t);
  return { t, g, op };
}
const untapAll = g => { for (const l of g.bf) if (l.def.isLand) l.tapped = false; g.dirty(); };
const cardOf = (g, n, zone) => [g.you.hand, g.you.graveyard, g.you.exile, g.bf, g.you.library].map(z => (z || []).find(o => o.def.name === n && (!zone || o.zone === zone))).find(Boolean);

function step(S, st) {
  const { t, g, op } = S, me = st.seat === 1 ? op : g;
  if (st.untap) untapAll(me);
  if (st.act === 'cycle') {
    const o = cardOf(me, st.card, 'hand');
    const recs = o.def.handAbilities.filter(r => r.cycInst);
    const rec = st.inst != null ? recs[st.inst] : recs[0];
    const info = rec && me.handActivatable(o, rec);
    if (!info) return 'not activatable';
    me.activateFromHand(o, rec, info); settle(t); return null;
  }
  if (st.act === 'cast') {
    const o = cardOf(me, st.card, st.zone);
    if (!o) return 'no card';
    if (st.kick === false) me.noKick = true; else me.noKick = false;
    if (st.buyback != null || st.optional != null) { const w = st.buyback != null ? st.buyback : st.optional; me.pilot.wantsOptional = () => (w === true ? 1 : w || 0); }
    if (st.decline) me.pilot.mayCast = () => false;
    const info = me.castable(o, st.mode || 'hand');
    if (!info) return 'not castable';
    if (st.counter) t.running = true;   // hold the stack: the spell is countered before it resolves
    me.cast(o, info);
    if (st.counter) { t.running = false; const it = t.stack.find(x => x.obj === o); if (!it) return 'not on the stack'; t.counter(it, op); }
    settle(t); return null;
  }
  if (st.act === 'castable') { const o = cardOf(me, st.card, st.zone); const ok = !!(o && me.castable(o, st.mode || 'hand')); return ok === st.want ? null : 'castable ' + ok; }
  if (st.act === 'activatable') { const o = cardOf(me, st.card, st.zone); const ok = !!(o && o.def.handAbilities.some(r => r.cycInst && me.handActivatable(o, r))); return ok === st.want ? null : 'activatable ' + ok; }
  if (st.act === 'discard') { const o = cardOf(me, st.card, 'hand'); if (st.decline) me.pilot.mayCast = () => false; me.discard(o); settle(t); return null; }
  if (st.act === 'unearth') {
    const o = cardOf(me, st.card, 'graveyard'); const opt = me.graveyardKeywordOptions().find(x => x.obj === o && x.kind === 'unearth');
    if (!opt) return 'no unearth option';
    me.useGraveyardKeyword(opt); settle(t); return null;
  }
  if (st.act === 'ai') { me.pilot.mainPhase(me); settle(t); return null; }
  if (st.act === 'endStep') { me.runAt(me.endStep); settle(t); return null; }
  if (st.act === 'nextTurn') { for (const x of t.games) { x.turnKey = 'y' + (+x.turnKey.slice(1) + 1); x.turn++; } untapAll(me); return null; }
  if (st.act === 'destroy') { const o = cardOf(me, st.card, 'battlefield'); me.destroy(o); settle(t); return null; }
  if (st.act === 'run') { const c = (n, z) => cardOf(g, n, z); eval(st.code); settle(t); return null; }
  if (st.act === 'legal') {
    me.isHuman = true;
    const acts = L.legalActions(me);
    me.isHuman = false;
    const hit = acts.filter(a => a.card && a.card.name === st.card && (!st.zone || a.card.zone === st.zone) && (!st.mode || (a._ && a._.mode === st.mode) || a.ability === st.mode || (st.mode === 'cycling' && a._ && a._.rec && a._.rec.cycInst)) && (!st.field || a[st.field] !== undefined));
    return (hit.length > 0) === st.want ? null : 'legal action ' + (hit.length > 0) + ': ' + acts.filter(a => a.card && a.card.name === st.card).map(a => a.id + ' ' + (a._ && a._.mode)).join(', ');
  }
  return 'unknown step ' + st.act;
}

for (const r of table.rows) {
  let S;
  try { S = scene(r); } catch (e) { check(`${r.kw} ${r.card}: ${r.label}`, false, 'scene: ' + e.message); continue; }
  const { t, g, op } = S; const c = (n, z) => cardOf(g, n, z); const oc = (n, z) => cardOf(op, n, z);
  const before = { hand: g.you.hand.length, life: g.you.life, opLife: op.you.life, opLib: op.you.library.length, lib: g.you.library.length, gy: g.you.graveyard.length };
  let err = null;
  for (const st of r.steps || []) { try { err = step(S, st); } catch (e) { err = 'threw: ' + e.message + ' ' + (e.stack || '').split('\n')[1]; } if (err) break; }
  if (err) { check(`${r.kw} ${r.card}: ${r.label}`, false, err); continue; }
  for (const x of r.expect || []) {
    let v; try { v = eval(x); } catch (e) { v = 'threw ' + e.message; }
    check(`${r.kw} ${r.card}: ${r.label} [${x}]`, v === true, v);
  }
}

// The reader: every P50 keyword of each table card is read (or, for the tail cards, unread), and the lock gives an unread
// one words:keyword:<name>.
const LOCK = require('./playtest-card-lock.js');
for (const [n, k, want] of table.read || []) {
  const d = deck([n]).unique.find(x => x.name === n); RK.parse(d);
  const r = d.rdKw && d.rdKw[k];
  check(`reader: ${n} ${k} ${want ? 'read' : 'unread'}`, !!r && (want ? !r.unread : !!r.unread), r);
  if (LOCK.partsOf) { const parts = LOCK.partsOf(d); check(`lock: ${n} ${want ? 'has no' : 'has'} words:keyword:${k.replace(/^.*cycling$/, m => m)}`, parts.has('words:keyword:' + k) === !want, [...parts].filter(p => /keyword/.test(p))); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
