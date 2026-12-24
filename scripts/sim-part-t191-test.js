#!/usr/bin/env node
'use strict';
// Part test T188 (the unverified ranks 2501-5000 of the top 5000), each a general rule:
//  - read/cost.js scope 'target' ability: "Abilities your opponents activate that target a Merfolk you control cost {2} more to
//    activate" (602.2b, 601.2f): Game#abilityTargetTax; unpaid, the ability may not target what the tax names (Game#activate
//    obj.abTargetAvoid, filter.js matches); the AI pays only when nothing else is left, the person is asked (driver
//    activateIntent): Kopala, Warden of Waves.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t191-cards.json')).cards;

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

const handOf = (H, s, n) => { const g = H.G(s); for (const c of g.you.library.slice(0, n)) g.move(c, 'hand'); return g.you.hand.length; };

// -- Felix Five-Boots: a combat-damage-to-a-player trigger of a's permanents triggers twice --
row('Felix: Hypnotic Specter hits d, d discards two cards (the trigger twice); e untouched', (H, a, d, e, L) => {
  H.put(a + ':Felix Five-Boots'); H.put(a + ':Hypnotic Specter');
  const n0 = handOf(H, d, 4), e0 = handOf(H, e, 4);
  H.turn(a, { attack: [[a + ':Hypnotic Specter', d]] });
  check(L + ': d discarded two', H.G(d).you.hand.length === n0 - 2, [n0, H.G(d).you.hand.length]);
  check(L + ': e discarded none', H.G(e).you.hand.length === e0);
  noGap(H, L);
});
row('Felix: without Felix the Specter makes d discard one; Felix on d\'s side does not double a\'s Specter', (H, a, d, e, L) => {
  H.put(d + ':Felix Five-Boots'); H.put(a + ':Hypnotic Specter');
  const n0 = handOf(H, d, 4);
  H.turn(a, { attack: [[a + ':Hypnotic Specter', d]] });
  check(L + ': d discarded one', H.G(d).you.hand.length === n0 - 1, [n0, H.G(d).you.hand.length]);
  noGap(H, L);
});

// -- Lolth's emblem: "if that player lost less than 8 life this turn, they lose life equal to the difference" --
const emblem = (H, a) => { const g = H.G(a), lo = H.put(a + ':Lolth, Spider Queen'); lo.counters.loyalty = 8; g.phase = 'main1'; H.G('me').table.active = g;
  const rec = (lo.def.loyaltyAbilities || []).find(r => /emblem/.test((r.a || r).text)); g.activateLoyalty(lo, rec); H.settle(); return lo; };
row('Lolth emblem: d dealt 3 combat damage loses 5 more (8 this turn); e not hit loses nothing', (H, a, d, e, L) => {
  emblem(H, a); H.put(a + ':Hill Giant');
  const d0 = H.G(d).you.life, e0 = H.G(e).you.life;
  H.turn(a, { attack: [[a + ':Hill Giant', d]] });
  check(L + ': d lost 8 in all', d0 - H.G(d).you.life === 8, [d0, H.G(d).you.life]);
  check(L + ': e lost nothing', H.G(e).you.life === e0);
  noGap(H, L);
});
row('Lolth emblem: d already lost 9 life this turn, combat damage adds no loss', (H, a, d, e, L) => {
  emblem(H, a); H.put(a + ':Hill Giant');
  const d0 = H.G(d).you.life;
  H.turn(a, { main1: () => H.G(d).loseLife(9), attack: [[a + ':Hill Giant', d]] });
  check(L + ': d lost 9 + 3 only', d0 - H.G(d).you.life === 12, [d0, H.G(d).you.life]);
  noGap(H, L);
});

// -- Garnet: "remove a lore counter from each of any number of Sagas you control", +1/+1 counter per counter removed --
const sagas = (H, a) => { const s1 = H.put(a + ':History of Benalia'), s2 = H.put(a + ':The Eldest Reborn'); s1.counters = Object.assign({}, s1.counters, { lore: 1 }); s2.counters = Object.assign({}, s2.counters, { lore: 1 }); return [s1, s2]; };   // (the draw step adds one to each: 2 and 2 at combat
row('Garnet: attacking, the AI removes a lore counter from each Saga, Garnet gets two +1/+1 counters', (H, a, d, e, L) => {
  const [s1, s2] = sagas(H, a); H.put(a + ':Garnet, Princess of Alexandria');
  H.turn(a, { attack: [[a + ':Garnet, Princess of Alexandria', d]] });
  check(L + ': one lore counter left each Saga (2 -> 1)', s1.counters.lore === 1 && s2.counters.lore === 1, [s1.counters.lore, s2.counters.lore]);
  check(L + ': Garnet has two +1/+1 counters', H.ctr(a + ':Garnet, Princess of Alexandria') === 2);
  noGap(H, L);
});
row('Garnet: another player\'s Saga is not a choice', (H, a, d, e, L) => {
  const s1 = H.put(d + ':History of Benalia'); s1.counters = Object.assign({}, s1.counters, { lore: 2 }); H.put(a + ':Garnet, Princess of Alexandria');
  H.turn(a, { attack: [[a + ':Garnet, Princess of Alexandria', d]] });
  check(L + ': d\'s Saga keeps its counters, no +1/+1 counter', s1.counters.lore === 2 && H.ctr(a + ':Garnet, Princess of Alexandria') === 0);
  noGap(H, L);
});
person('Garnet: the person chooses only History of Benalia: one counter removed, one +1/+1 counter', (H, L) => {
  const [s1, s2] = sagas(H, 'me'); H.put('me:Garnet, Princess of Alexandria');
  H.ans.cards = 'History of Benalia'; H.ans.may = true;
  H.turn('me', { attack: [['me:Garnet, Princess of Alexandria', 'op']] });
  check(L + ': History lost one (2 -> 1), Eldest Reborn kept its two', s1.counters.lore === 1 && s2.counters.lore === 2, [s1.counters.lore, s2.counters.lore, H.asked]);
  check(L + ': one +1/+1 counter', H.ctr('me:Garnet, Princess of Alexandria') === 1);
  noGap(H, L);
});

// -- Ghastly Mimicry (Mirrorhall Mimic cast with disturb): at its controller's upkeep, a token copy of enchanted creature that's a Spirit --
const MM = 'Mirrorhall Mimic // Ghastly Mimicry';
const disturb = (H, a, aim) => { const g = H.G(a), o = H.find(a + ':' + MM); g.move(o, 'graveyard'); const was = H.t.active; H.t.active = g; g.phase = 'main1'; H.aim(g, aim);
  g.you.pool.length = 0; g.you.pool.push('U', 'U', 'C', 'C', 'C'); const info = g.castable(o, 'disturb'); if (info) g.cast(o, info); g.you.pool.length = 0; H.settle(); H.t.active = was; return info; };
row('Ghastly Mimicry on d\'s Hill Giant: at a\'s upkeep a gets a Hill Giant token that is a Spirit; d and e get none', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant');
  check(L + ': castable with disturb from the graveyard', !!disturb(H, a, hg));
  const au = H.G(a).bf.find(o => o.def.name === 'Ghastly Mimicry');
  check(L + ': Ghastly Mimicry enchants d\'s Hill Giant', !!au && au.attachedTo === hg, H.bf(a));
  const n = s => H.G(s).bf.filter(o => o.def.name === 'Hill Giant').length;
  H.turn(a, {});
  const tok = H.G(a).bf.find(o => o.def.name === 'Hill Giant' && o.isToken);
  check(L + ': a has a Hill Giant token', !!tok, H.bf(a));
  check(L + ': it is a Spirit Giant 3/3', !!tok && H.G(a).isCreature(tok) && require('../engine2/sim/filter').hasSub(H.G(a), tok, 'spirit') && require('../engine2/sim/filter').hasSub(H.G(a), tok, 'giant') && H.G(a).chars(tok).power === 3, tok && H.G(a).chars(tok));
  check(L + ': d still one Hill Giant, e none', n(d) === 1 && n(e) === 0);
  noGap(H, L);
});

console.log(`sim-part-t191: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
