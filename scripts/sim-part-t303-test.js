#!/usr/bin/env node
'use strict';
// Part test T303 (14 Dec, silent faults in verified cards that players have in their decks, continued from T299), rows played on
// the three-seat table of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t303-cards.json.
//   shares a type    read/pump.js nOnObj + filter.js quantity: "<each creature / enchanted / equipped creature> gets +1/+1 for
//                    each other creature … that shares a creature type with it" counts on the creature pumped (Coat of Arms,
//                    Alpha Status, Stoneforge Masterwork) (before: Coat recorded a gap in play only; Alpha Status and
//                    Stoneforge Masterwork counted 0, silently)
//   half life        read/amount.js 'oppsHalfLife': "Anya gets +3/+3 for each opponent whose life total is less than half their
//                    starting life total" (before: counted as permanents, 0, silently)
//   that creature    filter.js quantity: "sacrifice another creature … X is that creature's power" with nothing to sacrifice is 0
//                    (Disciple of Bolas) (before: the source's own power: 2 life and 2 cards for nothing, silently)
//   that many        effects.js thatManyNext: "Return up to three target land cards … Create that many …" (Vengeful Regrowth),
//                    "exile all creatures you control. Then create that many 5/5 Dragons" (Day of the Dragons) count what the
//                    step before moved (before: 'token count: that many' gap, no tokens)
//   they control     read/amount.js tpAmong: "Target player gains X life, where X is the greatest power among creatures they
//                    control" (Inscription of Abundance) counts the target player's creatures (before: a gap, no life)
//   plural subject   read/pump.js plural: "Attacking creatures you control get +X/+X" filed with no 'all' (Jazal Goldmane) pumps
//                    every one of them (before: one creature chosen as a target, silently)
//   it gains         read/grant_keyword.js: a grant filed with no words and no object whose sentence says "it / that creature
//                    gains <kw>" after a target (Coercive Recruiter: "gain control of target creature … Until end of turn, it gains
//                    haste") goes to that creature (before: the source gained haste, silently)
//   its controller   effects.js dmgPlayerRef evt_ctl: "Destroy target creature. If you control an artifact, ~ deals 3 damage to that
//                    creature's controller" (Unlicensed Disintegration): a spell has no event object, the player is the
//                    controller of what the step before destroyed (before: 'damage: no player' gap, nobody took damage)
//   detectors        scripts/playtest-card-lock.js manaCostGaps: a mana ability Game#sources leaves out ('mana ability with an
//                    extra cost (unused)': Lion's Eye Diamond's "Discard your hand"; Molten Slagheap's until T319) was a gap found only while playing:
//                    words:add_mana
const path = require('path');
const { mk } = require('./sim-seat-harness');
const L = require('./playtest-card-lock');
const cards = require(path.join(__dirname, 'fixtures/parts/t303-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

console.log('Coat of Arms / Alpha Status / Stoneforge Masterwork: for each other creature that shares a creature type with it');
row('Coat of Arms', () => {
  const H = mk({ me: ['Coat of Arms', 'Llanowar Elves', 'Elvish Mystic', 'Walking Corpse'], op: ['Llanowar Elves'], op2: ['Walking Corpse'] }, { ai: true, cards });
  for (const s of ['me:Llanowar Elves', 'me:Elvish Mystic', 'me:Walking Corpse', 'op:Llanowar Elves', 'op2:Walking Corpse', 'me:Coat of Arms']) H.put(s);
  check('Coat: my Elves count the two other Elves (one an opponent\'s): 3/3', H.pt('me:Llanowar Elves') === '3/3' && H.pt('me:Elvish Mystic') === '3/3', [H.pt('me:Llanowar Elves'), H.pt('me:Elvish Mystic')]);
  check('Coat: the opponent\'s Elf gets it too (each creature): 3/3', H.pt('op:Llanowar Elves') === '3/3', H.pt('op:Llanowar Elves'));
  check('Coat: the two Zombies on different seats count each other: 3/3 each', H.pt('me:Walking Corpse') === '3/3' && H.pt('op2:Walking Corpse') === '3/3', [H.pt('me:Walking Corpse'), H.pt('op2:Walking Corpse')]);
  check('Coat: no gap', !H.skips().length, H.skips());
  H.G('op').move(H.ref('op:Llanowar Elves').o, 'graveyard'); H.settle();
  check('Coat: the opponent\'s Elf gone, my Elves 2/2', H.pt('me:Llanowar Elves') === '2/2', H.pt('me:Llanowar Elves'));
});
row('Alpha Status', () => {
  const H = mk({ me: ['Alpha Status', 'Llanowar Elves', 'Elvish Mystic', 'Walking Corpse'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  for (const s of ['me:Llanowar Elves', 'me:Elvish Mystic', 'me:Walking Corpse', 'op:Llanowar Elves']) H.put(s);
  H.G('me').move(H.find('me:Alpha Status'), 'battlefield', { attachTo: H.ref('me:Llanowar Elves').o }); H.settle();
  check('Alpha Status: attached to my Elves', (H.ref('me:Alpha Status').o.attachedTo || {}).def && H.ref('me:Alpha Status').o.attachedTo.def.name === 'Llanowar Elves');
  check('Alpha Status: +2/+2 for each other Elf on the battlefield (mine and the opponent\'s): 5/5', H.pt('me:Llanowar Elves') === '5/5', H.pt('me:Llanowar Elves'));
  check('Alpha Status: the other Elf is not pumped', H.pt('me:Elvish Mystic') === '1/1' && H.pt('op:Llanowar Elves') === '1/1', [H.pt('me:Elvish Mystic'), H.pt('op:Llanowar Elves')]);
});
row('Stoneforge Masterwork', () => {
  const H = mk({ me: ['Stoneforge Masterwork', 'Llanowar Elves', 'Elvish Mystic', 'Walking Corpse'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  for (const s of ['me:Llanowar Elves', 'me:Elvish Mystic', 'me:Walking Corpse', 'op:Llanowar Elves', 'me:Stoneforge Masterwork']) H.put(s);
  check('Masterwork: equip', H.activate('me:Stoneforge Masterwork', 0, { aim: 'me:Llanowar Elves', pool: ['C', 'C'] }) === true);
  check('Masterwork: +1/+1 for each other Elf YOU control only: 2/2', H.pt('me:Llanowar Elves') === '2/2', H.pt('me:Llanowar Elves'));
});

console.log('Anya, Merciless Angel: +3/+3 for each opponent below half their starting life');
row('Anya', () => {
  const H = mk({ me: ['Anya, Merciless Angel'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Anya, Merciless Angel');
  check('Anya: no opponent low: 4/4', H.pt('me:Anya, Merciless Angel') === '4/4', H.pt('me:Anya, Merciless Angel'));
  H.G('op').you.life = 19; H.G('me').dirty();
  check('Anya: one opponent at 19 (of 40): 7/7', H.pt('me:Anya, Merciless Angel') === '7/7', H.pt('me:Anya, Merciless Angel'));
  H.G('me').you.life = 5; H.G('me').dirty();
  check('Anya: her controller\'s own low life does not count: 7/7', H.pt('me:Anya, Merciless Angel') === '7/7', H.pt('me:Anya, Merciless Angel'));
  H.G('op2').you.life = 20; H.G('me').dirty();
  check('Anya: exactly half is not less than half: 7/7', H.pt('me:Anya, Merciless Angel') === '7/7', H.pt('me:Anya, Merciless Angel'));
  H.G('op2').you.life = 10; H.G('me').dirty();
  check('Anya: both opponents low: 10/10', H.pt('me:Anya, Merciless Angel') === '10/10', H.pt('me:Anya, Merciless Angel'));
  check('Anya: no gap', !H.skips().length, H.skips());
});

console.log('Disciple of Bolas: X is the sacrificed creature\'s power');
row('Disciple of Bolas', () => {
  const H = mk({ me: ['Disciple of Bolas', 'Gray Merchant of Asphodel'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Gray Merchant of Asphodel'); const life0 = H.G('me').you.life, hand0 = H.G('me').you.hand.length;
  H.cast('me:Disciple of Bolas');
  check('Disciple: the Merchant (power 2) was sacrificed', H.G('me').you.graveyard.some(o => o.def.name === 'Gray Merchant of Asphodel'));
  check('Disciple: 2 life and 2 cards', H.G('me').you.life - life0 === 2 && H.G('me').you.hand.length - hand0 === 2, [H.G('me').you.life - life0, H.G('me').you.hand.length - hand0]);
});
row('Disciple of Bolas, nothing to sacrifice', () => {
  const H = mk({ me: ['Disciple of Bolas'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('op:Walking Corpse'); const life0 = H.G('me').you.life, hand0 = H.G('me').you.hand.length;
  H.cast('me:Disciple of Bolas');
  check('Disciple (alone): no life, no cards (no "that creature"; not its own power)', H.G('me').you.life === life0 && H.G('me').you.hand.length === hand0, [H.G('me').you.life - life0, H.G('me').you.hand.length - hand0]);
  check('Disciple (alone): it stays, the opponent\'s creature stays', H.ref('me:Disciple of Bolas').o && H.ref('op:Walking Corpse').o);
});

console.log('Vengeful Regrowth: create that many tokens (the lands returned)');
row('Vengeful Regrowth', () => {
  const H = mk({ me: ['Vengeful Regrowth', 'Forest', 'Island', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  for (const c of ['Forest', 'Island', 'Plains']) H.put('me:' + c, 'graveyard');
  H.cast('me:Vengeful Regrowth');
  const bf = H.bf('me');
  check('Regrowth: three lands back tapped', ['Forest(T)', 'Island(T)', 'Plains(T)'].every(x => bf.includes(x)), bf);
  check('Regrowth: three Plant Warrior tokens', bf.filter(x => /^Plant Warrior/.test(x)).length === 3, bf);
  check('Regrowth: no gap', !H.skips().length, H.skips());
});
row('Vengeful Regrowth, one land', () => {
  const H = mk({ me: ['Vengeful Regrowth', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Forest', 'graveyard');
  H.cast('me:Vengeful Regrowth');
  check('Regrowth (1): one land, one token', H.bf('me').filter(x => /^Plant Warrior/.test(x)).length === 1, H.bf('me'));
});

row('Day of the Dragons', () => {
  const H = mk({ me: ['Day of the Dragons', 'Walking Corpse', 'Llanowar Elves'], op: ['Grizzly Bears', 'Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('me:Walking Corpse'); H.put('me:Llanowar Elves'); H.put('op:Walking Corpse');
  H.cast('me:Day of the Dragons');
  const bf = H.bf('me');
  check('Day of the Dragons: my two creatures exiled, two Dragons', bf.filter(x => x === 'Dragon').length === 2 && !bf.includes('Walking Corpse') && !bf.includes('Llanowar Elves'), bf);
  check('Day of the Dragons: the opponent\'s creature stays', !!H.ref('op:Walking Corpse').o, H.bf('op'));
  check('Day of the Dragons: no gap', !H.skips().length, H.skips());
});

console.log('Inscription of Abundance: target player gains X life, X = the greatest power among creatures they control');
row('Inscription, an opponent', () => {
  const H = mk({ me: ['Inscription of Abundance', 'Krenko, Mob Boss'], op: ['Walking Corpse', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('me:Krenko, Mob Boss'); H.put('op:Walking Corpse'); H.put('op:Llanowar Elves');
  const l0 = H.life();
  H.cast('me:Inscription of Abundance', { modes: [1], aim: 'player:op' });
  check('Inscription: the chosen opponent gains 2 (its Walking Corpse), nobody else', H.life() === 'me=40 op=42 op2=40', [l0, H.life()]);
  check('Inscription: no gap', !H.skips().length, H.skips());
});
row('Inscription, yourself', () => {
  const H = mk({ me: ['Inscription of Abundance', 'Krenko, Mob Boss'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('me:Krenko, Mob Boss'); H.put('op:Walking Corpse');
  H.cast('me:Inscription of Abundance', { modes: [1], aim: 'player:me' });
  check('Inscription (me): I gain 3 (my Krenko), the opponents nothing', H.life() === 'me=43 op=40 op2=40', H.life());
});

console.log('Jazal Goldmane: attacking creatures you control get +X/+X');
row('Jazal Goldmane', () => {
  const H = mk({ me: ['Jazal Goldmane', 'Walking Corpse', 'Memnite', 'Llanowar Elves'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  for (const s of ['me:Jazal Goldmane', 'me:Walking Corpse', 'me:Memnite', 'me:Llanowar Elves', 'op:Grizzly Bears']) H.put(s);
  const att = [H.ref('me:Walking Corpse').o, H.ref('me:Memnite').o]; for (const o of att) o.attacking = true;
  H.G('me').combat = { attackers: att.slice(), declared: att.slice(), index: 1 }; H.G('me').dirty();
  check('Jazal: activate', H.activate('me:Jazal Goldmane', 0, { pool: ['W', 'W', 'C', 'C', 'C'] }) === true);
  check('Jazal: each attacking creature gets +2/+2 (two attackers)', H.pt('me:Walking Corpse') === '4/4' && H.pt('me:Memnite') === '3/3', [H.pt('me:Walking Corpse'), H.pt('me:Memnite')]);
  check('Jazal: a creature not attacking, and an opponent\'s, get nothing', H.pt('me:Llanowar Elves') === '1/1' && H.pt('op:Grizzly Bears') === '2/2', [H.pt('me:Llanowar Elves'), H.pt('op:Grizzly Bears')]);
});

console.log('Coercive Recruiter: gain control of target creature, untap it, it gains haste');
row('Coercive Recruiter', () => {
  const H = mk({ me: ['Coercive Recruiter'], op: ['Walking Corpse'], op2: ['Llanowar Elves'] }, { ai: true, cards });
  H.put('op:Walking Corpse'); H.put('op2:Llanowar Elves'); H.ref('op:Walking Corpse').o.tapped = true;
  H.cast('me:Coercive Recruiter', { aim: 'op:Walking Corpse' });
  const c = H.ref('me:Walking Corpse').o;
  check('Recruiter: I control the Walking Corpse, untapped', !!c && !c.tapped, H.bf('me'));
  check('Recruiter: the stolen creature has haste', H.kws('me:Walking Corpse').includes('haste'), H.kws('me:Walking Corpse'));
  check('Recruiter: the Recruiter itself has no haste', !H.kws('me:Coercive Recruiter').includes('haste'), H.kws('me:Coercive Recruiter'));
  check('Recruiter: the other opponent\'s creature untouched', H.ref('op2:Llanowar Elves').o && !H.kws('op2:Llanowar Elves').includes('haste'));
});

console.log('Unlicensed Disintegration: 3 damage to that creature\'s controller');
row('Unlicensed Disintegration', () => {
  const H = mk({ me: ['Unlicensed Disintegration', 'Sol Ring'], op: ['Walking Corpse'], op2: ['Llanowar Elves'] }, { ai: true, cards });
  H.put('me:Sol Ring'); H.put('op:Walking Corpse'); H.put('op2:Llanowar Elves');
  H.cast('me:Unlicensed Disintegration', { aim: 'op2:Llanowar Elves' });
  check('Unlicensed: the Elves destroyed', !H.ref('op2:Llanowar Elves').o, H.bf('op2'));
  check('Unlicensed: its controller (op2) takes 3, nobody else', H.life() === 'me=40 op=40 op2=37', H.life());
  check('Unlicensed: no gap', !H.skips().length, H.skips());
});
row('Unlicensed Disintegration, no artifact', () => {
  const H = mk({ me: ['Unlicensed Disintegration'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('op:Walking Corpse');
  H.cast('me:Unlicensed Disintegration', { aim: 'op:Walking Corpse' });
  check('Unlicensed (no artifact): destroyed, no damage', !H.ref('op:Walking Corpse').o && H.life() === 'me=40 op=40 op2=40', [H.bf('op'), H.life()]);
});

console.log('Lock detectors: gaps found only while playing');
row('detectors', () => {
  // (T319: the storage lands' "Remove X storage counters: Add X mana" is now a source of its own, Game#manaVary, with no gap; the
  // detector stays proven on a cost Game#sources still leaves out: Benthic Explorers' "Untap a tapped land an opponent controls" (c5c34c: Jetfire's
  // "Target player adds …" is an activated ability now, not a mana ability); T326: Lion's Eye Diamond's "Discard your hand" is now a source, Game#manaExtra discard_hand;
  // T326: Oasis Ritualist's "Exert this creature" is paid as the mana is used now)
  // (c5c34c: Benthic Explorers is read now, Game#manaVary untap_opp_land; no real card is left with such a cost, so the sentinel is its
  // ability with the cost turned to "Untap a tapped artifact an opponent controls", a cost no reader reads)
  const JF = 'Benthic Explorers';
  const fake = d => Object.assign(Object.create(Object.getPrototypeOf(d)), d, { manaAbilities: d.manaAbilities.map(r => Object.assign({}, r, { a: Object.assign({}, r.a, { cost: Object.assign({}, r.a.cost, { other: 'Untap a tapped artifact an opponent controls' }), text: String(r.a.text).replace('tapped land', 'tapped artifact') }) })) });
  const H = mk({ me: ['Molten Slagheap', 'Dreadship Reef', 'Izzet Signet', 'Gilded Goose', 'Coat of Arms', JF], op: [], op2: [] }, { ai: true, cards });
  { const u = L.useGaps(H.def(JF)); check('Benthic Explorers itself: no use gap (read)', !u.length, u); }
  { const u = L.useGaps(fake(H.def(JF))); check("the artifact-untap variant: words:add_mana (an extra cost no reader reads)", u.some(x => x.part === 'words:add_mana' && /extra cost/.test(x.reason)), u); }
  for (const n of ['Molten Slagheap', 'Dreadship Reef', 'Izzet Signet', 'Gilded Goose', 'Coat of Arms']) { const u = L.useGaps(H.def(n)); check(n + ': no use gap', !u.length, u); }
  const H2 = mk({ me: [JF], op: [], op2: [] }, { ai: true, cards });
  { const o = H2.put('me:' + JF); o.sick = false; o.def = fake(o.def); } H2.G('me').sources();
  check("the artifact-untap variant: play records the same gap", H2.skips().some(x => /mana ability with an extra cost/.test(x)), H2.skips());
  const H3 = mk({ me: ['Molten Slagheap'], op: [], op2: [] }, { ai: true, cards });
  const ms = H3.put('me:Molten Slagheap'); ms.counters = { storage: 2 };
  const src = H3.G('me').sources().filter(x => x.obj === ms);
  check('Molten Slagheap: a source for its X, no gap', src.length >= 1 && !H3.skips().length, [src.map(x => x.units), H3.skips()]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
