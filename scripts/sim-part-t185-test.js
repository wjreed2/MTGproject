#!/usr/bin/env node
'use strict';
// Part test T185 (the middle of the unverified ranks 2501-5000 of the top 5000), each a general rule:
//  - read/goad.js form 'all' rd.suspected: "Then goad all suspected creatures" (701.60, 701.15): every suspected creature at
//    resolution, whoever controls it: Nelly Borca, Impulsive Accuser.
//  - read/cost.js scope 'timed': "[<kind>] spells your opponents cast cost {N} more to cast until your next turn / this turn" made by
//    a resolving ability (effects.js cost_increase -> Table#castBans rd.tax, ended as a cast ban; Table#spellTax charges it);
//    read/modal.js / read/put_counter.js: "Put a +1/+1 counter or a loyalty counter on it" after a return is a choice made on
//    resolution, on the returned permanent: Elspeth Conquers Death.
//  - read/keyword.js treasure form 'spent' + filter.js quantity: "Other creatures you control enter with an additional +1/+1 counter on
//    them for each mana from a Treasure spent to cast them" (Game#cast obj.treasureMana: the units from Treasures): Kalain.
//  - read/lose_life.js oppIf didntSac: "Each opponent may sacrifice a <thing> of their choice. Each opponent who doesn't loses N
//    life ..." (effects.js sacrifice records ctx.sacrificedBy): Fandaniel, Telophoroi Ascian.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t185-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const cost = (H, seat, name) => H.G(seat).spellCost(H.find(seat + ':' + name)).generic;

// ── Nelly Borca: suspect target creature, then goad every suspected creature ──
row('Nelly Borca: suspects its target, then goads each suspected creature', (H, a, d, e, L) => {
  const ne = H.put(a + ':Nelly Borca, Impulsive Accuser');
  const hg = H.put(d + ':Hill Giant'), gb = H.put(e + ':Grizzly Bears'), el = H.put(d + ':Llanowar Elves');
  gb.suspected = true;
  H.turn(a, { attack: [[a + ':Nelly Borca, Impulsive Accuser', d]] });
  const sus = [ne, hg, el].filter(o => o.suspected);
  check(L + ': exactly one creature (the target) became suspected', sus.length === 1, sus.map(o => o.def.name));
  check(L + ': each suspected creature of another player is goaded by a', [hg, el, gb].every(o => !o.suspected || (o.goad && o.goad.by === H.G(a))));
  check(L + ': the creature suspected before (e) is goaded too', !!gb.goad && gb.goad.by === H.G(a));
  check(L + ': an unsuspected creature is not goaded', [hg, el].every(o => o.suspected || !o.goad));
  noGap(H, L);
});
person('Nelly Borca: the person picks the creature to suspect', (H, L) => {
  H.put('me:Nelly Borca, Impulsive Accuser');
  const hg = H.put('op:Hill Giant'), gb = H.put('op2:Grizzly Bears');
  H.aimObj = gb;
  H.turn('me', { attack: [['me:Nelly Borca, Impulsive Accuser', 'op']] });
  check(L + ': the chosen creature is suspected and goaded', !!gb.suspected && !!gb.goad);
  check(L + ': the other is neither', !hg.suspected && !hg.goad);
  noGap(H, L);
});

// ── Elspeth Conquers Death: II taxes opponents' noncreature spells until your next turn; III returns with a counter of a chosen kind ──
row('Elspeth Conquers Death: II, noncreature spells opponents cast cost {2} more until your next turn', (H, a, d, e, L) => {
  const ecd = H.put(a + ':Elspeth Conquers Death');
  ecd.counters = { lore: 1 };
  const d0 = cost(H, d, 'Divination');
  H.turn(a, {});
  check(L + ': chapter II', ecd.counters && ecd.counters.lore === 2, ecd.counters);
  check(L + ': d\'s noncreature spell costs {2} more', cost(H, d, 'Divination') === d0 + 2, [d0, cost(H, d, 'Divination')]);
  check(L + ': e\'s too', cost(H, e, 'Divination') === d0 + 2);
  check(L + ': a creature spell does not', cost(H, d, 'Hill Giant') === H.find(d + ':Hill Giant').def.cost.generic);
  check(L + ': a\'s own spell does not', cost(H, a, 'Divination') === d0);
  H.turn(d, {});
  check(L + ': still on d\'s turn', cost(H, d, 'Divination') === d0 + 2);
  H.turn(a, {});
  check(L + ': gone once a\'s next turn begins', cost(H, d, 'Divination') === d0, cost(H, d, 'Divination'));
  noGap(H, L);
});
row('Elspeth Conquers Death: III returns a creature with a +1/+1 counter, a planeswalker with a loyalty counter', (H, a, d, e, L) => {
  const ecd = H.put(a + ':Elspeth Conquers Death');
  ecd.counters = { lore: 2 };
  H.G(a).move(H.find(a + ':Hill Giant'), 'graveyard');
  H.G(d).move(H.find(d + ':Serra Angel'), 'graveyard');
  H.aim(H.G(a), H.find(a + ':Hill Giant', ['graveyard']));
  H.turn(a, {});
  const hg = H.ref(a + ':Hill Giant').o;
  check(L + ': the Giant is back under a', !!hg);
  check(L + ': with a +1/+1 counter', hg && hg.counters && hg.counters['+1/+1'] === 1, hg && hg.counters);
  check(L + ': the Saga is gone after III', ecd.zone !== 'battlefield');
  check(L + ': d\'s graveyard creature stays', H.G(d).you.graveyard.some(o => o.def.name === 'Serra Angel'));
  noGap(H, L);
});
row('Elspeth Conquers Death: III on a planeswalker card', (H, a, d, e, L) => {
  const ecd = H.put(a + ':Elspeth Conquers Death');
  ecd.counters = { lore: 2 };
  const lo = H.find(a + ':Lolth, Spider Queen'); H.G(a).move(lo, 'graveyard');
  H.aim(H.G(a), lo);
  H.turn(a, {});
  const p = H.ref(a + ':Lolth, Spider Queen').o;
  check(L + ': Lolth is back', !!p);
  const c = (p && p.counters) || {}, base = +p.def.loyalty;
  check(L + ': one counter added, a loyalty or a +1/+1 counter (its controller\'s choice)', (c.loyalty === base + 1 && !c['+1/+1']) || (c.loyalty === base && c['+1/+1'] === 1), [c, base]);
  noGap(H, L);
});
person('Elspeth Conquers Death: III, the person chooses the counter kind', (H, L) => {
  const ecd = H.put('me:Elspeth Conquers Death');
  ecd.counters = { lore: 2 };
  H.G('me').move(H.find('me:Hill Giant'), 'graveyard');
  H.aimObj = H.find('me:Hill Giant', ['graveyard']);
  H.ans.modes = 1;
  H.turn('me', {});
  const hg = H.ref('me:Hill Giant').o;
  check(L + ': asked which counter', H.asked.some(q => /^ask modes/.test(q)), H.asked);
  check(L + ': the Giant has the loyalty counter chosen, no +1/+1', hg && hg.counters && hg.counters.loyalty === 1 && !hg.counters['+1/+1'], hg && hg.counters);
  noGap(H, L);
});

// ── Fandaniel: each opponent may sacrifice; each who doesn't loses 2 life for each instant and sorcery card in your graveyard ──
row('Fandaniel: an opponent who keeps their creature loses 2 per instant / sorcery card in a\'s graveyard', (H, a, d, e, L) => {
  H.put(a + ':Fandaniel, Telophoroi Ascian');
  for (const n of ['Lightning Bolt', 'Divination']) H.G(a).move(H.find(a + ':' + n), 'graveyard');
  H.put(d + ':Hill Giant');
  const la = H.G(a).you.life, ld = H.G(d).you.life, le = H.G(e).you.life;
  H.turn(a, {});
  const kept = H.G(d).bf.some(o => o.def.name === 'Hill Giant');
  check(L + ': d loses 4 if it kept its creature, none if it sacrificed it', H.G(d).you.life === ld - (kept ? 4 : 0), [kept, ld, H.G(d).you.life]);
  check(L + ': e, with no nontoken creature, loses 4', H.G(e).you.life === le - 4, [le, H.G(e).you.life]);
  check(L + ': a loses nothing', H.G(a).you.life === la);
  noGap(H, L);
});
person('Fandaniel: the person sacrifices and loses nothing; the other opponent loses', (H, L) => {
  H.put('op:Fandaniel, Telophoroi Ascian');
  for (const n of ['Lightning Bolt', 'Divination']) H.G('op').move(H.find('op:' + n), 'graveyard');
  H.put('me:Hill Giant'); H.put('op2:Grizzly Bears');
  H.ans.yesno = true; H.ans.sacrifice = 'Hill Giant';
  const lm = H.G('me').you.life, l2 = H.G('op2').you.life;
  H.turn('op', {});
  check(L + ': asked whether to sacrifice', H.asked.some(q => /each opponent may sacrifice/.test(q)), H.asked);
  check(L + ': the Giant is sacrificed', !H.G('me').bf.some(o => o.def.name === 'Hill Giant'));
  check(L + ': the person loses nothing', H.G('me').you.life === lm);
  check(L + ': op2 (AI) kept its token-free Bears or lost it: loses 4 only if kept', H.G('op2').you.life === l2 - (H.G('op2').bf.some(o => o.def.name === 'Grizzly Bears') ? 4 : 0));
  noGap(H, L);
});
person('Fandaniel: the person declines and loses 4', (H, L) => {
  H.put('op:Fandaniel, Telophoroi Ascian');
  for (const n of ['Lightning Bolt', 'Divination']) H.G('op').move(H.find('op:' + n), 'graveyard');
  H.put('me:Hill Giant');
  H.ans.may = false;
  const lm = H.G('me').you.life;
  H.turn('op', {});
  check(L + ': the Giant stays', H.G('me').bf.some(o => o.def.name === 'Hill Giant'));
  check(L + ': the person loses 4', H.G('me').you.life === lm - 4, [lm, H.G('me').you.life]);
  noGap(H, L);
});

// ── Kalain: a counter for each mana from a Treasure spent ──
row('Kalain: a creature cast with Treasure mana enters with that many more +1/+1 counters; one cast without, none', (H, a, d, e, L) => {
  H.put(a + ':Kalain, Reclusive Painter'); H.put(a + ':Forest');
  check(L + ': Kalain made a Treasure', H.G(a).bf.filter(o => o.def.name === 'Treasure').length === 1);
  const gb = H.cast(a + ':Grizzly Bears', { noMana: true });
  check(L + ': the Bears (Forest + Treasure) have one +1/+1 counter', gb && gb.zone === 'battlefield' && gb.counters && gb.counters['+1/+1'] === 1, gb && gb.counters);
  check(L + ': the Treasure was spent', !H.G(a).bf.some(o => o.def.name === 'Treasure'));
  H.put(a + ':Forest');
  const el = H.cast(a + ':Llanowar Elves', { noMana: true });
  check(L + ': the Elves (a Forest only) have none', el && el.zone === 'battlefield' && !(el.counters && el.counters['+1/+1']), el && el.counters);
  H.put(d + ':Forest'); H.put(d + ':Forest');
  const db = H.cast(d + ':Grizzly Bears', { noMana: true });
  check(L + ': another player\'s creature gets nothing', db && !(db.counters && db.counters['+1/+1']));
  noGap(H, L);
});

console.log(`sim-part-t185: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
