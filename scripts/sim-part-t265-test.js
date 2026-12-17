#!/usr/bin/env node
'use strict';
// Part test T265: delayed triggers whose effect is about the event's object ("it", "any of those creatures"), made by a spell,
// a Saga chapter or an enters trigger (603.7c), lasting "until your next turn" or "until end of turn":
//  - read/branch.js turn_when: "until your next turn / until end of turn, whenever <event>" held whole in the condition
//    (rd.until 'next_turn'), new events becomes_tapped and dealt_damage ("a creature [an opponent controls] becomes tapped /
//    is dealt damage"), "a creature attacks you or a planeswalker you control", "any of those creatures deals combat damage
//    to a player" (rd.those: effects.js turnWhen binds the ability's earlier picks, rec.bound).
//  - "it" is the event's creature, another player's too (effects.js ownTargets for an emblem's trigger; read/destroy.js reads
//    "destroy it" after the delayed head as the anaphor). The delayed trigger's source is its maker's source when its words
//    say "this creature" (603.7d: Electric Seaweed's damage). "Until your next turn" ends as its controller's next turn begins
//    (Game#emblemLive by turnSeq), and Game#listens hears emblems' events.
//  - Detector (read/words_only.js delayedHeadLost): a delayed head the card data dropped (Summon: Brynhildr II) is words:condition.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e, in turn order.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t265-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); H.t.active = H.G(a); H.G(a).phase = 'main1'; fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const K = { keepTurn: true };
const life = (H, s) => H.G(s).you.life;
const on = (H, s, n) => H.G(s).bf.some(o => o.def.name === n);

// ── Don't Move: "Destroy all tapped creatures. Until your next turn, whenever a creature becomes tapped, destroy it." ──
row("Don't Move: each creature that becomes tapped (anyone's) is destroyed until its caster's next turn, not after", (H, a, d, e, L) => {
  const g1 = H.put(e + ':Hill Giant'); g1.tapped = true; H.put(d + ':Llanowar Elves'); H.put(a + ':Raging Goblin'); H.put(d + ':Hill Giant');
  H.cast(a + ":Don't Move", K);
  check(L + ": e's tapped Hill Giant destroyed at once", !on(H, e, 'Hill Giant'), H.bf(e));
  check(L + ": d's untapped creatures stay", on(H, d, 'Llanowar Elves') && on(H, d, 'Hill Giant'), H.bf(d));
  const gob = H.ref(a + ':Raging Goblin').o; gob.tapped = true; H.G(a).tappedNow([gob]); H.settle();
  check(L + ": a's own Raging Goblin, tapped, is destroyed (any creature)", !on(H, a, 'Raging Goblin'), H.bf(a));
  H.turn(d, { attack: [[d + ':Hill Giant', e]] });
  check(L + ": d's Hill Giant, tapped as it attacks on d's turn, is destroyed", !on(H, d, 'Hill Giant'), H.bf(d));
  check(L + ': e took no damage from it', life(H, e) === 40, life(H, e));
  check(L + ": d's Llanowar Elves (never tapped) stays", on(H, d, 'Llanowar Elves'), H.bf(d));
  H.turn(e, {}); H.turn(a, {});
  const el = H.ref(d + ':Llanowar Elves').o; el.tapped = true; H.G(d).tappedNow([el]); H.settle();
  check(L + ": after a's next turn began, d's Elves tapped is not destroyed", on(H, d, 'Llanowar Elves'), H.bf(d));
  noGap(H, L);
});

// ── Green Dragon: "When this creature enters, until end of turn, whenever a creature an opponent controls is dealt damage, destroy it." ──
row("Green Dragon: an opponent's creature dealt damage this turn is destroyed (by anyone's damage); its controller's own is not", (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Hill Giant'); H.put(a + ':Hill Giant');
  H.cast(a + ':Green Dragon', K);
  H.cast(a + ':Shock', { keepTurn: true, aim: d + ':Hill Giant' });
  check(L + ": d's Hill Giant (3/3) dealt 2 is destroyed", !on(H, d, 'Hill Giant'), H.bf(d));
  H.cast(e + ':Shock', { keepTurn: true, aim: a + ':Hill Giant' });
  check(L + ": a's own Hill Giant dealt 2 stays", on(H, a, 'Hill Giant'), H.bf(a));
  H.cast(d + ':Shock', { keepTurn: true, aim: e + ':Hill Giant' });
  check(L + ": e's Hill Giant dealt 2 by d's Shock is destroyed", !on(H, e, 'Hill Giant'), H.bf(e));
  noGap(H, L);
});

// ── Tamiyo Meets the Story Circle I: "Until your next turn, whenever a creature attacks you or a planeswalker you control, it gets -2/-0 until end of turn." ──
row('Tamiyo Meets the Story Circle I: a creature attacking its controller gets -2/-0; one attacking another player does not; it ends at the next turn', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Hill Giant');
  H.put(a + ':Tamiyo Meets the Story Circle');
  H.turn(d, { attack: [[d + ':Hill Giant', a]] });
  check(L + ": d's Hill Giant (3/3) attacking a deals 1", life(H, a) === 39, life(H, a));
  check(L + ": its -2/-0 ended with the turn", H.pt(d + ':Hill Giant') === '3/3', H.pt(d + ':Hill Giant'));
  H.turn(e, { attack: [[e + ':Hill Giant', d]] });
  check(L + ": e's Hill Giant attacking d deals 3 (not a's)", life(H, d) === 37, life(H, d));
  H.turn(a, {});
  H.turn(d, { attack: [[d + ':Hill Giant', a]] });
  check(L + ": after a's next turn, d's Hill Giant deals 3 to a", life(H, a) === 36, life(H, a));
  noGap(H, L);
});

// ── Electric Seaweed: "When this creature enters, until end of turn, whenever another creature dies, this creature deals 1 damage to each non-Wall creature." ──
row("Electric Seaweed: each other creature's death makes the Seaweed deal 1 to each non-Wall creature (everyone's)", (H, a, d, e, L) => {
  H.put(d + ':Grizzly Bears'); H.put(d + ':Hill Giant'); H.put(e + ':Wall of Wood'); H.put(e + ':Hill Giant'); H.put(a + ':Llanowar Elves');
  const by = []; for (const g of H.t.games) { const f = g.damageCreature.bind(g); g.damageCreature = (o, n, src, info) => { if (n === 1) by.push(o.def.name + '<' + (src && src.def && src.def.name)); return f(o, n, src, info); }; }
  H.cast(a + ':Electric Seaweed', K);
  H.cast(a + ':Shock', { keepTurn: true, aim: d + ':Grizzly Bears' });
  const gd = H.ref(d + ':Hill Giant').o, ge = H.ref(e + ':Hill Giant').o, w = H.ref(e + ':Wall of Wood').o, sw = H.ref(a + ':Electric Seaweed').o;
  check(L + ": a's Llanowar Elves (1/1) died from the first trigger", !on(H, a, 'Llanowar Elves'), H.bf(a));
  check(L + ': both Hill Giants were dealt 1 twice (Bears, then Elves died)', gd && ge && gd.damage === 2 && ge.damage === 2, [gd && gd.damage, ge && ge.damage]);
  check(L + ': the Walls (Wall of Wood, the Seaweed itself) were dealt nothing', w && sw && !w.damage && !sw.damage, [w && w.damage, sw && sw.damage]);
  check(L + ': every 1 damage came from Electric Seaweed (603.7d)', by.length === 5 && by.every(x => /<Electric Seaweed$/.test(x)), by);
  noGap(H, L);
});

// ── Kang Dynasty I: "For each opponent, tap up to one target creature that player controls. Goad those creatures. Until your next turn, whenever any of those creatures deals combat damage to a player, draw a card." ──
row('Kang Dynasty I: a draws when one of THOSE goaded creatures deals combat damage, not for another creature', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Raging Goblin');
  H.put(a + ':Kang Dynasty');
  check(L + ": d's Hill Giant and e's Raging Goblin tapped", H.ref(d + ':Hill Giant').o.tapped && H.ref(e + ':Raging Goblin').o.tapped);
  H.put(e + ':Llanowar Elves');
  const h0 = H.G(a).you.hand.length;
  H.turn(d, {});
  check(L + ": d's goaded Hill Giant attacked e (not a)", life(H, e) === 37 && life(H, a) === 40, [life(H, e), life(H, a)]);
  check(L + ': a drew one card', H.G(a).you.hand.length === h0 + 1, [h0, H.G(a).you.hand.length]);
  H.turn(e, { attack: [[e + ':Llanowar Elves', d]] });
  check(L + ": d took the goaded Goblin's 1 and the Elves' 1", life(H, d) === 38, life(H, d));
  check(L + ': a drew one more card (the Goblin), none for the Elves', H.G(a).you.hand.length === h0 + 2, [h0, H.G(a).you.hand.length]);
  noGap(H, L);
});

// ── the detector: a delayed head the card data dropped ──
{
  const L = require('./playtest-card-lock.js'), W = require('../engine2/sim/read/words_only');
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
  const bry = H.def('Summon: Brynhildr'), dm = H.def("Don't Move"), td = H.def('Tamiyo Meets the Story Circle');
  const g = W.cardGaps(bry);
  // (T326: Brynhildr II's delayed head is now held by read/grant_keyword.js next_gains: the detector finds nothing to report)
  check("Summon: Brynhildr II: 'When you next cast a creature spell this turn' is read (grant_keyword next_gains): no detector gap", !g.some(x => /when you next cast a creature spell this turn/.test(x.reason)) && !L.partsOf(bry).has('words:condition'), g);
  check("Don't Move / Tamiyo Meets the Story Circle hold their delayed heads: no detector gap", !W.cardGaps(dm).length && !W.cardGaps(td).length, [W.cardGaps(dm), W.cardGaps(td)]);
  for (const n of ["Don't Move", 'Green Dragon', 'Tamiyo Meets the Story Circle', 'Electric Seaweed', 'Kang Dynasty'])
    check(n + ': no words:condition part', !L.partsOf(H.def(n)).has('words:condition'), [...L.partsOf(H.def(n))]);
}

console.log(`sim-part-t265: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
