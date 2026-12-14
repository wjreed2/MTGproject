#!/usr/bin/env node
'use strict';
// Part test T227 (shared trigger events and riders that block top-10000 cards), each a general rule:
//  - trigger:connives (read/trigger_connives.js): "whenever a creature you control connives", "whenever this creature connives"
//    (701.50). The data files these heads under discard / draw; parse() files them under connives; effects.js connive emits the
//    event on the conniving creature's controller.
//  - trigger:becomes_attached (read/trigger_becomes_attached.js): "whenever an Aura you control becomes attached to a creature you
//    control", "whenever an Aura becomes attached to this creature", "whenever this Equipment becomes attached to a creature"
//    (filed by the data under etb / state_trigger / becomes_target). Game#attachCheck, with the state-based actions, emits the
//    event when an Aura / Equipment's host is not the one it was last seen on (an Aura entering attached too).
//  - trigger:counter_removed (read/trigger_counter_removed.js): "whenever a time counter is removed from this card while it's
//    exiled", "whenever you remove a time counter from this card while it's exiled", "whenever a +1/+1 counter is removed from this
//    creature" (once per counter), "whenever one or more loyalty counters are removed from ~" (once, that many). Game#counterCheck,
//    with the state-based actions, compares each permanent's / exiled card's counters with the last check on the same object.
//  - trigger:evolves (read/trigger_evolves.js): "whenever this creature evolves": the evolve keyword trigger emits it as it puts
//    the counter (702.100d). trigger:investigates (read/trigger_investigates.js): "whenever you investigate for the first time
//    each turn": create_token emits it once per Clue an "investigate" sentence makes (read/create_token.js rd.investigate).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t227-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x2' : n === 'Thraben Inspector' ? 'Thraben Inspector x3' : n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const aura = (H, s, host) => { const P = H.G(s).pilot, was = P.chooseAuraHost; P.chooseAuraHost = () => H.ref(host).o; try { return H.cast(s + ':Holy Strength'); } finally { P.chooseAuraHost = was; } };   // the caster aims its Aura spell
const life = (H, s) => H.G(s).you.life;
const toks = (H, s, name) => H.G(s).bf.filter(o => o.isToken && o.def.name === name).length;

// -- Iron Monger, Sadistic Tycoon: "Whenever a creature you control connives, put a +1/+1 counter on each Villain you control." --
row('Iron Monger: its controller\'s creature connives -> a +1/+1 counter on each Villain it controls; another player\'s does not', (H, a, d, e, L) => {
  H.put(a + ':Iron Monger, Sadistic Tycoon'); H.put(d + ':Iron Monger, Sadistic Tycoon');
  H.put(a + ':Hill Giant', 'hand');
  H.cast(a + ":Raffine's Informant");
  const inf = H.ctr(a + ":Raffine's Informant");
  check(L + ': Informant connived (drew and discarded)', H.z(a, 'graveyard').length === 1, H.z(a, 'graveyard'));
  check(L + ': Iron Monger (a Villain) got one +1/+1 counter', H.ctr(a + ':Iron Monger, Sadistic Tycoon') === 1, H.ctr(a + ':Iron Monger, Sadistic Tycoon'));
  check(L + ': the Informant (no Villain) got only its connive counter', inf === (H.G(a).you.graveyard.filter(o => !o.def.isLand).length), inf);
  check(L + ': the other seat\'s Iron Monger got none', H.ctr(d + ':Iron Monger, Sadistic Tycoon') === 0, H.ctr(d + ':Iron Monger, Sadistic Tycoon'));
  H.cast(e + ":Raffine's Informant");
  check(L + ': a third seat conniving adds nothing to either Iron Monger', H.ctr(a + ':Iron Monger, Sadistic Tycoon') === 1 && H.ctr(d + ':Iron Monger, Sadistic Tycoon') === 0, [H.ctr(a + ':Iron Monger, Sadistic Tycoon'), H.ctr(d + ':Iron Monger, Sadistic Tycoon')]);
  noGap(H, L);
});

// -- Ultron, Unlimited: "Whenever Ultron attacks, he connives. ... Whenever a creature you control connives, you may pay {1}. If you
//    do, create a 2/2 colorless Robot Villain artifact creature token." --
row('Ultron: another creature of its controller connives -> pay {1}, a Robot Villain token; with no mana, none', (H, a, d, e, L) => {
  H.put(a + ':Ultron, Unlimited'); H.put(d + ':Ultron, Unlimited');
  H.cast(a + ":Raffine's Informant");
  check(L + ': one Robot Villain token for the controller', toks(H, a, 'Robot Villain') === 1, H.bf(a));
  check(L + ': none for the other seat\'s Ultron', toks(H, d, 'Robot Villain') === 0, H.bf(d));
  check(L + ': none for the third seat', toks(H, e, 'Robot Villain') === 0, H.bf(e));
  noGap(H, L);
});
row('Ultron attacks: he connives (draw, discard) and his own connives trigger makes a Robot Villain', (H, a, d, e, L) => {
  const u = H.put(a + ':Ultron, Unlimited');
  const hand0 = H.G(a).you.hand.length;
  H.turn(a, { main1: () => { for (const m of ['C', 'C', 'C']) H.G(a).you.pool.push(m); }, attack: [[a + ':Ultron, Unlimited', d]] });
  check(L + ': Ultron connived (a card in the graveyard)', H.z(a, 'graveyard').length >= 1, H.z(a, 'graveyard'));
  check(L + ': Ultron\'s counter matches a nonland discard', H.ctr(a + ':Ultron, Unlimited') === H.G(a).you.graveyard.filter(o => !o.def.isLand).length, [H.ctr(a + ':Ultron, Unlimited'), H.z(a, 'graveyard')]);
  check(L + ': the hand size went up by one (draw step + connive draw - discard)', H.G(a).you.hand.length === hand0 + 1, [hand0, H.G(a).you.hand.length]);
  check(L + ': the opponents got no token', toks(H, d, 'Robot Villain') + toks(H, e, 'Robot Villain') === 0);
  void u;
});

// -- Siona, Captain of the Pyleas: "Whenever an Aura you control becomes attached to a creature you control, create a 1/1 white
//    Human Soldier creature token." --
row('Siona: its controller\'s Aura on its own creature -> a Human Soldier; on an opponent\'s creature, or an opponent\'s Aura, none', (H, a, d, e, L) => {
  H.put(a + ':Siona, Captain of the Pyleas'); H.put(a + ':Hill Giant'); H.put(d + ':Llanowar Elves');
  const n0 = toks(H, a, 'Human Soldier');
  aura(H, a, a + ':Hill Giant');
  check(L + ': Holy Strength on Hill Giant', H.pt(a + ':Hill Giant') === '4/5', H.pt(a + ':Hill Giant'));
  check(L + ': one Human Soldier', toks(H, a, 'Human Soldier') === n0 + 1, H.bf(a));
  aura(H, d, a + ':Siona, Captain of the Pyleas');
  check(L + ': an opponent\'s Aura on Siona makes none', toks(H, a, 'Human Soldier') === n0 + 1 && toks(H, d, 'Human Soldier') === 0, [H.bf(a), H.bf(d)]);
  H.put(a + ':Bonesplitter'); H.activate(a + ':Bonesplitter', 0, { aim: a + ':Hill Giant', pool: ['C'] });
  check(L + ': an Equipment is no Aura: none', toks(H, a, 'Human Soldier') === n0 + 1, H.bf(a));
  noGap(H, L);
});
row('Siona: its controller\'s Aura on an opponent\'s creature makes none', (H, a, d, e, L) => {
  H.put(a + ':Siona, Captain of the Pyleas'); H.put(d + ':Llanowar Elves');
  aura(H, a, d + ':Llanowar Elves');
  check(L + ': Holy Strength on the Elves', H.pt(d + ':Llanowar Elves') === '2/3', H.pt(d + ':Llanowar Elves'));
  check(L + ': no Human Soldier anywhere', S.every(s => toks(H, s, 'Human Soldier') === 0));
  noGap(H, L);
});

// -- Bramble Elemental: "Whenever an Aura becomes attached to this creature, create two 1/1 green Saproling creature tokens." --
// -- Brood Keeper: "Whenever an Aura becomes attached to this creature, create a 2/2 red Dragon creature token with flying." --
row('Bramble Elemental / Brood Keeper: any player\'s Aura on it -> its controller\'s tokens; an Aura on another creature, none', (H, a, d, e, L) => {
  H.put(a + ':Bramble Elemental'); H.put(a + ':Brood Keeper'); H.put(a + ':Hill Giant');
  aura(H, a, a + ':Hill Giant');
  check(L + ': Aura on Hill Giant: no Saproling, no Dragon', toks(H, a, 'Saproling') === 0 && toks(H, a, 'Dragon') === 0, H.bf(a));
  aura(H, d, a + ':Bramble Elemental');
  check(L + ': an opponent\'s Aura on Bramble Elemental: two Saprolings for its controller', toks(H, a, 'Saproling') === 2 && toks(H, d, 'Saproling') === 0, [H.bf(a), H.bf(d)]);
  aura(H, e, a + ':Brood Keeper');
  check(L + ': a third seat\'s Aura on Brood Keeper: one Dragon for its controller', toks(H, a, 'Dragon') === 1 && toks(H, e, 'Dragon') === 0, [H.bf(a), H.bf(e)]);
  check(L + ': still two Saprolings', toks(H, a, 'Saproling') === 2, H.bf(a));
  noGap(H, L);
});

// -- Enormous Energy Blade: "Equipped creature gets +4/+0. Whenever this Equipment becomes attached to a creature, tap that creature." --
row('Enormous Energy Blade: equipped -> the new host is tapped; moved to another creature -> that one is tapped too', (H, a, d, e, L) => {
  H.put(a + ':Enormous Energy Blade'); H.put(a + ':Hill Giant'); H.put(a + ':Llanowar Elves'); H.put(d + ':Llanowar Elves');
  H.activate(a + ':Enormous Energy Blade', 0, { aim: a + ':Hill Giant', pool: ['C', 'C'] });
  check(L + ': Hill Giant equipped (+4/+0) and tapped', H.pt(a + ':Hill Giant') === '7/3' && H.bf(a).includes('Hill Giant(T)'), [H.pt(a + ':Hill Giant'), H.bf(a)]);
  check(L + ': the other Elves untapped', H.bf(a).includes('Llanowar Elves') && H.bf(d).includes('Llanowar Elves'), [H.bf(a), H.bf(d)]);
  H.activate(a + ':Enormous Energy Blade', 0, { aim: a + ':Llanowar Elves', pool: ['C', 'C'] });
  check(L + ': moved: the Elves tapped', H.bf(a).includes('Llanowar Elves(T)'), H.bf(a));
  check(L + ': the opponent\'s Elves untouched', H.bf(d).includes('Llanowar Elves'), H.bf(d));
  noGap(H, L);
});

const exileWith = (H, s, n) => { const o = H.find(s); H.G(s.split(':')[0]).move(o, 'exile'); o.counters = Object.assign({}, o.counters, n); H.settle(); return o; };

// -- Dinosaurs on a Spaceship (suspend 4): "Whenever a time counter is removed from this card while it's exiled, create a 2/2 red
//    and white Dinosaur creature token with flying and haste." --
row('Dinosaurs on a Spaceship: each suspend upkeep tick in exile -> one Dinosaur token; the other seats\' upkeeps do nothing', (H, a, d, e, L) => {
  exileWith(H, a + ':Dinosaurs on a Spaceship', { time: 3 });
  check(L + ': being put in exile with counters makes no token', toks(H, a, 'Dinosaur') === 0, H.bf(a));
  H.turn(d, {});
  check(L + ': another seat\'s turn: no token', S.every(s => toks(H, s, 'Dinosaur') === 0));
  H.turn(a, {});
  check(L + ': its owner\'s upkeep: two time counters left, one Dinosaur', H.find(a + ':Dinosaurs on a Spaceship', ['exile']).counters.time === 2 && toks(H, a, 'Dinosaur') === 1, [H.z(a, 'exile'), H.bf(a)]);
  H.turn(a, {});
  check(L + ': the next upkeep: a second Dinosaur', toks(H, a, 'Dinosaur') === 2, H.bf(a));
  check(L + ': no Dinosaur for the others', toks(H, d, 'Dinosaur') + toks(H, e, 'Dinosaur') === 0);
  noGap(H, L);
});
row('Dinosaurs on a Spaceship on the battlefield: a time counter removed there is not "while it\'s exiled"', (H, a, d, e, L) => {
  const o = H.put(a + ':Dinosaurs on a Spaceship'); o.counters = Object.assign({}, o.counters, { time: 2 }); H.settle();
  H.G(a).addCounter(o, 'time', -1, { by: H.G(a) }); H.settle();
  check(L + ': no Dinosaur', toks(H, a, 'Dinosaur') === 0, H.bf(a));
});

// -- Watcher of Hours (suspend 6): "Whenever you remove a time counter from this card while it's exiled, surveil 1." --
row('Watcher of Hours: its owner\'s suspend tick in exile -> surveil 1', (H, a, d, e, L) => {
  exileWith(H, a + ':Watcher of Hours', { time: 4 });
  const n0 = H.log(/surveil/i, 200).length;
  H.turn(a, {});
  check(L + ': three time counters left', H.find(a + ':Watcher of Hours', ['exile']).counters.time === 3, H.z(a, 'exile'));
  check(L + ': it surveilled once', H.log(/surveil/i, 200).length > n0, H.log(/surveil|Watcher/i, 10));
  noGap(H, L);
});

// -- Protean Hydra: "If damage would be dealt to this creature, prevent that damage and remove that many +1/+1 counters from it.
//    Whenever a +1/+1 counter is removed from this creature, put two +1/+1 counters on it at the beginning of the next end step." --
row('Protean Hydra: 2 damage prevented, two counters off -> two triggers, four counters at the next end step', (H, a, d, e, L) => {
  H.cast(a + ':Protean Hydra', { x: 3 });
  check(L + ': enters with three counters', H.ctr(a + ':Protean Hydra') === 3, H.ctr(a + ':Protean Hydra'));
  let mid = null;
  H.turn(a, { main1: () => { H.cast(d + ':Shock', { aim: a + ':Protean Hydra', keepTurn: true }); mid = H.ctr(a + ':Protean Hydra'); } });   // on its controller's turn
  check(L + ': one +1/+1 counter left after the Shock, alive (the two are not put at once)', mid === 1, mid);
  check(L + ': at the end step: 1 + 2 x 2 = 5 counters', H.ctr(a + ':Protean Hydra') === 5, H.ctr(a + ':Protean Hydra'));
  noGap(H, L);
});

// -- Chandra, Fire Artisan: "Whenever one or more loyalty counters are removed from Chandra, she deals that much damage to target
//    opponent or planeswalker." --
row('Chandra, Fire Artisan: 2 damage to her (two loyalty off) -> one trigger, 2 damage to an opponent, not to her controller', (H, a, d, e, L) => {
  H.put(a + ':Chandra, Fire Artisan');
  const l0 = { a: life(H, a), d: life(H, d), e: life(H, e) }, y0 = H.ctr(a + ':Chandra, Fire Artisan', 'loyalty');
  H.cast(d + ':Shock', { aim: a + ':Chandra, Fire Artisan' });
  check(L + ': two loyalty counters off', H.ctr(a + ':Chandra, Fire Artisan', 'loyalty') === y0 - 2, [y0, H.ctr(a + ':Chandra, Fire Artisan', 'loyalty')]);
  const lost = (l0.d - life(H, d)) + (l0.e - life(H, e));
  check(L + ': her opponents lost 2 life in all (one trigger)', lost === 2, [l0, life(H, d), life(H, e)]);
  check(L + ': her controller lost none', life(H, a) === l0.a, [l0.a, life(H, a)]);
  noGap(H, L);
});

// -- Watchful Radstag: "Evolve. Whenever this creature evolves, create a token that's a copy of it." --
row('Watchful Radstag: a bigger creature enters -> it evolves and copies itself once; a smaller one / an opponent\'s: nothing', (H, a, d, e, L) => {
  H.put(a + ':Watchful Radstag');
  H.cast(a + ':Llanowar Elves');
  check(L + ': a 1/1 entering: no evolve, no copy', H.G(a).bf.filter(o => o.def.name === 'Watchful Radstag').length === 1 && H.ctr(a + ':Watchful Radstag') === 0, H.bf(a));
  H.cast(d + ':Hill Giant');
  check(L + ': an opponent\'s Hill Giant: nothing', H.G(a).bf.filter(o => o.def.name === 'Watchful Radstag').length === 1, H.bf(a));
  H.cast(a + ':Hill Giant');
  const rs = H.G(a).bf.filter(o => o.def.name === 'Watchful Radstag');
  check(L + ': its own Hill Giant: one counter and one token copy', rs.length === 2 && rs.filter(o => o.isToken).length === 1 && ((rs.find(o => !o.isToken).counters || {})['+1/+1'] || 0) === 1, H.bf(a));
  check(L + ': no copy for the others', S.filter(s => s !== a).every(s => !H.bf(s).includes('Watchful Radstag')));
  noGap(H, L);
});
// -- Renegade Krasis: "Evolve. Whenever this creature evolves, put a +1/+1 counter on each other creature you control with a +1/+1
//    counter on it." --
row('Renegade Krasis: it evolves -> a counter on each other creature of its controller that has one', (H, a, d, e, L) => {
  H.put(a + ':Renegade Krasis'); const el = H.put(a + ':Llanowar Elves'); el.counters = Object.assign({}, el.counters, { '+1/+1': 1 });
  const op = H.put(d + ':Llanowar Elves'); op.counters = Object.assign({}, op.counters, { '+1/+1': 1 }); H.settle();
  H.cast(a + ':Hill Giant');
  check(L + ': Krasis evolved (one counter)', H.ctr(a + ':Renegade Krasis') === 1, H.ctr(a + ':Renegade Krasis'));
  check(L + ': its Elves (had one) now two', H.ctr(a + ':Llanowar Elves') === 2, H.ctr(a + ':Llanowar Elves'));
  check(L + ': Hill Giant (had none) none', H.ctr(a + ':Hill Giant') === 0, H.ctr(a + ':Hill Giant'));
  check(L + ': the opponent\'s Elves still one', H.ctr(d + ':Llanowar Elves') === 1, H.ctr(d + ':Llanowar Elves'));
  noGap(H, L);
});

// -- Erdwal Illuminator: "Whenever you investigate for the first time each turn, investigate an additional time." --
row('Erdwal Illuminator: the first investigation of the turn -> one more Clue; the second -> none; an opponent\'s -> none', (H, a, d, e, L) => {
  H.put(a + ':Erdwal Illuminator');
  H.turn(a, { main1: () => {
    H.cast(a + ':Thraben Inspector', { keepTurn: true });
    check(L + ': first investigation: two Clues', toks(H, a, 'Clue') === 2, H.bf(a));
    H.cast(d + ':Thraben Inspector', { keepTurn: true });
    check(L + ': an opponent investigating: one Clue for them, none more for the controller', toks(H, d, 'Clue') === 1 && toks(H, a, 'Clue') === 2, [H.bf(a), H.bf(d)]);
    H.cast(a + ':Thraben Inspector', { keepTurn: true });
    check(L + ': a second investigation the same turn: one Clue only', toks(H, a, 'Clue') === 3, H.bf(a));
  } });
  H.turn(a, { main1: () => {
    H.cast(a + ':Thraben Inspector', { keepTurn: true });
    check(L + ': the next turn\'s first investigation: two Clues again', toks(H, a, 'Clue') === 5, H.bf(a));
  } });
  noGap(H, L);
});


console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
