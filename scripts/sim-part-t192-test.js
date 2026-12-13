#!/usr/bin/env node
'use strict';
// Part test T192 (ranks 5001-10000 of the most played), each a general rule:
//  - cards.js tokenDef + read/keyword.js crew: "crew N" as one of a Vehicle token's keyword items ("a 5/5 Vehicle artifact
//    token named Zeppelin with flying and crew 3", "a 3/2 Vehicle artifact token with crew 1"): the token can be crewed.
//  - read/keyword.js cumulative upkeep act + cards.js keywordTriggers: a payment that is an action, once per age counter
//    ("Sacrifice a creature/land", "Discard a card", "An opponent gains 1 life", "Put a -1/-1 counter on this creature").
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t192-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts || {})); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const tok = (H, s) => H.G(s).bf.filter(o => o.def.isToken);
const upkeep = (H, s) => { const g = H.G(s), o = g.bf.find(x => x.def.keywords.has('cumulative upkeep')); const t = o.def.triggers.find(r => r.a.text === 'Cumulative upkeep'); g.queue.push({ src: o, rec: t, evt: {} }); H.settle(); };

// Crew N on a Vehicle token
row('Lita, Mechanical Engineer: the Zeppelin token is a 5/5 flying Vehicle with crew 3', (H, a, d, e, L) => {
  H.put(a + ':Lita, Mechanical Engineer');
  check(L + ': activated', H.activate(a + ':Lita, Mechanical Engineer', 0, { pool: ['W', 'C', 'C', 'C'] }) === true);
  const z = tok(H, a)[0];
  check(L + ': a Zeppelin token on a, none on d or e', z && z.def.name === 'Zeppelin' && !tok(H, d).length && !tok(H, e).length, H.bf(a));
  const g = H.G(a);
  check(L + ': not a creature before crew, crew 3', z && !g.isCreature(z) && g.crewOf(z) === 3, z && z.def.crew);
  const elf = H.put(a + ':Llanowar Elves'), giant = H.put(a + ':Hill Giant');
  check(L + ': power 1 does not crew it', g.crew(z, [elf]) === false && !g.isCreature(z));
  check(L + ': Hill Giant (power 3) crews it', g.crew(z, [giant]) === true); H.settle();
  check(L + ': a 5/5 flying artifact creature now, Hill Giant tapped', g.isCreature(z) && H.pt(a + ':Zeppelin') === '5/5' && H.kws(a + ':Zeppelin').includes('flying') && giant.tapped, [H.pt(a + ':Zeppelin'), H.kws(a + ':Zeppelin')]);
  noGap(H, L);
});
row('Mu Yanling, Wind Rider: the 3/2 Vehicle token has crew 1 (and flying from Mu Yanling)', (H, a, d, e, L) => {
  check(L + ': cast', !!H.cast(a + ':Mu Yanling, Wind Rider'));
  const v = tok(H, a)[0], g = H.G(a);
  check(L + ': a Vehicle token on a only', v && v.def.isVehicle && !tok(H, d).length && !tok(H, e).length, H.bf(a));
  check(L + ': crew 1', v && g.crewOf(v) === 1);
  const gob = H.put(a + ':Raging Goblin');
  check(L + ': Raging Goblin crews it', g.crew(v, [gob]) === true); H.settle();
  check(L + ': a 3/2 flying creature', g.isCreature(v) && H.pt(a + ':Vehicle') === '3/2' && H.kws(a + ':Vehicle').includes('flying'), [H.pt(a + ':Vehicle'), H.kws(a + ':Vehicle')]);
  noGap(H, L);
});

// Cumulative upkeep paid with an action
row('Phyrexian Soulgorger: cumulative upkeep—sacrifice a creature, once per age counter', (H, a, d, e, L) => {
  const s = H.put(a + ':Phyrexian Soulgorger'); H.put(a + ':Llanowar Elves'); H.put(a + ':Raging Goblin'); H.put(d + ':Hill Giant');
  upkeep(H, a);
  check(L + ': 1 age counter, one creature of a sacrificed, Soulgorger stays', s.zone === 'battlefield' && (s.counters || {}).age === 1 && H.z(a, 'graveyard').length === 1, [H.bf(a), H.z(a, 'graveyard')]);
  check(L + ': d keeps its Hill Giant', H.bf(d).includes('Hill Giant'), H.bf(d));
  upkeep(H, a);
  check(L + ': 2 age counters, only Soulgorger left to pay with: Soulgorger sacrificed', s.zone !== 'battlefield' && H.z(a, 'graveyard').includes('Phyrexian Soulgorger'), [H.bf(a), H.z(a, 'graveyard')]);
  check(L + ': d still keeps its Hill Giant', H.bf(d).includes('Hill Giant'), H.bf(d));
  noGap(H, L);
});
row('Polar Kraken: cumulative upkeep—sacrifice a land', (H, a, d, e, L) => {
  const s = H.put(a + ':Polar Kraken'); H.put(a + ':Forest'); H.put(a + ':Island');
  upkeep(H, a);
  check(L + ': one land of a sacrificed, Kraken stays', s.zone === 'battlefield' && H.bf(a).filter(n => /Forest|Island/.test(n)).length === 1, H.bf(a));
  upkeep(H, a);
  check(L + ': 2 age counters, one land: Kraken sacrificed, the land kept', s.zone !== 'battlefield' && H.bf(a).filter(n => /Forest|Island/.test(n)).length === 1, H.bf(a));
  noGap(H, L);
});
row('Vexing Sphinx: cumulative upkeep—discard a card', (H, a, d, e, L) => {
  const s = H.put(a + ':Vexing Sphinx'); H.put(a + ':Hill Giant', 'hand');
  upkeep(H, a);
  check(L + ': Hill Giant discarded, Sphinx stays', s.zone === 'battlefield' && H.z(a, 'graveyard').includes('Hill Giant'), [H.z(a, 'hand'), H.z(a, 'graveyard')]);
  const hand = H.G(a).you.hand.length;
  upkeep(H, a);
  check(L + ': two to discard with ' + hand + ' in hand: ' + (hand < 2 ? 'sacrificed' : 'paid or sacrificed'), hand >= 2 || s.zone !== 'battlefield', H.bf(a));
  noGap(H, L);
});
row('Wall of Shards: cumulative upkeep—an opponent gains 1 life, once per age counter', (H, a, d, e, L) => {
  const s = H.put(a + ':Wall of Shards'); const l0 = [a, d, e].map(x => H.G(x).you.life);
  upkeep(H, a); upkeep(H, a);
  const l1 = [a, d, e].map(x => H.G(x).you.life);
  check(L + ': paid 1 then 2: opponents gained 3 life in all, a none, Wall stays', s.zone === 'battlefield' && l1[0] === l0[0] && (l1[1] - l0[1]) + (l1[2] - l0[2]) === 3, [l0, l1]);
  noGap(H, L);
});
row('Aboroth: cumulative upkeep—put a -1/-1 counter on it', (H, a, d, e, L) => {
  const s = H.put(a + ':Aboroth'); H.put(d + ':Hill Giant');
  upkeep(H, a); upkeep(H, a);
  check(L + ': 2 age counters, 3 -1/-1 counters: a 6/6', s.zone === 'battlefield' && H.pt(a + ':Aboroth') === '6/6' && (s.counters || {})['-1/-1'] === 3, [H.pt(a + ':Aboroth'), s.counters]);
  check(L + ': d Hill Giant untouched', H.pt(d + ':Hill Giant') === '3/3');
  noGap(H, L);
});

// the person pays (seat me)
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Wall of Shards [person]';
  try {
    const s = H.put('me:Wall of Shards'); H.ans.unless = true; H.ans.targets = { seq: [['player:' + H.G('op2').seat]] };
    upkeep(H, 'me');
    check(L + ': asked to pay', H.asked.some(q => /^unless: Wall of Shards: have an opponent gain 1 life/.test(q)), H.asked);
    check(L + ': op2 (chosen) gained 1 life, op none', H.G('op2').you.life === 41 && H.G('op').you.life === 40 && s.zone === 'battlefield', H.life());
    H.ans.unless = false; upkeep(H, 'me');
    check(L + ': declined: sacrificed', s.zone !== 'battlefield' && H.z('me', 'graveyard').includes('Wall of Shards'), H.bf('me'));
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Phyrexian Soulgorger [person]';
  try {
    const s = H.put('me:Phyrexian Soulgorger'); H.put('me:Llanowar Elves'); H.put('me:Raging Goblin'); H.ans.unless = true; H.ans.sacrifice = 'Raging Goblin';
    upkeep(H, 'me');
    check(L + ': asked, Raging Goblin (chosen) sacrificed, Elves and Soulgorger stay', H.asked.some(q => /^unless:/.test(q)) && H.z('me', 'graveyard').includes('Raging Goblin') && H.bf('me').includes('Llanowar Elves') && s.zone === 'battlefield', [H.asked, H.bf('me')]);
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

console.log(`sim-part-t192: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
