// Part test T324 (14 Dec, batch words:activated of the cards in real users' decks), rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t324-cards.json.
//   energy_rc     read/activated.js: "Pay X {E}" filed as remove_counter "X energy" is the energy_x piece (Sphinx of the Revelation)
//   energy_bare   "Pay {E}{E}{E}{E}" filed without "pay" (Scurry of Gremlins)
//   one_or_more   "Remove one or more +1/+1 counters from among creatures you control": the number is chosen as it is paid (the
//                 person is asked), the effect reads it (ctx.removedCounters) (Ooze Flux)
//   x_from        "Remove X counters from an artifact or creature you control": X counters of any kind, the person picks X (Moxite Refinery)
//   gy_single     "Exile two creature cards from a single graveyard" (Night Soil): all from one player's graveyard
//   exiled_to_gy  "Put a creature card exiled with this permanent into its owner's graveyard" (Shelob, Dread Weaver)
//   gy_mv_x       "Exile an artifact card with mana value X from your graveyard" with {X}: X is that card's mana value; "copies
//                 of the exiled card" is the card the cost exiled (effects.js copy of 'exiled_with', ctx.exiledWay) (Osgir)
//   cut_self_ctr  "This ability costs {1} less to activate for each pressure counter on this artifact" (Exploding Barrel; also
//                 Quest for the Necropolis, Vindictive Flamestoker, Diary of Dreams)
//   sac_power     read/damage.js: "Sacrifice a creature. ~ deals damage equal to that creature's power" (Grab the Reins mode 2):
//                 the creature sacrificed by the step before
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t324-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { console.log(label); try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const noGap = H => check('no gaps', H.skips().length === 0, H.skips());
const L = require('./playtest-card-lock.js');
const words = (H, n) => [...L.partsOf(H.def(n))].filter(p => /^words:/.test(p));
const has = (H, seat, n) => H.bf(seat).some(x => x.replace(/\(T\)$/, '') === n);
const energy = (H, s) => (H.G(s).you.pcounters || {}).energy || 0;

row('Sphinx of the Revelation (person): pays X=3 of 5 energy, draws 3; the others keep theirs', () => {
  const H = mk({ me: ['Sphinx of the Revelation'], op: [], op2: [] }, { cards });
  check('reading: no words part', words(H, 'Sphinx of the Revelation').length === 0, words(H, 'Sphinx of the Revelation'));
  H.put('me:Sphinx of the Revelation'); H.G('me').you.pcounters.energy = 5; H.G('op').you.pcounters.energy = 2; H.ans.energy_x = 3;
  const h0 = H.z('me', 'hand').length, o0 = H.z('op', 'hand').length;
  check('activated', H.activate('me:Sphinx of the Revelation', 0, { pool: ['W', 'U', 'U'] }) === true);
  check('the person was asked X', H.asked.some(q => /pay how much energy/.test(q)), H.asked);
  check('drew 3, 2 energy left', H.z('me', 'hand').length - h0 === 3 && energy(H, 'me') === 2, [H.z('me', 'hand').length - h0, energy(H, 'me')]);
  check('WHO: op drew nothing and kept its energy', H.z('op', 'hand').length === o0 && energy(H, 'op') === 2);
  check('tapped', H.bf('me').includes('Sphinx of the Revelation(T)'), H.bf('me'));
  noGap(H);
});

row('Sphinx of the Revelation (AI seat op): pays all 4 energy, draws 4', () => {
  const H = mk({ me: [], op: ['Sphinx of the Revelation'], op2: [] }, { cards });
  H.put('op:Sphinx of the Revelation'); H.G('op').you.pcounters.energy = 4;
  const h0 = H.z('op', 'hand').length, m0 = H.z('me', 'hand').length;
  check('activated', H.activate('op:Sphinx of the Revelation', 0, { pool: ['W', 'U', 'U'] }) === true);
  check('op drew 4, no energy left; me drew none', H.z('op', 'hand').length - h0 === 4 && energy(H, 'op') === 0 && H.z('me', 'hand').length === m0);
  noGap(H);
});

row('Sphinx of the Revelation: no energy, the AI does not activate it', () => {
  const H = mk({ me: [], op: ['Sphinx of the Revelation'], op2: [] }, { cards });
  H.put('op:Sphinx of the Revelation');
  check('not activated', H.activate('op:Sphinx of the Revelation', 0, { pool: ['W', 'U', 'U'] }) === null);
});

row('Scurry of Gremlins: 4 energy pays it; my creatures +1/+0 and haste, op\'s untouched', () => {
  const H = mk({ me: ['Scurry of Gremlins', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { cards });
  check('reading: no words part', words(H, 'Scurry of Gremlins').length === 0, words(H, 'Scurry of Gremlins'));
  H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('me:Scurry of Gremlins');
  check('enters: two Gremlins and 3 energy (three creatures)', H.bf('me').filter(x => x === 'Gremlin').length === 2 && energy(H, 'me') === 3, [H.bf('me'), energy(H, 'me')]);
  check('3 energy: cannot pay {E}{E}{E}{E}', H.activate('me:Scurry of Gremlins', 0, {}) === null);
  H.G('me').you.pcounters.energy = 5;
  check('activated', H.activate('me:Scurry of Gremlins', 0, {}) === true);
  check('1 energy left', energy(H, 'me') === 1, energy(H, 'me'));
  check('Hill Giant 4/3 with haste', H.pt('me:Hill Giant') === '4/3' && H.kws('me:Hill Giant').includes('haste'), [H.pt('me:Hill Giant'), H.kws('me:Hill Giant')]);
  check('WHO: op\'s Gray Ogre still 2/2 without haste', H.pt('op:Gray Ogre') === '2/2' && !H.kws('op:Gray Ogre').includes('haste'), [H.pt('op:Gray Ogre'), H.kws('op:Gray Ogre')]);
  noGap(H);
});

const oozeTable = () => {
  const H = mk({ me: ['Ooze Flux', 'Hill Giant', 'Gray Ogre'], op: ['Wind Drake'], op2: [] }, { cards });
  H.put('me:Hill Giant'); H.put('me:Gray Ogre'); H.put('op:Wind Drake'); H.put('me:Ooze Flux');
  H.ref('me:Hill Giant').o.counters = { '+1/+1': 2 }; H.ref('me:Gray Ogre').o.counters = { '+1/+1': 1 }; H.ref('op:Wind Drake').o.counters = { '+1/+1': 3 };
  for (const s of ['me', 'op']) H.G(s).dirty();
  return H;
};
row('Ooze Flux (person): chooses 2 of my 3 counters, a 2/2 Ooze; op\'s counters untouched', () => {
  const H = oozeTable();
  check('reading: no words part', words(H, 'Ooze Flux').length === 0, words(H, 'Ooze Flux'));
  H.ans.chosen_number = 2; H.ans.counters = ['Hill Giant'];
  check('activated', H.activate('me:Ooze Flux', 0, { pool: ['G', 'C'] }) === true);
  check('the person chose how many (1 to 3)', H.asked.some(q => /choose a number between 1 and 3/.test(q)), H.asked);
  check('a 2/2 Ooze', H.pt('me:Ooze') === '2/2', H.pt('me:Ooze'));
  check('2 counters gone from mine (3 -> 1)', H.ctr('me:Hill Giant') + H.ctr('me:Gray Ogre') === 1, [H.ctr('me:Hill Giant'), H.ctr('me:Gray Ogre')]);
  check('WHO: op\'s Wind Drake keeps 3', H.ctr('op:Wind Drake') === 3);
  noGap(H);
});
row('Ooze Flux (person) chooses 1: a 1/1 Ooze', () => {
  const H = oozeTable(); H.ans.chosen_number = 1; H.ans.counters = ['Gray Ogre'];
  check('activated', H.activate('me:Ooze Flux', 0, { pool: ['G', 'C'] }) === true);
  check('a 1/1 Ooze, Gray Ogre lost its counter', H.pt('me:Ooze') === '1/1' && H.ctr('me:Gray Ogre') === 0 && H.ctr('me:Hill Giant') === 2, [H.pt('me:Ooze'), H.ctr('me:Gray Ogre'), H.ctr('me:Hill Giant')]);
  noGap(H);
});
row('Ooze Flux: no +1/+1 counter on my creatures (only op has some): cannot be activated', () => {
  const H = oozeTable(); H.ref('me:Hill Giant').o.counters = {}; H.ref('me:Gray Ogre').o.counters = {};
  check('not activated', H.activate('me:Ooze Flux', 0, { pool: ['G', 'C'] }) === null);
});

row('Moxite Refinery (person): X=2 of Hill Giant\'s 3 counters, 2 charge counters on Sol Ring', () => {
  const H = mk({ me: ['Moxite Refinery', 'Hill Giant', 'Sol Ring'], op: [], op2: [] }, { cards });
  check('reading: no words part', words(H, 'Moxite Refinery').length === 0, words(H, 'Moxite Refinery'));
  H.put('me:Moxite Refinery'); H.put('me:Hill Giant'); H.put('me:Sol Ring'); H.ref('me:Hill Giant').o.counters = { '+1/+1': 3 }; H.G('me').dirty();
  H.ans.modes = [0]; H.ans.targets = ['Sol Ring']; H.ans.chosen_number = 2;
  check('activated', H.activate('me:Moxite Refinery', 0, { pool: ['C', 'C'] }) === true);
  check('Hill Giant 1 counter left, Sol Ring 2 charge', H.ctr('me:Hill Giant') === 1 && H.ctr('me:Sol Ring', 'charge') === 2, [H.ctr('me:Hill Giant'), H.ctr('me:Sol Ring', 'charge')]);
  noGap(H);
});
row('Moxite Refinery (AI seat op): X = all 3, three +1/+1 counters on a creature', () => {
  const H = mk({ me: [], op: ['Moxite Refinery', 'Hill Giant', 'Gray Ogre'], op2: [] }, { cards });
  H.put('op:Moxite Refinery'); H.put('op:Hill Giant'); H.put('op:Gray Ogre'); H.ref('op:Hill Giant').o.counters = { '+1/+1': 3 }; H.G('op').dirty();
  H.G('op').pilot.chooseModes = () => [1];
  check('activated', H.activate('op:Moxite Refinery', 0, { pool: ['C', 'C'], aim: 'op:Gray Ogre' }) === true);
  check('3 counters moved to Gray Ogre', H.ctr('op:Hill Giant') === 0 && H.ctr('op:Gray Ogre') === 3, [H.ctr('op:Hill Giant'), H.ctr('op:Gray Ogre')]);
  noGap(H);
});

row('Night Soil (person): exiles two creature cards from op\'s graveyard, a Saproling for me', () => {
  const H = mk({ me: ['Night Soil', 'Memnite'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Wind Drake'] }, { cards });
  check('reading: no words part', words(H, 'Night Soil').length === 0, words(H, 'Night Soil'));
  H.put('me:Night Soil'); for (const n of ['Hill Giant', 'Gray Ogre']) H.G('op').move(H.find('op:' + n), 'graveyard');
  H.G('me').move(H.find('me:Memnite'), 'graveyard'); H.G('op2').move(H.find('op2:Wind Drake'), 'graveyard');
  H.ans.exile_graveyard = ['Hill Giant', 'Gray Ogre'];
  check('activated', H.activate('me:Night Soil', 0, { pool: ['C'] }) === true);
  check('WHO: both from op\'s graveyard to op\'s exile; mine and op2\'s untouched', H.z('op', 'exile').length === 2 && H.z('op', 'graveyard').length === 0 && H.z('me', 'graveyard').includes('Memnite') && H.z('op2', 'graveyard').includes('Wind Drake'), [H.z('op', 'exile'), H.z('me', 'graveyard'), H.z('op2', 'graveyard')]);
  check('a Saproling for me', has(H, 'me', 'Saproling') && !has(H, 'op', 'Saproling'), H.bf('me'));
  noGap(H);
});
row('Night Soil (person) picks one card from each of two graveyards: not one graveyard, the cost is paid from a single one', () => {
  const H = mk({ me: ['Night Soil', 'Memnite', 'Hill Giant'], op: ['Gray Ogre', 'Wind Drake'], op2: [] }, { cards });
  H.put('me:Night Soil'); for (const n of ['Memnite', 'Hill Giant']) H.G('me').move(H.find('me:' + n), 'graveyard'); for (const n of ['Gray Ogre', 'Wind Drake']) H.G('op').move(H.find('op:' + n), 'graveyard');
  H.ans.exile_graveyard = ['Memnite', 'Gray Ogre'];
  check('activated', H.activate('me:Night Soil', 0, { pool: ['C'] }) === true);
  const meX = H.z('me', 'exile').length, opX = H.z('op', 'exile').length;
  check('two cards from ONE graveyard', (meX === 2 && opX === 0) || (meX === 0 && opX === 2), [H.z('me', 'exile'), H.z('op', 'exile')]);
});
row('Night Soil: one creature card in each graveyard: cannot be activated', () => {
  const H = mk({ me: ['Night Soil', 'Memnite'], op: ['Gray Ogre'], op2: ['Wind Drake'] }, { cards });
  H.put('me:Night Soil'); H.G('me').move(H.find('me:Memnite'), 'graveyard'); H.G('op').move(H.find('op:Gray Ogre'), 'graveyard'); H.G('op2').move(H.find('op2:Wind Drake'), 'graveyard');
  check('not activated', H.activate('me:Night Soil', 0, { pool: ['C'] }) === null);
});
row('Night Soil (AI seat op): takes them from an opponent\'s graveyard (me), not its own', () => {
  const H = mk({ me: ['Hill Giant', 'Gray Ogre'], op: ['Night Soil', 'Memnite', 'Wind Drake'], op2: [] }, { cards });
  H.put('op:Night Soil'); for (const n of ['Hill Giant', 'Gray Ogre']) H.G('me').move(H.find('me:' + n), 'graveyard'); for (const n of ['Memnite', 'Wind Drake']) H.G('op').move(H.find('op:' + n), 'graveyard');
  check('activated', H.activate('op:Night Soil', 0, { pool: ['C'] }) === true);
  check('me\'s two exiled, op\'s kept; op has the Saproling', H.z('me', 'exile').length === 2 && H.z('op', 'graveyard').length === 2 && has(H, 'op', 'Saproling'), [H.z('me', 'exile'), H.z('op', 'graveyard'), H.bf('op')]);
  noGap(H);
});

row('Shelob, Dread Weaver: op\'s dead creature is exiled with Shelob; the cost puts it into op\'s graveyard; two counters and a card for me', () => {
  const H = mk({ me: ['Shelob, Dread Weaver'], op: ['Hill Giant'], op2: ['Wind Drake'] }, { cards });
  check('reading: no words part', words(H, 'Shelob, Dread Weaver').length === 0, words(H, 'Shelob, Dread Weaver'));
  H.put('me:Shelob, Dread Weaver'); H.put('op:Hill Giant'); H.put('op2:Wind Drake');
  check('no card exiled with it: cannot be activated', H.activate('me:Shelob, Dread Weaver', 0, { pool: ['B', 'C', 'C'] }) === null);
  H.G('op').move(H.ref('op:Hill Giant').o, 'graveyard'); H.settle();
  check('Hill Giant exiled with Shelob', H.z('op', 'exile').includes('Hill Giant'), H.z('op', 'exile'));
  const h0 = H.z('me', 'hand').length;
  check('activated', H.activate('me:Shelob, Dread Weaver', 0, { pool: ['B', 'C', 'C'] }) === true);
  check('WHO: Hill Giant in its owner\'s (op\'s) graveyard, not mine', H.z('op', 'graveyard').includes('Hill Giant') && !H.z('op', 'exile').length && !H.z('me', 'graveyard').includes('Hill Giant'), [H.z('op', 'graveyard'), H.z('op', 'exile')]);
  check('two +1/+1 counters, drew one', H.ctr('me:Shelob, Dread Weaver') === 2 && H.z('me', 'hand').length - h0 === 1, [H.ctr('me:Shelob, Dread Weaver'), H.z('me', 'hand').length - h0]);
  noGap(H);
});
row('Shelob, Dread Weaver: a card exiled by something else is not "exiled with Shelob"', () => {
  const H = mk({ me: ['Shelob, Dread Weaver'], op: ['Hill Giant'], op2: [] }, { cards });
  H.put('me:Shelob, Dread Weaver'); H.G('op').move(H.find('op:Hill Giant'), 'exile');
  check('not activated', H.activate('me:Shelob, Dread Weaver', 0, { pool: ['B', 'C', 'C'] }) === null);
});

row('Grab the Reins mode 2 (person): sacrifices Hill Giant (power 3), 3 damage to op2; op untouched', () => {
  const H = mk({ me: ['Grab the Reins', 'Hill Giant', 'Memnite'], op: ['Gray Ogre'], op2: ['Wind Drake'] }, { cards });
  H.put('me:Hill Giant'); H.put('me:Memnite'); H.put('op:Gray Ogre'); H.put('op2:Wind Drake');
  H.ans.modes = [1]; H.ans.sacrifice = ['Hill Giant'];
  H.cast('me:Grab the Reins', { aim: 'player:op2' });
  check('the person chose what to sacrifice', H.asked.some(q => /sacrifice a creature \[Hill Giant, Memnite\]/.test(q)), H.asked);
  check('Hill Giant sacrificed, Memnite stays', H.z('me', 'graveyard').includes('Hill Giant') && has(H, 'me', 'Memnite'), [H.z('me', 'graveyard'), H.bf('me')]);
  check('WHO: op2 took 3, op and me none', H.life() === 'me=40 op=40 op2=37', H.life());
  noGap(H);
});
row('Grab the Reins mode 2 (person): sacrifices Memnite (power 1), 1 damage', () => {
  const H = mk({ me: ['Grab the Reins', 'Hill Giant', 'Memnite'], op: ['Gray Ogre'], op2: [] }, { cards });
  H.put('me:Hill Giant'); H.put('me:Memnite'); H.put('op:Gray Ogre');
  H.ans.modes = [1]; H.ans.sacrifice = ['Memnite'];
  H.cast('me:Grab the Reins', { aim: 'player:op' });
  check('op took 1', H.life() === 'me=40 op=39 op2=40', H.life());
  noGap(H);
});
row('Grab the Reins mode 2 (AI seat op): sacrifices Hill Giant, 3 damage kills op2\'s Wind Drake; me\'s Gray Ogre untouched', () => {
  const H = mk({ me: ['Gray Ogre'], op: ['Grab the Reins', 'Hill Giant'], op2: ['Wind Drake'] }, { cards });
  H.put('op:Hill Giant'); H.put('me:Gray Ogre'); H.put('op2:Wind Drake');
  H.cast('op:Grab the Reins', { aim: 'op2:Wind Drake', modes: [1], pool: ['R', 'C', 'C', 'C'] });
  check('WHO: op2\'s Wind Drake died, me keeps Gray Ogre, op sacrificed Hill Giant', H.z('op2', 'graveyard').includes('Wind Drake') && has(H, 'me', 'Gray Ogre') && H.z('op', 'graveyard').includes('Hill Giant'), [H.z('op2', 'graveyard'), H.bf('me'), H.z('op', 'graveyard')]);
  noGap(H);
});

row('Osgir, the Reconstructor (AI seat op): {X}=4 exiles Solemn Simulacrum (mana value 4) from its graveyard, two token copies', () => {
  const H = mk({ me: ['Mind Stone'], op: ['Osgir, the Reconstructor', 'Solemn Simulacrum', 'Memnite'], op2: [] }, { cards });
  check('reading: no words part', words(H, 'Osgir, the Reconstructor').length === 0, words(H, 'Osgir, the Reconstructor'));
  H.put('op:Osgir, the Reconstructor'); for (const n of ['Solemn Simulacrum', 'Memnite']) H.G('op').move(H.find('op:' + n), 'graveyard'); H.G('me').move(H.find('me:Mind Stone'), 'graveyard');
  check('activated', H.activate('op:Osgir, the Reconstructor', 1, { pool: ['C', 'C', 'C', 'C'] }) === true);
  check('Solemn exiled, Memnite stays', H.z('op', 'exile').includes('Solemn Simulacrum') && H.z('op', 'graveyard').includes('Memnite'), [H.z('op', 'exile'), H.z('op', 'graveyard')]);
  check('two Solemn Simulacrum tokens for op', H.G('op').bf.filter(o => o.isToken && o.def.name === 'Solemn Simulacrum').length === 2, H.bf('op'));
  check('WHO: me\'s graveyard untouched, no token for me', H.z('me', 'graveyard').includes('Mind Stone') && !H.G('me').bf.some(o => o.isToken), H.bf('me'));
  noGap(H);
});
row('Osgir, the Reconstructor (AI seat op): only {2}: X=2, Mind Stone copied twice', () => {
  const H = mk({ me: [], op: ['Osgir, the Reconstructor', 'Solemn Simulacrum', 'Mind Stone'], op2: [] }, { cards });
  H.put('op:Osgir, the Reconstructor'); for (const n of ['Solemn Simulacrum', 'Mind Stone']) H.G('op').move(H.find('op:' + n), 'graveyard');
  check('activated', H.activate('op:Osgir, the Reconstructor', 1, { pool: ['C', 'C'] }) === true);
  check('Mind Stone exiled, two token copies; Solemn stays', H.z('op', 'exile').includes('Mind Stone') && H.G('op').bf.filter(o => o.isToken && o.def.name === 'Mind Stone').length === 2 && H.z('op', 'graveyard').includes('Solemn Simulacrum'), [H.z('op', 'exile'), H.bf('op')]);
  noGap(H);
});
row('Osgir, the Reconstructor: no artifact card in the graveyard: cannot be activated', () => {
  const H = mk({ me: [], op: ['Osgir, the Reconstructor', 'Hill Giant'], op2: [] }, { cards });
  H.put('op:Osgir, the Reconstructor'); H.G('op').move(H.find('op:Hill Giant'), 'graveyard');
  check('not activated', H.activate('op:Osgir, the Reconstructor', 1, { pool: ['C', 'C', 'C', 'C'] }) === null);
});

for (const [ctr, mana, ok] of [[3, 5, true], [3, 4, false], [0, 8, true], [8, 0, true]]) row(`Exploding Barrel with ${ctr} pressure counters and ${mana} mana: ${ok ? 'activated' : 'not enough'}`, () => {
  const H = mk({ me: ['Exploding Barrel'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  if (ctr === 3 && mana === 5) check('reading: no words part', words(H, 'Exploding Barrel').length === 0, words(H, 'Exploding Barrel'));
  H.put('me:Exploding Barrel'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre'); H.ref('me:Exploding Barrel').o.counters = { pressure: ctr };
  H.G('me').phase = 'main1';
  const r = H.activate('me:Exploding Barrel', 0, { pool: Array(mana).fill('C'), aim: 'op:Hill Giant' });
  check(ok ? 'activated' : 'not activated', ok ? r === true : r === null, r);
  if (ok) check('WHO: op\'s Hill Giant died, op2\'s Gray Ogre lives, the Barrel is sacrificed', H.z('op', 'graveyard').includes('Hill Giant') && has(H, 'op2', 'Gray Ogre') && H.z('me', 'graveyard').includes('Exploding Barrel'), [H.z('op', 'graveyard'), H.bf('op2'), H.z('me', 'graveyard')]);
  else check('nothing happened', has(H, 'me', 'Exploding Barrel') && has(H, 'op', 'Hill Giant'));
  noGap(H);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
