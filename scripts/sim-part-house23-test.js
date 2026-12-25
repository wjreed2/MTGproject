#!/usr/bin/env node
'use strict';
// House-deck playtest of 23 Dec 2026 (93 four-player games, every house deck in four): the faults the logs showed, each
// played on the three-seat table of scripts/sim-seat-harness.js with the real cards and the exact outcome the rules give.
// Every row is a class of cards, shown on the cards that were seen. Card rows + IR: scripts/fixtures/parts/house23-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/house23-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const nm = o => o.def.name;
const T = (decks, o) => mk(Object.assign({ me: [], op: [], op2: [] }, decks), Object.assign({ ai: true, cards }, o || {}));
const toGy = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s); g.move(o, 'graveyard'); return o; };
const count = (H, seat, name) => H.G(seat).bf.filter(o => nm(o) === name).length;
const lifeOf = (H, seat) => H.G(seat).you.life;

console.log('A card type the data filed as a supertype is still a card type (28 cards)');
row('Summon: Yojimbo is an enchantment', () => {
  const H = T({ me: ["Historian's Boon", 'Summon: Yojimbo', 'Nyxborn Hydra'] });
  H.put("me:Historian's Boon"); const s0 = count(H, 'me', 'Soldier');
  H.cast('me:Summon: Yojimbo', {});
  const y = H.G('me').bf.find(o => nm(o) === 'Summon: Yojimbo');
  check('Yojimbo is an enchantment creature', !!y && y.def.types.has('enchantment') && y.def.types.has('creature'), y && [...y.def.types]);
  check("Historian's Boon makes a Soldier for it", count(H, 'me', 'Soldier') === s0 + 1, [s0, count(H, 'me', 'Soldier')]);
  const h = H.find('me:Nyxborn Hydra');
  check('Nyxborn Hydra is an enchantment creature', h.def.types.has('enchantment') && h.def.types.has('creature') && !h.def.supertypes.has('enchantment'), [...h.def.types]);
});

console.log('Card types among cards in a graveyard are counted as types, not cards');
row('Ursine Monstrosity, Nethergoyf', () => {
  const H = T({ me: ['Ursine Monstrosity', 'Nethergoyf', 'Shock', 'Lightning Bolt', 'Gray Ogre', 'Hill Giant'] });
  for (const c of ['Shock', 'Lightning Bolt', 'Gray Ogre', 'Hill Giant']) toGy(H, 'me:' + c);
  H.put('me:Nethergoyf');
  check('Nethergoyf is 2/3 with instants and creatures in the graveyard (four cards)', H.pt('me:Nethergoyf') === '2/3', H.pt('me:Nethergoyf'));
  H.put('me:Ursine Monstrosity');
  let pt = '?', types = 0;
  H.turn('me', { main2: () => { pt = H.pt('me:Ursine Monstrosity'); types = new Set(H.G('me').you.graveyard.flatMap(o => [...o.def.types])).size; } });
  check('Ursine Monstrosity gets +1/+1 for each card type', pt === (3 + types) + '/' + (3 + types), [pt, types, H.G('me').you.graveyard.length]);
});

console.log("A graveyard count is of the graveyard the words name: target player's, that player's, all");
row('Corpse Augur: creature cards in target player\'s graveyard', () => {
  const H = T({ me: ['Corpse Augur'], op: ['Hill Giant x3'], op2: ['Hill Giant'] });
  for (let i = 0; i < 3; i++) toGy(H, 'op:Hill Giant');
  H.put('me:Corpse Augur'); const g = H.G('me'); const h0 = g.you.hand.length, l0 = g.you.life;
  g.pilot.chooseTargetPlayer = () => ({ opp: g.opps.find(p => p.game === H.G('op')) });
  g.move(g.bf.find(o => nm(o) === 'Corpse Augur'), 'graveyard'); H.settle();
  check('draws 3 and loses 3 (the opponent\'s three creature cards, not its own one)', g.you.hand.length - h0 === 3 && l0 - g.you.life === 3, [g.you.hand.length - h0, l0 - g.you.life, H.log(/Augur|draw|life/, 5)]);
});
row('The Mouth of Sauron: instants and sorceries in that player\'s graveyard', () => {
  const H = T({ me: ['The Mouth of Sauron', 'Shock x3'], op: ['Shock', 'Forest x6'], op2: [] });
  for (let i = 0; i < 3; i++) toGy(H, 'me:Shock'); toGy(H, 'op:Shock');
  const g = H.G('me'), og = H.G('op');
  og.you.library.sort((a, b) => (nm(a) === 'Forest' ? 0 : 1) - (nm(b) === 'Forest' ? 0 : 1)); og.you.library.reverse();
  g.pilot.chooseTargetPlayer = () => ({ opp: g.opps.find(p => p.game === og) });
  H.cast('me:The Mouth of Sauron', {});
  const army = g.bf.find(o => (o.def.subLc || []).includes('army'));
  const want = og.you.graveyard.filter(o => o.def.types.has('instant') || o.def.types.has('sorcery')).length;
  check('the Army gets one counter for each in the milled player\'s graveyard', !!army && ((army.counters || {})['+1/+1'] || 0) === want && want < 3, [army && army.counters, want, og.you.graveyard.map(nm)]);
});
row('Nighthowler, Bonehoard: creature cards in all graveyards', () => {
  const H = T({ me: ['Nighthowler', 'Bonehoard', 'Hill Giant'], op: ['Hill Giant x2'], op2: ['Gray Ogre'] });
  toGy(H, 'me:Hill Giant'); toGy(H, 'op:Hill Giant'); toGy(H, 'op:Hill Giant'); toGy(H, 'op2:Gray Ogre');
  H.put('me:Nighthowler');
  check('Nighthowler is 4/4 with four creature cards across three graveyards', H.pt('me:Nighthowler') === '4/4', H.pt('me:Nighthowler'));
  H.put('me:Bonehoard');
  const germ = H.G('me').bf.find(o => /Germ/.test(nm(o)));
  check('Bonehoard\'s Germ is 4/4', !!germ && H.G('me').chars(germ).power === 4 && H.G('me').chars(germ).toughness === 4, germ && [H.G('me').chars(germ).power, H.G('me').chars(germ).toughness]);
});

console.log('"For each … they control" is each player\'s own count');
row('Stern Judge', () => {
  const H = T({ me: ['Stern Judge', 'Swamp x2'], op: ['Swamp x4'], op2: [] });
  H.put('me:Stern Judge'); H.put('me:Swamp'); for (let i = 0; i < 3; i++) H.put('op:Swamp');
  const g = H.G('me'); g.bf.forEach(o => { o.sick = false; });
  const l = ['me', 'op', 'op2'].map(s => lifeOf(H, s));
  H.activate('me:Stern Judge', 0, {});
  const d = ['me', 'op', 'op2'].map((s, i) => l[i] - lifeOf(H, s));
  check('I lose 1, the player with three Swamps loses 3, the third player none', d.join() === '1,3,0', d);
});
row('Waiting in the Weeds', () => {
  const H = T({ me: ['Waiting in the Weeds', 'Forest x4'], op: ['Forest x6'], op2: [] });
  for (let i = 0; i < 3; i++) H.put('op:Forest');
  H.cast('me:Waiting in the Weeds', {});
  const mine = H.G('me').bf.filter(o => nm(o) === 'Forest' && !o.tapped).length;
  check('each player gets a Cat for each of their own untapped Forests', count(H, 'op', 'Cat') === 3 && count(H, 'op2', 'Cat') === 0 && count(H, 'me', 'Cat') === mine, [count(H, 'me', 'Cat'), mine, count(H, 'op', 'Cat'), count(H, 'op2', 'Cat')]);
});

console.log('Black Market Connections and Maskwood Nexus are not every creature type themselves (reminder text is not a rule)');
row("Liliana's Contract", () => {
  const H = T({ me: ["Liliana's Contract", 'Bloodgift Demon', 'Rakdos, Patron of Chaos', 'Black Market Connections', 'Maskwood Nexus', 'Mistform Ultimus', 'Hill Giant'] });
  const F = require('../engine2/sim/filter');
  for (const c of ['Black Market Connections', 'Bloodgift Demon', 'Rakdos, Patron of Chaos', "Liliana's Contract"]) H.put('me:' + c);
  const g = H.G('me'), lc = g.bf.find(o => nm(o) === "Liliana's Contract"), cond = lc.def.triggers.map(r => (r.a || r).trigger.condition).find(Boolean);
  check('two Demons and Black Market Connections are not four Demons', F.condition(g, cond, { src: lc }) === false, F.condition(g, cond, { src: lc }));
  check('Black Market Connections is no Demon', !F.hasSub(g, g.bf.find(o => nm(o) === 'Black Market Connections'), 'demon'));
  H.put('me:Maskwood Nexus'); H.put('me:Hill Giant'); H.put('me:Mistform Ultimus');
  check('Maskwood Nexus is no Dwarf itself', !F.hasSub(g, g.bf.find(o => nm(o) === 'Maskwood Nexus'), 'dwarf'));
  check('… and makes Hill Giant one', F.hasSub(g, g.bf.find(o => nm(o) === 'Hill Giant'), 'dwarf'));
  check('Mistform Ultimus is every creature type', F.hasSub(g, g.bf.find(o => nm(o) === 'Mistform Ultimus'), 'dwarf'));
});

console.log('A spell or ability is cast or activated only when every target its words require is there (601.2c, 602.2b)');
const castable = (H, name) => { const g = H.G('me'); const o = H.find('me:' + name, ['hand']) || H.put('me:' + name, 'hand'); for (const c of 'WUBRG') for (let i = 0; i < 6; i++) g.you.pool.push(c); const r = g.castable(o, 'hand'); g.you.pool.length = 0; return !!r; };
row('a second target the data left in the words', () => {
  for (const c of ['Ram Through', 'Rabid Bite']) {
    const H = T({ me: [c, 'Gray Ogre'], op: ['Hill Giant'] }); H.put('op:Hill Giant');
    check(c + ': not with no creature of your own', !castable(H, c));
    H.put('me:Gray Ogre');
    check(c + ': yes with one', castable(H, c));
  }
});
row('a number of targets', () => {
  let H = T({ me: ['Victimize', 'Runeclaw Bear', 'Gray Ogre', 'Hill Giant'] }); H.put('me:Hill Giant'); toGy(H, 'me:Runeclaw Bear');
  check('Victimize: not with one creature card in the graveyard', !castable(H, 'Victimize'));
  toGy(H, 'me:Gray Ogre');
  check('Victimize: yes with two', castable(H, 'Victimize'));
  H = T({ me: ['Hex', 'Hill Giant x3'], op: ['Gray Ogre x3'] }); for (let i = 0; i < 3; i++) H.put('me:Hill Giant'); for (let i = 0; i < 2; i++) H.put('op:Gray Ogre');
  check('Hex: not with five creatures (its commander aside)', !castable(H, 'Hex'));
  H.put('op:Gray Ogre');
  check('Hex: yes with six', castable(H, 'Hex'));
  H = T({ me: ['Agony Warp'], op: ['Gray Ogre'] }); H.put('op:Gray Ogre');
  check('Agony Warp: its two targets may be one creature', castable(H, 'Agony Warp'));
});
row('a target with nothing to choose', () => {
  let H = T({ me: ['Galvanic Discharge', "Dreadmaw's Ire", 'Doom Blade', 'Giant Growth', 'Dread Return', 'Hill Giant'] });
  for (const c of ['Galvanic Discharge', "Dreadmaw's Ire", 'Doom Blade', 'Giant Growth', 'Dread Return']) check(c + ': not on an empty table', !castable(H, c));
  H.put('me:Hill Giant');
  check("Dreadmaw's Ire: not while nothing attacks", !castable(H, "Dreadmaw's Ire"));
  check('Giant Growth, Galvanic Discharge: yes with a creature', castable(H, 'Giant Growth') && castable(H, 'Galvanic Discharge'));
  H.G('me').bf.find(o => nm(o) === 'Hill Giant').attacking = true;
  check("Dreadmaw's Ire: yes on an attacker", castable(H, "Dreadmaw's Ire"));
});
row('Dread Return flashback: what its cost sacrifices is no target for it', () => {
  const H = T({ me: ['Dread Return', 'Hill Giant x4'] }); const g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('me:Hill Giant');
  const inGy = H.find('me:Hill Giant', ['library', 'hand']); g.move(inGy, 'graveyard');
  const dr = H.find('me:Dread Return', ['library', 'hand']); g.move(dr, 'graveyard');
  const i = g.castable(dr, 'flashback'); check('castable with a creature card in the graveyard', !!i);
  if (i) { g.cast(dr, i); H.settle(); }
  check('the card that was in the graveyard comes back', inGy.zone === 'battlefield' && g.bf.filter(o => nm(o) === 'Hill Giant').length === 1, [inGy.zone, g.bf.map(nm)]);
});
row('Goblin Welder', () => {
  const H = T({ me: ['Goblin Welder', 'Sol Ring x2'] }); H.put('me:Goblin Welder'); H.put('me:Sol Ring');
  const g = H.G('me'), w = g.bf.find(o => nm(o) === 'Goblin Welder'); w.sick = false;
  const rec = w.def.activated[0];
  check('not with no artifact card in a graveyard', !g.activatable(w, rec));
  toGy(H, 'me:Sol Ring');
  check('yes with one', !!g.activatable(w, rec));
});

console.log("An ability paid for with its permanent's own counters is not cut off at forty uses");
row('Walking Ballista', () => {
  const H = T({ me: ['Walking Ballista', 'Forest x10'] }); const g = H.G('me');
  H.cast('me:Walking Ballista', { x: 60 }); const b = g.bf.find(o => nm(o) === 'Walking Ballista'); b.sick = false;
  const real = require('../engine2/sim/pilot.js').makePilot(); for (const k of Object.keys(real)) if (k !== 'respond') g.pilot[k] = real[k];
  H.G('op').you.life = 25; H.G('op2').you.life = 25;
  H.turn('me', {});
  check('sixty counters finish two players at 25', lifeOf(H, 'op') <= 0 && lifeOf(H, 'op2') <= 0, H.life());
});

console.log('"This creature gets +1/+0" filed as a chosen creature is the creature itself (5 cards)');
row('Scourge of Valkas, Torpid Moloch', () => {
  const H = T({ me: ['Scourge of Valkas', 'Hill Giant', 'Mountain x2'] });
  H.put('me:Hill Giant'); H.put('me:Scourge of Valkas'); H.put('me:Mountain');
  const r = H.activate('me:Scourge of Valkas');
  check('Scourge of Valkas pumps itself, not the Giant', !!r && H.pt('me:Scourge of Valkas') === '5/4' && H.pt('me:Hill Giant') === '3/3', [r, H.pt('me:Scourge of Valkas'), H.pt('me:Hill Giant')]);
  const RS = require('../engine2/sim/read/self_subject');
  check('reader: the subject alone', RS.selfAlone('This creature loses defender until end of turn.', 'Torpid Moloch') && !RS.selfAlone('This creature and target creature each get +1/+1.', 'X') && !RS.selfAlone('This creature or another Dragon gets +1/+0.', 'X'));
});

console.log('A fixed row of triggers is not an endless loop; a true loop reaches the players it reaches');
row('Xyris + Impact Tremors', () => {
  const H = T({ me: ['Prosperity', 'Xyris, the Writhing Storm', 'Impact Tremors', 'Island x20'], op: ['Island x30'], op2: ['Island x30'] });
  H.put('me:Xyris, the Writhing Storm'); H.put('me:Impact Tremors');
  const r = H.cast('me:Prosperity', { x: 4 });
  check('each opponent draws 4: eight Snakes, 8 life each, nobody out', !!r && lifeOf(H, 'op') === 32 && lifeOf(H, 'op2') === 32, H.life());
  check('not called a loop', H.log(/loop:/, 200).length === 0, H.log(/loop:/, 3));
});
row('Sanguine Bond + Exquisite Blood still ends the game', () => {
  const H = T({ me: ['Sanguine Bond', 'Exquisite Blood', 'Lightning Bolt', 'Mountain'], op: ['Island x10'], op2: ['Island x10'] });
  H.put('me:Sanguine Bond'); H.put('me:Exquisite Blood'); H.put('me:Mountain');
  H.cast('me:Lightning Bolt', { aim: 'op' }); H.settle();
  check('both opponents out', lifeOf(H, 'op') <= 0 && lifeOf(H, 'op2') <= 0, H.life());
});

console.log('One sentence of damage the data filed as two effects deals to each player once');
row('End the Festivities, Volcanic Fallout, Khan, The Fall of Kroog, Hail Storm, Plague Spitter', () => {
  const play = (c, f) => { const H = T({ me: [c, 'Craw Wurm', 'Island x10'], op: ['Craw Wurm', 'Island x10'], op2: ['Craw Wurm', 'Island x10'] });
    for (const s of ['me', 'op', 'op2']) H.put(s + ':Craw Wurm'); H.put('op:Island');
    const g = H.G('me'); g.pilot.chooseTargetPlayer = () => ({ opp: g.opps.find(p => p.game === H.G('op')) });
    f(H); H.settle();
    const dm = s => { const o = H.G(s).bf.find(x => nm(x) === 'Craw Wurm'); return o ? o.damage || 0 : 'gone'; };
    return [lifeOf(H, 'me'), lifeOf(H, 'op'), lifeOf(H, 'op2'), dm('me'), dm('op'), dm('op2')].join(' '); };
  const cast = c => H => H.cast('me:' + c, { aim: 'op' });
  check('End the Festivities: 1 to each opponent and to their creatures', play('End the Festivities', cast('End the Festivities')) === '40 39 39 0 1 1', play('End the Festivities', cast('End the Festivities')));
  check('Volcanic Fallout: 2 to each creature and each player', play('Volcanic Fallout', cast('Volcanic Fallout')) === '38 38 38 2 2 2', play('Volcanic Fallout', cast('Volcanic Fallout')));
  check('Khan: 1 to each opponent and their creatures', play('Khan, Despot by Design', cast('Khan, Despot by Design')) === '40 39 39 0 1 1', play('Khan, Despot by Design', cast('Khan, Despot by Design')));
  check('The Fall of Kroog: 3 to that player, 1 to that player\'s creatures only', play('The Fall of Kroog', cast('The Fall of Kroog')) === '40 37 40 0 1 0', play('The Fall of Kroog', cast('The Fall of Kroog')));
  check('Hail Storm: 1 to you and to each creature you control', play('Hail Storm', cast('Hail Storm')) === '39 40 40 1 0 0', play('Hail Storm', cast('Hail Storm')));
  const sp = play('Plague Spitter', H => { const o = H.put('me:Plague Spitter'); H.G('me').sacrifice(o); });
  check('Plague Spitter dies: 1 to each creature and each player', sp === '39 39 39 1 1 1', sp);
});

const realPilot = g => { const real = require('../engine2/sim/pilot.js').makePilot(); for (const k of Object.keys(real)) if (k !== 'respond') g.pilot[k] = real[k]; };
console.log('A player who has left the game: nobody takes their place');
row('double strike: the second strike does not go to a player who was not attacked', () => {
  const H = T({ me: ['Fencing Ace', 'Island x10'], op: ['Island x10'], op2: ['Island x10'] });
  H.put('me:Fencing Ace'); H.G('op').you.life = 1; realPilot(H.G('me'));
  H.turn('me', {});
  check('op is out, op2 untouched', lifeOf(H, 'op') <= 0 && lifeOf(H, 'op2') === 40, H.life());
});
row('Bloodchief Ascension: triggers for a player who just died take nothing from anyone else', () => {
  const H = T({ me: ['Bloodchief Ascension', 'Tome Scour', 'Island x10'], op: ['Island x30'], op2: ['Island x30'] });
  const b = H.put('me:Bloodchief Ascension'); b.counters = { quest: 3 }; H.G('op').you.life = 2;
  const g = H.G('me'); g.pilot.chooseTargetPlayer = () => ({ opp: g.opps.find(p => p.game === H.G('op')) });
  H.cast('me:Tome Scour', { aim: 'op' }); H.settle();
  check('op out, op2 at 40, I gained 2 once', lifeOf(H, 'op') <= 0 && lifeOf(H, 'op2') === 40 && lifeOf(H, 'me') === 42, H.life());
});

console.log('Pilot: a spell that only helps its target is not cast on an opponent\'s creature (reported 23 Dec, Angelfire Ignition)');
row('Angelfire Ignition', () => {
  const set = own => { const H = T({ me: ['Angelfire Ignition', 'Feather, the Redeemed', 'Plains x5', 'Mountain x5'], op: ['Craw Wurm', 'Island x10'], op2: ['Island x10'] });
    const g = H.G('me'); realPilot(g); g.move(g.commander, 'exile');
    if (own) H.put('me:Feather, the Redeemed'); H.put('op:Craw Wurm'); for (let i = 0; i < 3; i++) { H.put('me:Plains'); H.put('me:Mountain'); }
    g.you.hand.slice().forEach(o => g.move(o, 'library', { bottom: true })); g.move(H.find('me:Angelfire Ignition', ['library', 'hand']), 'hand');
    H.turn('me', {}); return H; };
  let H = set(false);
  check('no creature of its own: held', H.log(/cast Angelfire Ignition/, 200).length === 0 && !(H.G('op').bf.find(o => nm(o) === 'Craw Wurm').counters || {})['+1/+1'], H.log(/Angelfire|targeting/, 4));
  H = set(true);
  check('with Feather out: cast on Feather', H.log(/targeting Feather/, 200).length > 0, H.log(/Angelfire|targeting/, 4));
});

const ctr = (H, s) => { const o = H.G(s.split(':')[0]).bf.find(x => nm(x) === s.split(':')[1]); return o ? (o.counters || {})['+1/+1'] || 0 : 'gone'; };
console.log('"Whenever a <kind> you control …, put a counter on it": the permanent the trigger is about (17 cards)');
row('Rakish Heir, Railway Brawler, Rite of Passage', () => {
  let H = T({ me: ['Rakish Heir', 'Child of Night', 'Bloodthrone Vampire'] }); for (const c of ['Rakish Heir', 'Child of Night', 'Bloodthrone Vampire']) H.put('me:' + c);
  H.turn('me', { attack: [['me:Child of Night', 'op']] });
  check('Rakish Heir: the Vampire that connected gets the counter', ctr(H, 'me:Child of Night') === 1 && ctr(H, 'me:Bloodthrone Vampire') === 0 && ctr(H, 'me:Rakish Heir') === 0, [ctr(H, 'me:Child of Night'), ctr(H, 'me:Bloodthrone Vampire'), ctr(H, 'me:Rakish Heir')]);
  H = T({ me: ['Railway Brawler', 'Hill Giant', 'Craw Wurm'] }); H.put('me:Hill Giant'); H.put('me:Railway Brawler'); H.cast('me:Craw Wurm');
  check('Railway Brawler: the creature that entered, X its own power', ctr(H, 'me:Hill Giant') === 0 && ctr(H, 'me:Craw Wurm') === 6, [ctr(H, 'me:Hill Giant'), ctr(H, 'me:Craw Wurm')]);
  H = T({ me: ['Rite of Passage', 'Hill Giant', 'Craw Wurm', 'Marauding Raptor'] }); H.put('me:Craw Wurm'); H.put('me:Rite of Passage'); H.put('me:Marauding Raptor'); H.cast('me:Hill Giant');
  check('Rite of Passage: the creature that was dealt damage', ctr(H, 'me:Hill Giant') === 1 && ctr(H, 'me:Craw Wurm') === 0, [ctr(H, 'me:Hill Giant'), ctr(H, 'me:Craw Wurm')]);
});

console.log('Costs');
row('a reduction the printed cost does not use up comes off the kicker (601.2f)', () => {
  const H = T({ me: ['Goblin Electromancer', 'Burst Lightning'], op: ['Hill Giant'] }); H.put('me:Goblin Electromancer'); H.put('op:Hill Giant');
  const r = H.cast('me:Burst Lightning', { pool: ['R', 'C', 'C', 'C'], kicked: true, aim: 'op', keepPool: true });
  check('Burst Lightning kicked under Goblin Electromancer: {3}{R}', !!r && H.G('me').you.pool.length === 0 && lifeOf(H, 'op') === 36, [!!r, H.G('me').you.pool, H.life()]);
});
row('"Sacrifice a Food: add mana" sacrifices a Food', () => {
  const H = T({ me: ['Gilded Goose', 'Prosperous Innkeeper', 'Hill Giant', 'Forest x30'] }); for (let i = 0; i < 3; i++) H.put('me:Forest');
  H.cast('me:Prosperous Innkeeper'); H.put('me:Gilded Goose');
  const r = H.cast('me:Hill Giant', { noMana: true }), bf = H.G('me').bf.map(nm);
  check('Gilded Goose with an older Treasure: the Food goes, the Treasure stays', !!r && bf.includes('Treasure') && !bf.includes('Food'), bf);
});

console.log('"You draw a card and target opponent may draw a card": one each');
row('Tataru Taru, Willie Lumpkin', () => {
  const H = T({ me: ['Tataru Taru', 'Hill Giant x30'], op: ['Hill Giant x30'], op2: ['Hill Giant x30'] }); const h = s => H.G(s).you.hand.length;
  H.put('me:Tataru Taru', 'hand'); const b = ['me', 'op', 'op2'].map(h); H.cast('me:Tataru Taru'); H.settle();
  const a = ['me', 'op', 'op2'].map(h);
  check('Tataru Taru: you draw one (net 0 after casting it), the opponent at most one', a[0] - b[0] === 0 && a[1] - b[1] <= 1 && a[2] === b[2], [b, a]);
});

console.log('"Those creatures" of an attack trigger are the attackers (Frontier Warmonger, Love on the Battlefield)');
const atBlocks = (H, f) => { let seen = null; for (const s of ['me', 'op', 'op2']) { const p = H.G(s).pilot, cb = p.chooseBlocks; p.chooseBlocks = (gg, atk) => { seen = f(); return cb ? cb(gg, atk) : new Map(); }; } return () => seen; };
row('Frontier Warmonger', () => {
  const H = T({ me: ['Hill Giant'], op: ['Goblin Piker'], op2: ['Frontier Warmonger', 'Goblin Piker'] }); H.put('me:Hill Giant'); H.put('op2:Frontier Warmonger'); H.put('op2:Goblin Piker');
  const s = atBlocks(H, () => ['me:Hill Giant', 'op2:Frontier Warmonger', 'op2:Goblin Piker'].map(x => H.kws(x).includes('menace')));
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('the creature attacking its opponent gains menace; its own creatures do not', JSON.stringify(s()) === '[true,false,false]', s());
});
row('Frontier Warmonger, attacked itself', () => {
  const H = T({ me: ['Hill Giant'], op2: ['Frontier Warmonger'] }); H.put('me:Hill Giant'); H.put('op2:Frontier Warmonger');
  const s = atBlocks(H, () => H.kws('me:Hill Giant').includes('menace'));
  H.turn('me', { attack: [['me:Hill Giant', 'op2']] });
  check('a creature attacking the Warmonger\'s controller gains nothing', s() === false, s());
});
row('Love on the Battlefield', () => {
  const H = T({ me: ['Hill Giant', 'Craw Wurm', 'Goblin Piker', 'Love on the Battlefield'] }); for (const n of ['Hill Giant', 'Craw Wurm', 'Goblin Piker', 'Love on the Battlefield']) H.put('me:' + n);
  const s = atBlocks(H, () => ['Hill Giant', 'Craw Wurm', 'Goblin Piker'].map(x => H.kws('me:' + x).includes('first strike')));
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Craw Wurm', 'op']] });
  check('the two attackers gain first strike, the creature at home does not', JSON.stringify(s()) === '[true,true,false]', s());
  check('each gets its +1/+1 counter for the damage', H.pt('me:Hill Giant') === '4/4' && H.pt('me:Craw Wurm') === '7/5', [H.pt('me:Hill Giant'), H.pt('me:Craw Wurm')]);
});

console.log('"Target creature that player controls becomes a Coward" (Gornog, the Red Reaper)');
row('Gornog', () => {
  const H = T({ me: ['Gornog, the Red Reaper'], op: ['Hill Giant'] }); H.put('me:Gornog, the Red Reaper'); H.put('op:Hill Giant');
  const og = H.G('op'), hg = og.bf.find(o => nm(o) === 'Hill Giant');
  og.pilot.chooseBlocks = (gg, atk) => new Map([[atk[0], [hg]]]);
  H.turn('me', { attack: [['me:Gornog, the Red Reaper', 'op']] });
  const F = require('../engine2/sim/filter.js');
  check('the defender\'s creature is a Coward and no longer a Giant', F.hasSub(og, hg, 'coward') && !F.hasSub(og, hg, 'giant'));
  check('the Coward cannot block the Warrior, which hits for 2+1', lifeOf(H, 'op') === 37 && hg.zone === 'battlefield', [H.life(), hg.zone]);
});

console.log('"That player" of a damage trigger is the controller of the source (Michiko Konda, Truth Seeker)');
row('Michiko Konda', () => {
  const H = T({ me: ['Michiko Konda, Truth Seeker'], op: ['Lightning Bolt', 'Hill Giant'], op2: ['Hill Giant'] }); H.put('me:Michiko Konda, Truth Seeker'); H.put('op:Hill Giant'); H.put('op2:Hill Giant');
  const r = H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'] }); H.settle();
  check('the player whose Bolt hit sacrifices; the other opponent does not', !!r && lifeOf(H, 'me') === 37 && count(H, 'op', 'Hill Giant') === 0 && count(H, 'op2', 'Hill Giant') === 1, [!!r, H.life(), H.bf('op'), H.bf('op2')]);
});

console.log('"Whenever A, or B, or C": one trigger for each event, not one with the rest as a condition (Syr Konrad, the Grim)');
row('Syr Konrad', () => {
  const H = T({ me: ['Syr Konrad, the Grim', 'Hill Giant', 'Goblin Piker'], op: ['Hill Giant'] }); H.put('me:Syr Konrad, the Grim'); H.put('me:Hill Giant'); H.put('op:Hill Giant'); H.put('me:Goblin Piker', 'graveyard'); H.settle();
  const b = lifeOf(H, 'op'), d = s => b - lifeOf(H, s);
  { const g = H.G('me'); g.move(g.bf.find(o => nm(o) === 'Hill Giant'), 'graveyard'); } H.settle();
  check('another creature dies: 1 to each opponent, once', d('op') === 1 && d('op2') === 1, H.life());
  const g = H.G('me'); g.move(g.you.graveyard.find(o => nm(o) === 'Goblin Piker'), 'exile'); H.settle();
  check('a creature card leaves your graveyard: 1 more', d('op') === 2 && d('op2') === 2, H.life());
  const og = H.G('op'); og.move(og.bf.find(o => nm(o) === 'Hill Giant'), 'graveyard'); H.settle();
  check('an opponent\'s creature dies: 1 more', d('op') === 3, H.life());
  og.move(og.you.graveyard.find(o => nm(o) === 'Hill Giant'), 'exile'); H.settle();
  check('a creature card leaves an opponent\'s graveyard: nothing', d('op') === 3, H.life());
});

console.log('"That entered this turn" is this player\'s turn, not the round (about 50 cards)');
row('Octomancer', () => {
  const H = T({ me: ['Dragon Fodder', 'Mountain x10'], op: ['Mountain x10'], op2: ['Octomancer', 'Mountain x10'] }); H.put('op2:Octomancer'); H.put('me:Dragon Fodder', 'hand');
  const toks = () => H.G('op2').bf.filter(o => o.isToken).length;
  H.turn('me', { main1: () => H.cast('me:Dragon Fodder', { keepTurn: true }) });
  const a = toks(); H.t.round--; H.turn('op', {}); const b = toks();   // (the round number is shared by the seats of a real game)
  check('a token that entered on this turn is copied at its end step', a === 1, a);
  check('at the next player\'s end step nothing entered this turn: no copy', b === a, [a, b]);
});

console.log('"Put a counter on equipped creature" with nothing equipped does nothing');
row("Tarrian's Soulcleaver", () => {
  const H = T({ me: ["Tarrian's Soulcleaver", 'Hill Giant', 'Goblin Piker', 'Craw Wurm'] }); for (const n of ["Tarrian's Soulcleaver", 'Hill Giant', 'Goblin Piker', 'Craw Wurm']) H.put('me:' + n);
  const g = H.G('me'), by = n => g.bf.find(o => nm(o) === n), cs = n => ((by(n).counters || {})['+1/+1'] || 0);
  g.move(by('Goblin Piker'), 'graveyard'); H.settle();
  check('unattached: no creature gets the counter', cs('Hill Giant') === 0 && cs('Craw Wurm') === 0, [cs('Hill Giant'), cs('Craw Wurm')]);
  by("Tarrian's Soulcleaver").attachedTo = by('Craw Wurm'); g.dirty();
  g.move(by('Hill Giant'), 'graveyard'); H.settle();
  check('attached: the equipped creature gets it', cs('Craw Wurm') === 1, cs('Craw Wurm'));
});

console.log('A keyword given to a whole group reaches every creature of it (21 cards)');
row('End-Raze Forerunners', () => {
  const H = T({ me: ['End-Raze Forerunners', 'Hill Giant', 'Craw Wurm'] }); H.put('me:Hill Giant'); H.put('me:Craw Wurm'); H.cast('me:End-Raze Forerunners'); H.settle();
  const k = ['Hill Giant', 'Craw Wurm'].map(n => ['vigilance', 'trample'].every(x => H.kws('me:' + n).includes(x)));
  check('both other creatures are 2 bigger with vigilance and trample', k[0] && k[1] && H.pt('me:Hill Giant') === '5/5' && H.pt('me:Craw Wurm') === '8/6', [k, H.pt('me:Hill Giant'), H.pt('me:Craw Wurm')]);
});

console.log('"If you put a Cave onto the battlefield this way"');
row('Spelunking', () => {
  for (const [land, gain] of [['Mountain', 0], ['Pit of Offerings', 4]]) {
    const H = T({ me: ['Spelunking', land, 'Hill Giant x20'] }); H.put('me:' + land, 'hand'); H.cast('me:Spelunking'); H.settle();
    check('Spelunking putting in ' + land + ': ' + gain + ' life', lifeOf(H, 'me') === 40 + gain && H.bf('me').includes(land), [H.life(), H.bf('me')]);
  }
});

console.log('An overloaded spell\'s "each creature that had a counter put on it this way" is every creature it reached');
row('Spectacular Showdown', () => {
  const H = T({ me: ['Hill Giant', 'Goblin Piker'], op: ['Spectacular Showdown', 'Craw Wurm x2'], op2: ['Craw Wurm x2'] });
  for (const c of ['me:Hill Giant', 'me:Goblin Piker', 'op:Craw Wurm', 'op2:Craw Wurm']) H.put(c);
  const r = H.cast('op:Spectacular Showdown', { mode: 'overload' }); H.settle();
  const all = ['me', 'op', 'op2'].flatMap(x => H.G(x).bf.filter(o => H.G(x).isCreature(o)));
  check('overloaded: every creature has the counter and is goaded', !!r && all.length === 4 && all.every(o => (o.counters || {})['double strike'] === 1 && !!o.goad), all.map(o => [nm(o), o.counters, !!o.goad]));
});

console.log('"Whenever one or more nonland cards are milled … up to X target creatures": X is the whole mill, one trigger');
row('The Wise Mothman', () => {
  for (const [spell, opt] of [['Glimpse the Unthinkable', { aim: 'op' }], ['Maddening Cacophony', { noKick: true }]]) {
    const mine = ['The Wise Mothman', 'Hill Giant', 'Craw Wurm', 'Goblin Piker'];
    const H = T({ me: mine.concat([spell]), op: ['Hill Giant x60'], op2: ['Hill Giant x60'] }); for (const c of mine) H.put('me:' + c);
    for (const x of ['op', 'op2']) { const y = H.G(x).you; y.library = y.library.filter(o => nm(o) === 'Hill Giant'); }
    H.cast('me:' + spell, opt); H.settle();
    const cs = H.G('me').bf.filter(o => mine.includes(nm(o))).map(o => (o.counters || {})['+1/+1'] || 0);
    check(spell + ': one counter on each of the four creatures', JSON.stringify(cs) === '[1,1,1,1]', cs);
  }
});

console.log('"Triggers an additional time" doubles keyword attack triggers too (Isshin, Two Heavens as One)');
row('Isshin', () => {
  for (const withI of [false, true]) {
    const H = T({ me: ['Isshin, Two Heavens as One', 'Voice of Victory', 'Goblin Wardriver', 'Hill Giant'] }); if (withI) H.put('me:Isshin, Two Heavens as One');
    for (const c of ['Voice of Victory', 'Goblin Wardriver', 'Hill Giant']) H.put('me:' + c);
    H.turn('me', { attack: [['me:Voice of Victory', 'op'], ['me:Goblin Wardriver', 'op'], ['me:Hill Giant', 'op']] });
    // Voice 1 + Wardriver 2 + Giant 3 = 6; each mobilize 2 makes 2 Warriors (1 each); each battle cry gives +1/+0 to the two other
    // declared attackers (it resolves before the Warriors arrive: the controller's order)
    const k = withI ? 2 : 1, want = 40 - (6 + 2 * k + 2 * k);
    check((withI ? 'with' : 'without') + ' Isshin: mobilize and battle cry ' + (withI ? 'twice' : 'once'), lifeOf(H, 'op') === want, [H.life(), want]);
  }
});

console.log('"Each player creates … The tokens are goaded": its controller\'s own token too (Rendmaw, Creaking Nest)');
row('Rendmaw', () => {
  const H = T({ me: ['Rendmaw, Creaking Nest'] }); H.cast('me:Rendmaw, Creaking Nest'); H.settle();
  const birds = ['me', 'op', 'op2'].map(x => H.G(x).bf.filter(o => o.isToken));
  check('three Birds, each goaded', birds.every(b => b.length === 1 && !!b[0].goad), birds.map(b => b.map(o => [nm(o), !!o.goad])));
});

console.log('"Those tokens plus that many Squirrels": token copies count too (Chatterfang, Squirrel General)');
row('Chatterfang', () => {
  const H = T({ me: ['Chatterfang, Squirrel General', 'Hill Giant', 'Quasiduplicate'] }); H.put('me:Chatterfang, Squirrel General'); H.put('me:Hill Giant');
  H.cast('me:Quasiduplicate', { aim: 'me:Hill Giant' }); H.settle();
  const tk = H.G('me').bf.filter(o => o.isToken).map(nm).sort();
  check('Quasiduplicate under Chatterfang: the copy and a Squirrel', JSON.stringify(tk) === '["Hill Giant","Squirrel"]', tk);
});

console.log('"That creature" inside an "if" arm is the ability\'s one target (27 cards)');
row('Vines of Vastwood', () => {
  const H = T({ me: ['Vines of Vastwood', 'Hill Giant', 'Craw Wurm'] }); H.put('me:Hill Giant'); H.put('me:Craw Wurm');
  H.cast('me:Vines of Vastwood', { aim: 'me:Hill Giant', kicked: true }); H.settle();
  check('kicked: the targeted creature gets +4/+4, the other nothing', H.pt('me:Hill Giant') === '7/7' && H.pt('me:Craw Wurm') === '6/4', [H.pt('me:Hill Giant'), H.pt('me:Craw Wurm')]);
});
row('Fear of Immobility', () => {
  const H = T({ me: ['Fear of Immobility'], op: ['Colossal Dreadmaw'] }); H.put('op:Colossal Dreadmaw');
  H.cast('me:Fear of Immobility', { aim: 'op:Colossal Dreadmaw' }); H.settle();
  const o = H.G('op').bf.find(x => nm(x) === 'Colossal Dreadmaw');
  check('an opponent\'s creature is tapped and gets the stun counter', !!o && o.tapped && (o.counters || {}).stun === 1, o && [o.tapped, o.counters]);
});

console.log('"Spells you cast from your graveyard cost {2} less": only those, not spells from the hand');
row('Emet-Selch, Doc Aurlock', () => {
  const costs = helper => {
    const H = T({ me: [helper || 'Hill Giant', 'Think Twice', 'Divination', 'Island x20'] }); if (helper) H.put('me:' + helper); H.put('me:Think Twice', 'graveyard'); H.put('me:Divination', 'hand');
    for (let i = 0; i < 6; i++) H.put('me:Island');
    const g = H.G('me'); g.phase = 'main1';
    const c = n => { const o = g.you.graveyard.concat(g.you.hand).find(x => nm(x) === n), r = o && g.castable(o); return r ? r.cost.generic + r.cost.pips.length : null; };
    return [c('Think Twice'), c('Divination')];
  };
  const base = costs(null);
  for (const helper of ['Emet-Selch of the Third Seat', 'Doc Aurlock, Grizzled Genius']) {
    const got = costs(helper);
    check(helper + ': the flashback costs less, the spell in hand the same', got[0] != null && got[0] < base[0] && got[1] === base[1], [base, got]);
  }
});

console.log('The copy of a clone spell enters as a copy of something too (Volo, Guide to Monsters)');
row('Clever Impersonator copied by Volo', () => {
  const H = T({ me: ['Volo, Guide to Monsters', 'Hill Giant', 'Clever Impersonator'], op: ['Solemn Simulacrum'] }); H.put('me:Volo, Guide to Monsters'); H.put('me:Hill Giant'); H.put('op:Solemn Simulacrum');
  H.cast('me:Clever Impersonator'); H.settle();
  const bf = H.G('me').bf, tok = bf.filter(o => o.isToken);
  check('the token copy is on the battlefield as a copy of a permanent, not a 0/0 that died', tok.length === 1 && nm(tok[0]) !== 'Clever Impersonator' && !H.z('me', 'graveyard').includes('Clever Impersonator'), [bf.map(o => nm(o) + (o.isToken ? '(token)' : '')), H.z('me', 'graveyard')]);
});

console.log('Single cards the logs showed wrong');
row('Jolted Awake', () => {
  for (const [card, back] of [['Goblin Piker', true], ['Solemn Simulacrum', false]]) {
    const H = T({ me: ['Jolted Awake', card, 'Hill Giant'] }); H.put('me:Hill Giant'); H.put('me:' + card, 'graveyard');
    H.cast('me:Jolted Awake'); H.settle();
    const g = H.G('me'), en = (g.you.pcounters || {}).energy || 0, hg = g.bf.find(o => nm(o) === 'Hill Giant');
    check('Jolted Awake with ' + card + ': the player gets the energy, ' + (back ? 'pays 2 and it returns' : 'keeps it (cannot pay 4)'), !(hg.counters || {}).energy && en === (back ? 0 : 2) && H.bf('me').includes(card) === back, [en, hg.counters, H.bf('me')]);
  }
});
row('Wildfire Devils', () => {
  const d = ['Forest x10', 'Divination'], H = T({ me: ['Wildfire Devils'].concat(d), op: d, op2: d });
  for (const x of ['me', 'op', 'op2']) { H.put(x + ':Forest', 'graveyard'); H.put(x + ':Divination', 'graveyard'); }
  H.cast('me:Wildfire Devils'); H.settle();
  const ex = ['me', 'op', 'op2'].flatMap(x => H.z(x, 'exile')), gy = ['me', 'op', 'op2'].flatMap(x => H.z(x, 'graveyard'));
  check('only an instant or sorcery card is exiled; every Forest stays', JSON.stringify(ex) === '["Divination"]' && gy.filter(n => n === 'Forest').length === 3, [ex, gy]);
  check('its copy is cast: two cards drawn', H.z('me', 'hand').length === 2, H.z('me', 'hand'));
});
row('Grazilaxx, Illithid Scholar', () => {
  const H = T({ me: ['Grazilaxx, Illithid Scholar', 'Hill Giant'], op: ['Colossal Dreadmaw'] }); H.put('me:Grazilaxx, Illithid Scholar'); H.put('me:Hill Giant'); H.put('op:Colossal Dreadmaw');
  H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { attack: [['me:Grazilaxx, Illithid Scholar', 'op'], ['me:Hill Giant', 'op']], blocks: { 'op:Colossal Dreadmaw': 'me:Grazilaxx, Illithid Scholar' } });
  check('blocked itself, it returns itself; the unblocked attacker stays', H.z('me', 'hand').includes('Grazilaxx, Illithid Scholar') && H.G('me').bf.some(o => nm(o) === 'Hill Giant'), [H.z('me', 'hand'), H.bf('me')]);
});
row('Summons of Saruman', () => {
  const H = T({ me: ['Summons of Saruman', 'Colossal Dreadmaw', 'Opt x30'] }); H.put('me:Colossal Dreadmaw', 'graveyard');
  const g = H.G('me'); g.you.library = g.you.library.filter(o => nm(o) === 'Opt' || nm(o) === 'Summons of Saruman');
  const r = H.cast('me:Summons of Saruman', { x: 2 }); H.settle();
  check('a creature already in the graveyard is not cast', !!r && !H.bf('me').includes('Colossal Dreadmaw') && H.z('me', 'graveyard').includes('Colossal Dreadmaw'), [H.bf('me'), H.z('me', 'graveyard')]);
  check('a milled instant within X is cast free (Opt draws a card)', H.z('me', 'hand').length === 1 && H.z('me', 'graveyard').filter(n => n === 'Opt').length === 2, [H.z('me', 'hand'), H.z('me', 'graveyard')]);
});
row('One Ring to Rule Them All', () => {
  const H = T({ me: ['One Ring to Rule Them All', 'Craw Wurm', 'Forest x30'], op: ['Forest x30'], op2: ['Forest x30'] }); H.put('me:Craw Wurm');
  H.cast('me:One Ring to Rule Them All'); H.settle();
  const n = ['me', 'op', 'op2'].map(x => H.z(x, 'graveyard').length);
  check('chapter I: each player mills the Ring-bearer\'s power (6)', JSON.stringify(n) === '[6,6,6]', n);
});

console.log('A player who dies on their own turn: the turn still has its end step, and their lost life still counts');
row('Bloodchief Ascension', () => {
  const H = T({ me: ['Hill Giant'], op: ['Bloodchief Ascension'] }); H.put('op:Bloodchief Ascension');
  const g = H.G('me'); H.turn('me', { main1: () => { g.loseLife(40); g.table.settle(); } });
  const o = H.G('op').bf.find(x => nm(x) === 'Bloodchief Ascension');
  check('the end step happens and sees the life the departed player lost', g.eliminated && (o.counters || {}).quest === 1, [g.eliminated, o.counters]);
});

console.log('A spell\'s mana value counts its X while it is on the stack');
row('Saruman, the White Hand', () => {
  for (const [n, opt, want] of [['Divination', {}, 3], ['Blaze', { x: 4, aim: 'player:op' }, 5]]) {
    const H = T({ me: ['Saruman, the White Hand', n] }); H.put('me:Saruman, the White Hand'); H.cast('me:' + n, opt); H.settle();
    const a = H.G('me').bf.find(o => /Army/.test(nm(o)));
    check(`${n}${opt.x ? ' with X=' + opt.x : ''}: amass ${want}`, !!a && ((a.counters || {})['+1/+1'] || 0) === want, a && a.counters);
  }
});
row("Y'shtola, Night's Blessed", () => {
  for (const [x, want] of [[1, 0], [2, 1]]) {
    const H = T({ me: ["Y'shtola, Night's Blessed", 'Blaze'] }); H.put("me:Y'shtola, Night's Blessed"); H.cast('me:Blaze', { x, aim: 'player:op' }); H.settle();
    check(`Blaze X=${x} is mana value ${x + 1}: ${want ? 'a' : 'no'} trigger`, H.log(/Y'shtola.* triggers \(cast_spell\)/, 5).length === want, H.log(/Y'shtola/, 5));
  }
});

console.log('Incubate N: one Incubator with N counters; nothing lands on the source');
row('Eyes of Gitaxias', () => {
  const H = T({ me: ['Eyes of Gitaxias'] }); H.cast('me:Eyes of Gitaxias'); H.settle();
  const inc = H.G('me').bf.filter(o => /Incubator/.test(nm(o)));
  check('incubate 3: one Incubator token with three +1/+1 counters', inc.length === 1 && (inc[0].counters || {})['+1/+1'] === 3, inc.map(o => o.counters));
});
row('Converter Beast', () => {
  const H = T({ me: ['Converter Beast'] }); H.put('me:Converter Beast');
  const g = H.G('me'), b = g.bf.find(o => nm(o) === 'Converter Beast'), inc = g.bf.filter(o => /Incubator/.test(nm(o)));
  check('incubate 5: the Incubator has five counters, the Beast none', inc.length === 1 && (inc[0].counters || {})['+1/+1'] === 5 && !((b.counters || {})['+1/+1']), [inc.map(o => o.counters), b.counters]);
});

console.log('A dice spell that is only being weighed rolls nothing');
row('Reckless Endeavor', () => {
  const { makePilot } = require('../engine2/sim/pilot.js');
  const H = T({ me: ['Reckless Endeavor', 'Mountain x6'] }); H.put('me:Mountain'); H.put('me:Mountain');
  const g = H.G('me'), c = g.you.library.find(c => nm(c) === 'Reckless Endeavor'); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.hand.push(c);
  const real = makePilot(); H.turn('me', { main1: () => real.mainPhase(g) });
  check('in hand and not castable: no die is rolled', H.log(/rolled/, 50).length === 0 && H.z('me', 'hand').includes('Reckless Endeavor'), H.log(/rolled/, 5));
  const H2 = T({ me: ['Reckless Endeavor'], op: ['Hill Giant'] }); H2.put('op:Hill Giant'); H2.cast('me:Reckless Endeavor'); H2.settle();
  check('cast, it rolls its two dice', H2.log(/rolled/, 50).length >= 1, H2.log(/Reckless|rolled/, 6));
});

console.log('A token-only damage trigger hears tokens only');
row('Curiosity Crafter', () => {
  for (const [who, want] of [['Hill Giant', 0], ['Goblin', 1]]) {
    const H = T({ me: ['Curiosity Crafter', 'Hill Giant', 'Dragon Fodder'] }); H.put('me:Curiosity Crafter'); H.put('me:Hill Giant'); H.cast('me:Dragon Fodder'); H.settle();
    H.turn('op', {}); H.turn('op2', {}); H.turn('me', { attack: [['me:' + who, 'op']] });
    check(`${who} connects: ${want} draw${want === 1 ? '' : 's'}`, H.log(/Curiosity Crafter triggers/, 20).length === want, H.log(/Curiosity Crafter/, 5));
  }
});

console.log('A card is not exiled from hand for mana to pay for itself');
row('Simian Spirit Guide', () => {
  const H = T({ me: ['Simian Spirit Guide', 'Mountain x4'] }); H.put('me:Mountain'); H.put('me:Mountain'); H.put('me:Simian Spirit Guide', 'hand');
  const g = H.G('me'), o = g.you.hand.find(x => nm(x) === 'Simian Spirit Guide');
  check('with two lands the Guide (3) cannot be cast off its own mana', !g.castable(o, 'hand'), null);
  H.put('me:Mountain');
  check('with three lands it can', !!g.castable(o, 'hand'), null);
});

console.log('"It becomes night. Then transform …": night comes first, and daybound permanents turn only with day and night');
row('Tovolar, Dire Overlord', () => {
  const H = T({ me: ['Tovolar, Dire Overlord', 'Weaver of Blossoms', 'Outland Liberator', 'Hill Giant x4'] });
  H.put('me:Tovolar, Dire Overlord'); H.put('me:Weaver of Blossoms'); H.put('me:Outland Liberator');
  H.t.setDayNight('day'); const g = H.G('me'); for (const s of ['me', 'op', 'op2']) H.G(s).you.spellsThisTurn = 1;
  H.turn('me', { main1: () => { g.you.spellsThisTurn = 1; } });
  const names = g.bf.map(nm);
  check('it is night after the upkeep trigger', H.t.dayNight === 'night', H.t.dayNight);
  check('all three are on their night faces (not turned back by the "transform any number")', ['Tovolar, the Midnight Scourge', 'Blossom-Clad Werewolf', 'Frenzied Trapbreaker'].every(n => names.includes(n)), names);
});

console.log('Each creature shrinks by its own controller\'s poison counters');
row('Phyresis Outbreak', () => {
  const H = T({ me: ['Phyresis Outbreak'], op: ['Hill Giant'], op2: ['Hill Giant'] }); H.put('op:Hill Giant'); H.put('op2:Hill Giant'); H.G('op2').you.poison = 1;
  H.cast('me:Phyresis Outbreak'); H.settle();
  check('one counter: 2/2; two counters: 1/1', H.pt('op:Hill Giant') === '2/2' && H.pt('op2:Hill Giant') === '1/1', [H.pt('op:Hill Giant'), H.pt('op2:Hill Giant')]);
});

console.log('Creatures with lethal damage die together');
row('Lhurgoyf', () => {
  for (const first of [true, false]) {
    const H = T({ me: ['Pyroclasm', 'Lhurgoyf', 'Llanowar Elves', 'Elvish Mystic'] });
    if (first) H.put('me:Lhurgoyf'); H.put('me:Llanowar Elves'); H.put('me:Elvish Mystic'); if (!first) H.put('me:Lhurgoyf');
    H.cast('me:Pyroclasm'); H.settle();
    check(`Lhurgoyf (0/1) entered ${first ? 'first' : 'last'}: it dies with the Elves`, H.z('me', 'graveyard').includes('Lhurgoyf'), H.z('me', 'graveyard'));
  }
});

console.log('"You may discard two cards. If you do": not with one card in hand');
row('Thrilling Discovery', () => {
  const H = T({ me: ['Thrilling Discovery', 'Hill Giant', 'Mountain x10'] }); const g = H.G('me');
  g.you.hand.length = 0; const c = g.you.library.find(x => nm(x) === 'Hill Giant'); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.hand.push(c);
  g.pilot.wantsDiscard = () => true; H.cast('me:Thrilling Discovery'); H.settle();
  check('nothing is discarded and nothing drawn', H.z('me', 'hand').filter(n => n === 'Hill Giant').length === 1 && !H.z('me', 'graveyard').includes('Hill Giant') && H.log(/draws 3/, 5).length === 0, [H.z('me', 'hand'), H.z('me', 'graveyard')]);
});

console.log('Cost reductions reach a spell cast face down');
row('Obscuring Aether', () => {
  for (const [red, lands, want] of [[null, 2, false], ['Obscuring Aether', 2, true], ['Dream Chisel', 2, true], ['Ugin, the Ineffable', 1, true]]) {
    const H = T({ me: ['Boltbender', 'Forest x4'].concat(red ? [red] : []) }); const g = H.G('me');
    for (let i = 0; i < lands; i++) H.put('me:Forest'); if (red) H.put('me:' + red); H.put('me:Boltbender', 'hand');
    const o = g.you.hand.find(x => nm(x) === 'Boltbender');
    check(`${red || 'no reducer'}, ${lands} land${lands === 1 ? '' : 's'}: face down ${want ? 'castable' : 'not castable'}`, !!g.castable(o, 'facedown') === want, null);
  }
});

console.log('"A permanent an opponent owns enters under your control": not your own');
row('Brainstealer Dragon', () => {
  const H = T({ me: ['Brainstealer Dragon', 'Mind Stone'] }); H.cast('me:Brainstealer Dragon'); H.settle(); H.cast('me:Mind Stone'); H.settle();
  check('your own permanents cost nobody life', H.life() === 'me=40 op=40 op2=40', H.life());
});

console.log('A permanent that enters as a copy makes the original\'s "as this enters" choices');
row('Sculpting Steel', () => {
  for (const [cl, orig, key] of [['Sculpting Steel', "Herald's Horn", 'chosenType'], ['Clone', 'Metallic Mimic', 'chosenType'], ['Clone', 'Iona, Shield of Emeria', 'chosenColor'], ['Sculpting Steel', 'Pithing Needle', 'chosenName']]) {
    const H = T({ me: [cl, 'Hill Giant x6'], op: [orig] }); H.put('op:' + orig); const src = H.G('op').bf.find(o => nm(o) === orig);
    H.cast('me:' + cl, { aim: ['op:' + orig] }); H.settle();
    const cp = H.G('me').bf.find(o => o !== src && nm(o) === orig);
    check(`${cl} as ${orig}: the copy chooses`, !!cp && cp[key] != null, cp && cp[key]);
  }
});

console.log('"Put a stun counter on each of them" stored with no targets of its own');
row('Homesickness', () => {
  const H = T({ me: ['Homesickness'], op: ['Hill Giant', 'Colossal Dreadmaw'] }); H.put('op:Hill Giant'); H.put('op:Colossal Dreadmaw');
  H.cast('me:Homesickness', { aim: ['player:me', 'op:Hill Giant', 'op:Colossal Dreadmaw'] }); H.settle();
  const xs = H.G('op').bf.filter(o => /Hill Giant|Colossal Dreadmaw/.test(nm(o)));
  check('every creature it tapped has a stun counter', xs.some(o => o.tapped) && xs.filter(o => o.tapped).every(o => (o.counters || {}).stun === 1), xs.map(o => [nm(o), o.tapped, o.counters]));
});

console.log('"Other" in a trigger about another permanent entering leaves that permanent out');
row('Valakut, the Molten Pinnacle', () => {
  for (const [others, want] of [[4, 0], [5, 1]]) {
    const H = T({ me: ['Valakut, the Molten Pinnacle', 'Mountain x10'] }); H.put('me:Valakut, the Molten Pinnacle'); for (let i = 0; i < others; i++) H.put('me:Mountain');
    const n0 = H.log(/Valakut, the Molten Pinnacle triggers/, 50).length; H.put('me:Mountain'); H.settle();
    check(`a Mountain enters with ${others} others: ${want ? 'it triggers' : 'no trigger'}`, H.log(/Valakut, the Molten Pinnacle triggers/, 50).length - n0 === want, H.log(/Valakut/, 5));
  }
});

console.log('A choice that is no target is not held to shroud; equip needs a legal target');
row('Season of Gathering', () => {
  const H = T({ me: ['Season of Gathering', 'Runeclaw Bear', 'Lightning Greaves', 'Forest x20'] }); const g = H.G('me');
  H.put('me:Runeclaw Bear'); H.put('me:Lightning Greaves'); H.activate('me:Lightning Greaves', 0, { aim: ['me:Runeclaw Bear'] }); H.settle();
  g.you.hand.slice().forEach(o => g.move(o, 'library')); const b = g.bf.find(o => nm(o) === 'Runeclaw Bear');
  H.cast('me:Season of Gathering'); H.settle();
  check('the shrouded creature takes the counters and the spell resolves', g.hasKw(b, 'shroud') && ((b.counters || {})['+1/+1'] || 0) >= 1 && H.log(/fizzles/, 5).length === 0, [b.counters, H.log(/fizzle|draws/, 5)]);
});
row('Bonesplitter', () => {
  const H = T({ me: ['Bonesplitter', 'Runeclaw Bear', 'Lightning Greaves', 'Forest x20'] }); const g = H.G('me');
  H.put('me:Runeclaw Bear'); H.put('me:Lightning Greaves'); H.put('me:Bonesplitter'); for (let i = 0; i < 4; i++) H.put('me:Forest');
  const eq = g.bf.find(o => nm(o) === 'Bonesplitter'), rec = eq.def.activated[0];
  check('with a bare creature the equip can be activated', !!g.activatable(eq, rec), null);
  H.activate('me:Lightning Greaves', 0, { aim: ['me:Runeclaw Bear'] }); H.settle(); g.bf.forEach(o => { o.tapped = false; });
  check('with only a shrouded creature it cannot', !g.activatable(eq, rec), null);
});

console.log('A card that leaves exile or a graveyard keeps none of its counters; an Aura forgets its old host');
row('Suspend', () => {
  const H = T({ me: ['Suspend'], op: ['Hill Giant'] }); H.put('op:Hill Giant'); const o = H.G('op').bf.find(x => nm(x) === 'Hill Giant');
  H.cast('me:Suspend', { aim: ['op:Hill Giant'] }); H.settle();
  check('exiled with two time counters', o.zone === 'exile' && (o.counters || {}).time === 2, [o.zone, o.counters]);
  H.G('op').move(o, 'hand');
  check('moved on, it has none', !o.counters || !o.counters.time, o.counters);
});
row('Animate Dead', () => {
  for (const aura of ['Animate Dead', 'Necromancy']) {
    const H = T({ me: [aura, 'Colossal Dreadmaw', 'Swamp x10'] }); const g = H.G('me'); H.put('me:Colossal Dreadmaw', 'graveyard');
    H.cast('me:' + aura); H.settle();
    const w = g.bf.find(o => nm(o) === 'Colossal Dreadmaw'); check(`${aura}: the first cast returns the creature`, !!w, H.bf('me'));
    if (!w) continue;
    g.sacrifice(w); g.sba(); H.settle();
    const a = g.you.graveyard.find(o => nm(o) === aura); check(`${aura}: it follows its creature to the graveyard`, !!a, [H.bf('me'), H.z('me', 'graveyard')]);
    if (!a) continue;
    g.move(a, 'hand'); H.cast('me:' + aura); H.settle();
    check(`${aura}: cast again, it returns the creature again`, g.bf.some(o => nm(o) === 'Colossal Dreadmaw') && g.bf.some(o => nm(o) === aura), [H.bf('me'), H.z('me', 'graveyard')]);
  }
});

console.log('Overload: each card in the graveyard, not one');
row("Mizzix's Mastery", () => {
  const H = T({ me: ["Mizzix's Mastery", 'Lava Spike', 'Shock', 'Divination', 'Mountain x12'], op: ['Forest x8'] }); const g = H.G('me');
  for (const n of ['Lava Spike', 'Shock', 'Divination']) H.put('me:' + n, 'graveyard'); for (let i = 0; i < 9; i++) H.put('me:Mountain');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); H.put("me:Mizzix's Mastery", 'hand'); const o = g.you.hand.find(x => nm(x) === "Mizzix's Mastery");
  const was = H.t.active; H.t.active = g; const info = g.castable(o, 'overload'); check('castable with overload', !!info, null);
  if (info) { g.cast(o, info); H.settle(); }
  H.t.active = was;
  check('all three are exiled and a copy of each is cast', ['Lava Spike', 'Shock', 'Divination'].every(n => H.z('me', 'exile').includes(n)) && H.log(/casts a copy of/, 20).length === 3, [H.z('me', 'exile'), H.z('me', 'graveyard')]);
});

console.log('"During your turn, spells you cast cost {1} less for each …": every spell, on your turn');
row('Temur Battlecrier', () => {
  const H = T({ me: ['Temur Battlecrier', 'Craw Wurm x3', 'Divination', 'Island x4'] }); const g = H.G('me');
  H.put('me:Temur Battlecrier'); for (let i = 0; i < 3; i++) H.put('me:Craw Wurm'); H.put('me:Island'); H.put('me:Divination', 'hand');
  const o = g.you.hand.find(x => nm(x) === 'Divination'), was = H.t.active; H.t.active = g;
  check('Divination (3) costs 1 with three creatures of power 4 or greater', !!g.castable(o, 'hand'), null);
  H.t.active = H.G('op');
  check('not on another player\'s turn', !g.castable(o, 'hand') || g.phase === 'main1', null);
  H.t.active = was;
});

console.log('Transmute Artifact puts what it finds where its words say');
row('Transmute Artifact', () => {
  const H = T({ me: ['Transmute Artifact', 'Mind Stone', 'Sol Ring', 'Island x10'] }); const g = H.G('me'); H.put('me:Mind Stone');
  g.you.library = g.you.library.filter(o => nm(o) === 'Sol Ring' || nm(o) === 'Island' || nm(o) === 'Transmute Artifact');
  H.cast('me:Transmute Artifact'); H.settle();
  check('a cheaper artifact enters the battlefield', g.bf.some(o => nm(o) === 'Sol Ring') && H.z('me', 'graveyard').includes('Mind Stone'), [H.bf('me'), H.z('me', 'graveyard')]);
});

console.log('"Put into a graveyard this way" and "N for each destroyed this way"');
row('Terastodon', () => {
  const H = T({ me: ['Terastodon'], op: ['Mind Stone', 'Seal of Fire', 'Darksteel Relic'] }); for (const n of ['Mind Stone', 'Seal of Fire', 'Darksteel Relic']) H.put('op:' + n);
  H.cast('me:Terastodon'); H.settle();
  const goneN = ['Mind Stone', 'Seal of Fire'].filter(n => !count(H, 'op', n)).length;
  check('an Elephant for each permanent that reached the graveyard, none for the indestructible one', H.log(/targeting .*Darksteel Relic/, 5).length === 1 && goneN >= 1 && count(H, 'op', 'Elephant') === goneN && count(H, 'op', 'Darksteel Relic') === 1, [H.bf('op'), H.log(/targeting/, 3)]);
});
row('Fracturing Gust', () => {
  const H = T({ me: ['Fracturing Gust'], op: ['Mind Stone', 'Seal of Fire'], op2: ['Mind Stone'] }); H.put('op:Mind Stone'); H.put('op:Seal of Fire'); H.put('op2:Mind Stone');
  H.cast('me:Fracturing Gust'); H.settle();
  check('three destroyed: 6 life', lifeOf(H, 'me') === 46, H.life());
});

console.log('"Counters on that creature equal to its power": that creature\'s power');
row('Experiment Twelve', () => {
  const H = T({ me: ['Experiment Twelve', 'Nervous Gardener', 'Forest x20'] }); const g = H.G('me'); for (let i = 0; i < 8; i++) H.put('me:Forest');
  H.put('me:Experiment Twelve'); const e = g.bf.find(o => nm(o) === 'Experiment Twelve'); e.counters = { '+1/+1': 4 };
  g.you.hand.slice().forEach(o => g.move(o, 'library')); H.put('me:Nervous Gardener', 'hand'); const o = g.you.hand.find(x => nm(x) === 'Nervous Gardener');
  const was = H.t.active; H.t.active = g; g.cast(o, g.castable(o, 'facedown')); H.settle();
  const fd = g.bf.find(x => x.faceDown); g.bf.forEach(x => { x.tapped = false; }); g.turnFaceUp(fd, (fd.faceDown && fd.faceDown.how) || 'disguise'); H.settle(); H.t.active = was;
  const t = g.bf.find(x => nm(x) === 'Nervous Gardener');
  check('a 2/2 turned face up beside an 8/8 Experiment Twelve gets two counters', !!t && (t.counters || {})['+1/+1'] === 2, t && t.counters);
});

console.log('Under an attack cap the creature that must attack is the one that goes');
row('Silent Arbiter', () => {
  const H = T({ me: ['Juggernaut', 'Craw Wurm'], op: ['Silent Arbiter'] }); H.put('me:Juggernaut'); H.put('me:Craw Wurm'); H.put('op:Silent Arbiter');
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', { attack: [['me:Craw Wurm', 'op']] });
  check('Juggernaut attacks, Craw Wurm stays home', H.log(/attack with Juggernaut$/, 20).length === 1 && H.log(/attack with .*Craw Wurm/, 20).length === 0, H.log(/attack|does not/, 6));
});

console.log('A borrowed card exiled "this way" is counted once (A79)');
row('Pako, Arcane Retriever', () => {
  const H = T({ me: ['Pako, Arcane Retriever', 'Runeclaw Bear x3', 'Lightning Bolt x3', 'Forest x10'], op: ['Runeclaw Bear x3', 'Lightning Bolt x3', 'Forest x8'], op2: ['Runeclaw Bear x3', 'Lightning Bolt x3', 'Forest x8'] });
  H.put('me:Pako, Arcane Retriever'); const tops = ['Runeclaw Bear', 'Lightning Bolt', 'Lightning Bolt'];
  ['me', 'op', 'op2'].forEach((s, i) => { const lib = H.G(s).you.library; const k = lib.findIndex(o => nm(o) === tops[i]); const [c] = lib.splice(k, 1); lib.unshift(c); });
  { const lib = H.G('me').you.library; const k = lib.findIndex((o, i) => i > 0 && nm(o) === tops[0]); const [c] = lib.splice(k, 1); lib.splice(1, 0, c); }
  H.turn('me', { attack: [['me:Pako, Arcane Retriever', 'op']] });
  const p = H.G('me').bf.find(o => /Pako/.test(nm(o)));
  check('two noncreature cards among the three: two counters', ((p.counters || {})['+1/+1'] || 0) === 2, p.counters);
});

console.log('"If you put a <kind> card into your hand this way": only then (A80)');
row('Town Greeter', () => {
  const H = T({ me: ['Town Greeter', 'Forest x30'] }); const lib = H.G('me').you.library; lib.splice(0, lib.length, ...lib.filter(o => /Forest|Town Greeter/.test(nm(o))));
  const l0 = lifeOf(H, 'me'); H.cast('me:Town Greeter', {}); H.settle();
  check('a Forest is no Town card: no life', lifeOf(H, 'me') === l0, lifeOf(H, 'me') - l0);
});

console.log('The X a permanent was cast with is gone once it re-enters (A81)');
row('Endless One blinked', () => {
  const H = T({ me: ['Endless One', 'Ephemerate', 'Island x30'] }); const g = H.G('me');
  H.cast('me:Endless One', { x: 3 }); H.settle(); const o = g.bf.find(x => nm(x) === 'Endless One');
  check('cast with X=3: three counters', !!o && (o.counters || {})['+1/+1'] === 3, o && o.counters);
  H.cast('me:Ephemerate', { aim: 'me:Endless One' }); H.settle();
  check('after Ephemerate it re-enters with X=0 and dies', !g.bf.some(x => nm(x) === 'Endless One'), H.bf('me'));
});

console.log('"Commander creatures you own": still yours under another player\'s control (A82)');
for (const [bg, p, t] of [['Cultist of the Absolute', 5, 5], ['Raised by Giants', 10, 10]]) row(bg, () => {
  const H = T({ me: [bg, 'Swamp x20'], op: ['Act of Treason', 'Mountain x8'] }); const g = H.G('me'), og = H.G('op');
  H.put('me:' + bg); const cmd = g.you.command.find(o => nm(o) === 'Grizzly Bears'); g.move(cmd, 'battlefield'); H.settle();
  H.cast('op:Act of Treason', { aim: cmd, keepTurn: true }); H.settle();
  const n = og.bf.find(o => nm(o) === 'Grizzly Bears'), c = n && og.chars(n);
  check(`${bg}: the stolen commander is still ${p}/${t}`, !!c && c.power === p && c.toughness === t, c && [c.power, c.toughness]);
  if (bg === 'Cultist of the Absolute') check('and keeps flying and deathtouch', !!c && c.keywords.has('flying') && c.keywords.has('deathtouch'), c && [...c.keywords]);
});

console.log('Effects with a duration stay on a permanent that changes controller (A83)');
row('Giant Growth, then Act of Treason', () => {
  const H = T({ me: ['Act of Treason', 'Mountain x8'], op: ['Runeclaw Bear', 'Giant Growth', 'Forest x8'] }); const g = H.G('me'), og = H.G('op');
  H.put('op:Runeclaw Bear'); H.cast('op:Giant Growth', { aim: 'op:Runeclaw Bear', keepTurn: true }); H.settle();
  check('5/5 before', H.pt('op:Runeclaw Bear') === '5/5', H.pt('op:Runeclaw Bear'));
  H.cast('me:Act of Treason', { aim: 'op:Runeclaw Bear', keepTurn: true }); H.settle();
  const n = g.bf.find(o => nm(o) === 'Runeclaw Bear'), c = n && g.chars(n);
  check('5/5 with haste under its new controller', !!c && c.power === 5 && c.toughness === 5 && c.keywords.has('haste'), c && [c.power, c.toughness, [...c.keywords]]);
});

console.log('Cascade is counted on the keyword line, not its reminder text (A84)');
for (const [card, want] of [['Apex Devastator', 4], ['Maelstrom Wanderer', 2]]) row(card, () => {
  const H = T({ me: [card, 'Runeclaw Bear x12'] }); const g = H.G('me'); g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const lib = g.you.library, c = lib.find(o => nm(o) === card); lib.splice(0, lib.length, c, ...lib.filter(o => nm(o) === 'Runeclaw Bear'));
  H.cast('me:' + card, {}); H.settle();
  check(`${card} cascades ${want} times`, H.log(/cascade:/, 99).length === want, H.log(/cascade:/, 99).length);
});

console.log('A delayed phase-out keeps the targets chosen as it was activated (A85)');
row('Vronos, Masked Inquisitor', () => {
  const H = T({ me: ['Vronos, Masked Inquisitor', 'Jace Beleren', 'Chandra, Torch of Defiance', 'Island x20'] }); const g = H.G('me');
  H.put('me:Vronos, Masked Inquisitor'); H.put('me:Jace Beleren');
  H.turn('me', { main1: () => { const v = g.bf.find(o => nm(o) === 'Vronos, Masked Inquisitor'); if (!v || g._a85) return; g._a85 = true; g.activateLoyalty(v, v.def.loyaltyAbilities[0]); H.settle(); H.put('me:Chandra, Torch of Defiance'); } });
  check('Jace phases out, the Chandra that came later stays', !g.bf.some(o => nm(o) === 'Jace Beleren') && g.bf.some(o => nm(o) === 'Chandra, Torch of Defiance'), H.bf('me'));
});

console.log('"<kind> spells you cast/control can\'t be countered": by size, by flash, by a three-part list (A86)');
{ const counter = (label, want, setup, spell) => row(label, () => {
    const H = T({ me: [...new Set([...setup, spell])].concat(['Forest x10']), op: ['Counterspell x2', 'Island x6'] });
    for (const s of setup) H.put('me:' + s); H.put('op:Counterspell', 'hand'); H.respondWith('op', 'Counterspell');
    H.cast('me:' + spell, {}); H.settle();
    check(label, H.log(/is countered/, 30).length === (want ? 1 : 0), H.log(/counter/i, 4));
  });
  counter('no static: Colossal Dreadmaw is countered', true, [], 'Colossal Dreadmaw');
  counter('Thryx: mana value 6 resolves', false, ['Thryx, the Sudden Storm'], 'Colossal Dreadmaw');
  counter('Thryx: mana value 2 is countered', true, ['Thryx, the Sudden Storm'], 'Runeclaw Bear');
  counter('Spellbreaker Behemoth: power 6 resolves', false, ['Spellbreaker Behemoth'], 'Colossal Dreadmaw');
  counter('Spellbreaker Behemoth: power 2 is countered', true, ['Spellbreaker Behemoth'], 'Runeclaw Bear');
  counter('Taigam: a sorcery resolves', false, ['Taigam, Ojutai Master'], 'Divination');
  counter('Taigam: a Dragon resolves', false, ['Taigam, Ojutai Master'], 'Shivan Dragon');
  counter('Taigam: another creature is countered', true, ['Taigam, Ojutai Master'], 'Colossal Dreadmaw');
  counter('Cunning Nightbonder: a spell with flash resolves', false, ['Cunning Nightbonder'], 'Brineborn Cutthroat');
  counter('Cunning Nightbonder: one without flash is countered', true, ['Cunning Nightbonder'], 'Colossal Dreadmaw');
}

console.log('Isshin doubles triggers worded by the attacking player too (A87)');
for (const [card, who] of [['Breena, the Demagogue', 'me'], ['Karazikar, the Eye Tyrant', 'me'], ['Karazikar, the Eye Tyrant', 'op']]) for (const iss of [false, true]) row(card, () => {
  const H = T({ me: [card, 'Isshin, Two Heavens as One', 'Hill Giant x6', 'Plains x10'], op: ['Hill Giant x6', 'Forest x8'] });
  H.put('me:' + card); if (iss) H.put('me:Isshin, Two Heavens as One'); H.put(who + ':Hill Giant'); H.G(who).bf.forEach(o => { o.sick = false; });
  H.G(who === 'me' ? 'op2' : 'me').you.life = 30; if (who !== 'me') H.G('op').you.life = 20;
  const n0 = H.log(/./, 9999).length; H.turn(who, { main1: () => {}, attack: [[who + ':Hill Giant', who === 'me' ? 'op' : 'op2']] });
  const re = new RegExp(card.split(',')[0] + '.*triggers \\((?!delayed)'), k = H.log(/./, 9999).slice(n0).filter(s => re.test(s)).length;
  check(`${card}, ${who} attacks${iss ? ', with Isshin' : ''}: ${iss ? 2 : 1}`, k === (iss ? 2 : 1), k);
});

console.log('"At the beginning of that combat, untap …": at the added combat, not as the ability resolves (A89)');
{ const run = (label, bf, deck, act) => row(label, () => {
    const H = T({ me: [...bf, ...deck, 'Hill Giant x4', 'Mountain x14'] }); const g = H.G('me');
    for (const c of bf) H.put('me:' + c); for (let i = 0; i < 3; i++) H.put('me:Hill Giant'); for (let i = 0; i < 8; i++) H.put('me:Mountain'); g.bf.forEach(o => { o.sick = false; o.tapped = false; });
    const calls = []; let k = 0, done = false;
    g.pilot.chooseAttackers = gg => { k++; const cs = g.bf.filter(o => o.def.types.has('creature')), a = cs.filter(o => !o.tapped); calls.push(a.length + '/' + cs.length); gg.attackPlan = new Map(a.map(o => [o, gg.opps[0]])); return k > 4 ? [] : a; };
    g.pilot.chooseDefender = gg => gg.opps[0];
    H.turn('me', { main1: () => { if (!done) { done = true; act(H, g); } } });
    const all = bf.length ? '4/4' : '3/3';
    check(label + ': two combats, every creature untapped in each', calls.length === 2 && calls[0] === all && calls[1] === all, calls);
  });
  run('Moraug, a land in the first main phase', ['Moraug, Fury of Akoum'], [], (H, g) => { const l = g.you.hand.find(o => nm(o) === 'Mountain') || g.you.library.find(o => nm(o) === 'Mountain'); g.playLand(l); H.settle(); });
  run('World at War in the first main phase', [], ['World at War'], H => { H.cast('me:World at War', { keepTurn: true }); });
}

console.log('"Put a +1/+1 counter on it": the creature that entered, and nothing once it is gone (A90)');
row('The Great Henge', () => {
  const H = T({ me: ['The Great Henge', 'Marauding Raptor', 'Otepec Huntmaster', 'Colossal Dreadmaw', 'Forest x12'] }); const g = H.G('me');
  H.put('me:The Great Henge'); H.put('me:Marauding Raptor'); const henge = g.bf.find(o => nm(o) === 'The Great Henge'); henge.counters = null;
  H.cast('me:Otepec Huntmaster', {}); H.settle();
  check('the Huntmaster died to the Raptor', g.you.graveyard.some(o => nm(o) === 'Otepec Huntmaster'), H.z('me', 'graveyard'));
  check('no counter on the Henge', !((henge.counters || {})['+1/+1'] > 0), henge.counters);
  H.cast('me:Colossal Dreadmaw', {}); H.settle(); const d = g.bf.find(o => nm(o) === 'Colossal Dreadmaw');
  check('a creature that stays gets its counter', !!d && (d.counters || {})['+1/+1'] === 1, d && d.counters);
});

console.log('"Permanents you own that your opponents control" (A92)');
row('Zedruu the Greathearted', () => {
  for (const give of [false, true]) {
    const H = T({ me: ['Zedruu the Greathearted', 'Hill Giant x3', 'Harmless Offering x2', 'Island x12'], op: ['Runeclaw Bear x6', 'Forest x8'] }); const g = H.G('me');
    H.put('me:Zedruu the Greathearted'); for (let i = 0; i < 3; i++) H.put('op:Runeclaw Bear');
    if (give) { H.put('me:Hill Giant'); const hg = g.bf.find(o => nm(o) === 'Hill Giant'); H.G('op').takeControl(hg, {}); H.settle(); }
    const l0 = g.you.life; H.turn('me', { main1: () => {}, attack: [] });
    check(give ? 'one Hill Giant given away: 1 life' : 'nothing given away: no life', g.you.life - l0 === (give ? 1 : 0), g.you.life - l0);
  }
});

console.log('"Whenever another … enters, … its toughness": the other creature\'s (A93)');
for (const [enter, want] of [['Llanowar Elves', 1], ['Elvish Archdruid', 2], ['Hill Giant', 0]]) row('Wolverine Riders', () => {
  const H = T({ me: ['Wolverine Riders', enter, 'Forest x12'] }); const g = H.G('me'); H.put('me:Wolverine Riders'); const l0 = g.you.life;
  H.cast('me:' + enter, {}); H.settle();
  check(`Wolverine Riders, ${enter} enters: ${want} life`, g.you.life - l0 === want, g.you.life - l0);
});

console.log('"All creatures target opponent controls": that opponent\'s only (A94)');
row('Reins of Power', () => {
  const H = T({ me: ['Reins of Power', 'Hill Giant x2', 'Island x8'], op: ['Runeclaw Bear x3', 'Forest x8'], op2: ['Colossal Dreadmaw x2', 'Forest x8'] }); const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  H.put('me:Hill Giant'); H.put('op:Runeclaw Bear'); H.put('op2:Colossal Dreadmaw');
  for (const gg of [g, og, o2]) gg.bf.filter(o => o.def.types.has('creature')).forEach(o => { o.tapped = true; });
  H.cast('me:Reins of Power', { aim: 'player:op', keepTurn: true }); H.settle();
  const tapped = (gg, n) => gg.bf.filter(o => nm(o) === n).map(o => !!o.tapped);
  check('the third player\'s Dreadmaw stays tapped', tapped(o2, 'Colossal Dreadmaw')[0] === true, tapped(o2, 'Colossal Dreadmaw'));
  check('the swapped creatures are untapped', tapped(g, 'Runeclaw Bear')[0] === false && tapped(og, 'Hill Giant')[0] === false, [H.bf('me'), H.bf('op')]);
});

console.log('"… mills X cards, where X is the number of cards in that player\'s graveyard" (B1)');
row('Keening Stone', () => {
  const H = T({ me: ['Keening Stone', 'Island x10'], op: ['Forest x20'] }); const g = H.G('me'), og = H.G('op');
  H.put('me:Keening Stone'); for (let i = 0; i < 5; i++) H.put('me:Island'); og.you.library.slice(0, 3).forEach(o => og.move(o, 'graveyard'));
  const r = H.activate('me:Keening Stone', 0, { aim: 'player:op' }); H.settle();
  check('three cards in the graveyard: three more milled', !!r && og.you.graveyard.length === 6, [r, og.you.graveyard.length, H.skips()]);
});

console.log('"Any number of target creature cards that each have a different mana value X or less" (B2)');
row("Agadeem's Awakening", () => {
  const H = T({ me: ["Agadeem's Awakening", 'Llanowar Elves', 'Elvish Mystic', 'Runeclaw Bear', 'Hill Giant', 'Colossal Dreadmaw', 'Swamp x10'] }); const g = H.G('me');
  for (const n of ['Llanowar Elves', 'Elvish Mystic', 'Runeclaw Bear', 'Hill Giant', 'Colossal Dreadmaw']) g.move(H.find('me:' + n), 'graveyard');
  H.cast("me:Agadeem's Awakening", { x: 4 }); H.settle();
  const b = g.bf.map(nm), elves = b.filter(n => n === 'Llanowar Elves' || n === 'Elvish Mystic').length;
  check('X=4: one one-drop, the Bear and the Giant return; the Dreadmaw does not', elves === 1 && b.includes('Runeclaw Bear') && b.includes('Hill Giant') && !b.includes('Colossal Dreadmaw') && !H.skips().length, [b, H.skips()]);
});

console.log('"Land card in a graveyard that was milled this turn" (B3)');
for (const milled of [true, false]) row('Tato Farmer', () => {
  const H = T({ me: ['Tato Farmer', 'Swamp x10'], op: ['Plains x8', 'Evolving Wilds x4'] }); const g = H.G('me'), og = H.G('op'); let r = 'not run';
  H.put('me:Tato Farmer'); g.bf.forEach(o => { o.sick = false; });
  H.turn('me', { main1: () => { if (g._d) return; g._d = true; const lib = og.you.library, k = lib.findIndex(o => nm(o) === 'Evolving Wilds'), [c] = lib.splice(k, 1); lib.unshift(c);
    if (milled) og.mill(1); else og.move(c, 'graveyard'); H.settle(); r = H.activate('me:Tato Farmer', 0, {}); H.settle(); } });
  check(milled ? 'a land milled this turn comes over tapped' : 'a land put there another way is no target', milled ? count(H, 'me', 'Evolving Wilds') === 1 : !r && count(H, 'me', 'Evolving Wilds') === 0, [r, H.bf('me'), H.skips()]);
});

console.log('"… and all tokens that player controls with the same name as that permanent" (B5)');
row('Legions to Ashes', () => {
  const H = T({ me: ['Legions to Ashes', 'Raise the Alarm', 'Plains x10'], op: ['Raise the Alarm x2', 'Dragon Fodder', 'Plains x8'], op2: ['Raise the Alarm', 'Plains x8'] });
  for (const s of ['op:Raise the Alarm', 'op:Raise the Alarm', 'op:Dragon Fodder', 'op2:Raise the Alarm', 'me:Raise the Alarm']) { H.cast(s, { keepTurn: true }); H.settle(); }
  H.cast('me:Legions to Ashes', { aim: H.G('op').bf.find(o => nm(o) === 'Soldier'), keepTurn: true }); H.settle();
  check('that player\'s four Soldiers go; their Goblins and the other players\' Soldiers stay', count(H, 'op', 'Soldier') === 0 && count(H, 'op', 'Goblin') === 2 && count(H, 'op2', 'Soldier') === 2 && count(H, 'me', 'Soldier') === 2 && !H.skips().length, [H.bf('op'), H.bf('op2'), H.bf('me'), H.skips()]);
});

console.log('An additional cost read as the spell\'s cost records no gap as a static (B6)');
row('Hierophant Bio-Titan', () => {
  const H = T({ me: ['Hierophant Bio-Titan', 'Hill Giant', 'Forest x30'] }); H.put('me:Hill Giant'); H.cast('me:Hierophant Bio-Titan', {}); H.settle(); H.turn('me', {});
  check('on the battlefield, nothing skipped', count(H, 'me', 'Hierophant Bio-Titan') === 1 && !H.skips().length, H.skips());
});

console.log('A token made by a token keeps its quoted ability (B7)');
row('Nesting Dragon', () => {
  const H = T({ me: ['Nesting Dragon', 'Mountain x30'] }); const g = H.G('me'); H.put('me:Nesting Dragon'); for (let i = 0; i < 4; i++) H.put('me:Mountain');
  H.turn('me', { main1: () => { if (g._d) return; g._d = true; g.playLand(g.you.hand.find(o => nm(o) === 'Mountain') || g.you.library.find(o => nm(o) === 'Mountain')); H.settle();
    const egg = g.bf.find(o => nm(o) === 'Dragon Egg'); check('landfall makes a Dragon Egg', !!egg); if (!egg) return; g.move(egg, 'graveyard'); H.settle();
    const dr = g.bf.find(o => nm(o) === 'Dragon'); check('the Egg dying makes a 2/2 flying Dragon', !!dr && g.chars(dr).power === 2 && g.chars(dr).keywords.has('flying')); if (!dr) return;
    g.bf.forEach(o => { o.tapped = false; }); const rec = dr.def.activated[0], c = rec && g.activatable(dr, rec); if (c) { g.activate(dr, rec, c); H.settle(); }
    check('{R}: the Dragon gets +1/+0', !!c && g.chars(dr).power === 3, [dr.def.activated.length, g.chars(dr).power]); } });
  check('no gap recorded', !H.skips().length, H.skips());
});

console.log('"For each opponent, destroy target noncreature permanent that player controls" (B9)');
row('Sylvan Primordial', () => {
  const H = T({ me: ['Sylvan Primordial', 'Forest x30'], op: ['Sol Ring', 'Hill Giant', 'Plains x8'], op2: ['Sol Ring', 'Hill Giant', 'Plains x8'] }); const g = H.G('me');
  for (const s of ['op', 'op2']) { H.put(s + ':Sol Ring'); H.put(s + ':Hill Giant'); } const f0 = count(H, 'me', 'Forest');
  H.cast('me:Sylvan Primordial', {}); H.settle();
  check('each opponent loses a Sol Ring and keeps the Giant', count(H, 'op', 'Sol Ring') === 0 && count(H, 'op2', 'Sol Ring') === 0 && count(H, 'op', 'Hill Giant') === 1 && count(H, 'op2', 'Hill Giant') === 1, [H.bf('op'), H.bf('op2')]);
  check('two Forests come for the two permanents destroyed', count(H, 'me', 'Forest') - f0 === 2 && !H.skips().length, [count(H, 'me', 'Forest') - f0, H.skips()]);
});

console.log('"A spell that targets only a single artifact or creature you control … a copy of that artifact or creature": the target, not the spell');
row('Vesuvan Duplimancy', () => {
  const H = T({ me: ['Vesuvan Duplimancy', 'Giant Growth', 'Hill Giant', 'Forest x10'] }); const g = H.G('me');
  H.put('me:Vesuvan Duplimancy'); const hg = H.put('me:Hill Giant'); H.put('me:Giant Growth', 'hand');
  H.cast('me:Giant Growth', { aim: hg, keepTurn: true }); H.settle();
  check('a token Hill Giant, no token Giant Growth', g.bf.filter(o => nm(o) === 'Hill Giant').length === 2 && g.bf.some(o => nm(o) === 'Hill Giant' && o.isToken) && !g.bf.some(o => nm(o) === 'Giant Growth'), H.bf('me'));
  check('no gap recorded', !H.skips().length, H.skips());
});

console.log('"A spell cast from hand" is read where the pilot weighs a cast (Sunbird\'s Invocation)');
row("Sunbird's Invocation", () => {
  const H = T({ me: ["Sunbird's Invocation", 'Hill Giant', 'Mountain x10'] }); const g = H.G('me');
  H.put("me:Sunbird's Invocation"); const hg = H.put('me:Hill Giant', 'hand');
  const sub = g.bf.find(o => nm(o) === "Sunbird's Invocation").def.triggers[0].a.trigger.subject;
  check('a card in hand fits its trigger, no gap', require('../engine2/sim/filter').matches(g, sub, hg, g.bf[0], hg) === true && !H.skips().length, H.skips());
});

console.log('"Card with foretell" is read (Niko Defies Destiny); a look at an empty library answers "if it\'s a creature card of the chosen type" (Herald\'s Horn)');
row('Niko Defies Destiny, Herald\'s Horn', () => {
  const H = T({ me: ['Niko Defies Destiny', 'Saw It Coming', 'Hill Giant', "Herald's Horn", 'Island x10'] }); const g = H.G('me'), F = require('../engine2/sim/filter');
  const niko = H.put('me:Niko Defies Destiny', 'hand'), saw = H.put('me:Saw It Coming', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard');
  check('Saw It Coming is a card with foretell, Hill Giant is not', F.matches(g, { text: 'card with foretell' }, saw, niko) === true && F.matches(g, { text: 'card with foretell' }, hg, niko) === false && !H.skips().length, H.skips());
  const horn = H.put("me:Herald's Horn"); horn.chosenType = 'giant';
  g.you.library.slice().forEach(o => g.move(o, 'exile')); H.settle();
  const rec = horn.def.triggers.find(r => r.a.trigger && r.a.trigger.event === 'upkeep');
  require('../engine2/sim/effects').run(g, rec.a.effects, { src: horn, rec, trigger: true, abilityText: rec.a.text }); H.settle();
  check('the Horn over an empty library records no gap', !H.skips().length, H.skips());
});

console.log('Three events in one trigger each fire once (Syr Konrad, the Grim: played by name for the card lock)');
row('Syr Konrad, the Grim', () => {
  const H = T({ me: ['Syr Konrad, the Grim', 'Hill Giant', 'Murder', 'Raise Dead', 'Swamp x10'], op: ['Hill Giant', 'Plains x8'] }); const g = H.G('me');
  H.put('me:Syr Konrad, the Grim'); const hg = H.put('me:Hill Giant'), og = H.put('op:Hill Giant'); const l0 = lifeOf(H, 'op');
  g.move(hg, 'graveyard'); H.settle();
  check('another creature of mine dies: 1 to each opponent', lifeOf(H, 'op') === l0 - 1 && lifeOf(H, 'op2') === l0 - 1, H.life());
  H.G('op').move(og, 'graveyard'); H.settle();
  check("an opponent's creature dies: 1 more", lifeOf(H, 'op') === l0 - 2, H.life());
  H.put('me:Raise Dead', 'hand'); H.cast('me:Raise Dead', { keepTurn: true }); H.settle();
  check('a creature card leaves my graveyard: 1 more', lifeOf(H, 'op') === l0 - 3, H.life());
  g.move(H.find('me:Murder'), 'graveyard'); H.settle();
  check('a noncreature card put into the graveyard: nothing', lifeOf(H, 'op') === l0 - 3, H.life());
  const back = g.you.hand.find(o => nm(o) === 'Hill Giant'); if (back) { g.move(back, 'graveyard'); H.settle(); }
  check('a creature card put into the graveyard from hand: 1 more', !!back && lifeOf(H, 'op') === l0 - 4 && !H.skips().length, [H.life(), H.skips()]);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
