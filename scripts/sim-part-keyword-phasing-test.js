#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:phasing (P41, 702.26): at its controller's untap step a permanent with phasing phases out, and
// a phased-out one phases in, at once; Auras and Equipment attached go with it (702.26g). Printed (Breezekeeper) and
// granted (Cloak of Invisibility, Teferi's Curse on another player's creature, Shimmer). Real cards; no DB.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RD_GK = require('../engine2/sim/read/grant_keyword');
const fx = require('./fixtures/parts/p41-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = n => { const r = fx.find(x => x.name === n); if (!r) throw new Error('no fixture row: ' + n); return r; };
const LANDS = ['Forest', 'Mountain', 'Island', 'Swamp', 'Plains'];
function deck(names, commander) {
  const cards = [...new Set([commander || 'Ornithopter', ...names])].map(n => Object.assign({}, row(n), { qty: 1 }));
  for (const l of LANDS) cards.push(Object.assign({}, row(l), { qty: 12 }));
  return sim.loadDeck({ name: 'T', commander: commander || 'Ornithopter', cards });
}
/** A two-seat table, seat 0 with `names` and 12 lands in play; `top` = its library's top cards in order. */
function pod(names, top, commander, oppNames) {
  const t = new Table([0, 1, 2].map(i => ({ deck: deck(i ? oppNames || [] : names.concat(top || []), i ? null : commander), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const g = t.games[0]; t.active = g;
  if (process.env.DBG) for (const x of t.games) { const n0 = x.note.bind(x); x.note = s => { console.log('      [' + x.name + '] ' + s); return n0(s); }; }
  for (const l of LANDS) for (let i = 0; i < 4; i++) g.move(g.you.library.find(o => o.def.name === l), 'battlefield');
  // library: `top` in order, then lands only (a cascade with no hit among `top` finds nothing)
  const lib = g.you.library, want = (top || []).map(n => lib.find(o => o.def.name === n));
  const rest = lib.filter(o => !want.includes(o) && o.def.isLand);
  const others = lib.filter(o => !want.includes(o) && !o.def.isLand);
  lib.length = 0; lib.push(...want, ...rest, ...others.filter(o => !names.includes(o.def.name)));
  for (const o of others.filter(o => names.includes(o.def.name))) lib.push(o);
  g.cascades = 0; const c0 = g.cascade.bind(g); g.cascade = function (o) { this.cascades++; return c0(o); };
  g.flush();
  return { t, g };
}
const put = (g, n) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'battlefield'); o.sick = false; g.flush(); return o; };
function cast(t, g, n, zone) {
  const o = (zone === 'command' ? g.you.command : g.you.library).find(x => x.def.name === n);
  if (zone !== 'command') g.move(o, 'hand');
  for (const l of g.bf) if (l.def.isLand) l.tapped = false;
  g.dirty();
  const info = g.castable(o, zone === 'command' ? 'command' : 'hand');
  if (!info) { check('cast ' + n, false, 'not castable'); return 0; }
  const before = g.cascades; g.cast(o, info);
  for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush();
  return g.cascades - before;
}
const printed = n => (sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: [Object.assign({}, row('Ornithopter'), { qty: 1 }), Object.assign({}, row(n), { qty: 1 })] }).unique.find(x => x.name === n));
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const putOn = (g, n, host) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'battlefield'); o.attachedTo = host; g.dirty(); g.flush(); return o; };
const there = (g, o) => o.zone === 'battlefield' && g.bf.includes(o);
const out = o => o.zone === 'phased';
const turn = (t, g) => { t.active = g; g.untapOnly = true; const em = g.emit.bind(g); g._phase('untap');
  // only the turn's start (untap step + the phasing in it): Game#yourTurn up to 'turn_begins'
  const y = g.yourTurn; try { g.emit = (ev, ...a) => { if (ev === 'turn_begins') throw 'stop'; return em(ev, ...a); }; y.call(g); } catch (e) { if (e !== 'stop') throw e; } finally { g.emit = em; } settle(t); };

{
  const { t, g } = pod(['Breezekeeper']);
  const b = put(g, 'Breezekeeper');
  turn(t, g);
  check('Breezekeeper (printed phasing): its controller\'s untap step, it phases out', out(b) && !there(g, b), b.zone);
  turn(t, g);
  check('…the next one, it phases in (and does not phase straight out again)', there(g, b), b.zone);
  turn(t, g);
  check('…the one after, out again', out(b), b.zone);
}
// POOLA: more printed phasing cards; the keyword read (rdKw), and phasing happens only in its controller's untap step
// (702.26a), seen on 3 seats
for (const n of ["Teferi's Drake", 'Sandbar Crocodile', 'Merfolk Raiders']) {
  const d = printed(n); require('../engine2/sim/read/keyword').parse(d);
  check(n + ': printed phasing read', !!(d.rdKw && d.rdKw.phasing && !d.rdKw.phasing.unread), d.rdKw && d.rdKw.phasing);
  const { t, g } = pod([n]);
  const b = put(g, n), opp = t.games[1];
  turn(t, opp);
  check(n + ': an opponent\'s untap step, it stays (3 seats)', there(g, b), b.zone);
  turn(t, g);
  check(n + ': its controller\'s untap step, it phases out and is not on the battlefield', out(b) && !g.bf.includes(b), b.zone);
  turn(t, t.games[2]);
  check(n + ': the other opponent\'s untap step, still out', out(b), b.zone);
  turn(t, g);
  check(n + ': its controller\'s next untap step, back in', there(g, b), b.zone);
}
{
  const { t, g } = pod(['Cloak of Invisibility', 'Hill Giant']);
  const hg = put(g, 'Hill Giant'), cl = putOn(g, 'Cloak of Invisibility', hg);
  check('Cloak of Invisibility: the enchanted creature has phasing', g.hasKw(hg, 'phasing'));
  turn(t, g);
  check('…untap step: the creature phases out, and the Cloak with it (702.26g)', out(hg) && out(cl), [hg.zone, cl.zone]);
  turn(t, g);
  check('…next untap step: both phase in, the Cloak still on the creature', there(g, hg) && there(g, cl) && cl.attachedTo === hg, [hg.zone, cl.zone]);
  turn(t, g);
  check('…and out again', out(hg) && out(cl), [hg.zone, cl.zone]);
}
{
  const { t, g } = pod(["Teferi's Curse"], [], null, ['Hill Giant']);
  const opp = t.games[1], hg = put(opp, 'Hill Giant'), cu = putOn(g, "Teferi's Curse", hg);
  check("Teferi's Curse on another player's creature: it has phasing", opp.hasKw(hg, 'phasing'));
  turn(t, g);
  check('…the Curse\'s controller\'s untap step: nothing phases', there(opp, hg) && there(g, cu), [hg.zone, cu.zone]);
  turn(t, opp);
  check('…the creature\'s controller\'s untap step: it phases out, the Curse with it', out(hg) && out(cu), [hg.zone, cu.zone]);
  turn(t, g);
  check('…the Curse waits for that player\'s untap step', out(cu), cu.zone);
  turn(t, opp);
  check('…then both phase in, still attached', there(opp, hg) && there(g, cu) && cu.attachedTo === hg, [hg.zone, cu.zone]);
}
{
  const sh = printed('Shimmer');
  const rds = (sh.statics || []).flatMap(rec => rec.a.effects.filter(e => e.op === 'grant_keyword').map(e => RD_GK.read(e, rec.a, sh)));
  // (T326: read now: the land type chosen as it enters is kept, obj.chosenLandType; only lands of that type, sim-part-t326 Shimmer rows)
  check('Shimmer ("each land of the chosen type has phasing"): read (the chosen land type is kept)', rds.length > 0 && rds.every(x => !x.unread && x.kw === 'phasing'), rds);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
