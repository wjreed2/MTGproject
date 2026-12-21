#!/usr/bin/env node
'use strict';
// Part test trip3 (20 Dec): top-20k cards (highest rank band of the three-session split) whose unread wording the trip3
// session reads, played on the three-seat table of scripts/sim-seat-harness.js. Card rows + IR in
// scripts/fixtures/parts/trip3-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/trip3-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const rngTo = (H, v) => { for (const h of H.t.games) h.rng = () => (v - 1) / 6 + 0.01; };   // the next d6 rolls come up v
const opened = H => H.log(/has no Attraction deck: no Attraction is opened/).length;

// ── Attractions (read/attraction.js): no deck here has an Attraction deck. Opening one does nothing (701.51a); a roll to visit
// rolls a d6 (a die roll) and visits nothing (701.52a); Attractions you control / visited count 0.
console.log('Attractions: "open an Attraction" on entering puts nothing onto the battlefield (no Attraction deck; 701.51a)');
for (const name of ['Deadbeat Attendant', 'Petting Zookeeper', 'Seasoned Buttoneer', 'Rad Rascal', 'Monitor Monitor', 'Complaints Clerk', 'Dee Kay, Finder of the Lost', 'Squirrel Squatters', 'Discourtesy Clerk', 'Spinnerette, Arachnobat', 'Soul Swindler', 'The Most Dangerous Gamer']) row(name, () => {
  const H = mk({ me: [name, 'Hill Giant', 'Gray Ogre', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:' + name, 'hand'); const lib = g.you.library.length, bf = g.bf.length;
  H.cast('me:' + name);
  check(name + ': on the battlefield', H.bf('me').some(n => n.startsWith(name)), H.bf('me'));
  check(name + ': nothing else entered (the library\'s top card stays put)', g.bf.length === bf + 1 && g.you.library.length === lib, [H.bf('me'), g.you.library.length, lib]);
  check(name + ': the open is noted', opened(H) === 1, H.log(/Attraction/));
  check(name + ': no gaps', H.skips().length === 0, H.skips());
});

console.log('Step Right Up: "Open two Attractions" (its reminder once read as a put from the library) opens none');
row('Step Right Up', () => {
  const H = mk({ me: ['Step Right Up', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Step Right Up', 'hand'); const lib = g.you.library.length;
  H.cast('me:Step Right Up');
  check('in the graveyard, nothing entered', H.z('me', 'graveyard').includes('Step Right Up') && g.bf.length === 0 && g.you.library.length === lib, [H.bf('me'), H.z('me', 'graveyard'), g.you.library.length]);
  check('the open is noted', opened(H) === 1, H.log(/Attraction/));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Coming Attraction: the basic land search, then an open that does nothing');
row('Coming Attraction', () => {
  const H = mk({ me: ['Coming Attraction', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:Coming Attraction');
  check('one basic land onto the battlefield tapped', g.bf.length === 1 && g.bf[0].def.isLand && g.bf[0].tapped, H.bf('me'));
  check('the open is noted', opened(H) === 1, H.log(/Attraction/));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Quick Fixer: combat damage to a player opens nothing');
row('Quick Fixer', () => {
  const H = mk({ me: ['Quick Fixer', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Quick Fixer');
  const g = H.G('me'), bf = g.bf.length, life = H.G('op').you.life;
  H.turn('me', { attack: [['me:Quick Fixer', 'op']] });
  check('the attack dealt its damage', H.G('op').you.life === life - 2, H.life());
  check('nothing entered', g.bf.length === bf, H.bf('me'));
  check('the open is noted', opened(H) === 1, H.log(/Attraction/));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Draconian Gate-Bot: the open mode does nothing; the destroy mode has no Attraction to target');
row('Draconian Gate-Bot', () => {
  const H = mk({ me: ['Draconian Gate-Bot', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('op:Gray Ogre');
  const g = H.G('me'); H.put('me:Draconian Gate-Bot', 'hand'); const lib = g.you.library.length;
  H.cast('me:Draconian Gate-Bot');
  check('Gate-Bot entered, the open did nothing', H.bf('me').length === 1 && g.you.library.length === lib, H.bf('me'));
  check("the opponent's creature (not an Attraction) is untouched", H.bf('op').includes('Gray Ogre'), H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Line Cutter: roll to visit rolls a d6 (a die roll; die triggers hear it) and visits nothing (701.52a)');
row('Line Cutter', () => {
  const H = mk({ me: ['Line Cutter', 'Complaints Clerk', 'Dee Kay, Finder of the Lost', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Complaints Clerk'); H.put('me:Dee Kay, Finder of the Lost');
  const g = H.G('me'), bf = g.bf.length;
  rngTo(H, 1);
  H.cast('me:Line Cutter');
  check('a d6 was rolled: 1', H.log(/rolled 1 \(d6\)/).length === 1, H.log(/rolled|visit/));
  check('none is visited', H.log(/controls no Attractions: none is visited/).length === 1, H.log(/visit/));
  check('Complaints Clerk heard the 1: one Clown Robot', H.bf('me').filter(n => /Clown Robot/.test(n)).length === 1, H.bf('me'));
  check('Dee Kay did not (a 2, 4 or 6 only)', H.G('op').you.life === 40, H.life());
  check('Line Cutter + the token', g.bf.length === bf + 2, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('"Whenever you roll a N" (Complaints Clerk, Dee Kay): only that result fires it (dice exact)');
row('roll a N exact', () => {
  const H = mk({ me: ['Line Cutter', 'Complaints Clerk', 'Dee Kay, Finder of the Lost'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Complaints Clerk'); H.put('me:Dee Kay, Finder of the Lost');
  rngTo(H, 2);
  H.cast('me:Line Cutter');
  check('a 2: no Clown Robot', !H.bf('me').some(n => /Clown Robot/.test(n)), H.bf('me'));
  check('a 2: each opponent loses 1, I gain 1', H.life() === 'me=41 op=39 op2=39', H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Dee Kay 6', () => {
  const H = mk({ me: ['Line Cutter', 'Dee Kay, Finder of the Lost', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Dee Kay, Finder of the Lost'); H.put('me:Hill Giant', 'graveyard');
  rngTo(H, 6);
  H.cast('me:Line Cutter');
  check('a 6: Hill Giant returned to the hand', H.z('me', 'hand').includes('Hill Giant'), [H.z('me', 'hand'), H.z('me', 'graveyard')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('"Lifetime" Pass Holder: enters tapped; dies: opens nothing; a roll to visit of 6 returns it from the graveyard, no other roll does');
row('Lifetime Pass Holder', () => {
  const H = mk({ me: ['"Lifetime" Pass Holder', 'Line Cutter', 'Murder', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:"Lifetime" Pass Holder');
  const lph = g.bf.find(o => /Pass Holder/.test(o.def.name));
  check('entered tapped', !!lph && lph.tapped, H.bf('me'));
  H.cast('me:Murder', { aim: lph });
  check('died; the open did nothing', H.z('me', 'graveyard').includes('"Lifetime" Pass Holder') && g.bf.length === 0 && opened(H) === 1, [H.bf('me'), H.log(/Attraction/)]);
  // a die roll that is not a roll to visit: not heard
  g.emit('die_roll', { amount: 6, sides: 6, controller: 'you', batch: { rolls: [6], sum: 6, sides: 6 }, nth: 1 }); H.settle();
  check('a plain 6 does not return it', H.z('me', 'graveyard').includes('"Lifetime" Pass Holder'), H.bf('me'));
  rngTo(H, 3);
  H.cast('me:Line Cutter');
  check('a roll to visit of 3 does not return it', H.z('me', 'graveyard').includes('"Lifetime" Pass Holder'), H.bf('me'));
  { const lc = g.bf.find(o => o.def.name === 'Line Cutter'); g.move(lc, 'hand'); H.settle(); }
  rngTo(H, 6);
  H.cast('me:Line Cutter');
  check('a roll to visit of 6 returns it to the battlefield (tapped)', H.bf('me').includes('"Lifetime" Pass Holder(T)'), [H.bf('me'), H.z('me', 'graveyard'), H.log(/Pass Holder|rolled/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Monitor Monitor: its reroll still answers a roll to visit (the roll is a die roll)');
row('Monitor Monitor reroll', () => {
  const H = mk({ me: ['Monitor Monitor', 'Line Cutter'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Monitor Monitor');
  const g = H.G('me');
  for (let i = 0; i < 4; i++) H.put('me:Forest');
  rngTo(H, 1);
  H.cast('me:Line Cutter');   // (the pool is emptied after the cast: the reroll's {1} comes from a Forest)
  check('a low roll rerolled for {1}', H.log(/Monitor Monitor: pays \{1\} and rerolls 1/).length === 1, H.log(/rolled|reroll/));
  check('no gaps', H.skips().length === 0, H.skips());
  void g;
});

console.log('Soul Swindler / Spinnerette / Discourtesy Clerk / Squirrel Squatters / The Most Dangerous Gamer: Attraction counts are 0');
row('Soul Swindler', () => {
  const H = mk({ me: ['Soul Swindler'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Soul Swindler');
  check('no indestructible (no Attraction visited this turn)', !H.kws('me:Soul Swindler').includes('indestructible'), H.kws('me:Soul Swindler'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Spinnerette', () => {
  const H = mk({ me: ['Spinnerette, Arachnobat'], op: [], op2: [] }, { ai: true, cards });
  const o = H.put('me:Spinnerette, Arachnobat');
  const pr = '2/4'; void o;   // printed 2/4
  check('printed P/T, no +2/+0 (no three Attractions)', H.pt('me:Spinnerette, Arachnobat') === pr, [H.pt('me:Spinnerette, Arachnobat'), pr]);
  check('no menace', !H.kws('me:Spinnerette, Arachnobat').includes('menace'), H.kws('me:Spinnerette, Arachnobat'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Discourtesy Clerk', () => {
  const H = mk({ me: ['Discourtesy Clerk'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Discourtesy Clerk');
  H.turn('me', {});
  check('end step: no draw, no life lost (no three Attractions)', H.G('me').you.life === 40 && !H.log(/Discourtesy Clerk/).some(l => /draw|loses/.test(l)), [H.life(), H.log(/Discourtesy/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Squirrel Squatters', () => {
  const H = mk({ me: ['Squirrel Squatters'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Squirrel Squatters');
  H.turn('me', { attack: [['me:Squirrel Squatters', 'op']] });
  check('attacked: no Squirrel tokens (no Attraction visited)', !H.bf('me').some(n => /^Squirrel$/.test(n)) && H.G('op').you.life < 40, [H.bf('me'), H.life()]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('The Most Dangerous Gamer', () => {
  const H = mk({ me: ['The Most Dangerous Gamer'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:The Most Dangerous Gamer');
  check('entered: no +1/+1 counter (no Attraction opened)', H.ctr('me:The Most Dangerous Gamer') === 0, H.ctr('me:The Most Dangerous Gamer'));
  H.G('me').bf.forEach(o => { o.sick = false; });
  H.turn('me', { attack: [['me:The Most Dangerous Gamer', 'op']] });
  check('attacked: still no counter, two opens noted', H.ctr('me:The Most Dangerous Gamer') === 0 && opened(H) === 2, [H.ctr('me:The Most Dangerous Gamer'), H.log(/Attraction/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Myra the Magnificent: a spell from the hand opens nothing; {X},{T} exiles the card of mana value X (not Lightning Bolt, the data drops that filter), no Attraction gets the counter, no copy');
row('Myra', () => {
  const H = mk({ me: ['Myra the Magnificent', 'Divination', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const m = H.put('me:Myra the Magnificent');
  H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check('the cast from the hand: open noted', opened(H) === 1, H.log(/Attraction/));
  H.put('me:Divination', 'graveyard');
  const hand = H.G('me').you.hand.length;
  const r = H.activate('me:Myra the Magnificent', 0, { x: 3, pool: ['C', 'C', 'C'] });   // (no aim: the AI's own pick among the legal targets)
  check('activated', r === true, r);
  check('Divination (mana value 3) exiled; Lightning Bolt (1) stays', H.z('me', 'exile').includes('Divination') && H.z('me', 'graveyard').includes('Lightning Bolt'), [H.z('me', 'exile'), H.z('me', 'graveyard')]);
  check('no midway counter on Myra herself', !(m.counters && m.counters.midway), m.counters);
  check('no copy cast (no cards drawn)', H.G('me').you.hand.length === hand, H.G('me').you.hand.length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Command Performance: open (nothing), roll to visit (a d6), {TK}{TK} (two ticket counters), a sticker (no sticker sheet: none)');
row('Command Performance open+visit', () => {
  const H = mk({ me: ['Command Performance', 'Complaints Clerk'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Complaints Clerk');
  rngTo(H, 1);
  const o0 = opened(H);   // (Complaints Clerk's own entering open)
  H.cast('me:Command Performance', { modes: [0, 1] });
  check('the open noted, a d6 rolled 1', opened(H) === o0 + 1 && H.log(/rolled 1 \(d6\)/).length === 1, H.log(/Attraction|rolled/));
  check('Complaints Clerk heard it', H.bf('me').some(n => /Clown Robot/.test(n)), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Command Performance tickets+sticker', () => {
  const H = mk({ me: ['Command Performance', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant');
  H.cast('me:Command Performance', { modes: [2, 3] });
  const pc = H.G('me').you.pcounters || {};
  check('two ticket counters', pc.ticket === 2, pc);
  check('no sticker: noted', H.log(/no sticker sheet: no sticker is put/).length === 1, H.log(/sticker|ticket/));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Hawkeye, Master Marksman: "you may pay {1} up to three times. When you do, choose up to that many —": paid as it resolves, the Net target chosen after (603.12)');
row('Hawkeye net', () => {
  const H = mk({ me: ['Hawkeye, Master Marksman', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), hk = H.put('me:Hawkeye, Master Marksman'); hk.sick = false;
  for (let i = 0; i < 3; i++) H.put('me:Forest');
  H.put('op:Grizzly Bears');
  g.pilot.choosePayTimes = () => 1; g.pilot.chooseModes = () => [0];
  H.aim(g, 'op:Grizzly Bears');
  H.turn('me', { attack: [['me:Hawkeye, Master Marksman', 'op2']] });
  const L = H.log(/pays \{1\}|targeting op's Grizzly Bears|Grizzly Bears: cant block/);
  check('paid once, then the target chosen, then it can\'t block', L.length === 3 && /pays/.test(L[0]) && /targeting/.test(L[1]) && /cant block/.test(L[2]), L);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Black Hole: "Destroy target creature and up to X other target creatures, where X is the number of Attractions you\'ve visited this turn": X is 0');
row('Black Hole', () => {
  const H = mk({ me: ['Black Hole'], op: ['Grizzly Bears', 'Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  H.put('op:Grizzly Bears'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  H.cast('me:Black Hole', { aim: 'op:Hill Giant' });
  check('only the one target destroyed', JSON.stringify(H.bf('op')) === '["Grizzly Bears"]' && JSON.stringify(H.bf('op2')) === '["Gray Ogre"]', [H.bf('op'), H.bf('op2')]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Ent-Draught Basin: "{X}, {T}: Put a +1/+1 counter on target creature with power X": only power X is a legal target');
for (const [x, want] of [[3, 'Hill Giant'], [2, 'Grizzly Bears']]) row('Ent-Draught Basin X=' + x, () => {
  const H = mk({ me: ['Ent-Draught Basin', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Ent-Draught Basin'); H.put('me:Hill Giant'); H.put('me:Grizzly Bears');
  // aim at the other creature: the pilot's aim is refused, the legal one taken
  const other = want === 'Hill Giant' ? 'me:Grizzly Bears' : 'me:Hill Giant';
  const r = H.activate('me:Ent-Draught Basin', 0, { x, pool: Array(x).fill('C'), aim: other });
  check('activated', r === true, r);
  check(want + ' got the counter, the other none', H.ctr('me:' + want) === 1 && H.ctr(other) === 0, [H.ctr('me:Hill Giant'), H.ctr('me:Grizzly Bears'), H.log(/Basin|counter|target/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Merieke Ri Berit: "When ~ leaves the battlefield or becomes untapped, destroy that creature": the creature it took, not a target (Gray Ogre stays)');
for (const how of ['leaves', 'untaps']) row('Merieke ' + how, () => {
  const H = mk({ me: ['Merieke Ri Berit'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const m = H.put('me:Merieke Ri Berit'), hg = H.put('op:Hill Giant'); H.put('op:Gray Ogre');
  const g = H.G('me');
  check('activated', H.activate('me:Merieke Ri Berit', 0, { aim: 'op:Hill Giant' }) === true, H.log(/Merieke/, 3));
  check('Hill Giant is mine', H.bf('me').includes('Hill Giant'), H.bf('me'));
  if (how === 'leaves') { g.destroy(m); H.settle(); } else { m.tapped = false; g.untappedNow([m]); H.settle(); }
  check('Hill Giant destroyed (in op\'s graveyard)', H.z('op', 'graveyard').includes('Hill Giant') && !H.bf('me').includes('Hill Giant') && !H.bf('op').includes('Hill Giant'), [H.z('op', 'graveyard'), H.bf('me'), H.bf('op')]);
  check('Gray Ogre untouched', H.bf('op').includes('Gray Ogre'), H.bf('op'));
  check(how === 'leaves' ? 'Merieke in my graveyard' : 'Merieke still on the battlefield', how === 'leaves' ? H.z('me', 'graveyard').includes('Merieke Ri Berit') : H.bf('me').some(n => /^Merieke/.test(n)), [H.bf('me'), H.z('me', 'graveyard')]);
  check('no gaps', H.skips().length === 0, H.skips());
  void hg;
});

console.log('Balthier and Fran: "Whenever a Vehicle crewed by ~ this turn attacks, if it\'s the first combat phase of the turn, you may pay {1}{R}{G}. If you do, ... an additional combat phase"');
for (const who of ['Balthier and Fran', 'Hill Giant']) row('Balthier and Fran, crewed by ' + who, () => {
  const H = mk({ me: ['Balthier and Fran', "Smuggler's Copter", 'Hill Giant', 'Mountain', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Balthier and Fran').sick = false; H.put('me:Hill Giant').sick = false; const cop = H.put("me:Smuggler's Copter");
  for (const l of ['Mountain', 'Forest', 'Forest']) H.put('me:' + l);
  H.turn('me', { main1: () => { g.crew(cop, [H.ref('me:' + who).o]); }, attack: [["me:Smuggler's Copter", 'op']] });
  const extra = H.log(/additional combat phase/, 40).length;
  check(who === 'Balthier and Fran' ? 'an additional combat phase' : 'no additional combat phase (another crewed it)', who === 'Balthier and Fran' ? extra === 1 : extra === 0, H.log(/crew|Copter|combat|Balthier/, 12));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Systems Override: "If it\'s a Spacecraft, put ten charge counters on it. If you do, remove ten charge counters from it at the beginning of the next end step"');
for (const tgt of ['Dawnsire, Sunstar Dreadnought', 'Hill Giant']) row('Systems Override on ' + tgt, () => {
  const H = mk({ me: ['Systems Override'], op: [tgt], op2: [] }, { ai: true, cards });
  H.put('op:' + tgt);
  H.cast('me:Systems Override', { aim: 'op:' + tgt });
  const o = H.ref('me:' + tgt).o;   // (Game#takeControl: the permanent under my control)
  const space = /Dawnsire/.test(tgt);
  check('I control it', H.bf('me').includes(tgt), H.bf('me'));
  check(space ? 'ten charge counters' : 'no counters', ((o.counters || {}).charge || 0) === (space ? 10 : 0), [o.counters, H.log(/charge|counter/, 4)]);
  H.turn('me', {});
  check('none left after the end step', ((o.counters || {}).charge || 0) === 0, [o.counters, H.log(/charge|counter/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Song of Inspiration: "Roll a d20 and add the total mana value of those cards. 1-14 | Return those cards. 15+ | ... You gain life equal to their total mana value"');
for (const [die, high] of [[10, true], [2, false]]) row('Song of Inspiration d20=' + die, () => {
  const H = mk({ me: ['Song of Inspiration', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard');
  const life = g.you.life;
  const r0 = g.rng; g.rng = () => (die - 1) / 20 + 0.01;
  H.cast('me:Song of Inspiration');
  g.rng = r0;
  check('both cards back in hand', H.z('me', 'hand').includes('Hill Giant') && H.z('me', 'hand').includes('Gray Ogre'), [H.z('me', 'hand'), H.log(/./, 8)]);
  check('rolled ' + die + ', result ' + (die + 7), H.log(new RegExp('result ' + (die + 7) + ' \\(\\+7\\)'), 8).length === 1, H.log(/rolled|result/, 4));
  check(high ? 'gained 7 life' : 'no life gained', g.you.life === life + (high ? 7 : 0), [g.you.life, life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Heart of Kiran: "You may remove a loyalty counter from a planeswalker you control rather than pay ~\'s crew cost"');
row('Heart of Kiran, crewed with loyalty', () => {
  const H = mk({ me: ['Heart of Kiran', 'Jace Beleren'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hk = H.put('me:Heart of Kiran'), j = H.put('me:Jace Beleren');
  const l0 = j.counters.loyalty;
  check('crewed', g.crew(hk, [], { loyaltyFrom: j }) === true, H.log(/./, 4)); H.settle();
  check('a creature now', g.isCreature(hk), H.log(/./, 4));
  check('one loyalty counter removed', j.counters.loyalty === l0 - 1, [l0, j.counters.loyalty]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Heart of Kiran, the AI crews it with loyalty and attacks', () => {
  const H = mk({ me: ['Heart of Kiran', 'Jace Beleren'], op: [], op2: [] }, { ai: true, cards });
  const hk = H.put('me:Heart of Kiran'); H.put('me:Jace Beleren');
  const op = H.G('op'), life = op.you.life;
  H.turn('me', { attack: [['me:Heart of Kiran', 'op']] });
  check('crewed with a loyalty counter', H.log(/loyalty counter removed from Jace Beleren rather than paying its crew cost/, 60).length >= 1, H.log(/crew|Heart/, 8));
  check('it attacked (an opponent lost 4)', op.you.life === life - 4, [op.you.life, H.log(/Heart/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
  void hk;
});

console.log('Go Nuts!: "Teamwork 3 ... Choose one. If this spell was cast using teamwork, choose both instead" (the data\'s "Teamwork 3 (optional): tap ...")');
for (const team of [true, false]) row('Go Nuts! ' + (team ? 'with' : 'without') + ' teamwork', () => {
  const H = mk({ me: ['Go Nuts!', 'Hill Giant', 'Grizzly Bears'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  if (team) H.put('me:Hill Giant'); H.put('me:Grizzly Bears'); H.put('op:Gray Ogre');
  H.cast('me:Go Nuts!');
  check(team ? 'tapped Hill Giant for teamwork' : 'no teamwork (total power under 3)', H.log(/taps .* for teamwork/, 10).length === (team ? 1 : 0), H.log(/./, 6));
  check(team ? 'both modes' : 'one mode', H.log(team ? /choosing modes 1 and 2 of 2/ : /choosing mode \d of 2/, 10).length === 1, H.log(/choos/, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Portent Tracker: "Choose target battle. If an opponent protects it, remove a defense counter from it. Otherwise, put a defense counter on it"');
for (const mine of [true, false]) row('Portent Tracker on ' + (mine ? 'my Siege (an opponent protects it)' : "op's Siege (I protect it)"), () => {
  const H = mk({ me: ['Portent Tracker', 'Invasion of Zendikar // Awakened Skyclave'], op: ['Invasion of Zendikar // Awakened Skyclave'], op2: [] }, { ai: true, cards });
  const pt = H.put('me:Portent Tracker');
  const b = H.put((mine ? 'me' : 'op') + ':Invasion of Zendikar');
  if (!mine) b.protector = H.G('me');   // (op's Siege: I protect it)
  const d0 = (b.counters || {}).defense || 0;
  check('the battle has defense counters', d0 > 0, [b.counters, b.protector && b.protector.name]);
  const r = H.activate('me:Portent Tracker', 1, { aim: (mine ? 'me' : 'op') + ':Invasion of Zendikar' });
  check('activated', r === true, [r, H.log(/./, 5)]);
  check(mine ? 'one defense counter removed' : 'one defense counter put', ((b.counters || {}).defense || 0) === d0 + (mine ? -1 : 1), [d0, b.counters, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
  void pt;
});

console.log('Nevinyrral, Urborg Tyrant: "When ~ enters, create a tapped 2/2 ... Zombie ... for each creature that died this turn. When ~ dies, you may pay {1}. When you do, destroy all ..." (one trigger)');
for (const mana of [true, false]) row('Nevinyrral ' + (mana ? 'with' : 'without') + ' {1}', () => {
  const H = mk({ me: ['Nevinyrral, Urborg Tyrant', 'Forest', 'Hill Giant'], op: ['Gray Ogre', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const go = H.put('op:Gray Ogre'), gb = H.put('op:Grizzly Bears'); H.put('me:Hill Giant');
  H.G('op').destroy(go); H.G('op').destroy(gb); H.settle();
  const n = H.put('me:Nevinyrral, Urborg Tyrant');
  const toks = g.bf.filter(o => o.isToken);
  check('two tapped Zombies (two creatures died this turn)', toks.length === 2 && toks.every(o => o.tapped && o.def.name === 'Zombie'), H.bf('me'));
  if (mana) H.put('me:Forest');
  g.destroy(n); H.settle();
  check(mana ? 'paid {1}: every creature destroyed' : 'no mana: nothing destroyed', mana ? !H.bf('me').some(x => /Zombie|Hill Giant/.test(x)) : H.bf('me').filter(x => /Zombie|Hill Giant/.test(x)).length === 3, [H.bf('me'), H.log(/./, 6)]);
  check('one destroy', H.log(/destroy all/, 12).length === (mana ? 1 : 0), H.log(/destroy/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Aisha of Sparks and Smoke: "Whenever Aisha deals combat damage, you may cast a sorcery spell from your hand with mana value less than or equal to that damage without paying its mana cost"');
row('Aisha of Sparks and Smoke deals 4', () => {
  const H = mk({ me: ['Aisha of Sparks and Smoke', 'Overrun', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Aisha of Sparks and Smoke'); H.put('me:Overrun', 'hand'); H.put('me:Divination', 'hand');
  const op = H.G('op'), life = op.you.life;
  H.turn('me', { attack: [['me:Aisha of Sparks and Smoke', 'op']] });
  check('dealt 4', op.you.life === life - 4, op.you.life);
  check('cast Divination (mana value 3) free', H.log(/cast Divination without paying its mana cost/, 20).length === 1, H.log(/cast|Aisha/, 8));
  check('Overrun (mana value 5) stays in hand', H.z('me', 'hand').includes('Overrun') && !H.log(/cast Overrun/, 30).length, H.z('me', 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Don & Raph, Hard Science: "Whenever Don & Raph attack, the next noncreature spell you cast this turn has affinity for artifacts"');
row('Don & Raph, Hard Science', () => {
  const H = mk({ me: ['Don & Raph, Hard Science', 'Ornithopter', 'Divination', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Don & Raph, Hard Science'); H.put('me:Ornithopter');
  const div = H.put('me:Divination', 'hand'), gb = H.put('me:Grizzly Bears', 'hand');
  const c0 = g.spellCost(div, 'hand').generic; let c1 = null, b1 = null;
  H.turn('me', { attack: [['me:Don & Raph, Hard Science', 'op']], main2: () => { c1 = g.spellCost(div, 'hand').generic; b1 = g.spellCost(gb, 'hand').generic; } });
  check('Divination {1} less (one artifact)', c0 === 2 && c1 === 1, [c0, c1]);
  check('a creature spell: no cut', b1 === 1, b1);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cloudform: "When this enchantment enters, it becomes an Aura with enchant creature. Manifest the top card of your library and attach this enchantment to it."');
row('Cloudform', () => {
  const H = mk({ me: ['Cloudform', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const lib0 = g.you.library.length;   // (Cloudform itself comes from the library: H.put)
  const cf = H.put('me:Cloudform');
  const fd = g.bf.find(o => o.faceDown);
  check('a card manifested (face-down 2/2 creature from the library)', !!fd && g.isCreature(fd) && g.chars(fd).power === 2 && g.you.library.length === lib0 - 2, [H.bf('me'), g.you.library.length, lib0]);
  check('Cloudform is an Aura attached to it', cf.attachedTo === fd && cf.def.isAura, [cf.attachedTo && cf.attachedTo.def.name, cf.def.isAura]);
  check('it has flying and hexproof', !!fd && g.hasKw(fd, 'flying') && g.hasKw(fd, 'hexproof'), fd && [g.hasKw(fd, 'flying'), g.hasKw(fd, 'hexproof')]);
  g.destroy(fd); H.settle();
  check('the creature gone, Cloudform goes to the graveyard (704.5m), not an Aura there', cf.zone === 'graveyard' && !cf.def.isAura, [cf.zone, cf.def.isAura]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Weaver of Lies: "When this creature is turned face up, turn any number of target creatures with morph abilities other than this creature face down"');
row('Weaver of Lies', () => {
  const H = mk({ me: ['Weaver of Lies', 'Exalted Angel'], op: ['Exalted Angel', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const w = H.put('me:Weaver of Lies'); g.putFaceDown(w, 'morph');
  const mine = H.put('me:Exalted Angel'), ea = H.put('op:Exalted Angel'), hg = H.put('op:Hill Giant');
  g.turnFaceUp(w, 'morph'); H.settle();
  check("op's Exalted Angel (morph) turned face down", !!ea.faceDown && H.G('op').isCreature(ea) && H.G('op').chars(ea).power === 2, [!!ea.faceDown, H.log(/./, 4)]);
  check('it can be turned face up again for its morph cost', !!H.G('op').faceUpCost(ea), H.G('op').faceUpCost(ea));
  check('Hill Giant (no morph), my own Angel and Weaver itself stay face up', !hg.faceDown && !mine.faceDown && !w.faceDown, [!!hg.faceDown, !!mine.faceDown, !!w.faceDown]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Wild Shape: "Choose one. Until end of turn, target creature you control has that base power and toughness, becomes that creature type, and gains that ability. • 1/3 Turtle with hexproof. • 1/5 Spider with reach. • 3/3 Elephant with trample."');
row('Wild Shape', () => {
  const H = mk({ me: ['Wild Shape', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant'), F = require('../engine2/sim/filter');
  H.cast('me:Wild Shape', { modes: [1], aim: hg });
  const c = g.chars(hg);
  check('Hill Giant is a 1/5 Spider (its Giant type replaced)', c.power === 1 && c.toughness === 5 && F.hasSub(g, hg, 'spider') && !F.hasSub(g, hg, 'giant'), [c.power, c.toughness, F.subsOf(g, hg)]);
  check('with reach, not hexproof', g.hasKw(hg, 'reach') && !g.hasKw(hg, 'hexproof'), [g.hasKw(hg, 'reach'), g.hasKw(hg, 'hexproof')]);
  H.turn('op', {});
  const c2 = g.chars(hg);
  check('gone at end of turn', c2.power === 3 && c2.toughness === 3 && !g.hasKw(hg, 'reach') && F.hasSub(g, hg, 'giant'), [c2.power, c2.toughness, F.subsOf(g, hg)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Jailbreak: "Return target permanent card in an opponent\'s graveyard to the battlefield under their control. When that permanent enters, return up to one target permanent card with equal or lesser mana value from your graveyard to the battlefield."');
row('Jailbreak', () => {
  const H = mk({ me: ['Jailbreak', 'Ornithopter', 'Hill Giant', 'Steel Overseer'], op: ['Steel Overseer'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const so = H.put('op:Steel Overseer', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard'), orn = H.put('me:Ornithopter', 'graveyard'), mso = H.put('me:Steel Overseer', 'graveyard');
  H.cast('me:Jailbreak', { aim: so }); H.settle();
  check("op's Steel Overseer back under op's control", so.zone === 'battlefield' || og.bf.some(o => o.def.name === 'Steel Overseer'), [so.zone, H.bf('op')]);
  check('then one of my permanent cards with mana value 2 or less returns to my battlefield (not Hill Giant, mv 4)', g.bf.some(o => o.def.name === 'Ornithopter' || o.def.name === 'Steel Overseer') && !g.bf.some(o => o.def.name === 'Hill Giant'), [H.bf('me'), H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Niv-Mizzet, Supreme: "Each instant and sorcery card in your graveyard that\'s exactly two colors has jump-start."');
row('Niv-Mizzet, Supreme', () => {
  const H = mk({ me: ['Niv-Mizzet, Supreme', 'Lightning Helix', 'Divination', 'Grizzly Bears', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const lh = H.put('me:Lightning Helix', 'graveyard'), dv = H.put('me:Divination', 'graveyard'); H.put('me:Grizzly Bears', 'hand');
  for (const m of 'RRWWUU') g.you.pool.push(m);
  check('no jump-start without Niv-Mizzet', !g.castable(lh, 'jumpstart'), !!g.castable(lh, 'jumpstart'));
  H.put('me:Niv-Mizzet, Supreme');
  check('Lightning Helix (two colours) has jump-start', !!g.castable(lh, 'jumpstart'), !!g.castable(lh, 'jumpstart'));
  check('Divination (one colour) does not', !g.castable(dv, 'jumpstart'), !!g.castable(dv, 'jumpstart'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Slight Malfunction: "Choose one — • Destroy target artifact. • Roll a six-sided die. When you do, Slight Malfunction deals 1 damage to each of up to X target creatures, where X is the result."');
row('Slight Malfunction', () => {
  const H = mk({ me: ['Slight Malfunction', 'Grizzly Bears'], op: ['Llanowar Elves', 'Hill Giant', 'Ornithopter'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const le = H.put('op:Llanowar Elves'), hg = H.put('op:Hill Giant'), orn = H.put('op:Ornithopter'), gb = H.put('me:Grizzly Bears');
  rngTo(H, 2);
  H.cast('me:Slight Malfunction', { modes: [1] }); H.settle();
  const hit = [le, hg, orn].filter(o => o.zone !== 'battlefield' || (o.damage || 0) > 0);
  check('rolled a 2: up to two of op\'s creatures dealt 1 damage (the AI takes what it kills: Llanowar Elves), my Bears untouched', hit.length >= 1 && hit.length <= 2 && le.zone !== 'battlefield' && (gb.damage || 0) === 0 && gb.zone === 'battlefield', [hit.map(o => o.def.name), H.log(/./, 8)]);
  check('X was the roll (2), not the spell\'s X (0)', H.log(/rolled 2 \(d6\)/).length === 1, H.log(/rolled/));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Slight Malfunction (destroy mode)', () => {
  const H = mk({ me: ['Slight Malfunction'], op: ['Ornithopter'], op2: [] }, { ai: true, cards });
  const orn = H.put('op:Ornithopter');
  H.cast('me:Slight Malfunction', { modes: [0], aim: orn }); H.settle();
  check('Ornithopter destroyed', orn.zone !== 'battlefield', orn.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Ruinous Powers: "At the beginning of your upkeep, choose an opponent at random. Exile the top card of that player\'s library. Until end of turn, you may play that card and you may spend mana as though it were mana of any color to cast it. When you cast a spell this way, its owner loses life equal to its mana value."');
row('The Ruinous Powers', () => {
  const H = mk({ me: ['The Ruinous Powers'], op: ['Divination'], op2: ['Divination'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:The Ruinous Powers');
  for (const s of ['op', 'op2']) { const L = H.G(s).you.library, i = L.findIndex(o => o.def.name === 'Divination'); L.unshift(L.splice(i, 1)[0]); }
  let ex = null, owner = null, l0 = null, info = null;
  H.turn('me', { main1: () => { ex = ['op', 'op2'].map(s => H.G(s).you.exile.find(o => o.def.name === 'Divination')).find(Boolean) || null;
    owner = ex && ['op', 'op2'].find(s => H.G(s).you.exile.includes(ex)); l0 = owner && H.G(owner).you.life;
    // cast it from exile with mana of any colour (Divination {2}{U}, paid with red)
    const mine = g.you.exile.find(o => o.def.name === 'Divination' && o.playableUntil != null) || ex;
    if (ex) { g.you.pool.length = 0; for (const m of 'RRR') g.you.pool.push(m); info = g.castable(mine, 'exile'); if (info) { g.cast(mine, info); H.settle(); } } } });
  check('one opponent, chosen at random (logged), has its top card exiled', !!ex && H.log(/chooses op2? at random/).length === 1, [H.log(/Ruinous|exile/i, 6)]);
  check('no target: it is not "targeting" anyone', H.log(/targeting/).length === 0, H.log(/targeting/));
  check('castable with red mana (any colour)', !!info, !!info);
  check("its owner loses 3 life (its mana value)", !!owner && H.G(owner).you.life === l0 - 3, [owner, l0, owner && H.G(owner).you.life, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Captive Audience: "This enchantment enters under the control of an opponent of your choice. At the beginning of your upkeep, choose one that hasn\'t been chosen — • Your life total becomes 4. • Discard your hand. • Each opponent creates five 2/2 black Zombie creature tokens."');
row('Captive Audience', () => {
  const H = mk({ me: ['Captive Audience'], op: ['Grizzly Bears', 'Divination'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Captive Audience', 'hand'); for (const m of 'BBBRRRR') g.you.pool.push(m);
  H.cast('me:Captive Audience'); H.settle();
  check("it enters under an opponent's control (op)", H.bf('op').includes('Captive Audience') && !H.bf('me').includes('Captive Audience'), [H.bf('me'), H.bf('op')]);
  H.turn('op', {});
  check("op's upkeep: op's life total becomes 4 (the controller's: \"your\"), mine stays", og.you.life === 4 && g.you.life === 40, [og.you.life, g.you.life]);
  H.turn('me', {}); H.turn('op2', {}); H.turn('op', {});
  check('the next: op discards its hand (a different mode)', H.log(/op discards/).length >= 1 && og.you.life === 4, H.log(/discard/i, 4));
  H.turn('me', {}); H.turn('op2', {}); H.turn('op', {});
  check("the third: each of op's opponents (me, op2) creates five Zombies", g.bf.filter(o => o.def.name === 'Zombie').length === 5 && H.G('op2').bf.filter(o => o.def.name === 'Zombie').length === 5 && !og.bf.some(o => o.def.name === 'Zombie'), [H.bf('me'), H.bf('op2')]);
  check('no target chosen', H.log(/targeting/).length === 0, H.log(/targeting/));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Jace, Architect of Thought −2: "Reveal the top three cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other on the bottom of your library in any order."');
row('Jace, Architect of Thought', () => {
  const H = mk({ me: ['Jace, Architect of Thought', 'Divination', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const j = H.put('me:Jace, Architect of Thought');
  const top3 = g.you.library.slice(0, 3), h0 = g.you.hand.length, d0 = g.you.drawnThisTurn || 0;
  H.activate('me:Jace, Architect of Thought', 1, { loyalty: true }); H.settle();
  const inHand = top3.filter(o => o.zone === 'hand'), bottom = top3.filter(o => o.zone === 'library' && g.you.library.indexOf(o) >= g.you.library.length - 3);
  check('the three revealed: one pile in my hand, the other on the bottom of my library', inHand.length + bottom.length === 3 && g.you.hand.length === h0 + inHand.length, [inHand.map(o => o.def.name), bottom.map(o => o.def.name), H.log(/./, 6)]);
  check('an opponent separated them (logged)', H.log(/op separates:/).length === 1, H.log(/separat/));
  check('not drawn (no draw counted)', (g.you.drawnThisTurn || 0) === d0, [d0, g.you.drawnThisTurn]);
  check('Jace lost 2 loyalty', (j.counters && j.counters.loyalty) === 2, j.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Zilortha, Strength Incarnate: "Lethal damage dealt to creatures you control is determined by their power rather than their toughness." (704.5g)');
row('Zilortha, Strength Incarnate', () => {
  const H = mk({ me: ['Zilortha, Strength Incarnate', 'Ornithopter', 'Hill Giant'], op: ['Hill Giant', 'Ornithopter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Zilortha, Strength Incarnate');
  const orn = H.put('me:Ornithopter'), hg = H.put('me:Hill Giant'), ohg = H.put('op:Hill Giant');
  orn.damage = 1; hg.damage = 2; ohg.damage = 2; H.settle();
  check('my Ornithopter (0/2) dealt 1 damage dies (power 0)', orn.zone !== 'battlefield', orn.zone);
  check('my Hill Giant (3/3) with 2 damage lives (power 3)', hg.zone === 'battlefield', hg.zone);
  hg.damage = 3; H.settle();
  check('with 3 damage it dies', hg.zone !== 'battlefield', hg.zone);
  check("op's Hill Giant with 2 damage: toughness as usual (lives)", ohg.zone === 'battlefield', ohg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Marina Vendrell: "{T}: Lock or unlock a door of target Room you control. Activate only as a sorcery." (709.5)');
row('Marina Vendrell', () => {
  const H = mk({ me: ['Marina Vendrell', 'Bottomless Pool // Locker Room'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const mv = H.put('me:Marina Vendrell'); mv.sick = false;
  const rm = H.put('me:Bottomless Pool // Locker Room');
  check('the Room starts with one door locked', !rm.unlocked && !!(rm.frontDef || rm.def.backDef), [rm.unlocked, rm.def.name]);
  const r1 = H.activate('me:Marina Vendrell', 0); H.settle();
  check('activated: the locked door unlocked, without paying', r1 === true && rm.unlocked === true && H.log(/^\[\d+\] unlock /).length >= 1, [r1, rm.unlocked, H.log(/./, 5)]);
  mv.tapped = false;
  const r2 = H.activate('me:Marina Vendrell', 0); H.settle();
  check('again on the fully unlocked Room: a door locked (one locked, one open)', r2 === true && !rm.unlocked && !!(rm.frontDef || rm.def.backDef) && H.log(/lock (?:Bottomless Pool|Locker Room)/).length >= 1, [r2, rm.unlocked, rm.def.name, H.log(/./, 4)]);
  check('no target chosen but the Room; no tap or untap of it', !rm.tapped, rm.tapped);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Grub, Notorious Auntie: "Whenever Grub attacks, you may blight 1. If you do, create a tapped and attacking token that\'s a copy of the blighted creature, except it has \"At the beginning of the end step, sacrifice this token.\""');
row('Grub, Notorious Auntie', () => {
  const H = mk({ me: ['Grub, Storied Matriarch // Grub, Notorious Auntie', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gr = H.put('me:Grub, Storied Matriarch // Grub, Notorious Auntie'); g.transform(gr); gr.sick = false;
  const hg = H.put('me:Hill Giant');
  check('Grub is its back face', /Notorious Auntie/.test(gr.def.name), gr.def.name);
  let mid = null;
  H.turn('me', { attack: [['me:Grub, Notorious Auntie', 'op']], main2: () => { mid = g.bf.filter(o => o.isToken).map(o => [o.def.name, o.tapped]); } });
  const bl = [gr, hg].find(o => o.counters && o.counters['-1/-1'] === 1);
  check('blighted one of my creatures (a -1/-1 counter)', !!bl, [gr.counters, hg.counters, H.log(/blight/)]);
  check('a token copy of the blighted creature, made tapped and attacking', !!mid && mid.length === 1 && bl && mid[0][0] === bl.def.name && mid[0][1] === true, [mid, H.log(/./, 10)]);
  check('the copy attacked too: op lost Grub\'s power plus 3 (a 3/3 copy, no counters copied)', H.G('op').you.life === 40 - g.chars(gr).power - 3, [H.G('op').you.life, g.chars(gr).power]);
  check('sacrificed at the beginning of the end step', !g.bf.some(o => o.isToken), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Amazing Spider-Man: "Each legendary spell you cast that\'s one or more colors has web-slinging {G}{W}{U}." (702.188a)');
row('Amazing Spider-Man', () => {
  const H = mk({ me: ['Peter Parker // Amazing Spider-Man', 'Marina Vendrell', 'Hill Giant', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const pp = H.put('me:Peter Parker // Amazing Spider-Man'); g.transform(pp);
  const hg = H.put('me:Hill Giant'); hg.tapped = true;
  const mv = H.put('me:Marina Vendrell', 'hand'), gi = H.put('me:Ornithopter', 'hand');
  for (const m of 'GWU') g.you.pool.push(m);
  check('Amazing Spider-Man is its back face', /Amazing Spider-Man/.test(pp.def.name), pp.def.name);
  check('Marina Vendrell (legendary, green and blue) can be cast for web-slinging {G}{W}{U}', !!g.castable(mv, 'web-slinging'), !!g.castable(mv, 'web-slinging'));
  check('Ornithopter (not legendary, colourless) cannot', !g.castable(gi, 'web-slinging'), !!g.castable(gi, 'web-slinging'));
  const info = g.castable(mv, 'web-slinging'); if (info) { g.cast(mv, info); H.settle(); }
  check('cast: the tapped Hill Giant returned to my hand, Marina on the battlefield', hg.zone === 'hand' || g.you.hand.some(o => o.def.name === 'Hill Giant'), [hg.zone, H.bf('me'), H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Pulmonic Sliver: "All Sliver creatures have flying. All Slivers have \"If this permanent would be put into a graveyard, you may put it on top of its owner\'s library instead.\""');
row('Pulmonic Sliver', () => {
  const H = mk({ me: ['Pulmonic Sliver', 'Hill Giant'], op: ['Muscle Sliver'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const ps = H.put('me:Pulmonic Sliver'), hg = H.put('me:Hill Giant'), ms = H.put('op:Muscle Sliver');
  check("all Slivers have flying (op's Muscle Sliver too), Hill Giant not", g.hasKw(ps, 'flying') && og.hasKw(ms, 'flying') && !g.hasKw(hg, 'flying'), [g.hasKw(ps, 'flying'), og.hasKw(ms, 'flying')]);
  og.destroy(ms); H.settle();
  check("op's Muscle Sliver destroyed: on top of op's library instead (op chose)", og.you.library[0] && og.you.library[0].def.name === 'Muscle Sliver' && !og.you.graveyard.some(o => o.def.name === 'Muscle Sliver'), [og.you.library[0] && og.you.library[0].def.name, H.log(/./, 3)]);
  g.destroy(hg); H.settle();
  check('Hill Giant (not a Sliver) goes to the graveyard', hg.zone === 'graveyard' || g.you.graveyard.some(o => o.def.name === 'Hill Giant'), hg.zone);
  g.destroy(ps); H.settle();
  check('Pulmonic Sliver itself: on top of my library', g.you.library[0] && g.you.library[0].def.name === 'Pulmonic Sliver', g.you.library[0] && g.you.library[0].def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hostile Negotiations: "Exile the top three cards of your library in a face-down pile, then exile the top three cards of your library in another face-down pile. Look at the cards in each pile, then turn a pile of your choice face up. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard. You lose 3 life."');
row('Hostile Negotiations', () => {
  const H = mk({ me: ['Hostile Negotiations', 'Hill Giant', 'Divination', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hn = H.put('me:Hostile Negotiations', 'hand');
  const six = g.you.library.slice(0, 6), h0 = g.you.hand.length, gy0 = g.you.graveyard.length;
  for (const m of 'BBBB') g.you.pool.push(m);
  H.cast('me:Hostile Negotiations'); H.settle();
  const inHand = six.filter(o => o.zone === 'hand'), inGy = six.filter(o => o.zone === 'graveyard');
  check('the six cards: one pile of three in my hand, the other three in my graveyard', inHand.length === 3 && inGy.length === 3, [inHand.map(o => o.def.name), inGy.map(o => o.def.name), H.log(/./, 6)]);
  check('an opponent gave me a pile (logged)', H.log(/gives me the face-(?:up|down) pile/).length === 1, H.log(/pile/));
  check('I lose 3 life', g.you.life === 37, g.you.life);
  check('nothing left in exile', !six.some(o => o.zone === 'exile'), six.map(o => o.zone));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Abandoned Sarcophagus: "You may cast spells that have a cycling ability from your graveyard. If a card that has a cycling ability would be put into your graveyard from anywhere and it wasn\'t cycled, exile it instead."');
row('Abandoned Sarcophagus', () => {
  const H = mk({ me: ['Abandoned Sarcophagus', 'Krosan Tusker', 'Krosan Tusker', 'Krosan Tusker', 'Hill Giant', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const t1 = H.put('me:Krosan Tusker', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard');
  H.put('me:Abandoned Sarcophagus');
  for (const m of 'GGGGGGG') g.you.pool.push(m);
  const o = g.castFromOptions();
  check('Krosan Tusker (cycling) offered from the graveyard; Hill Giant not', o.length === 1 && o[0].obj === t1, o.map(c => c.obj.def.name));
  if (o[0]) { o[0].mark(); g.cast(o[0].obj, o[0].info); H.settle(); }
  check('Krosan Tusker cast from the graveyard', H.bf('me').some(n => /^Krosan Tusker/.test(n)), [H.bf('me'), H.log(/./, 4)]);
  const t2 = H.put('me:Krosan Tusker', 'hand');
  g.discard(t2); H.settle();
  check('a plain discard of a cycling card: exiled instead', t2.zone === 'exile', t2.zone);
  g.discard(H.put('me:Forest', 'hand')); H.settle();
  check('a discarded Forest (no cycling) goes to the graveyard', H.z('me', 'graveyard').includes('Forest'), H.z('me', 'graveyard'));
  const t3 = H.put('me:Krosan Tusker', 'hand'), rec = t3.def.handAbilities.find(r => r.cycInst);
  for (const m of 'GGG') g.you.pool.push(m);
  const info = rec && g.handActivatable(t3, rec);
  if (info) { g.activateFromHand(t3, rec, info); H.settle(); }
  check('a cycled Krosan Tusker goes to the graveyard', t3.zone === 'graveyard', [t3.zone, !!info]);
  check('Hill Giant stays in the graveyard', hg.zone === 'graveyard', hg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Brutal Hordechief: "{3}{R/W}{R/W}: Creatures your opponents control block this turn if able, and you choose how those creatures block."');
row('Brutal Hordechief', () => {
  const H = mk({ me: ['Brutal Hordechief', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Brutal Hordechief'); const hg = H.put('me:Hill Giant'), gb = H.put('op:Grizzly Bears');
  hg.summoningSick = false; hg.enteredKey = null;
  let ok = null;
  H.turn('me', { main1: () => { ok = H.activate('me:Brutal Hordechief', 0, { pool: ['R', 'R', 'W', 'C', 'C'] }); H.settle(); }, attack: [['me:Hill Giant', 'op']] });
  check('activated', ok === true, ok);
  check('noted: I choose how those creatures block this turn', H.log(/chooses how those creatures block this turn/).length === 1, H.log(/block/));
  check("op's Grizzly Bears had to block (and died)", gb.zone !== 'battlefield' && H.log(/Grizzly Bears must block/).length >= 1, [gb.zone, H.log(/block/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Invasion Plans: "All creatures block each combat if able. The attacking player chooses how each creature blocks each combat."');
row('Invasion Plans', () => {
  const H = mk({ me: ['Invasion Plans', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  H.put('me:Invasion Plans'); const hg = H.put('me:Hill Giant'), gb = H.put('op:Grizzly Bears');
  hg.summoningSick = false; hg.enteredKey = null;
  check('the attacking player declares blocks', H.t.attackerBlocks() === true);
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check("noted: I choose how op's creatures block", H.log(/chooses how .*'s creatures block/).length >= 1, H.log(/block/));
  check("op's Grizzly Bears blocked (all creatures block if able) and died", gb.zone !== 'battlefield', [gb.zone, H.log(/block/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Berserker\'s Frenzy: "Roll two d20 and ignore the lower roll. 1-14 | Choose any number of creatures. They block this turn if able. 15-20 | You choose which creatures block this turn and how those creatures block."');
row("Berserker's Frenzy", () => {
  const H = mk({ me: ["Berserker's Frenzy", 'Hill Giant'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  H.put('me:Berserker\'s Frenzy', 'hand'); const hg = H.put('me:Hill Giant'), sa = H.put('op:Serra Angel');
  hg.summoningSick = false; hg.enteredKey = null;
  for (const h of H.t.games) h.rng = () => 0.99;
  let ok = null;
  H.turn('me', { main1: () => { ok = H.cast("me:Berserker's Frenzy", { pool: ['R', 'R', 'C'] }); H.settle(); }, attack: [['me:Hill Giant', 'op']] });
  check('cast', ok !== false, ok);
  check('a 20: I choose which creatures block this turn', H.log(/chooses which creatures block this turn and how/).length === 1, H.log(/block|rolled/));
  check('Serra Angel did not block (I declared no blocks): Hill Giant lives, op took 3', hg.zone === 'battlefield' && sa.zone === 'battlefield' && H.G('op').you.life === 37, [hg.zone, sa.zone, H.G('op').you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Lavabrink Floodgates: "At the beginning of each player\'s upkeep, that player may put a doom counter on this artifact or remove a doom counter from it. Then if it has three or more doom counters on it, sacrifice this artifact. When you do, it deals 6 damage to each creature."');
row('Lavabrink Floodgates', () => {
  const H = mk({ me: ['Lavabrink Floodgates', 'Hill Giant'], op: ['Grizzly Bears', 'Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const lf = H.put('me:Lavabrink Floodgates'); H.put('op:Grizzly Bears'); H.put('op:Serra Angel');
  lf.counters = Object.assign({}, lf.counters, { doom: 2 });
  H.turn('me', {});
  check('my upkeep: op has more creatures to lose, so I add the third doom counter', H.log(/me puts a doom counter on Lavabrink Floodgates/).length === 1, H.log(/doom/));
  check('three counters: sacrificed, 6 damage to each creature (op\'s two die)', lf.zone === 'graveyard' && !H.bf('op').some(n => /Grizzly|Serra/.test(n)), [lf.zone, H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Lavabrink Floodgates (removes when the blast would hurt me)', () => {
  const H = mk({ me: ['Lavabrink Floodgates', 'Hill Giant', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const lf = H.put('me:Lavabrink Floodgates'); H.put('me:Hill Giant'); H.put('me:Serra Angel');
  lf.counters = Object.assign({}, lf.counters, { doom: 2 });
  H.turn('me', {});
  check('I remove a doom counter (my creatures would die)', H.log(/me removes a doom counter/).length === 1 && lf.zone === 'battlefield' && lf.counters.doom === 1, [H.log(/doom/), lf.counters]);
  H.turn('op', {});
  check("op's upkeep: op (no creatures; mine would die) adds one", H.log(/op puts a doom counter on Lavabrink Floodgates/).length === 1 && lf.counters.doom === 2, [H.log(/doom/), lf.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tamiyo, Collector of Tales: "Spells and abilities your opponents control can\'t cause you to discard cards or sacrifice permanents. +1: Choose a nonland card name, then reveal the top four cards of your library. Put all cards with the chosen name from among them into your hand and the rest into your graveyard."');
row('Tamiyo, Collector of Tales', () => {
  const H = mk({ me: ['Tamiyo, Collector of Tales', 'Hill Giant x2', 'Divination', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Tamiyo, Collector of Tales');
  const toTop = n => { const t = g.you.library.find(x => x.def.name === n && !top.includes(x)); g.you.library.splice(g.you.library.indexOf(t), 1); g.you.library.unshift(t); top.push(t); };
  const top = []; for (const n of ['Forest', 'Divination', 'Hill Giant', 'Hill Giant']) toTop(n);
  H.ans.card_name = 'Hill Giant';
  const r = H.activate('me:Tamiyo, Collector of Tales', 0, { loyalty: true }); H.settle();
  check('activated', r === true, r);
  const four = top.slice();
  check('both Hill Giants to my hand, Divination and Forest to my graveyard', four.filter(o => o.def.name === 'Hill Giant').every(o => o.zone === 'hand') && four.filter(o => o.def.name !== 'Hill Giant').every(o => o.zone === 'graveyard'), [four.map(o => o.def.name + ':' + o.zone), H.log(/./, 6)]);
  const c = H.put('me:Grizzly Bears', 'hand');
  check("an opponent's effect can't make me discard", g.discard(c, { by: og }) === false && c.zone === 'hand', c.zone);
  check('my own discard still works', g.discard(c, { by: g }) !== false && c.zone !== 'hand', c.zone);
  check("an opponent's effect can't make me sacrifice", g.sacProtected(g.bf[0], og) === true);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Wayta, Trainer Prodigy (its extra-trigger line only): "If a creature you control being dealt damage causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time."');
row('Wayta, Trainer Prodigy (extra trigger)', () => {
  const H = mk({ me: ['Wayta, Trainer Prodigy', 'Boros Reckoner', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Wayta, Trainer Prodigy'); const br = H.put('me:Boros Reckoner');
  check('rules: one extra', g.rules().dmgdTrigExtra === 1, g.rules().dmgdTrigExtra);
  const l0 = H.G('op').you.life;
  H.put('me:Lightning Bolt', 'hand'); H.cast('me:Lightning Bolt', { aim: 'me:Boros Reckoner', pool: ['R'] }); H.settle();
  const n = H.log(/Boros Reckoner triggers \(dealt_damage\)/).length;
  check('Boros Reckoner dealt 3: its trigger twice', n === 2, H.log(/Boros Reckoner|damage/));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Grothama, All-Devouring: "Other creatures have \"Whenever this creature attacks, you may have it fight Grothama.\" When Grothama leaves the battlefield, each player draws cards equal to the amount of damage dealt to Grothama this turn by sources they controlled."');
row('Grothama, All-Devouring', () => {
  const H = mk({ me: ['Typhoid Rats', 'Hill Giant'], op: ['Grothama, All-Devouring'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const tr = H.put('me:Typhoid Rats'), hg = H.put('me:Hill Giant'), gr = H.put('op:Grothama, All-Devouring');
  for (const o of [tr, hg]) { o.summoningSick = false; o.enteredKey = null; }
  const h0 = g.you.hand.length, oh0 = og.you.hand.length;
  H.turn('me', { attack: [['me:Typhoid Rats', 'op2'], ['me:Hill Giant', 'op2']] });
  check('Typhoid Rats (deathtouch) fights Grothama; Hill Giant (would not kill it) does not', H.log(/Typhoid Rats fights|fight/).length >= 1 && H.log(/Hill Giant does not fight Grothama/).length === 1, H.log(/fight/));
  check('Grothama died', gr.zone !== 'battlefield', gr.zone);
  check('I drew 1 (Rats dealt it 1) beyond my draw step; op drew none', g.you.hand.length === h0 + 2 && og.you.hand.length === oh0, [g.you.hand.length - h0, og.you.hand.length - oh0, H.log(/draws?/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Genesis of the Daleks: "I, II, III — Create a 3/3 black Dalek artifact creature token with menace for each lore counter. IV — Target opponent faces a villainous choice — Destroy all Dalek creatures and each of your opponents loses life equal to the total power of Daleks that died this turn, or destroy all non-Dalek creatures."');
for (const [label, opBoard] of [['op with a lone Bears', []], ['op with three Serra Angels', ['Serra Angel x3']]]) row('Genesis of the Daleks (' + label + ')', () => {
  const H = mk({ me: ['Genesis of the Daleks'], op: opBoard, op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  H.put('me:Genesis of the Daleks'); H.settle();
  for (let i = 0; i < (opBoard.length ? 3 : 0); i++) H.put('op:Serra Angel');
  check('chapter I: one Dalek', g.bf.filter(o => o.def.name === 'Dalek').length === 1, H.bf('me'));
  for (let t = 0; t < 3; t++) H.turn('me', {});
  const daleks = H.log(/faces a villainous choice|chooses/);
  const nD = g.bf.filter(o => o.def.name === 'Dalek').length, opNon = og.bf.filter(o => og.isCreature(o)).length;
  const lost = 40 - og.you.life, lost2 = 40 - o2.you.life;
  const a = nD === 0 && lost === 18 && lost2 === 18, b = nD === 6 && opNon === 0;
  check('chapter IV: either all six Daleks died and each opponent lost 18 (their total power), or every non-Dalek died', a || b, [nD, opNon, lost, lost2, H.log(/villain|Dalek|loses/, 8)]);
  if (!opBoard.length) check('op gives up its Bears: non-Daleks destroyed', b, [nD, opNon, lost]);
  if (b) { for (const o of g.bf.filter(x => x.def.name === 'Dalek')) g.destroy(o); H.settle();
    const F = require('../engine2/sim/filter'); const q = F.quantity(g, { kind: 'variable', formula: 'the total power of Daleks that died this turn' }, { src: null, g }, null);
    check('the total power of Daleks that died this turn (six 3/3s destroyed now): 18', q === 18, q); }   // (with angels the AI's pick is its own judgement: either is legal)
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Warp World: "Each player shuffles all permanents they own into their library, then reveals that many cards from the top of their library. Each player puts all artifact, creature, and land cards revealed this way onto the battlefield, then does the same for enchantment cards, then puts all cards revealed this way that weren\'t put onto the battlefield on the bottom of their library."');
row('Warp World', () => {
  const H = mk({ me: ['Warp World', 'Hill Giant', 'Divination x8'], op: ['Serra Angel', 'Lightning Bolt x6'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  H.put('me:Warp World', 'hand'); H.put('me:Hill Giant'); H.put('me:Forest'); H.put('me:Forest'); H.put('op:Serra Angel');
  const nMe = g.bf.length, nOp = og.bf.length, nO2 = o2.bf.length, lMe = g.you.library.length, lOp = og.you.library.length;
  const r = H.cast('me:Warp World', { pool: ['R', 'R', 'R', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('cast', r !== false, r);
  check('each player shuffled in and revealed that many (me ' + nMe + ', op ' + nOp + ')', H.log(new RegExp('me shuffles ' + nMe + ' permanents')).length === 1 && H.log(new RegExp('op shuffles ' + nOp + ' permanent')).length === 1, H.log(/shuffles|reveals/));
  const okSide = (h, n0, l0) => { const perms = h.bf.length; return perms <= n0 && h.bf.every(o => ['artifact', 'creature', 'land', 'enchantment'].some(t => o.def.types.has(t))) && h.you.library.length === l0 + n0 - perms - (h === g ? 0 : 0); };
  check('my battlefield: only revealed permanents; library holds the rest', okSide(g, nMe, lMe), [H.bf('me'), g.you.library.length, lMe, nMe]);
  check("op's too", okSide(og, nOp, lOp), [H.bf('op'), og.you.library.length, lOp, nOp]);
  const bottom = g.you.library.slice(-(nMe - g.bf.length));
  check('my revealed nonpermanents went to the bottom', nMe - g.bf.length === 0 || bottom.every(o => !o.def.isPermanent), bottom.map(o => o.def.name));
  check('Warp World itself in my graveyard', H.z('me', 'graveyard').includes('Warp World'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hall of Gemstone: "At the beginning of each player\'s upkeep, that player chooses a color. Until end of turn, lands tapped for mana produce mana of the chosen color instead of any other color."');
row('Hall of Gemstone', () => {
  const H = mk({ me: ['Hall of Gemstone', 'Lightning Bolt x8', 'Wastes'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Hall of Gemstone'); const f = H.put('me:Forest'), w = H.put('me:Wastes');
  let units = null, wUnits = null;
  H.turn('me', { main1: () => { const src = g.sources(); units = src.filter(x => x.obj === f).map(x => x.units.join('')); wUnits = src.filter(x => x.obj === w).map(x => x.units.join('')); } });
  const cm = /me chooses (white|blue|black|red|green): until end of turn, lands tapped for mana produce that colour/.exec(H.log(/chooses/).join(' ')), cu = cm && ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[cm[1]];
  check('noted: I choose a colour for this turn', !!cu, H.log(/chooses/));
  check('my Forest taps for the chosen colour this turn', !!units && units.length > 0 && units.every(u => u === cu), [units, cu]);
  if (cu === 'G') { const T = H.t; T.landColourTurn.unit = 'R'; for (const h of T.games) h.dirty(); const u2 = g.sources().filter(x => x.obj === f).map(x => x.units.join('')); check('(red chosen) my Forest taps for {R}', u2.length > 0 && u2.every(u => u === 'R'), u2); }
  check('Wastes still taps for colorless', !!wUnits && wUnits.every(u => u === 'C'), wUnits);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sita Varma, Masked Racer: "Exhaust — {X}{G}{G}{U}: Put X +1/+1 counters on Sita Varma. Then you may have the base power and toughness of each other creature you control become equal to Sita Varma\'s power until end of turn."');
row('Sita Varma, Masked Racer', () => {
  const H = mk({ me: ['Sita Varma, Masked Racer', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sv = H.put('me:Sita Varma, Masked Racer'), hg = H.put('me:Hill Giant');
  const r = H.activate('me:Sita Varma, Masked Racer', 0, { x: 3, pool: ['C', 'C', 'C', 'G', 'G', 'U'] }); H.settle();
  check('activated', r === true, r);
  const p = g.chars(sv).power, c = g.chars(hg);
  check('Sita Varma got 3 counters', (sv.counters || {})['+1/+1'] === 3, sv.counters);
  check("Hill Giant's base power and toughness became Sita's power (" + p + ')', c.power === p && c.toughness === p, [c.power, c.toughness, p, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Path of the Enigma: "Target player draws four cards. Will of the Planeswalkers — Starting with you, each player votes for planeswalk or chaos. If planeswalk gets more votes, planeswalk. If chaos gets more votes or the vote is tied, chaos ensues."');
row('Path of the Enigma', () => {
  const H = mk({ me: ['Path of the Enigma'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Path of the Enigma', 'hand');
  const h0 = g.you.hand.length;
  const r = H.cast('me:Path of the Enigma', { aim: 'player:me', pool: ['U', 'U', 'C', 'C', 'C'] }); H.settle();
  check('cast', r !== false, r);
  check('I drew four (the spell left my hand)', g.you.hand.length === h0 - 1 + 4, g.you.hand.length - h0);
  check('the votes were cast', H.log(/votes? (?:for )?(?:planeswalk|chaos)|planeswalk|chaos/).length >= 1, H.log(/vote|planeswalk|chaos/));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('TARDIS: "Whenever this Vehicle attacks, if you control a Time Lord, the next spell you cast this turn has cascade and you may planeswalk."');
row('TARDIS', () => {
  const H = mk({ me: ['TARDIS', 'The Eleventh Doctor'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const td = H.put('me:TARDIS'); H.put('me:The Eleventh Doctor');
  td.summoningSick = false; td.enteredKey = null;
  H.turn('me', { main1: () => { td.crewedKey = g.turnKey; }, attack: [['me:TARDIS', 'op']] });
  check('TARDIS attacked and triggered', H.log(/TARDIS triggers|TARDIS:/).length >= 1, H.log(/TARDIS/));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Valgavoth\'s Onslaught: "Manifest dread X times, then put X +1/+1 counters on each of those creatures."');
row("Valgavoth's Onslaught", () => {
  const H = mk({ me: ["Valgavoth's Onslaught", 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put("me:Valgavoth's Onslaught", 'hand'); const hg = H.put('me:Hill Giant');
  const gy0 = g.you.graveyard.length;
  const r = H.cast("me:Valgavoth's Onslaught", { x: 2, pool: ['G', 'G', 'C', 'C', 'C', 'C'] }); H.settle();
  check('cast', r !== false, r);
  const fd = g.bf.filter(o => o.faceDown);
  check('two face-down 2/2s, each with two +1/+1 counters (4/4)', fd.length === 2 && fd.every(o => (o.counters || {})['+1/+1'] === 2 && g.chars(o).power === 4), [fd.length, fd.map(o => o.counters), H.log(/./, 8)]);
  check('two cards to the graveyard (one of each pair) plus the spell', g.you.graveyard.length === gy0 + 3, g.you.graveyard.length - gy0);
  check('Hill Giant got no counters', !((hg.counters || {})['+1/+1']), hg.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sleight of Mind: "Change the text of target spell or permanent by replacing all instances of one color word with another." (612)');
row('Sleight of Mind', () => {
  const H = mk({ me: ['Sleight of Mind', 'White Knight'], op: ['Black Knight'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const bk = H.put('op:Black Knight');
  check('Black Knight has protection from white', og.hasKw(bk, 'protection') && /from white/.test(String(bk.def.keywords.get('protection'))), [...bk.def.keywords]);
  const r = H.cast('me:Sleight of Mind'); H.settle();
  check('cast, aimed by the AI at the opponent\'s Black Knight', !!r && bk.def.textChanged && bk.def.textChanged.length === 1, [r, H.log(/./, 5)]);
  const pr = String(bk.def.keywords.get('protection'));
  check('its protection is now from another color (one nothing on the table has)', /^from (?:blue|black|red|green)$/.test(pr) && !/white/.test(bk.def.text), [pr, bk.def.text]);
  check('still Black Knight, still black, first strike kept', bk.def.name === 'Black Knight' && (bk.def.colors || []).includes('B') && og.hasKw(bk, 'first strike'), [bk.def.name, bk.def.colors]);
  og.move(bk, 'hand');
  check('back in its owner\'s hand: its own text again (400.7)', /from white/.test(String(bk.def.keywords.get('protection'))) && !bk.def.textChanged, [...bk.def.keywords]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sleight of Mind (a filter)', () => {
  const H = mk({ me: ['Doom Blade', 'Sleight of Mind'], op: ['Black Knight'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const bk = H.put('op:Black Knight'), db = H.put('me:Doom Blade', 'hand');
  check('Doom Blade cannot target the black Black Knight', !H.cast('me:Doom Blade', { aim: 'op:Black Knight' }) || bk.zone === 'battlefield', bk.zone);
  if (db.zone !== 'hand') H.put('me:Doom Blade', 'hand');
  const d = [...g.you.hand].find(o => o.def.name === 'Doom Blade');
  require('../engine2/sim/text-fx').apply(g, d, { kind: 'color', from: 'black', to: 'green' }, null);
  check('Doom Blade now says "nongreen"', /nongreen/.test(d.def.text), d.def.text);
  H.cast('me:Doom Blade', { aim: 'op:Black Knight' }); H.settle();
  check('and destroys the black creature', bk.zone !== 'battlefield', bk.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mind Bend / Whim of Volrath: a color word or a basic land type, for good / until end of turn');
row('Mind Bend', () => {
  const H = mk({ me: ['Mind Bend'], op: ['Bog Wraith'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const bw = H.put('op:Bog Wraith');
  const r = H.cast('me:Mind Bend'); H.settle();
  const kws = [...bw.def.keywords.keys()];
  check('cast at Bog Wraith: swampwalk became another landwalk', !!r && !kws.includes('swampwalk') && kws.some(k => /^(?:plains|island|mountain|forest)walk$/.test(k)), [kws, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Whim of Volrath', () => {
  const H = mk({ me: ['Whim of Volrath', 'Bog Wraith'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const bw = H.put('me:Bog Wraith'); for (let i = 0; i < 3; i++) H.put('op:Island');
  const r = H.cast('me:Whim of Volrath'); H.settle();
  check('cast at its own Bog Wraith: islandwalk (the opponent has Islands)', !!r && bw.def.keywords.has('islandwalk') && !bw.def.keywords.has('swampwalk'), [[...bw.def.keywords.keys()], H.log(/./, 4)]);
  H.turn('op', {});
  check('after the cleanup step: swampwalk again', bw.def.keywords.has('swampwalk') && !bw.def.keywords.has('islandwalk') && !bw.textFx, [...bw.def.keywords.keys()]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Whim of Volrath (a basic land)', () => {
  const H = mk({ me: ['Whim of Volrath'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const sw = H.put('op:Swamp');
  g.pilot.chooseTextTarget = (gg, c) => c.find(o => o === sw);
  H.cast('me:Whim of Volrath'); H.settle();
  const u = og.sources().filter(s => s.obj === sw).map(s => s.units.join(''));
  const M = { plains: 'W', island: 'U', mountain: 'R', forest: 'G' }, nt = sw.def.subLc.find(x => M[x]);
  check('the opponent\'s Swamp is another basic land type this turn: it taps for that color, not {B}', !!nt && !sw.def.subLc.includes('swamp') && u.join() === M[nt], [sw.def.subLc, u]);
  H.turn('op', {});
  check('a Swamp again after the turn', sw.def.subLc.includes('swamp') && og.sources().filter(s => s.obj === sw).map(s => s.units.join('')).join() === 'B', sw.def.subLc);
});

console.log('Artificial Evolution: "... one creature type with another. The new creature type can\'t be Wall."');
row('Artificial Evolution', () => {
  const H = mk({ me: ['Artificial Evolution'], op: ['Elvish Archdruid', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const ad = H.put('op:Elvish Archdruid'), le = H.put('op:Llanowar Elves');
  check('Llanowar Elves is 2/2 with the lord', og.chars(le).power === 2, og.chars(le).power);
  const r = H.cast('me:Artificial Evolution'); H.settle();
  check('cast at the Archdruid: "Elf" in its text and type line replaced', !!r && !/\bElf\b/.test(ad.def.text) && !ad.def.subLc.includes('elf'), [ad.def.text, ad.def.subLc, H.log(/./, 4)]);
  check('the new type is not Wall', !ad.def.subLc.includes('wall') && !/\bWall\b/.test(ad.def.text), ad.def.subLc);
  check('Llanowar Elves is 1/1 again', og.chars(le).power === 1, og.chars(le).power);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spectral Shift / Alter Reality / Glamerdye / Trait Doctoring: the same text change, as a mode, with flashback, retrace, cipher');
row('Spectral Shift', () => {
  const H = mk({ me: ['Spectral Shift'], op: ['Black Knight'], op2: [] }, { ai: true, cards });
  const og = H.G('op'); const bk = H.put('op:Black Knight');
  const r = H.cast('me:Spectral Shift', { modes: [1] }); H.settle();
  check('the color mode: Black Knight\'s protection from white changed', !!r && !/from white/.test(String(bk.def.keywords.get('protection'))), [[...bk.def.keywords], H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const [nm, until] of [['Alter Reality', false], ['Glamerdye', false], ['Trait Doctoring', true]]) row(nm, () => {
  const H = mk({ me: [nm, 'Grizzly Bears'], op: ['Black Knight'], op2: [] }, { ai: true, cards });
  const og = H.G('op'); const bk = H.put('op:Black Knight'); H.put('me:Grizzly Bears');
  const r = H.cast('me:' + nm); H.settle();
  check('cast: Black Knight\'s protection from white changed', !!r && !/from white/.test(String(bk.def.keywords.get('protection'))), [[...bk.def.keywords], H.log(/./, 5)]);
  H.turn('op', {});
  check(until ? 'until end of turn: protection from white again' : 'for good: still changed after the turn', until === /from white/.test(String(bk.def.keywords.get('protection'))), [...bk.def.keywords]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Exchange of Words: "When this enchantment enters, choose two target creatures. For as long as this enchantment remains on the battlefield, exchange the text boxes of those creatures."');
row('Exchange of Words', () => {
  const H = mk({ me: ['Exchange of Words', 'Grizzly Bears'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const gb = H.put('me:Grizzly Bears'), sa = H.put('op:Serra Angel');
  const r = H.cast('me:Exchange of Words'); H.settle();
  check('Grizzly Bears has flying and vigilance; Serra Angel has neither', !!r && g.hasKw(gb, 'flying') && g.hasKw(gb, 'vigilance') && !og.hasKw(sa, 'flying') && !og.hasKw(sa, 'vigilance'), [[...gb.def.keywords.keys()], [...sa.def.keywords.keys()], H.log(/./, 5)]);
  check('names, sizes and types kept', gb.def.name === 'Grizzly Bears' && g.chars(gb).power === 2 && sa.def.name === 'Serra Angel' && og.chars(sa).power === 4 && sa.def.subLc.includes('angel'), [g.chars(gb), og.chars(sa)]);
  const ew = g.bf.find(o => o.def.name === 'Exchange of Words');
  g.move(ew, 'graveyard'); g.sba();
  check('the enchantment gone: each its own text box again', !g.hasKw(gb, 'flying') && og.hasKw(sa, 'flying') && og.hasKw(sa, 'vigilance'), [[...gb.def.keywords.keys()], [...sa.def.keywords.keys()]]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Falkenrath Gorger: "Each Vampire creature card you own that isn\'t on the battlefield has madness. The madness cost is equal to its mana cost."');
row('Falkenrath Gorger', () => {
  const H = mk({ me: ['Falkenrath Gorger', 'Vampire Nighthawk', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Falkenrath Gorger');
  const vn = H.put('me:Vampire Nighthawk', 'hand'), hg = H.put('me:Hill Giant', 'hand');
  for (const m of ['B', 'B', 'C']) g.you.pool.push(m);
  g.discard(vn); H.settle();
  check('the discarded Vampire went to exile, then was cast for its mana cost ({1}{B}{B}) onto the battlefield', vn.zone === 'battlefield' && H.log(/madness: cast Vampire Nighthawk/).length === 1, [vn.zone, H.log(/madness|Nighthawk/, 5)]);
  check('the mana was spent', g.you.pool.length === 0, g.you.pool);
  g.discard(hg); H.settle();
  check('a non-Vampire goes to the graveyard', hg.zone === 'graveyard', hg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Falkenrath Gorger (no mana)', () => {
  const H = mk({ me: ['Falkenrath Gorger', 'Vampire Nighthawk'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const fg = H.put('me:Falkenrath Gorger'); const vn = H.put('me:Vampire Nighthawk', 'hand');
  g.discard(vn); H.settle();
  check('with no mana: the Vampire goes from exile to the graveyard', vn.zone === 'graveyard' && H.log(/madness: Vampire Nighthawk goes to the graveyard/).length === 1, [vn.zone, H.log(/madness/, 3)]);
  g.move(fg, 'graveyard'); const vn2 = H.put('me:Vampire Nighthawk', 'hand'); g.discard(vn2); H.settle();
  check('without the Gorger on the battlefield: no madness', vn2.zone === 'graveyard' && !vn2.madnessKey, vn2.zone);
});

console.log('Strict Proctor: "Whenever a permanent entering causes a triggered ability to trigger, counter that ability unless its controller pays {2}."');
row('Strict Proctor', () => {
  const H = mk({ me: ['Elvish Visionary', 'Elvish Visionary'], op: ['Strict Proctor'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('op:Strict Proctor');
  const h0 = g.you.hand.length;
  const r = H.cast('me:Elvish Visionary', { pool: ['G', 'C'] }); H.settle();
  check('no mana left for {2}: the Visionary\'s draw is countered', !!r && H.log(/is countered \(Strict Proctor/).length === 1 && g.you.hand.length === h0, [g.you.hand.length - h0, H.log(/Proctor|draw/, 4)]);
  H.put('me:Elvish Visionary', 'hand');
  const h1 = g.you.hand.length - 1;
  H.cast('me:Elvish Visionary', { pool: ['G', 'C', 'C', 'C'], keepPool: true }); H.settle();
  check('with {2} spare: paid, and the card drawn', H.log(/\{2\} paid \(Strict Proctor\)/).length === 1 && g.you.hand.length === h1 + 1, [g.you.hand.length - h1, H.log(/Proctor|draw/, 4)]);
  check('the Proctor\'s own trigger never fires as an enters trigger', !H.log(/Strict Proctor triggers/).length, H.log(/Strict Proctor/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Thieves\' Auction: "Exile all nontoken permanents. Starting with you, each player chooses one of the exiled cards and puts it onto the battlefield tapped under their control. Repeat ..."');
row("Thieves' Auction", () => {
  const H = mk({ me: ["Thieves' Auction", 'Hill Giant'], op: ['Serra Angel', 'Typhoid Rats'], op2: ['Black Knight'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  H.put('me:Hill Giant'); H.put('op:Serra Angel'); H.put('op:Typhoid Rats'); H.put('op2:Black Knight');
  const tok = g.newObj(require('../engine2/sim/cards').tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }), 'gone'); tok.isToken = true; g.you.battlefield.push(tok); tok.zone = 'battlefield'; g.dirty();
  const all = [g, og, o2].flatMap(h => h.bf.filter(o => !o.isToken)).length;
  const r = H.cast("me:Thieves' Auction", { pool: ['R', 'R', 'R', 'C', 'C', 'C', 'C'] }); H.settle();
  const after = [g, og, o2].flatMap(h => h.bf.filter(o => !o.isToken));
  check('cast: every nontoken permanent came back, tapped', !!r && after.length === all && after.every(o => o.tapped), [all, after.length, after.filter(o => !o.tapped).map(o => o.def.name)]);
  check('the token stayed where it was (never exiled)', tok.zone === 'battlefield' && g.bf.includes(tok), tok.zone);
  check('the caster chose first: Serra Angel (the most mana value) is now theirs', g.bf.some(o => o.def.name === 'Serra Angel'), g.bf.map(o => o.def.name));
  check('the picks went round in turn order (the log)', H.log(/chooses .*: onto the battlefield tapped/).length === all, H.log(/chooses/, 20));
  check('nothing left in exile from it', ![g, og, o2].some(h => h.you.exile.some(o => ['Hill Giant', 'Serra Angel', 'Typhoid Rats', 'Black Knight'].includes(o.def.name) && !o.stolen)), [g, og, o2].map(h => h.you.exile.map(o => o.def.name)));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Foggy Swamp Visions: "Exile X target creature cards from graveyards. For each creature card exiled this way, create a token that\'s a copy of it. At the beginning of your next end step, sacrifice those tokens."');
row('Foggy Swamp Visions', () => {
  const H = mk({ me: ['Foggy Swamp Visions', 'Hill Giant'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Hill Giant', 'graveyard'); H.put('op:Serra Angel', 'graveyard');
  const r = H.cast('me:Foggy Swamp Visions', { x: 2 }); H.settle();
  const toks = g.bf.filter(o => o.isToken);
  check('cast with X = 2: both creature cards exiled', !!r && ['Hill Giant', 'Serra Angel'].every(n => [g, og].some(h => h.you.exile.some(o => o.def.name === n))), [g.you.exile.map(o => o.def.name), og.you.exile.map(o => o.def.name), H.log(/./, 6)]);
  check('a token copy of each, under the caster\'s control', toks.length === 2 && toks.some(o => o.def.name === 'Serra Angel') && toks.some(o => o.def.name === 'Hill Giant'), toks.map(o => o.def.name));
  H.turn('me', {});
  check('sacrificed at the beginning of the next end step', !g.bf.some(o => o.isToken), g.bf.filter(o => o.isToken).map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('March of Progress: "Choose target artifact creature you control. For each creature chosen this way, create a token that\'s a copy of it." / Overload {6}{U}');
row('March of Progress', () => {
  const H = mk({ me: ['March of Progress', 'March of Progress', 'Ornithopter', 'Memnite', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Ornithopter'); H.put('me:Memnite'); const gb = H.put('me:Grizzly Bears');
  const r = H.cast('me:March of Progress', { aim: 'me:Memnite' }); H.settle();
  let toks = g.bf.filter(o => o.isToken);
  check('cast: one token copy, of an artifact creature', !!r && toks.length === 1 && ['Ornithopter', 'Memnite'].includes(toks[0].def.name), [toks.map(o => o.def.name), H.log(/./, 5)]);
  const r2 = H.cast('me:March of Progress', { mode: 'overload' }); H.settle();
  toks = g.bf.filter(o => o.isToken);
  check('overloaded: a copy of each artifact creature (the token copy too), none of the Bears', !!r2 && toks.length === 1 + 3 && !toks.some(o => o.def.name === 'Grizzly Bears'), [r2 && 'cast', toks.map(o => o.def.name), H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Master of the Wild Hunt: "{T}: Tap all untapped Wolf creatures you control. Each Wolf tapped this way deals damage equal to its power to target creature. That creature deals damage equal to its power divided ... among any number of those Wolves."');
row('Master of the Wild Hunt', () => {
  const H = mk({ me: ['Master of the Wild Hunt'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const m = H.put('me:Master of the Wild Hunt'); m.sick = false;
  const C = require('../engine2/sim/cards');
  const wolves = [0, 1, 2].map(() => { const o = g.newObj(C.tokenDef({ name: 'Wolf', types: 'Creature — Wolf', pt: '2/2' }), 'gone'); o.isToken = true; g.you.battlefield.push(o); o.zone = 'battlefield'; o.sick = false; return o; }); g.dirty();
  const sa = H.put('op:Serra Angel');
  const r = H.activate('me:Master of the Wild Hunt', 0); H.settle();
  check('activated: Serra Angel took 6 and died', r === true && sa.zone !== 'battlefield', [r, sa.zone, H.log(/./, 6)]);
  const alive = wolves.filter(o => o.zone === 'battlefield');
  check('the Angel\'s 4 damage killed two of the Wolves (its controller divides it)', alive.length === 1, wolves.map(o => o.zone));
  check('the Wolf left is tapped, and so is the Master', alive.every(o => o.tapped) && m.tapped, [alive.map(o => o.tapped), m.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rootweaver Druid: "When this creature enters, each opponent may search their library for up to three basic land cards. They each put one of those cards onto the battlefield tapped under your control and the rest ... under their control."');
row('Rootweaver Druid', () => {
  const H = mk({ me: ['Rootweaver Druid'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const lands = h => h.bf.filter(o => o.def.isLand);
  const r = H.cast('me:Rootweaver Druid'); H.settle();
  check('cast: each opponent searched; one land each came to the caster, tapped', !!r && lands(g).length === 2 && lands(g).every(o => o.tapped), [lands(g).map(o => o.def.name + (o.tapped ? '(t)' : '')), H.log(/./, 8)]);
  check('each opponent put the other two onto their own battlefield, tapped', lands(og).length === 2 && lands(o2).length === 2 && lands(og).concat(lands(o2)).every(o => o.tapped), [lands(og).length, lands(o2).length]);
  check('the caster\'s lands are the opponents\' cards (they go back to their owners)', lands(g).every(o => o.stolen), lands(g).map(o => !!o.stolen));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bane of the Living: "Morph {X}{B}{B}. When this creature is turned face up, all creatures get -X/-X until end of turn."');
row('Bane of the Living', () => {
  const H = mk({ me: ['Bane of the Living'], op: ['Grizzly Bears', 'Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const b = H.find('me:Bane of the Living'); g.putFaceDown(b, 'morph'); g.move(b, 'battlefield'); b.sick = false;
  const gb = H.put('op:Grizzly Bears'), sa = H.put('op:Serra Angel');
  for (let i = 0; i < 5; i++) H.put('me:Swamp');
  check('face down: a 2/2', !!b.faceDown && g.chars(b).power === 2, [!!b.faceDown, g.chars(b)]);
  const opt = g.faceUpOptions().find(f => f.obj === b);
  check('it can be turned face up, X chosen: 2 (kills the Bears, not itself)', !!opt && opt.x === 2 && opt.cost.generic === 2, opt && [opt.x, opt.cost]);
  g.payFaceUp(opt); H.settle();
  check('face up; the Bears died; Serra Angel is 2/2; Bane of the Living is 2/1', !b.faceDown && gb.zone !== 'battlefield' && og.chars(sa).power === 2 && g.chars(b).toughness === 1, [b.def.name, gb.zone, og.chars(sa), g.chars(b), H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Arboria: "Creatures can\'t attack a player unless that player cast a spell or put a nontoken permanent onto the battlefield during their last turn."');
row('Arboria', () => {
  const H = mk({ me: ['Arboria', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Arboria'); const gb = H.put('op:Grizzly Bears'); gb.sick = false;
  H.turn('me', {});
  check('a quiet turn (no spell, no nontoken permanent)', g.lastTurnQuiet === true, g.lastTurnQuiet);
  const l0 = g.you.life;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']] });
  check('the Bears can\'t attack the quiet player', g.you.life === l0 && !og.mayAttackAt(gb, og.opps.find(p => p.game === g)), [l0, g.you.life]);
  H.turn('me', { main1: () => { H.cast('me:Hill Giant', { keepTurn: true }); } });
  check('a turn with a spell cast: not quiet', g.lastTurnQuiet === false, g.lastTurnQuiet);
  gb.tapped = false;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']] });
  check('now the Bears can attack', g.you.life < l0, [l0, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Reweave: "Target permanent\'s controller sacrifices it. If the player does, they reveal cards ... until they reveal a permanent card that shares a card type with the sacrificed permanent, put that card onto the battlefield, then shuffle."');
row('Reweave', () => {
  const H = mk({ me: ['Reweave'], op: ['Serra Angel', 'Lightning Bolt', 'Forest', 'Hill Giant', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const sa = H.put('op:Serra Angel');
  for (let i = 0; i < 4; i++) H.put('me:Island');
  const L = og.you.library, pick = n => L.find(o => o.def.name === n);
  const bolt = pick('Lightning Bolt'), fo = pick('Forest'), hg = pick('Hill Giant'), sh = L.find(o => o.def.name === 'Lightning Bolt' && o !== bolt);
  for (const o of [bolt, fo, hg, sh]) L.splice(L.indexOf(o), 1);
  L.unshift(bolt, fo, hg, sh);
  H.cast('me:Reweave', { aim: sa });
  check('the Angel was sacrificed', sa.zone === 'graveyard', sa.zone);
  check('the first creature card revealed (Hill Giant) is on its owner\'s battlefield', hg.zone === 'battlefield' && og.bf.includes(hg), [hg.zone, H.log(/./, 6)]);
  check('the Bolt and the Forest went back into the library', bolt.zone === 'library' && fo.zone === 'library', [bolt.zone, fo.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Reweave (your own permanent)', () => {
  const H = mk({ me: ['Reweave', 'Lightning Bolt', 'Forest', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const isl = []; for (let i = 0; i < 6; i++) isl.push(H.put('me:Island'));
  const L = g.you.library, pick = n => L.find(o => o.def.name === n);
  const bolt = pick('Lightning Bolt'), hg = pick('Hill Giant'), fo = pick('Forest');
  for (const o of [bolt, hg, fo]) L.splice(L.indexOf(o), 1);
  L.unshift(bolt, hg, fo);
  H.cast('me:Reweave', { aim: isl[0] });
  check('the Island was sacrificed; the Forest (a land) came in', isl[0].zone === 'graveyard' && fo.zone === 'battlefield' && hg.zone === 'library', [isl[0].zone, fo.zone, hg.zone, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Meandering Towershell: "Whenever this creature attacks, exile it. Return it to the battlefield under your control tapped and attacking at the beginning of the declare attackers step on your next turn."');
row('Meandering Towershell', () => {
  const H = mk({ me: ['Meandering Towershell', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const t = H.put('me:Meandering Towershell'); t.sick = false;
  const l0 = og.you.life;
  H.turn('me', { attack: [['me:Meandering Towershell', 'op']] });
  check('it attacked and was exiled (no damage this turn)', t.zone === 'exile' && og.you.life === l0, [t.zone, og.you.life, H.log(/Towershell|exile/, 6)]);
  H.turn('op', {});
  check('still in exile on the other player\'s turn', t.zone === 'exile', t.zone);
  const gb = H.put('me:Grizzly Bears'); gb.sick = false;
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  check('back on the battlefield tapped, and it dealt its combat damage (5 + the Bears\' 2)', t.zone === 'battlefield' && t.tapped && og.you.life === l0 - 7, [t.zone, t.tapped, l0 - og.you.life, H.log(/Towershell|attack/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Torrent Elemental: "Whenever this creature attacks, tap all creatures defending player controls. / {3}{B/G}{B/G}: Put this card from exile onto the battlefield tapped. Activate only as a sorcery."');
row('Torrent Elemental', () => {
  const H = mk({ me: ['Torrent Elemental'], op: ['Grizzly Bears', 'Serra Angel'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const t = H.put('me:Torrent Elemental'); t.sick = false;
  const gb = H.put('op:Grizzly Bears'), sa = H.put('op:Serra Angel'), hg = H.put('op2:Hill Giant');
  H.turn('me', { attack: [['me:Torrent Elemental', 'op']] });
  check('the defending player\'s creatures were tapped (not the other opponent\'s)', gb.tapped && sa.tapped && !hg.tapped, [gb.tapped, sa.tapped, hg.tapped, H.log(/Torrent|tap/, 6)]);
  g.move(t, 'exile');
  for (let i = 0; i < 5; i++) H.put('me:Swamp');
  H.turn('me', { main1: () => { const rec = t.def.exileAbilities[0], info = g.graveyardActivatable(t, rec); check('it can be activated from exile', !!info); if (info) g.activateFromGraveyard(t, rec, info); } });
  check('activated from exile: on the battlefield, tapped', t.zone === 'battlefield' && t.tapped, [t.zone, t.tapped, H.log(/Torrent|exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
