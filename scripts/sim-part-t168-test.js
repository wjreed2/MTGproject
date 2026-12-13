#!/usr/bin/env node
'use strict';
// Part test T168: top-5000 card rules, read once and held by the game.
//  - "X can't be greater than the number of players in the game." on a spell with {X} (Open the Way): read/restriction.js
//    genCard form 'x_max', Game#_castable caps X at the players still in the game (800.4: a player who left is not counted).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the next seat (d), the one after (e).
// Cards: scripts/fixtures/parts/t168-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t168-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const at = (H, seat, phase) => { const g = H.G(seat); H.t.active = g; for (const x of H.t.games) { x.phase = phase; x.combat = null; } H.t.epoch = (H.t.epoch || 0) + 1; };
const pool = (g, ms) => { g.you.pool.length = 0; for (const m of ms) g.you.pool.push(m); };
const RS = require('../engine2/sim/read/restriction');

row('Open the Way: X is at most the number of players in the game', (H, a, d, e, L) => {
  const g = H.G(a), ob = H.put(a + ':Open the Way', 'hand'); at(H, a, 'main1');
  const r = (ob.def.restrictions || []).map(x => RS.cardRead(x, ob.def));
  check(L + ': the cap is read (no unread restriction)', r.length && r.every(x => !x.unread), r);
  pool(g, Array(10).fill('G'));
  const info = g.castable(ob, 'hand');
  check(L + ': 10 mana, three players: X is 3 (not 8)', info && info.x === 3, info && info.x);
  pool(g, ['G', 'G', 'G']);
  const i2 = g.castable(ob, 'hand');
  check(L + ': 3 mana: X is 1 (the mana is the limit)', i2 && i2.x === 1, i2 && i2.x);
  H.G(e).eliminated = true;
  pool(g, Array(10).fill('G'));
  const i3 = g.castable(ob, 'hand');
  check(L + ': seat ' + e + ' has left: X is 2', i3 && i3.x === 2, i3 && i3.x);
  check(L + ': d (' + d + ') and e count nothing for themselves: the cap reads players, not seats of a', RS.xMaxOf(ob.def, H.G(d)) === 2 && RS.xMaxOf(ob.def, g) === 2);
  check(L + ': a card with no such rule is uncapped', RS.xMaxOf(H.put(a + ':Hill Giant', 'hand').def, g) === Infinity);
});

console.log(`sim-part-t168-test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
