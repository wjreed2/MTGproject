#!/usr/bin/env node
'use strict';
// Part test T245 (rank <= 10000 shard T229: reanimate / destroy / reveal wordings), each a general rule; the spell rows are
// played on three seats: the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t245-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Plains x12', 'Forest x12']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function me(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const toGy = (H, s, name) => H.put(s + ':' + name, 'graveyard');
const toTop = (H, s, name) => { const o = H.find(s + ':' + name); const g = H.G(s); g.move(o, 'library'); const L = g.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); return o; };

// -- Aberrant Return: "Put one, two, or three target creature cards from graveyards onto the battlefield under your control.
//    Each of them enters with an additional -1/-1 counter on it." (601.2c: 1..3 targets, any graveyards) --
row('Aberrant Return: three creature cards in d\'s and e\'s graveyards: a gets all three, each with a -1/-1 counter', (H, a, d, e, L) => {
  toGy(H, d, 'Hill Giant'); toGy(H, d, 'Grizzly Bears'); toGy(H, e, 'Gravedigger'); toGy(H, e, 'Opt');
  H.cast(a + ':Aberrant Return');
  check(L + ': three creatures on a\'s battlefield', n(H, a, /^(Hill Giant|Grizzly Bears|Gravedigger)/) === 3, H.bf(a));
  const gs = H.G(a).bf.filter(o => /^(Hill Giant|Grizzly Bears|Gravedigger)$/.test(o.def.name));
  check(L + ': each has one -1/-1 counter', gs.length === 3 && gs.every(o => ((o.counters || {})['-1/-1'] || 0) === 1), gs.map(o => o.counters));
  check(L + ': Opt stays in e\'s graveyard', H.z(e, 'graveyard').includes('Opt'));
  noGap(H, L);
});
row('Aberrant Return: four creature cards: only three come back', (H, a, d, e, L) => {
  toGy(H, d, 'Hill Giant'); toGy(H, d, 'Grizzly Bears'); toGy(H, e, 'Gravedigger'); toGy(H, a, 'Walking Corpse');
  H.cast(a + ':Aberrant Return');
  check(L + ': exactly three returned', n(H, a, /^(Hill Giant|Grizzly Bears|Gravedigger|Walking Corpse)/) === 3, H.bf(a));
  noGap(H, L);
});
row('Aberrant Return: one creature card (its own graveyard): that one comes back', (H, a, d, e, L) => {
  toGy(H, a, 'Hill Giant');
  H.cast(a + ':Aberrant Return');
  check(L + ': Hill Giant on a\'s battlefield', n(H, a, /^Hill Giant/) === 1, [H.bf(a), H.z(a, 'graveyard')]);
  noGap(H, L);
});

// -- Last One Standing: "Choose a creature at random, then destroy the rest." --
row('Last One Standing: five creatures on three battlefields: exactly one survives', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Grizzly Bears'); H.put(d + ':Gravedigger'); H.put(d + ':Walking Corpse'); H.put(e + ':Llanowar Elves');
  H.put(e + ':Conjurer\'s Mantle');
  H.cast(a + ':Last One Standing');
  const re = /^(Hill Giant|Grizzly Bears|Gravedigger|Walking Corpse|Llanowar Elves)/;
  check(L + ': one creature left in all', n(H, a, re) + n(H, d, re) + n(H, e, re) === 1, [H.bf(a), H.bf(d), H.bf(e)]);
  check(L + ': the noncreature Equipment stays', n(H, e, /^Conjurer's Mantle/) === 1);
  noGap(H, L);
});
row('Last One Standing: one creature: it survives', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant');
  H.cast(a + ':Last One Standing');
  check(L + ': Hill Giant still on d\'s battlefield', n(H, d, /^Hill Giant/) === 1, H.bf(d));
  noGap(H, L);
});

// -- Abundant Harvest: "Choose land or nonland. Reveal cards from the top of your library until you reveal a card of the chosen
//    kind. Put that card into your hand and the rest on the bottom of your library in a random order." --
row('Abundant Harvest: a chooses land (short of lands): the first land card goes to hand, the cards above it to the bottom', (H, a, d, e, L) => {
  const g = H.G(a); g.pilot.chooseLandOrNonland = () => 'land';
  const lib = g.you.library; const land = lib.find(o => o.def.isLand); lib.splice(lib.indexOf(land), 1); lib.unshift(land);
  toTop(H, a, 'Opt'); toTop(H, a, 'Hill Giant');
  const h0 = g.you.hand.length;
  H.cast(a + ':Abundant Harvest');
  check(L + ': the land is in a\'s hand', g.you.hand.includes(land), g.you.hand.map(o => o.def.name));
  check(L + ': Hill Giant and Opt at the bottom', lib.slice(-2).map(o => o.def.name).sort().join() === 'Hill Giant,Opt', lib.slice(-2).map(o => o.def.name));
  check(L + ': one card more in hand', g.you.hand.length === h0 + 1, [h0, g.you.hand.length]);
  noGap(H, L);
});
row('Abundant Harvest: a chooses nonland: the first nonland card goes to hand', (H, a, d, e, L) => {
  const g = H.G(a); g.pilot.chooseLandOrNonland = () => 'nonland';
  const lib = g.you.library; toTop(H, a, 'Hill Giant'); const land = lib.find(o => o.def.isLand); lib.splice(lib.indexOf(land), 1); lib.unshift(land);
  H.cast(a + ':Abundant Harvest');
  check(L + ': Hill Giant in a\'s hand', g.you.hand.some(o => o.def.name === 'Hill Giant'), g.you.hand.map(o => o.def.name));
  check(L + ': the land at the bottom', lib[lib.length - 1] === land, lib.slice(-2).map(o => o.def.name));
  noGap(H, L);
});
row('Abundant Harvest: the AI with five lands chooses nonland, with none chooses land', (H, a, d, e, L) => {
  const g = H.G(a); const P = g.pilot;
  check(L + ': no lands -> land', P.chooseLandOrNonland(g, null) === (g.bf.filter(o => o.def.isLand).length + g.you.hand.filter(o => o.def.isLand).length < 5 ? 'land' : 'nonland'));
  for (let i = 0; i < 5; i++) H.put(a + ':Forest');
  check(L + ': five lands -> nonland', P.chooseLandOrNonland(g, null) === 'nonland');
});

// -- Conjurer's Mantle: "Whenever equipped creature attacks, look at the top six cards of your library. You may reveal a card that
//    shares a creature type with that creature from among them and put it into your hand. Put the rest on the bottom ..." --
for (const [att, want] of [['Walking Corpse', 'Gravedigger'], ['Grizzly Bears', null]]) {
  me(`Conjurer's Mantle on ${att}: ${want ? want + ' (a Zombie) to hand' : 'no card shares a type: nothing to hand'}`, (H, L) => {
    const g = H.G('me'); H.put('me:' + att); const m = H.put('me:Conjurer\'s Mantle');
    for (const x of g.bf) x.sick = false; m.attachedTo = H.ref('me:' + att).o; g.dirty();
    // library top after the draw step: Hill Giant, Gravedigger, Opt, ...
    toTop(H, 'me', 'Opt'); toTop(H, 'me', 'Gravedigger'); toTop(H, 'me', 'Hill Giant'); toTop(H, 'me', 'Llanowar Elves');
    H.ans = H.ans || {};
    let hand0 = null;
    H.turn('me', { main1: () => { hand0 = g.you.hand.length; }, attack: [['me:' + att, 'op']], main2: () => {} });
    const hand = g.you.hand.map(o => o.def.name);
    if (want) check(L + ': ' + want + ' in hand', hand.includes(want), hand);
    else check(L + ': no card from the six in hand', !hand.includes('Gravedigger') && !hand.includes('Hill Giant') && !hand.includes('Opt'), hand);
    check(L + ': Hill Giant went to the bottom', g.you.library.slice(-6).some(o => o.def.name === 'Hill Giant'), g.you.library.slice(-6).map(o => o.def.name));
    noGap(H, L);
  });
}

console.log(`sim-part-t245: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);   // (a failed check used to print and exit 0)
