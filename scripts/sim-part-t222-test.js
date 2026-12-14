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

// -- repeat for each opponent the amount part counts: "At the beginning of your end step, investigate for each opponent who lost life this
//    turn." (Teysa, Opulent Oligarch); "each opponent loses 2 life. Then for each opponent who has less life than you, create a 1/3 …
//    Plaguebearer of Nurgle" (Great Unclean One) --
row('Teysa, Opulent Oligarch: d lost life this turn, e did not: one Clue at a\'s end step; sacrificing it makes a Spirit', (H, a, d, e, L) => {
  H.put(a + ':Teysa, Opulent Oligarch'); const g = H.G(a);
  H.turn(a, { main1: () => H.cast(a + ':Lightning Bolt', { aim: 'player:' + d, keepTurn: true }) });
  const clues = () => g.bf.filter(o => o.isToken && /Clue/.test(o.def.name)).length;
  check(L + ': one Clue', clues() === 1, H.bf(a));
  check(L + ': no Clue for d or e', !H.G(d).bf.concat(H.G(e).bf).some(o => o.isToken), [H.bf(d), H.bf(e)]);
  const cl = g.bf.find(o => o.isToken && /Clue/.test(o.def.name)); if (cl) { cl.tapped = false; g.dirty(); }
  check(L + ': the Clue cracked', H.activate(a + ':Clue', 0, { pool: ['C', 'C'] }) === true && clues() === 0);
  check(L + ': a 1/1 flying Spirit', g.bf.filter(o => o.isToken && /Spirit/.test(o.def.name)).length === 1, H.bf(a));
  noGap(H, L);
});
row('Great Unclean One: a 40, d 41, e 42 at a\'s end step: both lose 2 (39, 40): one Plaguebearer (e is not below a)', (H, a, d, e, L) => {
  H.put(a + ':Great Unclean One'); H.G(a).you.life = 40; H.G(d).you.life = 41; H.G(e).you.life = 42;
  H.turn(a, {});
  const pb = H.G(a).bf.filter(o => o.isToken && /Plaguebearer/.test(o.def.name));
  check(L + ': d 39, e 40', life(H, d) === 39 && life(H, e) === 40, H.life());
  check(L + ': one 1/3 Plaguebearer of Nurgle', pb.length === 1 && H.G(a).chars(pb[0]).toughness === 3, H.bf(a));
  noGap(H, L);
});

// -- Celeborn the Wise: "Whenever you scry, Celeborn gets +1/+1 until end of turn for each card looked at while scrying this way." --
row('Celeborn the Wise: a casts Preordain (scry 2): +2/+2; d\'s Opt (scry 1) does nothing to it', (H, a, d, e, L) => {
  H.put(a + ':Celeborn the Wise'); const p0 = H.pt(a + ':Celeborn the Wise').split('/').map(Number);
  H.cast(d + ':Opt');
  check(L + ': unchanged after d\'s scry', H.pt(a + ':Celeborn the Wise') === p0.join('/'), H.pt(a + ':Celeborn the Wise'));
  H.cast(a + ':Preordain');
  check(L + ': +2/+2', H.pt(a + ':Celeborn the Wise') === (p0[0] + 2) + '/' + (p0[1] + 2), [p0, H.pt(a + ':Celeborn the Wise')]);
  noGap(H, L);
});

// -- explore as a mode and before another step: "• Target creature you control explores, then it explores again." (Over the Edge);
//    "Whenever you gain life, Amalia Benavides Aguirre explores. Then destroy all other creatures if its power is exactly 20." --
const onTop = (H, s, names) => { const L2 = H.G(s).you.library; for (const c of names.slice().reverse()) { const o = H.put(s + ':' + c, 'library'); L2.splice(L2.indexOf(o), 1); L2.unshift(o); } };
row('Over the Edge, explore mode: a\'s Hill Giant explores twice over Forest, Island: both lands to the hand, no counter', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Hill Giant'); onTop(H, a, ['Forest', 'Island']); const h0 = g.you.hand.length;
  H.ans.targets = ['Hill Giant'];
  H.cast(a + ':Over the Edge', { modes: [1], aim: H.ref(a + ':Hill Giant').o });
  check(L + ': two lands into the hand', g.you.hand.length === h0 + 2 && g.you.hand.filter(o => /^(Forest|Island)$/.test(o.def.name)).length === 2, [g.you.hand.length - h0, H.z(a, 'hand')]);
  check(L + ': no counter on the Giant', H.ctr(a + ':Hill Giant') === 0, H.ctr(a + ':Hill Giant'));
  noGap(H, L);
});
row('Amalia Benavides Aguirre at 19 power gains life, explores over a Hill Giant: 20, every other creature destroyed', (H, a, d, e, L) => {
  const am = H.put(a + ':Amalia Benavides Aguirre'); const base = +H.pt(a + ':Amalia Benavides Aguirre').split('/')[0]; am.counters = Object.assign(am.counters || {}, { '+1/+1': 19 - base }); H.G(a).dirty();
  H.put(a + ':Walking Corpse'); H.put(d + ':Hill Giant'); H.put(e + ':Walking Corpse'); onTop(H, a, ['Hill Giant']);
  H.cast(a + ':Sacred Nectar');
  check(L + ': Amalia 20 power', +H.pt(a + ':Amalia Benavides Aguirre').split('/')[0] === 20, H.pt(a + ':Amalia Benavides Aguirre'));
  check(L + ': the others destroyed', n(H, a, /Walking Corpse/) === 0 && n(H, d, /Hill Giant/) === 0 && n(H, e, /Walking Corpse/) === 0, [H.bf(a), H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Amalia Benavides Aguirre with no counters gains life, explores over a Forest: Forest to the hand, nothing destroyed', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Amalia Benavides Aguirre'); const p0 = H.pt(a + ':Amalia Benavides Aguirre'); H.put(d + ':Hill Giant'); onTop(H, a, ['Forest']);
  H.cast(a + ':Sacred Nectar');
  check(L + ': Forest in the hand, no counter', H.z(a, 'hand').includes('Forest') && H.pt(a + ':Amalia Benavides Aguirre') === p0, [H.z(a, 'hand'), H.pt(a + ':Amalia Benavides Aguirre')]);
  check(L + ': d\'s Giant lives', n(H, d, /Hill Giant/) === 1);
  noGap(H, L);
});

console.log(`sim-part-t222: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
