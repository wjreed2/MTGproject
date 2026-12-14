#!/usr/bin/env node
'use strict';
// Part test T293 (14 Dec): AI seats aiming a harmful effect at their own permanents. Rows played on the three-seat table of
// scripts/sim-seat-harness.js, the AI's own choosers (no aim given), both its own and the opponents' creatures on the table.
// Real cards; card rows + IR in scripts/fixtures/parts/t293-cards.json.
//   hurt aura     pilot.js hurtsHost: an Aura that hurts what it enchants beyond "can't attack or block" (a net -N/-N, "tap
//                 enchanted creature", "its activated abilities can't be activated", "is a colorless Forest land") goes on
//                 another player's permanent (Mire's Grasp, Weakness, Burden of Guilt, Faith's Fetters, Song of the Dryads;
//                 before: the AI's own biggest creature). With only its own creatures, it is not cast.
//   bounty        effects.js HARM_COUNTERS: "put a bounty counter on target creature" goes on another player's creature
//                 (Bounty Hunter; before: its own)
//   good aura     Rancor still goes on the AI's own creature
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t293-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

const table = aura => {
  const H = mk({ me: [aura, 'Grizzly Bears'], op: ['Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  const mine = H.put('me:Grizzly Bears'), theirs = H.put('op:Hill Giant'), other = H.put('op2:Grizzly Bears');
  return { H, mine, theirs, other };
};
const host = (H, name) => { const o = H.G('me').bf.find(x => x.def.name === name); return o ? o.attachedTo || o.pacifies || null : null; };

for (const [aura, what] of [["Mire's Grasp", 'gets -3/-3'], ['Weakness', 'gets -2/-1'], ['Burden of Guilt', 'tap enchanted creature'],
  ["Faith's Fetters", "can't attack or block, abilities can't be activated"], ['Song of the Dryads', 'is a colorless Forest land']]) {
  console.log(`${aura} (${what}): the AI enchants an opponent's creature`);
  row(aura, () => {
    const { H, mine, theirs, other } = table(aura);
    const ob = H.cast('me:' + aura);
    check('cast', !!ob);
    const h = host(H, aura), died = [theirs, other].filter(o => o.zone !== 'battlefield');   // -3/-3 on a 3/3: the host died, the Aura went too
    check('WHO: on an opponent\'s creature', h ? h === theirs || h === other : died.length === 1, h ? [h.def.name, h.home === H.G('me')] : died.map(o => o.def.name));
    check('WHO: not on its own creature', h !== mine && H.G('me').bf.includes(mine), h && h.def.name);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log("Mire's Grasp with only the AI's own creature: it does not want to cast it");
row('Mire own only', () => {
  const H = mk({ me: ["Mire's Grasp", 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Grizzly Bears'); const g = H.G('me'); const ob = H.put("me:Mire's Grasp", 'hand');
  check('priority below zero', g.pilot.wouldCast(g, ob) === false);
});

console.log('Rancor: still on the AI\'s own creature');
row('Rancor', () => {
  const { H, mine } = table('Rancor');
  H.cast('me:Rancor');
  check('WHO: on its own creature', host(H, 'Rancor') === mine, host(H, 'Rancor') && host(H, 'Rancor').def.name);
});

console.log('Bounty Hunter: a bounty counter on an opponent\'s creature');
row('Bounty Hunter', () => {
  const H = mk({ me: ['Bounty Hunter', 'Grizzly Bears'], op: ['Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  const mine = H.put('me:Grizzly Bears'), theirs = H.put('op:Hill Giant'), other = H.put('op2:Grizzly Bears');
  H.put('me:Bounty Hunter');
  H.activate('me:Bounty Hunter', 0);
  const on = [theirs, other].filter(o => (o.counters || {}).bounty === 1);
  check('WHO: one opponent creature has a bounty counter', on.length === 1, [theirs.counters, other.counters]);
  check('WHO: none on its own', !(mine.counters || {}).bounty, mine.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
