#!/usr/bin/env node
'use strict';
// Part test T223 (top-10000 conditions and if-branches, continuing T211), each a general rule:
//  - read/trigger_cast_spell.js adj.mvSrcCtr: "a spell with mana value equal to the number of charge counters on this artifact"
//    (Chalice of the Void): the source's counters as the spell is cast.
//  - read/trigger_cast_spell.js adj.nameInGy: "a creature or planeswalker spell with the same name as a card in their graveyard"
//    (Dragonlord Kolaghan): the caster's graveyard.
//  - read/trigger_cast_spell.js copyAny: "casts a spell other than the first spell they cast each turn or copies a spell" (Curse of
//    Shaken Faith): the cast half counts spells, any copy hears it (707.10).
//  - read/trigger_cast_spell.js adj.mvGtPctr: "an instant or sorcery spell with mana value greater than the number of experience
//    counters you have" (Mizzix of the Izmagnus); read/amount.js core: the cost reduction's "{1} for each experience counter you have".
//  - read/trigger_cast_spell.js: "a spell during your turn other than your first spell that turn" (Geralf, the Fleshwright);
//    read/amount.js + filter.js turn tally 'entered': "for each other Zombie that entered the battlefield under your control this turn".
//  - read/trigger_cast_spell.js condRestated: "first spell you cast with {X} in its mana cost each turn" restates Zimone's head.
//  - read/branch.js first_tap: "if it's the first time that creature has become tapped this turn" (Captain America, Living Legend):
//    Game#tappedNow counts each permanent's taps this turn. Also read/branch.js "if you drew two or more cards this turn", "if you
//    sacrificed three or more Clues this turn" (turnLog 'sac').
//  - cards.js isVehicle: a Vehicle with no crew keyword is a creature only by its own words (Weatherlight Compleated's four phyresis
//    counters, Phantom Train's activation): before, Game#isCreature asked only "crewed this turn" and it could never be one, and the
//    load audit called it "never crewed".
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t223-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x2' : n));   // two of a name: one in the graveyard, one cast
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const life = (H, s) => H.G(s).you.life;

// -- Chalice of the Void: "This artifact enters with X charge counters on it. Whenever a player casts a spell with mana value equal
//    to the number of charge counters on this artifact, counter that spell." --
row('Chalice of the Void (X=1): an opponent\'s mana value 1 spell is countered, a mana value 2 spell resolves', (H, a, d, e, L) => {
  H.cast(a + ':Chalice of the Void', { x: 1 });
  check(L + ': one charge counter', H.ctr(a + ':Chalice of the Void', 'charge') === 1, H.ctr(a + ':Chalice of the Void', 'charge'));
  H.cast(d + ':Llanowar Elves');
  check(L + ': Llanowar Elves countered', H.z(d, 'graveyard').includes('Llanowar Elves') && !H.bf(d).includes('Llanowar Elves'), [H.bf(d), H.z(d, 'graveyard')]);
  H.cast(e + ':Grizzly Bears', { from: 'library' });
  check(L + ': Grizzly Bears (mana value 2) resolves', H.bf(e).includes('Grizzly Bears'), H.bf(e));
  H.cast(a + ':Llanowar Elves');
  check(L + ': its own controller\'s mana value 1 spell is countered too', H.z(a, 'graveyard').includes('Llanowar Elves'), H.z(a, 'graveyard'));
  noGap(H, L);
});
row('Chalice of the Void (X=4): a mana value 1 spell resolves, a mana value 4 spell is countered', (H, a, d, e, L) => {
  H.cast(a + ':Chalice of the Void', { x: 4 });
  H.cast(d + ':Llanowar Elves');
  check(L + ': Llanowar Elves resolves', H.bf(d).includes('Llanowar Elves'), H.bf(d));
  H.cast(d + ':Hill Giant');
  check(L + ': Hill Giant countered', !H.bf(d).includes('Hill Giant') && H.z(d, 'graveyard').includes('Hill Giant'), [H.bf(d), H.z(d, 'graveyard')]);
  noGap(H, L);
});

// -- Dragonlord Kolaghan: "Whenever an opponent casts a creature or planeswalker spell with the same name as a card in their
//    graveyard, that player loses 10 life." --
row('Dragonlord Kolaghan: an opponent casting Hill Giant with a Hill Giant in their graveyard loses 10, others not', (H, a, d, e, L) => {
  H.put(a + ':Dragonlord Kolaghan');
  const g = H.G(d); g.move(H.find(d + ':Hill Giant', ['library']), 'graveyard'); g.move(H.find(d + ':Hill Giant', ['library']), 'hand');
  const l0 = { a: life(H, a), d: life(H, d), e: life(H, e) };
  H.cast(d + ':Hill Giant');
  check(L + ': d (Hill Giant in graveyard) loses 10', life(H, d) === l0.d - 10, H.life());
  H.cast(e + ':Hill Giant');
  check(L + ': e (no Hill Giant in graveyard) loses nothing', life(H, e) === l0.e, H.life());
  H.cast(d + ':Llanowar Elves');
  check(L + ': d casting a creature not in its graveyard loses nothing more', life(H, d) === l0.d - 10, H.life());
  check(L + ': controller untouched', life(H, a) === l0.a, H.life());
  noGap(H, L);
});
row('Dragonlord Kolaghan: its controller casting a creature named as one in their own graveyard loses nothing', (H, a, d, e, L) => {
  H.put(a + ':Dragonlord Kolaghan');
  H.G(a).move(H.find(a + ':Hill Giant', ['library']), 'graveyard'); H.G(a).move(H.find(a + ':Hill Giant', ['library']), 'hand'); const l0 = life(H, a);
  H.cast(a + ':Hill Giant');
  check(L + ': no life lost', life(H, a) === l0, H.life());
  noGap(H, L);
});

// -- Curse of Shaken Faith: "Enchant player. Whenever enchanted player casts a spell other than the first spell they cast each turn
//    or copies a spell, this Aura deals 2 damage to them." --
row('Curse of Shaken Faith: the enchanted player\'s second spell and a copy deal 2 each; the first spell and other players nothing', (H, a, d, e, L) => {
  H.cast(a + ':Curse of Shaken Faith', { aim: 'player:' + d });
  const c = H.ref(a + ':Curse of Shaken Faith').o;
  check(L + ': curse enchants d', !!c && c.enchantsPlayer === H.G(d), c && c.enchantsPlayer && c.enchantsPlayer.name);
  for (const x of [H.G(d), H.G(e)]) x.you.spellsThisTurn = 0;
  const l0 = { d: life(H, d), e: life(H, e) };
  H.cast(d + ':Llanowar Elves');
  check(L + ': first spell: no damage', life(H, d) === l0.d, H.life());
  H.cast(d + ':Hill Giant');
  check(L + ': second spell: 2 damage', life(H, d) === l0.d - 2, H.life());
  H.cast(e + ':Llanowar Elves'); H.cast(e + ':Hill Giant');
  check(L + ': e (not enchanted) takes nothing', life(H, e) === l0.e, H.life());
  noGap(H, L);
});
row('Curse of Shaken Faith: a copy made by the enchanted player deals 2 even when its spell was the first (Twincast on e\'s Lightning Bolt)', (H, a, d, e, L) => {
  H.cast(a + ':Curse of Shaken Faith', { aim: 'player:' + d });
  for (const x of [H.G(d), H.G(e)]) x.you.spellsThisTurn = 0; const l0 = life(H, d);
  H.respondWith(d, 'Twincast', {}); H.cast(e + ':Lightning Bolt', { aim: 'player:' + a, hold: true }); H.settle();
  check(L + ': Twincast was cast', H.z(d, 'graveyard').includes('Twincast'), [H.z(d, 'graveyard'), H.asked.slice(-3)]);
  check(L + ': first spell nothing, its copy 2', life(H, d) === l0 - 2, [H.life(), H.log(/Curse|Twincast|copy/i, 8)]);
  noGap(H, L);
});

// -- Mizzix of the Izmagnus: "Whenever you cast an instant or sorcery spell with mana value greater than the number of experience
//    counters you have, you get an experience counter. Instant and sorcery spells you cast cost {1} less to cast for each experience
//    counter you have." --
row('Mizzix: Opt (mv 1) gives the first experience counter, a second Opt none; Divination then costs {1}{U} and gives the second', (H, a, d, e, L) => {
  H.put(a + ':Mizzix of the Izmagnus'); const xp = () => (H.G(a).you.pcounters && H.G(a).you.pcounters.experience) || 0;
  H.cast(a + ':Opt'); check(L + ': 1 experience', xp() === 1, xp());
  H.G(a).move(H.find(a + ':Opt', ['graveyard']), 'hand'); H.cast(a + ':Opt'); check(L + ': mv 1 not greater than 1: still 1', xp() === 1, xp());
  check(L + ': Divination castable for {1}{U}', !!H.cast(a + ':Divination', { pool: ['U', 'U'] }), H.z(a, 'hand'));
  check(L + ': 2 experience', xp() === 2, xp());
  H.cast(d + ':Divination'); check(L + ': an opponent\'s spell gives none', xp() === 2 && !(H.G(d).you.pcounters && H.G(d).you.pcounters.experience), xp());
  noGap(H, L);
});
row('Mizzix: a creature spell gives no experience', (H, a, d, e, L) => {
  H.put(a + ':Mizzix of the Izmagnus'); H.cast(a + ':Hill Giant');
  check(L + ': none', !((H.G(a).you.pcounters || {}).experience), H.G(a).you.pcounters);
  noGap(H, L);
});

// -- Geralf, the Fleshwright: "Whenever you cast a spell during your turn other than your first spell that turn, create a 2/2 blue
//    and black Zombie Rogue creature token. Whenever a Zombie you control enters, put a +1/+1 counter on it for each other Zombie
//    that entered the battlefield under your control this turn." --
row('Geralf: the first spell makes nothing, the second and third each a Zombie Rogue; the second token gets one counter', (H, a, d, e, L) => {
  H.put(a + ':Geralf, the Fleshwright'); H.G(a).you.spellsThisTurn = 0; H.G(a).turnLog('entered').length = 0;
  const z = () => H.G(a).bf.filter(o => o.def.name === 'Zombie Rogue');
  H.cast(a + ':Opt'); check(L + ': first spell: no token', z().length === 0, H.bf(a));
  H.cast(a + ':Llanowar Elves'); check(L + ': second spell: a token', z().length === 1, H.bf(a));
  check(L + ': first token no counter', !(z()[0].counters || {})['+1/+1'], z()[0] && z()[0].counters);
  H.cast(a + ':Hill Giant'); check(L + ': third spell: another token', z().length === 2, H.bf(a));
  check(L + ': second token one counter (one other Zombie entered)', (z()[1].counters || {})['+1/+1'] === 1, z().map(o => o.counters));
  noGap(H, L);
});
row('Geralf: spells cast during another player\'s turn make nothing', (H, a, d, e, L) => {
  H.put(a + ':Geralf, the Fleshwright'); H.G(a).you.spellsThisTurn = 0; H.t.active = H.G(d);
  H.cast(a + ':Opt', { keepTurn: true }); H.cast(a + ':Llanowar Elves', { keepTurn: true });
  check(L + ': no token', !H.bf(a).includes('Zombie Rogue'), H.bf(a));
  noGap(H, L);
});

// -- Zimone, Infinite Analyst: "Whenever you cast your first spell with {X} in its mana cost each turn, put two +1/+1 counters on
//    Zimone." --
row('Zimone: the first {X} spell each turn gives two counters, the second none, a non-X spell none', (H, a, d, e, L) => {
  H.put(a + ':Zimone, Infinite Analyst'); H.G(a).you.spellsThisTurn = 0;
  H.cast(a + ':Opt'); check(L + ': non-X spell: none', H.ctr(a + ':Zimone, Infinite Analyst') === 0, H.ctr(a + ':Zimone, Infinite Analyst'));
  H.cast(a + ':Blaze', { x: 1, aim: 'player:' + d }); check(L + ': first X spell: two', H.ctr(a + ':Zimone, Infinite Analyst') === 2, H.ctr(a + ':Zimone, Infinite Analyst'));
  H.cast(a + ':Chalice of the Void', { x: 0 }); check(L + ': second X spell: none more', H.ctr(a + ':Zimone, Infinite Analyst') === 2, H.ctr(a + ':Zimone, Infinite Analyst'));
});

// -- Captain America, Living Legend: "Whenever a creature you control becomes tapped during your turn, if it's the first time that
//    creature has become tapped this turn, untap it." --
row('Captain America: an attacker tapped the first time on your turn untaps; tapped again it stays tapped', (H, a, d, e, L) => {
  H.put(a + ':Captain America, Living Legend'); H.put(a + ':Hill Giant');
  H.turn(a, { attack: [[a + ':Hill Giant', d]] });
  const hg = H.ref(a + ':Hill Giant').o;
  check(L + ': Hill Giant attacked', H.log(/Hill Giant/, 40).some(x => /attack|damage/.test(x)), H.log(/Hill Giant/, 10));
  check(L + ': untapped after its first tap', hg && !hg.tapped, H.bf(a));
  const g = H.G(a); H.t.active = g; hg.tapped = true; g.tappedNow(hg); H.settle();
  check(L + ': second tap this turn stays', hg.tapped, H.bf(a));
  noGap(H, L);
});
row('Captain America: a creature of yours tapped during another player\'s turn stays tapped', (H, a, d, e, L) => {
  H.put(a + ':Captain America, Living Legend'); const hg = H.put(a + ':Hill Giant');
  const g = H.G(a); H.t.active = H.G(d); hg.tapped = true; g.tappedNow(hg); H.settle();
  check(L + ': stays tapped', hg.tapped, H.bf(a));
  noGap(H, L);
});

// -- Weatherlight Compleated: "As long as it has four or more phyresis counters on it, it's a Phyrexian creature in addition to its
//    other types. Whenever a creature you control dies, put a phyresis counter on it. Then draw a card if it has seven or more
//    phyresis counters on it. If it doesn't, scry 1." --
row('Weatherlight Compleated: a creature of yours dying adds a counter; at four it is a 5/5 Phyrexian creature; at seven it draws', (H, a, d, e, L) => {
  const w = H.put(a + ':Weatherlight Compleated'); const g = H.G(a);
  check(L + ': not a creature with no counters', !g.isCreature(w));
  const die = nm => { const o = H.put(a + ':' + nm); g.move(o, 'graveyard'); H.settle(); };
  die('Hill Giant');
  check(L + ': one phyresis counter', H.ctr(a + ':Weatherlight Compleated', 'phyresis') === 1, w.counters);
  w.counters.phyresis = 4; g.dirty && g.dirty();
  check(L + ': a creature at four', g.isCreature(w) && H.pt(a + ':Weatherlight Compleated') === '5/5', H.pt(a + ':Weatherlight Compleated'));
  check(L + ': Phyrexian', require('../engine2/sim/filter').hasSub(g, w, 'phyrexian'));
  const h0 = H.z(a, 'hand').length; die('Llanowar Elves');
  check(L + ': five counters, no draw (scry instead)', w.counters.phyresis === 5 && H.z(a, 'hand').length === h0, [w.counters, H.z(a, 'hand').length - h0]);
  w.counters.phyresis = 6; die('Captain America, Living Legend');
  check(L + ': seventh counter draws a card', w.counters.phyresis === 7 && H.z(a, 'hand').length === h0 + 1, [w.counters, H.z(a, 'hand').length - h0]);
  check(L + ': an opponent\'s creature dying adds none', (H.G(d).move(H.put(d + ':Hill Giant'), 'graveyard'), H.settle(), w.counters.phyresis === 7), w.counters);
  noGap(H, L);
});
row('Phantom Train: sacrificing another artifact or creature gives a counter and makes it a creature until end of turn', (H, a, d, e, L) => {
  const t = H.put(a + ':Phantom Train'); const g = H.G(a); H.put(a + ':Hill Giant'); H.t.active = g;   // (its own turn: "until end of turn")
  check(L + ': not a creature', !g.isCreature(t));
  check(L + ': activated', H.activate(a + ':Phantom Train', 0) === true);
  check(L + ': Hill Giant sacrificed', H.z(a, 'graveyard').includes('Hill Giant'), H.z(a, 'graveyard'));
  check(L + ': a 5/5 creature', g.isCreature(t) && H.pt(a + ':Phantom Train') === '5/5', H.pt(a + ':Phantom Train'));
  noGap(H, L);
});

console.log(`sim-part-t223: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
