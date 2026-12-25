#!/usr/bin/env node
'use strict';
// Part test T143: cards whose only unread part was words:return_from_gy, words:counter_spell or words:prevent_damage, three
// seats (me, op, op2; scripts/sim-seat-harness.js). Shapes read:
//  - Soulshift N with the data's own "Soulshift N" trigger record (no reminder words): that record never ran (cards.js makes
//    one trigger per instance from the keyword); partsOf now skips it like a sunburst copy (def.rdKwSwap).
//  - "Counter target spell unless its controller pays {X}, where X is its mana value / <amount>" and "{N} for each <noun>"
//    (read/counter_spell.js unlessOf; effects.js counterTax 'mv' = the countered spell's mana value, X included).
//  - "Prevent … damage … to / by target <qualities> creature": creature types ("Cleric or Wizard", "tapped Merfolk or
//    Kithkin"), "with power N or greater", "with flying" (read/prevent_damage.js tgtWords; effects.js pvAdj).
// Card rows + IR: scripts/fixtures/parts/t143-cards.json (no DB).
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t143-cards.json').cards;
console.info = () => {};
const BASIC = ['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASIC.includes(n)).map(n => (n === 'Wind Drake' ? n + ' x2' : n));
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
let passed = 0, failed = 0;
const check = (label, cond, detail) => { if (cond) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log('  ✗ ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };
const fresh = () => mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
const gy = (H, s, n) => H.G(s).you.graveyard.some(o => o.def.name === n);
const inHand = (H, s, n) => H.G(s).you.hand.some(o => o.def.name === n);
const onBf = (H, s, n) => H.G(s).bf.find(o => o.def.name === n);
const toGy = (H, s, n) => { const o = H.find(s + ':' + n); H.G(s).move(o, 'graveyard'); return o; };
const lands = (H, s, n, k) => { for (let i = 0; i < k; i++) H.put(s + ':' + n); };
// seat d casts Hill Giant ({3}{R}) holding it on the stack; seat a answers with a counter (respondWith gives a its mana);
// d's own lands on the battlefield pay the tax
const counterRow = (H, a, d, card, o) => { H.respondWith(a, card, o); H.cast(d + ':' + ((o && o.spell) || 'Hill Giant'), { hold: true, pool: ['R', 'R', 'R', 'R'] }); H.settle(); };

for (const a of S) {
  const d = NX[a], e = NX[d];
  console.log('seat ' + a);
  // ── Soulshift ──
  { const H = fresh(); const k = H.put(a + ':Kami of Lunacy'); toGy(H, a, 'Kami of the Waning Moon'); toGy(H, d, 'Hundred-Talon Kami');
    H.G(a).sacrifice(k); H.settle();
    check('Kami of Lunacy (soulshift 5) dies: Kami of the Waning Moon (Spirit, mv 3) comes back from ' + a + "'s graveyard to hand", inHand(H, a, 'Kami of the Waning Moon') && !gy(H, a, 'Kami of the Waning Moon'), H.log(/Soulshift|Waning|Lunacy/, 6));
    check('Kami of Lunacy itself stays in the graveyard (it is the one that died)', gy(H, a, 'Kami of Lunacy'));
    check(d + "'s Spirit (Hundred-Talon Kami) is not taken (\"from your graveyard\")", gy(H, d, 'Hundred-Talon Kami') && !inHand(H, a, 'Hundred-Talon Kami')); }
  { const H = fresh(); const k = H.put(a + ':Gibbering Kami'); toGy(H, a, 'Kami of Lunacy');
    H.G(a).sacrifice(k); H.settle();
    check('Gibbering Kami (soulshift 3) dies: Kami of Lunacy (mana value 6) is not returned', gy(H, a, 'Kami of Lunacy') && !inHand(H, a, 'Kami of Lunacy')); }
  { const H = fresh(); const k = H.put(a + ':Forked-Branch Garami'); toGy(H, a, 'Kami of the Waning Moon'); toGy(H, a, 'Gibbering Kami');
    H.G(a).sacrifice(k); H.settle();
    check('Forked-Branch Garami (soulshift 4, soulshift 4) dies: two Spirits come back (one trigger each)', inHand(H, a, 'Kami of the Waning Moon') && inHand(H, a, 'Gibbering Kami'), H.log(/Soulshift|return/i, 6)); }
  { const H = fresh(); const k = H.put(a + ':Harbinger of Spring'); toGy(H, a, 'Grizzly Bears');
    H.G(a).sacrifice(k); H.settle();
    check('Harbinger of Spring dies with only a non-Spirit in the graveyard: nothing returns', gy(H, a, 'Grizzly Bears') && H.G(a).you.hand.length === 0, H.z(a, 'hand')); }

  for (const n of ['Body of Jukai', 'Crawling Filth', 'Hundred-Talon Kami', 'Kami of the Palace Fields', 'Venerable Kumo', 'Vine Kami', 'Torii Watchward']) {
    const H = fresh(); const k = H.put(a + ':' + n); toGy(H, a, 'Kami of the Waning Moon'); toGy(H, e, 'Gibbering Kami');
    H.G(a).sacrifice(k); H.settle();
    check(n + ' dies: its soulshift returns Kami of the Waning Moon to ' + a + "'s hand, not " + e + "'s Spirit", inHand(H, a, 'Kami of the Waning Moon') && gy(H, e, 'Gibbering Kami') && H.G(a).you.hand.length === 1, [H.z(a, 'hand'), H.log(/soulshift|return/i, 4)]);
  }
  // ── counter unless pays a counted amount ──
  { const H = fresh(); H.put(a + ':Prodigal Sorcerer'); lands(H, d, 'Mountain', 2);
    counterRow(H, a, d, "Ixidor's Will");
    check("Ixidor's Will with one Wizard ({2}): " + d + ' with two lands pays; Hill Giant resolves and both lands are tapped', !!onBf(H, d, 'Hill Giant') && H.G(d).bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 2, H.log(/Ixidor|Hill Giant|pay/i, 6)); }
  { const H = fresh(); lands(H, d, 'Mountain', 1);
    counterRow(H, a, d, "Ixidor's Will");
    check("Ixidor's Will with no Wizard on the battlefield: tax 0, Hill Giant resolves", !!onBf(H, d, 'Hill Giant'), H.log(/Ixidor|Hill Giant|pay/i, 6)); }
  { const H = fresh(); for (const n of ['Shock', 'Divination']) H.put(a + ':' + n, 'hand'); lands(H, d, 'Mountain', 5);
    counterRow(H, a, d, 'Rites of Refusal');
    const disc = 2 - H.G(a).you.hand.filter(o => /^(Shock|Divination)$/.test(o.def.name)).length;
    check('Rites of Refusal: ' + a + ' discards ' + disc + ' card(s); the tax is {3} per card and ' + d + ' (five lands) pays only if it is 5 or less', disc * 3 > 5 ? gy(H, d, 'Hill Giant') : !!onBf(H, d, 'Hill Giant'), [disc, H.log(/Rites|discard|Hill Giant|pay/i, 8)]);
    check('the log names the tax as {3} times the cards discarded', H.log(new RegExp('pays? \\{' + (disc * 3) + '\\}|does not pay \\{?' + (disc * 3)), 20).length > 0 || disc === 0, H.log(/pay/i, 4)); }
  { const H = fresh(); lands(H, d, 'Mountain', 3);
    counterRow(H, a, d, 'Rethink');
    check('Rethink ({X} = its mana value, 4): ' + d + ' with three lands cannot pay, Hill Giant countered', gy(H, d, 'Hill Giant'), H.log(/Rethink|Hill Giant|pay/i, 6)); }
  { const H = fresh(); lands(H, d, 'Mountain', 4);
    counterRow(H, a, d, 'Rethink');
    check('Rethink: with four lands ' + d + ' pays {4}; Hill Giant resolves', !!onBf(H, d, 'Hill Giant'), H.log(/Rethink|Hill Giant|pay/i, 6)); }
  { const H = fresh(); H.put(a + ':Craw Wurm'); H.put(e + ':Shivan Dragon'); lands(H, d, 'Mountain', 5);
    counterRow(H, a, d, 'Spell Rupture');
    check('Spell Rupture ({X} = greatest power among ' + a + "'s creatures, Craw Wurm 6; " + e + "'s Shivan Dragon not counted): five lands cannot pay", gy(H, d, 'Hill Giant'), H.log(/Rupture|Hill Giant|pay/i, 6)); }
  { const H = fresh(); H.put(a + ':Craw Wurm'); lands(H, d, 'Mountain', 6);
    counterRow(H, a, d, 'Spell Rupture');
    check('Spell Rupture: six lands pay {6}; Hill Giant resolves', !!onBf(H, d, 'Hill Giant'), H.log(/Rupture|Hill Giant|pay/i, 6)); }
  { const H = fresh(); H.put(a + ':Prodigal Sorcerer'); H.put(e + ':Prodigal Sorcerer'); lands(H, d, 'Mountain', 3);
    counterRow(H, a, d, "Ixidor's Will");
    check("Ixidor's Will ({2} for each Wizard on the battlefield: two, any controller = {4}): three lands cannot pay", gy(H, d, 'Hill Giant'), H.log(/Ixidor|Hill Giant|pay/i, 6)); }
  { const H = fresh(); for (const n of ['Shock', 'Divination', 'Fireball']) H.put(a + ':' + n, 'hand'); lands(H, d, 'Mountain', 2);
    counterRow(H, a, d, 'Oppressive Will');
    check('Oppressive Will ({1} for each card in ' + a + "'s hand: 3 after it is cast): two lands cannot pay", gy(H, d, 'Hill Giant'), [H.z(a, 'hand'), H.log(/Oppressive|Hill Giant|pay/i, 6)]); }
  { const H = fresh(); H.put(a + ':In the Eye of Chaos'); lands(H, d, 'Mountain', 1); H.G(d).bf.filter(o => o.def.name === 'Mountain').forEach(o => { o.tapped = true; });
    H.cast(d + ':Shock', { aim: 'player:' + e, pool: ['R'] });
    check('In the Eye of Chaos: ' + d + "'s Shock (instant, mv 1) is countered when " + d + ' cannot pay {1}', gy(H, d, 'Shock') && H.G(e).you.life === 40, [H.life(), H.log(/Eye|Shock|pay/i, 6)]); }
  { const H = fresh(); H.put(a + ':In the Eye of Chaos'); lands(H, d, 'Mountain', 1);
    H.cast(d + ':Shock', { aim: 'player:' + e, pool: ['R'] });
    check('In the Eye of Chaos: with an untapped land ' + d + ' pays {1} and Shock deals 2', H.G(e).you.life === 38, [H.life(), H.log(/Eye|Shock|pay/i, 6)]); }
  { const H = fresh(); H.put(a + ':In the Eye of Chaos'); lands(H, d, 'Mountain', 0);
    H.cast(d + ':Hill Giant', { pool: ['R', 'R', 'R', 'R'] });
    check('In the Eye of Chaos ignores a creature spell (Hill Giant resolves)', !!onBf(H, d, 'Hill Giant')); }

  // ── prevent damage to / by a qualified target creature (damage dealt straight by Game#damageCreature from d's Hill Giant) ──
  const hurt = (H, s, o, n) => { const src = H.find(d + ':Hill Giant', ['battlefield']) || onBf(H, d, 'Hill Giant') || H.put(d + ':Hill Giant'); return (o.home || H.G(s)).damageCreature(o, n, src); };
  // (the shields last "this turn": every row stays on a's turn, keepTurn)
  { const H = fresh(); H.t.active = H.G(a); const w = H.put(a + ':Craw Wurm'); H.put(a + ':Godtoucher'); H.put(a + ':Kithkin Healer');
    check('Godtoucher is activated (Craw Wurm, power 6, is the one legal target among ' + a + "'s creatures)", H.activate(a + ':Godtoucher', 0, { pool: ['W', 'W'], keepTurn: true }) === true);
    check('4 damage to that Craw Wurm is prevented (0 marked)', hurt(H, a, w, 4) === 0 && !(w.damage > 0), [w.damage, H.log(/prevent/i, 3)]);
    const k = onBf(H, a, 'Kithkin Healer'); check('Kithkin Healer (power 1, not a legal target) takes its damage', hurt(H, a, k, 1) === 1); }
  { const H = fresh(); H.t.active = H.G(a); H.put(a + ':Godtoucher'); H.put(a + ':Kithkin Healer');
    const r = H.activate(a + ':Godtoucher', 0, { pool: ['W', 'W'], keepTurn: true });
    check('Godtoucher with no creature of power 5 or greater: no shield on anything', !H.log(/next|prevented/i).some(x => /Kithkin|Godtoucher/.test(x)) , [r, H.log(/Godtoucher|prevent/i, 4)]); }
  { const H = fresh(); H.t.active = H.G(a); const wm = H.put(a + ':Wandering Mage'); H.put(a + ':Hill Giant');
    check("Wandering Mage's {U} ability: the shield goes on a Cleric or Wizard (Wandering Mage itself), never Hill Giant", H.activate(a + ':Wandering Mage', 1, { pool: ['U'], keepTurn: true }) === true && H.log(/next 1 damage to Wandering Mage/).length > 0, H.log(/prevent/i, 3));
    check('2 damage to Wandering Mage: 1 is prevented, 1 marked', hurt(H, a, wm, 2) === 1, wm.damage); }
  { const H = fresh(); H.t.active = H.G(a); const m = H.put(a + ':Merfolk of the Pearl Trident'); m.tapped = true; H.put(a + ':Wellgabber Apothecary'); H.put(a + ':Kithkin Healer');
    check('Wellgabber Apothecary is activated with a tapped Merfolk out', H.activate(a + ':Wellgabber Apothecary', 0, { aim: a + ':Merfolk of the Pearl Trident', pool: ['W', 'W'], keepTurn: true }) === true);
    check('3 damage to the tapped Merfolk is prevented', hurt(H, a, m, 3) === 0 && !!onBf(H, a, 'Merfolk of the Pearl Trident'), H.log(/prevent/i, 3)); }
  { const H = fresh(); H.t.active = H.G(a); const m = H.put(a + ':Merfolk of the Pearl Trident'); H.put(a + ':Wellgabber Apothecary'); const kh = H.put(a + ':Kithkin Healer');
    H.activate(a + ':Wellgabber Apothecary', 0, { pool: ['W', 'W'], keepTurn: true });
    check('an UNTAPPED Merfolk and an untapped Kithkin are no legal targets: the Merfolk takes its damage', hurt(H, a, m, 1) === 1 && hurt(H, a, kh, 1) === 1, H.log(/prevent|Wellgabber/i, 4)); }
  { const H = fresh(); H.t.active = H.G(d); const sa = H.put(d + ':Serra Angel'); const wd = H.put(d + ':Wind Drake'); H.put(a + ':Songstitcher');
    sa.attacking = true;
    check('Songstitcher is activated on ' + d + "'s turn with " + d + "'s attacking Serra Angel (flying)", H.activate(a + ':Songstitcher', 0, { pool: ['W', 'W'], keepTurn: true }) === true, H.log(/Songstitcher|prevent/i, 4));
    const tgt = H.put(a + ':Craw Wurm');
    check("Serra Angel's combat damage to " + a + "'s Craw Wurm is prevented", H.G(a).damageCreature(tgt, 4, sa, { combat: true }) === 0, H.log(/prevent/i, 3));
    check('Wind Drake (flying, not attacking) still deals its combat damage', H.G(a).damageCreature(tgt, 2, wd, { combat: true }) === 2); }
  { const H = fresh(); H.put(d + ':Serra Angel'); H.put(a + ':Songstitcher');
    check('Songstitcher is not activated when no creature with flying is attacking', H.activate(a + ':Songstitcher', 0, { pool: ['W', 'W'] }) === null); }
}
// Rites of Refusal as the person (seat me, which the harness makes the human seat): the discards are the person's choice and
// the tax counts them; op and op2 each the caster of the countered spell
for (const d of ['op', 'op2']) {
  console.log('person me vs ' + d);
  { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); for (const n of ['Shock', 'Divination']) H.put('me:' + n, 'hand'); lands(H, d, 'Mountain', 5);
    H.ans = { discard: ['Shock', 'Divination'] }; counterRow(H, 'me', d, 'Rites of Refusal');
    check('discarding two: tax {6}; ' + d + ' (five lands) does not pay and Hill Giant is countered', gy(H, 'me', 'Shock') && gy(H, 'me', 'Divination') && gy(H, d, 'Hill Giant') && H.log(/does not pay \{6\}/).length > 0, H.log(/discard|pay|Hill/i, 6)); }
  { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); for (const n of ['Shock', 'Divination']) H.put('me:' + n, 'hand'); lands(H, d, 'Mountain', 5);
    H.ans = { discard: ['Shock'] }; counterRow(H, 'me', d, 'Rites of Refusal');
    check('discarding one: tax {3}; ' + d + ' pays it and Hill Giant resolves', gy(H, 'me', 'Shock') && inHand(H, 'me', 'Divination') && !!onBf(H, d, 'Hill Giant') && H.G(d).bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 3, H.log(/discard|pay|Hill/i, 6)); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
