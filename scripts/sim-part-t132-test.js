#!/usr/bin/env node
'use strict';
// T132 (12 Dec): cards held back only by words:create_token (the token's own words), grouped by token shape and played on the
// three-seat harness (scripts/sim-seat-harness.js): who gets the token, who controls its ability, and the ability itself.
//   Roles        made by roles.js roleDef (the CR's text), never from the spec's words: the card lock's useGaps (T113) now
//                skips a read Role like tokenTextGaps (T88) did (Monster, Royal, Young Hero, Cursed, Virtuous)
//   amass Army   made by the amass keyword action (read/keyword.js amassOf): same exclusion (Commence the Endgame, Dunland Crebain)
//   token self rules  "This token can't block or be blocked by non-Spirit creatures." / "<Name> attacks each combat if able." /
//                "<Name> can't be blocked by more than one creature.": cards.js tokenSelfRules -> def.restrictions (read/restriction.js)
//   token triggers    rules.js compileGranted heads "Whenever a land you control enters" (landfall), "Whenever you draw a card";
//                effects "this creature deals N damage to any target", "target creature gets -N/-N until end of turn"
//   fault (silent)    read/restriction.js rdr cantBlockSelf / unblockableSelf read quoted words (a token's ability) as the card's own:
//                Baboon Spirit, Relic Robber, Pursued Whale could not block
//   named tokens      a proper token name in its own words is "this token" (Smaug, Galactus, Zabu, Spellgorger Weird); ability
//                word heads ("Landfall — "); "destroy target land"; Treasure counts to fifteen
//   Vehicle tokens    "crew N" (read/keyword.js crew reads a keyword list item: "flying, crew 3")
//   Equipment tokens  "Equipped creature gets +N/+M and has <keywords>"; a keyword sentence before it ("Indestructible.")
//   Triskelavite      "Sacrifice this token: This token deals 1 damage to any target."
//   token statics / triggers  "Creatures you control attack each combat if able." (a must_attack static of its controller's);
//                "At the beginning of your upkeep, this token deals N damage to you."; "When this token dies, put a loyalty counter
//                on each <Planeswalker type> you control."
// Card rows: fixtures/parts/t132-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t132-cards.json').cards;
const F = require('../engine2/sim/filter');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const run = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const SEATS = ['me', 'op', 'op2'];
// every Role on the table attached to o, as "<controller seat>:<Role name>"
const rolesOn = (H, o) => SEATS.flatMap(s => H.G(s).bf.filter(r => r.def.role && r.attachedTo === o).map(r => s + ':' + r.def.name));
const noRoles = (H, label, seats) => { for (const s of seats) check(`${label}: ${s} made no Role`, !H.G(s).bf.some(r => r.def.role), H.bf(s)); };

// ── Roles ──
run('Monstrous Rage (person, an opponent\'s creature)', () => {
  const label = 'Monstrous Rage on op\'s Hill Giant';
  const H = mk({ me: ['Monstrous Rage', 'Savannah Lions'], op: ['Hill Giant'], op2: ['Grizzly Bears'] }, { cards });
  H.put('op:Hill Giant'); H.put('me:Savannah Lions');
  H.cast('me:Monstrous Rage', { aim: 'op:Hill Giant' });
  const gi = H.ref('op:Hill Giant').o;
  check(`${label}: +2/+0 and the Role's +1/+1`, H.pt('op:Hill Giant') === '6/4', H.pt('op:Hill Giant'));
  check(`${label}: the Role gives trample`, H.kws('op:Hill Giant').includes('trample'), H.kws('op:Hill Giant'));
  check(`${label}: the Monster Role is mine, on op's creature`, JSON.stringify(rolesOn(H, gi)) === '["me:Monster"]', rolesOn(H, gi));
  check(`${label}: my Lions unchanged`, H.pt('me:Savannah Lions') === '2/1', H.pt('me:Savannah Lions'));
  noRoles(H, label, ['op', 'op2']);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Monstrous Rage (AI)', () => {
  const label = 'Monstrous Rage (AI seat, own creature)';
  const H = mk({ me: ['Monstrous Rage', 'Savannah Lions'], op: ['Hill Giant'], op2: [] }, { cards, ai: true });
  H.put('op:Hill Giant'); H.put('me:Savannah Lions');
  H.cast('me:Monstrous Rage', { aim: 'me:Savannah Lions' });
  check(`${label}: Lions 5/2 with trample`, H.pt('me:Savannah Lions') === '5/2' && H.kws('me:Savannah Lions').includes('trample'), [H.pt('me:Savannah Lions'), H.kws('me:Savannah Lions')]);
  check(`${label}: my Role on my Lions`, JSON.stringify(rolesOn(H, H.ref('me:Savannah Lions').o)) === '["me:Monster"]');
  check(`${label}: op's Giant unchanged`, H.pt('op:Hill Giant') === '3/3');
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Royal Treatment', () => {
  const label = 'Royal Treatment';
  const H = mk({ me: ['Royal Treatment', 'Savannah Lions'], op: [], op2: [] }, { cards });
  H.put('me:Savannah Lions'); H.cast('me:Royal Treatment', { aim: 'me:Savannah Lions' });
  const l = H.ref('me:Savannah Lions').o;
  check(`${label}: Lions 3/2`, H.pt('me:Savannah Lions') === '3/2', H.pt('me:Savannah Lions'));
  check(`${label}: hexproof and ward`, H.kws('me:Savannah Lions').includes('hexproof') && H.kws('me:Savannah Lions').includes('ward'), H.kws('me:Savannah Lions'));
  check(`${label}: my Royal Role on it`, JSON.stringify(rolesOn(H, l)) === '["me:Royal"]', rolesOn(H, l));
  noRoles(H, label, ['op', 'op2']);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Charmed Clothier', () => {
  const label = 'Charmed Clothier ETB';
  const H = mk({ me: ['Charmed Clothier', 'Savannah Lions'], op: ['Hill Giant'], op2: [] }, { cards });
  H.put('me:Savannah Lions'); H.put('op:Hill Giant'); H.cast('me:Charmed Clothier', { aim: 'me:Savannah Lions' });
  check(`${label}: Royal Role on my Lions (another creature)`, JSON.stringify(rolesOn(H, H.ref('me:Savannah Lions').o)) === '["me:Royal"]' && H.pt('me:Savannah Lions') === '3/2', [rolesOn(H, H.ref('me:Savannah Lions').o), H.pt('me:Savannah Lions')]);
  check(`${label}: not on the Clothier`, !rolesOn(H, H.ref('me:Charmed Clothier').o).length);
  check(`${label}: op's Giant unchanged`, H.pt('op:Hill Giant') === '3/3' && !rolesOn(H, H.ref('op:Hill Giant').o).length);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
// Young Hero: the granted attack trigger belongs to the enchanted creature's CONTROLLER (on op's creature: op's trigger)
run('Embereth Veteran (own creature)', () => {
  const label = 'Embereth Veteran -> my Hill Giant';
  const H = mk({ me: ['Embereth Veteran', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Embereth Veteran'); H.put('me:Hill Giant');
  check(`${label}: activated`, H.activate('me:Embereth Veteran', 0, { aim: 'me:Hill Giant', pool: ['C'] }) === true);
  check(`${label}: the Veteran was sacrificed`, H.z('me', 'graveyard').includes('Embereth Veteran'), H.z('me', 'graveyard'));
  check(`${label}: my Young Hero Role on the Giant`, JSON.stringify(rolesOn(H, H.ref('me:Hill Giant').o)) === '["me:Young Hero"]');
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check(`${label}: attacking with toughness 3: a +1/+1 counter`, H.ctr('me:Hill Giant') === 1, H.ctr('me:Hill Giant'));
  check(`${label}: op took 4`, H.G('op').you.life === 36 && H.G('op2').you.life === 40, H.life());
  H.turn('me', { attack: [['me:Hill Giant', 'op2']] });
  check(`${label}: toughness 4: no second counter`, H.ctr('me:Hill Giant') === 1, H.ctr('me:Hill Giant'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Embereth Veteran (an opponent\'s creature)', () => {
  const label = 'Embereth Veteran -> op\'s Savannah Lions';
  const H = mk({ me: ['Embereth Veteran', 'Savannah Lions'], op: ['Savannah Lions'], op2: [] }, { cards });
  H.put('me:Embereth Veteran'); H.put('op:Savannah Lions'); H.put('me:Savannah Lions');
  check(`${label}: activated`, H.activate('me:Embereth Veteran', 0, { aim: 'op:Savannah Lions', pool: ['C'] }) === true);
  const ol = H.ref('op:Savannah Lions').o;
  check(`${label}: my Role on op's Lions`, JSON.stringify(rolesOn(H, ol)) === '["me:Young Hero"]', rolesOn(H, ol));
  H.turn('op', { attack: [['op:Savannah Lions', 'op2']] });
  check(`${label}: op's attacking Lions got the counter (op's trigger)`, H.ctr('op:Savannah Lions') === 1, H.ctr('op:Savannah Lions'));
  check(`${label}: op2 took 3`, H.G('op2').you.life === 37, H.life());
  H.turn('me', { attack: [['me:Savannah Lions', 'op2']] });
  check(`${label}: my own Lions (no Role) got none`, H.ctr('me:Savannah Lions') === 0, H.ctr('me:Savannah Lions'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Cut In', () => {
  const label = 'Cut In';
  const H = mk({ me: ['Cut In', 'Savannah Lions'], op: ['Hill Giant'], op2: [] }, { cards });
  H.put('me:Savannah Lions'); H.put('op:Hill Giant');
  H.ans.targets = 'Savannah Lions';
  H.cast('me:Cut In', { aim: 'op:Hill Giant' });
  check(`${label}: 4 damage killed op's Giant`, H.z('op', 'graveyard').includes('Hill Giant'), [H.bf('op'), H.asked]);
  check(`${label}: my Young Hero Role on my Lions`, JSON.stringify(rolesOn(H, H.ref('me:Savannah Lions').o)) === '["me:Young Hero"]', [H.bf('me'), H.asked]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Protective Parents', () => {
  const label = 'Protective Parents dies';
  const H = mk({ me: ['Protective Parents', 'Savannah Lions'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Protective Parents'); H.put('me:Savannah Lions');
  H.G('me').move(H.ref('me:Protective Parents').o, 'graveyard'); H.settle();
  check(`${label}: my Young Hero Role on my Lions`, JSON.stringify(rolesOn(H, H.ref('me:Savannah Lions').o)) === '["me:Young Hero"]', H.bf('me'));
  noRoles(H, label, ['op', 'op2']);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Cursed Courtier', () => {
  for (const ai of [true, false]) { const label = `Cursed Courtier (${ai ? 'AI' : 'person'})`;
    const H = mk({ me: ['Cursed Courtier'], op: [], op2: [] }, { cards, ai });
    H.cast('me:Cursed Courtier');
    check(`${label}: its own Cursed Role makes it 1/1`, H.pt('me:Cursed Courtier') === '1/1', H.pt('me:Cursed Courtier'));
    check(`${label}: my Role on it`, JSON.stringify(rolesOn(H, H.ref('me:Cursed Courtier').o)) === '["me:Cursed"]');
    check(`${label}: still lifelink`, H.kws('me:Cursed Courtier').includes('lifelink'), H.kws('me:Cursed Courtier'));
    check(`${label}: no gaps`, !H.skips().length, H.skips()); }
});
run('Ellivere of the Wild Court', () => {
  const label = 'Ellivere ETB (Virtuous Role)';
  const H = mk({ me: ['Ellivere of the Wild Court', 'Savannah Lions', 'Glorious Anthem'], op: ['Glorious Anthem', 'Hill Giant'], op2: [] }, { cards });
  H.put('me:Savannah Lions'); H.put('me:Glorious Anthem'); H.put('op:Glorious Anthem'); H.put('op:Hill Giant');
  H.cast('me:Ellivere of the Wild Court', { aim: 'me:Savannah Lions' });
  const l = H.ref('me:Savannah Lions').o;
  check(`${label}: my Virtuous Role on my Lions`, JSON.stringify(rolesOn(H, l)) === '["me:Virtuous"]', rolesOn(H, l));
  // 2/1 + Anthem +1/+1 + Virtuous +1/+1 for each enchantment I control (Anthem, the Role: 2; op's Anthem does not count)
  check(`${label}: Lions 5/4`, H.pt('me:Savannah Lions') === '5/4', H.pt('me:Savannah Lions'));
  check(`${label}: op's Giant only its own Anthem`, H.pt('op:Hill Giant') === '4/4', H.pt('op:Hill Giant'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// ── amass: the Army is made by the keyword action, controlled by the amassing player ──
run('Dunland Crebain', () => {
  const label = 'Dunland Crebain amass Orcs 2';
  const H = mk({ me: ['Dunland Crebain'], op: [], op2: [] }, { cards, ai: true });
  H.cast('me:Dunland Crebain');
  const a = H.G('me').bf.find(o => o.isToken);
  check(`${label}: my Army with two counters`, a && a.counters['+1/+1'] === 2 && H.pt('me:' + a.def.name) === '2/2', a && [a.def.name, a.counters]);
  check(`${label}: it is an Orc Army`, a && F.hasSub(H.G('me'), a, 'orc') && F.hasSub(H.G('me'), a, 'army'), a && a.def.subtypes);
  check(`${label}: no token for op / op2`, !H.G('op').bf.some(o => o.isToken) && !H.G('op2').bf.some(o => o.isToken));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Commence the Endgame', () => {
  const label = 'Commence the Endgame';
  const H = mk({ me: ['Commence the Endgame'], op: [], op2: [] }, { cards, ai: true });
  H.cast('me:Commence the Endgame');
  const a = H.G('me').bf.find(o => o.isToken), hand = H.G('me').you.hand.length;
  check(`${label}: my Army has a counter per card in my hand (${hand})`, a && hand > 0 && a.counters['+1/+1'] === hand, a && [a.def.name, a.counters, hand]);
  check(`${label}: no token for op / op2`, !H.G('op').bf.some(o => o.isToken) && !H.G('op2').bf.some(o => o.isToken));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// ── token self rules ──
run('Lost in the Spirit World', () => {
  const label = 'Lost in the Spirit World Spirit';
  const H = mk({ me: ['Lost in the Spirit World'], op: ['Hill Giant', 'Baboon Spirit'], op2: ['Savannah Lions'] }, { cards, ai: true });
  H.put('op:Hill Giant'); H.put('op:Baboon Spirit'); H.put('op2:Savannah Lions');
  H.cast('me:Lost in the Spirit World', { aim: 'op2:Savannah Lions' });
  check(`${label}: op2's Lions bounced to op2's hand`, H.z('op2', 'hand').includes('Savannah Lions') && !H.bf('op2').length, [H.bf('op2'), H.z('op2', 'hand')]);
  const sp = H.G('me').bf.find(o => o.isToken && o.def.name === 'Spirit');
  check(`${label}: the Spirit is mine (op / op2 none)`, !!sp && !H.G('op').bf.some(o => o.isToken) && !H.G('op2').bf.some(o => o.isToken), [H.bf('me'), H.bf('op')]);
  if (!sp) return; sp.sick = false;
  const T = H.t, gi = H.ref('op:Hill Giant').o, ba = H.ref('op:Baboon Spirit').o, me = H.G('me'), op = H.G('op');
  check(`${label}: a non-Spirit can't block it`, T.canBlock(op, gi, me, sp) === false);
  check(`${label}: a Spirit can block it`, T.canBlock(op, ba, me, sp) === true);
  check(`${label}: it can't block a non-Spirit`, T.canBlock(me, sp, op, gi) === false);
  check(`${label}: it can block a Spirit`, T.canBlock(me, sp, op, ba) === true);
  H.turn('me', { attack: [['me:Spirit', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Spirit' } } });
  check(`${label}: attacked op; the Giant's block was not allowed (op took 1)`, op.you.life === 39 && H.G('op2').you.life === 40 && !!H.ref('me:Spirit').o, H.life());
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Realm of Koh', () => {
  const label = 'Realm of Koh Spirit';
  const H = mk({ me: ['Realm of Koh'], op: ['Hill Giant'], op2: [] }, { cards, ai: true });
  H.put('me:Realm of Koh').tapped = false; H.put('op:Hill Giant');
  check(`${label}: activated`, H.activate('me:Realm of Koh', 0, { pool: ['B', 'C', 'C', 'C'] }) === true);
  const sp = H.G('me').bf.find(o => o.isToken && o.def.name === 'Spirit');
  check(`${label}: my Spirit`, !!sp && !H.G('op').bf.some(o => o.isToken), H.bf('me'));
  check(`${label}: op's Giant can't block it`, sp && H.t.canBlock(H.G('op'), H.ref('op:Hill Giant').o, H.G('me'), sp) === false);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Baboon Spirit (fault: it could not block)', () => {
  const label = 'Baboon Spirit blocks';
  const H = mk({ me: ['Baboon Spirit', 'Savannah Lions'], op: ['Hill Giant'], op2: [] }, { cards, ai: true });
  H.put('me:Savannah Lions'); H.put('op:Hill Giant');
  H.cast('me:Baboon Spirit');
  check(`${label}: a nontoken Spirit entering is not "another" (no Spirit token)`, !H.G('me').bf.some(o => o.isToken), H.bf('me'));
  check(`${label}: the Baboon can block op's Giant (its token's "can't block" is not its own)`, H.t.canBlock(H.G('me'), H.ref('me:Baboon Spirit').o, H.G('op'), H.ref('op:Hill Giant').o) === true);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Foggy Swamp Spirit Keeper', () => {
  const label = 'Foggy Swamp Spirit Keeper (second card drawn)';
  const H = mk({ me: ['Foggy Swamp Spirit Keeper', 'Divination'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Foggy Swamp Spirit Keeper');
  H.cast('me:Divination');
  const sps = H.G('me').bf.filter(o => o.isToken && o.def.name === 'Spirit');
  check(`${label}: one Spirit for me`, sps.length === 1 && sps[0].def.restrictions.length === 2, H.bf('me'));
  check(`${label}: none for op / op2`, !H.G('op').bf.some(o => o.isToken) && !H.G('op2').bf.some(o => o.isToken));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('The Sentry, Golden Guardian', () => {
  const label = 'The Sentry: target opponent creates The Void';
  const H = mk({ me: ['The Sentry, Golden Guardian'], op: [], op2: [] }, { cards, ai: true });
  H.cast('me:The Sentry, Golden Guardian', { aim: 'player:op2' });
  const v = H.G('op2').bf.find(o => o.isToken && o.def.name === 'The Void');
  check(`${label}: op2 (the target) got The Void`, !!v, [H.bf('op2'), H.bf('op')]);
  check(`${label}: not me, not op`, !H.G('me').bf.some(o => o.isToken) && !H.G('op').bf.some(o => o.isToken));
  check(`${label}: flying, indestructible, 5/5`, v && H.pt('op2:The Void') === '5/5' && H.kws('op2:The Void').includes('flying') && H.kws('op2:The Void').includes('indestructible'), v && [H.pt('op2:The Void'), H.kws('op2:The Void')]);
  if (!v) return; v.sick = false;
  const lives = SEATS.map(s => H.G(s).you.life);
  H.turn('op2', {});
  check(`${label}: on op2's turn The Void attacks (it must) though op2 chose no attack`, H.G('me').you.life + H.G('op').you.life === lives[0] + lives[1] - 5, H.life());
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('White Tiger, Ava Ayala', () => {
  const label = 'White Tiger: The Tiger God';
  const H = mk({ me: ['White Tiger, Ava Ayala'], op: ['Hill Giant', 'Baboon Spirit'], op2: [] }, { cards, ai: true });
  H.put('me:White Tiger, Ava Ayala'); H.put('op:Hill Giant'); H.put('op:Baboon Spirit');
  check(`${label}: power-up activated`, H.activate('me:White Tiger, Ava Ayala', 0, { pool: ['G', 'C', 'C', 'C', 'C', 'C'] }) === true);
  const tg = H.G('me').bf.find(o => o.isToken && o.def.name === 'The Tiger God');
  check(`${label}: my Tiger God, White Tiger has a counter`, !!tg && H.ctr('me:White Tiger, Ava Ayala') === 1, H.bf('me'));
  if (!tg) return; tg.sick = false;
  H.turn('me', { attack: [['me:The Tiger God', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:The Tiger God', 'op:Baboon Spirit': 'me:The Tiger God' } } });
  const hurt = ['Hill Giant', 'Baboon Spirit'].filter(n => H.z('op', 'graveyard').includes(n) || (H.ref('op:' + n).o && H.ref('op:' + n).o.damage));
  check(`${label}: two blockers were not allowed (at most one blocker was dealt damage)`, hurt.length <= 1, [hurt, H.bf('op'), H.z('op', 'graveyard')]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Alien Invasion', () => {
  const label = 'Alien Invasion Alien';
  const H = mk({ me: ['Alien Invasion'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Alien Invasion');
  H.turn('me', {});
  const al = H.G('me').bf.find(o => o.isToken && o.def.name === 'Alien');
  check(`${label}: my Alien, made at beginning of combat`, !!al && !H.G('op').bf.some(o => o.isToken), H.bf('me'));
  check(`${label}: it attacked (haste, attacks each combat if able): 1 damage to an opponent`, H.G('op').you.life + H.G('op2').you.life === 79, H.life());
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// ── token triggers ──
const birds = (H, seat) => H.G(seat).bf.filter(o => o.isToken && o.def.name === 'Bird');
const ptOf = (H, seat, o) => { const c = H.G(seat).chars(o); return c.power + '/' + c.toughness; };
run('Chocobo Racetrack', () => {
  const label = 'Chocobo Racetrack Birds (landfall)';
  const H = mk({ me: ['Chocobo Racetrack', 'Bojuka Bog x2'], op: ['Bojuka Bog'], op2: [] }, { cards, ai: true });
  H.put('me:Chocobo Racetrack'); H.put('me:Bojuka Bog');
  check(`${label}: one Bird for me, 2/2`, birds(H, 'me').length === 1 && ptOf(H, 'me', birds(H, 'me')[0]) === '2/2', H.bf('me'));
  H.put('me:Bojuka Bog');
  const b = birds(H, 'me');
  check(`${label}: a second land: a second Bird, the first is 3/2`, b.length === 2 && ptOf(H, 'me', b[0]) === '3/2' && ptOf(H, 'me', b[1]) === '2/2', b.map(o => ptOf(H, 'me', o)));
  H.put('op:Bojuka Bog');
  check(`${label}: op's land pumps none of my Birds`, ptOf(H, 'me', b[0]) === '3/2' && ptOf(H, 'me', b[1]) === '2/2' && !birds(H, 'op').length, b.map(o => ptOf(H, 'me', o)));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Gysahl Greens', () => {
  const label = 'Gysahl Greens Bird';
  const H = mk({ me: ['Gysahl Greens', 'Bojuka Bog'], op: ['Bojuka Bog'], op2: [] }, { cards, ai: true });
  H.cast('me:Gysahl Greens');
  const b = birds(H, 'me')[0];
  check(`${label}: my Bird`, !!b && !birds(H, 'op').length, H.bf('me'));
  H.put('op:Bojuka Bog');
  check(`${label}: op's land: still 2/2`, b && ptOf(H, 'me', b) === '2/2');
  H.put('me:Bojuka Bog');
  check(`${label}: my land: 3/2 this turn`, b && ptOf(H, 'me', b) === '3/2', b && ptOf(H, 'me', b));
  H.turn('op', {});
  check(`${label}: back to 2/2 after the turn`, b && ptOf(H, 'me', b) === '2/2', b && ptOf(H, 'me', b));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Summon: Fat Chocobo', () => {
  const label = 'Summon: Fat Chocobo chapter I Bird';
  const H = mk({ me: ['Summon: Fat Chocobo', 'Bojuka Bog'], op: [], op2: [] }, { cards, ai: true });
  H.cast('me:Summon: Fat Chocobo');
  const b = birds(H, 'me')[0];
  check(`${label}: my Bird`, !!b, H.bf('me'));
  H.put('me:Bojuka Bog');
  check(`${label}: my land: 3/2`, b && ptOf(H, 'me', b) === '3/2', b && ptOf(H, 'me', b));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Teferi, Temporal Pilgrim', () => {
  const label = 'Teferi -2 Spirit (draw trigger)';
  const H = mk({ me: ['Teferi, Temporal Pilgrim', 'Opt'], op: ['Opt'], op2: [] }, { cards, ai: true });
  H.put('me:Teferi, Temporal Pilgrim');
  check(`${label}: -2 activated`, H.activate('me:Teferi, Temporal Pilgrim', 1, { loyalty: true }) === true);
  const sp = H.G('me').bf.find(o => o.isToken && o.def.name === 'Spirit');
  check(`${label}: my 2/2 vigilance Spirit`, !!sp && H.kws('me:Spirit').includes('vigilance'), H.bf('me'));
  H.cast('op:Opt');
  check(`${label}: op drawing: no counter`, H.ctr('me:Spirit') === 0, H.ctr('me:Spirit'));
  H.cast('me:Opt');
  check(`${label}: my draw: a +1/+1 counter`, H.ctr('me:Spirit') === 1, H.ctr('me:Spirit'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Pink Horror', () => {
  const label = 'Pink Horror: two Blue Horrors';
  const H = mk({ me: ['Pink Horror', 'Opt'], op: ['Shock'], op2: [] }, { cards });
  H.put('me:Pink Horror');
  H.G('me').move(H.ref('me:Pink Horror').o, 'graveyard'); H.settle();
  const bh = H.G('me').bf.filter(o => o.isToken && o.def.name === 'Blue Horror');
  check(`${label}: two Blue Horrors for me`, bh.length === 2 && !H.G('op').bf.some(o => o.isToken), H.bf('me'));
  H.cast('op:Shock', { aim: 'player:me' });
  check(`${label}: op's instant: no Horror trigger`, H.G('op').you.life === 40 && H.G('op2').you.life === 40, H.life());
  H.cast('me:Opt', { aim: 'player:op2' });
  check(`${label}: my instant: each Horror deals 1 (op2 at 38)`, H.G('op2').you.life === 38 && H.G('op').you.life === 40, [H.life(), H.asked.slice(-4)]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Skirk Ridge Exhumer', () => {
  const label = 'Skirk Ridge Exhumer: Festering Goblin';
  const H = mk({ me: ['Skirk Ridge Exhumer', 'Opt'], op: ['Savannah Lions'], op2: [] }, { cards });
  H.put('me:Skirk Ridge Exhumer'); H.put('me:Opt', 'hand'); H.put('op:Savannah Lions');
  H.ans.cards = ['Opt'];
  check(`${label}: activated`, H.activate('me:Skirk Ridge Exhumer', 0, { pool: ['B'] }) === true);
  const fg = H.G('me').bf.find(o => o.isToken && o.def.name === 'Festering Goblin');
  check(`${label}: my Festering Goblin`, !!fg && H.z('me', 'graveyard').includes('Opt'), [H.bf('me'), H.z('me', 'graveyard')]);
  if (!fg) return;
  H.aim(H.G('me'), 'op:Savannah Lions');
  H.G('me').move(fg, 'graveyard'); H.settle();
  check(`${label}: it died: op's Lions -1/-1 (dead)`, H.z('op', 'graveyard').includes('Savannah Lions'), [H.bf('op'), H.asked.slice(-3)]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// ── named tokens, Vehicles, Equipment ──
const tokOf = (H, seat, name) => H.G(seat).bf.find(o => o.isToken && o.def.name === name);
const noTokens = (H, label, seats) => check(`${label}: no token for ${seats.join(' / ')}`, seats.every(s => !H.G(s).bf.some(o => o.isToken)), seats.map(s => H.bf(s)));
const sagaTo = (H, name, before) => { const o = H.put('me:' + name); o.counters.lore = before; H.turn('me', {}); return o; };
run('Ka-Zar of the Savage Land', () => {
  const label = 'Ka-Zar: Zabu (landfall)';
  const H = mk({ me: ['Ka-Zar of the Savage Land', 'Bojuka Bog'], op: ['Bojuka Bog'], op2: [] }, { cards, ai: true });
  H.cast('me:Ka-Zar of the Savage Land');
  check(`${label}: my Zabu 2/2`, !!tokOf(H, 'me', 'Zabu') && H.pt('me:Zabu') === '2/2', H.bf('me'));
  noTokens(H, label, ['op', 'op2']);
  H.put('op:Bojuka Bog');
  check(`${label}: op's land: no counter`, H.ctr('me:Zabu') === 0);
  H.put('me:Bojuka Bog');
  check(`${label}: my land: a +1/+1 counter on Zabu`, H.ctr('me:Zabu') === 1 && H.pt('me:Zabu') === '3/3', [H.ctr('me:Zabu'), H.pt('me:Zabu')]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Ral and the Implicit Maze', () => {
  const label = 'Ral and the Implicit Maze III: Spellgorger Weird';
  const H = mk({ me: ['Ral and the Implicit Maze', 'Opt', 'Hill Giant'], op: ['Shock'], op2: [] }, { cards, ai: true });
  sagaTo(H, 'Ral and the Implicit Maze', 2);
  check(`${label}: my Spellgorger Weird`, !!tokOf(H, 'me', 'Spellgorger Weird'), H.bf('me'));
  noTokens(H, label, ['op', 'op2']);
  H.cast('op:Shock', { aim: 'player:op2' });
  check(`${label}: op's spell: no counter`, H.ctr('me:Spellgorger Weird') === 0);
  H.cast('me:Hill Giant');
  check(`${label}: my creature spell: no counter`, H.ctr('me:Spellgorger Weird') === 0);
  H.cast('me:Opt');
  check(`${label}: my noncreature spell: a counter`, H.ctr('me:Spellgorger Weird') === 1, H.ctr('me:Spellgorger Weird'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('The Coming of Galactus', () => {
  const label = 'The Coming of Galactus IV: Galactus';
  const H = mk({ me: ['The Coming of Galactus'], op: ['Bojuka Bog'], op2: ['Bojuka Bog'] }, { cards, ai: true });
  H.put('op:Bojuka Bog'); H.put('op2:Bojuka Bog');
  sagaTo(H, 'The Coming of Galactus', 3);
  const g = tokOf(H, 'me', 'Galactus');
  check(`${label}: my 16/16 Galactus, flying and trample`, !!g && H.pt('me:Galactus') === '16/16' && H.kws('me:Galactus').includes('flying') && H.kws('me:Galactus').includes('trample'), g && [H.pt('me:Galactus'), H.kws('me:Galactus')]);
  noTokens(H, label, ['op', 'op2']);
  if (!g) return; g.sick = false;
  H.aim(H.G('me'), 'op:Bojuka Bog');
  H.turn('me', { attack: [['me:Galactus', 'op']] });
  check(`${label}: it attacked: op's land destroyed`, H.z('op', 'graveyard').includes('Bojuka Bog') && H.bf('op2').some(x => /^Bojuka Bog/.test(x)), [H.bf('op'), H.bf('op2'), H.log(/Bog|Galactus/)]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('There and Back Again', () => {
  const label = 'There and Back Again III: Smaug';
  const H = mk({ me: ['There and Back Again'], op: [], op2: [] }, { cards, ai: true });
  sagaTo(H, 'There and Back Again', 2);
  const sm = tokOf(H, 'me', 'Smaug');
  check(`${label}: my 6/6 Smaug, flying and haste`, !!sm && H.pt('me:Smaug') === '6/6' && H.kws('me:Smaug').includes('haste'), H.bf('me'));
  if (!sm) return;
  H.G('me').move(sm, 'graveyard'); H.settle();
  const tr = H.G('me').bf.filter(o => o.isToken && /treasure/i.test(o.def.name)).length;
  check(`${label}: Smaug died: fourteen Treasures for me`, tr === 14, tr);
  noTokens(H, label, ['op', 'op2']);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Mu Yanling, Wind Rider', () => {
  const label = 'Mu Yanling: Vehicle with crew 1';
  const H = mk({ me: ['Mu Yanling, Wind Rider'], op: [], op2: [] }, { cards, ai: true });
  H.cast('me:Mu Yanling, Wind Rider');
  const v = tokOf(H, 'me', 'Vehicle'), me = H.G('me');
  check(`${label}: my Vehicle, not a creature yet, crew 1`, !!v && !me.isCreature(v) && me.crewOf(v) === 1, v && [me.isCreature(v), v.def.crew]);
  noTokens(H, label, ['op', 'op2']);
  if (!v) return;
  const mu = H.ref('me:Mu Yanling, Wind Rider').o;
  check(`${label}: crewed by Mu Yanling`, me.crew(v, [mu]) !== false); H.settle();
  check(`${label}: a 3/2 creature with flying (Mu Yanling's static)`, me.isCreature(v) && H.pt('me:Vehicle') === '3/2' && H.kws('me:Vehicle').includes('flying') && mu.tapped, [me.isCreature(v), H.pt('me:Vehicle'), H.kws('me:Vehicle')]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Lita, Mechanical Engineer', () => {
  const label = 'Lita: Zeppelin with flying and crew 3';
  const H = mk({ me: ['Lita, Mechanical Engineer', 'Savannah Lions', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Lita, Mechanical Engineer'); H.put('me:Savannah Lions'); H.put('me:Hill Giant');
  check(`${label}: activated`, H.activate('me:Lita, Mechanical Engineer', 0, { pool: ['W', 'C', 'C', 'C'] }) === true);
  const z = tokOf(H, 'me', 'Zeppelin'), me = H.G('me');
  check(`${label}: my Zeppelin, crew 3`, !!z && me.crewOf(z) === 3 && !me.isCreature(z), z && z.def.crew);
  noTokens(H, label, ['op', 'op2']);
  if (!z) return;
  check(`${label}: Savannah Lions (power 2) can't crew it`, me.crew(z, [H.ref('me:Savannah Lions').o]) === false && !me.isCreature(z));
  check(`${label}: Hill Giant (power 3) crews it`, me.crew(z, [H.ref('me:Hill Giant').o]) !== false); H.settle();
  check(`${label}: a 5/5 flying creature`, me.isCreature(z) && H.pt('me:Zeppelin') === '5/5' && H.kws('me:Zeppelin').includes('flying'), [H.pt('me:Zeppelin'), H.kws('me:Zeppelin')]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Mabel, Heir to Cragflame', () => {
  const label = 'Mabel: Cragflame';
  const H = mk({ me: ['Mabel, Heir to Cragflame', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Hill Giant'); H.cast('me:Mabel, Heir to Cragflame');
  const c = tokOf(H, 'me', 'Cragflame');
  check(`${label}: my Cragflame`, !!c, H.bf('me'));
  noTokens(H, label, ['op', 'op2']);
  if (!c) return;
  check(`${label}: equip {2} to Hill Giant`, H.activate('me:Cragflame', 0, { aim: 'me:Hill Giant', pool: ['C', 'C'] }) === true && c.attachedTo === H.ref('me:Hill Giant').o, c.attachedTo && c.attachedTo.def.name);
  const k = H.kws('me:Hill Giant');
  check(`${label}: Giant 4/4 with vigilance, trample, haste`, H.pt('me:Hill Giant') === '4/4' && ['vigilance', 'trample', 'haste'].every(x => k.includes(x)), [H.pt('me:Hill Giant'), k]);
  check(`${label}: Mabel unchanged by it`, !H.kws('me:Mabel, Heir to Cragflame').includes('trample'));
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Nahiri, the Lithomancer', () => {
  const label = 'Nahiri -10: Stoneforged Blade';
  const H = mk({ me: ['Nahiri, the Lithomancer', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Hill Giant'); const n = H.put('me:Nahiri, the Lithomancer'); n.counters.loyalty = 10;
  check(`${label}: -10 activated`, H.activate('me:Nahiri, the Lithomancer', 2, { loyalty: true }) === true);
  const b = tokOf(H, 'me', 'Stoneforged Blade');
  check(`${label}: my indestructible Stoneforged Blade`, !!b && H.kws('me:Stoneforged Blade').includes('indestructible'), H.bf('me'));
  noTokens(H, label, ['op', 'op2']);
  if (!b) return;
  check(`${label}: equip {0} to Hill Giant`, H.activate('me:Stoneforged Blade', 0, { aim: 'me:Hill Giant' }) === true && b.attachedTo === H.ref('me:Hill Giant').o);
  check(`${label}: Giant 8/8 double strike`, H.pt('me:Hill Giant') === '8/8' && H.kws('me:Hill Giant').includes('double strike'), [H.pt('me:Hill Giant'), H.kws('me:Hill Giant')]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Triskelavus', () => {
  const label = 'Triskelavus: Triskelavite';
  const H = mk({ me: ['Triskelavus'], op: ['Savannah Lions'], op2: ['Savannah Lions'] }, { cards });
  H.put('op:Savannah Lions'); H.put('op2:Savannah Lions');
  H.cast('me:Triskelavus');
  check(`${label}: enters with three counters`, H.ctr('me:Triskelavus') === 3, H.ctr('me:Triskelavus'));
  check(`${label}: activated ({1}, remove a counter)`, H.activate('me:Triskelavus', 0, { pool: ['C'] }) === true && H.ctr('me:Triskelavus') === 2);
  const t = tokOf(H, 'me', 'Triskelavite');
  check(`${label}: my 1/1 flying Triskelavite`, !!t && H.kws('me:Triskelavite').includes('flying'), H.bf('me'));
  noTokens(H, label, ['op', 'op2']);
  if (!t) return;
  check(`${label}: sacrificed for 1 damage to op2's Lions`, H.activate('me:Triskelavite', 0, { aim: 'op2:Savannah Lions' }) === true);
  check(`${label}: the Triskelavite is gone, op2's Lions died, op's lives`, !tokOf(H, 'me', 'Triskelavite') && H.z('op2', 'graveyard').includes('Savannah Lions') && H.bf('op').includes('Savannah Lions'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

// ── tokens given to opponents: whose creatures must attack, whose upkeep, whose Garruk ──
run('Goblin Spymaster', () => {
  const label = 'Goblin Spymaster: op\'s end step Goblin';
  const H = mk({ me: ['Goblin Spymaster'], op: ['Hill Giant'], op2: ['Savannah Lions'] }, { cards, ai: true });
  H.put('me:Goblin Spymaster'); H.put('op:Hill Giant'); H.put('op2:Savannah Lions');
  H.turn('op', {});
  const gb = tokOf(H, 'op', 'Goblin');
  check(`${label}: op (that player) got the Goblin`, !!gb && !tokOf(H, 'me', 'Goblin') && !tokOf(H, 'op2', 'Goblin'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  if (!gb) return;
  const l0 = ['me', 'op2'].map(s => H.G(s).you.life).reduce((a, b) => a + b);
  H.turn('op', {});
  check(`${label}: on op's next turn op's creatures attacked though op chose no attack (Giant 3 + Goblin 1)`, l0 - ['me', 'op2'].map(s => H.G(s).you.life).reduce((a, b) => a + b) === 4, H.life());
  const l2 = ['me', 'op'].map(s => H.G(s).you.life).reduce((a, b) => a + b);
  H.turn('op2', {});
  check(`${label}: op2's creatures are not forced`, ['me', 'op'].map(s => H.G(s).you.life).reduce((a, b) => a + b) === l2, H.life());
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Pursued Whale', () => {
  const label = 'Pursued Whale: each opponent\'s Pirate';
  const H = mk({ me: ['Pursued Whale'], op: ['Hill Giant'], op2: [] }, { cards, ai: true });
  H.put('op:Hill Giant');
  H.cast('me:Pursued Whale');
  check(`${label}: op and op2 each got a Pirate, I did not`, !!tokOf(H, 'op', 'Pirate') && !!tokOf(H, 'op2', 'Pirate') && !tokOf(H, 'me', 'Pirate'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  const pi = tokOf(H, 'op', 'Pirate'), wh = H.ref('me:Pursued Whale').o;
  check(`${label}: the Pirate can't block`, pi && H.t.canBlock(H.G('op'), pi, H.G('me'), wh) === false);
  check(`${label}: the Whale itself can block (its token's words are not its own)`, H.t.canBlock(H.G('me'), wh, H.G('op'), H.ref('op:Hill Giant').o) === true);
  for (const o of H.G('op').bf) o.sick = false;
  const l0 = H.G('me').you.life + H.G('op2').you.life;
  H.turn('op', {});
  check(`${label}: op's creatures attacked (Giant 3 + Pirate 1, the Whale may block)`, H.G('op').bf.every(o => !H.G('op').isCreature(o) || o.tapped || o.zone !== 'battlefield') || l0 > H.G('me').you.life + H.G('op2').you.life, [H.life(), H.bf('op')]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Relic Robber', () => {
  const label = 'Relic Robber: that player\'s Goblin Construct';
  const H = mk({ me: ['Relic Robber'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Relic Robber');
  H.turn('me', { attack: [['me:Relic Robber', 'op2']] });
  const gc = tokOf(H, 'op2', 'Goblin Construct');
  check(`${label}: op2 (dealt the damage) got it; not me, not op`, !!gc && !tokOf(H, 'op', 'Goblin Construct') && !tokOf(H, 'me', 'Goblin Construct'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check(`${label}: op2 took 2`, H.G('op2').you.life === 38, H.life());
  H.ref('me:Relic Robber').o.tapped = false;
  check(`${label}: it can't block; Relic Robber itself can`, gc && H.t.canBlock(H.G('op2'), gc, H.G('me'), H.ref('me:Relic Robber').o) === false && H.t.canBlock(H.G('me'), H.ref('me:Relic Robber').o, H.G('op2'), gc) === true);
  H.turn('op', {});
  check(`${label}: op's upkeep: nothing`, H.G('op2').you.life === 38 && H.G('op').you.life === 40, H.life());
  H.turn('op2', {});
  check(`${label}: op2's upkeep: it deals 1 to op2 (its controller)`, H.G('op2').you.life === 37 && H.G('me').you.life === 40 && H.G('op').you.life === 40, H.life());
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});
run('Garruk, Cursed Huntsman', () => {
  const label = 'Garruk 0: two Wolves';
  const H = mk({ me: ['Garruk, Cursed Huntsman'], op: [], op2: [] }, { cards, ai: true });
  const gk = H.put('me:Garruk, Cursed Huntsman'); const l0 = gk.counters.loyalty;
  check(`${label}: 0 activated`, H.activate('me:Garruk, Cursed Huntsman', 0, { loyalty: true }) === true);
  const w = H.G('me').bf.filter(o => o.isToken && o.def.name === 'Wolf');
  check(`${label}: two Wolves for me`, w.length === 2 && !H.G('op').bf.some(o => o.isToken), H.bf('me'));
  H.G('me').move(w[0], 'graveyard'); H.settle();
  check(`${label}: a Wolf died: Garruk +1 loyalty`, gk.counters.loyalty === l0 + 1, [l0, gk.counters.loyalty]);
  check(`${label}: no gaps`, !H.skips().length, H.skips());
});

console.log(`sim-part-t132: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
