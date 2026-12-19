#!/usr/bin/env node
'use strict';
// Part test T290 (words:play_from_zone): "Each player mills a card. … Until end of turn, you may cast a spell from among those
// cards." (Locke, Treasure Hunter's Mug): read/play_from_zone.js reads it as gy_one_turn over pool 'milled' (the cards the
// ability's earlier mill put into every player's graveyard), one spell, this turn, for its cost; Game#castFromOptions offers only
// those cards (an opponent's card is borrowed as it is cast, T183). Lands among them are not cast; casting one ends the rest.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const E = require('../engine2/sim/effects');
const L = require('./playtest-card-lock.js');
const cards = require(path.join(__dirname, 'fixtures/parts/t290-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = ['Locke, Treasure Hunter', 'Hill Giant', 'Divination', 'Forest', 'Grizzly Bears'];
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L0) => check(L0 + ': no gap recorded', H.skips().length === 0, H.skips());
const top = (H, s, n) => { const g = H.G(s), o = H.find(s + ':' + n, ['library', 'hand', 'graveyard', 'exile']); g.move(o, 'library'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
const fill = g => { for (const m of 'WUBRG'.split('').flatMap(c => Array(4).fill(c)).concat(['C', 'C', 'C'])) g.you.pool.push(m); };
const offered = g => g.castFromOptions().map(x => x.obj.def.name + '@' + (x.obj.home && x.obj.home !== g ? x.obj.home.name : 'own'));
function mug(H, a) {
  const g = H.G(a), lk = H.put(a + ':Locke, Treasure Hunter');
  const ab = lk.def.abilities.find(x => /^Mug\b|Whenever Locke attacks/.test(String(x.text || '')));
  H.t.active = g; g.phase = 'main1';
  E.run(g, ab.effects, { src: lk, ctrl: g, rec: { a: ab }, abilityText: ab.text, trigger: true }); H.settle();
  return lk;
}

row('Locke: each player mills; one spell from among those cards this turn, from any of those graveyards; a milled land gives a Treasure', (H, a, d, e, L0) => {
  const g = H.G(a);
  const old = H.find(a + ':Grizzly Bears'); g.move(old, 'graveyard');   // in the graveyard before: not one of those cards
  top(H, a, 'Divination'); const hg = top(H, d, 'Hill Giant'); top(H, e, 'Forest');
  mug(H, a);
  check(L0 + ': each top card milled', H.z(a, 'graveyard').includes('Divination') && H.z(d, 'graveyard').includes('Hill Giant') && H.z(e, 'graveyard').includes('Forest'), [H.z(a, 'graveyard'), H.z(d, 'graveyard'), H.z(e, 'graveyard')]);
  check(L0 + ': a land was milled: a Treasure', H.bf(a).includes('Treasure'), H.bf(a));
  fill(g); const off = offered(g);
  check(L0 + ': Divination and ' + d + "'s Hill Giant offered", off.includes('Divination@own') && off.some(x => x.startsWith('Hill Giant@')), off);
  check(L0 + ': not the Forest (cast a spell), not the Grizzly Bears already there', !off.some(x => /^Forest|^Grizzly Bears/.test(x)), off);
  const pick = g.castFromOptions().find(x => x.obj === hg);
  if (pick.mark) pick.mark(); g.cast(pick.obj, pick.info); H.settle();
  check(L0 + ': Hill Giant cast from ' + d + "'s graveyard onto " + a + "'s battlefield", H.bf(a).includes('Hill Giant') && !H.z(d, 'graveyard').includes('Hill Giant'), [H.bf(a), H.z(d, 'graveyard')]);
  check(L0 + ': one spell: Divination no longer offered', !offered(g).includes('Divination@own'), offered(g));
  check(L0 + ': ' + d + ' is offered nothing', offered(H.G(d)).length === 0, offered(H.G(d)));
  g.you.pool.length = 0; noGap(H, L0);
});
row('Locke: the permission ends with the turn; only lands milled: nothing to cast', (H, a, d, e, L0) => {
  const g = H.G(a);
  top(H, a, 'Divination'); top(H, d, 'Forest'); top(H, e, 'Forest');
  mug(H, a); fill(g);
  check(L0 + ': Divination offered this turn', offered(g).includes('Divination@own'), offered(g));
  g.turnSeq = (g.turnSeq || 0) + 1; if (H.t.turnId) H.t.turnNo = (H.t.turnNo || 0) + 1; g.turnKey = (g.turnKey || 0) + 1;
  check(L0 + ': next turn: not offered', !offered(g).includes('Divination@own'), offered(g));
  g.you.pool.length = 0; noGap(H, L0);
});
row('the reading check: Locke is read', (H, a, d, e, L0) => {
  const gaps = L.useGaps(H.def('Locke, Treasure Hunter')).filter(x => x.part === 'words:play_from_zone');
  check(L0 + ': no play_from_zone gap', gaps.length === 0, gaps);
});

console.log(`sim-part-t290: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
