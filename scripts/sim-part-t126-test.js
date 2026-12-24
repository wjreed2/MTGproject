#!/usr/bin/env node
'use strict';
// Part test T126 (12 Dec): cards whose every part was verified and only the reading check held back. Each block clears one
// reading flag by rule (a reader or a handler that reads the wording, and the check that knows it) and plays the cards on the
// three-seat table of scripts/sim-seat-harness.js (the person's seat `me`, or every seat an AI with ai: true). Card rows + IR in
// scripts/fixtures/parts/t126-cards.json.
//   reflexive pay             read/branch.js payWhen ("you may pay {N}. When you do, <target>" filed as a branch on the payment)
//   attacked player           read/damage.js player 'attacked' ("the player or planeswalker it's / that creature is attacking")
//   the targeting player      effects.js aimerOpp (becomes_target: "that player" = whose spell or ability it was)
//   that player picks         read/exile.js chooser 'owner' by clause (Graveyard Shovel); effects.js gy return chooser (target player returns)
//   that player = controller  effects.js thatSeat / sacrifice_forced ctx.thatController (a spell's or activated ability's targeted object)
//   ability cost cut          read/activated.js cutOf landNames (strange new worlds: "{X} less, where X is … differently named lands")
//   trigger halves            block-events.js missingBlockHalf ("attacks or blocks" filed as the attack trigger alone)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t126-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const asked = H => H.asked.filter(q => !/^stack/.test(q));
const hands = H => ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length);

console.log('reflexive pay: read/branch.js payWhen');
for (const yes of [true, false]) row(`Sparktongue Dragon, person ${yes ? 'pays' : 'declines'}`, () => {
  const H = mk({ me: ['Sparktongue Dragon', 'Mountain x5'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  H.put('op:Hill Giant'); H.put('op2:Gray Ogre'); for (let i = 0; i < 3; i++) H.put('me:Mountain');
  H.ans.may_pay = yes;
  H.cast('me:Sparktongue Dragon', { aim: 'op2:Gray Ogre', pool: ['R', 'R', 'R', 'R', 'R'] });
  const q = asked(H);
  if (yes) {
    check('Sparktongue Dragon: asked to pay {2}{R} before the target (603.12)', /^may_pay: Sparktongue Dragon/.test(q[0] || '') && /^any_target/.test(q[1] || ''), q);
    check('Sparktongue Dragon: op2\'s Gray Ogre dealt 3 and dies, op\'s Hill Giant untouched (WHO)', H.z('op2', 'graveyard').includes('Gray Ogre') && H.bf('op').includes('Hill Giant'), [H.bf('op'), H.bf('op2')]);
    check('Sparktongue Dragon: three Mountains tapped for it', H.bf('me').filter(x => x === 'Mountain(T)').length === 3, H.bf('me'));
  } else {
    check('Sparktongue Dragon: declined: no target asked, nothing dealt damage', q.length === 1 && H.bf('op2').includes('Gray Ogre') && H.bf('op').includes('Hill Giant'), q);
  }
  check('Sparktongue Dragon: no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [false, true]) row(`Go-Shintai of Boundless Vigor${ai ? ' (AI)' : ''}`, () => {
  const H = mk({ me: ['Go-Shintai of Boundless Vigor', 'Go-Shintai of Lost Wisdom', 'Forest x3'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards, ai });
  H.put('me:Go-Shintai of Boundless Vigor'); H.put('me:Go-Shintai of Lost Wisdom'); H.put('me:Forest'); H.put('me:Forest'); H.put('op2:Gray Ogre');
  H.ans.may_pay = true; H.ans.targets = 'Go-Shintai of Lost Wisdom';
  H.turn('me', {});
  const v = H.ctr('me:Go-Shintai of Boundless Vigor'), w = H.ctr('me:Go-Shintai of Lost Wisdom');
  if (!ai) {
    const q = asked(H), i = q.findIndex(x => /^may_pay: Go-Shintai of Boundless Vigor/.test(x));
    check('Go-Shintai of Boundless Vigor: paid, then the target asked among Shrines only', i >= 0 && /^targets: Go-Shintai of Boundless Vigor: .*\[Go-Shintai of Boundless Vigor, Go-Shintai of Lost Wisdom\]$/.test(q[i + 1] || ''), q);
    check('Go-Shintai of Boundless Vigor: two counters (two Shrines) on the chosen Shrine', w === 2 && v === 0, [v, w]);
  } else check('Go-Shintai of Boundless Vigor (AI): two counters on one Shrine', v + w === 2 && (v === 0 || w === 0), [v, w]);
  check('Go-Shintai of Boundless Vigor: no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [false, true]) row(`Spellbook Vendor${ai ? ' (AI)' : ''}`, () => {
  const H = mk({ me: ['Spellbook Vendor', 'Forest x3'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards, ai });
  H.put('me:Spellbook Vendor'); H.put('me:Forest'); H.ans.may_pay = true;
  H.turn('me', {});
  check('Spellbook Vendor: {1} paid, a Sorcerer Role on the Vendor (3/3), none for the opponents', H.bf('me').includes('Forest(T)') && H.bf('me').includes('Sorcerer') && H.pt('me:Spellbook Vendor') === '3/3' && !H.bf('op').includes('Sorcerer') && !H.bf('op2').includes('Sorcerer'), [H.bf('me'), H.pt('me:Spellbook Vendor')]);
  check('Spellbook Vendor: the target is chosen after paying', H.log(/pays|targeting/).join('|').indexOf('pays') < H.log(/pays|targeting/).join('|').indexOf('targeting'), H.log(/pays|targeting/));
  check('Spellbook Vendor: no gaps', H.skips().length === 0, H.skips());
});

console.log('the attacked player: read/damage.js player attacked');
for (const n of ['Scorch Spitter', 'Cavalcade of Calamity', 'Raid Bombardment']) row(n, () => {
  const H = mk({ me: [n, 'Llanowar Elves'], op: ['Leyline of Sanctity'], op2: ['Jace Beleren'] }, { cards });
  H.put('me:' + n); H.put('me:Llanowar Elves'); H.put('op:Leyline of Sanctity'); H.put('op2:Jace Beleren');
  H.turn('me', { attack: [[n === 'Scorch Spitter' ? 'me:Scorch Spitter' : 'me:Llanowar Elves', 'op']] });
  check(`${n}: the attacked opponent (hexproof) takes 1 from the trigger and 1 in combat; op2 and you nothing (WHO)`, H.life() === 'me=40 op=38 op2=40', H.life());
  check(`${n}: no gaps`, H.skips().length === 0, H.skips());
});

console.log('the targeting player: effects.js aimerOpp');
for (const n of ['Scalelord Reckoner', 'Black Bolt, Inhuman King']) row(n, () => {
  const H = mk({ op: [n, 'Shivan Dragon'], me: ['Hill Giant', 'Shock'], op2: ['Shivan Dragon'] }, { cards });
  H.put('op:' + n); H.put('op:Shivan Dragon'); H.put('me:Hill Giant'); H.put('op2:Shivan Dragon');
  H.cast('me:Shock', { aim: n === 'Scalelord Reckoner' ? 'op:Shivan Dragon' : 'op:' + n });
  check(`${n}: triggers on your Shock and destroys YOUR Hill Giant, not op2's bigger Dragon (WHO)`, !H.bf('me').includes('Hill Giant') && H.bf('op2').includes('Shivan Dragon') && H.bf('op').includes(n), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check(`${n}: no gaps`, H.skips().length === 0, H.skips());
});
for (const ai of [false, true]) row(`Blind Zealot${ai ? ' (AI)' : ''}: the damaged player's creature`, () => {
  const H = mk({ me: ['Blind Zealot'], op: ['Hill Giant'], op2: ['Shivan Dragon'] }, { cards, ai });
  H.put('me:Blind Zealot'); H.put('op:Hill Giant'); H.put('op2:Shivan Dragon'); H.ans.may = true; H.ans.target_player = 'op2';
  H.turn('me', { attack: [['me:Blind Zealot', 'op']] });
  check('Blind Zealot: sacrificed, op\'s Hill Giant destroyed, op2\'s Dragon kept (WHO)', !H.bf('me').includes('Blind Zealot') && !H.bf('op').includes('Hill Giant') && H.bf('op2').includes('Shivan Dragon'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Blind Zealot: no gaps', H.skips().length === 0, H.skips());
});

console.log('that player picks: read/exile.js chooser owner, effects.js gy return chooser');
row('Graveyard Shovel: an AI targets you, you choose', () => {
  const H = mk({ op: ['Graveyard Shovel'], me: ['Hill Giant', 'Shock'], op2: ['Gray Ogre'] }, { cards });
  H.put('op:Graveyard Shovel'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Shock', 'graveyard'); H.put('op2:Gray Ogre', 'graveyard');
  H.ans.cards = 'Shock';
  H.activate('op:Graveyard Shovel', 0, { aim: 'player:me', pool: ['C', 'C'] });
  check('Graveyard Shovel: you are asked which card of your graveyard', asked(H).some(q => /^exile_graveyard: .*\[Hill Giant, Shock\]/.test(q)), asked(H));
  check('Graveyard Shovel: your Shock exiled, op2\'s graveyard untouched, no life (not a creature)', H.z('me', 'exile').includes('Shock') && H.z('op2', 'graveyard').includes('Gray Ogre') && H.life() === 'me=40 op=40 op2=40', [H.z('me', 'exile'), H.life()]);
});
row('Graveyard Shovel: you target an AI with only a creature card: it is exiled, you gain 2', () => {
  const H = mk({ me: ['Graveyard Shovel'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  H.put('me:Graveyard Shovel'); H.put('op:Hill Giant', 'graveyard'); H.put('op2:Gray Ogre', 'graveyard'); H.ans.target_player = 'op';
  H.activate('me:Graveyard Shovel', 0, { aim: 'player:op', pool: ['C', 'C'] });
  check('Graveyard Shovel: op\'s Hill Giant exiled, op2\'s kept, you gain 2 (WHO)', H.z('op', 'exile').includes('Hill Giant') && H.z('op2', 'graveyard').includes('Gray Ogre') && H.life() === 'me=42 op=40 op2=40', [H.z('op', 'exile'), H.life()]);
  check('Graveyard Shovel: no gaps', H.skips().length === 0, H.skips());
});
row('Obscura Confluence: an AI targets you, you choose the card', () => {
  const H = mk({ op: ['Obscura Confluence', 'Gray Ogre'], me: ['Hill Giant', 'Shivan Dragon'], op2: ['Llanowar Elves'] }, { cards });
  H.put('op:Gray Ogre', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Shivan Dragon', 'graveyard'); H.put('op2:Llanowar Elves', 'graveyard');
  H.ans.cards = 'Hill Giant';
  H.cast('op:Obscura Confluence', { modes: [2], aim: 'player:me' });
  check('Obscura Confluence: you are asked to choose from your own graveyard', asked(H).some(q => /^cards: .*\[Hill Giant, Shivan Dragon\]/.test(q)), asked(H));
  check('Obscura Confluence: the cards go to your hand; op\'s and op2\'s graveyards untouched (WHO)', H.z('me', 'hand').includes('Hill Giant') && H.z('op', 'graveyard').includes('Gray Ogre') && H.z('op2', 'graveyard').includes('Llanowar Elves'), [H.z('me', 'hand'), H.z('op', 'graveyard')]);
  check('Obscura Confluence: no gaps', H.skips().length === 0, H.skips());
});
row('Obscura Confluence: you target an AI: it chooses, you are not asked', () => {
  const H = mk({ me: ['Obscura Confluence', 'Gray Ogre'], op: ['Hill Giant', 'Shivan Dragon'], op2: ['Llanowar Elves'] }, { cards });
  H.put('me:Gray Ogre', 'graveyard'); H.put('op:Hill Giant', 'graveyard'); H.put('op:Shivan Dragon', 'graveyard'); H.put('op2:Llanowar Elves', 'graveyard');
  H.ans.target_player = 'op';
  H.cast('me:Obscura Confluence', { modes: [2, 2, 2], aim: 'player:op' });
  check('Obscura Confluence: you are not asked to pick op\'s cards', !asked(H).some(q => /^cards: /.test(q)), asked(H));
  check('Obscura Confluence: op\'s creature cards to op\'s hand; yours and op2\'s untouched', H.z('op', 'hand').includes('Hill Giant') && H.z('me', 'graveyard').includes('Gray Ogre') && H.z('op2', 'graveyard').includes('Llanowar Elves'), [H.z('op', 'hand')]);
});
row('Donnie & April: you target op, op returns one of its cards; an AI targets you, you choose', () => {
  const H = mk({ me: ['Donnie & April, Adorkable Duo'], op: ['Sol Ring', 'Shock'], op2: ['Divination'] }, { cards });
  H.put('op:Sol Ring', 'graveyard'); H.put('op:Shock', 'graveyard'); H.put('op2:Divination', 'graveyard'); H.ans.modes = [1]; H.ans.target_player = 'op';
  H.cast('me:Donnie & April, Adorkable Duo', { aim: 'player:op' });
  check('Donnie & April: one of op\'s cards to op\'s hand, op2\'s Divination kept, you not asked to pick', H.z('op', 'hand').length === 1 && H.z('op2', 'graveyard').includes('Divination') && !asked(H).some(q => /^cards: /.test(q)), [H.z('op', 'hand'), asked(H)]);
  const H2 = mk({ op: ['Donnie & April, Adorkable Duo'], me: ['Sol Ring', 'Shock'], op2: ['Divination'] }, { cards });
  H2.put('me:Sol Ring', 'graveyard'); H2.put('me:Shock', 'graveyard'); H2.put('op2:Divination', 'graveyard'); H2.ans.cards = 'Shock';
  H2.G('op').pilot.chooseModes = () => [1];
  H2.cast('op:Donnie & April, Adorkable Duo', { aim: 'player:me' });
  check('Donnie & April: targeted by an AI, you choose Shock from your graveyard', asked(H2).some(q => /^cards: .*\[Sol Ring, Shock\]/.test(q)) && H2.z('me', 'hand').includes('Shock') && H2.z('op2', 'graveyard').includes('Divination'), [asked(H2), H2.z('me', 'hand')]);
  check('Donnie & April: no gaps', H.skips().length + H2.skips().length === 0, [H.skips(), H2.skips()]);
});

console.log('that player = the targeted object\'s controller: effects.js thatSeat, sacrifice_forced thatController');
row('Red Death, Shipwrecker: the goaded creature\'s controller draws', () => {
  const H = mk({ me: ['Red Death, Shipwrecker'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  H.put('me:Red Death, Shipwrecker'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  H.activate('me:Red Death, Shipwrecker', 0, { aim: 'op:Hill Giant' });
  check('Red Death: op\'s Hill Giant goaded, op draws one; you and op2 draw nothing (WHO)', JSON.stringify(hands(H)) === '[0,1,0]' && !!H.ref('op:Hill Giant').o.goad, hands(H));
  check('Red Death: no gaps', H.skips().length === 0, H.skips());
});
row('Rules of Acquisition: the opponent who lost the permanent draws three', () => {
  const H = mk({ me: ['Rules of Acquisition'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  H.cast('me:Rules of Acquisition', { modes: [0], aim: 'op:Hill Giant' });
  check('Rules of Acquisition: you control Hill Giant; op draws three, you and op2 none (WHO)', H.bf('me').includes('Hill Giant') && JSON.stringify(hands(H)) === '[0,3,0]', [H.bf('me'), hands(H)]);
  check('Rules of Acquisition: no gaps', H.skips().length === 0, H.skips());
});
row('Frightful Delusion: the countered spell\'s controller discards', () => {
  const H = mk({ op: ['Frightful Delusion'], me: ['Divination', 'Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  for (const s of ['me', 'op2']) for (let i = 0; i < 2; i++) H.G(s).draw(1);
  H.respondWith('op', 'Frightful Delusion', {});
  H.cast('me:Divination', { pool: ['U', 'U', 'C'] });
  check('Frightful Delusion: Divination countered, you discard one; op2 keeps its two cards (WHO)', H.z('me', 'graveyard').includes('Divination') && JSON.stringify(hands(H)) === '[1,0,2]', [H.z('me', 'graveyard'), hands(H)]);
});
row('Sarkhan the Mad -2: the sacrificing player gets the Dragon', () => {
  const H = mk({ me: ['Sarkhan the Mad'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  H.put('me:Sarkhan the Mad'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  H.activate('me:Sarkhan the Mad', 1, { aim: 'op:Hill Giant', loyalty: true });
  check('Sarkhan the Mad: op sacrifices Hill Giant and creates the 5/5 Dragon; you and op2 none (WHO)', H.bf('op').join() === 'Dragon' && !H.bf('me').includes('Dragon') && !H.bf('op2').includes('Dragon'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Sarkhan the Mad: no gaps', H.skips().length === 0, H.skips());
});
row('Arcum Dagsson: the sacrificing player searches', () => {
  const H = mk({ me: ['Arcum Dagsson'], op: ['Ornithopter', 'Sol Ring'], op2: ['Gray Ogre'] }, { cards, ai: true });
  H.put('me:Arcum Dagsson'); H.put('op:Ornithopter');
  H.activate('me:Arcum Dagsson', 0, { aim: 'op:Ornithopter' });
  check('Arcum Dagsson: op sacrifices Ornithopter and puts Sol Ring onto its battlefield; you get nothing (WHO)', H.bf('op').join() === 'Sol Ring' && !H.bf('me').includes('Sol Ring'), [H.bf('me'), H.bf('op')]);
});
row('Blessed Reincarnation: the exiled creature\'s controller reveals and gets a creature', () => {
  const H = mk({ me: ['Blessed Reincarnation'], op: ['Hill Giant', 'Shivan Dragon'], op2: ['Gray Ogre'] }, { cards });
  H.put('op:Hill Giant'); const L = H.G('op').you.library, sd = L.find(o => o.def.name === 'Shivan Dragon'); L.splice(L.indexOf(sd), 1); L.splice(3, 0, sd);
  H.cast('me:Blessed Reincarnation', { aim: 'op:Hill Giant' });
  check('Blessed Reincarnation: op\'s Hill Giant exiled, op gets Shivan Dragon; you and op2 nothing (WHO)', H.z('op', 'exile').includes('Hill Giant') && H.bf('op').join() === 'Shivan Dragon' && H.bf('me').length === 0 && H.bf('op2').length === 0, [H.bf('op'), H.bf('me')]);
});

console.log('ability cost cut: read/activated.js cutOf landNames');
for (const lands of [['Forest', 'Island', 'Plains'], ['Forest', 'Forest', 'Forest']]) row(`Astute Terraformer with ${lands.join(', ')}`, () => {
  const H = mk({ me: ['Astute Terraformer', 'Forest x3'], op: ['Hill Giant'], op2: [] }, { cards });
  H.put('me:Astute Terraformer'); for (const l of lands) H.put('me:' + l);
  for (const o of H.G('me').bf) if (H.G('me').isLandObj(o)) o.tapped = true;
  const r = H.activate('me:Astute Terraformer', 0, { pool: ['C', 'C', 'C'] }); H.G('me').you.pool.length = 0;
  if (lands[1] === 'Island') check('Astute Terraformer: three names, {6} costs {3}: activated, 4/4', r === true && H.pt('me:Astute Terraformer') === '4/4', [r, H.pt('me:Astute Terraformer')]);
  else check('Astute Terraformer: one name, {6} costs {5}: three mana is not enough', r === null && H.pt('me:Astute Terraformer') === '2/2', [r, H.pt('me:Astute Terraformer')]);
  check('Astute Terraformer: no gaps', H.skips().length === 0, H.skips());
});
row('Suus Mahna Practitioner: three names, {4}{U} costs {1}{U}', () => {
  const H = mk({ me: ['Suus Mahna Practitioner', 'Forest', 'Island', 'Plains'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  H.put('me:Suus Mahna Practitioner'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre'); for (const l of ['Forest', 'Island', 'Plains']) H.put('me:' + l);
  for (const o of H.G('me').bf) if (H.G('me').isLandObj(o)) o.tapped = true;
  const r = H.activate('me:Suus Mahna Practitioner', 0, { pool: ['U', 'C'], aim: 'op:Hill Giant' });
  check('Suus Mahna Practitioner: activated with two mana, op\'s Hill Giant tapped, op2\'s Ogre not', r === true && H.bf('op').includes('Hill Giant(T)') && H.bf('op2').includes('Gray Ogre'), [r, H.bf('op'), H.bf('op2')]);
});

console.log('trigger halves: block-events.js missingBlockHalf');
row('Sapphire Dragon: scry 2 when it blocks and when it attacks', () => {
  const H = mk({ me: ['Sapphire Dragon // Psionic Pulse'], op: ['Hill Giant'], op2: [] }, { cards });
  H.put('me:Sapphire Dragon'); H.put('op:Hill Giant');
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Sapphire Dragon': 'op:Hill Giant' } } });
  check('Sapphire Dragon: blocking, scry 2 once', asked(H).filter(q => /^scry: Scry 2/.test(q)).length === 1, asked(H));
  H.turn('me', { attack: [['me:Sapphire Dragon', 'op']] });
  check('Sapphire Dragon: attacking, scry 2 again (two in all)', asked(H).filter(q => /^scry: Scry 2/.test(q)).length === 2, asked(H));
  check('Sapphire Dragon: no gaps', H.skips().length === 0, H.skips());
});

console.log('a "When you do" filed as its own trigger: read/branch.js joinWhenYouDo');
for (const yes of [true, false]) row(`Shrapnel Slinger, person ${yes ? 'sacrifices' : 'declines'}`, () => {
  const H = mk({ me: ['Shrapnel Slinger', 'Llanowar Elves'], op: ['Ornithopter'], op2: ['Sol Ring'] }, { cards });
  H.put('me:Llanowar Elves'); H.put('op:Ornithopter'); H.put('op2:Sol Ring'); H.ans.may = yes; H.ans.sacrifice = 'Llanowar Elves'; H.ans.targets = 'Ornithopter';
  H.cast('me:Shrapnel Slinger', {});
  const q = asked(H), i = q.findIndex(x => /^sacrifice: /.test(x)), k = q.findIndex(x => /^targets: /.test(x));
  if (yes) {
    check('Shrapnel Slinger: the creature is sacrificed before the target is chosen (603.12)', i >= 0 && k > i, q);
    check('Shrapnel Slinger: Elves sacrificed, op\'s Ornithopter destroyed, op2\'s Sol Ring kept (WHO: the chosen opponent\'s artifact)', !H.bf('me').includes('Llanowar Elves') && !H.bf('op').includes('Ornithopter') && H.bf('op2').includes('Sol Ring'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  } else check('Shrapnel Slinger: declined: no sacrifice, no target asked, nothing destroyed', i < 0 && k < 0 && H.bf('op').includes('Ornithopter') && H.bf('me').includes('Llanowar Elves'), q);
  check('Shrapnel Slinger: no gaps', H.skips().length === 0, H.skips());
});
row('Selfcraft Mechan: sacrifice an artifact, then a counter on the target and a card', () => {
  const H = mk({ me: ['Selfcraft Mechan', 'Sol Ring', 'Memnite'], op: ['Hill Giant'], op2: [] }, { cards });
  H.put('me:Sol Ring'); H.put('me:Memnite'); H.ans.may = true; H.ans.sacrifice = 'Sol Ring'; H.ans.targets = 'Memnite';
  H.cast('me:Selfcraft Mechan', {});
  check('Selfcraft Mechan: Sol Ring sacrificed, Memnite gets the counter, you draw one; op nothing', !H.bf('me').includes('Sol Ring') && H.ctr('me:Memnite') === 1 && JSON.stringify(hands(H)) === '[1,0,0]', [H.bf('me'), H.ctr('me:Memnite'), hands(H)]);
  check('Selfcraft Mechan: one trigger only (no second one on the sacrifice event)', H.log(/Selfcraft Mechan triggers/).length === 2, H.log(/Selfcraft Mechan triggers/));
  check('Selfcraft Mechan: no gaps', H.skips().length === 0, H.skips());
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
