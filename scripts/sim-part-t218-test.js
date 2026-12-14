#!/usr/bin/env node
'use strict';
// Part test T218 (top-10000 cards, the mixed shard), each a general rule:
//  - read/modal.js readChoice: an "A or B" choice filed as modes, chosen as it resolves (608.2d):
//    "<cost>: Choose hexproof or indestructible. Creatures you control gain that ability" (the cost prefix of an activated
//    ability no longer hides the choice: Linvala, Shield of Sea Gate); "target creature loses <kw> or <kw> until end of turn"
//    (Urborg: one target, the lost ability chosen on resolution); "Choose <type> or <type>. ... the chosen type" (Winding Way).
//  - read/modal.js: "The owner of target nonland permanent puts it on their choice of the top or bottom of their library"
//    filed as two tucks: one tuck, its owner chooses (Moonsnare Prototype's channel).
//  - read/choose.js 'spared_may' + filter.js "not chosen this way": "You may choose a creature. ~ deals 3 damage to each creature
//    not chosen this way" (Thunderwave; pilot.chooseSparedAny, the person asked). 'deck': Rasaad's cut Background reminder.
//  - read/remove_counter.js 'own_one' ("remove a counter from a creature or planeswalker you control": one chosen, any kind;
//    Sanctuary Warden) and 'own_n' ("a +1/+1 counter from each of two creatures you control": exactly two or none; Dyadrine).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t218-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const onTop = (H, s, names) => { const g = H.G(s), L = g.you.library; for (const nm of names.slice().reverse()) { const o = H.find(s + ':' + nm); g.move(o, 'library'); L.splice(L.indexOf(o), 1); L.unshift(o); } };

// -- Linvala, Shield of Sea Gate: "Sacrifice Linvala: Choose hexproof or indestructible. Creatures you control gain that ability until end of turn." --
for (const [k, kw] of [[0, 'hexproof'], [1, 'indestructible']]) row(`Linvala: sacrificed, ${kw} chosen: a's creatures gain it, d's do not`, (H, a, d, e, L) => {
  H.put(a + ':Linvala, Shield of Sea Gate'); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  H.G(a).pilot.chooseModes = () => [k];
  const rec = H.def('Linvala, Shield of Sea Gate').activated.findIndex(r => /Sacrifice/.test(r.text || (r.a && r.a.text) || ''));
  check(L + ': activated', H.activate(a + ':Linvala, Shield of Sea Gate', rec < 0 ? 0 : rec) === true);
  check(L + ': Linvala in the graveyard', H.z(a, 'graveyard').includes('Linvala, Shield of Sea Gate'), H.z(a, 'graveyard'));
  check(L + `: a's Hill Giant has ${kw}`, H.kws(a + ':Hill Giant').includes(kw), H.kws(a + ':Hill Giant'));
  check(L + ': and not the other one', !H.kws(a + ':Hill Giant').includes(k ? 'hexproof' : 'indestructible'));
  check(L + `: d's Hill Giant does not`, !H.kws(d + ':Hill Giant').includes(kw), H.kws(d + ':Hill Giant'));
  noGap(H, L);
});

// -- Urborg: "{T}: Target creature loses first strike or swampwalk until end of turn." --
row('Urborg: d\'s first striker targeted, first strike chosen: it loses first strike; e\'s keeps it', (H, a, d, e, L) => {
  H.put(a + ':Urborg'); const yk = H.put(d + ':Youthful Knight'); H.put(e + ':Youthful Knight');
  H.G(a).pilot.chooseModes = () => [0];
  const rec = H.def('Urborg').activated.findIndex(r => /loses/.test(r.text || ''));
  check(L + ': activated', H.activate(a + ':Urborg', rec < 0 ? 0 : rec, { aim: yk }) === true);
  check(L + ': d\'s Knight lost first strike', !H.kws(d + ':Youthful Knight').includes('first strike'), H.kws(d + ':Youthful Knight'));
  check(L + ': e\'s Knight kept it', H.kws(e + ':Youthful Knight').includes('first strike'), H.kws(e + ':Youthful Knight'));
  noGap(H, L);
});
row('Urborg: swampwalk chosen: the first striker keeps first strike', (H, a, d, e, L) => {
  H.put(a + ':Urborg'); const yk = H.put(d + ':Youthful Knight');
  H.G(a).pilot.chooseModes = () => [1];
  const rec = H.def('Urborg').activated.findIndex(r => /loses/.test(r.text || ''));
  check(L + ': activated', H.activate(a + ':Urborg', rec < 0 ? 0 : rec, { aim: yk }) === true);
  check(L + ': d\'s Knight still has first strike', H.kws(d + ':Youthful Knight').includes('first strike'), H.kws(d + ':Youthful Knight'));
  noGap(H, L);
});

// -- Moonsnare Prototype: "Channel — {4}{U}, Discard this card: The owner of target nonland permanent puts it on their choice of the top or bottom of their library." --
for (const top of [true, false]) row(`Moonsnare Prototype channel: d's permanent; its owner d chooses ${top ? 'top' : 'bottom'}`, (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant'); const g = H.G(a), o = H.find(a + ':Moonsnare Prototype'); g.move(o, 'hand');
  let asked = null; H.G(d).pilot.tuckOnTop = (gg) => { asked = gg; return top; };
  H.G(a).pilot.tuckOnTop = () => { asked = 'a'; return !top; };
  H.aim(g, hg); const rec = o.def.handAbilities[0], was = H.t.active; H.t.active = g;
  for (const m of ['U', 'U', 'U', 'U', 'U']) g.you.pool.push(m);
  const info = g.handActivatable(o, rec); check(L + ': activatable from the hand', !!info);
  if (info) g.activateFromHand(o, rec, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check(L + ': Moonsnare discarded', H.z(a, 'graveyard').includes('Moonsnare Prototype'), H.z(a, 'graveyard'));
  check(L + ': d was the one asked', asked === H.G(d), asked && asked.name);
  const Lb = H.G(d).you.library;
  check(L + `: Hill Giant on the ${top ? 'top' : 'bottom'} of d's library`, (top ? Lb[0] : Lb[Lb.length - 1]) === hg, Lb.indexOf(hg));
  check(L + ': not in a\'s library', !H.G(a).you.library.includes(hg));
  noGap(H, L);
});

// -- Winding Way: "Choose creature or land. Reveal the top four cards of your library. Put all cards of the chosen type revealed this way into your hand and the rest into your graveyard." --
for (const [k, want] of [[0, ['Hill Giant', 'Youthful Knight']], [1, ['Forest', 'Island']]]) row(`Winding Way: ${k ? 'land' : 'creature'} chosen`, (H, a, d, e, L) => {
  onTop(H, a, ['Hill Giant', 'Forest', 'Youthful Knight', 'Island']);
  if (!H.find(a + ':Winding Way', ['hand'])) H.put(a + ':Winding Way', 'hand');
  const hand0 = H.z(a, 'hand').length; H.G(a).pilot.chooseModes = () => [k];
  H.cast(a + ':Winding Way');
  const hand = H.z(a, 'hand'), gy = H.z(a, 'graveyard');
  check(L + ': the two of the chosen type to hand', want.every(x => hand.includes(x)) && hand.length === hand0 + 1, hand);
  const rest = ['Hill Giant', 'Forest', 'Youthful Knight', 'Island'].filter(x => !want.includes(x));
  check(L + ': the other two to the graveyard', rest.every(x => gy.includes(x)), gy);
  check(L + ': d\'s library untouched', H.G(d).you.library.length === H.G(e).you.library.length);
  noGap(H, L);
});

// -- Thunderwave: "Roll a d20. 1-9 | 3 damage to each creature. 10-19 | You may choose a creature. Thunderwave deals 3 damage to each creature not chosen this way. 20 | ..." --
const rig = (H, s, r) => { const g = H.G(s), q = [r], r0 = g.rng; g.rng = () => (q.length ? q.shift() : r0()); };
row('Thunderwave rolls 11: a\'s chosen Hill Giant survives; every other creature is dealt 3', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Youthful Knight'); H.put(d + ':Hill Giant'); H.put(e + ':Youthful Knight');
  let cands = null; H.G(a).pilot.chooseSparedAny = (g, c) => { cands = c; return c.find(o => o.def.name === 'Hill Giant' && (o.home || g) === H.G(a)); };
  rig(H, a, 0.5); H.cast(a + ':Thunderwave');
  check(L + ': a chose among every creature (4)', cands && cands.length === 4, cands && cands.length);
  check(L + ': a\'s Hill Giant survives, undamaged', n(H, a, /Hill Giant/) === 1 && !(H.ref(a + ':Hill Giant').o.damage), H.bf(a));
  check(L + ': a\'s Knight, d\'s Giant, e\'s Knight die', n(H, a, /Knight/) + n(H, d, /Giant/) + n(H, e, /Knight/) === 0, [H.bf(a), H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Thunderwave rolls 11, no creature chosen: all are dealt 3; rolls 1: all are dealt 3 and nobody is asked', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  H.G(a).pilot.chooseSparedAny = () => null;
  rig(H, a, 0.5); H.cast(a + ':Thunderwave');
  check(L + ': both Giants die', n(H, a, /Giant/) + n(H, d, /Giant/) === 0, [H.bf(a), H.bf(d)]);
  noGap(H, L);
  H.put(a + ':Youthful Knight'); let asked = false; H.G(a).pilot.chooseSparedAny = () => { asked = true; return null; };
  H.G(a).move(H.find(a + ':Thunderwave', ['graveyard']), 'hand'); rig(H, a, 0); H.cast(a + ':Thunderwave');
  check(L + ': roll 1: the Knight dies, no choice asked', n(H, a, /Knight/) === 0 && !asked, H.bf(a));
});
{ const L = 'Thunderwave rolls 11 on the person\'s seat: asked to choose (may choose none), the choice spared';
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('me:Youthful Knight'); H.put('op:Hill Giant'); H.ans.keep = 'Youthful Knight';
    rig(H, 'me', 0.5); H.cast('me:Thunderwave');
    check(L + ': asked', H.asked.some(q => /^keep: .*may choose a creature/.test(q)), H.asked);
    check(L + ': my Knight survives, op\'s Giant dies', n(H, 'me', /Knight/) === 1 && n(H, 'op', /Giant/) === 0, [H.bf('me'), H.bf('op')]);
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); } }

// -- Rasaad yn Bashir: "Choose a Background" (702.124k, deck building; the data cuts its reminder): nothing to do in play --
row('Rasaad yn Bashir: the Background reminder is read as deck building, no gap', (H, a, d, e, L) => {
  H.cast(a + ':Rasaad yn Bashir');
  check(L + ': on the battlefield', n(H, a, /Rasaad/) === 1, H.bf(a));
  const ch = H.def('Rasaad yn Bashir').abilities.flatMap(x => x.effects || []).filter(x => x.op === 'choose');
  check(L + ': the choose step is read as deck building', ch.length === 1 && ch[0].rd && ch[0].rd.form === 'deck', ch.map(x => x.rd));
  noGap(H, L);
});

// -- Sanctuary Warden: enters with two shield counters; "Whenever this creature enters or attacks, you may remove a counter from a creature or planeswalker you control. If you do, draw a card and create a 1/1 Citizen." --
for (const yes of [true, false]) row(`Sanctuary Warden enters, ${yes ? 'removes' : 'declines'}`, (H, a, d, e, L) => {
  H.G(a).pilot.chooseMay = () => yes; H.put(a + ':Sanctuary Warden', 'hand');
  const lib0 = H.G(a).you.library.length; H.cast(a + ':Sanctuary Warden');
  check(L + `: Warden has ${yes ? 1 : 2} shield counter(s)`, H.ctr(a + ':Sanctuary Warden', 'shield') === (yes ? 1 : 2), H.ctr(a + ':Sanctuary Warden', 'shield'));
  check(L + `: ${yes ? 'one card drawn' : 'no card drawn'}`, H.G(a).you.library.length === lib0 - (yes ? 1 : 0));
  check(L + `: ${yes ? 'a Citizen for a' : 'no Citizen'}`, n(H, a, /Citizen/) === (yes ? 1 : 0), H.bf(a));
  check(L + ': none for d or e', n(H, d, /Citizen/) + n(H, e, /Citizen/) === 0);
  noGap(H, L);
});
row('Sanctuary Warden: a counter of d\'s creature is never taken', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant'); H.G(d).addCounter(hg, '+1/+1', 1);
  const w = H.put(a + ':Sanctuary Warden'); for (const k of Object.keys(w.counters || {})) w.counters[k] = 0;
  H.G(a).pilot.chooseMay = () => true; H.G(a).move(w, 'hand'); H.G(a).move(w, 'battlefield'); H.settle();
  check(L + ': d\'s Hill Giant keeps its counter', H.ctr(d + ':Hill Giant') === 1);
  noGap(H, L);
});

// -- Dyadrine: "Whenever you attack, you may remove a +1/+1 counter from each of two creatures you control. If you do, draw a card and create a 2/2 Robot." --
for (const [two, yes] of [[true, true], [true, false], [false, true]]) row(`Dyadrine: ${two ? 'two' : 'one'} creature(s) with a counter, ${yes ? 'yes' : 'no'}`, (H, a, d, e, L) => {
  H.cast(a + ':Dyadrine, Synthesis Amalgam', { x: 0 }); const dy = H.ref(a + ':Dyadrine, Synthesis Amalgam').o, hg = H.put(a + ':Hill Giant'); dy.sick = false;
  dy.counters = {}; H.G(a).addCounter(dy, '+1/+1', 2); if (two) H.G(a).addCounter(hg, '+1/+1', 1);
  H.G(a).pilot.chooseMay = () => yes;
  const lib0 = H.G(a).you.library.length;
  H.turn(a, { attack: [[a + ':Hill Giant', d]] });
  const did = two && yes;
  check(L + `: counters ${did ? 'removed (1 and 0 left)' : 'kept'}`, H.ctr(a + ':Dyadrine, Synthesis Amalgam') === (did ? 1 : 2) && H.ctr(a + ':Hill Giant') === (did ? 0 : two ? 1 : 0), [H.ctr(a + ':Dyadrine, Synthesis Amalgam'), H.ctr(a + ':Hill Giant')]);
  check(L + `: ${did ? 'a Robot' : 'no Robot'}`, n(H, a, /Robot/) === (did ? 1 : 0), H.bf(a));
  check(L + `: draws ${did ? 2 : 1} in the turn (draw step${did ? ' + Dyadrine' : ''})`, lib0 - H.G(a).you.library.length === (did ? 2 : 1), lib0 - H.G(a).you.library.length);
  noGap(H, L);
});

console.log(`sim-part-t218: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
