#!/usr/bin/env node
'use strict';
// T182: -1/-1 counters from wither and infect damage are put by the SOURCE's controller (122.6a; 120.3d), so "whenever you put
// one or more -1/-1 counters on a creature" (Nest of Scarabs) hears its controller's wither/infect damage, in combat (Table#duel,
// attacker or blocker) and outside it (Game#damageCreature), and not the damaged creature's controller. Three seats (me, op, op2:
// each seat the source's controller once). Rows: scripts/fixtures/parts/t182-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t182-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = cards.map(c => c.name).filter(n => !/^(?:Grizzly Bears|Island|Swamp|Forest|Mountain|Plains)$/.test(n));
const insects = H => S.map(s => s + '=' + H.bf(s).filter(n => n === 'Insect').length).join(' ');
const want = (who, n) => S.map(s => s + '=' + (s === who ? n : 0)).join(' ');
const ROWS = [
  // Nest of Scarabs: "Whenever you put one or more -1/-1 counters on a creature, create that many 1/1 black Insect creature tokens."
  ['Nest of Scarabs, my wither attacker (Boggart Ram-Gang 3/3) blocked by an opponent\'s Hill Giant: 3 Insects for me; the opponent\'s Nest makes none', (H, a, d) => {
    H.put(a + ':Nest of Scarabs'); H.put(d + ':Nest of Scarabs'); H.put(a + ':Boggart Ram-Gang'); H.put(d + ':Hill Giant');
    H.turn(a, { attack: [[a + ':Boggart Ram-Gang', d]] }, { [d]: { blocks: { [d + ':Hill Giant']: a + ':Boggart Ram-Gang' } } });
    return 'giant ' + (H.ref(d + ':Hill Giant').o ? 'here' : 'gone') + ' | ' + insects(H); },
    (a, d) => 'giant gone | ' + want(a, 3)],
  ['Nest of Scarabs, my wither blocker (Boggart Ram-Gang) blocks an opponent\'s Hill Giant: 3 Insects for me (the blocker\'s controller), none for the attacker', (H, a, d) => {
    H.put(a + ':Nest of Scarabs'); H.put(d + ':Nest of Scarabs'); H.put(a + ':Boggart Ram-Gang'); H.put(d + ':Hill Giant');
    H.turn(d, { attack: [[d + ':Hill Giant', a]] }, { [a]: { blocks: { [a + ':Boggart Ram-Gang']: d + ':Hill Giant' } } });
    return insects(H); },
    a => want(a, 3)],
  ['Nest of Scarabs, my infect attacker (Glistener Elf) blocked by an opponent\'s Serra Angel: 1 Insect for me', (H, a, d) => {
    H.put(a + ':Nest of Scarabs'); H.put(d + ':Nest of Scarabs'); H.put(a + ':Glistener Elf'); H.put(d + ':Serra Angel');
    H.turn(a, { attack: [[a + ':Glistener Elf', d]] }, { [d]: { blocks: { [d + ':Serra Angel']: a + ':Glistener Elf' } } });
    return insects(H); },
    a => want(a, 1)],
  ['Nest of Scarabs, Lightning Bolt (no wither or infect): plain damage, no counters, no Insects (wither/infect only)', (H, a, d) => {
    H.put(a + ':Nest of Scarabs'); H.put(d + ':Hill Giant'); H.cast(a + ':Lightning Bolt', { aim: d + ':Hill Giant' });
    return insects(H); },
    () => want('me', 0)],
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
console.log(`sim-part-t182: ${n} checks, ${fails} failures`);
process.exit(fails ? 1 : 0);
