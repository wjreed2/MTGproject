#!/usr/bin/env node
'use strict';
// Part test T179 (ranks 2501-5000 of the top 5000, worked from the bottom of T169's list), each a general rule:
//  - read/add_mana.js mult: "If you tap a basic land for mana, it produces three times as much of that mana instead"
//    (Virtue of Strength): def.manaMultBasic, Game#sources multiplies only a basic land's mana.
//  - read/choose.js form 'spared' with kinds: "For each player, choose a creature that player controls" (The Eternal Wanderer),
//    "For each player, you choose from among the permanents that player controls an artifact, a creature, an enchantment, and a
//    planeswalker" (Tragic Arrogance); read/sacrifice_forced.js form 'spared_rest': "each player sacrifices all other nonland
//    permanents they control" / "all creatures they control not chosen this way". The caster chooses (pilot / human chooseSpared).
//  - read/restriction.js lock attack_cap atSelf: "No more than one creature can attack <this permanent> each combat"
//    (Table#attackCapWhy counts attackers at that permanent; capAttackers sends the extra one at the player).
//  - read/trigger_leave.js + trigger_exiled.js: "When ~ dies or is put into exile while its power is 4 or greater" (Syr Vondam):
//    the head's tail is the data's lk_power condition, checked by Game on the object as it last existed.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t179-cards.json')).cards;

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
const units = (H, s, n) => { const x = H.G(s).sources().find(z => z.obj && z.obj.def.name === n && !z.obj.tapped); return x ? x.units.length : 0; };

// Virtue of Strength: basic lands only, its controller's only
row('Virtue of Strength: a basic land taps for three; a nonbasic land and other players\' basics for one', (H, a, d, e, L) => {
  H.put(a + ':Forest'); H.put(a + ':Tranquil Thicket').tapped = false; H.G(a).dirty(); H.put(d + ':Forest'); H.put(e + ':Forest');
  check(L + ': before: Forest makes 1', units(H, a, 'Forest') === 1, H.src(a));
  H.put(a + ':Virtue of Strength');
  check(L + ': Forest makes 3', units(H, a, 'Forest') === 3, H.src(a));
  check(L + ': Tranquil Thicket (nonbasic) makes 1', units(H, a, 'Tranquil Thicket') === 1, H.src(a));
  check(L + ': d and e Forests make 1', units(H, d, 'Forest') === 1 && units(H, e, 'Forest') === 1, [H.src(d), H.src(e)]);
  H.G(a).move(H.ref(a + ':Virtue of Strength').o, 'graveyard'); H.settle();
  check(L + ': Virtue gone: Forest makes 1', units(H, a, 'Forest') === 1, H.src(a));
  noGap(H, L);
});

// Tragic Arrogance: the caster keeps one of each kind for every player (its own best, the others' worst); lands stay
const board = (H, s) => { for (const n of ['Sol Ring', 'Ornithopter', 'Hill Giant', 'Raging Goblin', 'Glorious Anthem', 'Jace Beleren', 'Forest']) H.put(s + ':' + n); };
row('Tragic Arrogance: for each player the caster chooses an artifact, a creature, an enchantment and a planeswalker; the rest of the nonland permanents are sacrificed', (H, a, d, e, L) => {
  for (const s of [a, d, e]) board(H, s);
  check(L + ': cast', !!H.cast(a + ':Tragic Arrogance'));
  for (const s of [a, d, e]) {
    const bf = H.bf(s).map(x => x.replace('(T)', ''));
    check(L + ': ' + s + ' keeps exactly four nonland permanents and its Forest', bf.filter(n => n !== 'Forest').length === 4 && bf.includes('Forest'), bf);
    check(L + ': ' + s + ' keeps Glorious Anthem and Jace Beleren (the only ones of their kind)', bf.includes('Glorious Anthem') && bf.includes('Jace Beleren'), bf);
    check(L + ': ' + s + ' keeps one artifact and one other creature', bf.includes('Sol Ring') || bf.includes('Ornithopter'), bf);
  }
  const ka = H.bf(a), kd = H.bf(d);
  check(L + ': the caster keeps its Hill Giant (best creature)', ka.includes('Hill Giant'), ka);
  check(L + ': an opponent keeps its Raging Goblin (worst creature), Hill Giant sacrificed', kd.includes('Raging Goblin') && !kd.includes('Hill Giant') && H.z(d, 'graveyard').includes('Hill Giant'), [kd, H.z(d, 'graveyard')]);
  noGap(H, L);
});
// the person chooses (seat me casts it)
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Tragic Arrogance [person]';
  try {
    for (const s of S) board(H, s);
    H.ans.keep = { seq: ['Ornithopter', 'Raging Goblin', 'Glorious Anthem', 'Jace Beleren', 'Sol Ring', 'Hill Giant', 'Glorious Anthem', 'Jace Beleren', 'Sol Ring', 'Hill Giant', 'Glorious Anthem', 'Jace Beleren'] };
    check(L + ': cast', !!H.cast('me:Tragic Arrogance'));
    check(L + ': the person was asked for each kind and player', H.asked.filter(q => /^keep: .*that survives/.test(q)).length >= 6, H.asked);
    check(L + ': my Ornithopter and Raging Goblin kept (my choice), Sol Ring and Hill Giant gone', H.bf('me').includes('Ornithopter') && H.bf('me').includes('Raging Goblin') && !H.bf('me').includes('Hill Giant') && !H.bf('me').includes('Sol Ring'), H.bf('me'));
    check(L + ': op keeps Sol Ring and Hill Giant (my choice)', H.bf('op').includes('Sol Ring') && H.bf('op').includes('Hill Giant') && !H.bf('op').includes('Raging Goblin'), H.bf('op'));
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

// The Eternal Wanderer -4: one creature per player kept, every other creature sacrificed; noncreatures stay
row('The Eternal Wanderer -4: for each player choose a creature; each player sacrifices the creatures not chosen', (H, a, d, e, L) => {
  for (const s of [a, d, e]) { H.put(s + ':Hill Giant'); H.put(s + ':Raging Goblin'); H.put(s + ':Sol Ring'); }
  const w = H.put(a + ':The Eternal Wanderer'); w.counters = Object.assign({}, w.counters, { loyalty: 6 });
  const k = w.def.loyaltyAbilities.findIndex(r => /for each player, choose a creature/i.test(String(r.a.text || '')));
  check(L + ': -4 activated', k >= 0 && !!H.activate(a + ':The Eternal Wanderer', k, { loyalty: true }));
  for (const s of [a, d, e]) {
    const cr = H.G(s).bf.filter(o => H.G(s).isCreature(o) && !o.isToken).map(o => o.def.name);
    check(L + ': ' + s + ' has one creature left', cr.length === 1, cr);
    check(L + ': ' + s + ' keeps Sol Ring', H.bf(s).some(n => /Sol Ring/.test(n)), H.bf(s));
  }
  check(L + ': caster keeps Hill Giant, opponents keep Raging Goblin', H.bf(a).includes('Hill Giant') && H.bf(d).includes('Raging Goblin') && H.bf(e).includes('Raging Goblin'), [H.bf(a), H.bf(d), H.bf(e)]);
  noGap(H, L);
});

// The Eternal Wanderer: no more than one creature can attack it each combat (others may still attack its controller)
row('The Eternal Wanderer: at most one creature attacks it each combat; the second goes at the player', (H, a, d, e, L) => {
  const w = H.put(a + ':The Eternal Wanderer');
  const g = H.put(d + ':Hill Giant'), r = H.put(d + ':Raging Goblin');
  const D = H.G(d), T = H.t, opA = D.opps.find(p => p.game === H.G(a));
  const plan = new Map([[g, opA], [r, opA]]);
  check(L + ': two at the Wanderer: refused', /no more than 1 creature can attack The Eternal Wanderer/.test(T.attackCapWhy(D, plan, new Map([[g, w], [r, w]]))), T.attackCapWhy(D, plan, new Map([[g, w], [r, w]])));
  check(L + ': one at the Wanderer, one at the player: allowed', T.attackCapWhy(D, plan, new Map([[g, w]])) === '');
  check(L + ': both at the player: allowed', T.attackCapWhy(D, plan, new Map()) === '');
  D.attackPlan = new Map(plan); D.walkerPlan = new Map([[g, w], [r, w]]);
  const out = T.capAttackers(D, [g, r]);
  check(L + ': AI: both still attack, only one at the Wanderer', out.length === 2 && [...D.walkerPlan.values()].filter(x => x === w).length === 1, [out.length, D.walkerPlan.size]);
  // the cap is the Wanderer's controller's only: e's attack at d's player is not capped by a's Wanderer
  const E = H.G(e), g2 = H.put(e + ':Hill Giant'), r2 = H.put(e + ':Raging Goblin'), opD = E.opps.find(p => p.game === D);
  check(L + ': e attacks d with two: allowed', T.attackCapWhy(E, new Map([[g2, opD], [r2, opD]]), new Map()) === '');
  noGap(H, L);
});

// Syr Vondam: another creature of yours dies or is exiled -> +1/+1 counter and 1 life; it dies / is exiled with power >= 4 -> destroy
row('Syr Vondam: grows when another creature of its controller dies or is exiled; leaving with power 4+ destroys a nonland permanent, with power 3 nothing', (H, a, d, e, L) => {
  const v = H.put(a + ':Syr Vondam, Sunstar Exemplar'), gob = H.put(a + ':Raging Goblin'), hg = H.put(a + ':Hill Giant');
  H.put(d + ':Hill Giant'); H.put(e + ':Raging Goblin');
  const life0 = H.G(a).you.life;
  H.G(a).destroy(gob); H.settle();
  check(L + ': Goblin died: one counter, +1 life', H.ctr(a + ':Syr Vondam, Sunstar Exemplar') === 1 && H.G(a).you.life === life0 + 1, [H.ctr(a + ':Syr Vondam, Sunstar Exemplar'), H.life()]);
  H.G(a).move(hg, 'exile'); H.settle();
  check(L + ': Hill Giant exiled: two counters, +2 life', H.ctr(a + ':Syr Vondam, Sunstar Exemplar') === 2 && H.G(a).you.life === life0 + 2, [H.ctr(a + ':Syr Vondam, Sunstar Exemplar'), H.life()]);
  H.G(e).destroy(H.ref(e + ':Raging Goblin').o); H.settle();
  check(L + ': e\'s creature dying does not grow it', H.ctr(a + ':Syr Vondam, Sunstar Exemplar') === 2 && H.G(a).you.life === life0 + 2);
  check(L + ': power 4', H.pt(a + ':Syr Vondam, Sunstar Exemplar') === '4/4', H.pt(a + ':Syr Vondam, Sunstar Exemplar'));
  H.G(a).destroy(v); H.settle();
  check(L + ': died with power 4: d\'s Hill Giant destroyed', !H.bf(d).includes('Hill Giant') && H.z(d, 'graveyard').includes('Hill Giant'), [H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Syr Vondam: exiled with power 4+ destroys; dies with power 2 does nothing', (H, a, d, e, L) => {
  const v = H.put(a + ':Syr Vondam, Sunstar Exemplar'); v.counters = Object.assign({}, v.counters, { '+1/+1': 2 }); H.G(a).dirty();
  H.put(d + ':Hill Giant'); H.put(e + ':Hill Giant');
  H.G(a).move(v, 'exile'); H.settle();
  const gone = [d, e].filter(s => !H.bf(s).includes('Hill Giant'));
  check(L + ': exiled with power 4: one opposing Hill Giant destroyed', gone.length === 1, [H.bf(d), H.bf(e)]);
  noGap(H, L);
  const H2 = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
  const v2 = H2.put(a + ':Syr Vondam, Sunstar Exemplar'); H2.put(d + ':Hill Giant'); H2.put(e + ':Hill Giant');
  H2.G(a).destroy(v2); H2.settle();
  check(L + ': died with power 2: nothing destroyed', H2.bf(d).includes('Hill Giant') && H2.bf(e).includes('Hill Giant'), [H2.bf(d), H2.bf(e)]);
  noGap(H2, L + ' (power 2)');
});

{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Syr Vondam [person]';
  try {
    const v = H.put('me:Syr Vondam, Sunstar Exemplar'); v.counters = Object.assign({}, v.counters, { '+1/+1': 2 }); H.G('me').dirty();
    H.put('op:Hill Giant'); H.put('op2:Raging Goblin');
    H.ans.targets = 'Raging Goblin';
    H.G('me').destroy(v); H.settle();
    check(L + ': the person was asked for the target', H.asked.some(q => /Raging Goblin/.test(q) && /Hill Giant/.test(q)), H.asked);
    check(L + ': op2\'s Raging Goblin destroyed (my choice), op\'s Hill Giant stays', !H.bf('op2').includes('Raging Goblin') && H.bf('op').includes('Hill Giant'), [H.bf('op'), H.bf('op2')]);
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

console.log(`sim-part-t179: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
