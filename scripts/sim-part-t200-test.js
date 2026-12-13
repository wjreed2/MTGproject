#!/usr/bin/env node
'use strict';
// Part test T200 (the top 5000), each a general rule:
//  - A later sentence "If <condition>, until end of turn, you may cast a spell from among cards exiled with this enchantment
//    without paying its mana cost" is its own branch: the plain permission before it ("You may play that card for as long as
//    it remains exiled, and mana of any type can be spent to cast it") is paid, not free (read/play_from_zone.js atFree).
//    Court of Locthwain: before, every card it exiled could be cast for nothing, monarch or not (silent fault).
//  - "Unlock costs you pay cost {1} less" (read/cost.js scope 'unlock', Game#unlockOptions): off a Room door's generic mana,
//    only the controller's own unlocks. Inquisitive Glimmer: before, unread.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), d the opponent it targets.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t200-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// -- Court of Locthwain: upkeep exiles the top card of target opponent's library; paid unless a is the monarch --
function court(H, a, d, monarch, pool) {
  H.put(a + ':Court of Locthwain');
  const hg = H.find(d + ':Hill Giant'), L = H.G(d).you.library; L.splice(L.indexOf(hg), 1); L.unshift(hg);
  if (!monarch) { H.G(a).you.monarch = false; H.G(d).you.monarch = true; }
  H.ans = { target_player: d };
  const out = {};
  H.turn(a, { main1() { const g = H.G(a); const o = g.you.exile.find(x => x.def.name === 'Hill Giant') || H.G(d).you.exile.find(x => x.def.name === 'Hill Giant');
    out.seen = !!o; out.free = !!(o && g.castable(o, 'exile'));
    if (pool) for (const m of pool) g.you.pool.push(m);
    const info = o && g.castable(o, 'exile'); out.paid = !!info; if (info) g.cast(o, info); g.you.pool.length = 0; H.settle(); } });
  out.giant = H.G(a).bf.some(o => o.def.name === 'Hill Giant');
  out.dLib = H.G(d).you.library.includes(hg);
  return out;
}
row('Court of Locthwain, a the monarch: d\'s top card (Hill Giant) exiled, a casts it for nothing', (H, a, d, e, L) => {
  const r = court(H, a, d, true);
  check(L + ': Hill Giant left d\'s library', r.seen && !r.dLib, r);
  check(L + ': castable with no mana (the monarch branch)', r.free, r);
  check(L + ': Hill Giant now on a\'s battlefield', r.giant, r);
  check(L + ': e\'s library untouched, e has no Hill Giant out', !H.G(e).bf.some(o => o.def.name === 'Hill Giant'));
  noGap(H, L);
});
row('Court of Locthwain, d the monarch: the exiled card is not free; with four Swamps of mana (any type) a casts it', (H, a, d, e, L) => {
  const r = court(H, a, d, false, ['B', 'B', 'B', 'B']);
  check(L + ': Hill Giant left d\'s library', r.seen && !r.dLib, r);
  check(L + ': NOT castable with no mana (not the monarch)', !r.free, r);
  check(L + ': castable paying four mana of a type it does not need (B for {3}{R})', r.paid && r.giant, r);
  noGap(H, L);
});
row('Court of Locthwain, d the monarch, no mana: Hill Giant stays exiled', (H, a, d, e, L) => {
  const r = court(H, a, d, false);
  check(L + ': not cast, still exiled', !r.paid && !r.giant && r.seen, r);
  noGap(H, L);
});
// (No person-seat row for Court: its only choice is "target opponent", which the person's seat asks through
// live/driver.js chooseOpponent (engine2/live/human.js targetOpp); the seat harness has no live driver.)

// -- Inquisitive Glimmer: a's Locker Room door ({4}{U}) unlocks for four mana; d's Glimmer does not help a --
const unlockWith = (H, a, n) => { const g = H.G(a); g.you.pool.length = 0; for (let i = 0; i < n; i++) g.you.pool.push('U'); const u = g.unlockOptions()[0]; return u || null; };
row('Inquisitive Glimmer: a unlocks Locker Room for {3}{U}; all four mana spent; the Room is whole', (H, a, d, e, L) => {
  const r = H.put(a + ':Bottomless Pool // Locker Room'); H.put(a + ':Inquisitive Glimmer');
  const g = H.G(a), u = unlockWith(H, a, 4);
  check(L + ': unlockable with four mana, cost {3}{U}', !!u && u.cost.generic === 3 && u.cost.pips.length === 1, u && u.cost);
  if (u) { g.phase = 'main1'; H.t.active = g; g.unlock(u); H.settle(); }
  check(L + ': the door is unlocked, the pool is empty', r.unlocked === true && g.you.pool.length === 0, [r.unlocked, g.you.pool]);
  check(L + ': the permanent now has both doors (Locker Room\'s combat-damage draw trigger)', (r.def.triggers || []).some(t => /combat damage/.test(t.a.text || '')), r.def.name);
  noGap(H, L);
});
row('Inquisitive Glimmer on d\'s side: a\'s door still costs {4}{U} (four mana is not enough, five is)', (H, a, d, e, L) => {
  H.put(a + ':Bottomless Pool // Locker Room'); H.put(d + ':Inquisitive Glimmer');
  check(L + ': not unlockable with four', !unlockWith(H, a, 4));
  const u = unlockWith(H, a, 5);
  check(L + ': unlockable with five at {4}{U}', !!u && u.cost.generic === 4, u && u.cost);
  H.G(a).you.pool.length = 0; noGap(H, L);
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
