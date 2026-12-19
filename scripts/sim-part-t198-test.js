#!/usr/bin/env node
'use strict';
// Part test T198 (ranks 5001-10000 after T196), each a general rule:
//  - read/grant_ability.js: a granted trigger about OTHER objects that names an opponent's ("Whenever a creature an opponent
//    controls dies", Eternal Thirst) is heard by its holder (Game#watchGrantRecs, the leave reader decides whose); the data's
//    copy of the trigger's own head as its effects' condition is dropped; a granted damage head about other creatures ("Whenever
//    one or more nontoken creatures you control deal combat damage to a player", Feywild Visitor) is heard by
//    Game#_damageTriggers from its words (damage-events.js), the holder its source.
//  - read/modal.js villainous choice (701.56): "target opponent faces" (Great Intelligence's Plan: the target chosen as it is
//    cast), "each opponent who lost N or more life this turn faces" (Davros), "<target creature's owner shuffles it …>, then
//    faces" (This Is How It Ends: that owner, maybe you); read/tuck.js 'they_own' (the facing player shuffles a creature they own).
//  - read/reanimate.js: "mana value X or less, where X is the amount of damage this creature dealt to that player / the amount of
//    {S} spent to cast this spell" (Venerable Warsinger, Blood on the Snow; effects.js counts it on resolution for a spell
//    without {X}); "Return this card and [up to one other] target <kind> card from your graveyard to the battlefield" filed as
//    two returns (Sandman, Slimefoot and Squee; read/activated.js: activated from the graveyard).
//  - read/amount.js 'wayAmt': the greatest power among creature cards exiled this way (Szat's Will), cards of the chosen color
//    exiled this way (Oona), the total mana value of permanents destroyed this way (Convert to Slime), spells and abilities
//    countered this way (Glen Elendra's Answer).
//  - Suspended Sentence with T196's "Exile <this spell> with N time counters" reading: suspended, cast again three upkeeps on.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t198-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const SNOW = ALL.filter(n => !/^Snow-Covered/.test(n)).concat(['Snow-Covered Swamp x6']);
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
const toGy = (H, s, names) => { for (const nm of names) H.G(s).move(H.find(s + ':' + nm), 'graveyard'); };
const handOf = (H, s, k) => { const g = H.G(s); for (const c of g.you.library.slice(0, k)) g.move(c, 'hand'); return g.you.hand.length; };
const gyAct = (H, a, name, pool, aim) => { const g = H.G(a), o = H.find(a + ':' + name); g.move(o, 'graveyard'); H.t.active = g; g.phase = 'main1'; H.aim(g, aim);
  for (const m of pool) g.you.pool.push(m); const rec = o.def.gyAbilities[0]; const info = rec && g.graveyardActivatable(o, rec); if (!info) { g.you.pool.length = 0; return false; } g.activateFromGraveyard(o, rec, info); g.you.pool.length = 0; H.settle(); return true; };

// -- Eternal Thirst: 'Enchanted creature has lifelink and "Whenever a creature an opponent controls dies, put a +1/+1 counter on this creature."' --
row('Eternal Thirst: d\'s creature dies, the enchanted creature gets a counter; a\'s own creature dying adds none', (H, a, d, e, L) => {
  H.put(a + ':Llanowar Elves'); const t = H.put(a + ':Eternal Thirst'); t.attachedTo = H.ref(a + ':Llanowar Elves').o; H.G(a).dirty(); H.settle();
  H.put(d + ':Hill Giant');
  H.cast(e + ':Lightning Bolt', { pool: 'R', aim: d + ':Hill Giant' });
  check(L + ': Hill Giant died', H.z(d, 'graveyard').includes('Hill Giant'));
  check(L + ': one +1/+1 counter', H.ctr(a + ':Llanowar Elves') === 1, H.ctr(a + ':Llanowar Elves'));
  check(L + ': lifelink', H.kws(a + ':Llanowar Elves').includes('lifelink'));
  H.put(a + ':Gray Ogre'); H.cast(d + ':Lightning Bolt', { pool: 'R', aim: a + ':Gray Ogre' });
  check(L + ': a\'s Gray Ogre died, still one counter', H.z(a, 'graveyard').includes('Gray Ogre') && H.ctr(a + ':Llanowar Elves') === 1, H.ctr(a + ':Llanowar Elves'));
  noGap(H, L);
});
row('Eternal Thirst on d\'s creature: a\'s creature dying counts for d, e\'s dying counts too', (H, a, d, e, L) => {
  H.put(d + ':Llanowar Elves'); const t = H.put(d + ':Eternal Thirst'); t.attachedTo = H.ref(d + ':Llanowar Elves').o; H.G(d).dirty(); H.settle();
  H.put(a + ':Hill Giant'); H.put(e + ':Gray Ogre');
  H.cast(d + ':Lightning Bolt', { pool: 'R', aim: a + ':Hill Giant' });
  H.cast(a + ':Lightning Bolt', { pool: 'R', aim: e + ':Gray Ogre' });
  check(L + ': two counters on d\'s Elves', H.ctr(d + ':Llanowar Elves') === 2, H.ctr(d + ':Llanowar Elves'));
  noGap(H, L);
});

// -- Feywild Visitor: 'Commander creatures you own have "Whenever one or more nontoken creatures you control deal combat damage to a player, …"' --
row('Feywild Visitor: commander out, two attackers hit d and e: two Faerie Dragons (once per player)', (H, a, d, e, L) => {
  H.put(a + ':Grizzly Bears'); H.put(a + ':Feywild Visitor'); H.put(a + ':Hill Giant'); H.put(a + ':Llanowar Elves');
  H.turn(a, { attack: [[a + ':Hill Giant', d], [a + ':Llanowar Elves', e]] });
  check(L + ': two tokens', n(H, a, /Faerie Dragon/) === 2, H.bf(a));
  noGap(H, L);
});
row('Feywild Visitor: both hit d: one token; no commander on the battlefield: none', (H, a, d, e, L) => {
  H.put(a + ':Grizzly Bears'); H.put(a + ':Feywild Visitor'); H.put(a + ':Hill Giant'); H.put(a + ':Llanowar Elves');
  H.turn(a, { attack: [[a + ':Hill Giant', d], [a + ':Llanowar Elves', d]] });
  check(L + ': one token', n(H, a, /Faerie Dragon/) === 1, H.bf(a));
  const H2 = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
  H2.put(a + ':Feywild Visitor'); H2.put(a + ':Hill Giant');
  H2.turn(a, { attack: [[a + ':Hill Giant', d]] });
  check(L + ': no commander, no token', n(H2, a, /Faerie Dragon/) === 0 && H2.G(d).you.life === 37, [H2.bf(a), H2.life()]);
  noGap(H, L); noGap(H2, L);
});

// T208 (filter.js "commander creatures you own", 903.3): the grant reaches only its controller's commander, not another player's
row('Feywild Visitor: another player\'s commander out, that player hits with two: no token for anyone', (H, a, d, e, L) => {
  H.put(a + ':Feywild Visitor'); H.put(d + ':Grizzly Bears'); H.put(d + ':Hill Giant'); H.put(d + ':Llanowar Elves');
  H.turn(d, { attack: [[d + ':Hill Giant', e], [d + ':Llanowar Elves', a]] });
  check(L + ': no token for d', n(H, d, /Faerie Dragon/) === 0, H.bf(d));
  check(L + ': no token for a', n(H, a, /Faerie Dragon/) === 0, H.bf(a));
  noGap(H, L);
});

// -- villainous choice --
row('Great Intelligence\'s Plan: target e (not the first opponent) faces it: the AI discards three; d untouched', (H, a, d, e, L) => {
  const hd = handOf(H, d, 5), he = handOf(H, e, 5);
  H.cast(a + ':Great Intelligence\'s Plan', { pool: 'UUBBBCC', aim: 'player:' + e });
  check(L + ': e discarded three', H.G(e).you.hand.length === he - 3, [he, H.G(e).you.hand.length]);
  check(L + ': d kept its hand', H.G(d).you.hand.length === hd);
  check(L + ': a drew three', H.z(a, 'hand').length === 3, H.z(a, 'hand'));
  noGap(H, L);
});
person('Great Intelligence\'s Plan: op targets the person, who chooses the second option (op may cast a spell free), keeping its hand', (H, L) => {
  const hm = handOf(H, 'me', 5); H.G('op').move(H.find('op:Hill Giant'), 'hand');
  H.ans.modes = 1;
  H.cast('op:Great Intelligence\'s Plan', { pool: 'UUBBBCC', aim: 'player:me' });
  check(L + ': me kept its hand', H.G('me').you.hand.length === hm, [hm, H.G('me').you.hand.length]);
  check(L + ': the person was asked', H.asked.some(x => /Great Intelligence/.test(x)), H.asked);
  noGap(H, L);
});
row('Davros: d lost 3 this turn faces it (discards), e lost 2 does not', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Davros, Dalek Creator');
  const hd = handOf(H, d, 5), he = handOf(H, e, 5);
  H.turn(a, { main1: () => { H.G(d).loseLife(3, { by: g }); H.G(e).loseLife(2, { by: g }); } });
  check(L + ': d discarded one', H.G(d).you.hand.length === hd - 1, [hd, H.G(d).you.hand.length]);
  check(L + ': e kept its hand', H.G(e).you.hand.length === he);
  check(L + ': a Dalek made', n(H, a, /^Dalek$/) === 1, H.bf(a));
  noGap(H, L);
});
row('This Is How It Ends on d\'s Hill Giant: d faces it and shuffles its other creature; e\'s creature stays', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(d + ':Llanowar Elves'); H.put(e + ':Elvish Mystic');
  H.cast(a + ':This Is How It Ends', { pool: 'BBCCC', aim: d + ':Hill Giant' });
  check(L + ': Hill Giant and Llanowar Elves in d\'s library', H.bf(d).length === 0 && H.z(d, 'library').includes('Hill Giant') && H.z(d, 'library').includes('Llanowar Elves'), H.bf(d));
  check(L + ': e keeps Elvish Mystic, nobody lost life', H.bf(e).includes('Elvish Mystic') && /me=40 op=40 op2=40/.test(H.life()), [H.bf(e), H.life()]);
  noGap(H, L);
});
row('This Is How It Ends on a\'s own Hill Giant: a faces it (its own other creature)', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Llanowar Elves'); H.put(e + ':Elvish Mystic');
  H.cast(a + ':This Is How It Ends', { pool: 'BBCCC', aim: a + ':Hill Giant' });
  check(L + ': a\'s Elves shuffled in (or a lost 5)', (H.bf(a).length === 0 && H.z(a, 'library').includes('Llanowar Elves')) || H.G(a).you.life === 35, [H.bf(a), H.life()]);
  check(L + ': e keeps Elvish Mystic', H.bf(e).includes('Elvish Mystic'));
  noGap(H, L);
});
person('This Is How It Ends: op targets the person\'s Hill Giant, the person chooses to lose 5 life', (H, L) => {
  H.put('me:Hill Giant'); H.put('me:Llanowar Elves');
  H.ans.modes = 0;
  H.cast('op:This Is How It Ends', { pool: 'BBCCC', aim: 'me:Hill Giant' });
  check(L + ': me lost 5, keeps Llanowar Elves', H.G('me').you.life === 35 && H.bf('me').includes('Llanowar Elves'), [H.life(), H.bf('me')]);
  check(L + ': the person was asked', H.asked.some(x => /This Is How It Ends/.test(x)), H.asked);
  noGap(H, L);
});

// -- reanimate --
row('Venerable Warsinger: 3 combat damage to d returns Gray Ogre (mana value 3)', (H, a, d, e, L) => {
  H.put(a + ':Venerable Warsinger'); toGy(H, a, ['Gray Ogre']);
  H.turn(a, { attack: [[a + ':Venerable Warsinger', d]] });
  check(L + ': Gray Ogre on the battlefield', H.bf(a).includes('Gray Ogre'), H.bf(a));
  noGap(H, L);
});
row('Venerable Warsinger: 3 damage cannot return Hill Giant (mana value 4)', (H, a, d, e, L) => {
  H.put(a + ':Venerable Warsinger'); toGy(H, a, ['Hill Giant']);
  H.turn(a, { attack: [[a + ':Venerable Warsinger', d]] });
  check(L + ': Hill Giant stays in the graveyard', H.z(a, 'graveyard').includes('Hill Giant') && !H.bf(a).includes('Hill Giant'), H.bf(a));
  noGap(H, L);
});
for (const snow of [6, 3]) row(`Blood on the Snow: ${snow} {S} spent, Hill Giant (mana value 4) ${snow >= 4 ? 'returns' : 'stays'}; d's creature destroyed`, (H, a, d, e, L) => {
  for (let i = 0; i < snow; i++) H.put(a + ':Snow-Covered Swamp');
  for (let i = snow; i < 6; i++) H.put(a + ':Swamp');
  toGy(H, a, ['Hill Giant']); H.put(d + ':Elvish Mystic');
  H.cast(a + ':Blood on the Snow', { noMana: true, modes: [0] });
  check(L + ': d\'s creature destroyed', !H.bf(d).includes('Elvish Mystic'));
  check(L + (snow >= 4 ? ': Hill Giant returned' : ': Hill Giant still in the graveyard'), H.bf(a).includes('Hill Giant') === (snow >= 4), H.bf(a));
  noGap(H, L);
}, SNOW);
row('Sandman: from the graveyard, Sandman and the target Forest return tapped; d\'s Forest stays', (H, a, d, e, L) => {
  toGy(H, a, ['Forest']); toGy(H, d, ['Forest']);
  const f = H.G(a).you.graveyard.find(x => x.def.name === 'Forest');
  check(L + ': activated', gyAct(H, a, 'Sandman, Shifting Scoundrel', 'GGGGG', f));
  check(L + ': both on the battlefield tapped', H.bf(a).includes('Sandman, Shifting Scoundrel(T)') && H.bf(a).includes('Forest(T)'), H.bf(a));
  check(L + ': d\'s Forest still in its graveyard', H.z(d, 'graveyard').includes('Forest'));
  noGap(H, L);
});
row('Sandman: no land card in a\'s graveyard: cannot be activated', (H, a, d, e, L) => {
  check(L + ': not activatable', gyAct(H, a, 'Sandman, Shifting Scoundrel', 'GGGGG', null) === false && H.z(a, 'graveyard').includes('Sandman, Shifting Scoundrel'));
  noGap(H, L);
});
row('Slimefoot and Squee: sacrifice a Saproling, it and Hill Giant return; without a target it returns alone', (H, a, d, e, L) => {
  H.cast(a + ':Saproling Migration', { pool: 'GC' });
  toGy(H, a, ['Hill Giant']);
  const hg = H.G(a).you.graveyard.find(x => x.def.name === 'Hill Giant');
  check(L + ': activated', gyAct(H, a, 'Slimefoot and Squee', 'BRGC', hg));
  check(L + ': Slimefoot and Hill Giant out, one Saproling sacrificed, one made', H.bf(a).includes('Slimefoot and Squee') && H.bf(a).includes('Hill Giant') && n(H, a, /^Saproling$/) === 2, H.bf(a));
  const H2 = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
  H2.cast(a + ':Saproling Migration', { pool: 'GC' });
  check(L + ': alone: activated', gyAct(H2, a, 'Slimefoot and Squee', 'BRGC', null));
  check(L + ': alone: Slimefoot out', H2.bf(a).includes('Slimefoot and Squee'), H2.bf(a));
  noGap(H, L); noGap(H2, L);
});

// -- amounts counted from what the effect did --
row('Szat\'s Will mode 2: opponents\' graveyards exiled, X = 3 (Hill Giant\'s power); a\'s own graveyard kept', (H, a, d, e, L) => {
  toGy(H, d, ['Hill Giant']); toGy(H, e, ['Gray Ogre', 'Lightning Bolt']); toGy(H, a, ['Hill Giant']);
  H.cast(a + ':Szat\'s Will', { pool: 'BBCCCCCC', modes: [1] });
  check(L + ': three Thrulls', n(H, a, /Thrull/) === 3, H.bf(a));
  check(L + ': d and e graveyards empty, a\'s Hill Giant kept', !H.z(d, 'graveyard').length && !H.z(e, 'graveyard').length && H.z(a, 'graveyard').includes('Hill Giant'));
  noGap(H, L);
});
row('Convert to Slime: d\'s Hill Giant destroyed, delirium: a 4/4 Ooze', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Gray Ogre');
  toGy(H, a, ['Lightning Bolt', 'Forest', 'Llanowar Elves', 'Eternal Thirst']);
  H.cast(a + ':Convert to Slime', { pool: 'BGCCC', aim: d + ':Hill Giant' });
  check(L + ': Ooze 4/4', H.pt(a + ':Ooze') === '4/4', H.pt(a + ':Ooze'));
  check(L + ': e\'s Gray Ogre untouched', H.bf(e).includes('Gray Ogre'));
  noGap(H, L);
});
row('Convert to Slime: no delirium (two card types), no Ooze', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); toGy(H, a, ['Lightning Bolt', 'Forest']);
  H.cast(a + ':Convert to Slime', { pool: 'BGCCC', aim: d + ':Hill Giant' });
  check(L + ': Hill Giant destroyed, no Ooze', !H.bf(d).includes('Hill Giant') && H.pt(a + ':Ooze') === 'gone', H.bf(a));
  noGap(H, L);
});
const stack3 = (H, d, e, s, name) => { const gd = H.G(d); for (const nm of ['Llanowar Elves', 'Hill Giant', 'Lightning Bolt']) { const c = H.find(d + ':' + nm); gd.you.library.splice(gd.you.library.indexOf(c), 1); gd.you.library.unshift(c); } };
row('Oona: X=3 on d: one Faerie per card of the chosen color among the three exiled', (H, a, d, e, L) => {
  H.put(a + ':Oona, Queen of the Fae'); stack3(H, d);
  H.activate(a + ':Oona, Queen of the Fae', 0, { pool: 'UCCC', x: 3, aim: 'player:' + d });
  const col = H.ref(a + ':Oona, Queen of the Fae').o.chosenColor, want = { G: 1, R: 2 }[col] || 0;
  check(L + ': three exiled from d', ['Llanowar Elves', 'Hill Giant', 'Lightning Bolt'].every(x => H.z(d, 'exile').includes(x)), H.z(d, 'exile'));
  check(L + ': Faeries match the chosen color', n(H, a, /Faerie/) === want, [col, H.bf(a)]);
  noGap(H, L);
});
for (const [word, want] of [['red', 2], ['blue', 0]]) person(`Oona: the person chooses ${word}: ${want} Faerie Rogues`, (H, L) => {
  H.put('me:Oona, Queen of the Fae'); stack3(H, 'op');
  H.ans.word = word; H.ans.target_player = 'op';
  H.activate('me:Oona, Queen of the Fae', 0, { pool: 'UCCC', x: 3 });
  check(L + ': Faeries', n(H, 'me', /Faerie/) === want, H.bf('me'));
  noGap(H, L);
});
row('Glen Elendra\'s Answer: d\'s and e\'s spells countered, a\'s own Gray Ogre resolves: two Faeries', (H, a, d, e, L) => {
  H.t.running = true;
  H.cast(d + ':Divination', { pool: 'UUC', hold: true, keepTurn: true });
  H.cast(e + ':Hill Giant', { pool: 'RRCC', hold: true, keepTurn: true });
  H.cast(a + ':Gray Ogre', { pool: 'RRC', hold: true, keepTurn: true });
  H.cast(a + ':Glen Elendra\'s Answer', { pool: 'UUCC', hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  check(L + ': two Faeries', n(H, a, /Faerie/) === 2, H.bf(a));
  check(L + ': Divination and Hill Giant countered, Gray Ogre resolved', H.z(d, 'graveyard').includes('Divination') && H.z(e, 'graveyard').includes('Hill Giant') && H.bf(a).includes('Gray Ogre'));
  noGap(H, L);
});

// -- Suspended Sentence (T196's self-exile with time counters) --
row('Suspended Sentence: destroys d\'s creature, d loses 3, exiled with three time counters; cast again three upkeeps on', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(e + ':Gray Ogre');
  H.cast(a + ':Suspended Sentence', { pool: 'BCCC', aim: d + ':Hill Giant' });
  const ss = H.G(a).you.exile.find(o => o.def.name === 'Suspended Sentence');
  check(L + ': Hill Giant destroyed, d at 37, e untouched', !H.bf(d).includes('Hill Giant') && H.G(d).you.life === 37 && H.G(e).you.life === 40 && H.bf(e).includes('Gray Ogre'), H.life());
  check(L + ': exiled with 3 time counters', !!ss && ss.counters.time === 3, ss && ss.counters);
  H.put(d + ':Gray Ogre');
  for (let i = 0; i < 3; i++) H.turn(a, {});
  check(L + ': recast: d\'s Gray Ogre destroyed, d at 34, back in exile with 3', !H.bf(d).includes('Gray Ogre') && H.G(d).you.life === 34 && !!ss && ss.zone === 'exile' && ss.counters.time === 3, [H.life(), ss && ss.counters]);
  noGap(H, L);
});

console.log(`sim-part-t198: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
