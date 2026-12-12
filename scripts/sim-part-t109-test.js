#!/usr/bin/env node
'use strict';
// Part test T109 (12 Dec): zone changes, copies and control of verified cards, on the three-seat table of
// scripts/sim-seat-harness.js. Each row is played three times (the subject on me, op, op2; d = the next seat, o = the third) and
// must give the same exact seat-relative outcome: dies vs exile replacement (Rest in Peace), tokens dying, blink (new object:
// counters and damage gone, summoning sick, enters triggers), Flickerwisp's end-step return, "until this leaves" exile
// (Oblivion Ring, Banisher Priest, Fiend Hunter), Emrakul's "put into a graveyard from anywhere", Leyline of the Void, clones
// (copiable values only: no counters, a token copy is no token, legend rule + dies trigger), control changes (untap + haste,
// returns at end of turn, dies / sacrificed into its OWNER's graveyard, Swords / Path give the controller), Animate Dead
// (704.5m once its creature leaves; leaves -> sacrifice), library effects (tutor, Brainstorm, Preordain, Consider, Ponder,
// Thought Scour WHO), counters (+1/+1 and -1/-1 cancel 704.5q, Hardened Scales, Doubling Season, proliferate), enters tapped.
// Card rows + IR: scripts/fixtures/parts/t109-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t109-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const z = (H, s, zn) => H.z(s, zn).sort().join('/');
const bf = (H, s) => H.bf(s).sort().join('/');
const top = (H, a, names) => { const L = H.G(a).you.library; for (const n of names.slice().reverse()) { const o = L.find(x => x.def.name === n); L.splice(L.indexOf(o), 1); L.unshift(o); } };
const lib = (H, a, n) => H.G(a).you.library.slice(0, n).map(o => o.def.name).join('/');
const hand = (H, s, n) => H.find(s + ':' + n, ['hand']) || H.put(s + ':' + n, 'hand');
// The Control Magic family's "static gain_control" audit note is a known play-only gap (Game#audit is not changed here; the
// steal itself is played by Game#rdSteal): those rows ignore it and assert the outcome.
const KNOWN = /static gain_control: You control enchanted creature/;
let fails = 0, n = 0;
function T(name, act, want, opts) {
  const out = [];
  for (const a of S) {
    const d = NX[a], o = NX[d]; let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: !(opts && opts.human), cards });
      const L0 = S.map(s => H.G(s).you.life);
      const r = act(H, a, d, o);
      const dl = s => H.G(s).you.life - L0[S.indexOf(s)];
      got = r + ' | life ' + [a, d, o].map(dl).join(',');
      const sk = H.skips().filter(x => !KNOWN.test(x));
      if (sk.length) got += ' SKIP ' + sk.join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    out.push(got);
    if (opts && opts.human) break;
  }
  n++;
  const bad = out.map((g, i) => (g === want ? null : `${S[i]}: got "${g}"`)).filter(Boolean);
  if (bad.length) { fails++; console.log(`FAIL ${name}: want "${want}"; ${bad.join('; ')}`); }
}
// dies / tokens / replacement
T('Blood Artist: a sacrificed token dies (trigger), then ceases to exist', (H, a, d) => { H.put(a + ':Blood Artist'); H.put(a + ':Viscera Seer'); H.cast(a + ':Raise the Alarm', { pool: 'WC' }); const n0 = H.bf(a).length; H.activate(a + ':Viscera Seer', 0, {}); return 'bf ' + n0 + '->' + H.bf(a).length + ' gy ' + z(H, a, 'graveyard'); }, 'bf 4->3 gy Raise the Alarm | life 1,-1,0');
T('Rest in Peace: a destroyed creature is exiled, no dies trigger', (H, a, d) => { H.put(a + ':Blood Artist'); H.put(d + ':Rest in Peace'); H.put(a + ':Hill Giant'); H.cast(d + ':Murder', { pool: 'BBC', aim: a + ':Hill Giant' }); return 'ex ' + z(H, a, 'exile') + ' gy ' + z(H, a, 'graveyard'); }, 'ex Hill Giant gy  | life 0,0,0');
T('Kokusho dies: each opponent loses 5, controller gains', (H, a, d) => { H.put(a + ':Kokusho, the Evening Star'); H.cast(d + ':Murder', { pool: 'BBC', aim: a + ':Kokusho, the Evening Star' }); return 'ok'; }, 'ok | life 10,-5,-5');
T('Solemn Simulacrum dies: draws', (H, a, d) => { H.put(a + ':Solemn Simulacrum'); const h = H.G(a).you.hand.length; H.cast(d + ':Murder', { pool: 'BBC', aim: a + ':Solemn Simulacrum' }); return 'hand +' + (H.G(a).you.hand.length - h); }, 'hand +1 | life 0,0,0');
T('Emrakul milled: the whole graveyard shuffles back', (H, a, d) => { const L = H.G(d).you.library; const e = L.find(x => x.def.name.startsWith('Emrakul')); L.splice(L.indexOf(e), 1); L.unshift(e); const n0 = L.length; H.cast(a + ':Thought Scour', { pool: 'U', aim: 'player:' + d }); return 'gyD ' + z(H, d, 'graveyard') + ' lib ' + (n0 - H.G(d).you.library.length); }, 'gyD  lib 0 | life 0,0,0');
T('Leyline of the Void: an opponent\'s milled cards are exiled, own spell too', (H, a, d) => { H.put(d + ':Leyline of the Void'); H.cast(a + ':Thought Scour', { pool: 'U', aim: 'player:' + a }); return 'gy ' + z(H, a, 'graveyard') + ' ex ' + H.z(a, 'exile').length; }, 'gy  ex 3 | life 0,0,0');
T('Leyline of the Void: own graveyard untouched', (H, a, d) => { H.put(a + ':Leyline of the Void'); H.cast(a + ':Thought Scour', { pool: 'U', aim: 'player:' + d }); return 'gyD ' + H.z(d, 'graveyard').length + ' exD ' + H.z(d, 'exile').length + ' gyA ' + z(H, a, 'graveyard'); }, 'gyD 0 exD 2 gyA Thought Scour | life 0,0,0');
// blink / exile until
T('Ephemerate: a new object, counters and damage gone, summoning sick', (H, a) => { const o = H.put(a + ':Hill Giant'); o.counters = { '+1/+1': 2 }; o.damage = 1; H.settle(); H.cast(a + ':Ephemerate', { pool: 'W', aim: a + ':Hill Giant' }); const x = H.ref(a + ':Hill Giant').o; return 'pt ' + H.pt(a + ':Hill Giant') + ' sick ' + !!x.sick + ' dmg ' + (x.damage || 0); }, 'pt 3/3 sick true dmg 0 | life 0,0,0');
T('Ephemerate: enters trigger again', (H, a) => { H.put(a + ':Elvish Visionary'); const h = H.G(a).you.hand.length; H.cast(a + ':Ephemerate', { pool: 'W', aim: a + ':Elvish Visionary' }); return 'hand +' + (H.G(a).you.hand.length - h); }, 'hand +1 | life 0,0,0');
T('Ephemerate a token: exiled, never returns', (H, a) => { H.cast(a + ':Raise the Alarm', { pool: 'WC' }); H.cast(a + ':Ephemerate', { pool: 'W', aim: H.ref(a + ':Soldier').o }); return 'bf ' + bf(H, a) + ' ex ' + z(H, a, 'exile'); }, 'bf Soldier ex Ephemerate | life 0,0,0');
T('Restoration Angel blinks Wall of Omens: draws', (H, a) => { H.put(a + ':Wall of Omens'); const h = H.G(a).you.hand.length; H.cast(a + ':Restoration Angel', { pool: 'WCCC', aim: a + ':Wall of Omens' }); return 'hand +' + (H.G(a).you.hand.length - h) + ' bf ' + bf(H, a); }, 'hand +1 bf Restoration Angel/Wall of Omens | life 0,0,0');
T('Flickerwisp: back at the beginning of the next end step', (H, a, d) => { H.put(d + ':Hill Giant'); H.cast(a + ':Flickerwisp', { pool: 'WWCCC', aim: d + ':Hill Giant' }); const mid = H.ref(d + ':Hill Giant').o ? 'here' : 'away'; H.turn(a, {}); return mid + ' then ' + (H.ref(d + ':Hill Giant').o ? 'back' : 'away'); }, 'away then back | life 0,0,0');
T('Oblivion Ring leaves: the card returns to its owner', (H, a, d, o) => { H.put(d + ':Hill Giant'); H.cast(a + ':Oblivion Ring', { pool: 'WCC', aim: d + ':Hill Giant' }); const m = bf(H, d); H.cast(o + ':Disenchant', { pool: 'WC', aim: H.ref(a + ':Oblivion Ring').o }); return 'mid ' + m + ' after ' + bf(H, d) + ' gyA ' + z(H, a, 'graveyard'); }, 'mid  after Hill Giant gyA Oblivion Ring | life 0,0,0');
T('Banisher Priest dies: the card returns', (H, a, d, o) => { H.put(d + ':Hill Giant'); H.cast(a + ':Banisher Priest', { pool: 'WWC', aim: d + ':Hill Giant' }); const m = bf(H, d); H.cast(o + ':Murder', { pool: 'BBC', aim: H.ref(a + ':Banisher Priest').o }); return 'mid ' + m + ' after ' + bf(H, d); }, 'mid  after Hill Giant | life 0,0,0');
T('Fiend Hunter dies: the card returns', (H, a, d, o) => { H.put(d + ':Hill Giant'); H.cast(a + ':Fiend Hunter', { pool: 'WWC', aim: d + ':Hill Giant' }); const m = bf(H, d); H.cast(o + ':Murder', { pool: 'BBC', aim: H.ref(a + ':Fiend Hunter').o }); return 'mid ' + m + ' after ' + bf(H, d); }, 'mid  after Hill Giant | life 0,0,0');
T('Swords to Plowshares: exiled, its controller gains', (H, a, d) => { H.put(d + ':Hill Giant'); H.cast(a + ':Swords to Plowshares', { pool: 'W', aim: d + ':Hill Giant' }); return 'ex ' + z(H, d, 'exile'); }, 'ex Hill Giant | life 0,3,0');
T('Path to Exile: its controller gets a tapped basic', (H, a, d) => { H.put(d + ':Hill Giant'); H.cast(a + ':Path to Exile', { pool: 'W', aim: d + ':Hill Giant' }); return 'ex ' + z(H, d, 'exile') + ' bf ' + bf(H, d); }, 'ex Hill Giant bf Forest(T) | life 0,0,0');
// copies
T('Clone: copiable values only, no counters', (H, a, d) => { const o = H.put(d + ':Hill Giant'); o.counters = { '+1/+1': 2 }; H.settle(); H.cast(a + ':Clone', { pool: 'UCCC', aim: d + ':Hill Giant' }); return bf(H, a) + ' pt ' + H.pt(a + ':Hill Giant'); }, 'Hill Giant pt 3/3 | life 0,0,0');
T('Clone of a token: not a token', (H, a, d) => { H.cast(d + ':Raise the Alarm', { pool: 'WC' }); H.cast(a + ':Clone', { pool: 'UCCC' }); const c = H.G(a).bf.find(x => x.def.name !== 'Grizzly Bears'); return c.def.name + ' token ' + !!c.isToken; }, 'Soldier token false | life 0,0,0');
T('Phantasmal Image of a token: not a token', (H, a, d) => { H.cast(d + ':Raise the Alarm', { pool: 'WC' }); H.cast(a + ':Phantasmal Image', { pool: 'UC' }); const c = H.G(a).bf.find(x => x.def.name !== 'Grizzly Bears'); return c.def.name + ' token ' + !!c.isToken; }, 'Soldier token false | life 0,0,0');
T('Clone of an opponent\'s Kokusho dies: its dies trigger is the copy\'s', (H, a, d, o) => { H.put(d + ':Kokusho, the Evening Star'); H.cast(a + ':Clone', { pool: 'UCCC' }); const c = H.G(a).bf.find(x => x.def.name.startsWith('Kokusho')); H.cast(o + ':Murder', { pool: 'BBC', aim: c }); return 'gy ' + z(H, a, 'graveyard'); }, 'gy Clone | life 10,-5,-5');
T('Clone of own Kokusho (person): legend rule, the one that goes dies (trigger)', (H, a) => { H.put(a + ':Kokusho, the Evening Star'); H.ans.clone = 'Kokusho, the Evening Star'; H.cast(a + ':Clone', { pool: 'UCCC' }); return bf(H, a) + ' gy ' + z(H, a, 'graveyard'); }, 'Kokusho, the Evening Star gy Clone | life 10,-5,-5', { human: true });
T('Spark Double: copy with one extra +1/+1 counter', (H, a) => { const o = H.put(a + ':Hill Giant'); o.counters = { '+1/+1': 2 }; H.settle(); H.cast(a + ':Spark Double', { pool: 'UCCC' }); return H.G(a).bf.filter(x => x.def.name === 'Hill Giant').map(x => JSON.stringify(x.counters)).join(' '); }, '{"+1/+1":2} {"+1/+1":1} | life 0,0,0');
T('Cackling Counterpart: a token copy', (H, a) => { H.put(a + ':Hill Giant'); H.cast(a + ':Cackling Counterpart', { pool: 'UUCC', aim: a + ':Hill Giant' }); return H.G(a).bf.filter(x => x.def.name === 'Hill Giant').map(x => !!x.isToken).join(','); }, 'false,true | life 0,0,0');
// control
T('Act of Treason: untapped, haste, back at end of turn', (H, a, d) => { const o = H.put(d + ':Hill Giant'); o.tapped = true; o.sick = true; H.settle(); H.cast(a + ':Act of Treason', { pool: 'RCC', aim: d + ':Hill Giant' }); const t = H.ref(a + ':Hill Giant').o; const r = 'ctl ' + bf(H, a) + ' kw ' + H.kws(a + ':Hill Giant') + ' tapped ' + !!t.tapped; H.turn(a, {}); return r + ' after ' + bf(H, d); }, 'ctl Hill Giant kw haste tapped false after Hill Giant | life 0,0,0');
T('Threaten: untapped, haste, back at end of turn', (H, a, d) => { const o = H.put(d + ':Hill Giant'); o.tapped = true; H.settle(); H.cast(a + ':Threaten', { pool: 'RCC', aim: d + ':Hill Giant' }); const r = 'tapped ' + !!H.ref(a + ':Hill Giant').o.tapped + ' kw ' + H.kws(a + ':Hill Giant'); H.turn(a, {}); return r + ' after ' + bf(H, d); }, 'tapped false kw haste after Hill Giant | life 0,0,0');
T('stolen creature sacrificed: its owner\'s graveyard', (H, a, d) => { H.put(d + ':Hill Giant'); H.put(a + ':Viscera Seer'); H.cast(a + ':Act of Treason', { pool: 'RCC', aim: d + ':Hill Giant' }); H.G(a).pilot.chooseSacrifice = (g, c) => c.filter(x => x.def.name === 'Hill Giant').slice(0, 1); H.activate(a + ':Viscera Seer', 0, {}); return 'gyA ' + z(H, a, 'graveyard') + ' gyD ' + z(H, d, 'graveyard'); }, 'gyA Act of Treason gyD Hill Giant | life 0,0,0');
T('stolen creature dies: owner\'s Blood Artist triggers for its controller', (H, a, d, o) => { H.put(d + ':Hill Giant'); H.put(d + ':Blood Artist'); H.cast(a + ':Act of Treason', { pool: 'RCC', aim: d + ':Hill Giant' }); H.cast(o + ':Murder', { pool: 'BBC', aim: H.ref(a + ':Hill Giant').o }); return 'gyD ' + z(H, d, 'graveyard'); }, 'gyD Hill Giant | life -1,1,0');
T('Swords on a stolen creature: the stealer gains', (H, a, d, o) => { H.put(d + ':Hill Giant'); H.cast(a + ':Act of Treason', { pool: 'RCC', aim: d + ':Hill Giant' }); H.cast(o + ':Swords to Plowshares', { pool: 'W', aim: H.ref(a + ':Hill Giant').o }); return 'exD ' + z(H, d, 'exile'); }, 'exD Hill Giant | life 3,0,0');
T('Control Magic: stolen; Aura gone -> control returns', (H, a, d, o) => { H.put(d + ':Hill Giant'); H.cast(a + ':Control Magic', { pool: 'UUCC', aim: d + ':Hill Giant' }); const m = bf(H, a); H.cast(o + ':Disenchant', { pool: 'WC', aim: H.ref(a + ':Control Magic').o }); return 'mid ' + m + ' after a ' + bf(H, a) + ' d ' + bf(H, d); }, 'mid Control Magic/Hill Giant after a  d Hill Giant | life 0,0,0');
T('Animate Dead on an opponent\'s card: -1/-0; it dies -> owner\'s graveyard, Aura to its owner\'s (704.5m)', (H, a, d, o) => { H.put(d + ':Craw Wurm', 'graveyard'); H.cast(a + ':Animate Dead', { pool: 'BC', aim: H.find(d + ':Craw Wurm', ['graveyard']) }); const p = H.pt(a + ':Craw Wurm'); H.cast(o + ':Murder', { pool: 'BBC', aim: H.ref(a + ':Craw Wurm').o }); return 'pt ' + p + ' bfA ' + bf(H, a) + ' gyD ' + z(H, d, 'graveyard') + ' gyA ' + z(H, a, 'graveyard'); }, 'pt 5/4 bfA  gyD Craw Wurm gyA Animate Dead | life 0,0,0');
T('Animate Dead\'s creature bounced: Aura to the graveyard', (H, a, d, o) => { H.put(d + ':Craw Wurm', 'graveyard'); H.cast(a + ':Animate Dead', { pool: 'BC', aim: H.find(d + ':Craw Wurm', ['graveyard']) }); H.cast(o + ':Unsummon', { pool: 'U', aim: H.ref(a + ':Craw Wurm').o }); return 'bfA ' + bf(H, a) + ' handD ' + H.z(d, 'hand').includes('Craw Wurm') + ' gyA ' + z(H, a, 'graveyard'); }, 'bfA  handD true gyA Animate Dead | life 0,0,0');
T('Animate Dead destroyed: its creature is sacrificed to its owner\'s graveyard', (H, a, d, o) => { H.put(d + ':Craw Wurm', 'graveyard'); H.cast(a + ':Animate Dead', { pool: 'BC', aim: H.find(d + ':Craw Wurm', ['graveyard']) }); H.cast(o + ':Disenchant', { pool: 'WC', aim: H.ref(a + ':Animate Dead').o }); return 'bfA ' + bf(H, a) + ' gyD ' + z(H, d, 'graveyard') + ' gyA ' + z(H, a, 'graveyard'); }, 'bfA  gyD Craw Wurm gyA Animate Dead | life 0,0,0');
T('Reanimate an opponent\'s card: lose life equal to its mana value', (H, a, d) => { H.put(d + ':Craw Wurm', 'graveyard'); H.cast(a + ':Reanimate', { pool: 'B', aim: H.find(d + ':Craw Wurm', ['graveyard']) }); return bf(H, a); }, 'Craw Wurm | life -6,0,0');
T('Rancor to the graveyard: returns to its owner\'s hand', (H, a, d) => { H.put(d + ':Hill Giant'); H.put(d + ':Rancor'); const r = H.ref(d + ':Rancor').o; r.attachedTo = H.ref(d + ':Hill Giant').o; H.settle(); H.cast(a + ':Disenchant', { pool: 'WC', aim: r }); return 'handD ' + H.z(d, 'hand').includes('Rancor') + ' handA ' + H.z(a, 'hand').includes('Rancor'); }, 'handD true handA false | life 0,0,0');
// library
T('Demonic Tutor: one card from library to hand', (H, a) => { const h = new Set(H.z(a, 'hand')); H.cast(a + ':Demonic Tutor', { pool: 'BC' }); return 'new ' + H.z(a, 'hand').filter(x => !h.has(x)).length; }, 'new 1 | life 0,0,0');
T('Brainstorm: draw 3, put 2 back on top', (H, a) => { top(H, a, ['Hill Giant', 'Craw Wurm', 'Savannah Lions']); const h = H.G(a).you.hand.length; H.cast(a + ':Brainstorm', { pool: 'U' }); return 'hand +' + (H.G(a).you.hand.length - h) + ' top ' + lib(H, a, 2); }, 'hand +1 top Craw Wurm/Hill Giant | life 0,0,0');
T('Preordain: scry 2 to the bottom, then draw', (H, a) => { top(H, a, ['Hill Giant', 'Craw Wurm', 'Savannah Lions']); H.cast(a + ':Preordain', { pool: 'U' }); return 'drew ' + H.z(a, 'hand').filter(x => /Giant|Wurm|Lions/.test(x)).join('/') + ' bottom ' + H.G(a).you.library.slice(-2).map(o => o.def.name).join('/'); }, 'drew Savannah Lions bottom Hill Giant/Craw Wurm | life 0,0,0');
T('Consider: surveil 1 into the graveyard, then draw', (H, a) => { top(H, a, ['Hill Giant', 'Craw Wurm']); H.cast(a + ':Consider', { pool: 'U' }); return 'gy ' + z(H, a, 'graveyard') + ' drew ' + H.z(a, 'hand').filter(x => /Giant|Wurm/.test(x)).join('/'); }, 'gy Consider/Hill Giant drew Craw Wurm | life 0,0,0');
T('Thought Scour: the target player mills 2, the caster draws', (H, a, d) => { const l = [a, d].map(s => H.G(s).you.library.length); H.cast(a + ':Thought Scour', { pool: 'U', aim: 'player:' + d }); return 'gyD ' + H.z(d, 'graveyard').length + ' libD -' + (l[1] - H.G(d).you.library.length) + ' gyA ' + z(H, a, 'graveyard'); }, 'gyD 2 libD -2 gyA Thought Scour | life 0,0,0');
// counters
T('+1/+1 and -1/-1 counters cancel (704.5q)', (H, a, d) => { const o = H.put(a + ':Hill Giant'); o.counters = { '+1/+1': 2 }; H.settle(); H.cast(d + ':Grim Affliction', { pool: 'BCC', aim: a + ':Hill Giant' }); return H.ctr(a + ':Hill Giant') + '/' + H.ctr(a + ':Hill Giant', '-1/-1') + ' ' + H.pt(a + ':Hill Giant'); }, '1/0 4/4 | life 0,0,0');
T('Hardened Scales: Walking Ballista X=2 enters with 3', (H, a) => { H.put(a + ':Hardened Scales'); H.cast(a + ':Walking Ballista', { pool: 'CCCC', x: 2 }); return 'ctr ' + H.ctr(a + ':Walking Ballista'); }, 'ctr 3 | life 0,0,0');
T('Doubling Season: Walking Ballista X=2 enters with 4', (H, a) => { H.put(a + ':Doubling Season'); H.cast(a + ':Walking Ballista', { pool: 'CCCC', x: 2 }); return 'ctr ' + H.ctr(a + ':Walking Ballista'); }, 'ctr 4 | life 0,0,0');
T('Evolution Sage: landfall proliferate (own +1/+1, opponent\'s -1/-1)', (H, a, d) => { H.put(a + ':Evolution Sage'); const o = H.put(a + ':Hill Giant'); o.counters = { '+1/+1': 1 }; const p = H.put(d + ':Craw Wurm'); p.counters = { '-1/-1': 1 }; H.settle(); const g = H.G(a); H.t.active = g; g.playLand(hand(H, a, 'Forest')); H.settle(); return H.ctr(a + ':Hill Giant') + ' ' + H.ctr(d + ':Craw Wurm', '-1/-1'); }, '2 2 | life 0,0,0');
T('Abzan Falconer: a creature with a counter has flying', (H, a) => { H.put(a + ':Abzan Falconer'); const o = H.put(a + ':Hill Giant'); o.counters = { '+1/+1': 1 }; H.settle(); return H.kws(a + ':Hill Giant') + ''; }, 'flying | life 0,0,0');
T('Selesnya Guildgate enters tapped', (H, a) => { const g = H.G(a); H.t.active = g; g.playLand(hand(H, a, 'Selesnya Guildgate')); H.settle(); return 'tapped ' + !!H.ref(a + ':Selesnya Guildgate').o.tapped; }, 'tapped true | life 0,0,0');
console.log(fails ? `sim-part-t109: ${fails} of ${n} rows FAILED` : `sim-part-t109: all ${n} rows pass (x3 seats)`);
process.exit(fails ? 1 : 0);
