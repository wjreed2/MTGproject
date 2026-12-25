#!/usr/bin/env node
'use strict';
// Part test T278: copy shapes held back in the rank <= 10000 list.
//  - destroy: the destroy of a clone's quoted exception ability (707.9b), "target creature with the same name as this creature"
//    (filter.js: the source's name as it is now, which is the copied name): Evil Twin (activated), Callidus Assassin (enters
//    trigger, "up to one other target").
//  - repeat_for_each form 'copy_counted' with a pool: the creature cards in your graveyard with an exception (Grist, the Plague
//    Swarm), your artifact / creature tokens one of each name (Battle for Bretagard), the artifacts the destroy before it destroyed
//    (Red Sun's Twilight; "those tokens" are the copies: haste, exiled at the next end step), the creature cards you own in exile
//    with a memory counter (Altaïr Ibn-La'Ahad: tapped and attacking, exiled at end of combat).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t278-cards.json')).cards;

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
const GRIST = 'Grist, Voracious Larva // Grist, the Plague Swarm';

// ── Evil Twin: 'enter as a copy of any creature on the battlefield, except it has "{U}{B}, {T}: Destroy target creature with
//    the same name as this creature."' ──
row('Evil Twin: a copy of d\'s Hill Giant; its quoted ability destroys e\'s Hill Giant (same name as the copy), not the Serra Angel', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Hill Giant'); H.put(e + ':Serra Angel');
  H.cast(a + ':Evil Twin', { aim: d + ':Hill Giant' });
  const tw = H.G(a).bf.find(o => o.def.name === 'Hill Giant');
  check(L + ': it entered as Hill Giant', !!tw && H.pt(a + ':Hill Giant') === '3/3', H.bf(a));
  tw.sick = false;
  check(L + ': its ability is activated', !!H.activate(a + ':Hill Giant', 0, { pool: ['U', 'B'], aim: e + ':Hill Giant' }));
  check(L + ': e\'s Hill Giant destroyed, the Serra Angel stays', !H.bf(e).includes('Hill Giant') && H.bf(e).includes('Serra Angel'), H.bf(e));
  check(L + ': the twin is tapped and still there', H.bf(a).includes('Hill Giant(T)'), H.bf(a));
  noGap(H, L);
});
row('Evil Twin: with no other creature of the copied name the only legal target is the twin itself (no "other"); never the Serra Angel', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Serra Angel');
  H.cast(a + ':Evil Twin', { aim: d + ':Hill Giant' });
  H.G(a).bf.find(o => o.def.name === 'Hill Giant').sick = false;
  H.G(d).move(H.ref(d + ':Hill Giant').o, 'graveyard'); H.settle();
  H.activate(a + ':Hill Giant', 0, { pool: ['U', 'B'], aim: e + ':Serra Angel' });
  check(L + ': the Serra Angel stays', H.bf(e).includes('Serra Angel'), H.bf(e));
  check(L + ': what was targeted was the twin', !H.log(/targeting/).some(l => /Serra Angel/.test(l)), H.log(/targeting/));
  noGap(H, L);
});

// ── Callidus Assassin: 'enter tapped as a copy of any creature on the battlefield, except it has "When this creature enters,
//    destroy up to one other target creature with the same name as this creature."' ──
row('Callidus Assassin: enters tapped as d\'s Hill Giant and destroys it; e\'s Serra Angel stays; itself stays', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Serra Angel');
  H.cast(a + ':Callidus Assassin', { aim: d + ':Hill Giant' });
  check(L + ': it is a tapped Hill Giant', H.bf(a).includes('Hill Giant(T)'), H.bf(a));
  check(L + ': d\'s Hill Giant destroyed', !H.bf(d).includes('Hill Giant') && H.z(d, 'graveyard').includes('Hill Giant'), H.bf(d));
  check(L + ': e\'s Serra Angel stays', H.bf(e).includes('Serra Angel'), H.bf(e));
  noGap(H, L);
});

// ── Grist, the Plague Swarm −6: "For each creature card in your graveyard, create a token that's a copy of it, except it's a
//    1/1 black and green Insect." ──
row('Grist −6: one 1/1 black and green Insect copy of each creature card in a\'s graveyard; not the instant; not d\'s graveyard', (H, a, d, e, L) => {
  const gr = H.put(a + ':' + GRIST); H.G(a).transform(gr); H.settle(); gr.counters = { loyalty: 7 };
  H.put(a + ':Hill Giant', 'graveyard'); H.put(a + ':Serra Angel', 'graveyard'); H.put(a + ':Murder', 'graveyard'); H.put(d + ':Hill Giant', 'graveyard');
  H.t.active = H.G(a); H.G(a).phase = 'main1';
  H.G(a).activateLoyalty(gr, gr.def.loyaltyAbilities[2]); H.settle();
  const toks = H.G(a).bf.filter(o => o.isToken);
  check(L + ': two tokens, Hill Giant and Serra Angel', toks.length === 2 && toks.some(o => o.def.name === 'Hill Giant') && toks.some(o => o.def.name === 'Serra Angel'), toks.map(o => o.def.name));
  for (const o of toks) { const c = H.G(a).chars(o);
    check(L + ': ' + o.def.name + ' is a 1/1 black and green Insect', c.power === 1 && c.toughness === 1 && String((o.def.colors || []).slice().sort()) === 'B,G' && (o.def.subtypes || []).join() === 'Insect', [c.power, c.toughness, o.def.colors, o.def.subtypes]); }
  check(L + ': the Serra Angel copy keeps flying', [...H.G(a).chars(toks.find(o => o.def.name === 'Serra Angel')).keywords].includes('flying'));
  check(L + ': the cards stay in the graveyard', H.z(a, 'graveyard').includes('Hill Giant') && H.z(a, 'graveyard').includes('Serra Angel'));
  check(L + ': d made nothing', !H.G(d).bf.some(o => o.isToken));
  noGap(H, L);
});

// ── Battle for Bretagard III: "Choose any number of artifact tokens and/or creature tokens you control with different names.
//    For each of them, create a token that's a copy of it." ──
row('Battle for Bretagard III: one copy of each token name a controls (two Soldiers: one copy); not the Hill Giant; not d\'s tokens', (H, a, d, e, L) => {
  const sg = H.put(a + ':Battle for Bretagard');
  H.cast(a + ':Raise the Alarm'); H.cast(d + ':Raise the Alarm'); H.put(a + ':Hill Giant');
  H.G(a)._lore(sg); H.settle();
  const before = H.G(a).bf.filter(o => o.isToken).map(o => o.def.name).sort();
  check(L + ': before III: Human Warrior, Elf Warrior, two Soldiers', before.join() === 'Elf Warrior,Human Warrior,Soldier,Soldier', before);
  H.G(a)._lore(sg); H.settle();
  const after = H.G(a).bf.filter(o => o.isToken).map(o => o.def.name).sort();
  check(L + ': after III: one more of each name', after.join() === 'Elf Warrior,Elf Warrior,Human Warrior,Human Warrior,Soldier,Soldier,Soldier', after);
  check(L + ': one Hill Giant (nontoken not copied)', H.bf(a).filter(n => n === 'Hill Giant').length === 1, H.bf(a));
  check(L + ': d still has two tokens', H.G(d).bf.filter(o => o.isToken).length === 2, H.bf(d));
  check(L + ': the Saga is sacrificed', !H.bf(a).includes('Battle for Bretagard'), H.bf(a));
  noGap(H, L);
});

// ── Red Sun's Twilight: "Destroy up to X target artifacts. If X is 5 or more, for each artifact destroyed this way, create a
//    token that's a copy of it. Those tokens gain haste. Exile them at the beginning of the next end step." ──
row('Red Sun\'s Twilight X=5: d\'s and e\'s artifacts destroyed, a gets a hasty copy of each, exiled at a\'s end step', (H, a, d, e, L) => {
  H.put(d + ':Mind Stone'); H.put(d + ':Treasure Map'); H.put(e + ':Sol Ring');
  H.cast(a + ":Red Sun's Twilight", { x: 5 });
  check(L + ': destroyed', !H.bf(d).length && !H.bf(e).length && H.z(d, 'graveyard').includes('Mind Stone') && H.z(e, 'graveyard').includes('Sol Ring'), [H.bf(d), H.bf(e)]);
  const toks = H.G(a).bf.filter(o => o.isToken);
  check(L + ': three copies under a', toks.map(o => o.def.name).sort().join() === 'Mind Stone,Sol Ring,Treasure Map', toks.map(o => o.def.name));
  check(L + ': with haste', toks.every(o => [...H.G(a).chars(o).keywords].includes('haste')));
  H.turn(a, {});
  check(L + ': gone after the end step', !H.G(a).bf.some(o => o.isToken), H.bf(a));
  noGap(H, L);
});
row('Red Sun\'s Twilight X=4: destroyed, no copies', (H, a, d, e, L) => {
  H.put(d + ':Mind Stone'); H.put(e + ':Sol Ring');
  H.cast(a + ":Red Sun's Twilight", { x: 4 });
  check(L + ': destroyed', !H.bf(d).length && !H.bf(e).length, [H.bf(d), H.bf(e)]);
  check(L + ': no token', !H.G(a).bf.some(o => o.isToken), H.bf(a));
  noGap(H, L);
});

// ── Altaïr Ibn-La'Ahad: "Whenever Altaïr attacks, exile up to one target Assassin creature card from your graveyard with a
//    memory counter on it. Then for each creature card you own in exile with a memory counter on it, create a tapped and attacking
//    token that's a copy of it. Exile those tokens at end of combat." ──
row('Altaïr: a tapped and attacking copy of the exiled Hill Giant with a memory counter (not the Serra Angel without one); exiled at end of combat', (H, a, d, e, L) => {
  H.put(a + ":Altaïr Ibn-La'Ahad"); const hg = H.put(a + ':Hill Giant', 'exile'); hg.counters = { memory: 1 }; H.put(a + ':Serra Angel', 'exile');
  const dx = H.put(d + ':Hill Giant', 'exile'); dx.counters = { memory: 1 };
  let mid = null; H.turn(a, { attack: [[a + ":Altaïr Ibn-La'Ahad", d]], main2: () => { mid = H.bf(a); } });
  check(L + ': d took 3 + 3', H.G(d).you.life === 34, H.life());
  check(L + ': e took nothing', H.G(e).you.life === 40, H.life());
  check(L + ': the token is gone after combat', mid && mid.join() === "Altaïr Ibn-La'Ahad(T)", mid);
  check(L + ': the cards stay in exile', H.z(a, 'exile').includes('Hill Giant') && H.z(a, 'exile').includes('Serra Angel'));
  check(L + ': one copy made (only a\'s own card with the counter)', H.log(/create a token copy/).length === 1, H.log(/create a token copy/));
  noGap(H, L);
});

console.log(`sim-part-t278: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
