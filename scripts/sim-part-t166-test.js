#!/usr/bin/env node
'use strict';
// T166: burn at a creature in the seat harness. T165 saw Lightning Bolt and Shock aimed at a creature deal no damage: the
// harness aim (H.aim) never reached chooseDamageTargets, where the AI seat keeps one "any target" on the player. The engine
// was right; the harness now takes the aimed permanent. Three seats (me, op, op2: each seat the caster once).
// Rows: scripts/fixtures/parts/t166-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t166-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = ['Lightning Bolt', 'Shock', 'Hill Giant', 'Grizzly Bears x2', 'Darksteel Myr', 'Prodigal Pyromancer', 'Flametongue Kavu', 'Fire Juggler', 'Mountain x5'];
const lives = (H, a, d) => 'me ' + H.G(a).you.life + ' opp ' + H.G(d).you.life + ' other ' + H.G(N3[a]).you.life;
const ROWS = [
  // Lightning Bolt: "Lightning Bolt deals 3 damage to any target."
  ['Lightning Bolt: kills the aimed Hill Giant, the Bears and every player untouched', (H, a, d) => { const c = H.put(d + ':Hill Giant'); H.put(d + ':Grizzly Bears'); H.cast(a + ':Lightning Bolt', { aim: c }); return H.bf(d) + ' gy ' + H.z(d, 'graveyard') + ' ' + lives(H, a, d); }, 'Grizzly Bears gy Hill Giant me 40 opp 40 other 40'],
  ['Lightning Bolt: at the player, 3 life', (H, a, d) => { H.put(d + ':Grizzly Bears'); H.cast(a + ':Lightning Bolt', { aim: 'player:' + d }); return H.bf(d) + ' ' + lives(H, a, d); }, 'Grizzly Bears me 40 opp 37 other 40'],
  ['Lightning Bolt: indestructible Darksteel Myr keeps 3 damage and lives', (H, a, d) => { const c = H.put(d + ':Darksteel Myr'); H.cast(a + ':Lightning Bolt', { aim: c }); return H.bf(d) + ' damage ' + c.damage; }, 'Darksteel Myr damage 3'],
  // Shock: "Shock deals 2 damage to any target."
  ['Shock: kills the aimed Bears', (H, a, d) => { const c = H.put(d + ':Grizzly Bears'); H.put(d + ':Hill Giant'); H.cast(a + ':Shock', { aim: c }); return H.bf(d) + ' ' + lives(H, a, d); }, 'Hill Giant me 40 opp 40 other 40'],
  ['Shock: 2 on the Hill Giant, it lives with 2 damage', (H, a, d) => { const c = H.put(d + ':Hill Giant'); H.cast(a + ':Shock', { aim: c }); return H.bf(d) + ' damage ' + c.damage; }, 'Hill Giant damage 2'],
  ['Shock: my own Hill Giant when aimed there', (H, a, d) => { const c = H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant'); H.cast(a + ':Shock', { aim: c }); return 'mine ' + c.damage + ' theirs ' + H.ref(d + ':Hill Giant').o.damage; }, 'mine 2 theirs 0'],
  // Prodigal Pyromancer: "{T}: This creature deals 1 damage to target creature or player." (an ability, one target of any kind)
  ['Prodigal Pyromancer: 1 damage on the aimed Bears', (H, a, d) => { H.put(a + ':Prodigal Pyromancer'); const c = H.put(d + ':Grizzly Bears'); H.activate(a + ':Prodigal Pyromancer', 0, { aim: c }); return 'damage ' + c.damage + ' ' + lives(H, a, d); }, 'damage 1 me 40 opp 40 other 40'],
  // Flametongue Kavu: "When this creature enters, it deals 4 damage to target creature." (creature only, already aimed)
  ['Flametongue Kavu: 4 kills the aimed Hill Giant', (H, a, d) => { const c = H.put(d + ':Hill Giant'); H.put(d + ':Grizzly Bears'); H.cast(a + ':Flametongue Kavu', { aim: c }); return H.bf(d); }, 'Grizzly Bears'],
];
const only = process.env.ROW;
let fails = 0;
for (const [name, act, want] of ROWS) {
  if (only && !name.includes(only)) continue;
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
console.log(`sim-part-t166: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
