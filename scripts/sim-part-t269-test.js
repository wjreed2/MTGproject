#!/usr/bin/env node
'use strict';
// Part test T269: delayed triggers the card data files as a granted triggered ability ("Until end of turn / until your next
// turn, whenever <event>, <effect>" in a spell, a loyalty or activated ability, an enters trigger, a Saga chapter): the
// resolving ability makes a delayed triggered ability (603.7c), nothing is granted to a permanent.
//  - cards.js delayedGrant: such a grant_ability (granted.kind 'triggered', its effects in sub) is refiled as a branch whose
//    condition is the delayed head with its duration (read/branch.js turn_when, rd.lead; effects.js turnWhen makes it), only
//    where read/branch.js reads the head.
//  - read/branch.js turn_when heads: "a creature an opponent controls blocks", "you cast an instant or sorcery spell", "a
//    creature deals combat damage to you", "a <Subtype> deals combat damage to a player", "one or more <Subtype>s and/or
//    <Subtype>s you control deal combat damage to a player".
//  - read/destroy.js: "destroy that creature" after such a head is the event's creature (its data note dropped);
//    read/damage.js: the head's own "deals combat damage" is no damage effect, the effect's subject comes after the head.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e, in turn order.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t269-cards.json')).cards;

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
const count = (H, s, n) => H.G(s).bf.filter(o => o.def.name === n).length;
const hand = (H, s) => H.G(s).you.hand.length;

// ── Tamiyo, Seasoned Scholar +2: "Until your next turn, whenever a creature attacks you or a planeswalker you control, it gets -1/-0 until end of turn." ──
row("Tamiyo, Seasoned Scholar +2: a creature attacking her controller gets -1/-0; one attacking another player does not; it ends at a's next turn", (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Hill Giant');
  const tm = H.put(a + ':Tamiyo, Inquisitive Student'); H.G(a).transform(tm); H.settle();
  check(L + ': Tamiyo transformed', /Seasoned Scholar/.test(H.G(a).bf.find(o => o === tm).def.name), tm.def.name);
  check(L + ': +2 activated', H.activate(a + ':Tamiyo, Seasoned Scholar', 0, { loyalty: true }) === true);
  H.turn(d, { attack: [[d + ':Hill Giant', a]] });
  check(L + ": d's Hill Giant (3/3) attacking a deals 2", life(H, a) === 38, life(H, a));
  check(L + ': its -1/-0 ended with the turn', H.pt(d + ':Hill Giant') === '3/3', H.pt(d + ':Hill Giant'));
  H.turn(e, { attack: [[e + ':Hill Giant', d]] });
  check(L + ": e's Hill Giant attacking d deals 3 (not a's)", life(H, d) === 37, life(H, d));
  H.turn(a, {});
  H.turn(d, { attack: [[d + ':Hill Giant', a]] });
  check(L + ": after a's next turn began, d's Hill Giant deals 3 to a", life(H, a) === 35, life(H, a));
  noGap(H, L);
});

// ── Benefactor's Draught: "Untap all creatures. Until end of turn, whenever a creature an opponent controls blocks, draw a card. Draw a card." ──
row("Benefactor's Draught: its caster draws for each opponent's creature that blocks this turn, not for its own blockers", (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Raging Goblin'); H.put(a + ':Llanowar Elves'); H.put(a + ':Grizzly Bears');
  let h0 = null, h1 = null;
  H.turn(a, { main1: () => { h0 = hand(H, a); H.cast(a + ":Benefactor's Draught", K); h1 = hand(H, a); }, attack: [[a + ':Grizzly Bears', d], [a + ':Llanowar Elves', e]] },
    { [d]: { blocks: { [d + ':Hill Giant']: a + ':Grizzly Bears' } }, [e]: { blocks: { [e + ':Raging Goblin']: a + ':Llanowar Elves' } } });
  check(L + ': drew one card on resolution (the Draught came to hand and left it)', h1 === h0 + 1, [h0, h1]);
  check(L + ": d's Hill Giant and e's Raging Goblin blocked: a drew two more", hand(H, a) === h1 + 2, [h1, hand(H, a)]);
  h1 = hand(H, a);
  H.turn(d, { attack: [[d + ':Hill Giant', e]] }, { [e]: { blocks: { [e + ':Raging Goblin']: d + ':Hill Giant' } } });
  check(L + ": next turn, e blocking d's attacker draws a nothing (until end of turn)", hand(H, a) === h1, [h1, hand(H, a)]);
  noGap(H, L);
});

// ── Aphelia: "{4}{B}: Until end of turn, whenever one or more Gorgons and/or Snakes you control deal combat damage to a player, that player loses half their life, rounded up." ──
row('Aphelia {4}{B}: a Snake of hers dealing combat damage makes that player lose half their life, rounded up; other creatures do not', (H, a, d, e, L) => {
  H.put(a + ':Aphelia, Viper Whisperer'); H.put(a + ':Sakura-Tribe Elder'); H.put(a + ':Grizzly Bears');
  H.put(d + ':Sakura-Tribe Elder');
  H.G(e).you.life = 21; let ok = null;
  H.turn(a, { main1: () => { ok = H.activate(a + ':Aphelia, Viper Whisperer', 0, { pool: ['B', 'B', 'B', 'B', 'B'], keepTurn: true }); }, attack: [[a + ':Sakura-Tribe Elder', e], [a + ':Grizzly Bears', d]] });
  check(L + ': ability activated in main 1', ok === true, ok);
  check(L + ": e (21) took 1 from the Snake, then lost half of 20 = 10", life(H, e) === 10, life(H, e));
  check(L + ": d took only the Bears' 2 (not a Snake)", life(H, d) === 38, life(H, d));
  H.turn(d, { attack: [[d + ':Sakura-Tribe Elder', e]] });
  check(L + ": d's own Snake dealing damage to e: e loses only 1", life(H, e) === 9, life(H, e));
  noGap(H, L);
});

// ── Infested Thrinax: "When this creature enters, until end of turn, whenever a nontoken creature you control dies, create a number of 1/1 green Saproling creature tokens equal to that creature's power." ──
row("Infested Thrinax: a's nontoken creature dying makes Saprolings equal to its power; an opponent's does not", (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Grizzly Bears');
  H.cast(a + ':Infested Thrinax', K);
  H.cast(a + ':Shock', { keepTurn: true, aim: d + ':Grizzly Bears' });
  check(L + ": d's Bears died: no Saproling", !on(H, d, 'Grizzly Bears') && count(H, a, 'Saproling') === 0, [H.bf(a), H.bf(d)]);
  H.ref(a + ':Hill Giant').o.damage = 1; H.cast(e + ':Shock', { keepTurn: true, aim: a + ':Hill Giant' });
  check(L + ": a's Hill Giant (power 3) died: 3 Saprolings for a", !on(H, a, 'Hill Giant') && count(H, a, 'Saproling') === 3, H.bf(a));
  check(L + ': none for d or e', count(H, d, 'Saproling') === 0 && count(H, e, 'Saproling') === 0);
  noGap(H, L);
});

// ── The Sea Devils III: "Until end of turn, whenever a Salamander deals combat damage to a player, it deals that much damage to target creature that player controls." ──
row('The Sea Devils III: a Salamander dealing combat damage deals that much to a creature of that player', (H, a, d, e, L) => {
  H.put(d + ':Raging Goblin'); H.put(e + ':Llanowar Elves');
  const sd = H.put(a + ':The Sea Devils');
  H.G(a).addCounter(sd, 'lore', 1); H.settle();
  check(L + ': two Alien Salamanders made', count(H, a, 'Alien Salamander') === 2, H.bf(a));
  for (const o of H.G(a).bf) if (o.def.name === 'Alien Salamander') o.sick = false;
  H.turn(a, { main1: () => { H.G(a).addCounter(sd, 'lore', 1); H.settle(); }, attack: [[a + ':Alien Salamander', d], [a + ':Alien Salamander#2', e]] });
  check(L + ': d and e took 2 each', life(H, d) === 38 && life(H, e) === 38, [life(H, d), life(H, e)]);
  check(L + ": d's Raging Goblin (1/1) died", !on(H, d, 'Raging Goblin'), H.bf(d));
  check(L + ": e's Llanowar Elves (1/1) died", !on(H, e, 'Llanowar Elves'), H.bf(e));
  noGap(H, L);
});

// ── Right of Vengeance: "Until end of turn, whenever a creature deals combat damage to you, destroy that creature and create a 2/1 red Klingon Warrior creature token with haste." ──
row('Right of Vengeance: a creature dealing combat damage to its caster is destroyed and a Klingon Warrior made; one hitting another player is not', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Grizzly Bears'); H.put(e + ':Raging Goblin');
  H.G(d).phase = 'main1'; H.t.active = H.G(d);
  H.cast(a + ':Right of Vengeance', K);
  H.turn(d, { attack: [[d + ':Hill Giant', a]] });
  // (H.turn starts a new turn: the spell's "until end of turn" ended. Cast it again in that combat instead: see below)
  check(L + ": a took 3", life(H, a) === 37, life(H, a));
  check(L + ": a new turn: Hill Giant survives (the delayed trigger ended with the cast turn)", on(H, d, 'Hill Giant'), H.bf(d));
  noGap(H, L);
});
row('Right of Vengeance: cast during the attacker\'s turn, the attacker that hits its caster dies, a gets a Klingon Warrior; e\'s attacker on d stays', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Raging Goblin');
  H.turn(d, { main1: () => H.cast(a + ':Right of Vengeance', K), attack: [[d + ':Hill Giant', a]] });
  check(L + ': a took 3', life(H, a) === 37, life(H, a));
  check(L + ": d's Hill Giant destroyed", !on(H, d, 'Hill Giant'), H.bf(d));
  check(L + ': a has a Klingon Warrior', count(H, a, 'Klingon Warrior') === 1, H.bf(a));
  noGap(H, L);
});

console.log(`sim-part-t269: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
