#!/usr/bin/env node
'use strict';
// Part test T226 (rank <= 10000 shard after T217/T219: reanimate, destroy, exile, bounce, control, sacrifice, search, reveal), each a general rule:
//  - effects.js search_library: a "you may search ..." that runList already asked (OPT.askedByRun, ctx.mayAsked) is not asked
//    again by the search itself (the person was asked the same question twice: Solemn Simulacrum, Yavimaya Dryad and 35 more).
// Three seats (me, op, op2). Person rows: each seat casts with scripted answers.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t226-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'];
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
function person(label, fn) {
  try { const H = mk({ me: ALL.concat(BASICS.slice(0, 5)), op: ALL.concat(BASICS.slice(0, 5)), op2: ALL.concat(BASICS.slice(0, 5)) }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const mays = (H, a0, name) => H.asked.slice(a0).filter(x => /^may:/.test(x) && x.includes(name));

// ---- "you may search": asked once ----
for (const s of S) person(`${s} casts Solemn Simulacrum: "you may search" asked once, a basic land onto ${s}'s battlefield tapped`, (H, L) => {
  const a0 = H.asked.length, lands = H.G(s).bf.filter(o => o.def.isLand).length;
  H.cast(s + ':Solemn Simulacrum');
  if (s === 'me') check(L + ': one may question', mays(H, a0, 'Solemn Simulacrum').length === 1, H.asked.slice(a0));   // (op, op2: the AI decides)
  check(L + ': one land onto the battlefield, tapped', H.G(s).bf.filter(o => o.def.isLand).length === lands + 1 && H.G(s).bf.some(o => o.def.isLand && o.tapped), H.bf(s));
  check(L + ': other seats untouched', S.filter(x => x !== s).every(x => !H.G(x).bf.some(o => o.def.isLand)), S.map(x => H.bf(x)));
  noGap(H, L);
});
person('me casts Yavimaya Dryad aimed at op2: asked once, the Forest onto op2\'s battlefield tapped', (H, L) => {
  const a0 = H.asked.length;
  H.cast('me:Yavimaya Dryad', { aim: 'player:op2' });
  check(L + ': one may question', mays(H, a0, 'Yavimaya Dryad').length === 1, H.asked.slice(a0));
  check(L + ': Forest on op2\'s battlefield tapped', H.G('op2').bf.some(o => o.def.name === 'Forest' && o.tapped), H.bf('op2'));
  check(L + ': not on mine or op\'s', !H.G('me').bf.some(o => o.def.isLand) && !H.G('op').bf.some(o => o.def.isLand), [H.bf('me'), H.bf('op')]);
  noGap(H, L);
});
person('me declines Ranger-Captain of Eos\'s search: asked once, nothing searched, library the same', (H, L) => {
  H.ans.may = false; const a0 = H.asked.length, lib = H.z('me', 'library').filter(n => n !== 'Ranger-Captain of Eos').length;
  H.cast('me:Ranger-Captain of Eos');
  check(L + ': one may question', mays(H, a0, 'Ranger-Captain of Eos').length === 1, H.asked.slice(a0));
  check(L + ': no search question', !H.asked.slice(a0).some(x => /^search:/.test(x)), H.asked.slice(a0));
  check(L + ': library unchanged', H.z('me', 'library').length === lib, [H.z('me', 'library').length, lib]);
  noGap(H, L);
});

console.log(`sim-part-t226: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
