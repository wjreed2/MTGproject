#!/usr/bin/env node
'use strict';
// T184: strive (207.2c) beyond the removal ops: as many targets as were paid for. Twinflame (token copies of "any number of
// target creatures you control", with haste, exiled at the next end step) and Call the Coppercoats ("any number of target
// opponents", X = the creatures those opponents control, summed). Three seats (me, op, op2: each seat the caster once) and a
// person row where the opponents are chosen. Rows: scripts/fixtures/parts/t184-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t184-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = cards.map(c => c.name).filter(n => !/^(?:Grizzly Bears|Island|Swamp|Forest|Mountain|Plains)$/.test(n));
const cnt = (H, s, n) => H.bf(s).filter(x => x === n).length;
const per = (H, n) => S.map(s => s + '=' + cnt(H, s, n)).join(' ');
const want = (vals, n) => S.map(s => s + '=' + (vals[s] || 0)).join(' ');
const hasteTokens = (H, s) => H.G(s).bf.filter(o => o.isToken && H.G(s).chars(o).keywords.has('haste')).length;
const topLib = (H, s, names) => { const g = H.G(s); const cs = names.map(n => g.you.library.find(o => o.def.name === n) || H.put(s + ':' + n, 'library'));
  for (const c of cs) { const i = g.you.library.indexOf(c); if (i >= 0) g.you.library.splice(i, 1); } g.you.library.unshift(...cs); };
const ROWS = [
  // Twinflame {1}{R}, strive {2}{R}: "Choose any number of target creatures you control. For each of them, create a token that's a
  // copy of that creature, except it has haste. Exile those tokens at the beginning of the next end step."
  ['Twinflame paid for two targets: a hasty copy of my Hill Giant and of my Serra Angel, none of the opponent\'s; gone after the end step', (H, a, d) => {
    H.put(a + ':Hill Giant'); H.put(a + ':Serra Angel'); H.put(d + ':Hill Giant');
    H.cast(a + ':Twinflame', { pool: ['R', 'R', 'C', 'C', 'C', 'C'] });
    const now = 'giants ' + per(H, 'Hill Giant') + ' angels ' + per(H, 'Serra Angel') + ' haste ' + hasteTokens(H, a);
    H.turn(a, {}); return now + ' | after ' + per(H, 'Hill Giant'); },
    (a, d) => 'giants ' + want({ [a]: 2, [d]: 1 }) + ' angels ' + want({ [a]: 2 }) + ' haste 2 | after ' + want({ [a]: 1, [d]: 1 })],
  ['Twinflame paid for one target (no strive mana): one copy only', (H, a) => {
    H.put(a + ':Hill Giant'); H.put(a + ':Serra Angel');
    H.cast(a + ':Twinflame', { pool: ['R', 'C'] });
    return 'copies ' + (cnt(H, a, 'Hill Giant') + cnt(H, a, 'Serra Angel') - 2) + ' haste ' + hasteTokens(H, a); },
    () => 'copies 1 haste 1'],
  // Call the Coppercoats {2}{W}, strive {1}{W}: "Choose any number of target opponents. Create X 1/1 white Human Soldier creature
  // tokens, where X is the number of creatures those opponents control."
  ['Call the Coppercoats paid for two opponents (2 and 1 creatures): 3 Soldiers for the caster only', (H, a, d, e) => {
    H.put(d + ':Hill Giant'); H.put(d + ':Serra Angel'); H.put(e + ':Llanowar Elves'); H.put(a + ':Hill Giant');
    H.cast(a + ':Call the Coppercoats', { pool: ['W', 'W', 'C', 'C', 'C'] });
    return per(H, 'Human Soldier'); },
    a => want({ [a]: 3 })],
  ['Call the Coppercoats paid for one opponent: the creatures of that one opponent only (1 or 2, never 3)', (H, a, d, e) => {
    H.put(d + ':Hill Giant'); H.put(d + ':Serra Angel'); H.put(e + ':Llanowar Elves');
    H.cast(a + ':Call the Coppercoats', { pool: ['W', 'C', 'C'] });
    const k = cnt(H, a, 'Human Soldier'); return 'one-opponent ' + (k === 1 || k === 2); },
    () => 'one-opponent true'],
  // Agitator Ant: "At the beginning of your end step, each player may put two +1/+1 counters on a creature they control. Goad each
  // creature that had counters put on it this way." (AI seats put them.) Goaded by the Ant's controller.
  ['Agitator Ant at my end step: each player puts two counters on their creature; each such creature goaded by me', (H, a, d, e) => {
    H.put(a + ':Agitator Ant'); H.put(d + ':Hill Giant'); H.put(e + ':Llanowar Elves');
    H.turn(a, {});
    const gd = s => H.G(s).bf.filter(o => o.goad && o.goad.by === H.G(a)).map(o => o.def.name).join('/') || '-';
    return 'pt ' + H.pt(d + ':Hill Giant') + ' ' + H.pt(e + ':Llanowar Elves') + ' ' + H.pt(a + ':Agitator Ant') + ' | goaded ' + S.map(s => s + '=' + gd(s)).join(' '); },
    (a, d, e) => 'pt 5/5 3/3 4/4 | goaded ' + S.map(s => s + '=' + (s === d ? 'Hill Giant' : s === e ? 'Llanowar Elves' : 'Agitator Ant')).join(' ')],
  ['Agitator Ant on another player\'s end step: no trigger ("your end step"), no counters', (H, a, d) => {
    H.put(a + ':Agitator Ant'); H.put(d + ':Hill Giant');
    H.turn(d, {});
    return 'pt ' + H.pt(d + ':Hill Giant') + ' ' + H.pt(a + ':Agitator Ant'); },
    () => 'pt 3/3 2/2'],
  // Combustible Gearhulk: "When this creature enters, target opponent may have you draw three cards. If the player doesn't, you
  // mill three cards, then this creature deals damage to that player equal to the total mana value of those cards." The AI
  // opponent refuses: my top three (Sol Ring 1, Hill Giant 4, Serra Angel 5) milled, 10 damage to that opponent only
  ['Combustible Gearhulk aimed at the next opponent (AI, refuses): I mill Sol Ring, Hill Giant, Serra Angel; 10 damage to that opponent only', (H, a, d) => {
    topLib(H, a, ['Sol Ring', 'Hill Giant', 'Serra Angel']); const hand0 = H.G(a).you.hand.length;
    H.cast(a + ':Combustible Gearhulk', { aim: 'player:' + d });
    return 'gy ' + H.z(a, 'graveyard').filter(n => /Sol Ring|Hill Giant|Serra Angel/.test(n)).length + ' drew ' + (H.G(a).you.hand.length - hand0) + ' | life ' + S.map(s => s + '=' + H.G(s).you.life).join(' '); },
    (a, d) => 'gy 3 drew 0 | life ' + S.map(s => s + '=' + (s === d ? 30 : 40)).join(' ')],
];
const PERSON = [
  ['Call the Coppercoats (person), paid for two: asked for exactly 2 target players among the opponents, picks both: 3 Soldiers', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('op:Hill Giant'); H.put('op:Serra Angel'); H.put('op2:Llanowar Elves');
    H.ans.targets = ['player:' + H.G('op').seat, 'player:' + H.G('op2').seat];
    H.cast('me:Call the Coppercoats', { pool: ['W', 'W', 'C', 'C', 'C'] });
    const q = H.asked.filter(x => /choose 2 target players/.test(x));
    return per(H, 'Human Soldier') + ' | asked ' + q.length + ' self-offered ' + q.some(x => /\{[^}]*Me\b/.test(x)) + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'me=3 op=0 op2=0 | asked 1 self-offered false'],
  ['Call the Coppercoats (person), paid for two, picks the one with 1 creature and the one with 2 in the other order: still 3', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('op:Hill Giant'); H.put('op2:Llanowar Elves'); H.put('op2:Serra Angel');
    H.ans.targets = ['player:' + H.G('op2').seat, 'player:' + H.G('op').seat];
    H.cast('me:Call the Coppercoats', { pool: ['W', 'W', 'C', 'C', 'C'] });
    return per(H, 'Human Soldier') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'me=3 op=0 op2=0'],
  ['Twinflame (person), paid for two: picks Serra Angel and Hill Giant, two hasty copies', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('me:Hill Giant'); H.put('me:Serra Angel'); H.put('op:Hill Giant');
    H.cast('me:Twinflame', { pool: ['R', 'R', 'C', 'C', 'C', 'C'] });
    return 'giants ' + per(H, 'Hill Giant') + ' angels ' + per(H, 'Serra Angel') + ' haste ' + hasteTokens(H, 'me') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'giants me=2 op=1 op2=0 angels me=2 op=0 op2=0 haste 2'],
  ['Agitator Ant (op\'s, person declines): asked once, my Hill Giant gets no counters and is not goaded; op2\'s Elves are', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('op:Agitator Ant'); H.put('me:Hill Giant'); H.put('op2:Llanowar Elves'); H.ans.may = false;
    H.turn('op', {});
    const g = H.ref('me:Hill Giant').o, el = H.ref('op2:Llanowar Elves').o;
    return 'giant ' + H.pt('me:Hill Giant') + ' goad ' + !!g.goad + ' | elves ' + H.pt('op2:Llanowar Elves') + ' goad ' + !!el.goad + ' | asked ' + H.asked.filter(x => /Agitator Ant/.test(x)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'giant 3/3 goad false | elves 3/3 goad true | asked 1'],
  ['Agitator Ant (op\'s, person accepts, two creatures): picks Serra Angel: 6/6 and goaded by op, Hill Giant untouched', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('op:Agitator Ant'); H.put('me:Hill Giant'); H.put('me:Serra Angel'); H.ans.may = true; H.aim(H.G('me'), 'me:Serra Angel');
    H.turn('op', {});
    const sa = H.ref('me:Serra Angel').o;
    return 'angel ' + H.pt('me:Serra Angel') + ' goad ' + (sa.goad && sa.goad.by === H.G('op')) + ' giant ' + H.pt('me:Hill Giant') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'angel 6/6 goad true giant 3/3'],
  ['Orzhov Advokist (op\'s, person declines its "each player may"): asked, no counters on my Hill Giant, and it may still attack op', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('op:Orzhov Advokist'); H.put('me:Hill Giant'); H.ans.may = false;
    H.turn('op', {}); const pt = H.pt('me:Hill Giant'), l0 = H.G('op').you.life;
    H.turn('me', { attack: [['me:Hill Giant', 'op']] });
    return 'giant ' + pt + ' op hit ' + (l0 - H.G('op').you.life) + ' asked ' + H.asked.filter(x => /Orzhov Advokist/.test(x)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'giant 3/3 op hit 3 asked 1'],
  ['Combustible Gearhulk (op\'s, aimed at me, the person lets op draw): asked once, op draws three, nothing milled, no damage', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    topLib(H, 'op', ['Sol Ring', 'Hill Giant', 'Serra Angel']); const hand0 = H.G('op').you.hand.length; H.ans.may_draw = true;
    H.cast('op:Combustible Gearhulk', { aim: 'player:me' });
    return 'op drew ' + (H.G('op').you.hand.length - hand0) + ' gy ' + H.z('op', 'graveyard').length + ' life ' + S.map(s => s + '=' + H.G(s).you.life).join(' ') + ' asked ' + H.asked.filter(x => /may_draw/.test(x)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'op drew 3 gy 0 life me=40 op=40 op2=40 asked 1'],
  ['Combustible Gearhulk (op\'s, aimed at me, the person refuses): op mills 3, 10 damage to me', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    topLib(H, 'op', ['Sol Ring', 'Hill Giant', 'Serra Angel']); H.ans.may_draw = false;
    H.cast('op:Combustible Gearhulk', { aim: 'player:me' });
    return 'gy ' + H.z('op', 'graveyard').length + ' life ' + S.map(s => s + '=' + H.G(s).you.life).join(' ') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'gy 3 life me=30 op=40 op2=40'],
];
const only = process.env.ROW;
let fails = 0, n = 0;
for (const [name, act, w0] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got; n++;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a], N3[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    const w = w0(a, NX[a], N3[a]);
    if (got !== w) { fails++; console.log(`FAIL ${name} [controller ${a}]\n  want: ${w}\n  got:  ${got}`); }
  }
}
for (const [name, act, w] of PERSON) {
  if (only && !name.includes(only)) continue;
  let got; n++;
  try { got = String(act()); } catch (e) { got = 'ERR ' + e.stack; }
  if (got !== w) { fails++; console.log(`FAIL ${name}\n  want: ${w}\n  got:  ${got}`); }
}
console.log(`sim-part-t184: ${n} checks, ${fails} failures`);
process.exit(fails ? 1 : 0);
