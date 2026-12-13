#!/usr/bin/env node
'use strict';
// Part test T178 (ranks 2501-5000 of the top 5000, after T169), each a general rule:
//  - read/copy_permanent.js: "enter [tapped] as a copy of any <type> card in a graveyard" (rd.gy; Game#_entered offers the cards
//    of every graveyard, or your own for "in your graveyard"); read/restriction.js: the "you may have this land enter tapped as
//    a copy" sentence is tapped only as the copy (form 'by' clone): Echoing Deeps.
//  - read/copy_permanent.js except kwIfNot: "except it has vanishing 3 if that creature doesn't have vanishing" (Game#_entered: the
//    keyword's triggers and time counters only when the copy lacks vanishing): Flesh Duplicate.
//  - read/copy_permanent.js form 'next_enter': "Choose target nonlegendary creature. The next time one or more creatures or planeswalkers
//    enter this turn, they enter as copies of the chosen creature" (Table#nextEnterCopy; Game#_entered, one Table#settleSeq batch):
//    Mystic Reflection.
//  - read/copy_permanent.js form 'become_target': "Target artifact you control becomes a copy of another target artifact or creature you
//    control until end of turn, except ..." (two targets on the stack): Saheeli, Sublime Artificer.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t178-cards.json')).cards;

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
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// ── Echoing Deeps: a copy of a land CARD in any graveyard, tapped, a Cave in addition ──
row('Echoing Deeps: enters tapped as a copy of a land card in another player\'s graveyard, a Cave too', (H, a, d, e, L) => {
  H.G(d).move(H.find(d + ':Ancient Tomb'), 'graveyard');
  const o = H.put(a + ':Echoing Deeps');
  check(L + ': it is Ancient Tomb', o.def.name === 'Ancient Tomb', o.def.name);
  check(L + ': a Cave in addition', (o.def.subLc || []).includes('cave'), o.def.subLc);
  check(L + ': tapped', !!o.tapped);
  check(L + ': the Tomb card stays in d\'s graveyard', H.G(d).you.graveyard.some(x => x.def.name === 'Ancient Tomb'));
  check(L + ': e has no copy', !H.G(e).bf.some(x => x.def.name === 'Ancient Tomb'));
  noGap(H, L);
});
row('Echoing Deeps: with no land card in any graveyard it enters untapped as itself', (H, a, d, e, L) => {
  H.G(d).move(H.find(d + ':Hill Giant'), 'graveyard');
  const o = H.put(a + ':Echoing Deeps');
  check(L + ': itself, untapped', o.def.name === 'Echoing Deeps' && !o.tapped, [o.def.name, o.tapped]);
  noGap(H, L);
});
row('Body Double: enters as a copy of a creature card in any graveyard (not a land card)', (H, a, d, e, L) => {
  H.G(e).move(H.find(e + ':Hill Giant'), 'graveyard'); H.G(d).move(H.find(d + ':Ancient Tomb'), 'graveyard');
  const o = H.put(a + ':Body Double');
  check(L + ': it is Hill Giant 3/3', o.def.name === 'Hill Giant' && H.G(a).chars(o).power === 3, o.def.name);
  check(L + ': the card stays in e\'s graveyard', H.G(e).you.graveyard.some(x => x.def.name === 'Hill Giant'));
  noGap(H, L);
});
// ── Flesh Duplicate: "except it has vanishing 3 if that creature doesn't have vanishing" ──
const tc = o => (o.counters || {}).time || 0;
row('Flesh Duplicate: a copy of a creature without vanishing has vanishing 3: three time counters, one off each upkeep, sacrificed at the last', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant');
  const o = H.put(a + ':Flesh Duplicate');
  check(L + ': Hill Giant with vanishing', o.def.name === 'Hill Giant' && o.def.keywords.has('vanishing'), o.def.name);
  check(L + ': three time counters', tc(o) === 3, o.counters);
  H.G(a).emit('upkeep', {}); H.settle();
  check(L + ': my upkeep: two left', tc(o) === 2, o.counters);
  H.G(d).emit('upkeep', {}); H.settle();
  check(L + ': d\'s upkeep: still two', tc(o) === 2, o.counters);
  H.G(a).emit('upkeep', {}); H.settle(); H.G(a).emit('upkeep', {}); H.settle();
  check(L + ': last counter gone: sacrificed', o.zone !== 'battlefield' && H.G(a).you.graveyard.some(x => x.def.name === 'Flesh Duplicate'), o.zone);
  check(L + ': d\'s Hill Giant untouched', H.bf(d).includes('Hill Giant') && !H.G(d).bf.find(x => x.def.name === 'Hill Giant').def.keywords.has('vanishing'));
  noGap(H, L);
});
row('Flesh Duplicate: a copy of a creature with vanishing gets no second vanishing', (H, a, d, e, L) => {
  H.put(e + ':Aven Riftwatcher');
  const o = H.put(a + ':Flesh Duplicate');
  check(L + ': Aven Riftwatcher', o.def.name === 'Aven Riftwatcher', o.def.name);
  check(L + ': its own three time counters only', tc(o) === 3, o.counters);
  H.G(a).emit('upkeep', {}); H.settle();
  check(L + ': one upkeep removes one', tc(o) === 2, o.counters);
});
// ── Mystic Reflection: the next creatures or planeswalkers to enter this turn (one event) enter as copies of the target ──
row('Mystic Reflection: the next entering event this turn (both Raise the Alarm tokens, any player\'s) are copies; later entries and next turn are not', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant'); H.t.active = H.G(a);
  check(L + ': cast at d\'s Hill Giant', !!H.cast(a + ':Mystic Reflection', { aim: hg, keepTurn: true }));
  check(L + ': resolved', H.G(a).you.graveyard.some(x => x.def.name === 'Mystic Reflection'));
  check(L + ': e\'s Raise the Alarm', !!H.cast(e + ':Raise the Alarm', { keepTurn: true }));
  const tk = H.G(e).bf.filter(o => o.isToken);
  check(L + ': both e tokens are Hill Giants 3/3', tk.length === 2 && tk.every(o => o.def.name === 'Hill Giant' && H.G(e).chars(o).power === 3), tk.map(o => o.def.name));
  const ib = H.put(a + ':Isamaru, Hound of Konda');
  check(L + ': a later entry is itself', ib.def.name === 'Isamaru, Hound of Konda', ib.def.name);
  noGap(H, L);
});
row('Mystic Reflection: it lasts only this turn; a target gone before entry still gives its last copiable values', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant'); H.t.active = H.G(a);
  H.cast(a + ':Mystic Reflection', { aim: hg, keepTurn: true });
  H.G(d).move(hg, 'graveyard'); H.settle();
  const ib = H.put(e + ':Isamaru, Hound of Konda');
  check(L + ': Isamaru enters as Hill Giant', ib.def.name === 'Hill Giant', ib.def.name);
  const H2 = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
  const hg2 = H2.put(d + ':Hill Giant'); H2.t.active = H2.G(a);
  H2.cast(a + ':Mystic Reflection', { aim: hg2, keepTurn: true });
  H2.t.round++;
  const ib2 = H2.put(e + ':Isamaru, Hound of Konda');
  check(L + ': next turn: Isamaru is itself', ib2.def.name === 'Isamaru, Hound of Konda', ib2.def.name);
  noGap(H, L); noGap(H2, L + ' (next turn)');
});
person('Mystic Reflection: the person chooses the target nonlegendary creature (a legendary one is not offered)', (H, L) => {
  H.put('op:Hill Giant'); H.put('op2:Isamaru, Hound of Konda'); H.put('op2:Aven Riftwatcher');
  H.ans.targets = ['Hill Giant'];
  H.cast('me:Mystic Reflection', { keepTurn: true });
  const q = H.asked.find(x => /Hill Giant/.test(x));
  check(L + ': asked; Isamaru (legendary) not offered', !!q && /Aven/.test(q) && !/Isamaru/.test(q), H.asked);
  const tk = (H.cast('op:Raise the Alarm', { keepTurn: true }), H.G('op').bf.filter(o => o.isToken));
  check(L + ': op\'s tokens are Hill Giants', tk.length === 2 && tk.every(o => o.def.name === 'Hill Giant'), tk.map(o => o.def.name));
  noGap(H, L);
});
// ── Saheeli, Sublime Artificer -2: target artifact you control becomes a copy of another target artifact or creature you control ──
row('Saheeli, Sublime Artificer -2: my Sol Ring becomes a copy of my Hill Giant (an artifact too) until end of turn; others untouched', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'); H.put(a + ':Hill Giant'); H.put(d + ':Sol Ring'); H.put(d + ':Isamaru, Hound of Konda');
  H.put(a + ':Saheeli, Sublime Artificer');
  check(L + ': -2 activated', !!H.activate(a + ':Saheeli, Sublime Artificer', 0, { loyalty: true }));
  check(L + ': Sol Ring is a Hill Giant 3/3 artifact creature', sr.def.name === 'Hill Giant' && H.G(a).chars(sr).power === 3 && sr.def.types.has('artifact') && sr.def.types.has('creature'), [sr.def.name, [...sr.def.types]]);
  check(L + ': my Hill Giant is unchanged (not an artifact)', !H.G(a).bf.find(o => o !== sr && o.def.name === 'Hill Giant').def.types.has('artifact'));
  check(L + ': d\'s Sol Ring untouched', H.bf(d).includes('Sol Ring'));
  H.t.cleanup();
  check(L + ': cleanup: Sol Ring again', sr.def.name === 'Sol Ring', sr.def.name);
  noGap(H, L);
});
row('Saheeli, Sublime Artificer -2: an opponent\'s creature is no legal second target', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'); H.put(d + ':Hill Giant'); H.put(e + ':Isamaru, Hound of Konda');
  H.put(a + ':Saheeli, Sublime Artificer');
  H.activate(a + ':Saheeli, Sublime Artificer', 0, { loyalty: true });
  check(L + ': Sol Ring stays itself', sr.def.name === 'Sol Ring', sr.def.name);
});
person('Saheeli, Sublime Artificer -2: the person chooses which artifact becomes a copy and of what', (H, L) => {
  const ms = H.put('me:Mind Stone'); H.put('me:Sol Ring'); H.put('me:Hill Giant'); H.put('me:Saheeli, Sublime Artificer');
  H.ans.targets = { seq: [['Mind Stone'], ['Sol Ring']] };
  H.activate('me:Saheeli, Sublime Artificer', 0, { loyalty: true });
  const qs = H.asked.filter(x => /Saheeli/.test(x));
  check(L + ': asked twice', qs.length >= 2, H.asked);
  check(L + ': Mind Stone is a Sol Ring', ms.def.name === 'Sol Ring', ms.def.name);
  noGap(H, L);
});
person('Echoing Deeps: the person is offered the land cards of every graveyard and may decline', (H, L) => {
  H.G('op').move(H.find('op:Ancient Tomb'), 'graveyard'); H.G('op2').move(H.find('op2:Hill Giant'), 'graveyard');
  H.ans.targets = [];
  const o = H.put('me:Echoing Deeps');
  const q = H.asked.find(x => /Echoing Deeps/.test(x));
  check(L + ': asked, Ancient Tomb offered, Hill Giant not', !!q && /Ancient Tomb/.test(q) && !/Hill Giant/.test(q), H.asked);
  check(L + ': declined: itself, untapped', o.def.name === 'Echoing Deeps' && !o.tapped, [o.def.name, o.tapped]);
  const H2 = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
  H2.G('op2').move(H2.find('op2:Ancient Tomb'), 'graveyard'); H2.ans.targets = ['Ancient Tomb'];
  const o2 = H2.put('me:Echoing Deeps');
  check(L + ': chosen: Ancient Tomb, tapped', o2.def.name === 'Ancient Tomb' && !!o2.tapped, [o2.def.name, o2.tapped]);
  noGap(H, L); noGap(H2, L + ' (chosen)');
});

console.log(`sim-part-t178: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
