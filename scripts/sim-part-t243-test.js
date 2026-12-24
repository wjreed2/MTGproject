#!/usr/bin/env node
'use strict';
// Part test T243 (shard-T232 shared wordings), each a general rule:
//  - read/scry.js 'arrange': "look at the top N / X cards of your library, then put them back in any order" filed as op scry
//    (Sage Owl, Soothsaying): the looker orders them on top (401.4); no scry, no scry event; Kenessos's "scry plus one" does not apply.
//  - read/scry.js 'more': "You may look at an additional two cards each time you surveil" (Enhanced Surveillance): each surveil of its
//    controller looks at that many more; other players' surveils do not.
//  - read/cant_lose.js condOwn + read/branch.js self_on_creature: "As long as this Equipment is attached to a creature, you don't lose
//    the game for having 0 or less life" with no condition in the data (Pact Weapon): the words' own condition.
//  - cards.js: "When you have N or more life, …" filed under lifegain is a state trigger (603.8; Rune-Tail flips).
//  - cards.js: "Whenever you win a coin flip, …" filed under counter_placed is the coin-flip event (Chance Encounter).
//  - read/trigger_counter_placed.js headOf: a reminder in parentheses inside the head is not part of it ("whenever you get one or
//    more {E} (energy counters)", Fabrication Module, Territorial Gorger).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const F = require('../engine2/sim/filter');
const cards = require(path.join(__dirname, 'fixtures/parts/t243-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x3' : n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const lib = (H, s) => H.G(s).you.library;
// the library's top cards made known: the named cards (from the library) first, in that order
const stack = (H, s, names) => { const L = lib(H, s); const os = names.map(n => L.find(o => o.def.name === n && !names.slice(0, 0).includes(o))); for (const o of os) L.splice(L.indexOf(o), 1); L.unshift(...os); return os; };
const scries = H => { const n = { k: 0 }; for (const g of H.t.games) { const em = g.emit.bind(g); g.emit = (ev, x) => { if (ev === 'scry_or_surveil') n.k++; return em(ev, x); }; } return n; };

// -- Sage Owl: "When this creature enters, look at the top four cards of your library, then put them back in any order." --
row('Sage Owl: its controller orders the top four (the AI puts the best first); same four cards, nothing to the bottom, no scry event', (H, a, d, e, L) => {
  const top = stack(H, a, ['Consider', 'Opt', 'Hill Giant', 'Shock']);
  const below = lib(H, a)[4], n = scries(H), dTop = lib(H, d).slice(0, 4);
  let asked = null; const g = H.G(a), co = g.pilot.chooseOrder; g.pilot.chooseOrder = (gg, cs, w) => { asked = { cs: cs.map(o => o.def.name), w, who: gg === g }; return cs.slice().reverse(); };
  H.cast(a + ':Sage Owl');
  g.pilot.chooseOrder = co;
  check(L + ': the controller was asked to order the top four of its own library', asked && asked.who && asked.w === 'library_top' && asked.cs.join() === top.map(o => o.def.name).join(), asked);
  check(L + ': the four are back on top in the chosen order', lib(H, a).slice(0, 4).map(o => o.def.name).join() === top.map(o => o.def.name).reverse().join(), lib(H, a).slice(0, 5).map(o => o.def.name));
  check(L + ': the fifth card is unchanged', lib(H, a)[4] === below);
  check(L + ': no scry event', n.k === 0, n.k);
  check(L + ': the other libraries are untouched', lib(H, d).slice(0, 4).every((o, i) => o === dTop[i]));
  noGap(H, L);
});

// -- Soothsaying: "{X}: Look at the top X cards of your library, then put them back in any order." --
row('Soothsaying: X = 3 orders exactly the top three; Kenessos ("scry that many plus one") does not make it four', (H, a, d, e, L) => {
  H.put(a + ':Soothsaying'); H.put(a + ':Kenessos, Priest of Thassa');
  const top = stack(H, a, ['Consider', 'Opt', 'Shock']), fourth = lib(H, a)[3], n = scries(H);
  let asked = null; const g = H.G(a); g.pilot.chooseOrder = (gg, cs) => { asked = cs.map(o => o.def.name); return [cs[2], cs[0], cs[1]]; };
  const r = H.activate(a + ':Soothsaying', 1, { pool: ['U', 'U', 'U'], x: 3 });
  check(L + ': activated', r === true, r);
  check(L + ': three cards ordered', asked && asked.length === 3, asked);
  check(L + ': new order Shock, Consider, Opt', lib(H, a).slice(0, 3).map(o => o.def.name).join() === [top[2], top[0], top[1]].map(o => o.def.name).join(), lib(H, a).slice(0, 4).map(o => o.def.name));
  check(L + ': the fourth card is unchanged', lib(H, a)[3] === fourth);
  check(L + ': no scry event', n.k === 0, n.k);
  noGap(H, L);
});

// -- Enhanced Surveillance: "You may look at an additional two cards each time you surveil." --
row('Enhanced Surveillance: its controller\'s surveil 1 looks at three; another player\'s surveil 1 looks at one', (H, a, d, e, L) => {
  H.put(a + ':Enhanced Surveillance');
  stack(H, a, ['Shock', 'Opt', 'Hill Giant']); stack(H, d, ['Shock', 'Opt', 'Hill Giant']);
  const seen = {}; for (const s of [a, d]) { const g = H.G(s); g.pilot.chooseSurveil = (gg, cs) => { seen[s] = cs.map(o => o.def.name); return cs.slice(); }; g.pilot.chooseScry = g.pilot.chooseSurveil; }
  const ev = {}; for (const s of [a, d]) { const g = H.G(s), em = g.emit.bind(g); g.emit = (x, v) => { if (x === 'scry_or_surveil') ev[s] = v.n; return em(x, v); }; }
  const gyA = H.z(a, 'graveyard').length, gyD = H.z(d, 'graveyard').length;
  H.cast(a + ':Consider'); H.cast(d + ':Consider');
  // (T298: origin's T224 reader looks at the extra cards inside the surveil; the event keeps the printed surveil 1)
  check(L + ': its controller surveils with three cards looked at', (seen[a] || []).length === 3 && ev[a] === 1, [seen, ev]);
  check(L + ': the other player looks at one', (seen[d] || []).length === 1 && ev[d] === 1, [seen, ev]);
  check(L + ': its controller\'s graveyard got the three cards and Consider', H.z(a, 'graveyard').length - gyA === 4, H.z(a, 'graveyard'));
  check(L + ': the other\'s graveyard got one card and Consider', H.z(d, 'graveyard').length - gyD === 2, H.z(d, 'graveyard'));
  check(L + ': the static alone does nothing on its own', H.z(e, 'graveyard').length === 0);
  noGap(H, L);
});

// -- Pact Weapon: "As long as this Equipment is attached to a creature, you don't lose the game for having 0 or less life." --
row('Pact Weapon: attached to a creature its controller stays in at 0 life; unattached, it loses; an opponent at 0 still loses', (H, a, d, e, L) => {
  const pw = H.put(a + ':Pact Weapon'), gi = H.put(a + ':Hill Giant');
  pw.attachedTo = gi; H.G(a).dirty();
  H.G(a).you.life = 0; H.G(d).you.life = 0;
  for (const g of H.t.games) g.sba();
  H.settle();
  check(L + ': the controller is still in at 0 life', !H.G(a).eliminated, H.life());
  check(L + ': the opponent at 0 life lost', !!H.G(d).eliminated, H.life());
  pw.attachedTo = null; H.G(a).dirty(); H.G(a).sba(); H.settle();
  check(L + ': unattached, the controller loses', !!H.G(a).eliminated, H.life());
  check(L + ': the third seat is still in', !H.G(e).eliminated);
  noGap(H, L);
});

// -- Rune-Tail, Kitsune Ascendant: "When you have 30 or more life, flip Rune-Tail." --
row('Rune-Tail: flips when its controller has 30 life, not when an opponent has 30', (H, a, d, e, L) => {
  // (Commander life starts at 40: its controller is put at 20 first)
  H.G(a).you.life = 20;
  const rt = H.put(a + ':Rune-Tail, Kitsune Ascendant');
  for (const g of H.t.games) g.sba(); H.settle();
  check(L + ': not flipped at 20 life', !rt.flipped, rt.def.name);
  H.G(d).you.life = 35; for (const g of H.t.games) g.sba(); H.settle();
  check(L + ': not flipped by an opponent\'s life', !rt.flipped, rt.def.name);
  H.G(a).you.life = 30; H.G(a).sba(); H.settle();
  check(L + ': flipped at 30 life', !!rt.flipped, { name: rt.def.name, flipped: rt.flipped });
  noGap(H, L);
});

// -- Chance Encounter: "Whenever you win a coin flip, put a luck counter on this enchantment." --
row('Chance Encounter: a luck counter for each coin flip its controller wins; none for a lost flip or another player\'s win', (H, a, d, e, L) => {
  const ce = H.put(a + ':Chance Encounter');
  const flip = (s, win) => { const g = H.G(s), r = g.rng; g.rng = () => (win ? 0 : 0.99); F.flipCoins(g, {}, null, {}); g.rng = r; H.settle(); };
  flip(a, true);
  check(L + ': one luck counter after a won flip', (ce.counters || {}).luck === 1, ce.counters);
  flip(a, false); flip(d, true);
  check(L + ': still one after a lost flip and an opponent\'s won flip', (ce.counters || {}).luck === 1, ce.counters);
  noGap(H, L);
});

// -- Fabrication Module / Territorial Gorger: "Whenever you get one or more {E} (energy counters), …" --
row('Fabrication Module: getting energy puts a +1/+1 counter on its controller\'s creature; an opponent\'s energy does not', (H, a, d, e, L) => {
  H.put(a + ':Fabrication Module'); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  H.G(d).givePlayerCounter('energy', 2); H.settle();
  check(L + ': no counter from an opponent\'s energy', H.ctr(a + ':Hill Giant') === 0 && H.ctr(d + ':Hill Giant') === 0);
  H.G(a).givePlayerCounter('energy', 2); H.settle();
  check(L + ': its controller\'s Hill Giant gets one +1/+1 counter', H.ctr(a + ':Hill Giant') === 1, H.ctr(a + ':Hill Giant'));
  check(L + ': the opponent\'s Hill Giant gets none', H.ctr(d + ':Hill Giant') === 0);
  noGap(H, L);
});
row('Territorial Gorger: +2/+2 until end of turn each time its controller gets energy', (H, a, d, e, L) => {
  H.put(a + ':Territorial Gorger');
  H.G(d).givePlayerCounter('energy', 1); H.settle();
  check(L + ': unchanged by an opponent\'s energy', H.pt(a + ':Territorial Gorger') === '2/2', H.pt(a + ':Territorial Gorger'));
  H.G(a).givePlayerCounter('energy', 2); H.settle();
  check(L + ': 4/4 after its controller gets energy', H.pt(a + ':Territorial Gorger') === '4/4', H.pt(a + ':Territorial Gorger'));
  noGap(H, L);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
