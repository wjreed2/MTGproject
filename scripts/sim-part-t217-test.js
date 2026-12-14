#!/usr/bin/env node
'use strict';
// Part test T217 (rank <= 10000 shard: reanimate, destroy, exile, bounce, control, sacrifice, search, reveal), each a general rule:
//  - read/modal.js readChoice + filter.js: "Choose odd or even. <Destroy / Exile / Return> each creature with mana value / power of
//    the chosen quality." filed as two modes, one per quality (Extinction Event, Mutinous Massacre, Zimone's Hypothesis): one
//    choice as it resolves (the person is asked "Odd / Even"), the mode's filter "mana value odd", "power is even (zero is
//    even)" read by filter.js (202.3: zero is even); read/destroy.js and read/bounce.js leave the quality to that filter.
//  - read/bounce.js rd.ctlTax: "Return target creature to its owner's hand unless its controller pays {N}" (Crystal Shard, Erratic
//    Portal): the target's controller (the person is asked; the caster too, for their own creature) may pay as it resolves.
//  - effects.js gain_control 'all' with no player named: "them" after it is every creature of the kind, yours too (Mutinous
//    Massacre: "Untap them. They gain haste").
// Three seats (me, op, op2). Person rows: `me` casts with scripted answers. AI rows: every seat casts once (ai: true).
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t217-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'];
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
function ai(label, fn) {
  for (const a of S) {
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const where = (H, name) => { for (const s of S) { for (const z of ['battlefield', 'hand', 'graveyard', 'exile']) { const l = z === 'battlefield' ? H.G(s).bf : H.G(s).you[z]; if (l.some(o => o.def.name === name)) return s + ':' + z; } } return '?'; };

// ---- odd or even ----
// Memnite mv 0 power 1, Savannah Lions mv 1 power 2, Silvercoat Lion mv 2 / power 2,
// Centaur Courser mv 3 / power 3, Hill Giant mv 4 / power 3
const BOARD = ['me:Memnite', 'op:Savannah Lions', 'op2:Silvercoat Lion', 'me:Centaur Courser', 'op:Hill Giant'];
const setBoard = H => { for (const c of BOARD) H.put(c); };
const MV = { Memnite: 0, 'Savannah Lions': 1, 'Silvercoat Lion': 2, 'Centaur Courser': 3, 'Hill Giant': 4 };
const HOME = { Memnite: 'me', 'Savannah Lions': 'op', 'Silvercoat Lion': 'op2', 'Centaur Courser': 'me', 'Hill Giant': 'op' };

person('Extinction Event (person chooses Even): every even mana value creature exiled, zero is even; odd ones stay', (H, L) => {
  setBoard(H); H.ans.modes = 1;
  H.cast('me:Extinction Event');
  check(L + ': asked Odd / Even', H.asked.some(x => /Odd \(each creature with odd mana value\) \| Even/.test(x)), H.asked);
  for (const n of Object.keys(MV)) check(L + ': ' + n, where(H, n) === HOME[n] + ':' + (MV[n] % 2 === 0 ? 'exile' : 'battlefield'), where(H, n));
  noGap(H, L);
});
person('Extinction Event (person chooses Odd)', (H, L) => {
  setBoard(H); H.ans.modes = 0;
  H.cast('me:Extinction Event');
  for (const n of Object.keys(MV)) check(L + ': ' + n, where(H, n) === HOME[n] + ':' + (MV[n] % 2 === 1 ? 'exile' : 'battlefield'), where(H, n));
  noGap(H, L);
});
ai('Extinction Event (AI): one quality, all of it and none of the other', (H, a, L) => {
  setBoard(H); H.cast(a + ':Extinction Event');
  const gone = Object.keys(MV).filter(n => /exile/.test(where(H, n))), par = new Set(gone.map(n => MV[n] % 2));
  check(L + ': something exiled, one parity only', gone.length > 0 && par.size === 1, gone);
  check(L + ': every creature of that parity gone', Object.keys(MV).every(n => gone.includes(n) === par.has(MV[n] % 2)), gone);
  noGap(H, L);
});
person('Mutinous Massacre (person chooses Odd): odd ones destroyed; the caster controls the rest until end of turn, untapped, with haste', (H, L) => {
  setBoard(H); H.ans.modes = 1;
  for (const s of S) for (const o of H.G(s).bf) { o.tapped = true; H.G(s).dirty(); }
  H.cast('me:Mutinous Massacre');
  check(L + ': asked Even / Odd', H.asked.some(x => /Even \(each creature with even mana value\) \| Odd/.test(x)), H.asked);
  check(L + ': Savannah Lions destroyed (op graveyard)', where(H, 'Savannah Lions') === 'op:graveyard', where(H, 'Savannah Lions'));
  check(L + ': Centaur Courser destroyed (me graveyard)', where(H, 'Centaur Courser') === 'me:graveyard', where(H, 'Centaur Courser'));
  for (const n of ['Memnite', 'Silvercoat Lion', 'Hill Giant']) {
    const o = H.G('me').bf.find(x => x.def.name === n);
    check(L + ': me controls ' + n + ', untapped, haste', !!o && !o.tapped && H.G('me').chars(o).keywords.has('haste'), o && { t: o.tapped });
  }
  check(L + ': op and op2 control no creature', !H.G('op').bf.some(o => o.def.types.has('creature')) && !H.G('op2').bf.some(o => o.def.types.has('creature')), [H.bf('op'), H.bf('op2')]);
  noGap(H, L);
});
ai('Mutinous Massacre (AI): one parity destroyed, the caster controls every creature left', (H, a, L) => {
  setBoard(H); H.cast(a + ':Mutinous Massacre');
  const gone = Object.keys(MV).filter(n => /graveyard/.test(where(H, n))), par = new Set(gone.map(n => MV[n] % 2));
  check(L + ': one parity destroyed, all of it', gone.length > 0 && par.size === 1 && Object.keys(MV).every(n => gone.includes(n) === par.has(MV[n] % 2)), gone);
  check(L + ': the rest are the caster\'s', Object.keys(MV).filter(n => !gone.includes(n)).every(n => where(H, n) === a + ':battlefield'), Object.keys(MV).map(n => where(H, n)));
  noGap(H, L);
});
person('Zimone\'s Hypothesis (person: no counter, Even power): Silvercoat Lion and Savannah Lions (power 2) to their owners\' hands', (H, L) => {
  setBoard(H); H.ans.may = false; H.ans.modes = 1;
  H.cast('me:Zimone\'s Hypothesis');
  check(L + ': asked Odd / Even power', H.asked.some(x => /Odd \(each creature with odd power\) \| Even/.test(x)), H.asked);
  const PW = n => ({ Memnite: 1, "Savannah Lions": 2, "Silvercoat Lion": 2, "Centaur Courser": 3, "Hill Giant": 3 })[n];
  for (const n of Object.keys(MV)) check(L + ': ' + n + ' (power ' + PW(n) + ')', where(H, n) === HOME[n] + ':' + (+PW(n) % 2 === 0 ? 'hand' : 'battlefield'), where(H, n));
  noGap(H, L);
});
person('Zimone\'s Hypothesis (person: counter on Memnite, Odd power): Memnite is 2/2 and stays; odd power creatures to hand', (H, L) => {
  setBoard(H); H.ans.may = true; H.ans.targets = "Memnite"; H.ans.modes = 0;
  H.cast('me:Zimone\'s Hypothesis');
  const m = H.G('me').bf.find(o => o.def.name === 'Memnite');
  check(L + ': Memnite has the counter and stays', !!m && (m.counters || {})['+1/+1'] === 1, where(H, 'Memnite'));
  for (const n of ['Centaur Courser', 'Hill Giant']) check(L + ': ' + n + ' (power 3) to hand', where(H, n) === HOME[n] + ':hand', where(H, n));
  noGap(H, L);
});

// ---- unless its controller pays ----
for (const card of ['Crystal Shard', 'Erratic Portal']) {
  person(card + ': op activates at the person\'s Hill Giant; the person pays {1}: it stays, an Island tapped', (H, L) => {
    H.put('op:' + card); H.put('me:Hill Giant'); const isl = H.put('me:Island'); H.ans.pay_unless = true;
    check(L + ': activated', H.activate('op:' + card, 0, { aim: 'me:Hill Giant', pool: ['U', 'U', 'U', 'U'] }) === true);
    check(L + ': asked to pay', H.asked.some(x => /pay_unless: .*pay \{1\}/i.test(x)), H.asked);
    check(L + ': Hill Giant stays', where(H, 'Hill Giant') === 'me:battlefield', where(H, 'Hill Giant'));
    check(L + ': the Island paid', isl.tapped === true);
    noGap(H, L);
  });
  person(card + ': the person declines: Hill Giant to the person\'s hand', (H, L) => {
    H.put('op:' + card); H.put('me:Hill Giant'); H.put('me:Island'); H.ans.pay_unless = false;
    H.activate('op:' + card, 0, { aim: 'me:Hill Giant', pool: ['U', 'U', 'U', 'U'] });
    check(L + ': Hill Giant in me\'s hand', where(H, 'Hill Giant') === 'me:hand', where(H, 'Hill Giant'));
    noGap(H, L);
  });
  ai(card + ' (AI): no mana to pay: the target goes to its owner\'s hand, nobody else asked', (H, a, L) => {
    const d = S[(S.indexOf(a) + 1) % 3]; H.put(a + ':' + card); H.put(d + ':Hill Giant');
    check(L + ': activated', H.activate(a + ':' + card, 0, { aim: d + ':Hill Giant', pool: ['U', 'U', 'U', 'U'] }) === true);
    check(L + ': Hill Giant to ' + d + '\'s hand', where(H, 'Hill Giant') === d + ':hand', where(H, 'Hill Giant'));
    noGap(H, L);
  });
  ai(card + ' (AI): its controller with an untapped Island decides; paid means the Island tapped and it stays', (H, a, L) => {
    const d = S[(S.indexOf(a) + 1) % 3]; H.put(a + ':' + card); H.put(d + ':Hill Giant'); const isl = H.put(d + ':Island');
    H.activate(a + ':' + card, 0, { aim: d + ':Hill Giant', pool: ['U', 'U', 'U', 'U'] });
    const w = where(H, 'Hill Giant');
    check(L + ': stays iff paid', (w === d + ':battlefield' && isl.tapped) || (w === d + ':hand' && !isl.tapped), [w, isl.tapped]);
    noGap(H, L);
  });
}

console.log(`sim-part-t217: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
