#!/usr/bin/env node
'use strict';
// Part test T249 (top-10000 conditions, shard-T228 continued), each a general rule:
//  - read/pump.js: a pump's "for each …" the data filed as its condition (Clamavus: "Each creature you control gets +1/+1 for
//    each +1/+1 counter on it") is the amount's own words (rd.condRead), counted per creature, not a true / false.
//  - read/branch.js FLOW 37 + effects.js: "sacrifice it unless you tap an untapped artifact or land you control" (Public
//    Thoroughfare): either type may be tapped.
//  - filter.js controlClause: "as long as you control five or more modified creatures" (Remnant of the Rising Star): a counter,
//    or an Equipment / Aura attached.
//  - scripts/playtest-card-lock.js thisWayGaps: the bag has the return's enteredWay record (effects.js withCountersOf), so "If a
//    creature enters this way, it enters with an additional +1/+1 counter" (Recommission, Heroic Return's Hero) is answered.
//  - read/play_from_zone.js mvCap 'last_mv': "You may cast an instant or sorcery spell with equal or lesser mana value from your
//    hand without paying its mana cost" after a return to hand (Press the Enemy): capped at what was returned.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t249-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x3' : n === 'Ornithopter' ? 'Ornithopter x3' : n)).concat(['Mountain x8']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function me(label, fn) {
  try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const count = (H, s, n) => H.G(s).bf.filter(o => o.def.name === n).length;

// -- Clamavus: "Each creature you control gets +1/+1 for each +1/+1 counter on it." --
row('Clamavus doubles each creature\'s counters', (H, a, d, e, L) => {
  H.put(a + ':Clamavus'); H.put(a + ':Hill Giant'); H.put(a + ':Grizzly Bears'); H.put(d + ':Hill Giant');
  H.ref(a + ':Hill Giant').o.counters = { '+1/+1': 2 }; H.ref(d + ':Hill Giant').o.counters = { '+1/+1': 2 };
  for (const g of H.t.games) g.dirty(); H.settle();
  check(L + ': Hill Giant with two counters 7/7', H.pt(a + ':Hill Giant') === '7/7', H.pt(a + ':Hill Giant'));
  check(L + ': Grizzly Bears with none 2/2', H.pt(a + ':Grizzly Bears') === '2/2', H.pt(a + ':Grizzly Bears'));
  check(L + ': the opponent\'s Hill Giant only its counters 5/5', H.pt(d + ':Hill Giant') === '5/5', H.pt(d + ':Hill Giant'));
  noGap(H, L);
});

// -- Public Thoroughfare: "When this land enters, sacrifice it unless you tap an untapped artifact or land you control." --
for (const have of ['artifact', 'land', 'none']) {
  row(`Public Thoroughfare with an untapped ${have}`, (H, a, d, e, L) => {
    const g = H.G(a);
    if (have === 'artifact') H.put(a + ':Ornithopter'); if (have === 'land') H.put(a + ':Mountain');
    H.put(a + ':Public Thoroughfare'); H.settle();
    check(L + ': Public Thoroughfare ' + (have === 'none' ? 'sacrificed' : 'kept'), count(H, a, 'Public Thoroughfare') === (have === 'none' ? 0 : 1), H.bf(a));
    if (have !== 'none') { const o = g.bf.find(x => x.def.name === (have === 'artifact' ? 'Ornithopter' : 'Mountain')); check(L + ': the ' + have + ' tapped', !!o && o.tapped, H.bf(a)); }
    noGap(H, L);
  });
}
me('Public Thoroughfare: the person taps a land of their choice', (H, L) => {
  H.ans.unless = true; H.put('me:Mountain'); H.put('me:Ornithopter'); H.ans.tap = 'Mountain';
  H.put('me:Public Thoroughfare'); H.settle();
  check(L + ': asked to tap', H.asked.some(q => /^unless: .*tap an untapped artifact or land/.test(q)), H.asked);
  check(L + ': kept', count(H, 'me', 'Public Thoroughfare') === 1, H.bf('me'));
  check(L + ': Mountain tapped, Ornithopter not', H.ref('me:Mountain').o.tapped && !H.ref('me:Ornithopter').o.tapped, H.bf('me'));
  noGap(H, L);
});

// -- Remnant of the Rising Star: "As long as you control five or more modified creatures, this creature gets +5/+5 and has trample." --
for (const n of [4, 5]) {
  row(`Remnant with ${n} modified creatures`, (H, a, d, e, L) => {
    const g = H.G(a); const rem = H.put(a + ':Jugan Defends the Temple // Remnant of the Rising Star');
    g.transform(rem); g.dirty(); H.settle();
    const base = H.pt(a + ':Remnant of the Rising Star');
    H.put(a + ':Hill Giant'); H.put(a + ':Hill Giant'); H.put(a + ':Grizzly Bears'); H.put(a + ':Llanowar Elves'); H.put(a + ':Ornithopter');
    const mods = g.bf.filter(o => ['Hill Giant', 'Grizzly Bears', 'Llanowar Elves'].includes(o.def.name));
    for (const o of mods) o.counters = { '+1/+1': 1 };
    // the fifth modified one by an Equipment (Bonesplitter on the Ornithopter), not a counter
    if (n === 5) { H.put(a + ':Bonesplitter'); const bs = g.bf.find(o => o.def.name === 'Bonesplitter'); bs.attachedTo = H.ref(a + ':Ornithopter').o; }
    else { const rem2 = g.bf.find(o => o.def.name.includes('Remnant')); rem2.counters = {}; }
    g.dirty(); H.settle();
    const modified = n === 5;
    check(L + ': base ' + base, /^\d+\/\d+$/.test(base), base);
    const [bp, bt] = base.split('/').map(Number), now = H.pt(a + ':Remnant of the Rising Star');
    check(L + ': +5/+5 ' + (modified ? 'on' : 'off'), now === (modified ? (bp + 5) + '/' + (bt + 5) : base), [base, now]);
    check(L + ': trample ' + (modified ? 'on' : 'off'), H.kws(a + ':Remnant of the Rising Star').includes('trample') === modified, H.kws(a + ':Remnant of the Rising Star'));
    noGap(H, L);
  });
}

// -- Recommission: "Return target artifact or creature card with mana value 3 or less from your graveyard to the battlefield.
//    If a creature enters this way, it enters with an additional +1/+1 counter on it." --
for (const what of ['Grizzly Bears', 'Ornithopter']) {
  row(`Recommission returns ${what}`, (H, a, d, e, L) => {
    const g = H.G(a); const c = H.find(a + ':' + what); g.move(c, 'graveyard'); for (const x of g.you.graveyard.filter(o => o !== c && (o.def.types.has('creature') || o.def.types.has('artifact')))) g.move(x, 'exile');
    H.cast(a + ':Recommission', { aim: c });
    const o = g.bf.find(x => x.def.name === what);
    check(L + ': ' + what + ' returned', !!o, H.bf(a));
    // (Ornithopter is an artifact creature: a creature, so it gets the counter too)
    check(L + ': one +1/+1 counter', !!o && ((o.counters || {})['+1/+1'] || 0) === 1, o && o.counters);
    noGap(H, L);
  });
}
row('Recommission returns a noncreature artifact (Bonesplitter): no counter', (H, a, d, e, L) => {
  const g = H.G(a); const c = H.find(a + ':Bonesplitter'); g.move(c, 'graveyard'); for (const x of g.you.graveyard.filter(o => o !== c && (o.def.types.has('creature') || o.def.types.has('artifact')))) g.move(x, 'exile');
  H.cast(a + ':Recommission', { aim: c });
  const o = g.bf.find(x => x.def.name === 'Bonesplitter');
  check(L + ': Bonesplitter returned', !!o, H.bf(a));
  check(L + ': no counter', !!o && !((o.counters || {})['+1/+1']), o && o.counters);
  noGap(H, L);
});

// -- Heroic Return: "Return target creature card from your graveyard to the battlefield. If a Hero enters this way, it enters
//    with two additional +1/+1 counters on it." (the same enteredWay record) --
for (const [what, n] of [['Fraction Jackson', 2], ['Grizzly Bears', 0]]) {
  row(`Heroic Return returns ${what}`, (H, a, d, e, L) => {
    const g = H.G(a); const c = H.find(a + ':' + what); g.move(c, 'graveyard'); for (const x of g.you.graveyard.filter(o => o !== c && o.def.types.has('creature'))) g.move(x, 'exile');
    H.cast(a + ':Heroic Return', { aim: c });
    const o = g.bf.find(x => x.def.name === what);
    check(L + ': ' + what + ' returned', !!o, H.bf(a));
    check(L + ': ' + n + ' +1/+1 counters', !!o && ((o.counters || {})['+1/+1'] || 0) === n, o && o.counters);
    noGap(H, L);
  });
}

// -- Press the Enemy: "Return target spell or nonland permanent an opponent controls to its owner's hand. You may cast an
//    instant or sorcery spell with equal or lesser mana value from your hand without paying its mana cost." --
for (const tgt of ['Hill Giant', 'Ornithopter']) {
  row(`Press the Enemy on the opponent's ${tgt}`, (H, a, d, e, L) => {
    const g = H.G(a); H.put(d + ':' + tgt);
    for (const n of ['Divination', 'Shock']) { const o = H.find(a + ':' + n); g.move(o, 'hand'); }
    const libDiv = g.you.library.length;
    H.cast(a + ':Press the Enemy', { aim: d + ':' + tgt });
    check(L + ': ' + tgt + ' back in hand', count(H, d, tgt) === 0 && H.z(d, 'hand').includes(tgt), H.z(d, 'hand'));
    // Hill Giant (mv 4): Divination (3) may be cast free; Ornithopter (mv 0): neither Shock (1) nor Divination (3)
    const cast = H.z(a, 'graveyard').filter(n => n === 'Divination' || n === 'Shock');
    if (tgt === 'Hill Giant') check(L + ': a spell of mana value 4 or less cast free', cast.length === 1, [cast, H.z(a, 'hand')]);
    else check(L + ': nothing cast (mana value 0)', cast.length === 0 && H.z(a, 'hand').includes('Divination') && H.z(a, 'hand').includes('Shock'), [cast, H.z(a, 'hand')]);
    void libDiv;
    noGap(H, L);
  });
}

console.log(`sim-part-t249-test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
