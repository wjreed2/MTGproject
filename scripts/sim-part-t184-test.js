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
