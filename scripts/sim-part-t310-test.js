#!/usr/bin/env node
'use strict';
// Part test T310 (words:put_counter cards in real users' decks), each a general amount or filter reading:
//  - read/amount.js: '<type> that died this turn' filed as a count with the type in its words (Sautekh Immortal: the turn's record).
//  - read/amount.js + effects.js handCountKey: '<type> target opponent controls' filed as a count (Gideon, Champion of Justice:
//    that opponent, a target of its own, chosen on the stack).
//  - read/amount.js fam274: 'for each <type> you had enter the battlefield under your control this turn' (Emergent Sequence).
//  - read/amount.js fam274 ctrsYou 'other': '+1/+1 counter among other creatures you control' (Ascendant Acolyte).
//  - read/amount.js agg 'max': '<amount> or <amount>, whichever is greater' (Willowdusk, Essence Seer).
//  - filter.js quantity: 'for each 1 life you gained' in a life-gain trigger is the event's amount (Cradle of Vitality).
//  - filter.js: 'that entered the battlefield under your control this turn' (Shaile, Dean of Radiance; Game#move obj.enteredBy).
// Rows run on each seat as the active one (a; the others d and e).
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t310-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' || n === 'Llanowar Elves' ? n + ' x3' : n)).concat(['Forest x3']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const objs = (H, s, n) => H.G(s).bf.filter(o => o.def.name === n);
const p1 = o => (o && o.counters && o.counters['+1/+1']) || 0;

// -- Sautekh Immortal: "This creature enters with a +1/+1 counter on it for each creature that died this turn." --
row('Sautekh Immortal: one counter per creature that died this turn, any player\'s', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant'); H.put(e + ':Llanowar Elves');
  H.cast(a + ':Murder', { aim: d + ':Hill Giant' }); H.cast(a + ':Murder', { aim: a + ':Hill Giant' });
  check(L + ': two creatures died', objs(H, a, 'Hill Giant').length === 0 && objs(H, d, 'Hill Giant').length === 0, [H.bf(a), H.bf(d)]);
  H.cast(a + ':Sautekh Immortal');
  const s = objs(H, a, 'Sautekh Immortal')[0];
  check(L + ': entered with 2 counters', p1(s) === 2, s && s.counters);
  noGap(H, L);
});
row('Sautekh Immortal: none died, no counters', (H, a, d, e, L) => {
  H.cast(a + ':Sautekh Immortal');
  const s = objs(H, a, 'Sautekh Immortal')[0];
  check(L + ': on the battlefield with 0 counters', !!s && p1(s) === 0, s && s.counters);
});

// -- Gideon, Champion of Justice: "+1: Put a loyalty counter on Gideon for each creature target opponent controls." --
row('Gideon +1: counts the creatures of the opponent chosen, counters on Gideon', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(d + ':Llanowar Elves'); H.put(e + ':Hill Giant');
  const gd = H.put(a + ':Gideon, Champion of Justice'); const before = gd.counters.loyalty || 0;
  check(L + ': activated', H.activate(a + ':Gideon, Champion of Justice', 0, { loyalty: true, aim: 'player:' + d }) === true);
  check(L + ': loyalty +1 (cost) +2 (two creatures of that opponent)', (gd.counters.loyalty || 0) === before + 3, [before, gd.counters]);
  check(L + ': nothing on the opponents\' creatures', objs(H, d, 'Hill Giant').concat(objs(H, e, 'Hill Giant')).every(o => !o.counters || !o.counters.loyalty));
  noGap(H, L);
});
row('Gideon +1: the other opponent chosen', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(d + ':Llanowar Elves'); H.put(e + ':Hill Giant');
  const gd = H.put(a + ':Gideon, Champion of Justice'); const before = gd.counters.loyalty || 0;
  H.activate(a + ':Gideon, Champion of Justice', 0, { loyalty: true, aim: 'player:' + e });
  check(L + ': loyalty +1 +1', (gd.counters.loyalty || 0) === before + 2, [before, gd.counters]);
});

// -- Emergent Sequence: "... Put a +1/+1 counter on it for each land you had enter the battlefield under your control this turn." --
row('Emergent Sequence: the fetched land counts itself and the lands that entered before it', (H, a, d, e, L) => {
  H.t.active = H.G(a);   // (this seat's turn: the turn's record)
  H.put(a + ':Forest'); H.put(d + ':Forest');
  H.cast(a + ':Emergent Sequence');
  const lands = objs(H, a, 'Forest'); const f = lands.find(o => p1(o) > 0);
  check(L + ': the new land got 2 counters (two lands entered for this seat)', !!f && p1(f) === 2, lands.map(o => o.counters));
  check(L + ': it is a creature', !!f && H.G(a).isCreature(f));
  check(L + ': no counters on another seat\'s land', objs(H, d, 'Forest').every(o => !p1(o)));
  noGap(H, L);
});

// -- Ascendant Acolyte: "This creature enters with a +1/+1 counter on it for each +1/+1 counter among other creatures you control." --
row('Ascendant Acolyte: counts +1/+1 counters on your other creatures only', (H, a, d, e, L) => {
  const h = H.put(a + ':Hill Giant'); h.counters = { '+1/+1': 2 }; const el = H.put(a + ':Llanowar Elves'); el.counters = { '+1/+1': 1 };
  const x = H.put(d + ':Hill Giant'); x.counters = { '+1/+1': 5 };
  H.cast(a + ':Ascendant Acolyte');
  const s = objs(H, a, 'Ascendant Acolyte')[0];
  check(L + ': entered with 3 counters', p1(s) === 3, s && s.counters);
  noGap(H, L);
});

// -- Willowdusk: "{1}, {T}: ... counters equal to the amount of life you gained this turn or ... lost this turn, whichever is greater." --
row('Willowdusk: the greater of life gained and life lost this turn', (H, a, d, e, L) => {
  H.put(a + ':Willowdusk, Essence Seer'); H.put(a + ':Hill Giant');
  H.cast(d + ':Lightning Bolt', { aim: 'player:' + a });
  H.cast(a + ':Healing Salve', { aim: 'player:' + a });
  check(L + ': activated', H.activate(a + ':Willowdusk, Essence Seer', 0, { pool: ['C'], aim: a + ':Hill Giant' }) === true);
  const h = objs(H, a, 'Hill Giant')[0];
  check(L + ': 3 counters (lost 3, gained 3)', p1(h) === 3, h && h.counters);
  noGap(H, L);
});
row('Willowdusk: gained more than lost', (H, a, d, e, L) => {
  H.put(a + ':Willowdusk, Essence Seer'); H.put(a + ':Hill Giant');
  H.cast(d + ':Shock', { aim: 'player:' + a });
  H.cast(a + ':Healing Salve', { aim: 'player:' + a });
  H.activate(a + ':Willowdusk, Essence Seer', 0, { pool: ['C'], aim: a + ':Hill Giant' });
  const h = objs(H, a, 'Hill Giant')[0];
  check(L + ': 3 counters (gained 3 > lost 2)', p1(h) === 3, h && h.counters);
});
row('Willowdusk: lost more than gained', (H, a, d, e, L) => {
  H.put(a + ':Willowdusk, Essence Seer'); H.put(a + ':Hill Giant');
  H.t.active = H.G(a);   // (this seat's turn: the turn's life record is the active turn's)
  H.cast(d + ':Shock', { aim: 'player:' + a, keepTurn: true }); H.cast(e + ':Lightning Bolt', { aim: 'player:' + a, keepTurn: true });
  check(L + ': lost 5', H.G(a).lostThisTurn() === 5, H.life());
  H.activate(a + ':Willowdusk, Essence Seer', 0, { pool: ['C'], aim: a + ':Hill Giant' });
  const h = objs(H, a, 'Hill Giant')[0];
  check(L + ': 5 counters (lost 5, gained 0)', p1(h) === 5, h && h.counters);
});

// -- Cradle of Vitality: "Whenever you gain life, you may pay {1}{W}. If you do, put a +1/+1 counter on target creature for each 1 life you gained." --
row('Cradle of Vitality: counters equal to the life gained by that event', (H, a, d, e, L) => {
  H.put(a + ':Cradle of Vitality'); H.put(a + ':Hill Giant');
  for (const m of ['W', 'W', 'C', 'C']) H.G(a).you.pool.push(m);
  H.cast(a + ':Healing Salve', { aim: 'player:' + a, keepPool: true, noMana: false });
  const h = objs(H, a, 'Hill Giant')[0];
  check(L + ': 3 counters on the Giant', p1(h) === 3, [h && h.counters, H.log(null, 8)]);
  noGap(H, L);
});

// -- Shaile, Dean of Radiance: "{T}: Put a +1/+1 counter on each creature that entered the battlefield under your control this turn." --
row('Shaile: only your creatures that entered this turn', (H, a, d, e, L) => {
  const old = H.put(a + ':Hill Giant'); old.enteredTurn = -5;
  const sh = H.put(a + ':Shaile, Dean of Radiance'); sh.enteredTurn = -5;
  H.put(a + ':Llanowar Elves'); H.put(d + ':Llanowar Elves');
  check(L + ': activated', H.activate(a + ':Shaile, Dean of Radiance', 0) === true);
  check(L + ': the Elves that entered got a counter', objs(H, a, 'Llanowar Elves').every(o => p1(o) === 1), H.G(a).bf.map(o => [o.def.name, o.counters]));
  check(L + ': the old Giant got none', p1(old) === 0);
  check(L + ': another seat\'s new Elves got none', objs(H, d, 'Llanowar Elves').every(o => !p1(o)));
  noGap(H, L);
});
row('Shaile: a creature that entered under another seat and was stolen does not count', (H, a, d, e, L) => {
  const sh = H.put(a + ':Shaile, Dean of Radiance'); sh.enteredTurn = -5;
  H.put(d + ':Hill Giant');
  H.cast(a + ':Act of Treason', { aim: d + ':Hill Giant' });
  const stolen = H.G(a).bf.find(o => o.def.name === 'Hill Giant');
  H.activate(a + ':Shaile, Dean of Radiance', 0);
  check(L + ': the stolen Giant got no counter', !stolen || !p1(stolen), stolen && stolen.counters);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
