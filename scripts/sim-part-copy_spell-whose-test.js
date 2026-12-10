#!/usr/bin/env node
'use strict';
// copy_spell, the WHOSE slice (known gap, 9 Dec; engine2/sim/read/copy_spell.js): "Copy target instant or sorcery spell"
// may copy any player's spell (Twincast, Reverberate, Fork, Reiterate, Dualcaster Mage); "…spell you control" only yours
// (Increasing Vengeance). The copy is controlled by the player who made it and that player chooses its targets (707.10).
// Real cards at a small table; no DB. Rows + CardIRs: scripts/fixtures/parts/copy-spell-opp.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RD = require('../engine2/sim/read/copy_spell');
const fx = require('./fixtures/parts/copy-spell-opp.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat([Object.assign({}, row('Mountain'), { qty: 40 })]) });
/**
 * Seat 1 (g) holds the copy card; seat 2 (op) casts `theirs` on its own turn; g answers the named spell with `copier`.
 * Returns what happened.
 */
function play(copier, theirs, o) {
  o = o || {};
  const seats = [[copier].concat(o.mine || []), [theirs].concat(o.theirOthers || [])].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  const [g, op] = t.games;
  t.active = op;
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); return ob; };
  const mana = h => { h.you.pool.length = 0; for (let i = 0; i < 8; i++) h.you.pool.push('WUBRG'); };
  const cp = putIn(g, copier, 'hand');
  const out = { t, g, op, cp, answered: false, castable: null, offered: null };
  if (o.before) o.before(out, putIn, mana);
  g.pilot.respond = (v, st) => {
    if (out.answered || !st.top || st.top.kind !== 'spell' || st.top.obj.def.name !== theirs) return null;
    mana(v);
    const info = v.castable(cp, 'hand');
    out.castable = !!info;
    if (!info) { out.answered = true; return null; }
    out.answered = true;
    return { obj: cp, info };
  };
  const ai = g.pilot.chooseCopySpell.bind(g.pilot);
  g.pilot.chooseCopySpell = (h, items, src) => { out.offered = items.map(it => it.obj.def.name + (it.g === h ? ' (mine)' : ' (theirs)')); return o.pickCopy ? o.pickCopy(items, h) : ai(h, items, src); };
  out.g0 = { life: g.you.life, hand: g.you.hand.length }; out.op0 = { life: op.you.life, hand: op.you.hand.length };
  const sp = putIn(op, theirs, 'hand');
  mana(op);
  const info = op.castable(sp, 'hand');
  if (!info) throw new Error(theirs + ' is not castable');
  op.cast(sp, info);
  for (const x of t.games) x.flush();
  out.sp = sp;
  out.log = g.log.map(l => l.text || String(l));
  return out;
}

console.log('reader: whose spell');
{
  const whose = name => { for (const f of row(name).ir.faces || []) for (const a of f.abilities || []) for (const e of a.effects || []) if (e.op === 'copy_spell' && e.target) return RD.read(JSON.parse(JSON.stringify(e)), a).whose; return null; };
  check('Twincast, Reverberate, Fork, Reiterate, Dualcaster Mage: any player\'s spell', ['Twincast', 'Reverberate', 'Fork', 'Reiterate', 'Dualcaster Mage'].every(n => whose(n) === 'any'), ['Twincast', 'Reverberate', 'Fork', 'Reiterate', 'Dualcaster Mage'].map(whose));
  check('Increasing Vengeance ("…spell you control"): yours only', whose('Increasing Vengeance') === 'you', whose('Increasing Vengeance'));
}

console.log('an opponent\'s draw spell');
for (const copier of ['Twincast', 'Reverberate', 'Reiterate']) {
  const r = play(copier, 'Divination');
  // you: the copier leaves the hand (-1), the copy draws two (+2); Reiterate comes back with its buyback paid (+1). They: two cards more than before Divination was put in hand.
  check(`${copier} on an opponent's Divination: castable, and the copy is yours (you draw two)`, r.castable === true && r.g.you.hand.length - r.g0.hand === (copier === 'Reiterate' ? 2 : 1), [r.castable, r.g.you.hand.length - r.g0.hand, r.offered]);
  check('…the original still resolves for its controller (they draw two)', r.op.you.hand.length - r.op0.hand === 2 && r.sp.zone === 'graveyard', [r.op.you.hand.length - r.op0.hand, r.sp.zone]);
}

console.log('an opponent\'s burn spell: the copy is aimed by you');
for (const copier of ['Fork', 'Reverberate']) {
  const r = play(copier, 'Lightning Bolt');
  const mineLost = r.g0.life - r.g.you.life, theirsLost = r.op0.life - r.op.you.life;
  const hitOp = theirsLost === 3 || r.op.bf.some(o => o.damage > 0) || r.op.you.graveyard.some(o => o.def.name === 'Grizzly Bears');
  check(`${copier} on an opponent's Lightning Bolt: your copy deals its 3 to their side, not to you`, r.castable === true && hitOp && mineLost <= 3, { mineLost, theirsLost, offered: r.offered });
}

console.log('"you control"');
{
  const r = play('Increasing Vengeance', 'Divination');
  check('Increasing Vengeance cannot be cast on an opponent\'s spell (no spell you control to target)', r.castable === false && r.g.you.hand.length === r.g0.hand, [r.castable, r.g.you.hand.length - r.g0.hand]);
}

console.log('yours first, theirs offered too');
{
  // the opponent casts Divination; you answer with Shock, then they... simpler: you hold priority with your own Shock on the
  // stack above their Divination and copy: both are on offer, yours first.
  const seats = [['Twincast', 'Shock'], ['Divination']].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  const [g, op] = t.games; t.active = op;
  const putIn = (h, name, zone) => { const ob = ['library', 'hand'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); h.move(ob, zone); return ob; };
  const mana = h => { h.you.pool.length = 0; for (let i = 0; i < 8; i++) h.you.pool.push('WUBRG'); };
  const tw = putIn(g, 'Twincast', 'hand'), sh = putIn(g, 'Shock', 'hand');
  let step = 0, offered = null;
  g.pilot.chooseCopySpell = (h, items) => { offered = items.map(it => it.obj.def.name + (it.g === h ? ' (mine)' : ' (theirs)')); return items[0]; };
  g.pilot.respond = (v, st) => {
    if (!st.top || st.top.kind !== 'spell') return null;
    if (step === 0 && st.top.obj.def.name === 'Divination') { step = 1; mana(v); return { obj: sh, info: v.castable(sh, 'hand') }; }
    if (step === 1 && st.top.obj === sh) { step = 2; mana(v); const info = v.castable(tw, 'hand'); return info ? { obj: tw, info } : null; }
    return null;
  };
  const dv = putIn(op, 'Divination', 'hand'); mana(op);
  const l0 = op.you.life;
  op.cast(dv, op.castable(dv, 'hand'));
  for (const x of t.games) x.flush();
  check('with your Shock and their Divination on the stack, both are offered, yours first', offered && offered.join(',') === 'Shock (mine),Divination (theirs)', offered);
  check('…taking the first copies your own Shock (4 damage to their side in all)', (l0 - op.you.life) + op.bf.reduce((n, o) => n + (o.damage || 0), 0) + 2 * op.you.graveyard.filter(o => o.def.name === 'Grizzly Bears').length >= 4, [l0 - op.you.life]);
}

console.log('an opponent\'s counterspell');
{
  // you cast Divination; they Counterspell it; you Twincast the Counterspell and aim the copy at their Counterspell
  const seats = [['Twincast', 'Divination'], ['Counterspell']].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  const [g, op] = t.games; t.active = g;
  const putIn = (h, name, zone) => { const ob = ['library', 'hand'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); h.move(ob, zone); return ob; };
  const mana = h => { h.you.pool.length = 0; for (let i = 0; i < 8; i++) h.you.pool.push('WUBRG'); };
  const tw = putIn(g, 'Twincast', 'hand'), dv = putIn(g, 'Divination', 'hand'), cs = putIn(op, 'Counterspell', 'hand');
  let a = false, b = false, csItem = null;
  op.pilot.respond = (v, st) => { if (a || !st.top || st.top.obj !== dv) return null; a = true; mana(v); return { obj: cs, info: v.castable(cs, 'hand'), aim: st.top }; };
  g.pilot.respond = (v, st) => { if (b || !st.top || st.top.obj !== cs) return null; b = true; csItem = st.top; mana(v); const info = v.castable(tw, 'hand'); return info ? { obj: tw, info } : null; };
  g.pilot.chooseStackSpell = (h, pool) => pool.find(it => it === csItem) || pool[0];
  const h0 = g.you.hand.length;
  mana(g);
  g.cast(dv, g.castable(dv, 'hand'));
  for (const x of t.games) x.flush();
  // hand: Divination -1, Twincast -1, and Divination resolves +2 if their Counterspell was countered by the copy
  check('Twincast on their Counterspell, the copy aimed at it: your Divination resolves', a && b && g.you.hand.length - h0 === 0 && dv.zone === 'graveyard' && cs.zone === 'graveyard', [a, b, g.you.hand.length - h0, dv.zone, cs.zone]);
}

/** The AI itself deciding (its real respond): seat 1 holds `copier` with mana open, seat 2 casts `theirs` on its own turn. */
function aiPlay(copier, theirs, o) {
  o = o || {};
  const seats = [[copier], [theirs].concat(o.theirOthers || [])].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const [g, op] = t.games;
  t.active = op; op.pilot.respond = () => null;
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); return ob; };
  const cp = putIn(g, copier, 'hand');
  const mine = (o.theirOthers || []).map(n => putIn(op, n));
  for (let i = 0; i < (o.mana == null ? 8 : o.mana); i++) g.you.pool.push('WUBRG');
  const g0 = { hand: g.you.hand.length, life: g.you.life }, op0 = { hand: op.you.hand.length, life: op.you.life };
  const sp = putIn(op, theirs, 'hand');
  for (let i = 0; i < 8; i++) op.you.pool.push('WUBRG');
  op.cast(sp, op.castable(sp, 'hand'));
  for (const x of t.games) x.flush();
  return { g, op, cp, sp, g0, op0, theirBoard: mine, log: g.log.map(l => l.text || String(l)) };
}
console.log('the AI copies an opponent\'s spell when the copy is worth having');
{
  const r = aiPlay('Twincast', 'Divination');
  check('Twincast in hand, an opponent casts Divination: the AI copies it and draws two', r.cp.zone === 'graveyard' && r.g.you.hand.length - r.g0.hand === 1, [r.cp.zone, r.g.you.hand.length - r.g0.hand, r.log.slice(-4)]);
  check('…and the opponent still draws their two', r.op.you.hand.length - r.op0.hand === 2, r.op.you.hand.length - r.op0.hand);
}
{
  const r = aiPlay('Reverberate', 'Divination', { mana: 0 });
  check('no mana: nothing is cast', r.cp.zone === 'hand' && r.g.you.hand.length === r.g0.hand);
}
{
  const r = aiPlay('Twincast', 'Shock');
  check('a cheap spell (Shock, mana value 1) is not worth a card: not copied', r.cp.zone === 'hand', r.cp.zone);
}
{
  const r = aiPlay('Increasing Vengeance', 'Divination');
  check('Increasing Vengeance ("spell you control") is never cast on an opponent\'s spell', r.cp.zone === 'hand', r.cp.zone);
}
{
  const r = aiPlay('Twincast', 'Counterspell', { noCast: true });
  check('a counterspell is never copied this way', r.cp.zone === 'hand', r.cp.zone);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
