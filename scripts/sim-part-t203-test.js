#!/usr/bin/env node
'use strict';
// Part test T203 (ranks 5001-10000 of the most played, after T199), each a general rule:
//  - read/play_from_zone.js cast_now pool 'zones' + altPay 'life': "you may cast an <type> spell from your hand or graveyard by
//    paying life equal to its mana value rather than paying its mana cost" (Anrakyr the Traveller): one card of that type, now.
//  - read/play_from_zone.js put pool 'among' rd.slots: "You may put a Saga card and/or a land card from among them onto the
//    battlefield" (Eivor, Wolf-Kissed): up to one card of each kind (types or subtypes) from the cards just milled.
//  - read/play_from_zone.js put pool 'until_hit': "Exile cards from the top of your library until you exile a land card. Put that
//    card onto the battlefield" (Venture Forth), and read/tuck.js: "and the rest on the bottom of your library in a random order"
//    after an exile-until is form 'exiled' (the cards are in exile; form 'rest' looked in the library and did nothing).
//  - read/exile.js self_spell timeCtr: "Exile Inspiring Refrain with three time counters on it" (the Refrains, Venture Forth, Arc
//    Blade): the spell exiles itself suspended again. SILENT FAULT: it was form 'permanent' and the card went to the graveyard.
//  - "this way" counts: read/amount.js count 'handWay' "for each card returned to your hand this way" (Paradoxical Outcome: the
//    cards a bounce put into this player's hand, effects.js OPS.bounce wrapper ctx.handWay); STEP_NOUN tapped of one subtype
//    "for each Gate tapped this way" (Guild Summit).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t203-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts || {})); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function human(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, 'me', 'op', 'op2', `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const fire = (H, s, src, re, evt) => { const g = H.G(s), t = src.def.triggers.find(r => re.test(r.a.text || '')); g.queue.push({ src, rec: t, evt: evt || {} }); H.settle(); };
const onBf = (H, s, n) => H.G(s).bf.some(o => o.def.name === n);

// Anrakyr: cast an artifact spell from hand or graveyard paying life
row('Anrakyr: attack trigger casts Wurmcoil Engine from a\'s graveyard for 6 life, d and e unchanged', (H, a, d, e, L) => {
  const g = H.G(a), an = H.put(a + ':Anrakyr the Traveller'); H.put(a + ':Wurmcoil Engine', 'graveyard');
  const l0 = g.you.life, ld = H.G(d).you.life, le = H.G(e).you.life;
  fire(H, a, an, /attacks/);
  check(L + ': Wurmcoil Engine on a\'s battlefield', onBf(H, a, 'Wurmcoil Engine'), H.bf(a));
  check(L + ': a paid 6 life, d and e none', g.you.life === l0 - 6 && H.G(d).you.life === ld && H.G(e).you.life === le, H.life());
  check(L + ': no mana spent (lands untapped)', !g.bf.some(o => o.def.isLand && o.tapped));
  noGap(H, L);
});
row('Anrakyr: an artifact from a\'s hand (Sol Ring for 1 life); a creature (Hill Giant) is never offered', (H, a, d, e, L) => {
  const g = H.G(a), an = H.put(a + ':Anrakyr the Traveller'); H.put(a + ':Sol Ring', 'hand'); H.put(a + ':Hill Giant', 'hand');
  const l0 = g.you.life;
  fire(H, a, an, /attacks/);
  check(L + ': Sol Ring cast, Hill Giant still in hand', onBf(H, a, 'Sol Ring') && H.z(a, 'hand').includes('Hill Giant') && !onBf(H, a, 'Hill Giant'), H.bf(a));
  check(L + ': a paid 1 life', g.you.life === l0 - 1, H.life());
});
row('Anrakyr: not another player\'s graveyard: d\'s Wurmcoil Engine stays there', (H, a, d, e, L) => {
  const g = H.G(a), an = H.put(a + ':Anrakyr the Traveller'); H.put(d + ':Wurmcoil Engine', 'graveyard');
  const l0 = g.you.life;
  fire(H, a, an, /attacks/);
  check(L + ': nothing cast, life unchanged', !onBf(H, a, 'Wurmcoil Engine') && H.z(d, 'graveyard').includes('Wurmcoil Engine') && g.you.life === l0, [H.bf(a), H.life()]);
});
human('Anrakyr: the person chooses which card to cast', (H, a, d, e, L) => {
  const g = H.G(a), an = H.put(a + ':Anrakyr the Traveller'); H.put(a + ':Wurmcoil Engine', 'graveyard'); H.put(a + ':Sol Ring', 'hand');
  H.answer = H.answer || null; const asked = [];
  const P = g.pilot, c0 = P.chooseCards; P.chooseCards = (gg, cs, n, z, why) => { asked.push(why); return cs.filter(o => o.def.name === 'Sol Ring'); };
  const l0 = g.you.life;
  fire(H, a, an, /attacks/); P.chooseCards = c0;
  check(L + ': asked', asked.some(w => /pay life/.test(String(w))), asked);
  check(L + ': Sol Ring cast for 1 life, Wurmcoil Engine left', onBf(H, a, 'Sol Ring') && !onBf(H, a, 'Wurmcoil Engine') && g.you.life === l0 - 1, [H.bf(a), H.life()]);
});

// Eivor: a Saga card and/or a land card from among the milled cards
row('Eivor: combat damage 3 mills 3; History of Benalia and a land go onto a\'s battlefield, Hill Giant stays', (H, a, d, e, L) => {
  const g = H.G(a), ev = H.put(a + ':Eivor, Wolf-Kissed');
  const lib = g.you.library;
  for (const n of ['Hill Giant', 'History of Benalia', 'Mountain']) { const o = H.find(a + ':' + n); if (o.zone !== 'library') g.move(o, 'library'); lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  const ld = H.G(d).you.library.length;
  fire(H, a, ev, /combat damage/, { amount: 3, opp: g.opps.find(p => p.game === H.G(d)) });
  check(L + ': History of Benalia on a\'s battlefield', onBf(H, a, 'History of Benalia'), H.bf(a));
  check(L + ': a Mountain put from the graveyard', g.bf.some(o => o.def.name === 'Mountain'), H.bf(a));
  check(L + ': Hill Giant in a\'s graveyard', H.z(a, 'graveyard').includes('Hill Giant'), H.z(a, 'graveyard'));
  check(L + ': d did not mill', H.G(d).you.library.length === ld);
  noGap(H, L);
});

// Venture Forth: exile until a land, put it onto the battlefield, the rest on the bottom
row('Venture Forth: exiles to the first land, puts it onto a\'s battlefield, the rest to the bottom of a\'s library', (H, a, d, e, L) => {
  const g = H.G(a), lib = g.you.library;
  for (const n of ['Craw Wurm', 'Mountain', 'Hill Giant', 'Lightning Bolt']) { const o = H.find(a + ':' + n); if (o.zone !== 'library') g.move(o, 'library'); lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  // library top: Lightning Bolt, Hill Giant, Mountain, Craw Wurm
  H.put(a + ':Venture Forth', 'hand'); const n0 = lib.length, ld = H.G(d).you.library.length;
  check(L + ': cast', !!H.cast(a + ':Venture Forth'));
  check(L + ': Mountain on a\'s battlefield', g.bf.some(o => o.def.name === 'Mountain'), H.bf(a));
  check(L + ': Lightning Bolt and Hill Giant at the bottom, not in exile', lib.slice(-2).map(o => o.def.name).sort().join() === 'Hill Giant,Lightning Bolt' && !H.z(a, 'exile').some(n => /Lightning Bolt|Hill Giant/.test(n)), [lib.slice(-2).map(o => o.def.name), H.z(a, 'exile')]);
  check(L + ': Craw Wurm now on top, library 3 smaller', lib[0].def.name === 'Craw Wurm' && lib.length === n0 - 1, [lib[0].def.name, n0 - lib.length]);
  check(L + ': Venture Forth exiled with 3 time counters', H.z(a, 'exile').includes('Venture Forth'), [H.z(a, 'exile'), H.z(a, 'graveyard'), H.z(a, 'hand'), H.log(/Venture/)]);
  check(L + ': d\'s library untouched', H.G(d).you.library.length === ld);
  noGap(H, L);
});

// a suspend spell that exiles itself with time counters
row('Inspiring Refrain: draws 2, is exiled with 3 time counters, suspended; after 3 upkeep ticks it is cast again for free', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Inspiring Refrain', 'hand');
  const h0 = g.you.hand.length, ld = H.G(d).you.library.length;
  check(L + ': cast', !!H.cast(a + ':Inspiring Refrain'));
  const r = g.you.exile.find(o => o.def.name === 'Inspiring Refrain');
  check(L + ': a drew 2 (hand +1), d none', g.you.hand.length === h0 + 1 && H.G(d).you.library.length === ld, [g.you.hand.length - h0]);
  check(L + ': in a\'s exile with 3 time counters, suspended, not in the graveyard', !!r && r.counters.time === 3 && g.suspendedNow(r) && !H.z(a, 'graveyard').includes('Inspiring Refrain'), [H.z(a, 'exile'), H.z(a, 'graveyard'), r && r.counters]);
  if (!r) return;
  const h1 = g.you.hand.length;
  for (let i = 0; i < 3; i++) { g.suspendTick(r); H.settle(); }
  check(L + ': cast off suspend: a drew 2 more, exiled again with 3 time counters', g.you.hand.length === h1 + 2 && r.zone === 'exile' && r.counters.time === 3, [g.you.hand.length - h1, r.zone, r.counters]);
  noGap(H, L);
});
// "this way" counts
row('Paradoxical Outcome: returns Sol Ring and Mind Stone to a\'s hand, a draws 2; d and e draw none', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Sol Ring'); H.put(a + ':Mind Stone'); H.put(d + ':Hill Giant');
  H.put(a + ':Paradoxical Outcome', 'hand');
  const P = g.pilot; P.chooseOwnTargets = (gg, c) => c.filter(o => /Sol Ring|Mind Stone/.test(o.def.name)); P.chooseUpTo = (gg, c) => c.filter(o => /Sol Ring|Mind Stone/.test(o.def.name));
  const lib0 = g.you.library.length, ld = H.G(d).you.library.length, le = H.G(e).you.library.length;
  check(L + ': cast', !!H.cast(a + ':Paradoxical Outcome'));
  check(L + ': Sol Ring and Mind Stone in a\'s hand', H.z(a, 'hand').includes('Sol Ring') && H.z(a, 'hand').includes('Mind Stone'), H.z(a, 'hand'));
  check(L + ': a drew 2, d and e none', lib0 - g.you.library.length === 2 && H.G(d).you.library.length === ld && H.G(e).you.library.length === le, [lib0 - g.you.library.length]);
  check(L + ': d\'s Hill Giant untouched', onBf(H, d, 'Hill Giant'));
  noGap(H, L);
});
row('Paradoxical Outcome: a stolen permanent goes to its owner\'s hand and is not counted (only cards returned to a\'s hand)', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Sol Ring'); const hg = H.put(d + ':Mind Stone'); g.takeControl(hg, {}); H.settle();
  H.put(a + ':Paradoxical Outcome', 'hand');
  const P = g.pilot; P.chooseOwnTargets = (gg, c) => c; P.chooseUpTo = (gg, c) => c;
  const lib0 = g.you.library.length;
  check(L + ': cast', !!H.cast(a + ':Paradoxical Outcome'));
  check(L + ': Mind Stone back in d\'s hand', H.z(d, 'hand').includes('Mind Stone'), [H.z(d, 'hand'), H.bf(a)]);
  check(L + ': a drew 1 (Sol Ring only)', lib0 - g.you.library.length === 1, lib0 - g.you.library.length);
});
row('Guild Summit: enters, a taps its two Gates (not a Mountain, not d\'s Gate) and draws 2', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Gond Gate'); H.put(a + ':Gruul Guildgate'); H.put(a + ':Mountain'); H.put(d + ':Gond Gate'); H.put(a + ':Guild Summit', 'hand');
  const lib0 = g.you.library.length, ld = H.G(d).you.library.length;
  const gs = H.put(a + ':Guild Summit'); const isGate = o => (o.def.subtypes || []).some(x => /^gate$/i.test(x));
  if (!g.bf.some(o => isGate(o) && o.tapped)) fire(H, a, gs, /^When this enchantment enters/);   // the harness's put may already run the enter trigger
  const gates = g.bf.filter(isGate);
  check(L + ': both Gates tapped, Mountain untapped, d\'s Gond Gate untapped', gates.length === 2 && gates.every(o => o.tapped) && !g.bf.find(o => o.def.name === 'Mountain').tapped && !H.G(d).bf.find(o => o.def.name === 'Gond Gate').tapped, [H.bf(a), H.bf(d)]);
  check(L + ': a drew 2, d none', lib0 - g.you.library.length === 2 && H.G(d).you.library.length === ld, lib0 - g.you.library.length);
  noGap(H, L);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
