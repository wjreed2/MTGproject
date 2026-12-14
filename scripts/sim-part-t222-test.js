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

// -- Geth's Summons: "Return up to one target creature card from your graveyard to the battlefield. Corrupted — For each opponent who has
//    three or more poison counters as you cast this spell, put up to one target creature card from that player's graveyard onto the
//    battlefield under your control." --
row('Geth\'s Summons: d has 3 poison, e has 2: a\'s Giant returns, d\'s Corpse comes to a, e\'s Giant stays', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant', 'graveyard'); H.put(d + ':Walking Corpse', 'graveyard'); H.put(e + ':Hill Giant', 'graveyard');
  H.G(d).you.poison = 3; H.G(e).you.poison = 2;
  H.cast(a + ':Geth\'s Summons');
  check(L + ': a has the Giant and the Corpse', n(H, a, /Hill Giant/) === 1 && n(H, a, /Walking Corpse/) === 1, H.bf(a));
  check(L + ': e\'s Giant still in e\'s graveyard', H.z(e, 'graveyard').includes('Hill Giant') && !H.z(d, 'graveyard').includes('Walking Corpse'), [H.z(d, 'graveyard'), H.z(e, 'graveyard')]);
  check(L + ': nothing on d or e\'s battlefield', n(H, d, /Hill Giant|Walking Corpse/) === 0 && n(H, e, /Hill Giant|Walking Corpse/) === 0);
  noGap(H, L);
});

// -- cost reductions about the spell being cast: "Spells you cast cost {1} less to cast for each card with the same name as that spell in
//    your graveyard." (Locket of Yesterdays); "Spells you cast cost {1} less to cast for each card type they share with cards exiled with
//    this creature." (Cemetery Prowler) --
const cost = (H, s, name) => { const g = H.G(s), ob = H.find(s + ':' + name, ['hand']) || H.put(s + ':' + name, 'hand'); return g.spellCost(ob, ob.def.cost || ob.def.manaCost).generic; };
row('Locket of Yesterdays: two Hill Giants in a\'s graveyard (one in d\'s): a\'s third Giant costs 2 less, Walking Corpse nothing; d pays full', (H, a, d, e, L) => {
  const g = H.G(a), gs = g.you.library.concat(g.you.hand).filter(o => o.def.name === 'Hill Giant');
  const c0 = cost(H, a, 'Hill Giant'), cw = cost(H, a, 'Walking Corpse'), cd = cost(H, d, 'Hill Giant');
  const inHand = H.find(a + ':Hill Giant', ['hand']); for (const o of gs.filter(o => o !== inHand).slice(0, 2)) g.move(o, 'graveyard');
  H.put(a + ':Locket of Yesterdays'); H.put(d + ':Walking Corpse', 'graveyard');
  check(L + ': two Giants in a\'s graveyard', H.z(a, 'graveyard').filter(x => x === 'Hill Giant').length === 2, H.z(a, 'graveyard'));
  check(L + ': a\'s Hill Giant {2} less, Walking Corpse unchanged', cost(H, a, 'Hill Giant') === c0 - 2 && cost(H, a, 'Walking Corpse') === cw, [c0, cost(H, a, 'Hill Giant'), cw, cost(H, a, 'Walking Corpse')]);
  check(L + ': d\'s Hill Giant unchanged', cost(H, d, 'Hill Giant') === cd);
  noGap(H, L);
});
row('Cemetery Prowler enters and exiles d\'s Hill Giant: a\'s creature spells {1} less, a sorcery not; d\'s creatures not', (H, a, d, e, L) => {
  const c0 = [cost(H, a, 'Hill Giant'), cost(H, a, 'Divination'), cost(H, d, 'Hill Giant')];
  H.put(d + ':Hill Giant', 'graveyard'); H.cast(a + ':Cemetery Prowler');
  check(L + ': d\'s Hill Giant exiled', H.z(d, 'exile').includes('Hill Giant'), [H.z(d, 'exile'), H.z(d, 'graveyard')]);
  check(L + ': a\'s Hill Giant {1} less, Divination unchanged', cost(H, a, 'Hill Giant') === c0[0] - 1 && cost(H, a, 'Divination') === c0[1], [c0, cost(H, a, 'Hill Giant'), cost(H, a, 'Divination')]);
  check(L + ': d\'s Hill Giant unchanged', cost(H, d, 'Hill Giant') === c0[2]);
  noGap(H, L);
});

// -- The Kenriths' Royal Funeral: "When … enters, exile up to two target legendary creature cards from your graveyard. You draw X cards and
//    you lose X life, where X is the greatest mana value among cards exiled this way. Legendary spells you cast cost {1} less to cast for
//    each card exiled with The Kenriths' Royal Funeral." --
row('The Kenriths\' Royal Funeral exiles Isamaru (1) and Kiki-Jiki (5): a draws 5, loses 5; Kenrith {2} less, Hill Giant not', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Isamaru, Hound of Konda', 'graveyard'); H.put(a + ':Kiki-Jiki, Mirror Breaker', 'graveyard');
  const ct = cost(H, a, 'Kenrith, the Returned King'), cg = cost(H, a, 'Hill Giant'), ctd = cost(H, d, 'Kenrith, the Returned King');
  H.put(a + ':The Kenriths\' Royal Funeral', 'hand'); const h0 = g.hand ? 0 : g.you.hand.length, l0 = [life(H, a), life(H, d)];
  H.cast(a + ':The Kenriths\' Royal Funeral');
  check(L + ': both exiled', H.z(a, 'exile').filter(x => /Isamaru|Kiki-Jiki/.test(x)).length === 2, [H.z(a, 'exile'), H.z(a, 'graveyard')]);
  check(L + ': drew 5', g.you.hand.length === h0 - 1 + 5, g.you.hand.length - h0 + 1);
  check(L + ': a lost 5, d nothing', life(H, a) === l0[0] - 5 && life(H, d) === l0[1], H.life());
  check(L + ': Kenrith {2} less, Hill Giant unchanged, d\'s Kenrith unchanged', cost(H, a, 'Kenrith, the Returned King') === Math.max(0, ct - 2) && cost(H, a, 'Hill Giant') === cg && cost(H, d, 'Kenrith, the Returned King') === ctd, [ct, cost(H, a, 'Kenrith, the Returned King'), cg, cost(H, a, 'Hill Giant')]);
  noGap(H, L);
});

// -- Search for Blex: "Look at the top five cards of your library. You may put any number of them into your hand and the rest into your
//    graveyard. You lose 3 life for each card you put into your hand this way." --
row('Search for Blex: two of the five into the hand, three into the graveyard: a loses 6', (H, a, d, e, L) => {
  const g = H.G(a); const ch0 = g.pilot.chooseCards; g.pilot.chooseCards = (gg, c, k, why) => why === 'hand' ? c.slice(0, 2) : ch0.apply(g.pilot, [gg, c, k, why]);
  H.put(a + ':Blex, Vexing Pest', 'hand'); const h0 = g.you.hand.length, gy0 = g.you.graveyard.length, l0 = [life(H, a), life(H, d)];
  check(L + ': cast as Search for Blex', !!H.cast(a + ':Blex, Vexing Pest', { mode: 'back' }));
  check(L + ': two into the hand', g.you.hand.length === h0 - 1 + 2, g.you.hand.length - h0 + 1);
  check(L + ': three more in the graveyard (and the spell)', g.you.graveyard.length === gy0 + 4, g.you.graveyard.length - gy0);
  check(L + ': a lost 6, d nothing', life(H, a) === l0[0] - 6 && life(H, d) === l0[1], H.life());
  noGap(H, L);
});

// -- Polluted Cistern: "Whenever one or more cards are put into your graveyard from your library, each opponent loses 1 life for each card
//    type among those cards." (one trigger for the batch, its card types) --
row('Polluted Cistern: Stitcher\'s Supplier mills Hill Giant, Opt, Sol Ring: three types: d and e lose 3 once; d\'s own mill does nothing', (H, a, d, e, L) => {
  H.put(a + ':Polluted Cistern'); onTop(H, a, ['Hill Giant', 'Opt', 'Sol Ring']); onTop(H, d, ['Forest', 'Opt', 'Divination']);
  const l0 = [life(H, a), life(H, d), life(H, e)];
  H.cast(d + ':Stitcher\'s Supplier');
  check(L + ': d\'s mill: no loss', life(H, a) === l0[0] && life(H, d) === l0[1] && life(H, e) === l0[2], H.life());
  H.cast(a + ':Stitcher\'s Supplier');
  check(L + ': milled the three', ['Hill Giant', 'Opt', 'Sol Ring'].every(x => H.z(a, 'graveyard').includes(x)), H.z(a, 'graveyard'));
  check(L + ': d and e lost 3, a nothing', life(H, d) === l0[1] - 3 && life(H, e) === l0[2] - 3 && life(H, a) === l0[0], H.life());
  noGap(H, L);
});

// -- "Exile two target creatures. For each of those creatures, its controller reveals cards from the top of their library until they
//    reveal a creature card, puts that card onto the battlefield, then shuffles the rest into their library." (Divergent Transformations;
//    Chaos Mutation: any number of target creatures controlled by different players, the rest on the bottom in a random order) --
for (const [card, bottom] of [['Divergent Transformations', false]]) {   // (Chaos Mutation: its exile's "controlled by different players" is not held: unread)
  row(card + ': d\'s Hill Giant and e\'s Walking Corpse exiled: d reveals Forest, Opt, Walking Corpse; e reveals Island, Hill Giant', (H, a, d, e, L) => {
    H.put(d + ':Hill Giant'); H.put(e + ':Walking Corpse'); onTop(H, d, ['Forest', 'Opt', 'Walking Corpse']); onTop(H, e, ['Island', 'Hill Giant']);
    const ld = H.G(d).you.library.length, le = H.G(e).you.library.length, P = H.G(a).pilot;
    for (const k of ['chooseEnemyTargets', 'chooseTargets']) if (P[k]) { const f0 = P[k]; P[k] = function (gg, offered, nn) { const r = f0.apply(this, arguments); return Array.isArray(offered) && offered.length === 2 && Array.isArray(r) ? offered.slice() : r; }; }
    H.cast(a + ':' + card, { x: 2 });
    check(L + ': both exiled', H.z(d, 'exile').includes('Hill Giant') && H.z(e, 'exile').includes('Walking Corpse'), [H.z(d, 'exile'), H.z(e, 'exile'), H.bf(d), H.bf(e)]);
    check(L + ': d has the Walking Corpse, e the Hill Giant', JSON.stringify(H.bf(d)) === '["Walking Corpse"]' && JSON.stringify(H.bf(e)) === '["Hill Giant"]', [H.bf(d), H.bf(e)]);
    check(L + ': a got nothing', n(H, a, /Hill Giant|Walking Corpse/) === 0, H.bf(a));
    check(L + ': libraries one smaller each', H.G(d).you.library.length === ld - 1 && H.G(e).you.library.length === le - 1, [H.G(d).you.library.length - ld, H.G(e).you.library.length - le]);
    if (bottom) { const dl = H.z(d, 'library'); check(L + ': Forest and Opt on the bottom of d\'s library', dl.slice(-2).sort().join() === 'Forest,Opt' && H.z(e, 'library').slice(-1)[0] === 'Island', [dl.slice(-3), H.z(e, 'library').slice(-2)]); }
    noGap(H, L);
  });
}

// -- Twisted Sewer-Witch: "When this creature enters, create a 1/1 black Rat creature token with "This creature can't block." Then for
//    each Rat you control, create a Wicked Role token attached to that Rat." --
row('Twisted Sewer-Witch: a Rat token is made; every Rat a controls gets a Wicked Role, the Hill Giant and d\'s Rat none', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Hill Giant'); H.cast(d + ':Twisted Sewer-Witch');
  const dRoles0 = H.G(d).bf.filter(o => o.attachedTo && /Wicked/.test(o.def.name)).length;
  H.cast(a + ':Twisted Sewer-Witch');
  const rats = g.bf.filter(o => g.isCreature(o) && require('../engine2/sim/filter').hasSub(g, o, 'rat'));
  const roles = g.bf.filter(o => o.attachedTo && /Wicked/.test(o.def.name));
  check(L + ': a Rat token', g.bf.some(o => o.isToken && /Rat/.test(o.def.name)), H.bf(a));
  check(L + ': one Wicked Role on each Rat', rats.length >= 1 && roles.length === rats.length && rats.every(r => roles.some(x => x.attachedTo === r)), [rats.map(o => o.def.name), roles.map(o => o.attachedTo && o.attachedTo.def.name)]);
  check(L + ': none on the Hill Giant or on d\'s', !roles.some(x => /Hill Giant/.test(x.attachedTo.def.name)) && H.G(d).bf.filter(o => o.attachedTo && /Wicked/.test(o.def.name)).length === dRoles0);
  const tok = g.bf.find(o => o.isToken && /Rat/.test(o.def.name));
  check(L + ': the Rat token can\'t block', tok && (tok.def.restrictions || []).some(r => r.kind === 'cant_block'), tok && tok.def.restrictions);
  noGap(H, L);
});

// -- Primal Surge: "Exile the top card of your library. If it's a permanent card, you may put it onto the battlefield. If you do, repeat
//    this process." --
row('Primal Surge over Hill Giant, Sol Ring, Forest, Opt, Walking Corpse: three onto the battlefield, Opt exiled, the Corpse stays', (H, a, d, e, L) => {
  const g = H.G(a); g.pilot.chooseMay = () => true; onTop(H, a, ['Hill Giant', 'Sol Ring', 'Forest', 'Opt', 'Walking Corpse']);
  H.cast(a + ':Primal Surge');
  check(L + ': Giant, Sol Ring, Forest in play', ['Hill Giant', 'Sol Ring', 'Forest'].every(x => H.bf(a).some(y => y.startsWith(x))), H.bf(a));
  check(L + ': Opt in exile, the Corpse on top', H.z(a, 'exile').includes('Opt') && g.you.library[0].def.name === 'Walking Corpse', [H.z(a, 'exile'), g.you.library[0].def.name]);
  check(L + ': nothing for d', !H.bf(d).some(x => /Hill Giant|Sol Ring/.test(x)));
  noGap(H, L);
});
row('Primal Surge: a puts the Hill Giant in, declines the Sol Ring: it stays in exile, the Forest stays on top', (H, a, d, e, L) => {
  const g = H.G(a); g.pilot.chooseMay = (gg, c, t) => !/Sol Ring/.test(t); onTop(H, a, ['Hill Giant', 'Sol Ring', 'Forest']);
  H.cast(a + ':Primal Surge');
  check(L + ': Giant in play, Sol Ring in exile', H.bf(a).some(y => y.startsWith('Hill Giant')) && H.z(a, 'exile').includes('Sol Ring') && !H.bf(a).some(y => y.startsWith('Sol Ring')), [H.bf(a), H.z(a, 'exile')]);
  check(L + ': Forest on top', g.you.library[0].def.name === 'Forest', g.you.library[0].def.name);
  noGap(H, L);
});

console.log(`sim-part-t222: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
