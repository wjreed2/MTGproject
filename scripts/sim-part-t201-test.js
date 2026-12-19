#!/usr/bin/env node
'use strict';
// Part test T201 (ranks 5001-10000 after T198), each a general rule:
//  - read/amount.js 'moreThanYou': "the number of opponents / players who control [at least two] more lands / creatures than
//    you" (Priest of the Blessed Graf, Heidegger, Oreskos Explorer, Surveyor's Scope). SILENT FAULT: Priest and Heidegger were
//    counted verified and counted the words as permanents (2 where the rules give 1 / 0).
//  - filter.js: "toughness greater than its power" and "toughness X or less, where X is the number of <Sub>s you control" the
//    data keeps without "with" (Doran, Besieged by Time; Go-Shintai of Hidden Cruelty); "spells you cast but don't own" (Gonti,
//    Canny Acquisitor: a card of another player's cast from exile).
//  - read/gain_control.js: a spree mode's own cost line ("+ {2} — Exchange control of two target creatures", Shifting Grift);
//    "exchange control of two target <kind>" with no other words: pilot.chooseExchangeTwo (human twin asks for both targets).
//  - read/search_library.js: "Target player shuffles." (Lantern of Insight: the player chosen on the stack); a pick's "Put the
//    rest on the bottom …" glued to it by the data (Adventurous Impulse).
//  - read/restriction.js 'entered': The Wandering Emperor's loyalty abilities at instant speed the turn she entered
//    (Game#instantLoyalty, live/legal.js); read/activated.js othersCuts other: equip cuts of OTHER Equipment (Bladehold War-Whip).
//  - read/amount.js 'beingAttacked': "the number of players being attacked" (Pack Attack: was null; Commander Liara Portyr), and a
//    turn cut's "{X} …, where X is …" fixes X for the rest of the ability (107.3: Liara's "Exile the top X cards").
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t201-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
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
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const lands = (H, s, names) => { for (const x of names) H.put(s + ':' + x); };

// -- Priest of the Blessed Graf: "create X 1/1 Spirits with flying, where X is the number of opponents who control more lands than you" --
row('Priest of the Blessed Graf: d has 3 lands, e none, a one: one Spirit', (H, a, d, e, L) => {
  H.put(a + ':Priest of the Blessed Graf'); lands(H, d, ['Plains', 'Island', 'Swamp']); H.put(a + ':Forest');
  H.turn(a, {});
  check(L + ': one Spirit token', n(H, a, /Spirit/) === 1, H.bf(a));
  check(L + ': none for d or e', n(H, d, /Spirit/) === 0 && n(H, e, /Spirit/) === 0);
  noGap(H, L);
});
row('Priest of the Blessed Graf: d and e both have more lands: two Spirits; equal lands count none', (H, a, d, e, L) => {
  H.put(a + ':Priest of the Blessed Graf'); lands(H, d, ['Plains', 'Island']); lands(H, e, ['Swamp', 'Mountain']); H.put(a + ':Forest');
  H.turn(a, {});
  check(L + ': two Spirit tokens', n(H, a, /Spirit/) === 2, H.bf(a));
  H.put(a + ':Plains');
  H.turn(a, {});
  check(L + ': still two (2 lands each: not more)', n(H, a, /Spirit/) === 2, H.bf(a));
  noGap(H, L);
});
// -- Heidegger: "create a number of 1/1 Soldiers equal to the number of opponents who control more creatures than you" --
row('Heidegger: d has 2 creatures, e 1, a 1 (Heidegger): one Soldier', (H, a, d, e, L) => {
  H.put(a + ':Heidegger, Shinra Executive'); H.put(d + ':Hill Giant'); H.put(d + ':Gray Ogre'); H.put(e + ':Llanowar Elves');
  H.turn(a, {});
  check(L + ': one Soldier token', n(H, a, /Soldier/) === 1, H.bf(a));
  noGap(H, L);
});
// -- Oreskos Explorer: "search for up to X Plains cards, where X is the number of players who control more lands than you" --
row('Oreskos Explorer: d has 2 lands, e 1, a 1: one Plains to hand', (H, a, d, e, L) => {
  lands(H, d, ['Plains', 'Island']); H.put(e + ':Plains'); H.put(a + ':Forest');
  H.cast(a + ':Oreskos Explorer', {});
  check(L + ': one Plains in hand', H.z(a, 'hand').filter(x => x === 'Plains').length === 1, H.z(a, 'hand'));
  noGap(H, L);
});
row('Oreskos Explorer: nobody has more lands: no Plains', (H, a, d, e, L) => {
  H.put(d + ':Island'); H.put(a + ':Forest');
  H.cast(a + ':Oreskos Explorer', {});
  check(L + ': no Plains in hand', H.z(a, 'hand').filter(x => x === 'Plains').length === 0, H.z(a, 'hand'));
  noGap(H, L);
});
// -- Surveyor's Scope: "up to X basic land cards, where X is the number of players who control at least two more lands than you" --
row("Surveyor's Scope: d has 3 lands, e 2, a none: both count, two basics onto the battlefield", (H, a, d, e, L) => {
  lands(H, d, ['Plains', 'Island', 'Swamp']); lands(H, e, ['Plains', 'Island']); H.put(a + ":Surveyor's Scope");
  check(L + ': activated', H.activate(a + ":Surveyor's Scope") === true);
  check(L + ': two lands for a', H.G(a).bf.filter(o => o.def.types.has('land')).length === 2, H.bf(a));
  check(L + ': Scope exiled', H.z(a, 'exile').includes("Surveyor's Scope"));
  noGap(H, L);
});
row("Surveyor's Scope: e has only one more land: one basic", (H, a, d, e, L) => {
  lands(H, d, ['Plains', 'Island', 'Swamp']); H.put(e + ':Plains'); H.put(a + ":Surveyor's Scope");
  H.activate(a + ":Surveyor's Scope");
  check(L + ': one land for a', H.G(a).bf.filter(o => o.def.types.has('land')).length === 1, H.bf(a));
  noGap(H, L);
});
// -- Doran, Besieged by Time: "Each creature spell you cast with toughness greater than its power costs {1} less to cast." --
row('Doran: a 0/8 Wall costs {R}{R}; Hill Giant (3/3) is not cheaper; e without Doran pays full', (H, a, d, e, L) => {
  H.put(a + ':Doran, Besieged by Time');
  check(L + ': Wall of Stone cast for RR', !!H.cast(a + ':Wall of Stone', { pool: ['R', 'R'] }) && H.bf(a).includes('Wall of Stone'), H.bf(a));
  check(L + ': Hill Giant not castable for RRR', H.cast(a + ':Hill Giant', { pool: ['R', 'R', 'R'] }) === null);
  check(L + ": e's Wall of Stone not castable for RR", H.cast(e + ':Wall of Stone', { pool: ['R', 'R'] }) === null);
  noGap(H, L);
});
// -- Gonti, Canny Acquisitor: "Spells you cast but don't own cost {1} less to cast." --
row("Gonti: d's Gray Ogre exiled by Gonti's trigger is cast for two mana; a's own cards are not cheaper", (H, a, d, e, L) => {
  H.put(a + ':Gonti, Canny Acquisitor'); H.put(a + ':Hill Giant');
  const lib = H.G(d).you.library, og = lib.find(x => x.def.name === 'Gray Ogre'); lib.splice(lib.indexOf(og), 1); lib.unshift(og);
  H.turn(a, { attack: [[a + ':Hill Giant', d]] });
  const g = H.G(a), ex = g.you.exile.find(o => o.def.name === 'Gray Ogre');
  check(L + ': Gray Ogre exiled for a', !!ex);
  H.t.active = g; g.phase = 'main1';
  g.you.pool.push('R'); check(L + ': not castable for one mana', !g.castable(ex, 'exile')); g.you.pool.length = 0;
  g.you.pool.push('R', 'C'); const info = g.castable(ex, 'exile'); check(L + ': castable for two mana ({2}{R} less 1)', !!info);
  if (info) { g.cast(ex, info); H.settle(); } g.you.pool.length = 0;
  check(L + ': Gray Ogre on a\'s battlefield', H.bf(a).includes('Gray Ogre'), H.bf(a));
  check(L + ': a\'s own Wall of Stone still costs three', H.cast(a + ':Wall of Stone', { pool: ['R', 'R'] }) === null);
  noGap(H, L);
});
// -- Shifting Grift: "Spree / + {2} — Exchange control of two target creatures. / + {1} — … artifacts. / + {1} — … enchantments." --
row('Shifting Grift (creatures mode): a\'s Hill Giant for d\'s Gray Ogre; e\'s Elves untouched', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Gray Ogre'); H.put(e + ':Llanowar Elves');
  H.G(a).pilot.chooseSpree = () => ({ picks: [0], cost: { generic: 2, pips: [] } });
  check(L + ': cast', !!H.cast(a + ':Shifting Grift', {}));
  check(L + ': a controls Gray Ogre', H.bf(a).includes('Gray Ogre') && !H.bf(a).includes('Hill Giant'), H.bf(a));
  check(L + ': d controls Hill Giant', H.bf(d).includes('Hill Giant') && !H.bf(d).includes('Gray Ogre'), H.bf(d));
  check(L + ': e keeps Llanowar Elves', H.bf(e).includes('Llanowar Elves'), H.bf(e));
  noGap(H, L);
});
person('Shifting Grift (artifacts mode): the person picks two opponents\' artifacts; they swap', (H, L) => {
  H.put('op:Sol Ring'); H.put('op2:Mind Stone'); H.put('me:Hill Giant');
  H.ans.targets = ['Sol Ring', 'Mind Stone'];
  check(L + ': cast', !!H.cast('me:Shifting Grift', {}));
  check(L + ': asked for two targets', H.asked.some(q => /^targets: Shifting Grift: choose two targets to exchange control of \[Sol Ring, Mind Stone\]/.test(q)), H.asked);
  check(L + ': op has Mind Stone, op2 has Sol Ring', H.bf('op').includes('Mind Stone') && H.bf('op2').includes('Sol Ring'), [H.bf('op'), H.bf('op2')]);
  check(L + ': me keeps Hill Giant', H.bf('me').includes('Hill Giant'));
  noGap(H, L);
});
// -- Go-Shintai of Hidden Cruelty: "destroy target creature with toughness X or less, where X is the number of Shrines you control" --
row('Go-Shintai of Hidden Cruelty: two Shrines: e\'s Gray Ogre (toughness 2) destroyed, d\'s Hill Giant (3) is no target', (H, a, d, e, L) => {
  H.put(a + ':Go-Shintai of Hidden Cruelty'); H.put(a + ':Honden of Seeing Winds'); H.put(d + ':Hill Giant'); H.put(e + ':Gray Ogre'); H.put(a + ':Plains');
  H.turn(a, {});
  check(L + ': Gray Ogre destroyed', H.z(e, 'graveyard').includes('Gray Ogre'), H.bf(e));
  check(L + ': Hill Giant stays', H.bf(d).includes('Hill Giant'));
  noGap(H, L);
});
row('Go-Shintai of Hidden Cruelty: one Shrine: only toughness 1 is a target', (H, a, d, e, L) => {
  H.put(a + ':Go-Shintai of Hidden Cruelty'); H.put(d + ':Hill Giant'); H.put(d + ':Llanowar Elves'); H.put(e + ':Gray Ogre'); H.put(a + ':Plains');
  H.turn(a, {});
  check(L + ': Llanowar Elves destroyed', H.z(d, 'graveyard').includes('Llanowar Elves'), H.bf(d));
  check(L + ': Hill Giant and Gray Ogre stay', H.bf(d).includes('Hill Giant') && H.bf(e).includes('Gray Ogre'));
  noGap(H, L);
});
person('Go-Shintai of Hidden Cruelty: the person pays {1}; Elves is the only legal target', (H, L) => {
  H.put('me:Go-Shintai of Hidden Cruelty'); H.put('op:Hill Giant'); H.put('op:Gray Ogre'); H.put('op2:Llanowar Elves'); H.put('me:Plains');
  H.ans.may_pay = true;
  H.turn('me', {});
  check(L + ': asked to pay', H.asked.some(q => /^may_pay: Go-Shintai of Hidden Cruelty/.test(q)), H.asked);
  check(L + ': Elves destroyed, op keeps both', H.z('op2', 'graveyard').includes('Llanowar Elves') && H.bf('op').length === 2, [H.bf('op'), H.bf('op2')]);
  noGap(H, L);
});

// -- Adventurous Impulse: "… You may reveal a creature or land card from among them and put it into your hand. Put the rest on the bottom …" --
const stack3 = (H, s, names) => { const lib = H.G(s).you.library, top = names.map(nm => lib.find(x => x.def.name === nm)); for (const c of top) lib.splice(lib.indexOf(c), 1); lib.unshift(...top); return lib; };
row('Adventurous Impulse: one of Hill Giant / Island to hand, the other two on the bottom', (H, a, d, e, L) => {
  const lib = stack3(H, a, ['Hill Giant', 'Island', 'Lightning Bolt']); H.G(a).move(H.find(a + ':Adventurous Impulse'), 'hand'); const n0 = lib.length;
  H.cast(a + ':Adventurous Impulse', {});
  const hand = H.z(a, 'hand');
  check(L + ': a creature or land to hand', hand.length === 1 && /^(Hill Giant|Island)$/.test(hand[0]), hand);
  check(L + ': the other two on the bottom', lib.length === n0 - 1 && lib.slice(-2).map(x => x.def.name).includes('Lightning Bolt'), lib.slice(-2).map(x => x.def.name));
  check(L + ': d and e hands empty', H.z(d, 'hand').length === 0 && H.z(e, 'hand').length === 0);
  noGap(H, L);
});
person('Adventurous Impulse: the person picks Hill Giant', (H, L) => {
  const lib = stack3(H, 'me', ['Hill Giant', 'Island', 'Lightning Bolt']);
  H.ans.search = 'Hill Giant';
  H.cast('me:Adventurous Impulse', {});
  check(L + ': Hill Giant in hand', H.z('me', 'hand').join() === 'Hill Giant', [H.z('me', 'hand'), H.asked]);
  check(L + ': Island and Lightning Bolt on the bottom', lib.slice(-2).map(x => x.def.name).sort().join() === 'Island,Lightning Bolt', lib.slice(-2).map(x => x.def.name));
  noGap(H, L);
});
// -- Lantern of Insight: "{T}, Sacrifice this artifact: Target player shuffles." --
const order = (H, s) => H.G(s).you.library.map(x => x.def.name).join();
row("Lantern of Insight: d's library shuffled; a's and e's untouched", (H, a, d, e, L) => {
  H.put(a + ':Lantern of Insight'); const la = order(H, a), ld = order(H, d), le = order(H, e), nd = H.G(d).you.library.length;
  check(L + ': activated', H.activate(a + ':Lantern of Insight', 0, { aim: 'player:' + d }) === true);
  check(L + ': d shuffled, nothing lost', order(H, d) !== ld && H.G(d).you.library.length === nd, H.log(/shuffle/, 2));
  check(L + ': a and e not shuffled', order(H, a) === la && order(H, e) === le);
  check(L + ': Lantern sacrificed', H.z(a, 'graveyard').includes('Lantern of Insight'));
  noGap(H, L);
});
person('Lantern of Insight: the person targets op2', (H, L) => {
  H.put('me:Lantern of Insight'); const l2 = order(H, 'op2'), l1 = order(H, 'op');
  H.ans.target_player = 'op2';
  H.activate('me:Lantern of Insight');
  check(L + ': asked for a target player', H.asked.some(q => /^target_player/.test(q)), H.asked);
  check(L + ': op2 shuffled, op not', order(H, 'op2') !== l2 && order(H, 'op') === l1);
  noGap(H, L);
});

// -- The Wandering Emperor: "As long as The Wandering Emperor entered this turn, you may activate her loyalty abilities any time you could cast an instant." --
const LG = require('../engine2/live/legal');
person('The Wandering Emperor: entered on op\'s turn: her abilities offered then (not Jace\'s); a turn later not', (H, L) => {
  const me = H.G('me'), op = H.G('op'); H.t.active = op; op.phase = 'main1'; me.phase = 'main1';
  const em = H.put('me:The Wandering Emperor'); em.counters = { loyalty: 3 }; const jc = H.put('me:Jace Beleren'); jc.counters = { loyalty: 3 };
  check(L + ': the permission is hers only', me.instantLoyalty(em) && !me.instantLoyalty(jc));
  const acts = LG.legalActions(me).filter(x => x.type === 'activate').map(x => x.label);
  check(L + ': offered on op\'s turn', acts.filter(x => /The Wandering Emperor \(/.test(x)).length === 3 && !acts.some(x => /Jace/.test(x)), acts);
  me.activateLoyalty(em, em.def.loyaltyAbilities.find(r => r.loyalty === -1)); H.settle();
  check(L + ': -1 made a Samurai, loyalty 2', H.bf('me').includes('Samurai') && em.counters.loyalty === 2, [H.bf('me'), em.counters]);
  check(L + ': op and op2 got no Samurai', !H.bf('op').includes('Samurai') && !H.bf('op2').includes('Samurai'));
  H.t.active = me; H.turn('op2', {}); H.t.active = op; op.phase = 'main1';
  check(L + ': a later turn: not offered on op\'s turn', !me.instantLoyalty(em) && !LG.legalActions(me).some(x => /The Wandering Emperor \(/.test(x.label || '')));
  noGap(H, L);
});
// -- Bladehold War-Whip: "Equip abilities you activate of other Equipment cost {1} less to activate." --
row('Bladehold War-Whip: Bonesplitter\'s equip {1} costs {0}; its own equip {3}{R}{W} is not cut; no cut for d or e', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Bladehold War-Whip'); H.put(a + ':Bonesplitter'); H.put(a + ':Hill Giant');
  g.phase = 'main1'; H.t.active = g;
  const eq = o => o.def.activated.find(r => /^Equip/i.test(r.a.text));
  const bs = H.ref(a + ':Bonesplitter').o, ww = H.ref(a + ':Bladehold War-Whip').o;
  const ib = g.activatable(bs, eq(bs)); check(L + ': Bonesplitter equip costs nothing', !!ib && ib.cost.generic === 0, ib && ib.cost);
  g.you.pool.push('R', 'W', 'C', 'C'); check(L + ': War-Whip equip not payable with four mana', !g.activatable(ww, eq(ww)));
  g.you.pool.push('C'); const iw = g.activatable(ww, eq(ww)); check(L + ': … payable with five (generic 3)', !!iw && iw.cost.generic === 3, iw && iw.cost); g.you.pool.length = 0;
  check(L + ': no cut for d or e', H.G(d).abilityCut('equip') === 0 && H.G(e).abilityCut('equip') === 0);
  noGap(H, L);
});

// -- Commander Liara Portyr: "Whenever you attack, spells you cast from exile this turn cost {X} less to cast, where X is the number of players being attacked. Exile the top X cards …" --
row('Commander Liara Portyr: attacking d and e: X = 2, two cards exiled; attacking d alone: X = 1', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Commander Liara Portyr'); H.put(a + ':Hill Giant'); H.put(a + ':Gray Ogre');
  const n0 = g.you.library.length;
  H.turn(a, { attack: [[a + ':Hill Giant', d], [a + ':Gray Ogre', e]] });
  check(L + ': two cards exiled from the top', g.you.exile.length === 2 && n0 - g.you.library.length === 3, [g.you.exile.map(o => o.def.name), n0 - g.you.library.length]);
  check(L + ': a turn cut of 2 for spells cast from exile', (g.turnCuts || []).some(c => c.fromExile && c.n === 2), g.turnCuts);
  check(L + ': d and e exiled nothing', H.G(d).you.exile.length === 0 && H.G(e).you.exile.length === 0);
  noGap(H, L);
});
row('Commander Liara Portyr: both attackers at d: one card exiled, cut 1', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Commander Liara Portyr'); H.put(a + ':Hill Giant'); H.put(a + ':Gray Ogre');
  H.turn(a, { attack: [[a + ':Hill Giant', d], [a + ':Gray Ogre', d]] });
  check(L + ': one card exiled', g.you.exile.length === 1, g.you.exile.map(o => o.def.name));
  check(L + ': cut 1', (g.turnCuts || []).some(c => c.fromExile && c.n === 1), g.turnCuts);
  noGap(H, L);
});
// -- Pack Attack: "Attacking creatures get +X/+0 until end of turn, where X is the number of players being attacked." --
row('Pack Attack: a attacks d and e: +2/+0 on each attacker; d\'s creature unchanged', (H, a, d, e, L) => {
  const g = H.G(a), x1 = H.put(a + ':Hill Giant'), x2 = H.put(a + ':Gray Ogre'); H.put(d + ':Llanowar Elves');
  g.attackPlan = new Map(); const atk = (o, s) => { o.attacking = true; g.attackPlan.set(o, g.opps.find(p => p.game === H.G(s))); g.noteDefending(o); };
  g.combat = { attackers: [x1, x2] }; atk(x1, d); atk(x2, e); H.t.active = g; g.dirty();
  H.cast(a + ':Pack Attack', { keepTurn: true });
  check(L + ': Hill Giant 5/3, Gray Ogre 4/2', H.pt(a + ':Hill Giant') === '5/3' && H.pt(a + ':Gray Ogre') === '4/2', [H.pt(a + ':Hill Giant'), H.pt(a + ':Gray Ogre')]);
  check(L + ': Llanowar Elves 1/1', H.pt(d + ':Llanowar Elves') === '1/1');
  noGap(H, L);
});
row('Pack Attack: both attackers at d: +1/+0', (H, a, d, e, L) => {
  const g = H.G(a), x1 = H.put(a + ':Hill Giant'), x2 = H.put(a + ':Gray Ogre');
  g.attackPlan = new Map(); const atk = (o, s) => { o.attacking = true; g.attackPlan.set(o, g.opps.find(p => p.game === H.G(s))); g.noteDefending(o); };
  g.combat = { attackers: [x1, x2] }; atk(x1, d); atk(x2, d); H.t.active = g; g.dirty();
  H.cast(a + ':Pack Attack', { keepTurn: true });
  check(L + ': Hill Giant 4/3', H.pt(a + ':Hill Giant') === '4/3', H.pt(a + ':Hill Giant'));
  noGap(H, L);
});

console.log(`sim-part-t201: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
