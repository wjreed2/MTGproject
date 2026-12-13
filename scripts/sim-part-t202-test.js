#!/usr/bin/env node
'use strict';
// Part test T202 (ranks 5001-10000 after T198: reading-check holds and words:* leftovers), each a general rule:
//  - read/create_token.js + read/gain_life.js: "Choose an opponent. You and that player each create … / that player gains …"
//    with both halves quoting their own words (Benevolent Offering): "that player" is the opponent chosen as it resolves
//    (effects.js chooseOppNow; each "Choose an opponent." its own choice), never a target (a hexproof opponent can be chosen).
//  - Reading-check holds proven or fixed: Biting-Palm Ninja (reveal as a reflexive verb: declining keeps the hand), Iron Mastiff (a d20
//    per player being attacked, highest kept), Vial Smasher (an opponent at random, or their planeswalker), Espers to Magicite, Invasion
//    of New Capenna (a sacrifice in the branch's condition before a reflexive trigger), Oath of Nissa (spend as any color), Paladin's
//    Arms (one Hero; the lost Knight clause), Unidentified Hovership (the exiled card's owner manifests dread), Wildfire Devils (a
//    player at random exiles from their own graveyard), Caves of Chaos Adventurer (only the dungeon branch is free).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t202-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn, list) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const L = list || ALL; const H = mk({ me: L, op: L, op2: L }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const life = (H, s) => H.G(s).you.life;

// -- Benevolent Offering: 'Choose an opponent. You and that player each create three 1/1 white Spirit creature tokens with flying.
//    Choose an opponent. You gain 2 life for each creature you control and that player gains 2 life for each creature they control.' --
row('Benevolent Offering (AI chooses)', (H, a, d, e, L) => {
  H.put(d + ':Grizzly Bears'); H.put(d + ':Hill Giant'); H.put(d + ':Leyline of Sanctity');
  H.cast(a + ':Benevolent Offering', { pool: 'WWWW' });
  check(L + ': three Spirits for me and three for ONE opponent (a hexproof one may be chosen)', n(H, a, /^Spirit/) === 3 && n(H, d, /^Spirit/) + n(H, e, /^Spirit/) === 3, H.bf(d).concat(H.bf(e)));
  const ch = n(H, d, /^Spirit/) ? d : e, other = ch === d ? e : d;
  check(L + ': I gain 2 per creature I control (6)', life(H, a) === 46, H.life());
  check(L + ': the chosen opponent gains 2 per creature they control, the other nothing', life(H, ch) === 40 + 2 * H.G(ch).bf.filter(o => H.G(ch).isCreature(o)).length && life(H, ch) > 40 && life(H, other) === 40, H.life());
  noGap(H, L);
});
person('Benevolent Offering (I choose op2 for the tokens, op for the life)', (H, L) => {
  H.put('op:Grizzly Bears'); H.put('op2:Leyline of Sanctity');
  H.ans.targets = { seq: ['player:' + H.G('op2').seat, 'player:' + H.G('op').seat] };
  H.cast('me:Benevolent Offering', { pool: 'WWWW' });
  check(L + ': I was asked to choose an opponent twice', H.asked.filter(x => /choose an opponent/.test(x)).length === 2, H.asked);
  check(L + ': op2 (hexproof) gets the Spirits, op none', n(H, 'op2', /^Spirit/) === 3 && n(H, 'op', /^Spirit/) === 0, [H.bf('op'), H.bf('op2')]);
  check(L + ': I gain 6, op gains 2 (its Bears), op2 nothing', life(H, 'me') === 46 && life(H, 'op') === 42 && life(H, 'op2') === 40, H.life());
  noGap(H, L);
});

// -- Biting-Palm Ninja: 'Whenever this creature deals combat damage to a player, you may remove a menace counter from it. When you do,
//    that player reveals their hand and you choose a nonland card from it. Exile that card.' --
for (const yes of [true, false]) row('Biting-Palm Ninja (' + (yes ? 'remove' : 'keep') + ' the counter)', (H, a, d, e, L) => {
  H.put(a + ':Biting-Palm Ninja');
  for (const s of [d, e]) { H.put(s + ':Divination', 'hand'); H.put(s + ':Lightning Bolt', 'hand'); H.put(s + ':Forest', 'hand'); }
  H.G(a).pilot.chooseMay = () => yes;
  H.turn(a, { attack: [[a + ':Biting-Palm Ninja', d]] });
  check(L + ': the menace counter ' + (yes ? 'removed' : 'kept'), H.ctr(a + ':Biting-Palm Ninja', 'menace') === (yes ? 0 : 1));
  check(L + ': ' + (yes ? 'one nonland card of the DAMAGED player\'s hand exiled' : 'nothing exiled'), H.z(d, 'exile').length === (yes ? 1 : 0) && H.z(d, 'hand').length === (yes ? 2 : 3) && H.z(d, 'hand').includes('Forest') && H.z(e, 'hand').length === 3 && H.z(e, 'exile').length === 0, [H.z(d, 'hand'), H.z(d, 'exile'), H.z(e, 'hand')]);
  noGap(H, L);
});

// -- Iron Mastiff: 'Whenever this creature attacks, roll a d20 for each player being attacked and ignore all but the highest roll.
//    1-9 | ... to you. 10-19 | ... to defending player. 20 | ... to each opponent.' (filter.js: one roll per player attacked) --
for (const [rs, want] of [[[0.05, 0.6], 'def'], [[0.6, 0.05], 'def'], [[0.99, 0.1], 'each'], [[0.1, 0.2], 'you']]) row('Iron Mastiff (rolls ' + rs.map(r => 1 + Math.floor(r * 20)).join(',') + ')', (H, a, d, e, L) => {
  H.put(a + ':Iron Mastiff'); H.put(a + ':Hill Giant');
  const q = rs.slice(), g = H.G(a), r0 = g.rng; g.rng = () => (q.length ? q.shift() : r0());
  H.turn(a, { attack: [[a + ':Iron Mastiff', d], [a + ':Hill Giant', e]] });
  check(L + ': two players attacked: two rolls, the highest kept', H.log(/rolled/).some(x => /rolled \d+, \d+: kept \d+/.test(x)), H.log(/rolled/));
  const exp = want === 'def' ? [40, 32, 37] : want === 'each' ? [40, 32, 33] : [36, 36, 37];
  check(L + ': 4 damage to ' + want + ' (plus combat 4 to d, 3 to e)', life(H, a) === exp[0] && life(H, d) === exp[1] && life(H, e) === exp[2], H.life());
  noGap(H, L);
});
row('Iron Mastiff (one player attacked: one roll)', (H, a, d, e, L) => {
  H.put(a + ':Iron Mastiff');
  const q = [0.6], g = H.G(a), r0 = g.rng; g.rng = () => (q.length ? q.shift() : r0());
  H.turn(a, { attack: [[a + ':Iron Mastiff', d]] });
  check(L + ': one roll (13): 4 to defending player + 4 combat', life(H, d) === 32 && life(H, a) === 40 && life(H, e) === 40 && H.log(/rolled/).some(x => /rolled 13$/.test(x)), [H.life(), H.log(/rolled/)]);
});

// -- Vial Smasher the Fierce: 'Whenever you cast your first spell each turn, choose an opponent at random. Vial Smasher deals damage
//    equal to that spell's mana value to that player or a planeswalker that player controls.' (read/damage.js 'random_opp') --
for (const r of [0.1, 0.9]) row('Vial Smasher the Fierce (rng ' + r + ')', (H, a, d, e, L) => {
  H.put(a + ':Vial Smasher the Fierce'); H.put(d + ':Leyline of Sanctity');
  const g = H.G(a), r0 = g.rng; let once = true; g.rng = () => { if (once) { once = false; return r; } return r0(); };
  H.cast(a + ':Divination', { pool: 'UUU' });
  H.cast(a + ':Hill Giant', { pool: 'RRRR' });
  const hit = [d, e].filter(s => life(H, s) === 37);
  check(L + ': 3 damage to ONE opponent chosen at random (a hexproof one too), never to me; the second spell nothing', life(H, a) === 40 && hit.length === 1 && [d, e].every(s => life(H, s) === 37 || life(H, s) === 40), H.life());
  check(L + ': the random pick follows the game\'s rng (opponent ' + (r < 0.5 ? 'first' : 'second') + ')', hit[0] === H.G(a).livingOpps()[r < 0.5 ? 0 : 1].game.name, [hit, H.G(a).livingOpps().map(p => p.game.name)]);
  noGap(H, L);
});
row('Vial Smasher the Fierce (the chosen opponent has a planeswalker it can destroy)', (H, a, d, e, L) => {
  H.put(a + ':Vial Smasher the Fierce'); H.put(d + ':Liliana of the Veil'); H.put(e + ':Liliana of the Veil');
  H.cast(a + ':Divination', { pool: 'UUU' });
  check(L + ': the AI deals the 3 to the chosen opponent\'s Liliana (3 loyalty), no player loses life', H.z(d, 'graveyard').concat(H.z(e, 'graveyard')).filter(x => x === 'Liliana of the Veil').length === 1 && [a, d, e].every(s => life(H, s) === 40), [H.life(), H.z(d, 'graveyard'), H.z(e, 'graveyard')]);
});
person('Vial Smasher the Fierce (I keep the damage on the player)', (H, L) => {
  H.put('me:Vial Smasher the Fierce'); H.put('op:Liliana of the Veil'); H.put('op2:Liliana of the Veil');
  H.ans.targets = [];
  H.cast('me:Divination', { pool: 'UUU' });
  check(L + ': asked whether to hit the planeswalker', H.asked.some(x => /^targets:.*Liliana/.test(x)), H.asked);
  check(L + ': no planeswalker chosen: one opponent loses 3', [H.life()].some(() => (life(H, 'op') === 37) !== (life(H, 'op2') === 37)) && life(H, 'me') === 40, H.life());
});

// -- Espers to Magicite: 'Exile each opponent's graveyard. When you do, choose up to one target creature card exiled this way. Create a
//    token that's a copy of that card, except it's an artifact and it loses all other card types.' (read/clone.js exiledThisWay:
//    chosen from the cards the exile moved, on resolution) --
row('Espers to Magicite', (H, a, d, e, L) => {
  for (const [s, c] of [[d, 'Hill Giant'], [e, 'Llanowar Elves'], [d, 'Lightning Bolt'], [a, 'Grizzly Bears']]) H.G(s).move(H.find(s + ':' + c), 'graveyard');
  H.cast(a + ':Espers to Magicite', { pool: 'BBBBBBB' });
  check(L + ': both opponents\' graveyards exiled, mine kept', H.z(d, 'graveyard').length === 0 && H.z(e, 'graveyard').length === 0 && H.z(d, 'exile').length === 2 && H.z(e, 'exile').length === 1 && H.z(a, 'graveyard').includes('Grizzly Bears'), [H.z(d, 'exile'), H.z(e, 'exile'), H.z(a, 'graveyard')]);
  const tok = H.G(a).bf.filter(o => o.isToken);
  check(L + ': one token copy of an exiled creature card, an artifact and not a creature', tok.length === 1 && ['Hill Giant', 'Llanowar Elves'].includes(tok[0].def.name) && !H.G(a).isCreature(tok[0]) && (H.G(a).chars(tok[0]).types || tok[0].def.types).has('artifact'), tok.map(o => o.def.name));
  noGap(H, L);
});
person('Espers to Magicite (I choose op2\'s Hill Giant)', (H, L) => {
  H.G('op2').move(H.find('op2:Hill Giant'), 'graveyard'); H.G('op').move(H.find('op:Llanowar Elves'), 'graveyard');
  H.ans.cards = 'Hill Giant';
  H.cast('me:Espers to Magicite', { pool: 'BBBBBBB' });
  const tok = H.G('me').bf.filter(o => o.isToken);
  check(L + ': asked among the exiled creature cards only', H.asked.some(x => /Hill Giant/.test(x) && /Llanowar Elves/.test(x)), H.asked);
  check(L + ': my token is an artifact Hill Giant', tok.length === 1 && tok[0].def.name === 'Hill Giant' && !H.G('me').isCreature(tok[0]), tok.map(o => o.def.name));
});

// -- Invasion of New Capenna: 'When this Siege enters, you may sacrifice an artifact or creature. When you do, exile target artifact
//    or creature an opponent controls.' (read/branch.js kwact 'sac': asked, sacrificed, then the reflexive trigger) --
for (const yes of [true, false]) row('Invasion of New Capenna (' + (yes ? 'sacrifice' : 'decline') + ')', (H, a, d, e, L) => {
  H.put(a + ':Ornithopter'); H.put(d + ':Hill Giant'); H.put(e + ':Llanowar Elves');
  H.G(a).pilot.chooseMay = () => yes;
  H.cast(a + ':Invasion of New Capenna', { pool: 'WWWBBB', aim: d + ':Hill Giant' });
  if (yes) check(L + ': Ornithopter sacrificed, then op\'s Hill Giant exiled', !H.bf(a).includes('Ornithopter') && H.z(a, 'graveyard').includes('Ornithopter') && H.z(d, 'exile').includes('Hill Giant') && H.bf(e).includes('Llanowar Elves'), [H.bf(a), H.z(d, 'exile')]);
  else check(L + ': declined: nothing sacrificed, nothing exiled', H.bf(a).includes('Ornithopter') && H.bf(d).includes('Hill Giant') && H.z(d, 'exile').length === 0, [H.bf(a), H.bf(d)]);
  noGap(H, L);
});
row('Invasion of New Capenna (nothing to sacrifice)', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.G(a).pilot.chooseMay = () => true;
  H.cast(a + ':Invasion of New Capenna', { pool: 'WWWBBB', aim: d + ':Hill Giant' });
  check(L + ': no artifact or creature: no exile', H.bf(d).includes('Hill Giant'), H.bf(d));
});
person('Invasion of New Capenna (I sacrifice Llanowar Elves, exile op2\'s Hill Giant)', (H, L) => {
  H.put('me:Ornithopter'); H.put('me:Llanowar Elves'); H.put('op2:Hill Giant'); H.put('op:Grizzly Bears');
  H.ans.may = true; H.ans.sacrifice = 'Llanowar Elves'; H.ans.targets = 'Hill Giant';
  H.cast('me:Invasion of New Capenna', { pool: 'WWWBBB' });
  check(L + ': Elves sacrificed, Ornithopter kept, op2\'s Hill Giant exiled, op\'s Bears kept', H.bf('me').includes('Ornithopter') && H.z('me', 'graveyard').includes('Llanowar Elves') && H.z('op2', 'exile').includes('Hill Giant') && H.bf('op').includes('Grizzly Bears'), [H.bf('me'), H.z('op2', 'exile'), H.asked]);
});

// -- Oath of Nissa: 'You may spend mana as though it were mana of any color to cast planeswalker spells.' (read/cost.js spend_any) --
row('Oath of Nissa (spend as any color for planeswalkers)', (H, a, d, e, L) => {
  H.put(a + ':Oath of Nissa');
  check(L + ': Liliana of the Veil ({1}{B}{B}) cast with green mana only', !!H.cast(a + ':Liliana of the Veil', { pool: 'GGG' }) && H.bf(a).includes('Liliana of the Veil'), H.bf(a));
  check(L + ': a creature spell is not (Hill Giant {3}{R} with green only)', !H.cast(a + ':Hill Giant', { pool: 'GGGG' }) && !H.bf(a).includes('Hill Giant'), H.bf(a));
  check(L + ': another player\'s planeswalker is not', !H.cast(d + ':Liliana of the Veil', { pool: 'GGG' }) && !H.bf(d).includes('Liliana of the Veil'), H.bf(d));
  noGap(H, L);
});

// -- Paladin's Arms: 'Job select ... Equipped creature gets +2/+1, has ward {1}, and is a Knight in addition to its other types.'
//    (game.js: the data's spelled job-select trigger is the only Hero; read/change_type.js lostAddition: the Knight clause) --
row('Paladin\'s Arms', (H, a, d, e, L) => {
  const F = require('../engine2/sim/filter');
  H.put(a + ':Paladin\'s Arms');
  const g = H.G(a), heroes = g.bf.filter(o => o.isToken), arms = H.ref(a + ':Paladin\'s Arms').o;
  check(L + ': one Hero token (not two), carrying the Arms', heroes.length === 1 && arms.attachedTo === heroes[0], H.bf(a));
  const h = heroes[0];
  check(L + ': the Hero is 3/2 with ward and a Knight Hero', !!h && H.G(a).chars(h).power === 3 && H.G(a).chars(h).toughness === 2 && [...g.chars(h).keywords].includes('ward') && F.hasSub(g, h, 'knight') && F.hasSub(g, h, 'hero'));
  arms.attachedTo = null; g.dirty(); H.settle();
  check(L + ': unattached: no longer a Knight, 1/1', !!h && !F.hasSub(g, h, 'knight') && g.chars(h).power === 1);
  noGap(H, L);
});

// -- Unidentified Hovership: 'When this Vehicle enters, exile up to one target creature with toughness 5 or less. When this Vehicle
//    leaves the battlefield, the exiled card's owner manifests dread.' (read/create_token.js exiled_owner + dread) --
row('Unidentified Hovership', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Grizzly Bears');
  H.cast(a + ':Unidentified Hovership', { pool: 'WWWW', aim: d + ':Hill Giant' });
  check(L + ': op\'s Hill Giant exiled', H.z(d, 'exile').includes('Hill Giant'), H.z(d, 'exile'));
  const gy0 = H.z(d, 'graveyard').length, lib0 = H.G(d).you.library.length;
  H.G(a).move(H.ref(a + ':Unidentified Hovership').o, 'graveyard'); H.settle();
  check(L + ': the exiled card\'s OWNER manifests dread (a face-down 2/2 on their side, one card to their graveyard), not me', H.G(d).bf.filter(o => o.faceDown).length === 1 && H.G(a).bf.filter(o => o.faceDown).length === 0 && H.G(e).bf.filter(o => o.faceDown).length === 0 && H.z(d, 'graveyard').length === gy0 + 1 && H.G(d).you.library.length === lib0 - 2, [H.bf(a), H.bf(d), H.z(d, 'graveyard')]);
  noGap(H, L);
});
row('Unidentified Hovership (nothing exiled)', (H, a, d, e, L) => {
  H.cast(a + ':Unidentified Hovership', { pool: 'WWWW' });
  H.G(a).move(H.ref(a + ':Unidentified Hovership').o, 'graveyard'); H.settle();
  check(L + ': nobody manifests', S.every(s => H.G(s).bf.filter(o => o.faceDown).length === 0), S.map(s => H.bf(s)));
});

// -- Wildfire Devils: '... choose a player at random. That player exiles an instant or sorcery card from their graveyard. Copy that
//    card. You may cast the copy without paying its mana cost.' (read/exile.js 'random_player', chooser that player) --
for (const [r, k] of [[0.1, 0], [0.5, 1], [0.9, 2]]) row('Wildfire Devils (rng ' + r + ')', (H, a, d, e, L) => {
  for (const s of S) { H.G(s).move(H.find(s + ':Lightning Bolt'), 'graveyard'); H.G(s).move(H.find(s + ':Divination'), 'graveyard'); }
  const g = H.G(a), r0 = g.rng; let once = true; g.rng = () => { if (once) { once = false; return r; } return r0(); };
  H.put(a + ':Wildfire Devils');
  const who = [g].concat(g.livingOpps().map(p => p.game))[k];
  check(L + ': the random player (' + who.name + ') exiled one instant or sorcery card from their own graveyard, nobody else', who.you.exile.length === 1 && /Lightning Bolt|Divination/.test(who.you.exile[0].def.name) && S.every(s => H.G(s) === who || H.G(s).you.exile.length === 0), S.map(s => H.z(s, 'exile')));
  check(L + ': its copy was cast for free by me', H.log(/without paying/).some(x => new RegExp('cast ' + who.you.exile[0].def.name).test(x)) && H.G(a).you.hand.length >= 0, H.log(/cast/));
  noGap(H, L);
});

// -- Caves of Chaos Adventurer: 'Whenever this creature attacks, exile the top card of your library. If you've completed a dungeon, you
//    may play that card this turn without paying its mana cost. Otherwise, you may play that card this turn.' --
for (const done of [false, true]) row('Caves of Chaos Adventurer (' + (done ? 'dungeon completed' : 'no dungeon') + ')', (H, a, d, e, L) => {
  H.put(a + ':Caves of Chaos Adventurer'); const g = H.G(a); if (done) g.dungeonsDone = 1;
  let free = null, paid = null;
  H.turn(a, { main1: () => { const top = H.find(a + ':Hill Giant'); g.you.library.splice(g.you.library.indexOf(top), 1); g.you.library.unshift(top); }, attack: [[a + ':Caves of Chaos Adventurer', d]],
    main2: () => { const o = g.you.exile.find(x => x.def.name === 'Hill Giant'); g.you.pool.length = 0; free = !!(o && g.castable(o, 'exile')); for (const m of 'RRRR') g.you.pool.push(m); paid = !!(o && g.castable(o, 'exile')); g.you.pool.length = 0; } });
  check(L + ': Hill Giant exiled; ' + (done ? 'playable with no mana' : 'NOT free, playable by paying'), free === done && paid === true, { free, paid });
  noGap(H, L);
});

// -- Alien Symbiosis (the same lost clause on an Aura): 'Enchanted creature gets +1/+1, has menace, and is a Symbiote in addition to its other types.' --
row('Alien Symbiosis (Symbiote in addition)', (H, a, d, e, L) => {
  const F = require('../engine2/sim/filter'), g = H.G(a);
  H.put(a + ':Grizzly Bears'); const au = H.put(a + ':Alien Symbiosis'); au.attachedTo = H.ref(a + ':Grizzly Bears').o; g.dirty(); H.settle();
  const b = H.ref(a + ':Grizzly Bears').o;
  check(L + ': the Bears are a 3/3 menace Bear Symbiote', H.pt(a + ':Grizzly Bears') === '3/3' && H.kws(a + ':Grizzly Bears').includes('menace') && F.hasSub(g, b, 'symbiote') && F.hasSub(g, b, 'bear'), [H.pt(a + ':Grizzly Bears'), H.kws(a + ':Grizzly Bears')]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
