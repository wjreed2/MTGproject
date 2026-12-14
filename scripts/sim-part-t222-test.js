#!/usr/bin/env node
'use strict';
// Part test T222 (rank <= 10000 shard, T212's list continued: counted quantities and repeat-for-each), each a general rule
// in read/amount.js + filter.js (or the part's reader), played on three seats: every row runs with the card's controller on
// each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t222-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL.concat(['Hill Giant x3', 'Walking Corpse x3']), op: ALL.concat(['Hill Giant x3', 'Walking Corpse x3']), op2: ALL.concat(['Hill Giant x3', 'Walking Corpse x3']) }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const life = (H, s) => H.G(s).you.life;

// -- Command the Dreadhorde: "Choose any number of target creature and/or planeswalker cards in graveyards. Command the Dreadhorde
//    deals damage to you equal to the total mana value of those cards. Put them onto the battlefield under your control." --
row('Command the Dreadhorde: a Hill Giant (4) from d\'s graveyard and a Walking Corpse (2) from e\'s: a takes 6, both come back under a', (H, a, d, e, L) => {
  const g = H.G(a); H.put(d + ':Hill Giant', 'graveyard'); H.put(e + ':Walking Corpse', 'graveyard');
  const l0 = [life(H, a), life(H, d), life(H, e)];
  H.ans.targets = ['Hill Giant', 'Walking Corpse']; g.pilot.chooseTargets = null;
  H.cast(a + ':Command the Dreadhorde');
  check(L + ': both on a\'s battlefield', n(H, a, /Hill Giant|Walking Corpse/) === 2, H.bf(a));
  check(L + ': a lost 6, d and e nothing', life(H, a) === l0[0] - 6 && life(H, d) === l0[1] && life(H, e) === l0[2], H.life());
  noGap(H, L);
});

// -- Ensnared by the Mara: "Each opponent faces a villainous choice — They exile cards from the top of their library until they exile a
//    nonland card, then you may cast that card without paying its mana cost, or that player exiles the top four cards of their library and
//    Ensnared by the Mara deals damage equal to the total mana value of those exiled cards to that player." --
row('Ensnared by the Mara: d and e take the four: each loses the total mana value of their own four exiled cards', (H, a, d, e, L) => {
  const lib = s => H.G(s).you.library;
  const tops = { [d]: ['Hill Giant', 'Opt', 'Forest', 'Sol Ring'], [e]: ['Divination', 'Island', 'Walking Corpse', 'Lightning Bolt'] };
  for (const s of [d, e]) { for (const c of tops[s].slice().reverse()) { const o = H.put(s + ':' + c, 'library'); const L2 = lib(s); L2.splice(L2.indexOf(o), 1); L2.unshift(o); } H.G(s).pilot.chooseModes = () => [1]; }
  const l0 = [life(H, a), life(H, d), life(H, e)];
  H.cast(a + ':Ensnared by the Mara');
  check(L + ': d lost 6 (4+1+0+1)', life(H, d) === l0[1] - 6, [H.life(), H.z(d, 'exile')]);
  check(L + ': e lost 6 (3+0+2+1)', life(H, e) === l0[2] - 6, [H.life(), H.z(e, 'exile')]);
  check(L + ': a unchanged', life(H, a) === l0[0]);
  noGap(H, L);
});

// -- Quintorius Kand: "−6: Exile any number of target cards from your graveyard. Add {R} for each card exiled this way. You may play
//    those cards this turn." (a loyalty ability with targets is not a mana ability: the add follows the exile, 605.1a) --
row('Quintorius Kand −6: three cards in a\'s graveyard targeted: three {R}, the three in exile', (H, a, d, e, L) => {
  const g = H.G(a);
  for (const c of ['Hill Giant', 'Opt', 'Forest']) H.put(a + ':' + c, 'graveyard'); H.put(d + ':Divination', 'graveyard');
  const q = H.put(a + ':Quintorius Kand'); q.counters = Object.assign(q.counters || {}, { loyalty: 7 }); g.dirty();
  H.activate(a + ':Quintorius Kand', 2, { loyalty: true, keepPool: true });
  const red = g.you.pool.filter(m => m === 'R' || (m && (m.c === 'R' || m.color === 'R'))).length;
  check(L + ': three {R} floating', red === 3, g.you.pool);
  check(L + ': a\'s three cards exiled', H.z(a, 'exile').filter(x => /Hill Giant|Opt|Forest/.test(x)).length === 3, [H.z(a, 'exile'), H.z(a, 'graveyard'), H.log(/Quintorius|exile|Add/, 6)]);
  check(L + ': d\'s Divination untouched', H.z(d, 'graveyard').includes('Divination'));
  noGap(H, L);
});

// -- the turn's cast log: "for each spell you've cast this turn from anywhere other than your hand" (Surge of Brilliance), "X is 1
//    plus the number of spells you've cast from anywhere other than your hand this turn" (Impending Flux) --
row('Surge of Brilliance: Think Twice by flashback, then Surge from the hand: draws 1 (d\'s flashback does not count)', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Think Twice', 'graveyard'); H.put(d + ':Think Twice', 'graveyard');
  check(L + ': d flashed back Think Twice', !!H.cast(d + ':Think Twice', { from: 'graveyard', mode: 'flashback' }));
  check(L + ': a flashed back Think Twice', !!H.cast(a + ':Think Twice', { from: 'graveyard', mode: 'flashback' }));
  H.put(a + ':Surge of Brilliance', 'hand'); const h0 = g.you.hand.length;
  H.cast(a + ':Surge of Brilliance');
  check(L + ': drew 1', g.you.hand.length === h0 - 1 + 1, g.you.hand.length - h0 + 1);
  noGap(H, L);
});
row('Surge of Brilliance: nothing cast from elsewhere: draws nothing', (H, a, d, e, L) => {
  const g = H.G(a); H.cast(a + ':Opt'); H.put(a + ':Surge of Brilliance', 'hand'); const h0 = g.you.hand.length;
  H.cast(a + ':Surge of Brilliance');
  check(L + ': drew 0', g.you.hand.length === h0 - 1, g.you.hand.length - h0 + 1);
  noGap(H, L);
});
row('Impending Flux: after one flashback, X = 2 to each opponent and each creature they control (not a\'s)', (H, a, d, e, L) => {
  H.put(a + ':Think Twice', 'graveyard'); H.cast(a + ':Think Twice', { from: 'graveyard', mode: 'flashback' });
  H.put(d + ':Walking Corpse'); H.put(e + ':Hill Giant'); H.put(a + ':Walking Corpse');
  const l0 = [life(H, a), life(H, d), life(H, e)];
  H.cast(a + ':Impending Flux');
  check(L + ': d and e lost 2, a nothing', life(H, d) === l0[1] - 2 && life(H, e) === l0[2] - 2 && life(H, a) === l0[0], H.life());
  check(L + ': d\'s Corpse died, e\'s Giant (3/3) lives, a\'s Corpse untouched', n(H, d, /Walking Corpse/) === 0 && n(H, e, /Hill Giant/) === 1 && n(H, a, /Walking Corpse/) === 1, [H.bf(d), H.bf(e), H.bf(a)]);
  noGap(H, L);
});

// -- Sentinel Tower: "Whenever an instant or sorcery spell is cast during your turn, this artifact deals damage to any target equal to 1
//    plus the number of instant and sorcery spells cast before that spell this turn." (every player's, in the table's cast order) --
row('Sentinel Tower: a casts Opt (1), d answers with Opt (2), a casts Divination (3): 6 damage in all', (H, a, d, e, L) => {
  H.put(a + ':Sentinel Tower'); const g = H.G(a);
  const tot = () => S.reduce((k, s) => k + life(H, s), 0); const t0 = tot(); H.t.active = g;
  H.cast(a + ':Opt', { aim: 'player:' + d, keepTurn: true }); const t1 = tot();
  H.cast(d + ':Opt', { keepTurn: true }); const t2 = tot();
  H.cast(a + ':Divination', { aim: 'player:' + d, keepTurn: true }); const t3 = tot();
  check(L + ': 1, then 2, then 3', t0 - t1 === 1 && t1 - t2 === 2 && t2 - t3 === 3, [t0 - t1, t1 - t2, t2 - t3, H.log(/Sentinel/, 6)]);
  H.t.active = H.G(d); const t4 = tot(); H.cast(a + ':Opt', { keepTurn: true });
  check(L + ': not on d\'s turn', tot() === t4, t4 - tot());
  noGap(H, L);
});

// -- Commander's Insight: "Target player draws X cards plus an additional card for each time they've cast a commander from the command
//    zone this game." (that player's casts, not the caster's) --
row('Commander\'s Insight X=1 on d, who cast a commander twice (a three times): d draws 3', (H, a, d, e, L) => {
  H.G(d).you.commanderCasts = 2; H.G(a).you.commanderCasts = 3;
  const h0 = [H.G(a).you.hand.length, H.G(d).you.hand.length, H.G(e).you.hand.length];
  H.put(a + ':Commander\'s Insight', 'hand');
  H.cast(a + ':Commander\'s Insight', { x: 1, aim: 'player:' + d });
  check(L + ': d drew 3', H.G(d).you.hand.length === h0[1] + 3, H.G(d).you.hand.length - h0[1]);
  check(L + ': a and e drew none', H.G(a).you.hand.length === h0[0] && H.G(e).you.hand.length === h0[2], [H.G(a).you.hand.length - h0[0], H.G(e).you.hand.length - h0[2]]);
  noGap(H, L);
});

console.log(`sim-part-t222: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
