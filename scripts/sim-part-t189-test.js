#!/usr/bin/env node
'use strict';
// Part test T189 (single cards from ranks 2501-5000 of the top 5000), each a general rule:
//  - read/play_from_zone.js onceLandOrCast + read/modal.js: "Once during each of your turns, you may play a land from your
//    graveyard or cast a <kinds> spell [with mana value N or less] from your graveyard. If you do, it gains "<ability>"." filed as
//    two modes (Serra Paragon): one standing permission, once in each of your turns whichever was used, only on your turn; the
//    granted ability (the grant_ability beside it, rules.js gainOf) goes on the land played or the permanent cast that way and
//    stays with it (Game#_entered, obj.gained): when it is put into a graveyard from the battlefield, exile it and its
//    controller gains 2 life.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t189-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts || {})); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const lifeOf = (H, s) => H.G(s).you.life;
const castGy = (H, s, name) => {   // cast `name` from s's graveyard through the standing permission (Game#castFromOptions)
  const g = H.G(s), was = H.t.active; H.t.active = g; g.phase = 'main1';
  for (const m of 'WUBRG'.split('').flatMap(c => Array(4).fill(c)).concat(['C', 'C', 'C'])) g.you.pool.push(m);
  const op = g.castFromOptions().find(x => x.obj.def.name === name);
  if (op) { op.mark(); g.cast(op.obj, op.info); }
  g.you.pool.length = 0; H.settle(); H.t.active = was; return !!op;
};
const gyNames = (H, s) => { const g = H.G(s); for (const m of 'WUBRG'.split('').flatMap(c => Array(4).fill(c))) g.you.pool.push(m); const r = g.castFromOptions().map(x => x.obj.def.name); g.you.pool.length = 0; return r; };
const setTurn = (H, s) => { H.t.active = H.G(s); for (const x of S) H.G(x).phase = x === s ? 'main1' : 'opp'; };

row('Serra Paragon: cast a permanent spell with mana value 3 or less from your graveyard; it gains the dies trigger', (H, a, d, e, L) => {
  H.put(a + ':Serra Paragon'); H.put(a + ':Savannah Lions', 'graveyard'); H.put(a + ':Hill Giant', 'graveyard'); H.put(a + ':Lightning Bolt', 'graveyard'); H.put(d + ':Centaur Courser', 'graveyard');
  setTurn(H, a);
  const opts = gyNames(H, a);
  check(L + ': Savannah Lions (mv 1 permanent) offered', opts.includes('Savannah Lions'), opts);
  check(L + ': Hill Giant (mv 4) and Lightning Bolt (instant) not offered', !opts.includes('Hill Giant') && !opts.includes('Lightning Bolt'), opts);
  check(L + ': d has no permission', !gyNames(H, d).includes('Centaur Courser'), gyNames(H, d));
  check(L + ': cast', castGy(H, a, 'Savannah Lions'), H.z(a, 'graveyard'));
  check(L + ': Savannah Lions on a\'s battlefield', H.bf(a).includes('Savannah Lions'), H.bf(a));
  setTurn(H, a);
  check(L + ': once each turn: nothing more offered this turn', gyNames(H, a).length === 0 && !H.G(a).gyLands().length, gyNames(H, a));
  const la = lifeOf(H, a), ld = lifeOf(H, d), le = lifeOf(H, e);
  const lions = H.ref(a + ':Savannah Lions').o; H.G(a).move(lions, 'graveyard'); H.settle();
  check(L + ': it died: exiled', H.z(a, 'exile').includes('Savannah Lions') && !H.z(a, 'graveyard').includes('Savannah Lions'), [H.z(a, 'graveyard'), H.z(a, 'exile')]);
  check(L + ': a gains 2 life; d and e do not', lifeOf(H, a) === la + 2 && lifeOf(H, d) === ld && lifeOf(H, e) === le, H.life());
  noGap(H, L);
});
row('Serra Paragon: play a land from your graveyard (uses the turn\'s permission); the land carries the trigger; not on another player\'s turn', (H, a, d, e, L) => {
  H.put(a + ':Serra Paragon'); H.put(a + ':Forest', 'graveyard'); H.put(a + ':Savannah Lions', 'graveyard');
  setTurn(H, d);
  check(L + ': on d\'s turn nothing is offered to a', gyNames(H, a).length === 0 && !H.G(a).gyLands().length, gyNames(H, a));
  setTurn(H, a);
  const lands = H.G(a).gyLands().map(o => o.def.name);
  check(L + ': Forest offered from the graveyard', lands.includes('Forest'), lands);
  const fo = H.G(a).gyLands().find(o => o.def.name === 'Forest'); H.G(a).playLand(fo); H.settle();
  check(L + ': Forest on the battlefield', H.bf(a).some(n => /^Forest/.test(n)), H.bf(a));
  check(L + ': the spell permission is used up too', gyNames(H, a).length === 0, gyNames(H, a));
  const la = lifeOf(H, a), ld = lifeOf(H, d);
  const f = H.ref(a + ':Forest').o; H.G(a).move(f, 'graveyard'); H.settle();
  check(L + ': Forest put into the graveyard: exiled', H.z(a, 'exile').includes('Forest'), [H.z(a, 'graveyard'), H.z(a, 'exile')]);
  check(L + ': a gains 2 life, d does not', lifeOf(H, a) === la + 2 && lifeOf(H, d) === ld, H.life());
  H.turn(a, {}); setTurn(H, a);
  check(L + ': next turn of a: offered again', gyNames(H, a).includes('Savannah Lions'), gyNames(H, a));
  noGap(H, L);
});
row('Serra Paragon: a permanent that did not come this way has no trigger; the granted trigger stays after Serra Paragon leaves', (H, a, d, e, L) => {
  const sp = H.put(a + ':Serra Paragon'); H.put(a + ':Savannah Lions', 'graveyard'); H.put(a + ':Raging Goblin');
  setTurn(H, a); castGy(H, a, 'Savannah Lions');
  H.G(a).move(sp, 'graveyard'); H.settle();
  const la = lifeOf(H, a);
  const rg = H.ref(a + ':Raging Goblin').o; H.G(a).move(rg, 'graveyard'); H.settle();
  check(L + ': Raging Goblin stays in the graveyard, no life', H.z(a, 'graveyard').includes('Raging Goblin') && lifeOf(H, a) === la, [H.z(a, 'graveyard'), H.life()]);
  const lions = H.ref(a + ':Savannah Lions').o; H.G(a).move(lions, 'graveyard'); H.settle();
  check(L + ': Savannah Lions still exiled with 2 life after Paragon left', H.z(a, 'exile').includes('Savannah Lions') && lifeOf(H, a) === la + 2, [H.z(a, 'exile'), H.life()]);
  noGap(H, L);
});

console.log(`sim-part-t189: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
