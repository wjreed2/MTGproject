#!/usr/bin/env node
'use strict';
// Part test T212 (rank <= 10000 shard: words:quantity and repeat_for_each), each a general rule in read/amount.js + filter.js:
//  - "that amount [of damage]", "that excess damage", "the amount of damage dealt": the triggering event's amount (carry)
//    (Fear of Burning Alive, Fall of Cair Andros: damage-events.js gives an excess trigger the excess; Kotis)
//  - "your speed" (702.179): Game#speed (Momentum Breaker)
//  - "the number of attacking <subtype>" (Varina, Lich Queen)
//  - "[the] amount of <kind> counters on it" (Dusk Urchins: the dies trigger reads the creature as it last existed)
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t212-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL.concat(['Hill Giant x3', 'Walking Corpse x3']), op: ALL.concat(['Hill Giant x3', 'Walking Corpse x3']), op2: ALL.concat(['Hill Giant x3', 'Walking Corpse x3']) }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const life = (H, s) => H.G(s).you.life;

// -- Fear of Burning Alive: "Delirium — Whenever a source you control deals noncombat damage to an opponent, if there are four or more
//    card types among cards in your graveyard, this creature deals that amount of damage to target creature that player controls." --
row('Fear of Burning Alive: Lightning Bolt to d deals 3 to d: Fear deals 3 to d\'s Hill Giant (not e\'s)', (H, a, d, e, L) => {
  for (const c of ['Forest', 'Sol Ring', 'Divination', 'Walking Corpse']) H.put(a + ':' + c, 'graveyard');
  H.put(a + ':Fear of Burning Alive');   // (its own enter trigger deals 4 to each opponent: delirium sees that too, with no creature to hit)
  H.put(d + ':Hill Giant'); H.put(e + ':Hill Giant');
  const l0 = [life(H, d), life(H, e)];
  H.cast(a + ':Lightning Bolt', { aim: 'player:' + d });
  check(L + ': d lost 3 to the Bolt', life(H, d) === l0[0] - 3, H.life());
  check(L + ': d\'s Hill Giant died (3 damage)', n(H, d, /Hill Giant/) === 0, H.bf(d));
  check(L + ': e\'s Hill Giant untouched', n(H, e, /Hill Giant/) === 1 && life(H, e) === l0[1], H.bf(e));
  noGap(H, L);
});
row('Fear of Burning Alive: no delirium (one card type in the graveyard): no trigger', (H, a, d, e, L) => {
  H.put(a + ':Forest', 'graveyard');
  H.put(d + ':Hill Giant'); H.put(a + ':Fear of Burning Alive');
  H.cast(a + ':Lightning Bolt', { aim: 'player:' + d });
  check(L + ': d\'s Hill Giant lives', n(H, d, /Hill Giant/) === 1, H.bf(d));
  noGap(H, L);
});

// -- Fall of Cair Andros: "Whenever a creature an opponent controls is dealt excess noncombat damage, amass Orcs X, where X is that excess damage." --
row('Fall of Cair Andros: Bolt on d\'s 2/2 (excess 1): amass Orcs 1 for a only', (H, a, d, e, L) => {
  H.put(a + ':Fall of Cair Andros'); H.put(d + ':Walking Corpse');
  H.cast(a + ':Lightning Bolt', { aim: d + ':Walking Corpse' });
  const army = H.G(a).bf.find(o => /Army/.test(o.def.name));
  check(L + ': a has an Army with 1 counter', army && (army.counters || {})['+1/+1'] === 1, H.bf(a));
  check(L + ': d and e have no Army', !H.G(d).bf.concat(H.G(e).bf).some(o => /Army/.test(o.def.name)));
  noGap(H, L);
});
row('Fall of Cair Andros: Bolt on d\'s 3/3 (no excess): nothing', (H, a, d, e, L) => {
  H.put(a + ':Fall of Cair Andros'); H.put(d + ':Hill Giant');
  H.cast(a + ':Lightning Bolt', { aim: d + ':Hill Giant' });
  check(L + ': no Army', !H.G(a).bf.some(o => /Army/.test(o.def.name)), H.bf(a));
  noGap(H, L);
});

// -- Kotis, the Fangkeeper: "Whenever Kotis deals combat damage to a player, exile the top X cards of their library, where X is the amount of damage dealt." --
row('Kotis: unblocked hit on d: the top <damage> cards of d\'s library are exiled, e\'s library untouched', (H, a, d, e, L) => {
  H.put(a + ':Kotis, the Fangkeeper');
  const pow = +H.pt(a + ':Kotis, the Fangkeeper').split('/')[0];
  const lib0 = [H.G(d).you.library.length, H.G(e).you.library.length], l0 = life(H, d);
  H.turn(a, { attack: [[a + ':Kotis, the Fangkeeper', d]] });
  check(L + ': d took ' + pow, life(H, d) === l0 - pow, H.life());
  check(L + ': d\'s library lost exactly ' + pow + ' (the damage dealt)', H.G(d).you.library.length === lib0[0] - pow, H.G(d).you.library.length - lib0[0]);
  check(L + ': the exile names ' + pow + ' of d\'s cards', H.log(/^\[\d\]\s+exile /).some(x => (x.match(new RegExp('\\(' + d + '\\)', 'g')) || []).length === pow), H.log(/exile/, 5));
  check(L + ': e\'s library untouched', H.G(e).you.library.length === lib0[1]);
  noGap(H, L);
});
row('Kotis: blocked by a Hill Giant: no combat damage to a player, nothing exiled', (H, a, d, e, L) => {
  H.put(a + ':Kotis, the Fangkeeper'); H.put(d + ':Hill Giant');
  const lib0 = H.G(d).you.library.length;
  H.turn(a, { attack: [[a + ':Kotis, the Fangkeeper', d]] }, { [d]: { blocks: { [d + ':Hill Giant']: a + ':Kotis, the Fangkeeper' } } });
  check(L + ': d\'s library untouched', H.G(d).you.library.length === lib0, H.log(/exile|block/, 5));
  noGap(H, L);
});

row('Kotis: the exiled Ornithopter (mana value 0 <= X) can be cast free; the Hill Giant (4 > X) cannot', (H, a, d, e, L) => {
  H.put(a + ':Kotis, the Fangkeeper'); const pow = +H.pt(a + ':Kotis, the Fangkeeper').split('/')[0];
  const gd = H.G(d), top = [H.find(d + ':Ornithopter'), H.find(d + ':Hill Giant')];
  for (const o of top) { gd.you.library.splice(gd.you.library.indexOf(o), 1); }
  gd.you.library.unshift(...top);
  H.turn(a, { attack: [[a + ':Kotis, the Fangkeeper', d]] });
  check(L + ': power ' + pow + ' < 4 (the Giant is out of reach)', pow < 4, pow);
  check(L + ': a controls d\'s Ornithopter', n(H, a, /Ornithopter/) === 1, H.bf(a));
  check(L + ': no Hill Giant cast', n(H, a, /Hill Giant/) === 0, H.bf(a));
  noGap(H, L);
});

// -- Momentum Breaker: "{2}, Sacrifice this enchantment: You gain life equal to your speed." --
row('Momentum Breaker: speed 1 on entering; with speed 3, the activation gains 3 (a only)', (H, a, d, e, L) => {
  H.put(a + ':Momentum Breaker');
  check(L + ': speed 1', H.G(a).speed === 1, H.G(a).speed);
  H.G(a).speed = 3;
  const l0 = [life(H, a), life(H, d), life(H, e)];
  H.activate(a + ':Momentum Breaker', 0, { pool: ['C', 'C'] });
  check(L + ': a gained 3', life(H, a) === l0[0] + 3, H.life());
  check(L + ': d, e unchanged', life(H, d) === l0[1] && life(H, e) === l0[2], H.life());
  check(L + ': sacrificed', n(H, a, /Momentum Breaker/) === 0);
  noGap(H, L);
});

// -- Varina, Lich Queen: "Whenever you attack with one or more Zombies, draw that many cards, then discard that many cards. You gain that much life." --
function varina(H, a, d, atk) {
  H.put(a + ':Varina, Lich Queen'); H.put(a + ':Walking Corpse'); H.put(a + ':Walking Corpse'); H.put(a + ':Hill Giant');
  const g = H.G(a); let m1 = null, m2 = null;
  const snap = () => ({ lib: g.you.library.length, gy: g.you.graveyard.length, life: g.you.life });
  H.turn(a, { main1: () => { m1 = snap(); }, attack: atk.map(x => [a + ':' + x, d]), main2: () => { m2 = snap(); } });
  return { m1, m2 };
}
row('Varina: attack with two Zombies and a Giant: draw 2, discard 2, gain 2 (a only)', (H, a, d, e, L) => {
  const le = life(H, e);
  const { m1, m2 } = varina(H, a, d, ['Walking Corpse#1', 'Walking Corpse#2', 'Hill Giant']);
  check(L + ': drew 2', m1.lib - m2.lib === 2, [m1, m2]);
  check(L + ': discarded 2', m2.gy - m1.gy === 2, [m1, m2]);
  check(L + ': gained 2', m2.life - m1.life === 2, [m1, m2]);
  check(L + ': e\'s life unchanged', life(H, e) === le);
  noGap(H, L);
});
row('Varina: attack with the Giant only: no trigger', (H, a, d, e, L) => {
  const { m1, m2 } = varina(H, a, d, ['Hill Giant']);
  check(L + ': nothing drawn, discarded or gained', m1.lib === m2.lib && m1.gy === m2.gy && m1.life === m2.life, [m1, m2]);
  noGap(H, L);
});

// -- Dusk Urchins: "When this creature dies, draw a card for each -1/-1 counter on it." --
row('Dusk Urchins: dies with two -1/-1 counters: its controller draws 2 (as it last existed), no one else', (H, a, d, e, L) => {
  H.put(a + ':Dusk Urchins'); const u = H.ref(a + ':Dusk Urchins').o; H.G(a).addCounter(u, '-1/-1', 2); H.settle();
  const h0 = [H.G(a).you.hand.length, H.G(d).you.hand.length, H.G(e).you.hand.length];
  H.cast(d + ':Murder', { aim: a + ':Dusk Urchins' });
  check(L + ': died', n(H, a, /Dusk Urchins/) === 0);
  check(L + ': a drew 2', H.G(a).you.hand.length === h0[0] + 2, H.G(a).you.hand.length - h0[0]);
  check(L + ': e drew nothing', H.G(e).you.hand.length === h0[2]);
  noGap(H, L);
});
row('Dusk Urchins: dies with no counters: draws nothing', (H, a, d, e, L) => {
  H.put(a + ':Dusk Urchins'); const h0 = H.G(a).you.hand.length;
  H.cast(d + ':Murder', { aim: a + ':Dusk Urchins' });
  check(L + ': a drew 0', H.G(a).you.hand.length === h0, H.G(a).you.hand.length - h0);
  noGap(H, L);
});

// -- Fast Forward: "This spell costs {1} less to cast for each opponent you attacked this turn." --
const ffCost = (H, a) => { const g = H.G(a), ob = H.find(a + ':Fast Forward') || H.put(a + ':Fast Forward', 'hand'); return g.spellCost(ob, ob.def.cost || ob.def.manaCost); };
row('Fast Forward: attacked d and e this turn: costs {2} less; attacked nobody: full cost', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Walking Corpse');
  const g = H.G(a); let c0 = null, c2 = null;
  H.turn(a, { main1: () => { c0 = ffCost(H, a); }, attack: [[a + ':Hill Giant', d], [a + ':Walking Corpse', e]], main2: () => { c2 = ffCost(H, a); } });
  check(L + ': before attacking, full cost ({4}{R})', c0 && c0.generic === 4 && c0.pips.join('') === 'R', c0);
  check(L + ': after attacking two opponents, {2}{R}', c2 && c2.generic === 2 && c2.pips.join('') === 'R', c2);
  void g; noGap(H, L);
});

// -- Lock and Load: "Draw a card, then draw a card for each other instant and sorcery spell you've cast this turn." --
row('Lock and Load: after Opt and Sleight of Hand this turn: draws 1 + 2 (itself not counted)', (H, a, d, e, L) => {
  H.cast(a + ':Opt'); H.cast(a + ':Sleight of Hand');
  H.put(a + ':Lock and Load', 'hand'); const h0 = H.G(a).you.hand.length, hd = H.G(d).you.hand.length;
  H.cast(a + ':Lock and Load');
  check(L + ': a drew 3', H.G(a).you.hand.length === h0 - 1 + 3, H.G(a).you.hand.length - h0 + 1);
  check(L + ': d drew nothing', H.G(d).you.hand.length === hd);
  noGap(H, L);
});
row('Lock and Load: first spell this turn: draws 1', (H, a, d, e, L) => {
  H.put(a + ':Lock and Load', 'hand'); const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Lock and Load');
  check(L + ': a drew 1', H.G(a).you.hand.length === h0 - 1 + 1, H.G(a).you.hand.length - h0 + 1);
  noGap(H, L);
});

// -- Atreus, Impulsive Son: "{3}, {T}: Draw a card for each experience counter you have, then discard a card. Atreus deals 2 damage to each opponent." --
row('Atreus: two experience counters: draw 2, discard 1; 2 damage to d and e; d\'s counters do not count', (H, a, d, e, L) => {
  H.put(a + ':Atreus, Impulsive Son'); const g = H.G(a);
  g.you.pcounters = Object.assign({}, g.you.pcounters, { experience: 2 }); H.G(d).you.pcounters = Object.assign({}, H.G(d).you.pcounters, { experience: 5 });
  const h0 = g.you.hand.length, gy0 = g.you.graveyard.length, l0 = [life(H, a), life(H, d), life(H, e)];
  check(L + ': activated', H.activate(a + ':Atreus, Impulsive Son', 0, { pool: ['C', 'C', 'C'] }) === true);
  check(L + ': hand +1 (drew 2, discarded 1)', g.you.hand.length === h0 + 1 && g.you.graveyard.length === gy0 + 1, [g.you.hand.length - h0, g.you.graveyard.length - gy0]);
  check(L + ': d and e took 2, a none', life(H, d) === l0[1] - 2 && life(H, e) === l0[2] - 2 && life(H, a) === l0[0], H.life());
  noGap(H, L);
});

// -- Vault 12: The Necropolis: "I — Each player gets three rad counters. II — Create X 2/2 black Zombie Mutant creature tokens, where X is the total number of rad counters among players." --
row('Vault 12: chapter I gives each player 3 rad; chapter II with rad a 0, d 3, e 2: five Zombie Mutants for a', (H, a, d, e, L) => {
  H.put(a + ':Vault 12: The Necropolis');
  check(L + ': each player has 3 rad', [a, d, e].every(s => (H.G(s).you.pcounters || {}).rad === 3), [a, d, e].map(s => H.G(s).you.pcounters));
  H.G(a).you.pcounters.rad = 0; H.G(e).you.pcounters.rad = 2;
  H.turn(a, {});
  check(L + ': five Zombie Mutant tokens', n(H, a, /Zombie Mutant/) === 5, H.bf(a));
  check(L + ': none for d, e', n(H, d, /Zombie Mutant/) + n(H, e, /Zombie Mutant/) === 0);
  noGap(H, L);
});

// -- Manaform Hellkite: "Whenever you cast a noncreature spell, create an X/X red Dragon Illusion ..., where X is the amount of mana spent to cast that spell." --
row('Manaform Hellkite: Divination (3 mana spent): a 3/3 Dragon Illusion for a; a creature spell: none', (H, a, d, e, L) => {
  H.put(a + ':Manaform Hellkite');
  H.cast(a + ':Divination');
  const tk = H.G(a).bf.find(o => o.isToken && /Dragon Illusion/.test(o.def.name));
  check(L + ': token 3/3', tk && H.pt(a + ':' + tk.def.name) === '3/3', H.bf(a));
  H.cast(a + ':Hill Giant');
  check(L + ': still one token', H.G(a).bf.filter(o => o.isToken).length === 1, H.bf(a));
  check(L + ': none for d, e', !H.G(d).bf.concat(H.G(e).bf).some(o => o.isToken));
  noGap(H, L);
});

// -- Ill-Timed Explosion: "... Then you may discard two cards. When you do, ~ deals X damage to each creature, where X is the greatest mana value among cards discarded this way." --
row('Ill-Timed Explosion: X is the greatest mana value discarded; each creature takes X', (H, a, d, e, L) => {
  const g = H.G(a); g.you.hand.length && g.you.hand.splice(0).forEach(o => g.you.library.push(o));
  H.put(a + ':Shivan Dragon', 'hand'); H.put(a + ':Opt', 'hand');
  H.put(d + ':Walking Corpse'); H.put(e + ':Hill Giant');
  g.pilot.wantsDiscard = () => true;   // (the AI keeps its cards by default)
  const gy0 = g.you.graveyard.length;
  H.cast(a + ':Ill-Timed Explosion');
  const disc = g.you.graveyard.slice(gy0).filter(o => o.def.name !== 'Ill-Timed Explosion');
  const X = disc.length === 2 ? Math.max(...disc.map(o => o.def.mv || 0)) : 0;
  check(L + ': the AI discarded two (Shivan Dragon, mana value 6, among them)', disc.length === 2 && X === 6, disc.map(o => o.def.name));
  check(L + ': d\'s 2/2 lives iff X < 2', (n(H, d, /Walking Corpse/) === 1) === (X < 2), { X, d: H.bf(d) });
  check(L + ': e\'s 3/3 lives iff X < 3', (n(H, e, /Hill Giant/) === 1) === (X < 3), { X, e: H.bf(e) });
  noGap(H, L);
});

// -- Invasion of Tarkir: "When this Siege enters, reveal any number of Dragon cards from your hand. When you do, this Siege deals X plus 2 damage to any other target, where X is the number of cards revealed this way." --
row('Invasion of Tarkir: two Dragons revealed: 4 damage', (H, a, d, e, L) => {
  H.put(a + ':Shivan Dragon', 'hand'); H.put(a + ':Manaform Hellkite', 'hand');
  const l0 = [life(H, d), life(H, e)];
  H.cast(a + ':Invasion of Tarkir', { aim: 'player:' + d });
  const lost = l0[0] - life(H, d) + l0[1] - life(H, e);
  check(L + ': 2 + revealed damage to one opponent (2 to 4)', lost >= 2 && lost <= 4 && (life(H, d) === l0[0] || life(H, e) === l0[1]), H.life());
  check(L + ': the person-free AI revealed both: 4', lost === 4, { lost, log: H.log(/reveal|deals/, 4) });
  noGap(H, L);
});

// -- Garruk, Caller of Beasts +1: "Reveal the top five cards of your library. Put all creature cards revealed this way into your hand and the rest on the bottom." --
row('Garruk +1: two creatures among the top five: exactly those two to hand, three to the bottom', (H, a, d, e, L) => {
  H.put(a + ':Garruk, Caller of Beasts'); const g = H.G(a);
  const top = ['Hill Giant', 'Forest', 'Walking Corpse', 'Opt', 'Island'].map(x => H.find(a + ':' + x));
  for (const o of top) g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(...top);
  const h0 = g.you.hand.length;
  check(L + ': activated', H.activate(a + ':Garruk, Caller of Beasts', 0, { loyalty: true }) === true);
  const hand = g.you.hand.slice(h0).map(o => o.def.name).sort();
  check(L + ': hand gained Hill Giant and Walking Corpse', JSON.stringify(hand) === JSON.stringify(['Hill Giant', 'Walking Corpse']), hand);
  check(L + ': Forest, Opt, Island at the bottom', ['Forest', 'Opt', 'Island'].every(x => g.you.library.slice(-3).some(o => o.def.name === x)), g.you.library.slice(-3).map(o => o.def.name));
  noGap(H, L);
});

// -- Kratos, God of War: "At the beginning of each player's end step, Kratos deals damage to that player equal to the number of creatures that player controls that didn't attack this turn." --
row('Kratos: at d\'s end step d takes 2 (two creatures, no attack); at a\'s, a takes the creatures that did not attack', (H, a, d, e, L) => {
  H.put(a + ':Kratos, God of War'); H.put(d + ':Walking Corpse'); H.put(d + ':Walking Corpse');
  const l0 = [life(H, d), life(H, e)];
  H.turn(d, { attack: [] });
  check(L + ': d took 2', life(H, d) === l0[0] - 2, H.life());
  check(L + ': e untouched', life(H, e) === l0[1]);
  H.put(a + ':Hill Giant'); H.put(a + ':Walking Corpse');
  const la = life(H, a);
  H.turn(a, { attack: [[a + ':Hill Giant', e]] });
  check(L + ': a took 2 (Kratos and the Corpse stayed home)', life(H, a) === la - 2, H.life());
  noGap(H, L);
});

// -- Observed Stasis: "When this Aura enters, remove enchanted creature from combat. Then draw a card for each tapped creature its controller controls." --
row('Observed Stasis on d\'s creature: d has two tapped creatures (e three): a draws 2', (H, a, d, e, L) => {
  H.put(d + ':Walking Corpse'); H.put(d + ':Hill Giant'); H.put(d + ':Walking Corpse');
  H.G(d).bf.filter(o => /Walking Corpse/.test(o.def.name)).forEach(o => { o.tapped = true; }); H.G(d).dirty();
  for (const x of ['Hill Giant', 'Walking Corpse', 'Walking Corpse']) H.put(e + ':' + x); H.G(e).bf.forEach(o => { o.tapped = true; }); H.G(e).dirty();
  H.put(a + ':Observed Stasis', 'hand'); const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Observed Stasis', { aim: d + ':Hill Giant' });
  check(L + ': attached to d\'s Giant', (H.G(a).bf.find(o => o.def.name === 'Observed Stasis') || {}).attachedTo === H.ref(d + ':Hill Giant').o);
  check(L + ': a drew 2', H.G(a).you.hand.length === h0 - 1 + 2, H.G(a).you.hand.length - h0 + 1);
  noGap(H, L);
});

// -- Birth of the Imperium III: "Draw two cards for each opponent who controls fewer creatures than you." --
row('Birth of the Imperium III: a has 5 creatures (with chapter I\'s two tokens), d 1, e 6: one opponent has fewer: draw 2', (H, a, d, e, L) => {
  for (const x of ['Hill Giant', 'Walking Corpse', 'Walking Corpse']) H.put(a + ':' + x);
  H.put(d + ':Hill Giant'); for (const x of ['Hill Giant', 'Hill Giant', 'Hill Giant', 'Walking Corpse', 'Walking Corpse', 'Walking Corpse']) H.put(e + ':' + x);
  H.put(a + ':Birth of the Imperium'); const sg = H.ref(a + ':Birth of the Imperium').o; sg.counters = Object.assign({}, sg.counters, { lore: 2 });
  const g = H.G(a), lib0 = g.you.library.length, hd = H.G(d).you.hand.length;
  H.turn(a, { attack: [] });
  check(L + ': drew 1 (draw step) + 2', lib0 - g.you.library.length === 3, lib0 - g.you.library.length);
  check(L + ': d drew nothing', H.G(d).you.hand.length === hd);
  noGap(H, L);
});

// -- Mister Negative: "When Mister Negative enters, you may exchange life totals with target opponent. If you lost life this way, draw that many cards." --
row('Mister Negative: a at 10, d at 30: exchanged with d (e untouched); a gained, so no draw', (H, a, d, e, L) => {
  H.G(a).you.life = 10; H.G(d).you.life = 30; const le = life(H, e), h0 = H.G(a).you.hand.length;
  H.cast(a + ':Mister Negative', { aim: 'player:' + d });
  check(L + ': a 30, d 10', life(H, a) === 30 && life(H, d) === 10, H.life());
  check(L + ': e unchanged', life(H, e) === le);
  check(L + ': no card drawn', H.G(a).you.hand.length === h0, H.G(a).you.hand.length - h0);
  noGap(H, L);
});
row('Mister Negative: a at 30, d at 26, exchange taken: a lost 4, draws 4', (H, a, d, e, L) => {
  H.G(a).you.life = 30; H.G(d).you.life = 26; const g = H.G(a);
  g.pilot.chooseMay = () => true; g.pilot.mayOptional = () => true;
  H.put(a + ':Mister Negative', 'hand'); const h0 = g.you.hand.length;
  H.cast(a + ':Mister Negative', { aim: 'player:' + d });
  if (life(H, a) === 30) { check(L + ': the exchange was taken', false, g.you.hand.length === h0 - 1, H.log(/exchange|Negative/, 4)); return; }
  check(L + ': a 26, d 30', life(H, a) === 26 && life(H, d) === 30, H.life());
  check(L + ': drew 4', g.you.hand.length === h0 - 1 + 4, g.you.hand.length - h0 + 1);
  noGap(H, L);
});

// -- Elixir: "{5}, {T}, Exile this artifact: Shuffle all nonland cards from your graveyard into your library. You gain life equal to the number of cards shuffled into your library this way." --
row('Elixir: three nonland cards and a Forest in the graveyard: three shuffled in, gain 3', (H, a, d, e, L) => {
  for (const x of ['Opt', 'Hill Giant', 'Divination', 'Forest']) H.put(a + ':' + x, 'graveyard');
  H.put(a + ':Elixir'); const el = H.ref(a + ':Elixir').o; el.tapped = false; H.G(a).dirty();
  const l0 = [life(H, a), life(H, d)], lib0 = H.G(a).you.library.length;
  check(L + ': activated', H.activate(a + ':Elixir', 0, { pool: ['C', 'C', 'C', 'C', 'C'] }) === true);
  check(L + ': graveyard holds only the Forest', JSON.stringify(H.z(a, 'graveyard')) === '["Forest"]', H.z(a, 'graveyard'));
  check(L + ': library +3', H.G(a).you.library.length === lib0 + 3);
  check(L + ': a gained 3, d nothing', life(H, a) === l0[0] + 3 && life(H, d) === l0[1], H.life());
  noGap(H, L);
});

// -- Huskburster Swarm: "This spell costs {1} less to cast for each creature card you own in exile and in your graveyard." --
row('Huskburster Swarm: a Giant in the graveyard and a Corpse exiled: {2} less; d\'s cards and a land do not count', (H, a, d, e, L) => {
  const g = H.G(a), ob = H.put(a + ':Huskburster Swarm', 'hand'), c0 = g.spellCost(ob, ob.def.cost || ob.def.manaCost);
  H.put(a + ':Hill Giant', 'graveyard'); H.put(a + ':Walking Corpse', 'exile'); H.put(a + ':Forest', 'graveyard');
  H.put(d + ':Hill Giant', 'graveyard'); H.put(d + ':Walking Corpse', 'exile');
  const c2 = g.spellCost(ob, ob.def.cost || ob.def.manaCost);
  check(L + ': two less generic', c2.generic === c0.generic - 2, [c0, c2]);
  noGap(H, L);
});

// -- Slime Against Humanity: "Create a 0/0 green Ooze ... Put X +1/+1 counters on it, where X is two plus the total number of cards you own in exile and in your graveyard that are Oozes or are named Slime Against Humanity." --
row('Slime Against Humanity: an Acidic Slime in a\'s graveyard (d\'s not counted): the Ooze gets 3 counters', (H, a, d, e, L) => {
  H.put(a + ':Acidic Slime', 'graveyard'); H.put(a + ':Hill Giant', 'graveyard'); H.put(d + ':Acidic Slime', 'graveyard');
  H.cast(a + ':Slime Against Humanity');
  const tk = H.G(a).bf.find(o => o.isToken);
  check(L + ': Ooze token with 3 counters', tk && (tk.counters || {})['+1/+1'] === 3, tk && tk.counters);
  check(L + ': none for d, e', !H.G(d).bf.concat(H.G(e).bf).some(o => o.isToken));
  noGap(H, L);
});

console.log(`sim-part-t212: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
