#!/usr/bin/env node
'use strict';
// Part test T209 (top-5000 leftovers), each a general rule:
//  - read/keyword.js OWN.squad: the squad reminder's own cost sentence ("As an additional cost to cast this spell, you may pay
//    {N} any number of times.", 702.157a), which the data sometimes files as an additional cost of its own, is the keyword's
//    (Securitron Squadron: it was a "non-mana kicker", words:cost:additional).
//  - read/trigger_life.js 'exact': "whenever one or more opponents each lose exactly N life" (Ob Nixilis, Captive Kingpin): once
//    per life-loss event in which at least one opponent lost exactly N (603.2c), never for more or less.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t209-cards.json')).cards;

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

// -- Securitron Squadron: Squad {3}; "Whenever a creature token you control enters, put a +1/+1 counter on it." --
row('Securitron Squadron: squad paid twice: two token copies; each token gets a counter from each Squadron that sees it enter', (H, a, d, e, L) => {
  const g = H.G(a); g.pilot.wantsOptional = (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(2, max) : 0);
  const def = H.def('Securitron Squadron');
  check(L + ': no additional cost record left of the reminder', !(def.additional || []).length, def.additional);
  H.cast(a + ':Securitron Squadron');
  const sq = H.G(a).bf.filter(o => o.def.name === 'Securitron Squadron');
  check(L + ': three Squadrons (the card and two tokens)', sq.length === 3 && sq.filter(o => o.isToken).length === 2, H.bf(a));
  check(L + ': none for d or e', n(H, d, /Securitron/) === 0 && n(H, e, /Securitron/) === 0);
  const ctr = o => (o.counters && o.counters['+1/+1']) || 0;
  check(L + ': the card itself (not a token) gets none', sq.filter(o => !o.isToken).every(o => ctr(o) === 0), sq.map(ctr));
  check(L + ': each token gets three (the card and both tokens see each token enter, 603.6a)', sq.filter(o => o.isToken).every(o => ctr(o) === 3), sq.map(ctr));
  noGap(H, L);
});
row('Securitron Squadron: squad not paid: no token, no counter; a later token of d does not trigger it', (H, a, d, e, L) => {
  H.G(a).pilot.wantsOptional = () => 0;
  H.cast(a + ':Securitron Squadron');
  check(L + ': one Squadron, no token', n(H, a, /Securitron/) === 1 && !H.G(a).bf.some(o => o.isToken), H.bf(a));
  H.G(d).pilot.wantsOptional = (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(1, max) : 0);
  H.cast(d + ':Securitron Squadron');
  const mine = H.G(a).bf.find(o => o.def.name === 'Securitron Squadron'), tk = H.G(d).bf.find(o => o.isToken);
  check(L + ': d\'s token got two counters (from d\'s card and its own trigger)', tk && (tk.counters || {})['+1/+1'] === 2, tk && tk.counters);
  check(L + ': a\'s Squadron got nothing from d\'s token', !((mine.counters || {})['+1/+1']), mine.counters);
  noGap(H, L);
});
// -- Ob Nixilis, Captive Kingpin: "Whenever one or more opponents each lose exactly 1 life, put a +1/+1 counter on Ob Nixilis.
//    Exile the top card of your library. Until your next end step, you may play that card." --
const ob = (H, a) => H.G(a).bf.find(o => o.def.name === 'Ob Nixilis, Captive Kingpin');
row('Ob Nixilis: each opponent loses 1 at once (Zulaport Cutthroat): one trigger, one counter, one card exiled', (H, a, d, e, L) => {
  H.put(a + ':Ob Nixilis, Captive Kingpin'); H.put(a + ':Zulaport Cutthroat'); H.put(a + ':Ornithopter');
  const ex0 = H.z(a, 'exile').length, l0 = [H.G(d).you.life, H.G(e).you.life];
  H.cast(a + ':Lightning Bolt', { aim: a + ':Ornithopter' });
  check(L + ': d and e each lost exactly 1', H.G(d).you.life === l0[0] - 1 && H.G(e).you.life === l0[1] - 1, H.life());
  check(L + ': one +1/+1 counter on Ob Nixilis', (ob(H, a).counters || {})['+1/+1'] === 1, ob(H, a).counters);
  check(L + ': one card of a exiled', H.z(a, 'exile').length === ex0 + 1, H.z(a, 'exile'));
  check(L + ': d and e exile nothing', H.z(d, 'exile').length === 0 && H.z(e, 'exile').length === 0);
  noGap(H, L);
});
row('Ob Nixilis: one opponent loses 3 (Lightning Bolt to the face): no trigger; then one loses 1 (Blood Artist): a trigger', (H, a, d, e, L) => {
  H.put(a + ':Ob Nixilis, Captive Kingpin');
  H.cast(a + ':Lightning Bolt', { aim: 'player:' + d });
  check(L + ': no counter after a loss of 3', !((ob(H, a).counters || {})['+1/+1']), ob(H, a).counters);
  H.put(a + ':Blood Artist'); H.put(a + ':Ornithopter');
  const l0 = H.G(a).you.life, ld = [H.G(d).you.life, H.G(e).you.life];
  H.aim(H.G(a), 'player:' + d);
  H.G(a).move(H.ref(a + ':Ornithopter').o, 'graveyard'); H.settle();
  check(L + ': d lost 1, a gained 1', H.G(d).you.life === ld[0] - 1 && H.G(a).you.life === l0 + 1, H.life());
  check(L + ': one +1/+1 counter on Ob Nixilis', (ob(H, a).counters || {})['+1/+1'] === 1, ob(H, a).counters);
  noGap(H, L);
});
row('Ob Nixilis: a loses 1 itself: no trigger (opponents only; an opponent losing 1 to another opponent would count)', (H, a, d, e, L) => {
  H.put(a + ':Ob Nixilis, Captive Kingpin'); H.put(d + ':Blood Artist'); H.put(d + ':Ornithopter');
  const la = H.G(a).you.life;
  H.aim(H.G(d), 'player:' + a);
  H.G(d).move(H.ref(d + ':Ornithopter').o, 'graveyard'); H.settle();
  check(L + ': a lost 1 (d\'s Blood Artist)', H.G(a).you.life === la - 1, H.life());
  check(L + ': no counter', !((ob(H, a).counters || {})['+1/+1']), [ob(H, a).counters, H.life()]);
  noGap(H, L);
});
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
