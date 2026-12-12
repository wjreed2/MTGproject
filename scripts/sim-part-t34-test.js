#!/usr/bin/env node
'use strict';
// Part test T34 (12 Dec: top-5000 cards): rows played on the three-seat table of scripts/sim-seat-harness.js (person's seat
// `me`, or every seat an AI with ai: true). Real cards; card rows + IR in scripts/fixtures/parts/t34-cards.json. Each block
// names the part and the reader that reads it.
//   chosen opponent's token   read/create_token.js who 'chosen_opp' (effects.js chooseOppNow; not a target)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t34-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const named = (H, s, re) => H.G(s).bf.filter(o => re.test(o.def.name));
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

// ── Sylvan Offering: "Choose an opponent. You and that player each create …" twice, each its own choice ─────────────────
console.log('chosen opponent\'s tokens: read/create_token.js who chosen_opp');
row('Sylvan Offering, person: two different opponents, one with hexproof (WHO)', () => {
  const H = mk({ me: ['Sylvan Offering'], op: ['Leyline of Sanctity'], op2: [] }, { cards });
  H.put('op:Leyline of Sanctity');
  H.ans.targets = { seq: ['player:' + H.G('op').seat, 'player:' + H.G('op2').seat] };
  H.cast('me:Sylvan Offering', { x: 3 });
  const tf = s => named(H, s, /^Treefolk$/), ew = s => named(H, s, /^Elf Warrior$/).length;
  check('Sylvan Offering: asked twice to choose an opponent', H.asked.filter(q => /Sylvan Offering: choose an opponent/.test(q)).length === 2, H.asked);
  check('Sylvan Offering: you get a 3/3 Treefolk and three Elf Warriors', tf('me').length === 1 && H.pt('me:Treefolk') === '3/3' && ew('me') === 3, [H.bf('me')]);
  check('Sylvan Offering: the hexproof opponent chosen first gets the 3/3 Treefolk only (not a target)', tf('op').length === 1 && H.G('op').chars(tf('op')[0]).power === 3 && ew('op') === 0, H.bf('op'));
  check('Sylvan Offering: the opponent chosen second gets the three Elf Warriors only', tf('op2').length === 0 && ew('op2') === 3, H.bf('op2'));
  check('Sylvan Offering: no gaps', H.skips().length === 0, H.skips());
});
row('Sylvan Offering, AI: one opponent gets each half', () => {
  const H = mk({ me: ['Sylvan Offering'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Sylvan Offering', { x: 2 });
  const tf = s => named(H, s, /^Treefolk$/).length, ew = s => named(H, s, /^Elf Warrior$/).length;
  check('Sylvan Offering (AI): you get a Treefolk and two Elf Warriors', tf('me') === 1 && ew('me') === 2, H.bf('me'));
  check('Sylvan Offering (AI): the opponents get one Treefolk and two Elf Warriors in all', tf('op') + tf('op2') === 1 && ew('op') + ew('op2') === 2, [H.bf('op'), H.bf('op2')]);
  check('Sylvan Offering (AI): no gaps', H.skips().length === 0, H.skips());
});

// ── mana another player adds: "A player of your choice adds {C}" / "Choose a player. That player adds …" ─────────────────
console.log('mana a chosen player adds: read/add_mana.js rd.to chosen (live/legal.js tapForMana; Game#sources: you)');
const L = require('../engine2/live/legal');
for (const [card, extra, opPool, own] of [['Victory Chimes', [], ['C'], ['C']], ['Spectral Searchlight', [], ['WUBRG'], null], ['Valleymaker', ['Forest'], ['G', 'G', 'G'], ['G', 'G', 'G']]]) {
  row(card + ': the person gives the mana to an opponent (WHO)', () => {
    const H = mk({ me: [card].concat(extra), op: [], op2: [] }, { cards });
    const o = H.put('me:' + card); for (const x of extra) H.put('me:' + x);
    const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); g.you.pool.length = 0; op.you.pool.length = 0; op2.you.pool.length = 0;
    H.ans.targets = 'player:' + op2.seat;
    const why = L.tapForMana(g, o);
    check(card + ': tapped by hand: the person is asked who adds it', why === null && H.asked.some(q => /choose a player who adds the mana/.test(q)), [why, H.asked]);
    check(card + ': the chosen opponent (seat 3) gets ' + opPool.join(''), JSON.stringify(op2.you.pool) === JSON.stringify(opPool), op2.you.pool);
    check(card + ': you and the other opponent get nothing', g.you.pool.length === 0 && op.you.pool.length === 0, [g.you.pool, op.you.pool]);
    check(card + ': tapped', o.tapped || o.zone !== 'battlefield', o.zone);
  });
  if (own) row(card + ': the person chooses themself', () => {
    const H = mk({ me: [card].concat(extra), op: [] }, { cards });
    const o = H.put('me:' + card); for (const x of extra) H.put('me:' + x);
    const g = H.G('me'); g.you.pool.length = 0; H.G('op').you.pool.length = 0;
    H.ans.targets = 'player:' + g.seat;
    L.tapForMana(g, o);
    check(card + ': yourself chosen: your pool gets ' + own.join(''), JSON.stringify(g.you.pool) === JSON.stringify(own) && H.G('op').you.pool.length === 0, [g.you.pool, H.G('op').you.pool]);
  });
}
row('Victory Chimes, AI: pays its own spell with the {C}', () => {
  const H = mk({ me: ['Victory Chimes', 'Sol Ring'], op: [] }, { ai: true, cards });
  H.put('me:Victory Chimes');
  const g = H.G('me'); const s = g.sources().find(x => x.obj.def.name === 'Victory Chimes');
  check('Victory Chimes (AI): a source of {C} for its own payments', !!s && JSON.stringify(s.units) === '["C"]', s && s.units);
  const ob = H.cast('me:Sol Ring', { noMana: true });
  check('Victory Chimes (AI): Sol Ring cast with it, Victory Chimes tapped', !!ob && H.bf('me').includes('Sol Ring') && H.bf('me').includes('Victory Chimes(T)'), H.bf('me'));
});

// ── Faramir, Prince of Ithilien: an opponent chosen at your end step; a delayed trigger at that player's next end step ──
console.log('chosen opponent, delayed end step: effects.js laterChosen (chooseOppNow)');
for (const [ai, attacker, chosen, want] of [[false, 'op2', 'op2', 'tokens'], [false, 'op', 'op2', 'draw'], [true, null, null, 'draw']]) {
  row(`Faramir (${ai ? 'AI' : 'person'}): ${attacker || 'nobody'} attacks, ${chosen || 'AI\'s pick'} chosen`, () => {
    const H = mk({ me: ['Faramir, Prince of Ithilien'], op: ['Hill Giant'], op2: ['Leyline of Sanctity', 'Gray Ogre'] }, { ai, cards });
    H.put('me:Faramir, Prince of Ithilien'); H.put('op:Hill Giant'); H.put('op2:Leyline of Sanctity'); H.put('op2:Gray Ogre');
    if (chosen) H.ans.targets = 'player:' + H.G(chosen).seat;
    H.turn('me', {});
    const hand0 = H.G('me').you.hand.length;
    H.turn('op', attacker === 'op' ? { attack: [['op:Hill Giant', 'me']] } : {});
    H.turn('op2', attacker === 'op2' ? { attack: [['op2:Gray Ogre', 'me']] } : {});
    const soldiers = named(H, 'me', /^Human Soldier$/).length, drew = H.G('me').you.hand.length - hand0;
    if (!ai) check('Faramir: the person is asked to choose an opponent (a hexproof one is offered: not a target)', H.asked.some(q => /Faramir, Prince of Ithilien: choose an opponent \{op \| op2\}/.test(q)), H.asked);
    if (want === 'tokens') check('Faramir: the chosen opponent attacked you: three 1/1 Human Soldiers, no card', soldiers === 3 && drew === 0 && H.pt('me:Human Soldier') === '1/1', [soldiers, drew]);
    else check('Faramir: the chosen opponent did not attack you: one card, no Soldiers', soldiers === 0 && drew === 1, [soldiers, drew]);
    check('Faramir: no Soldiers on the opponents\' side', named(H, 'op', /Human Soldier/).length + named(H, 'op2', /Human Soldier/).length === 0);
    check('Faramir: no gaps', H.skips().length === 0, H.skips());
  });
}

// ── reflexive triggers (603.12) the data lost: targets chosen after the action ─────────────────────────────────────────
console.log('reflexive "when you do": read/repeat_for_each.js whenDo (The Balrog of Moria), read/branch.js reflexCost (Minsc & Boo)');
for (const yes of [true, false]) row(`The Balrog of Moria dies, person ${yes ? 'exiles it' : 'declines'}`, () => {
  const H = mk({ me: ['The Balrog of Moria'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  const b = H.put('me:The Balrog of Moria'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  H.ans.may = yes;
  H.G('me').destroy(b); H.settle();
  const qs = H.asked.filter(q => /^may: The Balrog|^targets: Choose up to 1 target to exile/.test(q));
  check('The Balrog of Moria: asked to exile it before any target', /^may: The Balrog of Moria/.test(qs[0] || ''), H.asked);
  if (yes) {
    check('The Balrog of Moria: exiled, then one target per opponent chosen (after the exile)', qs.length === 3 && H.z('me', 'exile').includes('The Balrog of Moria'), qs);
    check('The Balrog of Moria: each opponent\'s creature exiled (WHO: one per opponent)', H.z('op', 'exile').includes('Hill Giant') && H.z('op2', 'exile').includes('Gray Ogre'), [H.bf('op'), H.bf('op2')]);
  } else {
    check('The Balrog of Moria: declined: no targets asked, it stays in the graveyard, nothing exiled', qs.length === 1 && H.z('me', 'graveyard').includes('The Balrog of Moria') && H.bf('op').includes('Hill Giant') && H.bf('op2').includes('Gray Ogre'), [qs, H.z('me', 'graveyard')]);
  }
  check('The Balrog of Moria: no gaps', H.skips().length === 0, H.skips());
});
row('The Balrog of Moria (AI): exiles it and an opposing creature of each opponent', () => {
  const H = mk({ me: ['The Balrog of Moria'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const b = H.put('me:The Balrog of Moria'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  H.G('me').destroy(b); H.settle();
  check('The Balrog of Moria (AI): itself, Hill Giant and Gray Ogre exiled; none of yours', H.z('me', 'exile').includes('The Balrog of Moria') && H.z('op', 'exile').includes('Hill Giant') && H.z('op2', 'exile').includes('Gray Ogre'), [H.z('me', 'exile'), H.bf('op'), H.bf('op2')]);
});
for (const [sac, dmg, drew] of [['Hill Giant', 3, 0], ['Boo', 1, 1]]) row(`Minsc & Boo −2, person sacrifices ${sac}`, () => {
  const H = mk({ me: ['Minsc & Boo, Timeless Heroes', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { cards });
  H.put('me:Minsc & Boo, Timeless Heroes'); H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  H.ans.sacrifice = sac;
  const hand0 = H.G('me').you.hand.length, l0 = H.G('op').you.life;
  H.activate('me:Minsc & Boo, Timeless Heroes', 1, { loyalty: true, aim: 'player:op' });
  const i = H.asked.findIndex(q => /^sacrifice: Minsc/.test(q)), j = H.asked.findIndex(q => /^any_target/.test(q));
  check('Minsc & Boo: the person chooses the creature, then the target (after the sacrifice)', i >= 0 && j > i, H.asked);
  check(`Minsc & Boo: ${sac} sacrificed`, H.z('me', 'graveyard').includes(sac) || (sac === 'Boo' && !H.bf('me').includes('Boo')), H.bf('me'));
  check(`Minsc & Boo: ${dmg} damage (its power) to the target opponent, the other untouched`, H.G('op').you.life === l0 - dmg && H.G('op2').you.life === 40, H.life());
  check(`Minsc & Boo: ${drew ? 'a Hamster: draw X (1)' : 'not a Hamster: no draw'}`, H.G('me').you.hand.length - hand0 === drew, H.G('me').you.hand.length - hand0);
  check('Minsc & Boo: loyalty 3 - 2 = 1', H.ctr('me:Minsc & Boo, Timeless Heroes', 'loyalty') === 1);
  check('Minsc & Boo: no gaps', H.skips().length === 0, H.skips());
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
