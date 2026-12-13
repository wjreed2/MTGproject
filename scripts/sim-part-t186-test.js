#!/usr/bin/env node
'use strict';
// Part test T186 (single cards from ranks 2501-5000 of the top 5000), each a general rule:
//  - read/trigger_turn_ends.js: the data files some "At end of combat ..." heads under end_step; an end-of-combat head is
//    re-filed to its own event (511.1). "at end of combat on your turn" (only your own combat), an ability word before the head,
//    and another intervening if the trigger's condition holds ("if you attacked this turn": the general condition path, 603.4)
//    (Rose, Cutthroat Raider). read/amount.js: "for each opponent you attacked" is a count of players (the opponents attacked
//    this turn), never a filter on permanents (it read 0 with no permanent there and a gap with one).
//  - read/branch.js + filter.js: "if you control a white permanent other than that creature or Sorin" (Sorin, Ravenous
//    Neonate's -6): the creature the ability acted on and the source are both left out of the count. read/put_counter.js: a
//    counter step with no words or target of its own in an ability with one target ("Put a lifelink counter on it") goes on that
//    target, not on the source (silent fault: Sorin put the counter on himself).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const F = require('../engine2/sim/filter');
const cards = require(path.join(__dirname, 'fixtures/parts/t186-cards.json')).cards;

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
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const junk = (H, s) => H.bf(s).filter(n => /^Junk/.test(n)).length;

// Rose: at end of combat on a's turn, one Junk per opponent a attacked; nothing on a turn a did not attack, nothing in another's combat
row('Rose, Cutthroat Raider: at end of combat on your turn, if you attacked, a Junk token for each opponent you attacked', (H, a, d, e, L) => {
  H.put(a + ':Rose, Cutthroat Raider'); H.put(a + ':Hill Giant');
  H.turn(a, { attack: [[a + ':Rose, Cutthroat Raider', d], [a + ':Hill Giant', e]] });
  check(L + ': two Junk tokens for a (two opponents attacked)', junk(H, a) === 2, H.bf(a));
  check(L + ': no Junk for d or e', junk(H, d) === 0 && junk(H, e) === 0, [H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Rose, Cutthroat Raider: one opponent attacked gives one Junk; no attack, no Junk; another player\'s combat, no Junk', (H, a, d, e, L) => {
  H.put(a + ':Rose, Cutthroat Raider'); H.put(a + ':Hill Giant'); H.put(d + ':Raging Goblin');
  H.turn(a, { attack: [[a + ':Rose, Cutthroat Raider', d], [a + ':Hill Giant', d]] });
  check(L + ': one Junk (both attacked the same opponent)', junk(H, a) === 1, H.bf(a));
  H.turn(d, { attack: [[d + ':Raging Goblin', a]] });
  check(L + ': still one Junk after d\'s combat (not a\'s turn)', junk(H, a) === 1, H.bf(a));
  H.turn(a, {});
  check(L + ': still one Junk after a turn a did not attack', junk(H, a) === 1, H.bf(a));
  noGap(H, L);
});

// Sorin, Ravenous Neonate -6: gain control of d's creature, it becomes a Vampire, a lifelink counter only if a controls another white permanent
const sorin = (H, a) => { const o = H.put(a + ':Sorin of House Markov'); (o.home || H.G(a)).transform(o); o.counters = Object.assign({}, o.counters, { loyalty: 8 }); H.G(a).dirty && H.G(a).dirty(); return o; };
row('Sorin, Ravenous Neonate -6: another white permanent you control: the stolen creature gets a lifelink counter', (H, a, d, e, L) => {
  sorin(H, a); H.put(a + ':Savannah Lions'); H.put(d + ':Hill Giant'); H.put(e + ':Raging Goblin');
  const r = H.activate(a + ':Sorin, Ravenous Neonate', 2, { loyalty: true, aim: d + ':Hill Giant' });
  check(L + ': activated', r === true, r);
  check(L + ': a controls Hill Giant, d does not', H.bf(a).some(n => /^Hill Giant/.test(n)) && !H.bf(d).some(n => /^Hill Giant/.test(n)), [H.bf(a), H.bf(d)]);
  { const { g, o } = H.ref(a + ':Hill Giant'); check(L + ': it is a Vampire in addition to a Giant', !!o && F.hasSub(o.home || g, o, 'vampire') && F.hasSub(o.home || g, o, 'giant')); }
  check(L + ': no lifelink counter on Sorin itself', H.ctr(a + ':Sorin, Ravenous Neonate', 'lifelink') === 0);
  check(L + ': lifelink counter on it', H.ctr(a + ':Hill Giant', 'lifelink') === 1, H.ctr(a + ':Hill Giant', 'lifelink'));
  check(L + ': e untouched', H.bf(e).some(n => /^Raging Goblin/.test(n)) && H.ctr(e + ':Raging Goblin', 'lifelink') === 0, H.bf(e));
  noGap(H, L);
});
row('Sorin, Ravenous Neonate -6: the only other white permanent is the creature taken: no lifelink counter', (H, a, d, e, L) => {
  sorin(H, a); H.put(d + ':Savannah Lions'); H.put(e + ':Ornithopter');
  const r = H.activate(a + ':Sorin, Ravenous Neonate', 2, { loyalty: true, aim: d + ':Savannah Lions' });
  check(L + ': activated', r === true, r);
  check(L + ': a controls Savannah Lions', H.bf(a).some(n => /^Savannah Lions/.test(n)) && !H.bf(d).some(n => /^Savannah Lions/.test(n)), [H.bf(a), H.bf(d)]);
  check(L + ': no lifelink counter (that creature and Sorin do not count; e\'s permanents are not a\'s)', H.ctr(a + ':Savannah Lions', 'lifelink') === 0, H.ctr(a + ':Savannah Lions', 'lifelink'));
  noGap(H, L);
});
{ // the person (seat me) chooses the creature to take
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Sorin, Ravenous Neonate -6 [person]';
  try {
    sorin(H, 'me'); H.put('me:Savannah Lions'); H.put('op:Hill Giant'); H.put('op2:Raging Goblin');
    H.ans.targets = ['Raging Goblin'];
    const r = H.activate('me:Sorin, Ravenous Neonate', 2, { loyalty: true });
    check(L + ': activated', r === true, r);
    check(L + ': the person was asked', H.asked.some(x => /Sorin|target|creature/i.test(x)), H.asked);
    check(L + ': me controls the Goblin the person chose, with a lifelink counter', H.bf('me').some(n => /^Raging Goblin/.test(n)) && H.ctr('me:Raging Goblin', 'lifelink') === 1, [H.bf('me'), H.asked]);
    check(L + ': op keeps Hill Giant', H.bf('op').some(n => /^Hill Giant/.test(n)), H.bf('op'));
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

console.log(`sim-part-t186: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
