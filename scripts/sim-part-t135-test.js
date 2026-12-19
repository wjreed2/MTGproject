#!/usr/bin/env node
'use strict';
// Part test T135 (12 Dec): cost readers for cards one part away. Played on the three-seat table of scripts/sim-seat-harness.js:
// each row runs three times (the caster on me, op, op2; "d" is the next seat) and must give the same exact outcome, so it
// checks WHO pays the cost and who gets the effect.
//   X additional costs on a spell with no {X} in its mana cost (read/cost.js costX -> Game#payCostX): "discard X cards [at
//   random]", "exile X [creature] cards from your graveyard", "sacrifice X creatures / lands", "return X Swamps you control
//   to their owner's hand": X chosen as it is cast (601.2b), that many paid (601.2h), the spell's X is that number.
//   "Discard a card at random" as an additional cost (the game's rng picks).
// Card rows + IR: scripts/fixtures/parts/t135-cards.json.
const { mk } = require('./sim-seat-harness');
const PL = require('../engine2/sim/pilot.js');
const cards = require('./fixtures/parts/t135-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const pool = (g, s) => { for (const m of s) g.you.pool.push(m); };
const hand = (H, s, n) => H.find(s + ':' + n, ['hand']) || H.put(s + ':' + n, 'hand');
const can = (H, a, n, p) => { const g = H.G(a); H.t.active = g; const o = hand(H, a, n); g.you.pool.length = 0; pool(g, p); const i = g.castable(o, 'hand'); g.you.pool.length = 0; return i ? 'can' : 'cannot'; };
const emptyHand = (H, a) => { const g = H.G(a); for (const o of g.you.hand.slice()) g.move(o, 'library'); };
const z = (H, a, zn) => H.G(a).you[zn].map(o => o.def.name).sort().join('/');
const bfn = (H, a) => H.G(a).bf.map(o => o.def.name).sort().join('/');
const life0 = H => ({ me: H.G('me').you.life, op: H.G('op').you.life, op2: H.G('op2').you.life });
const lifeD = (H, a, L0) => { const d = NX[a], e = NX[d]; return 'dl ' + [a, d, e].map(s => H.G(s).you.life - L0[s]).join(','); };
const others = (H, a) => S.filter(s => s !== a).map(s => 'h' + H.G(s).you.hand.length).join(',');
const X = (H, a, n) => { H.G(a).pilot.chooseSpellCostX = (g, o, verb, max) => Math.min(n, max); };
// an answer cast by the caster when the next seat casts Divination: 'cannot' or what it paid and what was countered
const resp = (H, a, d, card, pre) => { const g = H.G(a); emptyHand(H, a); emptyHand(H, d); if (pre) pre(); const o = hand(H, a, card); let used = false, got = 'noresp';
  H.resp[a] = (gg, v) => { if (used || !v.top || v.top.g === gg) return null; used = true; pool(gg, 'UUC'); const i = gg.castable(o, 'hand'); got = i ? 'cast' : 'cannot'; if (!i) gg.you.pool.length = 0; return i ? { obj: o, info: i } : null; };
  H.cast(d + ':Divination'); g.you.pool.length = 0; delete H.resp[a]; return got === 'cast' ? 'cast hand ' + z(H, a, 'hand') + ' oppGy ' + z(H, d, 'graveyard') : got; };
const toGy = (H, a, names) => { const g = H.G(a); for (const n of names) g.move(H.find(a + ':' + n), 'graveyard'); };

const ROWS = [
  // ── discard X cards ──
  ['Sickening Dreams X=2: discards two, 2 to each creature and each player', (H, a) => { for (const s of S) { emptyHand(H, s); H.put(s + ':Hill Giant'); H.put(s + ':Llanowar Elves'); } for (const n of ['Opt', 'Brainstorm', 'Divination']) hand(H, a, n); X(H, a, 2); const L0 = life0(H); H.cast(a + ':Sickening Dreams', { pool: 'BC' }); return lifeD(H, a, L0) + ' hand' + H.G(a).you.hand.length + ' gy' + H.G(a).you.graveyard.length + ' others ' + others(H, a) + ' ' + S.map(s => bfn(H, s)).join(';'); }, 'dl -2,-2,-2 hand1 gy4 others h0,h0 Hill Giant;Hill Giant;Hill Giant'],
  ['Sickening Dreams X=0 (the person may): nothing discarded, no damage', (H, a) => { for (const s of S) emptyHand(H, s); H.put(a + ':Llanowar Elves'); hand(H, a, 'Opt'); X(H, a, 0); const g = H.G(a); g.isHuman = true; const L0 = life0(H); H.cast(a + ':Sickening Dreams', { pool: 'BC' }); g.isHuman = false; return lifeD(H, a, L0) + ' hand ' + z(H, a, 'hand') + ' bf ' + bfn(H, a); }, 'dl 0,0,0 hand Opt bf Llanowar Elves'],
  ['Sickening Dreams: the AI does not cast it with an empty hand', (H, a) => { emptyHand(H, a); return can(H, a, 'Sickening Dreams', 'BC'); }, 'cannot'],
  ['Turbulent Dreams X=1: bounces one target nonland permanent', (H, a, d) => { for (const s of S) emptyHand(H, s); H.put(d + ':Sol Ring'); hand(H, a, 'Opt'); hand(H, a, 'Brainstorm'); X(H, a, 1); H.cast(a + ':Turbulent Dreams', { pool: 'UU', aim: d + ':Sol Ring' }); return 'hand' + H.G(a).you.hand.length + ' theirs ' + bfn(H, d) + ' theirHand ' + z(H, d, 'hand'); }, 'hand1 theirs  theirHand Sol Ring'],
  ['Restless Dreams X=2: two creature cards back from the graveyard', (H, a) => { emptyHand(H, a); toGy(H, a, ['Hill Giant', 'Craw Wurm']); hand(H, a, 'Opt'); hand(H, a, 'Brainstorm'); X(H, a, 2); H.cast(a + ':Restless Dreams', { pool: 'B' }); return 'hand ' + z(H, a, 'hand') + ' gy ' + z(H, a, 'graveyard'); }, 'hand Craw Wurm/Hill Giant gy Brainstorm/Opt/Restless Dreams'],
  ['Devastating Dreams X=1 at random: each player sacrifices a land, 1 to each creature', (H, a) => { for (const s of S) { emptyHand(H, s); H.put(s + ':Mountain'); H.put(s + ':Llanowar Elves'); H.put(s + ':Hill Giant'); } hand(H, a, 'Opt'); hand(H, a, 'Brainstorm'); X(H, a, 1); H.cast(a + ':Devastating Dreams', { pool: 'RR' }); return 'hand' + H.G(a).you.hand.length + ' ' + S.map(s => bfn(H, s)).join(';'); }, 'hand1 Hill Giant;Hill Giant;Hill Giant'],
  // ── exile X cards from your graveyard ──
  ['Haunting Misery X=2: exiles two creature cards, 2 to the target player only', (H, a, d) => { emptyHand(H, a); toGy(H, a, ['Hill Giant', 'Craw Wurm', 'Opt']); X(H, a, 2); const L0 = life0(H); H.cast(a + ':Haunting Misery', { pool: 'BBC', aim: 'player:' + d }); return lifeD(H, a, L0) + ' exile ' + z(H, a, 'exile') + ' gy ' + z(H, a, 'graveyard'); }, 'dl 0,-2,0 exile Craw Wurm/Hill Giant gy Haunting Misery/Opt'],
  ['Haunting Misery: no creature card in the graveyard, the AI does not cast it', (H, a) => { toGy(H, a, ['Opt']); return can(H, a, 'Haunting Misery', 'BBC'); }, 'cannot'],
  ['Chill Haunting X=1: target creature gets -1/-1', (H, a, d) => { emptyHand(H, a); toGy(H, a, ['Hill Giant']); H.put(d + ':Llanowar Elves'); X(H, a, 1); H.cast(a + ':Chill Haunting', { pool: 'BC', aim: d + ':Llanowar Elves' }); return 'theirs ' + bfn(H, d) + ' exile ' + z(H, a, 'exile'); }, 'theirs  exile Hill Giant'],
  // ── sacrifice X ──
  ['Immoral Bargain X=1: sacrifices one creature of its caster, destroys one target', (H, a, d) => { emptyHand(H, a); H.put(a + ':Savannah Lions'); H.put(a + ':Hill Giant'); H.put(d + ':Sol Ring'); H.put(d + ':Craw Wurm'); X(H, a, 1); H.G(a).pilot.chooseSacrifice = (g, c, n) => c.filter(o => o.def.name === 'Savannah Lions').slice(0, n); H.cast(a + ':Immoral Bargain', { pool: 'BGC', aim: d + ':Sol Ring' }); return 'mine ' + bfn(H, a) + ' theirs ' + bfn(H, d); }, 'mine Hill Giant theirs Craw Wurm'],
  ['Devastating Summons X=2: two lands sacrificed, two 2/2 Elementals', (H, a) => { emptyHand(H, a); for (let i = 0; i < 3; i++) H.put(a + ':Mountain'); X(H, a, 2); H.cast(a + ':Devastating Summons', { pool: 'R' }); return 'bf ' + H.G(a).bf.map(o => o.def.name + (H.G(a).isCreature(o) ? ' ' + H.pt(a + ':' + o.def.name) : '')).sort().join('/'); }, 'bf Elemental 2/2/Elemental 2/2/Mountain'],
  // ── return X lands ──
  ['Infernal Harvest X=2: two Swamps back to hand, 2 damage to the target creature', (H, a, d) => { emptyHand(H, a); for (let i = 0; i < 2; i++) H.put(a + ':Swamp'); H.put(a + ':Mountain'); H.put(d + ':Savannah Lions'); X(H, a, 2); H.cast(a + ':Infernal Harvest', { pool: 'BC', aim: d + ':Savannah Lions' }); return 'bf ' + bfn(H, a) + ' hand ' + z(H, a, 'hand') + ' theirs ' + bfn(H, d); }, 'bf Mountain hand Swamp/Swamp theirs '],
  // ── discard a card at random ──
  ['Acceptable Losses: discards its caster\'s only card at random, 5 to the creature', (H, a, d) => { for (const s of S) emptyHand(H, s); for (const s of S) hand(H, s, 'Opt'); H.put(d + ':Craw Wurm'); H.cast(a + ':Acceptable Losses', { pool: 'RCCC', aim: d + ':Craw Wurm' }); return 'hand' + H.G(a).you.hand.length + ' gy ' + z(H, a, 'graveyard') + ' others ' + others(H, a) + ' theirs ' + bfn(H, d); }, 'hand0 gy Acceptable Losses/Opt others h1,h1 theirs '],
  ['Acceptable Losses: no other card in hand, not castable', (H, a) => { emptyHand(H, a); return can(H, a, 'Acceptable Losses', 'RCCC'); }, 'cannot'],
  ['Sonic Burst: random discard, 4 to the target player only', (H, a, d) => { emptyHand(H, a); hand(H, a, 'Opt'); const L0 = life0(H); H.cast(a + ':Sonic Burst', { pool: 'RC', aim: 'player:' + d }); return lifeD(H, a, L0) + ' hand' + H.G(a).you.hand.length; }, 'dl 0,-4,0 hand0'],
  ['Sonic Seizure: random discard, 3 to the third seat only', (H, a, d) => { emptyHand(H, a); hand(H, a, 'Opt'); const L0 = life0(H); H.cast(a + ':Sonic Seizure', { pool: 'R', aim: 'player:' + NX[d] }); return lifeD(H, a, L0) + ' gy ' + z(H, a, 'graveyard'); }, 'dl 0,0,-3 gy Opt/Sonic Seizure'],
  // ── "pay {1} and return a basic land you control to its owner's hand rather than pay this spell's mana cost" (Borderposts) ──
  ...['Fieldmist Borderpost', 'Mistvein Borderpost', 'Veinfire Borderpost', 'Firewild Borderpost', 'Wildfield Borderpost'].map(bp => [bp + ': {1} and a basic land of its caster back to hand', (H, a) => { const g = H.G(a); emptyHand(H, a); H.put(a + ':Swamp'); const o = hand(H, a, bp); H.t.active = g; pool(g, 'C'); const i = PL.pitchCast(g, o); if (!i) { g.you.pool.length = 0; return 'nopitch'; } g.cast(o, i); H.settle(); const left = g.you.pool.length; g.you.pool.length = 0; return 'bf ' + H.bf(a).join('/') + ' hand ' + z(H, a, 'hand') + ' pool' + left; }, 'bf ' + bp + '(T) hand Swamp pool0']),
  ['Borderpost: a nonbasic land does not pay, nor an opponent\'s basic', (H, a, d) => { const g = H.G(a); emptyHand(H, a); H.put(a + ':Command Tower'); H.put(d + ':Plains'); const o = hand(H, a, 'Fieldmist Borderpost'); H.t.active = g; pool(g, 'C'); const i = PL.pitchCast(g, o); g.you.pool.length = 0; return 'pitch ' + !!i; }, 'pitch false'],
  ['Borderpost: a snow basic pays', (H, a) => { const g = H.G(a); emptyHand(H, a); H.put(a + ':Snow-Covered Swamp'); const o = hand(H, a, 'Veinfire Borderpost'); H.t.active = g; pool(g, 'C'); const i = PL.pitchCast(g, o); if (!i) { g.you.pool.length = 0; return 'nopitch'; } g.cast(o, i); H.settle(); g.you.pool.length = 0; return 'hand ' + z(H, a, 'hand'); }, 'hand Snow-Covered Swamp'],
  // ── "return a creature / permanent you control to its owner's hand" ──
  ["Familiar's Ruse: counters with a creature of its caster returned; an artifact or an opponent's creature will not do", (H, a, d) => { const r0 = resp(H, a, d, "Familiar's Ruse", () => { H.put(a + ':Sol Ring'); H.put(d + ':Hill Giant'); }); const r1 = resp(H, a, d, "Familiar's Ruse", () => { H.put(a + ':Llanowar Elves'); }); return r0 + ' | ' + r1; }, 'cannot | cast hand Llanowar Elves oppGy Divination'],
  ['Disappearing Act: any permanent of its caster pays', (H, a, d) => resp(H, a, d, 'Disappearing Act', () => { H.put(a + ':Sol Ring'); H.put(d + ':Hill Giant'); }), 'cast hand Sol Ring oppGy Divination'],
  ['Fear of Isolation: returns its caster\'s permanent as it is cast', (H, a, d) => { emptyHand(H, a); H.put(a + ':Sol Ring'); H.put(d + ':Sol Ring'); H.cast(a + ':Fear of Isolation', { pool: 'UC' }); return 'bf ' + bfn(H, a) + ' hand ' + z(H, a, 'hand') + ' theirs ' + bfn(H, d); }, 'bf Fear of Isolation hand Sol Ring theirs Sol Ring'],
];

let fails = 0;
for (const [name, act, want] of ROWS) {
  for (const a of S) {
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    if (got !== want) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
// The person's seat: asked for X (human.js chooseSpellCostX), the answer is paid.
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
  emptyHand(H, 'me'); for (const n of ['Opt', 'Brainstorm', 'Divination']) hand(H, 'me', n);
  H.ans.cost_x = 2; H.ans.discard = ['Opt', 'Divination'];
  H.cast('me:Insidious Dreams', { pool: 'BCCC' });
  const asked = H.asked.filter(q => /^cost_x/.test(q)).length;
  const got = 'asked ' + asked + ' gy ' + z(H, 'me', 'graveyard') + ' hand' + H.G('me').you.hand.length + ' top2 ' + H.G('me').you.library.length;
  const want = 'asked 1 gy Divination/Insidious Dreams/Opt hand1';
  if (!got.startsWith(want)) { fails++; console.log(`FAIL person: Insidious Dreams asks X\n  want: ${want}\n  got:  ${got}\n  ${H.asked.join(' | ')}`); }
}
console.log(`sim-part-t135: ${ROWS.length} rows x 3 seats + 1 person row, ${fails} failures`);
process.exit(fails ? 1 : 0);
