#!/usr/bin/env node
'use strict';
// Part test T216 (rank <= 10000: tokens, copies, type and P/T changes, attach), each a general rule:
//  - playtest-card-lock.js useGaps: an amass's own Army (the reminder's "create a 0/0 black Zombie Army" filed as a token whose
//    abilities are its subtypes) is made by the amass keyword action, never from the spec's words (as tokenTextGaps already said).
//  - read/amount.js parse: a counted filter naming the card itself ("for each Equipment attached to Kemba") is the source.
//  - rules.js compileEffect: "target [attacking] creature gains <keyword> until end of turn" in a token's granted trigger.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t216-cards.json')).cards;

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
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const armies = (H, s) => H.G(s).bf.filter(o => o.isToken && o.def.subLc.includes('army'));
const ctr = o => (o && o.counters && o.counters['+1/+1']) || 0;

// -- Commence the Endgame: "Draw two cards, then amass Zombies X, where X is the number of cards in your hand." --
row('Commence the Endgame: draws two, then a 0/0 Zombie Army with X counters, X = cards in hand after the draw', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant', 'hand'); H.put(a + ':Ornithopter', 'hand');
  H.cast(a + ':Commence the Endgame');
  const hand = H.G(a).you.hand.length, ar = armies(H, a);
  check(L + ': hand is the two kept + two drawn', hand === 4, H.z(a, 'hand'));
  check(L + ': one Army, a Zombie, with X counters', ar.length === 1 && ar[0].def.subLc.includes('zombie') && ctr(ar[0]) === hand, ar.map(o => [o.def.name, ctr(o)]));
  check(L + ': d and e get no Army', !armies(H, d).length && !armies(H, e).length);
  noGap(H, L);
});
// -- Dunland Crebain: "When this creature enters, amass Orcs 2." --
row('Dunland Crebain: each one entering amasses Orcs 2 on the same Army', (H, a, d, e, L) => {
  H.cast(a + ':Dunland Crebain');
  let ar = armies(H, a);
  check(L + ': a 0/0 Orc Army with two counters', ar.length === 1 && ar[0].def.subLc.includes('orc') && ctr(ar[0]) === 2 && H.pt(a + ':' + ar[0].def.name) === '2/2', ar.map(o => [o.def.name, ctr(o)]));
  H.G(a).move(H.G(a).bf.find(o => o.def.name === 'Dunland Crebain'), 'hand'); H.settle();
  H.cast(a + ':Dunland Crebain');
  ar = armies(H, a);
  check(L + ': the second amass puts two more on the same Army', ar.length === 1 && ctr(ar[0]) === 4, ar.map(o => [o.def.name, ctr(o)]));
  check(L + ': d and e get no Army', !armies(H, d).length && !armies(H, e).length);
  noGap(H, L);
});
// -- Kemba, Kha Regent: "At the beginning of your upkeep, create a 2/2 white Cat creature token for each Equipment attached to Kemba." --
const cats = (H, s) => H.G(s).bf.filter(o => o.isToken && o.def.name === 'Cat');
row('Kemba: two Equipment on Kemba, one on another creature: two Cats in a\'s upkeep, none in d\'s', (H, a, d, e, L) => {
  const k = H.put(a + ':Kemba, Kha Regent'), gi = H.put(a + ':Hill Giant');
  H.put(a + ':Bonesplitter', 'battlefield', { attachTo: k }); H.put(a + ':Short Sword', 'battlefield', { attachTo: k });
  H.put(d + ':Bonesplitter', 'battlefield', { attachTo: H.put(d + ':Hill Giant') });
  check(L + ': both a\'s Equipment are on Kemba', H.G(a).bf.filter(o => o.attachedTo === k).length === 2);
  H.turn(d, {});
  check(L + ': no Cat in d\'s upkeep', cats(H, a).length === 0 && cats(H, d).length === 0);
  H.turn(a, {});
  check(L + ': two 2/2 white Cats for a', cats(H, a).length === 2 && cats(H, a).every(o => H.G(a).chars(o).power === 2 && (o.def.colors || []).includes('W')), H.bf(a));
  check(L + ': none for d or e', cats(H, d).length === 0 && cats(H, e).length === 0);
  void gi; noGap(H, L);
});
row('Kemba: no Equipment attached (one on another creature): no Cat', (H, a, d, e, L) => {
  H.put(a + ':Kemba, Kha Regent'); const gi = H.put(a + ':Hill Giant');
  H.put(a + ':Bonesplitter', 'battlefield', { attachTo: gi });
  H.turn(a, {});
  check(L + ': no Cat', cats(H, a).length === 0, H.bf(a));
  noGap(H, L);
});
// -- Gwaihir: end step, if you gained 3 or more life this turn, a 3/3 Bird with flying and "Whenever this token attacks, target
//    attacking creature gains flying until end of turn." --
row('Gwaihir: the Bird made after a 3-life gain; when the Bird attacks, the other attacker gains flying until end of turn', (H, a, d, e, L) => {
  H.put(a + ':Gwaihir, Greatest of the Eagles'); H.put(a + ':Hill Giant');
  H.turn(a, { main1() { H.G(a).gainLife(3); } });
  const bird = H.G(a).bf.find(o => o.isToken && o.def.name === 'Bird');
  check(L + ': a 3/3 flying Bird', !!bird && H.G(a).chars(bird).power === 3 && H.G(a).chars(bird).keywords.has('flying'), H.bf(a));
  check(L + ': the Bird has its attack trigger built', !!bird && (bird.def.abilities || []).some(x => x.kind === 'triggered' && x.trigger.event === 'attack'));
  check(L + ': no Bird for d or e', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  if (bird) bird.sick = false;
  let flew = null;
  H.aim(H.G(a), a + ':Hill Giant');
  H.turn(a, { attack: [[a + ':Bird', d], [a + ':Hill Giant', d]], main2() { const gi = H.G(a).bf.find(o => o.def.name === 'Hill Giant'); flew = !!gi && H.G(a).chars(gi).keywords.has('flying'); } });
  check(L + ': Hill Giant had flying after the attack', flew === true, flew);
  const gi = H.G(a).bf.find(o => o.def.name === 'Hill Giant');
  check(L + ': and lost it at end of turn', !!gi && !H.G(a).chars(gi).keywords.has('flying'));
  noGap(H, L);
});
row('Gwaihir: only 2 life gained: no Bird', (H, a, d, e, L) => {
  H.put(a + ':Gwaihir, Greatest of the Eagles');
  H.turn(a, { main1() { H.G(a).gainLife(2); } });
  check(L + ': no Bird', !H.G(a).bf.some(o => o.isToken), H.bf(a));
  noGap(H, L);
});

// -- Lhurgoyf: "power is equal to the number of creature cards in all graveyards and its toughness is equal to that number plus 1" --
row('Lhurgoyf: creature cards in every graveyard (not lands, not d\'s battlefield): power N, toughness N+1', (H, a, d, e, L) => {
  H.put(a + ':Lhurgoyf');
  check(L + ': 0/1 with empty graveyards', H.pt(a + ':Lhurgoyf') === '0/1', H.pt(a + ':Lhurgoyf'));
  H.put(a + ':Hill Giant', 'graveyard'); H.put(d + ':Llanowar Elves', 'graveyard'); H.put(e + ':Ornithopter', 'graveyard'); H.put(e + ':Forest', 'graveyard'); H.put(d + ':Hill Giant');
  check(L + ': three creature cards across the graveyards: 3/4', H.pt(a + ':Lhurgoyf') === '3/4', H.pt(a + ':Lhurgoyf'));
  noGap(H, L);
});
// -- Sewer Nemesis: "As this creature enters, choose a player. ... power and toughness are each equal to the number of cards in the chosen player's graveyard." --
row('Sewer Nemesis: its size is the chosen player\'s graveyard only', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant', 'graveyard'); H.put(d + ':Opt', 'graveyard'); H.put(e + ':Forest', 'graveyard');
  H.cast(a + ':Sewer Nemesis');
  const o = H.G(a).bf.find(x => x.def.name === 'Sewer Nemesis'), P = o && o.chosenPlayer, pg = P && (P.game || P);
  check(L + ': a player was chosen', !!pg && !!pg.you);
  const want = pg && pg.you ? pg.you.graveyard.length : -1;
  check(L + ': size = that player\'s graveyard', H.pt(a + ':Sewer Nemesis') === want + '/' + want, [H.pt(a + ':Sewer Nemesis'), want]);
  noGap(H, L);
});
row('Sewer Nemesis: d chosen: a card added to d\'s graveyard grows it, one to e\'s does not', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant', 'graveyard'); H.put(e + ':Forest', 'graveyard'); H.put(a + ':Opt', 'graveyard');
  H.cast(a + ':Sewer Nemesis');
  const o = H.G(a).bf.find(x => x.def.name === 'Sewer Nemesis');
  check(L + ': on the battlefield', !!o, H.bf(a));
  if (!o) return;
  o.chosenPlayer = H.G(a).opps.find(p => p.game === H.G(d));
  check(L + ': 1/1 from d\'s one card', H.pt(a + ':Sewer Nemesis') === '1/1', H.pt(a + ':Sewer Nemesis'));
  H.put(e + ':Ornithopter', 'graveyard');
  check(L + ': e\'s graveyard does not count', H.pt(a + ':Sewer Nemesis') === '1/1', H.pt(a + ':Sewer Nemesis'));
  H.put(d + ':Llanowar Elves', 'graveyard');
  check(L + ': 2/2 after d\'s second card', H.pt(a + ':Sewer Nemesis') === '2/2', H.pt(a + ':Sewer Nemesis'));
  noGap(H, L);
});
// -- Wolfcaller's Howl: "At the beginning of your upkeep, create X 2/2 green Wolf creature tokens, where X is the number of your
//    opponents with four or more cards in hand." --
const wolves = (H, s) => H.G(s).bf.filter(o => o.isToken && o.def.name === 'Wolf').length;
row('Wolfcaller\'s Howl: d holds 5 cards, e holds 3, a holds 6: one Wolf', (H, a, d, e, L) => {
  H.put(a + ':Wolfcaller\'s Howl');
  const fill = (s, k) => { const g = H.G(s); while (g.you.hand.length > k) g.you.library.push(g.you.hand.pop()); while (g.you.hand.length < k) g.you.hand.push(g.you.library.shift()); };
  H.turn(a, { main1() {} });   // (the upkeep counts before the draw: set the hands for the next turn)
  const w0 = wolves(H, a); fill(d, 5); fill(e, 3); fill(a, 6);
  H.turn(a, {});
  check(L + ': one more Wolf', wolves(H, a) - w0 === 1, [w0, wolves(H, a)]);
  check(L + ': none for d or e', wolves(H, d) === 0 && wolves(H, e) === 0);
  noGap(H, L);
});
row('Wolfcaller\'s Howl: d and e both hold 4: two Wolves; then 3 and 3: none', (H, a, d, e, L) => {
  H.put(a + ':Wolfcaller\'s Howl');
  const fill = (s, k) => { const g = H.G(s); while (g.you.hand.length > k) g.you.library.push(g.you.hand.pop()); while (g.you.hand.length < k) g.you.hand.push(g.you.library.shift()); };
  fill(d, 4); fill(e, 4); H.turn(a, {});
  check(L + ': two Wolves', wolves(H, a) === 2, wolves(H, a));
  fill(d, 3); fill(e, 3); H.turn(a, {});
  check(L + ': still two', wolves(H, a) === 2, wolves(H, a));
  noGap(H, L);
});
// -- Wildfire Awakener: X 1/1 Elementals with "Whenever this token becomes tapped, it deals 1 damage to target player." --
row('Wildfire Awakener: X=2 Elementals; tapping one deals 1 to the targeted player, nobody else', (H, a, d, e, L) => {
  H.cast(a + ':Wildfire Awakener', { x: 2 });
  const els = H.G(a).bf.filter(o => o.isToken && o.def.name === 'Elemental');
  check(L + ': two 1/1 Elementals with the trigger built', els.length === 2 && els.every(o => (o.def.abilities || []).some(x => x.kind === 'triggered' && x.trigger.event === 'becomes_tapped')), H.bf(a));
  const l0 = [H.G(a).you.life, H.G(d).you.life, H.G(e).you.life];
  H.aim(H.G(a), 'player:' + d);
  if (els[0]) { els[0].tapped = true; H.G(a).tappedNow([els[0]]); H.settle(); }
  const l1 = [H.G(a).you.life, H.G(d).you.life, H.G(e).you.life];
  check(L + ': d lost 1, a and e nothing', l1[1] === l0[1] - 1 && l1[0] === l0[0] && l1[2] === l0[2], [l0, l1]);
  noGap(H, L);
});
// -- Malignus: "power and toughness are each equal to half the highest life total among your opponents, rounded up" --
row('Malignus: half the highest opponent life, rounded up; a\'s own higher life does not count', (H, a, d, e, L) => {
  H.put(a + ':Malignus');
  H.G(a).you.life = 60; H.G(d).you.life = 21; H.G(e).you.life = 14; H.G(a).dirty && H.G(a).dirty();
  check(L + ': 11/11 (21 / 2 rounded up)', H.pt(a + ':Malignus') === '11/11', H.pt(a + ':Malignus'));
  H.G(d).you.life = 9; H.G(a).dirty && H.G(a).dirty();
  check(L + ': 7/7 (e at 14 is now the highest)', H.pt(a + ':Malignus') === '7/7', H.pt(a + ':Malignus'));
  noGap(H, L);
});

// -- Goblin Spymaster: "At the beginning of each opponent's end step, that player creates a 1/1 red Goblin creature token with
//    'Creatures you control attack each combat if able.'" --
row('Goblin Spymaster: d gets the Goblin at d\'s end step; on d\'s next turn d\'s creatures attack though a has a 6/6', (H, a, d, e, L) => {
  H.put(a + ':Goblin Spymaster'); H.put(a + ':Colossal Dreadmaw'); H.put(d + ':Hill Giant');
  H.turn(d, {});
  const gob = H.G(d).bf.find(o => o.isToken && o.def.name === 'Goblin');
  check(L + ': d controls a 1/1 Goblin; a and e none', !!gob && !H.G(a).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken), [H.bf(a), H.bf(d)]);
  check(L + ': its must-attack rule is built', !!gob && (gob.def.statics || []).length === 1, gob && gob.def.statics);
  H.turn(a, {});
  check(L + ': no Goblin from a\'s own end step', H.G(a).bf.filter(o => o.isToken).length === 0 && H.G(d).bf.filter(o => o.isToken).length === 1);
  const gi = H.G(d).bf.find(o => o.def.name === 'Hill Giant'); let att = null;
  H.turn(d, { main2() { att = !!(gi && (gi.attackedThisTurn || gi.tapped || gi.zone !== 'battlefield')); } });
  check(L + ': d\'s Hill Giant attacked', att === true || H.log(/attack with[^\n]*Hill Giant/).length > 0, H.log(/attack/, 5));
  noGap(H, L);
});

row('Goblin Spymaster control: without the Goblin, d\'s Hill Giant stays home against a\'s 6/6', (H, a, d, e, L) => {
  H.put(a + ':Colossal Dreadmaw'); H.put(d + ':Hill Giant');
  H.turn(d, {}); H.turn(a, {});
  H.turn(d, {});
  check(L + ': no attack', H.log(/attack with[^\n]*Hill Giant/).length === 0, H.log(/attack/, 5));
  noGap(H, L);
});

// -- Tarmogoyf Nest: its Tarmogoyf token, "*/1+*": "Tarmogoyf's power is equal to the number of card types among cards in all
//    graveyards and its toughness is equal to that number plus 1." --
row('Tarmogoyf Nest: the token\'s size counts card types in every graveyard, toughness one more', (H, a, d, e, L) => {
  const def = H.def('Tarmogoyf Nest'), C = require('../engine2/sim/cards');
  const spec = def.statics.flatMap(r => r.a.effects).flatMap(x => x.sub || []).find(x => x.op === 'create_token').token;
  const td = C.tokenDef(spec);
  check(L + ': token built (no unbuilt words)', !td.unmodelledText && td.starPT && td.starTPlus === 1, [td.unmodelledText, td.starPT, td.starTPlus]);
  const tok = H.G(a).createToken(td); H.settle();
  const o = H.G(a).bf.find(x => x.isToken && x.def.name === 'Tarmogoyf');
  check(L + ': empty graveyards: 0/1', !!o && H.G(a).chars(o).power === 0 && H.G(a).chars(o).toughness === 1, o && H.G(a).chars(o));
  H.put(d + ':Hill Giant', 'graveyard'); H.put(e + ':Opt', 'graveyard'); H.put(e + ':Forest', 'graveyard'); H.put(a + ':Ornithopter', 'graveyard'); H.G(a).dirty();
  // creature, instant, land, artifact (Ornithopter is an artifact creature: two types) -> 4
  check(L + ': four card types across three graveyards: 4/5', !!o && H.G(a).chars(o).power === 4 && H.G(a).chars(o).toughness === 5, o && [H.G(a).chars(o).power, H.G(a).chars(o).toughness]);
  void tok; noGap(H, L);
});

// -- Corsairs of Umbar: "Whenever this creature deals combat damage to a player, amass Orcs 3." (the data files the subtype rider
//    as its own change_type: the amass action does it) --
row('Corsairs of Umbar: hits d: an Orc Army with 3; with a Zombie Army already, that Army gets 3 and is also an Orc', (H, a, d, e, L) => {
  H.put(a + ':Corsairs of Umbar');
  H.turn(a, { attack: [[a + ':Corsairs of Umbar', d]] });
  let ar = armies(H, a);
  check(L + ': one Orc Army with three counters', ar.length === 1 && ar[0].def.subLc.includes('orc') && ctr(ar[0]) === 3, ar.map(o => [o.def.name, ctr(o)]));
  check(L + ': d and e get no Army', !armies(H, d).length && !armies(H, e).length);
  noGap(H, L);
});
row('Corsairs of Umbar: a Zombie Army there first: it gets the counters and becomes an Orc too', (H, a, d, e, L) => {
  H.cast(a + ':Commence the Endgame');
  const z = armies(H, a)[0], c0 = ctr(z);
  H.put(a + ':Corsairs of Umbar');
  H.turn(a, { attack: [[a + ':Corsairs of Umbar', d]] });
  const ar = armies(H, a), F = require('../engine2/sim/filter');
  check(L + ': still one Army, three more counters', ar.length === 1 && ar[0] === z && ctr(z) === c0 + 3, ar.map(o => [o.def.name, ctr(o)]));
  check(L + ': a Zombie and an Orc', F.hasSub(H.G(a), z, 'orc') && F.hasSub(H.G(a), z, 'zombie'));
  noGap(H, L);
});
// -- Sauron, Lord of the Rings: "When you cast this spell, amass Orcs 5, mill five cards, then return a creature card from your
//    graveyard to the battlefield." --
row('Sauron: cast: an Orc Army with 5, five cards milled, a creature card back from a\'s graveyard', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant', 'graveyard'); H.put(a + ':Sauron, Lord of the Rings', 'hand');
  const lib0 = H.G(a).you.library.length;
  H.cast(a + ':Sauron, Lord of the Rings');
  const ar = armies(H, a);
  check(L + ': an Orc Army with five counters', ar.length === 1 && ar[0].def.subLc.includes('orc') && ctr(ar[0]) === 5, ar.map(o => [o.def.name, ctr(o)]));
  check(L + ': five cards milled', lib0 - H.G(a).you.library.length === 5, [lib0, H.G(a).you.library.length]);
  check(L + ': Sauron on the battlefield, and one creature card returned', H.G(a).bf.some(o => o.def.name === 'Sauron, Lord of the Rings') && H.G(a).bf.filter(o => !o.isToken && o.def.name !== 'Sauron, Lord of the Rings' && H.G(a).isCreature(o)).length === 1, H.bf(a));
  check(L + ': no Army for d or e', !armies(H, d).length && !armies(H, e).length);
  noGap(H, L);
});

console.log(`sim-part-t216: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
