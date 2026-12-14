#!/usr/bin/env node
'use strict';
// Part test T213 (rank <= 10000: granted abilities and keywords, statics, keyword parts), each a general rule:
//  - read/grant_ability.js staticOf 'grant_cantlose': 'Equipped/Enchanted creature has "You can't lose the game and your
//    opponents can't win the game."' (Cloudsteel Kirin; 104.3a, 104.2): while attached, the creature's controller can't lose
//    and that player's opponents can't win (Table#_cantStatic).
//  - read/grant_ability.js staticOf 'own_keyword' partner: the deck-building keyword's own line "Partner—<name>" filed as a
//    grant (Leonardo, the Balance; 702.124): the card's keyword, nothing in play.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t213-cards.json')).cards;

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
const unreadOf = def => [].concat(...['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements'].map(k => (def[k] || []).map(r => r.a || r)))
  .flatMap(a => a.effects || []).filter(x => x.rd && x.rd.unread).map(x => x.rd.unread);

// -- Cloudsteel Kirin: Equipped creature has flying and "You can't lose the game and your opponents can't win the game." --
row('Cloudsteel Kirin attached to a\'s creature: a at 0 life stays in; unattached it does nothing', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Cloudsteel Kirin')).length === 0, unreadOf(H.def('Cloudsteel Kirin')));
  const m = H.put(a + ':Memnite'); H.put(a + ':Cloudsteel Kirin', 'battlefield', { attachTo: m });
  check(L + ': the creature has flying', H.kws(a + ':Memnite').includes('flying'), H.kws(a + ':Memnite'));
  H.G(a).you.life = 0; H.G(d).you.life = 0; H.settle();
  check(L + ': a is still in the game', !H.G(a).eliminated);
  check(L + ': d (no Kirin on its creature) lost', H.G(d).eliminated);
  check(L + ': e still in', !H.G(e).eliminated);
  noGap(H, L);
});
row('Cloudsteel Kirin on its own (a creature, not attached): its controller can lose', (H, a, d, e, L) => {
  H.put(a + ':Cloudsteel Kirin');
  H.G(a).you.life = 0; H.settle();
  check(L + ': a lost', H.G(a).eliminated);
});
row('Cloudsteel Kirin of a attached to d\'s creature: d can\'t lose, a can; d\'s opponents (a and e) can\'t win', (H, a, d, e, L) => {
  const m = H.put(d + ':Memnite'); H.put(a + ':Cloudsteel Kirin', 'battlefield', { attachTo: m });
  H.G(a).you.life = 0; H.G(d).you.life = 0; H.settle();
  check(L + ': d still in', !H.G(d).eliminated);
  check(L + ': a lost', H.G(a).eliminated);
  check(L + ': e can\'t win', H.t.cantWin(H.G(e)) && !H.t.cantWin(H.G(d)));
});
row('Cloudsteel Kirin: the creature leaves, the static goes with it', (H, a, d, e, L) => {
  const m = H.put(a + ':Memnite'); H.put(a + ':Cloudsteel Kirin', 'battlefield', { attachTo: m });
  H.G(a).move(m, 'graveyard'); H.settle();
  H.G(a).you.life = 0; H.settle();
  check(L + ': a lost', H.G(a).eliminated);
});

// -- Leonardo, the Balance: "Partner—Character select" is the deck-building keyword, read; nothing in play --
row('Leonardo, the Balance: the partner line is the card\'s keyword, no unread grant, no gap on the battlefield', (H, a, d, e, L) => {
  const def = H.def('Leonardo, the Balance');
  check(L + ': keyword partner', def.keywords.has('partner'));
  check(L + ': nothing unread', unreadOf(def).length === 0, unreadOf(def));
  H.put(a + ':Leonardo, the Balance');
  noGap(H, L);
});

// -- The Tenth Doctor: "Whenever you attack, exile cards from the top of your library until you exile a nonland card. Put three
//    time counters on it. If it doesn't have suspend, it gains suspend." --
const top = (H, s, names) => { const g = H.G(s); for (const n of names.slice().reverse()) { const o = g.you.library.find(x => x.def.name === n); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); } };
row('The Tenth Doctor: attacking exiles the land and Llanowar Elves; the Elves get three time counters and suspend; the upkeep removes one', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('The Tenth Doctor')).length === 0, unreadOf(H.def('The Tenth Doctor')));
  H.put(a + ':The Tenth Doctor'); top(H, a, ['Plains', 'Island', 'Llanowar Elves']);
  H.turn(a, { attack: [[a + ':The Tenth Doctor', d]] });
  const el = H.G(a).you.exile.find(o => o.def.name === 'Llanowar Elves');
  check(L + ': Elves exiled with three time counters', el && el.counters && el.counters.time === 3, el && el.counters);
  check(L + ': Island exiled too', H.z(a, 'exile').includes('Island'));
  check(L + ': the Elves are suspended', el && H.G(a).suspendedNow(el));
  check(L + ': nothing exiled from d or e', !H.z(d, 'exile').length && !H.z(e, 'exile').length);
  H.G(a).suspendUpkeep(); H.settle();
  check(L + ': one time counter removed at the upkeep', el && el.counters.time === 2, el && el.counters);
});
// -- Jhoira of the Ghitu: "{2}, Exile a nonland card from your hand: Put four time counters on the exiled card. If it doesn't
//    have suspend, it gains suspend." --
row('Jhoira of the Ghitu: the exiled card (Craterhoof Behemoth) gets four time counters and suspend', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Jhoira of the Ghitu')).length === 0, unreadOf(H.def('Jhoira of the Ghitu')));
  H.put(a + ':Jhoira of the Ghitu'); H.put(a + ':Craterhoof Behemoth', 'hand');
  const r = H.activate(a + ':Jhoira of the Ghitu', 0, { pool: ['C', 'C'] });
  const ex = H.G(a).you.exile.filter(o => !o.def.isLand);
  check(L + ': activated', r === true, r);
  check(L + ': Craterhoof exiled with four time counters, suspended', ex.length === 1 && ex[0].def.name === 'Craterhoof Behemoth' && ex[0].counters.time === 4 && H.G(a).suspendedNow(ex[0]), ex.map(o => o.def.name + JSON.stringify(o.counters)));
  noGap(H, L);
});

// -- Merchant of Truth: "Whenever another nontoken creature you control dies, investigate. Clues you control have exalted." --
row('Merchant of Truth: a dies, a Clue for a only; the Clue has exalted; a lone attacker of a gets +1/+1', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Merchant of Truth')).length === 0);
  H.put(a + ':Merchant of Truth'); H.put(a + ':Memnite'); H.put(a + ':Llanowar Elves'); H.put(d + ':Memnite');
  H.G(a).move(H.ref(a + ':Llanowar Elves').o, 'graveyard'); H.settle();
  check(L + ': one Clue for a, none for d or e', H.bf(a).filter(x => /^Clue/.test(x)).length === 1 && !H.bf(d).some(x => /^Clue/.test(x)) && !H.bf(e).some(x => /^Clue/.test(x)), [H.bf(a), H.bf(d)]);
  check(L + ': the Clue has exalted, the creatures do not', H.kws(a + ':Clue').includes('exalted') && !H.kws(a + ':Memnite').includes('exalted') && !H.kws(d + ':Memnite').includes('exalted'));
  const l0 = H.G(d).you.life;
  H.turn(a, { attack: [[a + ':Memnite', d]] });
  check(L + ': Memnite (1/1) dealt 2 with exalted', l0 - H.G(d).you.life === 2, l0 - H.G(d).you.life);
  noGap(H, L);
});

console.log(`sim-part-t213: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
