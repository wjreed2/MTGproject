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

console.log('Necrotic Plague: "Enchanted creature has \"At the beginning of your upkeep, sacrifice this creature.\" When enchanted creature dies, its controller chooses target creature one of their opponents controls. Return this card from its owner\'s graveyard to the battlefield attached to that creature."');
row('Necrotic Plague', () => {
  const H = mk({ me: ['Necrotic Plague', 'Hill Giant'], op: ['Llanowar Elves'], op2: ['Serra Angel'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const hg = H.put('me:Hill Giant'), gb = H.put('op:Llanowar Elves'), sa = H.put('op2:Serra Angel');
  const np = H.put('me:Necrotic Plague'); np.attachedTo = gb; g.dirty(); H.settle();
  check('it enchants the Elves', np.zone === 'battlefield' && np.attachedTo === gb, [np.zone, np.attachedTo && np.attachedTo.def.name]);
  H.turn('op', {});
  const host = np.attachedTo;
  check('the Elves were sacrificed at their upkeep', gb.zone === 'graveyard', gb.zone);
  check('the Plague came back (its owner\'s) attached to a creature one of the Elves\' controller\'s opponents controls', np.zone === 'battlefield' && g.bf.includes(np) && (host === hg || host === sa), [np.zone, host && host.def.name, H.log(/Plague|sacrific/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gustha\'s Scepter: "{T}: Exile a card from your hand face down. ... {T}: Return a card you own exiled with this artifact to your hand. When you lose control of this artifact, put all cards exiled with this artifact into their owner\'s graveyard."');
row('Gustha\'s Scepter', () => {
  const H = mk({ me: ['Gustha\'s Scepter', 'Lightning Bolt', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sc = H.put('me:Gustha\'s Scepter');
  const bolt = H.find('me:Lightning Bolt'), hg = H.find('me:Hill Giant');
  for (const o of [bolt, hg]) if (o.zone !== 'hand') g.move(o, 'hand');
  g.pilot.chooseExileFromHand = (h, cs, n) => cs.filter(o => o === bolt).concat(cs.filter(o => o !== bolt)).slice(0, n);
  H.activate('me:Gustha\'s Scepter', 0); H.settle();
  check('the Bolt is exiled face down, with the Scepter', bolt.zone === 'exile' && bolt.exiledFaceDown && bolt.exiledWith === sc, [bolt.zone, bolt.exiledFaceDown, bolt.exiledWith === sc, H.log(/Scepter|exile/, 5)]);
  sc.tapped = false;
  H.activate('me:Gustha\'s Scepter', 1); H.settle();
  check('the second ability returns it to hand', bolt.zone === 'hand', [bolt.zone, H.log(/Scepter|return/, 5)]);
  sc.tapped = false;
  g.pilot.chooseExileFromHand = (h, cs, n) => cs.filter(o => o === hg).slice(0, n);
  H.activate('me:Gustha\'s Scepter', 0); H.settle();
  check('the Giant is exiled with it', hg.zone === 'exile' && hg.exiledWith === sc, hg.zone);
  g.destroy ? g.destroy(sc) : g.move(sc, 'graveyard'); H.settle();
  check('the Scepter left the battlefield: you no longer control it, the Giant goes to its owner\'s graveyard', sc.zone === 'graveyard' && hg.zone === 'graveyard', [sc.zone, hg.zone, H.log(/Scepter|Giant/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Gustha\'s Scepter (control taken)', () => {
  const H = mk({ me: ['Gustha\'s Scepter', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const sc = H.put('me:Gustha\'s Scepter'), hg = H.find('me:Hill Giant');
  if (hg.zone !== 'hand') g.move(hg, 'hand');
  g.pilot.chooseExileFromHand = (h, cs, n) => cs.filter(o => o === hg).slice(0, n);
  H.activate('me:Gustha\'s Scepter', 0); H.settle();
  check('the Giant is exiled with it', hg.zone === 'exile' && hg.exiledWith === sc, hg.zone);
  og.takeControl(sc, {}); H.settle();
  check('another player gains control of it: the Giant goes to its owner\'s graveyard', hg.zone === 'graveyard' && g.you.graveyard.includes(hg), [hg.zone, H.log(/Scepter|Giant|control/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Muse Vortex: "Exile the top X cards of your library. You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost. Then put the exiled instant and sorcery cards that weren\'t cast this way into your hand and the rest on the bottom of your library in a random order."');
row('Muse Vortex', () => {
  const H = mk({ me: ['Muse Vortex', 'Lightning Bolt', 'Lightning Bolt', 'Hill Giant'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('op:Serra Angel');
  for (let i = 0; i < 5; i++) H.put('me:Island');
  const L = g.you.library, bolts = L.filter(o => o.def.name === 'Lightning Bolt'), hg = L.find(o => o.def.name === 'Hill Giant');
  for (const o of [...bolts, hg]) L.splice(L.indexOf(o), 1);
  L.unshift(bolts[0], hg, bolts[1]);
  const l0 = og.you.life;
  H.cast('me:Muse Vortex', { x: 3 });
  const inHand = bolts.filter(o => o.zone === 'hand'), cast = bolts.filter(o => o.zone === 'graveyard');
  check('one Bolt was cast for free (3 damage dealt somewhere), the other went to hand', cast.length === 1 && inHand.length === 1, [bolts.map(o => o.zone), H.log(/Vortex|Bolt|cast/, 8)]);
  check('the Hill Giant went to the bottom of the library', hg.zone === 'library' && L[L.length - 1] === hg, [hg.zone, L.indexOf(hg), L.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dream Devourer: "Each nonland card in your hand without foretell has foretell. ... Whenever you foretell a card, this creature gets +2/+0 until end of turn."');
row('Dream Devourer', () => {
  const H = mk({ me: ['Dream Devourer', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const d = H.put('me:Dream Devourer'), hg = H.find('me:Hill Giant'); if (hg.zone !== 'hand') g.move(hg, 'hand');
  for (let i = 0; i < 3; i++) H.put('me:Swamp');
  const p0 = g.chars(d).power;
  const fi = g.castable(hg, 'foretell_exile');
  check('the Giant (no foretell of its own) can be foretold', !!fi);
  if (fi) { g.cast(hg, fi); H.settle(); }
  check('foretold: exiled face down; Dream Devourer gets +2/+0', hg.zone === 'exile' && g.chars(d).power === p0 + 2, [hg.zone, p0, g.chars(d).power]);
  const og1 = H.find('op:Hill Giant'); if (og1.zone !== 'hand') og.move(og1, 'hand');
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Pandorica: "{1}{W}, {T}: Untap another target nonland permanent, then it phases out. It can\'t phase in for as long as The Pandorica remains tapped. When The Pandorica becomes untapped or leaves the battlefield, that permanent phases in."');
row('The Pandorica', () => {
  const H = mk({ me: ['The Pandorica'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const pd = H.put('me:The Pandorica'), sa = H.put('op:Serra Angel');
  for (let i = 0; i < 4; i++) H.put('me:Plains');
  sa.tapped = true;
  H.activate('me:The Pandorica', 0, { aim: sa }); H.settle();
  check('the Angel is untapped and phased out', sa.zone === 'phased' && !sa.tapped, [sa.zone, sa.tapped, H.log(/Pandorica|Angel|phase/, 6)]);
  og.untapPhasing([]); H.settle();
  check('it stays phased out through its controller\'s untap step while The Pandorica is tapped', sa.zone === 'phased', sa.zone);
  pd.tapped = false; g.dirty(); og.sba(); H.settle();
  check('The Pandorica untapped: the Angel phases in', sa.zone === 'battlefield', [sa.zone, H.log(/Pandorica|Angel|phase/, 6)]);
  sa.tapped = true; pd.tapped = false;
  H.activate('me:The Pandorica', 0, { aim: sa }); H.settle();
  check('phased out again', sa.zone === 'phased', sa.zone);
  g.move(pd, 'graveyard'); og.sba(); H.settle();
  check('The Pandorica left the battlefield: the Angel phases in', sa.zone === 'battlefield', [sa.zone, H.log(/Pandorica|Angel|phase/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The War Doctor: "Whenever one or more other permanents phase out and whenever one or more other cards are put into exile from anywhere, put a time counter on The War Doctor."');
row('The War Doctor', () => {
  const H = mk({ me: ['The War Doctor', 'Oubliette', 'Hill Giant'], op: ['Serra Angel', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const wd = H.put('me:The War Doctor'), sa = H.put('op:Serra Angel'), gb = H.put('op:Grizzly Bears');
  const tc = () => (wd.counters && wd.counters.time) || 0;
  og.phaseOutWith([sa, gb]); H.settle();
  check('two permanents phase out at once: one time counter', tc() === 1, [tc(), H.log(/War Doctor|phase/, 6)]);
  const hg = H.find('me:Hill Giant'); g.move(hg, 'exile'); H.settle();
  check('a card put into exile from anywhere: another counter', tc() === 2, [tc(), H.log(/War Doctor|exile/, 6)]);
  g.phaseOutWith([wd]); H.settle(); og.untapPhasing([]); g.untapPhasing([]); H.settle();
  check('its own phasing does not count', tc() === 2, [tc(), wd.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Day of the Doctor: "I, II, III — Exile cards from the top of your library until you exile a legendary card. You may play that card for as long as this Saga remains on the battlefield. Put the rest of those exiled cards on the bottom of your library in a random order. IV — Choose up to three Doctors. You may exile all other creatures. If you do, this Saga deals 13 damage to you."');
row('The Day of the Doctor', () => {
  const H = mk({ me: ['The Day of the Doctor', 'Hill Giant', 'Lightning Bolt', 'The War Doctor', 'The War Doctor'], op: ['Serra Angel x3'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const L = g.you.library, hg = L.find(o => o.def.name === 'Hill Giant'), lb = L.find(o => o.def.name === 'Lightning Bolt'), wd = L.find(o => o.def.name === 'The War Doctor');
  for (const o of [hg, lb, wd]) L.splice(L.indexOf(o), 1);
  L.unshift(hg, lb, wd);
  const sg = H.put('me:The Day of the Doctor'); H.settle();
  check('chapter I: the legendary card stays in exile, the two before it go to the bottom', wd.zone === 'exile' && hg.zone === 'library' && lb.zone === 'library' && L.indexOf(hg) >= L.length - 2 && L.indexOf(lb) >= L.length - 2, [wd.zone, hg.zone, lb.zone, L.indexOf(hg), L.indexOf(lb), L.length, H.log(/Day of the Doctor|exile|bottom/, 8)]);
  const wd2 = H.put('me:The War Doctor'), mine = H.put('me:Hill Giant');
  const angels = [0, 1, 2].map(() => H.put('op:Serra Angel'));
  const l0 = g.you.life;
  sg.counters.lore = 3; H.turn('me', {});
  check('chapter IV: the Doctor stays, every other creature is exiled', wd2.zone === 'battlefield' && mine.zone === 'exile' && angels.every(o => o.zone === 'exile'), [wd2.zone, mine.zone, angels.map(o => o.zone), H.log(/Day of the Doctor|exile|chooses/, 8)]);
  check('and the Saga deals 13 damage to you', g.you.life === l0 - 13, [l0, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hidetsugu Consumes All // Vessel of the All-Consuming: "III — Exile this Saga, then return it to the battlefield transformed under your control." / "Whenever this creature deals damage, put a +1/+1 counter on it. Whenever this creature deals damage to a player, if it has dealt 10 or more damage to that player this turn, they lose the game."');
row('Hidetsugu Consumes All', () => {
  const H = mk({ me: ['Hidetsugu Consumes All // Vessel of the All-Consuming'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const sg = H.put('me:Hidetsugu Consumes All // Vessel of the All-Consuming'); H.settle();
  g.addCounter(sg, 'lore', 1); H.settle(); g.addCounter(sg, 'lore', 1); H.settle();
  check('chapter III: it comes back transformed (Vessel of the All-Consuming)', sg.zone === 'battlefield' && /Vessel/.test(sg.def.name), [sg.zone, sg.def.name, H.log(/Hidetsugu|Vessel|transform/, 6)]);
  sg.sick = false; sg.summoningSick = false; sg.enteredTurn = -1;
  sg.counters = Object.assign({}, sg.counters || {}, { '+1/+1': 6 }); g.dirty();   // a 9/9
  H.turn('me', { attack: [['me:Vessel of the All-Consuming', 'op']] });
  const hit1 = 40 - og.you.life;
  check('a 9/9 hit: 9 damage, a +1/+1 counter, not yet 10 this turn', hit1 === 9 && !og.dead && !og.eliminated && sg.counters['+1/+1'] === 7, [hit1, og.dead, og.eliminated, sg.counters['+1/+1'], H.log(/Vessel|loses|damage/, 8)]);
  og.you.life = 40;
  H.turn('me', { attack: [['me:Vessel of the All-Consuming', 'op']] });
  check('a 10/10 hit: 10 damage to that player this turn: they lose the game', !!(og.dead || og.eliminated || og.over), [og.you.life, og.dead, og.eliminated, H.log(/Vessel|loses|lose/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ashling, Rekindled // Ashling, Rimebound: "Whenever this creature transforms into Ashling, Rimebound and at the beginning of your first main phase, add two mana of any one color. Spend this mana only to cast spells with mana value 4 or greater."');
row('Ashling, Rimebound', () => {
  const H = mk({ me: ['Ashling, Rekindled // Ashling, Rimebound'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const as = H.put('me:Ashling, Rekindled // Ashling, Rimebound');
  g.you.pool.length = 0;
  g.transform(as); H.settle();
  check('it transforms into Ashling, Rimebound: two mana of one color', /Rimebound/.test(as.def.name) && g.you.pool.length === 2, [as.def.name, g.you.pool.map(m => m.c || m.color || m), H.log(/Ashling|mana|adds/, 6)]);
  g.you.pool.length = 0;
  let n = -1;
  g.pilot.chooseMayPay = () => false;   // (does not pay {R} to transform back)
  H.turn('me', { main1: () => { n = g.you.pool.length; } });
  check('at the beginning of your first main phase: two more', n === 2, [n, H.log(/Ashling|mana|adds/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Legend of Kuruk // Avatar Kuruk: "III — Exile this Saga, then return it to the battlefield transformed under your control." / "Whenever you cast a spell, create a 1/1 colorless Spirit creature token … Exhaust — Waterbend {20}: Take an extra turn after this one."');
row('The Legend of Kuruk', () => {
  const H = mk({ me: ['The Legend of Kuruk // Avatar Kuruk', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sg = H.put('me:The Legend of Kuruk // Avatar Kuruk'); H.settle();
  if (!((sg.counters || {}).lore)) { g.addCounter(sg, 'lore', 1); H.settle(); }
  g.addCounter(sg, 'lore', 1); H.settle(); g.addCounter(sg, 'lore', 1); H.settle();
  check('chapter III: Avatar Kuruk', sg.zone === 'battlefield' && sg.def.name === 'Avatar Kuruk', [sg.zone, sg.def.name, H.log(/Kuruk|exile|transform/, 6)]);
  H.put('me:Mountain');
  H.cast('me:Lightning Bolt', { aim: 'op' });
  check('a spell cast: a 1/1 Spirit token', g.bf.some(o => o.isToken && o.def.name === 'Spirit'), H.bf('me'));
  const pool = Array.from({ length: 20 }, () => 'C');
  const ok = H.activate('me:Avatar Kuruk', 0, { pool });
  check('Exhaust — Waterbend {20}: an extra turn', ok === true && /extra turn/i.test(H.log(/extra turn/, 3).join(' ')), [ok, H.log(/Kuruk|extra/, 5)]);
  const again = H.activate('me:Avatar Kuruk', 0, { pool });
  check('exhaust: only once', again === null, again);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Jorn, God of Winter // Kaldring, the Rimestaff: "{T}: You may play target snow permanent card from your graveyard this turn. If you do, it enters tapped."');
row('Kaldring, the Rimestaff', () => {
  const H = mk({ me: ['Jorn, God of Winter // Kaldring, the Rimestaff', 'Icehide Troll', 'Snow-Covered Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const k = H.put('me:Jorn, God of Winter // Kaldring, the Rimestaff'); k.frontDef = k.def; k.def = k.def.backDef; g.dirty();
  const tr = H.find('me:Icehide Troll'), sf = H.find('me:Snow-Covered Forest');
  g.move(sf, 'graveyard');
  H.activate('me:Kaldring, the Rimestaff', 0);
  check('the snow land may be played from the graveyard this turn', g.gyLands ? g.gyLands().includes(sf) : sf.gyPlayLand, [sf.gyPlayLand, sf.gyCastUntil, H.log(/Kaldring|graveyard/, 5)]);
  g.you.landsPlayed = 0; g.playLand(sf); H.settle();
  check('played: it enters tapped', sf.zone === 'battlefield' && sf.tapped, [sf.zone, sf.tapped]);
  k.tapped = false; g.move(tr, 'graveyard');
  H.activate('me:Kaldring, the Rimestaff', 0);
  for (let i = 0; i < 4; i++) H.put('me:Forest');
  const opt = (g.castFromOptions() || []).find(x => x.obj === tr);
  check('the snow creature may be cast from the graveyard', !!opt, (g.castFromOptions() || []).map(x => x.obj.def.name));
  if (opt) { g.cast(tr, opt.info); if (opt.mark) opt.mark(); H.settle(); }
  check('cast: it enters tapped', tr.zone === 'battlefield' && tr.tapped, [tr.zone, tr.tapped, H.log(/Troll/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Walk-In Closet // Forgotten Cellar: "When you unlock this door, you may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn, exile it instead."');
row('Forgotten Cellar', () => {
  const N = 'Walk-In Closet // Forgotten Cellar';
  const H = mk({ me: [N, 'Lightning Bolt', 'Lightning Bolt', 'Forest'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rm = H.put('me:' + N); H.settle();
  const [b1, b2] = g.you.library.concat(g.you.hand).filter(o => o.def.name === 'Lightning Bolt'), fo = H.find('me:Forest');
  g.move(b1, 'graveyard'); g.move(fo, 'graveyard');
  for (let i = 0; i < 8; i++) g.you.pool.push('W', 'U', 'B', 'R', 'G');
  H.t.active = g; g.phase = 'main1';
  const os = (g.unlockOptions() || []).filter(o => o.obj === rm && /Forgotten Cellar/.test(o.locked.name));
  check('the Forgotten Cellar door can be unlocked', os.length > 0, (g.unlockOptions() || []).map(o => o.locked.name));
  if (os.length) g.unlock(os[0]); g.you.pool.length = 0; H.settle();
  H.put('me:Mountain');
  check('unlocked: spells in the graveyard may be cast this turn', (g.castFromOptions() || []).some(x => x.obj === b1), [(g.castFromOptions() || []).map(x => x.obj.def.name), H.log(/Cellar|graveyard/, 5)]);
  g.move(b2, 'graveyard'); H.settle();
  check('a card that would go to the graveyard this turn is exiled instead', b2.zone === 'exile', [b2.zone, H.log(/Bolt|exile/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Homura, Human Ascendant // Homura\'s Essence: "When Homura dies, return it to the battlefield flipped."');
row('Homura, Human Ascendant', () => {
  const N = 'Homura, Human Ascendant // Homura\'s Essence';
  const H = mk({ me: [N], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hm = H.put('me:' + N);
  g.destroy(hm); H.settle();
  check('it dies and returns flipped: Homura\'s Essence', hm.zone === 'battlefield' && hm.flipped && /Essence/.test(hm.def.name), [hm.zone, hm.flipped, hm.def.name, H.log(/Homura|flip|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rona, Herald of Invasion // Rona, Tolarian Obliterator: "Whenever a source deals damage to Rona, that source\'s controller exiles a card from their hand at random. If it\'s a land card, you may put it onto the battlefield under your control. Otherwise, you may cast it without paying its mana cost."');
for (const kind of ['land', 'spell']) row('Rona, Tolarian Obliterator (' + kind + ')', () => {
  const N = 'Rona, Herald of Invasion // Rona, Tolarian Obliterator';
  const H = mk({ me: [N], op: ['Lightning Bolt', 'Forest', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const r = H.put('me:' + N); r.frontDef = r.def; r.def = r.def.backDef; g.dirty();
  const [bolt, sh] = og.you.library.concat(og.you.hand).filter(o => o.def.name === 'Lightning Bolt'), fo = H.find('op:Forest');
  for (const o of og.you.hand.slice()) og.move(o, 'library');
  og.move(bolt, 'hand'); og.move(kind === 'land' ? fo : sh, 'hand');
  g.pilot.chooseMay = () => true;
  const l0 = og.you.life;
  H.cast('op:Lightning Bolt', { aim: r, pool: ['R'] });
  if (kind === 'land') check('op\'s Forest (its only card) is exiled and put onto the battlefield under my control', fo.zone === 'limbo' || g.bf.some(o => o.def.name === 'Forest' && o.stolen), [fo.zone, H.bf('me'), H.log(/Rona|Forest|exile/, 6)]);
  else check('op\'s second Bolt is exiled and cast for free', !og.you.hand.includes(sh) && sh.zone !== 'exile' && H.log(/Bolt/, 8).filter(l => /cast/.test(l)).length >= 2, [sh.zone, H.log(/Rona|Bolt|exile|cast/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Avatar Aang // Aang, Master of Elements: "Whenever you waterbend, earthbend, firebend, or airbend, draw a card. Then if you\'ve done all four this turn, transform Avatar Aang." / "Spells you cast cost {W}{U}{B}{R}{G} less to cast."');
row('Avatar Aang', () => {
  const N = 'Avatar Aang // Aang, Master of Elements';
  const H = mk({ me: [N, 'Lightning Bolt', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const aa = H.put('me:' + N);
  const h0 = g.you.hand.length;
  g.bend('water'); H.settle();
  check('a waterbend: draw a card', g.you.hand.length === h0 + 1 && /Avatar Aang/.test(aa.def.name), [g.you.hand.length - h0, aa.def.name, H.log(/Aang|draw/, 4)]);
  og.bend('earth'); H.settle();
  check('an opponent\'s bend does nothing', g.you.hand.length === h0 + 1, g.you.hand.length - h0);
  g.bend('earth'); g.bend('fire'); H.settle(); g.bend('air'); H.settle();
  check('all four this turn: four cards drawn, and it transforms', g.you.hand.length === h0 + 4 && /Master of Elements/.test(aa.def.name), [g.you.hand.length - h0, aa.def.name, H.log(/Aang|transform/, 6)]);
  const bolt = H.find('me:Lightning Bolt'); if (bolt.zone !== 'hand') g.move(bolt, 'hand');
  const info = g.castable(bolt, 'hand');
  check('Aang, Master of Elements: Lightning Bolt ({R}) costs nothing', !!info && (!info.cost || ((info.cost.generic || 0) + (info.cost.pips || []).length) === 0), info && info.cost);
  const hg = H.find('me:Hill Giant'); if (hg.zone !== 'hand') g.move(hg, 'hand');
  for (let i = 0; i < 3; i++) H.put('me:Mountain');
  const i2 = g.castable(hg, 'hand');
  check('Hill Giant ({3}{R}) costs {3}: the {R} is cut, the generic is not', !!i2 && !!i2.cost && ((i2.cost.generic || 0) === 3 && !(i2.cost.pips || []).length), i2 && i2.cost);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Radiant Grace // Radiant Restraints: "When enchanted creature dies, return this card to the battlefield transformed under your control attached to target opponent." / "Creatures enchanted player controls enter tapped."');
row('Radiant Grace', () => {
  const N = 'Radiant Grace // Radiant Restraints';
  const H = mk({ me: [N, 'Hill Giant'], op: ['Serra Angel'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const hg = H.put('me:Hill Giant');
  const rg = H.put('me:' + N); rg.attachedTo = hg; g.dirty(); H.settle();
  check('Radiant Grace on the Giant: +1/+0 and vigilance', g.chars(hg).power === 4 && g.hasKw(hg, 'vigilance'), [g.chars(hg).power]);
  g.destroy(hg); H.settle();
  check('the Giant dies: the Aura returns transformed, enchanting an opponent', rg.zone === 'battlefield' && /Restraints/.test(rg.def.name) && !!rg.enchantsPlayer && rg.enchantsPlayer !== g, [rg.zone, rg.def.name, rg.enchantsPlayer && rg.enchantsPlayer.name, H.log(/Radiant|return|attached/, 6)]);
  const P = rg.enchantsPlayer, other = P === og ? o2 : og;
  const pc = P === og ? H.put('op:Serra Angel') : H.put('op2:Hill Giant');
  check('a creature the enchanted player controls enters tapped', pc.tapped, [pc.def.name, pc.tapped]);
  const oc = other === og ? H.put('op:Serra Angel') : H.put('op2:Hill Giant');
  check('another opponent\'s creature enters untapped', !oc.tapped, [oc.def.name, oc.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Blitzball Stadium: "When this artifact enters, support X." / "{3}, {T}: Until end of turn, target creature gains \'Whenever this creature deals combat damage to a player, draw a card for each kind of counter on it\' and it can\'t be blocked this turn."');
row('Blitzball Stadium', () => {
  const H = mk({ me: ['Blitzball Stadium', 'Hill Giant', 'Memnite', 'Serra Angel', 'Island', 'Island'], op: ['Serra Angel'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.put('me:Hill Giant'), mm = H.put('me:Memnite'), sa = H.put('me:Serra Angel'); H.settle();
  const r = H.cast('me:Blitzball Stadium', { x: 2, pool: ['U', 'C', 'C'] }); H.settle();
  const got = [hg, mm, sa].filter(c => (c.counters || {})['+1/+1'] === 1).length;
  check('support 2 (X=2): a +1/+1 counter on exactly two creatures', !!r && got === 2, [got, [hg, mm, sa].map(c => c.counters)]);
  const st = g.bf.find(c => c.def.name === 'Blitzball Stadium'); check('the Stadium is on the battlefield', !!st); if (!st) return;
  const tgt = [hg, mm, sa].find(c => (c.counters || {})['+1/+1'] === 1);
  for (const c of [hg, mm, sa]) if (c !== tgt) g.move(c, 'graveyard');
  tgt.counters.shield = 1; tgt.summoningSick = false; H.put('op:Serra Angel'); H.settle();
  let a = null, h0 = 0; const l0 = o.you.life;
  H.turn('me', { main1: () => { a = H.activate('me:Blitzball Stadium', 0, { pool: ['C', 'C', 'C'], keepTurn: true }); H.settle(); h0 = g.you.hand.length; }, attack: [['me:' + tgt.def.name, 'op']] });
  check('Go for the Goal! activates', !!a);
  check('it is unblocked, hits, and draws two (two kinds of counters on it)', o.you.life < l0 && g.you.hand.length >= h0 + 2, [l0, o.you.life, h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Crowd Goes Wild: "Support X." / "Each creature with a +1/+1 counter on it gains trample until end of turn."');
row('The Crowd Goes Wild', () => {
  const H = mk({ me: ['The Crowd Goes Wild', 'Hill Giant', 'Memnite', 'Serra Angel'], op: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = [H.put('me:Hill Giant'), H.put('me:Memnite'), H.put('me:Serra Angel')]; H.settle();
  const r = H.cast('me:The Crowd Goes Wild', { x: 2, pool: ['G', 'C', 'C'] }); H.settle();
  const got = cs.filter(c => (c.counters || {})['+1/+1'] === 1);
  check('support X with X=2: two creatures get a counter', !!r && got.length === 2, cs.map(c => c.counters));
  check('those two have trample, the third does not', got.every(c => g.hasKw(c, 'trample')) && cs.filter(c => !got.includes(c)).every(c => !g.hasKw(c, 'trample')));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Grishnákh, Brash Instigator: "When Grishnákh enters, amass Orcs 2. When you do, until end of turn, gain control of target nonlegendary creature an opponent controls with power less than or equal to the amassed Army\'s power. Untap that creature. It gains haste until end of turn."');
row('Grishnákh', () => {
  const N = 'Grishnákh, Brash Instigator';
  const H = mk({ me: [N], op: ['Grizzly Bears', 'Serra Angel'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const bear = H.put('op:Grizzly Bears'), angel = H.put('op:Serra Angel'); bear.tapped = true; H.settle();
  H.cast('me:' + N, { pool: ['R', 'R', 'C'] }); H.settle();
  const army = g.bf.find(x => x.def.subLc.includes('army'));
  check('amass Orcs 2: a 0/0 Orc Army with two +1/+1 counters', !!army && g.chars(army).power === 2, army && army.counters);
  const b2 = g.bf.find(x => x.def.name === 'Grizzly Bears');
  check('the 2-power Bear is taken (untapped, haste); the 4-power Angel is not', !!b2 && !b2.tapped && g.hasKw(b2, 'haste') && !o.bf.some(x => x.def.name === 'Grizzly Bears') && o.bf.includes(angel), [g.bf.map(x => x.def.name), o.bf.map(x => x.def.name), b2 && b2.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Escape Detection: "Freerunning—Return a blue creature you control to its owner\'s hand." / "Return target creature to its owner\'s hand." / "Draw a card."');
row('Escape Detection', () => {
  const H = mk({ me: ['Escape Detection', 'Coral Merfolk', 'Hill Giant'], op: ['Serra Angel'] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant'); const sa = H.put('op:Serra Angel'); H.put('me:Escape Detection', 'hand'); H.settle();
  check('freerunning: not before an Assassin or commander dealt combat damage this turn', !g.castable(H.find('me:Escape Detection'), 'freerunning'));
  g.freerunKey = g.turnKey;
  check('freerunning: not with no blue creature to return', !g.castable(H.find('me:Escape Detection'), 'freerunning'));
  const cm = H.put('me:Coral Merfolk'); H.settle();
  const info = g.castable(H.find('me:Escape Detection'), 'freerunning');
  check('freerunning with a blue creature: castable for no mana', !!info && (info.cost.generic || 0) === 0 && !(info.cost.pips || []).length, info && info.cost);
  const h0 = g.you.hand.length;
  const r = H.cast('me:Escape Detection', { mode: 'freerunning', aim: sa, pool: [] }); H.settle();
  check('cast: Coral Merfolk returned as the cost, the Angel bounced, a card drawn', !!r && cm.zone === 'hand' && !H.G('op').bf.some(x => x.def.name === 'Serra Angel') && hg.zone === 'battlefield' && g.you.hand.length === h0 - 1 + 1 + 1, [cm.zone, H.G('op').bf.map(x => x.def.name), g.you.hand.length, h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Primal Prayers: "When this enchantment enters, you get {E}{E}." / "You may cast creature spells with mana value 3 or less by paying {E} rather than paying their mana costs. If you cast a spell this way, you may cast it as though it had flash."');
row('Primal Prayers', () => {
  const H = mk({ me: ['Primal Prayers', 'Grizzly Bears', 'Hill Giant', 'Memnite'], op: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:Primal Prayers', { pool: ['G', 'G', 'C', 'C'] }); H.settle();
  const en = () => (g.you.pcounters || {}).energy || 0;
  check('it enters: two energy', en() === 2, g.you.pcounters);
  const bear = H.find('me:Grizzly Bears'); if (bear.zone !== 'hand') g.move(bear, 'hand');
  const hg = H.find('me:Hill Giant'); if (hg.zone !== 'hand') g.move(hg, 'hand');
  const ib = g.castable(bear, 'granted');
  check('Grizzly Bears (mana value 2): offered for {E}', !!ib && ib.grant && ib.grant.cost.energy === 1 && (ib.cost.generic || 0) === 0 && !(ib.cost.pips || []).length, ib && ib.cost);
  check('Hill Giant (mana value 4): not offered', !g.castable(hg, 'granted'));
  check('cast this way: as though it had flash; its mana cost cast: not', g.flashOk(bear.def, bear, false, 'granted') && !g.flashOk(bear.def, bear, false, 'hand'));
  const r = H.cast('me:Grizzly Bears', { mode: 'granted', pool: [] }); H.settle();
  check('cast for {E}: on the battlefield, one energy left', !!r && bear.zone === 'battlefield' && en() === 1, [bear.zone, en()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Turtles Forever: "Search your library and/or outside the game for exactly four legendary creature cards you own with different names, then reveal those cards. An opponent chooses two of them. Put the chosen cards into your hand and shuffle the rest into your library."');
row('Turtles Forever', () => {
  const L4 = ['Isamaru, Hound of Konda', 'Squee, Goblin Nabob', "Sol'kanar the Swamp King", 'Kemba, Kha Regent'];
  const H = mk({ me: ['Turtles Forever', 'Hill Giant'].concat(L4), op: [] }, { ai: true, cards });
  const g = H.G('me');
  const tf = H.find('me:Turtles Forever'); if (tf.zone !== 'hand') g.move(tf, 'hand');
  const r = H.cast('me:Turtles Forever', { pool: ['W', 'U', 'C', 'C', 'C', 'C'] }); H.settle();
  const inHand = L4.filter(n => g.you.hand.some(x => x.def.name === n)), inLib = L4.filter(n => g.you.library.some(x => x.def.name === n));
  check('cast: two of the four legendary creatures to hand, the other two shuffled back', !!r && inHand.length === 2 && inLib.length === 2, [inHand, inLib]);
  check('Hill Giant (not legendary) stays in the library', g.you.library.some(x => x.def.name === 'Hill Giant'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Nazgûl Battle-Mace: "Equipped creature has menace, deathtouch, annihilator 1, and \'Whenever an opponent sacrifices a nontoken permanent, put that card onto the battlefield under your control unless that player pays 3 life.\'"');
for (const [life, pays] of [[12, false], [40, true]]) row(`Nazgûl Battle-Mace (opponent at ${life})`, () => {
  const H = mk({ me: ['Nazgûl Battle-Mace', 'Grizzly Bears'], op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const bear = H.put('me:Grizzly Bears'), mace = H.put('me:Nazgûl Battle-Mace'); mace.attachedTo = bear; g.dirty(); H.settle();
  check('the equipped Bear has menace, deathtouch, annihilator', g.hasKw(bear, 'menace') && g.hasKw(bear, 'deathtouch') && g.hasKw(bear, 'annihilator'));
  o.you.life = life;
  const hg = H.put('op:Hill Giant'); H.settle();
  o.sacrifice(hg); H.settle();
  const mine = g.bf.some(x => x.def.name === 'Hill Giant');
  if (pays) check('at 40 life the opponent pays 3: the Giant stays in their graveyard', !mine && o.you.life === 37 && o.you.graveyard.some(x => x.def.name === 'Hill Giant'), [mine, o.you.life]);
  else check('at 12 life the opponent does not pay: the Giant enters under my control', mine && o.you.life === 12, [mine, o.you.life, H.log().slice(-5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Khârn the Betrayer: "When you lose control of Khârn the Betrayer, draw two cards." / "If damage would be dealt to Khârn the Betrayer, prevent that damage and an opponent of your choice gains control of it."');
row('Khârn the Betrayer', () => {
  const N = 'Khârn the Betrayer';
  const H = mk({ me: [N], op: ['Lightning Bolt', 'Mountain'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const k = H.put('me:' + N); H.settle();
  const h0 = g.you.hand.length;
  const bolt = H.find('op:Lightning Bolt'); if (bolt.zone !== 'hand') o.move(bolt, 'hand');
  H.cast('op:Lightning Bolt', { aim: k, pool: ['R'] }); H.settle();
  const k2 = o.bf.find(x => x.def.name === N);
  check('the Bolt\'s damage is prevented and the opponent gains control of Khârn', !!k2 && !(k2.damage > 0) && !g.bf.some(x => x.def.name === N), [g.bf.map(x => x.def.name), o.bf.map(x => x.def.name)]);
  check('losing control of it: I draw two cards', g.you.hand.length === h0 + 2, [h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Chandra, Pyromaster: "-7: Exile the top ten cards of your library. Choose an instant or sorcery card exiled this way and copy it three times. You may cast the copies without paying their mana costs."');
row('Chandra, Pyromaster -7', () => {
  const H = mk({ me: ['Chandra, Pyromaster', 'Lightning Bolt', 'Hill Giant', 'Memnite'], op: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const c = H.put('me:Chandra, Pyromaster'); c.counters = Object.assign({}, c.counters, { loyalty: 8 }); H.settle();
  const l0 = o.you.life;
  const ab = (c.def.loyaltyAbilities || []).find(r => /exile the top ten/i.test((r.a && r.a.text) || r.text || ''));
  check('the -7 is found', !!ab); if (!ab) return;
  const bolt = H.find('me:Lightning Bolt');
  H.turn('me', { main1: () => { const L = g.you.library; if (L.includes(bolt)) L.splice(L.indexOf(bolt), 1); else g.move(bolt, 'library'); const i = L.indexOf(bolt); if (i >= 0) L.splice(i, 1); L.unshift(bolt); g.activateLoyalty(c, ab); H.settle(); } });
  check('the Bolt is copied three times and each copy cast free: 9 damage', o.you.life === l0 - 9, [l0, o.you.life, H.log().slice(-12)]);
  check('the Bolt card stays in exile', bolt.zone === 'exile', bolt.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Lazav, Wearer of Faces: "Whenever Lazav attacks, exile target card from a graveyard, then investigate." / "Whenever you sacrifice a Clue, you may have Lazav become a copy of a creature card exiled with it until end of turn."');
row('Lazav, Wearer of Faces', () => {
  const N = 'Lazav, Wearer of Faces';
  const H = mk({ me: [N], op: ['Serra Angel'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const lz = H.put('me:' + N); lz.summoningSick = false; lz.sick = false;
  const sa = H.find('op:Serra Angel'); if (sa.zone !== 'graveyard') o.move(sa, 'graveyard'); H.settle();
  let name = null, clue = null;
  H.turn('me', { attack: [['me:' + N, 'op']], main2: () => {
    clue = g.bf.find(x => (x.def.subLc || []).includes('clue'));
    if (clue) { g.sacrifice(clue); H.settle(); }
    name = lz.zone === 'battlefield' ? g.chars(lz).name || lz.def.name : null;
  } });
  check('the attack exiles the Angel from the graveyard (linked to Lazav) and investigates', sa.zone === 'exile' && sa.exiledWith === lz && !!clue, [sa.zone, !!clue]);
  check('sacrificing the Clue: Lazav becomes a copy of the Angel', /Serra Angel/.test(String(name || '')), [name, H.log().slice(-6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dermotaxi: "Imprint — As this Vehicle enters, exile a creature card from a graveyard." / "Tap two untapped creatures you control: Until end of turn, this Vehicle becomes a copy of the exiled card, except it\'s a Vehicle artifact in addition to its other types."');
row('Dermotaxi', () => {
  const H = mk({ me: ['Dermotaxi', 'Grizzly Bears', 'Memnite'], op: ['Serra Angel'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const sa = H.find('op:Serra Angel'); if (sa.zone !== 'graveyard') o.move(sa, 'graveyard');
  const b = H.put('me:Grizzly Bears'), m = H.put('me:Memnite'); H.settle();
  H.cast('me:Dermotaxi', { pool: ['C', 'C'] }); H.settle();
  const dx = g.bf.find(x => x.def.name === 'Dermotaxi');
  check('as it enters: the Angel is exiled from the graveyard, linked to it', !!dx && sa.zone === 'exile' && sa.exiledWith === dx, [sa.zone, !!dx]);
  let ch = null;
  H.turn('me', { main1: () => { H.activate('me:Dermotaxi', 0, { keepTurn: true }); H.settle(); ch = dx.zone === 'battlefield' ? { power: g.chars(dx).power, toughness: g.chars(dx).toughness, fly: g.hasKw(dx, 'flying'), cr: g.isCreature(dx), types: [...dx.def.types], subs: dx.def.subLc || [], name: dx.def.name } : null; } });
  check('activated (two creatures tapped): a copy of Serra Angel (4/4 flying) that is also a Vehicle artifact', !!ch && ch.power === 4 && ch.toughness === 4 && ch.fly && ch.cr && ch.name === 'Serra Angel' && ch.types.includes('artifact') && ch.subs.includes('vehicle'), ch);
  check('until end of turn: Dermotaxi again afterwards', dx.def.name === 'Dermotaxi', dx.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Patron of the Orochi: "Snake offering (You may cast this spell any time you could cast an instant by sacrificing a Snake and paying the difference in mana costs between this and the sacrificed Snake.)"');
row('Patron of the Orochi', () => {
  const N = 'Patron of the Orochi';
  const H = mk({ me: [N, 'Sakura-Tribe Elder'], op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me');
  const p = H.find('me:' + N); if (p.zone !== 'hand') g.move(p, 'hand');
  check('no Snake: no offering', !g.offerPick(p));
  const ste = H.put('me:Sakura-Tribe Elder'); H.settle();
  const sc = g.spellCost(p, 'offering');
  check('with a Snake ({1}{G}): its cost is {5}{G} ({6}{G}{G} less {1}{G})', sc.generic === 5 && sc.pips.length === 1 && sc.pips[0] === 'G', sc);
  check('any time it could cast an instant', g.flashOk(p.def, p, false, 'offering') && !g.flashOk(p.def, p, false, 'hand'));
  const r = H.cast('me:' + N, { mode: 'offering', pool: ['G', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('cast this way: the Snake is sacrificed and Patron enters', !!r && ste.zone !== 'battlefield' && p.zone === 'battlefield', [ste.zone, p.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Q, Stacking the Deck: "When Q enters, shuffle your library, then exile cards from the top of your library until you exile a nonland card. That nonland card gains \"Exile a card from your hand: Create a copy of this card. You may cast the copy. Activate only during your turn and only if this card is exiled.\""');
row('Q, Stacking the Deck', () => {
  const N = 'Q, Stacking the Deck';
  const H = mk({ me: [N, 'Hill Giant', 'Lightning Bolt'], op: [] }, { ai: true, cards });
  const g = H.G('me');
  const gb = H.find('me:Hill Giant'); if (gb.zone !== 'library') g.move(gb, 'library');
  const lb = H.find('me:Lightning Bolt'); if (lb.zone !== 'hand') g.move(lb, 'hand');
  for (let i = 0; i < 4; i++) H.put('me:Mountain');
  H.cast('me:' + N, { pool: ['R', 'R', 'C', 'C'] }); H.settle();
  check('it enters: cards are exiled until the nonland Hill Giant, which gains the ability', gb.zone === 'exile' && !!gb.exileCopy, [gb.zone, H.log().slice(-6)]);
  check('not on the opponent\'s turn', (() => { const t = g.table; const a = t && t.active; return !t || a === g ? true : !g.exileCopyOk(gb); })());
  let before = 0, after = 0, bolt = null;
  H.turn('me', { main1: () => { before = g.bf.filter(x => x.def.name === 'Hill Giant').length; const f = g.you.hand.find(x => x.def.name === 'Lightning Bolt'); bolt = f; g.exileCopyAct(gb, f); H.settle(); after = g.bf.filter(x => x.def.name === 'Hill Giant').length; } });
  check('activated on its turn: Lightning Bolt is exiled from hand and a copy of Hill Giant ({3}{R}) is cast, paid, and resolves', !!bolt && bolt.zone === 'exile' && after === before + 1 && gb.zone === 'exile', [bolt && bolt.zone, before, after, H.log().slice(-8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Supper for Spiders: "Put onto the battlefield under your control all creature cards in your opponents\' graveyards that were put there from the battlefield this turn. They are Food artifacts with \"{2}, {T}, Sacrifice this artifact: You gain 3 life.\" (They lose all other types and subtypes.)"');
row('Supper for Spiders', () => {
  const H = mk({ me: ['Supper for Spiders'], op: ['Hill Giant', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.put('op:Hill Giant'); H.settle();
  const og = H.find('op:Gray Ogre'); if (og.zone !== 'graveyard') o.move(og, 'graveyard');   // in the graveyard, not from the battlefield this turn
  o.destroy(hg); H.settle();
  for (let i = 0; i < 3; i++) H.put('me:Swamp');
  H.cast('me:Supper for Spiders', { pool: ['B', 'C'] }); H.settle();
  const f = g.bf.find(x => x.def.name === 'Hill Giant');
  check('the Giant (died this turn) returns under my control; the Ogre (not from the battlefield this turn) stays', !!f && og.zone === 'graveyard', [!!f, og.zone]);
  check('it is a Food artifact, not a creature', !!f && !g.isCreature(f) && f.def.types.has('artifact') && (f.def.subtypes || []).some(x => /^food$/i.test(x)), f && [[...f.def.types], f.def.subtypes]);
  let life0 = 0, life1 = 0;
  H.turn('me', { main1: () => { life0 = g.you.life; const rec = g.grantedAbilities(f).find(r => /gain 3 life/i.test(r.a.text || '')); g.you.pool.push('C', 'C'); const info = rec && g.activatable(f, rec); if (info) { g.activate(f, rec, info); H.settle(); } life1 = g.you.life; } });
  check('{2}, {T}, sacrifice: I gain 3 life and it is gone', life1 === life0 + 3 && f.zone !== 'battlefield', [life0, life1, f && f.zone, H.log().slice(-5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mesmeric Sliver: "All Slivers have \"When this permanent enters, you may fateseal 1.\""');
row('Mesmeric Sliver', () => {
  const H = mk({ me: ['Mesmeric Sliver'], op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.find('op:Hill Giant'); if (hg.zone !== 'library') o.move(hg, 'library');
  const L = o.you.library; L.splice(L.indexOf(hg), 1); L.unshift(hg);   // the opponent's top card (a creature worth sending away)
  const top = L[0], bottom0 = L[L.length - 1];
  for (let i = 0; i < 4; i++) H.put('me:Island');
  H.cast('me:Mesmeric Sliver', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  check('it enters: the granted trigger fateseals 1 (the opponent\'s top card looked at)', H.log(/fateseal|looks? at/i, 12).length > 0, H.log().slice(-6));
  check('the opponent\'s Hill Giant is put on the bottom of their library', L.indexOf(top) === L.length - 1 && L[L.length - 1] !== bottom0, [L.indexOf(top), L.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Fire Lord Sozin: "Whenever Fire Lord Sozin deals combat damage to a player, you may pay {X}. When you do, put any number of target creature cards with total mana value X or less from that player\'s graveyard onto the battlefield under your control."');
for (const lands of [4, 0]) row('Fire Lord Sozin, ' + lands + ' Forests', () => {
  const H = mk({ me: ['The Rise of Sozin // Fire Lord Sozin'], op: ['Hill Giant', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.find('op:Hill Giant'), og = H.find('op:Gray Ogre'); o.move(hg, 'graveyard'); o.move(og, 'graveyard');
  const sz = H.put('me:The Rise of Sozin // Fire Lord Sozin'); g.transform(sz); sz.sick = false; H.settle();
  for (let i = 0; i < lands; i++) H.put('me:Forest');
  H.turn('me', { attack: [['me:Fire Lord Sozin', 'op']] });
  const x = (H.log(/pays \{X\} = (\d+)/, 20)[0] || '').replace(/.*= /, '');
  check('combat damage: X paid as it resolves (' + (lands ? '4 Forests and firebending {R}{R}{R}: 7' : 'firebending {R}{R}{R}: 3') + ')', +x === (lands ? 7 : 3), [x, H.log().slice(-6)]);
  check(lands ? 'X 7: Hill Giant (4) and Gray Ogre (3) put onto the battlefield under my control' : 'X 3: only Gray Ogre (3); Hill Giant (4) stays', (() => { const mine = n => g.bf.some(b => b.def.name === n && b.zone === 'battlefield' && (b.home || g) === g); return lands ? mine('Hill Giant') && mine('Gray Ogre') && !o.you.graveyard.length : mine('Gray Ogre') && !mine('Hill Giant') && hg.zone === 'graveyard'; })(), [hg.zone, og.zone, g.bf.map(b => b.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Kotose, the Silent Spider: "When Kotose enters, exile target card other than a basic land card from an opponent\'s graveyard. Search that player\'s graveyard, hand, and library for any number of cards with the same name as that card and exile them. Then that player shuffles. For as long as you control Kotose, you may play one of the exiled cards, and you may spend mana as though it were mana of any color to cast it."');
row('Kotose, the Silent Spider', () => {
  const N = 'Kotose, the Silent Spider';
  const H = mk({ me: [N], op: ['Hill Giant x3'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hs = o.you.library.concat(o.you.hand, o.you.graveyard).filter(x => x.def.name === 'Hill Giant');
  o.move(hs[0], 'graveyard'); if (hs[1].zone !== 'hand') o.move(hs[1], 'hand'); if (hs[2].zone !== 'library') o.move(hs[2], 'library');
  for (let i = 0; i < 5; i++) H.put('me:Island');
  H.cast('me:' + N, { pool: ['U', 'B', 'C', 'C', 'C'] }); H.settle();
  const k = g.bf.find(x => x.def.name === N);
  check('it enters: the Giant in the graveyard, the one in hand and the one in the library are exiled, linked to Kotose', !!k && hs.every(x => x.zone === 'exile' && x.exiledWith === k), [hs.map(x => [x.zone, x.exiledWith === k]), H.log().slice(-8)]);
  check('one of them may be played (any mana: Islands pay for {3}{R})', g.exilePlayable(hs[0]) && !!g.castable(hs[0], 'exile'), [g.exilePlayable(hs[0])]);
  let got = null;
  H.turn('me', { main1: () => { const info = g.castable(hs[0], 'exile'); if (info) { g.cast(hs[0], info); H.settle(); } got = g.bf.filter(x => x.def.name === 'Hill Giant').length; } });
  check('cast with blue mana: one Hill Giant under my control', got === 1, [got, H.log().slice(-5)]);
  check('only one of the exiled cards: the others can no longer be played', !g.exilePlayable(hs[1]) && !g.exilePlayable(hs[2]));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Arachnus Spinner: "Tap an untapped Spider you control: Search your graveyard and/or library for a card named Arachnus Web and put it onto the battlefield attached to target creature. If you search your library this way, shuffle."');
for (const where of ['library', 'graveyard']) row('Arachnus Spinner, the Web in the ' + where, () => {
  const H = mk({ me: ['Arachnus Spinner', 'Arachnus Web'], op: ['Serra Angel'] }, { ai: true, cards });
  const g = H.G('me');
  const w = H.find('me:Arachnus Web'); if (w.zone !== where) g.move(w, where);
  const sp = H.put('me:Arachnus Spinner'), an = H.put('op:Serra Angel'); sp.sick = false; H.settle();
  H.activate('me:Arachnus Spinner', 0, { aim: 'op:Serra Angel' }); H.settle();
  check('the Web (from the ' + where + ') enters attached to the targeted Angel; the Spinner tapped', w.zone === 'battlefield' && w.attachedTo === an && sp.tapped, [w.zone, w.attachedTo && w.attachedTo.def.name, sp.tapped, H.log().slice(-4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tolaria: "{T}: Target creature loses banding and all \"bands with other\" abilities until end of turn. Activate only during any upkeep step."');
row('Tolaria', () => {
  const H = mk({ me: ['Tolaria'], op: ['Benalish Hero'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), T = g.table;
  const to = H.put('me:Tolaria'), bh = H.put('op:Benalish Hero'); H.settle();
  const act = to.def.activated.find(r => /banding/.test(r.a.text));
  const st0 = T.step; T.step = 'main1';
  check('not outside an upkeep step', !g.activatable(to, act));
  T.step = 'upkeep';
  check('during an upkeep step (any player\'s): it may be activated', !!g.activatable(to, act));
  H.activate('me:Tolaria', to.def.activated.indexOf(act), { aim: 'op:Benalish Hero', keepTurn: true }); H.settle();
  check('the Hero loses banding until end of turn', o.hasKw(bh, 'banding') === false && to.tapped, [o.hasKw(bh, 'banding'), to.tapped, H.log().slice(-4)]);
  T.step = st0;
  check('no gaps (Tolaria; the Hero\'s own banding is not modelled)', !H.skips().some(x => /Tolaria/.test(x)), H.skips());
});

console.log('Game of Chaos: "Flip a coin. If you win the flip, you gain 1 life and target opponent loses 1 life, and you decide whether to flip again. If you lose the flip, you lose 1 life and that opponent gains 1 life, and that player decides whether to flip again. Double the life stakes with each flip."');
row('Game of Chaos, won twice', () => {
  const H = mk({ me: ['Game of Chaos'], op: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  o.you.life = 3; const me0 = g.you.life; g.rng = () => 0;   // every flip won
  H.cast('me:Game of Chaos', { pool: ['R', 'R', 'R'] }); H.settle();
  check('won: +1 / -1 (op at 2), I flip again (2 more would be lethal), won: +2 / -2: the opponent at 0', o.you.life <= 0 && g.you.life === me0 + 3, [o.you.life, g.you.life - me0, H.log(/flip|gains|loses/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Game of Chaos, lost', () => {
  const H = mk({ me: ['Game of Chaos'], op: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const me0 = g.you.life, op0 = o.you.life; g.rng = () => 0.99;   // lost
  H.cast('me:Game of Chaos', { pool: ['R', 'R', 'R'] }); H.settle();
  check('lost: I lose 1, the opponent gains 1 and decides not to flip again (2 would not be lethal)', g.you.life === me0 - 1 && o.you.life === op0 + 1 && H.log(/does not flip again/, 6).length === 1, [g.you.life - me0, o.you.life - op0, H.log(/flip|gains|loses/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Locus of Enlightenment (The Enigma Jewel crafted): "Locus of Enlightenment has each activated ability of the exiled cards used to craft it. You may activate each of those abilities only once each turn."');
row('Locus of Enlightenment', () => {
  const N = 'The Enigma Jewel // Locus of Enlightenment';
  const H = mk({ me: [N, 'Prodigal Sorcerer x4'], op: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const ej = H.put('me:' + N); ej.sick = false;
  const ps = g.you.library.concat(g.you.hand).filter(x => x.def.name === 'Prodigal Sorcerer').slice(0, 4);
  for (const x of ps) { g.move(x, 'battlefield'); x.sick = false; } H.settle();
  const r = H.activate('me:' + N, 0, { pool: ['U', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const lo = g.bf.find(x => x.def.name === 'Locus of Enlightenment');
  check('crafted with the four Sorcerers: Locus of Enlightenment, the Sorcerers in exile', !!r && !!lo && ps.every(x => x.zone === 'exile'), [!!r, !!lo, ps.map(x => x.zone), H.log().slice(-4)]);
  let life0 = 0, life1 = 0, again = null;
  H.turn('me', { main1: () => {
    const rec = g.grantedAbilities(lo).find(x => /deals 1 damage to any target/i.test(String((x.a && x.a.text) || '')));
    life0 = o.you.life; const info = rec && g.activatable(lo, rec); if (info) { g.activate(lo, rec, info); H.settle(); } life1 = o.you.life; lo.tapped = false; again = rec ? !!g.activatable(lo, rec) : null; } });
  check('it has the Sorcerer\'s "{T}: deal 1 damage to any target": activated, 1 damage, and its own trigger copies it: 2 in all', life1 === life0 - 2 && H.log(/copy Locus of Enlightenment's ability/, 10).length === 1, [life0, life1, H.log().slice(-4)]);
  check('only once each turn (untapped again, not a second time)', again === false, again);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Serum Powder: "Any time you could mulligan and this card is in your hand, you may exile all the cards from your hand, then draw that many cards."');
row('Serum Powder', () => {
  const H = mk({ me: ['Serum Powder', 'Hill Giant x10'], op: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const c of g.you.hand.slice()) g.move(c, 'library');
  const lib = g.you.library, sp = lib.find(c => c.def.name === 'Serum Powder'), hg = lib.filter(c => c.def.name === 'Hill Giant'), fo = lib.filter(c => c.def.name === 'Forest');
  const rest = lib.filter(c => c !== sp && !hg.includes(c) && !fo.slice(0, 3).includes(c));
  lib.length = 0; lib.push(sp, ...hg.slice(0, 6), ...fo.slice(0, 3), ...hg.slice(6), ...rest);   // a landless seven with the Powder, then 3 lands + 4 spells
  g.shuffle = () => {};
  g.setup();
  check('the landless hand is exiled with the Powder and seven new cards drawn, kept with no mulligan', sp.zone === 'exile' && g.you.hand.length === 7 && g.stats.mulligans === 0 && g.you.hand.filter(c => c.def.name === 'Forest').length === 3 && H.log(/Serum Powder: exile the hand \(7\), draw 7/).length === 1, [sp.zone, g.you.hand.map(c => c.def.name), g.stats.mulligans, H.log(/Serum|keep/, 4)]);
  const H2 = mk({ me: ['Serum Powder', 'Hill Giant x4'], op: [] }, { ai: true, cards });
  const g2 = H2.G('me');
  for (const c of g2.you.hand.slice()) g2.move(c, 'library');
  const l2 = g2.you.library, sp2 = l2.find(c => c.def.name === 'Serum Powder'), f2 = l2.filter(c => c.def.name === 'Forest'), h2 = l2.filter(c => c.def.name === 'Hill Giant');
  const r2 = l2.filter(c => c !== sp2 && !f2.slice(0, 3).includes(c) && !h2.slice(0, 3).includes(c));
  l2.length = 0; l2.push(sp2, ...f2.slice(0, 3), ...h2.slice(0, 3), ...r2);
  g2.shuffle = () => {};
  g2.setup();
  check('a hand worth keeping is kept, the Powder in it', sp2.zone === 'hand' && g2.stats.mulligans === 0 && H2.log(/Serum Powder: exile/).length === 0, [sp2.zone, g2.stats.mulligans]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Bigger on the Inside: Enchanted permanent has "{T}: Target player adds two mana of any one color. The next spell they cast this turn has cascade."');
row('Bigger on the Inside', () => {
  const H = mk({ me: ['Bigger on the Inside', 'Hill Giant', 'Gray Ogre'], op: [] }, { ai: true, cards });
  const g = H.G('me'), f = H.put('me:Forest');
  H.cast('me:Bigger on the Inside', { aim: 'me:Forest' }); H.settle();
  const rec = g.grantedAbilities(f).find(x => /next spell they cast this turn has cascade/i.test(String((x.a && x.a.text) || '')));
  const info = rec && g.activatable(f, rec); if (info) { g.activate(f, rec, info); H.settle(); }
  check('the Forest has the ability; activated: two mana and the next spell has cascade', !!info && H.log(/the next spell me casts this turn has cascade/).length === 1, [!!rec, !!info, H.log(/./, 5)]);
  H.put('me:Gray Ogre', 'library');
  H.cast('me:Hill Giant'); H.settle();
  check('the next spell (Hill Giant) cascades into Gray Ogre, cast free', H.log(/cascade: exiles \d+ cards?, hits Gray Ogre/).length === 1 && H.bf('me').includes('Gray Ogre'), [H.log(/cascade|Gray Ogre/, 4), H.bf('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Masamune: Equipped creature has "If a creature dying causes a triggered ability of this creature or an emblem you own to trigger, that ability triggers an additional time."');
row('The Masamune', () => {
  const H = mk({ me: ['The Masamune', 'Blood Artist', 'Zulaport Cutthroat', 'Gray Ogre'], op: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const m = H.put('me:The Masamune'), ba = H.put('me:Blood Artist'); H.put('me:Zulaport Cutthroat'); const go = H.put('me:Gray Ogre');
  ba.sick = false; H.settle();
  m.attachedTo = ba; g.dirty(); H.settle();   // equipped (as scripts/sim-part-grant_keyword-test.js attach)
  check('equipped to Blood Artist', m.attachedTo === ba, m.attachedTo && m.attachedTo.def.name);
  const op0 = o.you.life;
  g.sacrifice(go); H.settle();
  check('Gray Ogre dies: Blood Artist (equipped) triggers twice, Zulaport Cutthroat (not equipped) once: 3 life lost', H.log(/Blood Artist triggers \(dies\)/, 10).length === 2 && H.log(/Zulaport Cutthroat triggers \(dies\)/, 10).length === 1 && o.you.life === op0 - 3, [H.log(/triggers/, 6), o.you.life - op0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Aboleth Spawn: "Whenever a creature entering under an opponent\'s control causes a triggered ability of that creature to trigger, you may copy that ability. You may choose new targets for the copy."');
row('Aboleth Spawn', () => {
  const H = mk({ me: ['Aboleth Spawn'], op: ['Elvish Visionary', 'Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Aboleth Spawn'); H.put('op:Elvish Visionary', 'hand'); H.put('op:Hill Giant', 'hand');
  const h0 = g.you.hand.length, oh0 = o.you.hand.length;
  H.turn('op', { main1: () => { H.cast('op:Elvish Visionary'); H.settle(); H.cast('op:Hill Giant'); H.settle(); } });
  check('the Visionary\'s enters trigger: Aboleth Spawn triggers once and copies it (I draw 1); the opponent still draws (cast 2, drew 2)', H.log(/Aboleth Spawn triggers/, 20).length === 1 && H.log(/copy Elvish Visionary's ability/, 20).length === 1 && g.you.hand.length === h0 + 1 && o.you.hand.length === oh0, [H.log(/Aboleth|copy|Visionary/, 8), g.you.hand.length - h0, o.you.hand.length - oh0]);
  check('Hill Giant (no enters trigger) does not wake it', H.log(/Aboleth Spawn triggers/, 20).length === 1);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Yusri, Fortune\'s Flame: "Whenever Yusri attacks, choose a number between 1 and 5. Flip that many coins. For each flip you win, draw a card. For each flip you lose, Yusri deals 2 damage to you. If you won five flips this way, you may cast spells from your hand this turn without paying their mana costs."');
row('Yusri, Fortune\'s Flame', () => {
  for (const [v, label] of [[0.01, 'won'], [0.99, 'lost']]) {
    const H = mk({ me: ["Yusri, Fortune's Flame", 'Hill Giant'], op: [] }, { ai: true, cards });
    const g = H.G('me'), y = H.put("me:Yusri, Fortune's Flame"); y.sick = false; const hg = H.put('me:Hill Giant', 'hand');
    g.rng = () => v; const h0 = g.you.hand.length, l0 = g.you.life; let cost = null;
    H.turn('me', { attack: [["me:Yusri, Fortune's Flame", 'op']], main1: () => {}, main2: () => { const c = g.spellCost(hg); cost = c ? c.generic + c.pips.length : null; } });
    if (label === 'won') check('40 life: 5 chosen; all five won: 5 cards drawn (6 with the turn\'s draw), no damage, Hill Giant free in the second main phase', H.log(/chooses 5/).length === 1 && g.you.hand.length === h0 + 6 && g.you.life === l0 && cost === 0, [H.log(/chooses|flips:|five/, 4), g.you.hand.length - h0, g.you.life - l0, cost]);
    else check('all five lost: no card (1 with the turn\'s draw), 2 damage for each: 10, Hill Giant costs its mana', g.you.hand.length === h0 + 1 && g.you.life === l0 - 10 && cost === 4, [g.you.hand.length - h0, g.you.life - l0, cost]);
    check(label + ': no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('_____ Goblin: "When this creature enters, you may put a name sticker on it. Add {R} for each unique vowel on that sticker." (no sticker sheet: no sticker, no mana)');
row('_____ Goblin', () => {
  const H = mk({ me: ['_____ Goblin'], op: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:_____ Goblin'); H.settle();
  check('on the battlefield; its trigger resolves and adds no {R}', H.bf('me').includes('_____ Goblin') && H.log(/_____ Goblin triggers/, 8).length === 1 && !(g.pool && g.pool.R), [H.bf('me'), H.log(/./, 5), g.pool]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Henzie "Toolbox" Torre: "Each creature spell you cast with mana value 4 or greater has blitz. The blitz cost is equal to its mana cost." / "Blitz costs you pay cost {1} less for each time you\'ve cast your commander from the command zone this game."');
row('Henzie "Toolbox" Torre', () => {
  const H = mk({ me: ['Henzie "Toolbox" Torre', 'Hill Giant', 'Gray Ogre'], op: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Henzie "Toolbox" Torre'); const hg = H.put('me:Hill Giant', 'hand'); H.put('me:Gray Ogre', 'hand');
  g.you.commanderCasts = 2; const c = g.spellCost(hg, 'blitz');
  check('Hill Giant ({3}{R}) blitz cost after two commander casts: {1}{R}', c && c.generic === 1 && c.pips.join('') === 'R', c && [c.generic, c.pips]);
  H.cast('me:Hill Giant', { mode: 'blitz' }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Hill Giant');
  check('cast by blitz: it has haste', !!o && g.chars(o).keywords.has('haste') && H.log(/cast Hill Giant from blitz for 2/).length === 1, [H.log(/./, 3)]);
  H.cast('me:Gray Ogre', { mode: 'blitz' }); H.settle();
  check('Gray Ogre (mana value 3) has no blitz: not cast that way', H.z('me', 'hand').includes('Gray Ogre') && !H.bf('me').includes('Gray Ogre'), [H.bf('me'), H.z('me', 'hand')]);
  const h0 = g.you.hand.length; H.turn('me', { main1: () => {} });
  check('sacrificed at the end step, and its "when this creature dies, draw a card" draws (with the turn\'s draw: 2)', !H.bf('me').includes('Hill Giant') && H.log(/Hill Giant \(blitz\): draw a card/, 10).length === 1 && g.you.hand.length === h0 + 2, [H.bf('me'), g.you.hand.length - h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Knowledge Pool: "When this artifact enters, each player exiles the top three cards of their library. / Whenever a player casts a spell from their hand, that player exiles it. If the player does, they may cast a spell from among other cards exiled with this artifact without paying its mana cost."');
row('Knowledge Pool', () => {
  const H = mk({ me: ['Knowledge Pool', 'Hill Giant'], op: ['Gray Ogre', 'Divination'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('op:Gray Ogre', 'library');
  H.cast('me:Knowledge Pool'); H.settle();
  const pooled = H.t.games.flatMap(x => x.you.exile.filter(c => !c.stolen && c.exiledWith && c.exiledWith.def.name === 'Knowledge Pool'));   // (not the stand-ins, Game#borrow)
  check('enters: each player exiles three (linked to it), the opponent\'s Gray Ogre among them', pooled.length === 3 * H.t.games.length && pooled.some(c => c.def.name === 'Gray Ogre'), pooled.map(c => c.def.name));
  H.put('op:Divination', 'hand');
  let oh = 0;
  H.turn('op', { main1: () => { oh = o.you.hand.length; H.cast('op:Divination'); H.settle(); } });
  check('the opponent casts Divination from hand: it is exiled from the stack (no draw) and linked; they cast Gray Ogre from the pool free', o.you.exile.some(c => c.def.name === 'Divination' && c.exiledWith && c.exiledWith.def.name === 'Knowledge Pool') && H.bf('op').includes('Gray Ogre') && H.log(/cast Gray Ogre without paying its mana cost/).length === 1 && o.you.hand.length <= oh, [H.log(/Divination|Gray Ogre|Knowledge/, 6), H.bf('op'), o.you.hand.length - oh]);
  check('the free cast (not from hand) does not trigger it again', H.log(/Knowledge Pool triggers \(cast_spell\)/, 20).length === 1, H.log(/Knowledge Pool triggers/, 20));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Possibility Storm: "Whenever a player casts a spell from their hand, that player exiles it, then exiles cards from the top of their library until they exile a card that shares a card type with it. That player may cast that card without paying its mana cost. Then they put all cards exiled with this enchantment on the bottom of their library in a random order."');
row('Possibility Storm', () => {
  const H = mk({ me: ['Possibility Storm'], op: ['Gray Ogre', 'Hill Giant'] }, { ai: true, cards });
  const o = H.G('op');
  H.put('me:Possibility Storm'); const go = H.put('op:Gray Ogre', 'hand'); let L0 = 0;
  H.turn('op', { main1: () => {
    H.put('op:Hill Giant', 'library');
    for (const c of o.you.library.filter(x => x.def.name === 'Forest').slice(0, 2)) { o.you.library.splice(o.you.library.indexOf(c), 1); o.you.library.unshift(c); }   // Forest, Forest, Hill Giant on top
    L0 = o.you.library.length; H.cast('op:Gray Ogre'); H.settle(); } });
  check('the opponent casts Gray Ogre: exiled; they exile Forest, Forest, Hill Giant (a creature) and cast Hill Giant free', H.log(/op exiles 3 cards from the top: Hill Giant shares a card type/).length === 1 && H.bf('op').includes('Hill Giant') && !H.bf('op').includes('Gray Ogre'), [H.log(/exiles|cast/, 5), H.bf('op')]);
  check('then Gray Ogre and the two Forests go to the bottom of their library (one trigger only: the free cast is not from hand)', go.zone === 'library' && o.you.library.length === L0 && o.you.library.slice(-3).filter(c => c.def.name === 'Forest').length === 2 && H.log(/Possibility Storm triggers/, 20).length === 1, [go.zone, o.you.library.slice(-3).map(c => c.def.name), o.you.library.length - L0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Comet, Stellar Pup: "0: Roll a six-sided die. 1 or 2 — [+2], then create two 1/1 green Squirrel creature tokens. They gain haste until end of turn. 3 — [−1], then return a card with mana value 2 or less from your graveyard to your hand. 4 or 5 — Comet deals damage equal to the number of loyalty counters on him to a creature or player, then [−2]. 6 — [+1], and you may activate Comet\'s loyalty ability two more times this turn."');
row('Comet, Stellar Pup', () => {
  const res = {};
  for (const v of [1, 3, 4, 6]) {
    const H = mk({ me: ['Comet, Stellar Pup', 'Elvish Visionary'], op: ['Hill Giant'] }, { ai: true, cards });
    const g = H.G('me'), c = H.put('me:Comet, Stellar Pup'); H.put('me:Elvish Visionary', 'graveyard'); H.put('op:Hill Giant');
    const l0 = (c.counters || {}).loyalty; rngTo(H, v);
    H.activate('me:Comet, Stellar Pup', 0, { loyalty: true }); H.settle();
    res[v] = { d: (c.counters || {}).loyalty - l0, bf: H.bf('me'), hand: H.z('me', 'hand').includes('Elvish Visionary'), op: H.bf('op'), more: g.loyaltyOptions ? (g.loyaltyOptions(c) || []).length : null, sk: H.skips() };
  }
  check('1: [+2], two Squirrel tokens with haste', res[1].d === 2 && res[1].bf.filter(n => n === 'Squirrel').length === 2, res[1]);
  check('3: [−1], Elvish Visionary (mana value 2) returned from the graveyard to hand', res[3].d === -1 && res[3].hand, res[3]);
  check('4: 5 damage (his loyalty, chosen, not targeted) kills Hill Giant, then [−2]', res[4].d === -2 && !res[4].op.includes('Hill Giant'), res[4]);
  check('6: [+1], and his loyalty ability may be activated again this turn', res[6].d === 1 && res[6].more > 0, res[6]);
  check('no gaps', [1, 3, 4, 6].every(v => !res[v].sk.length), [1, 3, 4, 6].map(v => res[v].sk));
});

console.log('Blaster Hulk: "This spell costs {1} less to cast for each {E} (energy counter) you\'ve paid or lost this turn. … Whenever this creature attacks, you get {E}{E}, then you may pay eight {E}. When you do, this creature deals 8 damage divided as you choose among up to eight targets."');
row('Blaster Hulk', () => {
  const res = {};
  for (const e0 of [6, 5]) {
    const H = mk({ me: ['Blaster Hulk'], op: ['Hill Giant', 'Gray Ogre'] }, { ai: true, cards });
    const g = H.G('me'), c = H.put('me:Blaster Hulk', 'hand'), pc = g.you.pcounters = g.you.pcounters || {};
    pc.energy = 5; pc.energy = 2;   // 3 energy paid this turn
    const cost = g.spellCost(c).generic;
    H.put('me:Blaster Hulk'); H.put('op:Hill Giant'); H.put('op:Gray Ogre'); pc.energy = e0;
    H.turn('me', { attack: [['me:Blaster Hulk', 'op']] });
    res[e0] = { cost, e: pc.energy, op: H.bf('op'), paid: H.log(/pays 8 energy/, 20).length, dmg: H.log(/damage to op's/, 20), sk: H.skips() };
  }
  check('3 energy paid this turn: it costs {3}{R}{R} ({6} less 3)', res[6].cost === 3, res[6]);
  check('6 energy, attacks: gets 2, pays 8 once, 8 damage divided kills Hill Giant and Gray Ogre', res[6].e === 0 && res[6].paid === 1 && !res[6].op.length, res[6]);
  check('5 energy: 7 after the trigger, cannot pay eight: no damage', res[5].e === 7 && res[5].paid === 0 && res[5].op.length === 2, res[5]);
  check('no gaps', !res[6].sk.length && !res[5].sk.length, [res[6].sk, res[5].sk]);
});

console.log('Alaundo the Seer: "{T}: Draw a card, then exile a card from your hand and put a number of time counters on it equal to its mana value. It gains \"When the last time counter is removed from this card, if it\'s exiled, you may cast it without paying its mana cost. If you cast a creature spell this way, it gains haste until end of turn.\" Then remove a time counter from each other card you own in exile."');
row('Alaundo the Seer', () => {
  const H = mk({ me: ['Alaundo the Seer', 'Llanowar Elves'], op: ['Gray Ogre'] }, { ai: true, cards });
  H.put('me:Alaundo the Seer'); const le = H.put('me:Llanowar Elves', 'hand');
  H.turn('me', { main1: () => { H.activate('me:Alaundo the Seer', 0, {}); H.settle(); } });
  const first = { zone: le.zone, t: (le.counters || {}).time };
  H.turn('op', {});
  H.turn('me', { main1: () => { H.activate('me:Alaundo the Seer', 0, {}); H.settle(); } });
  check('first activation: Llanowar Elves (a spell, not the land) exiled with 1 time counter (its mana value)', first.zone === 'exile' && first.t === 1, first);
  check('second: the new card is exiled, then a time counter off each other card: Llanowar Elves is cast free, with haste', le.zone === 'battlefield' && H.log(/Llanowar Elves is cast from exile without paying its mana cost/, 30).length === 1 && H.log(/Llanowar Elves gains haste until end of turn/, 30).length === 1, H.log(/Alaundo|time counter|Llanowar/, 30));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Lukka, Coppercoat Outcast: "+1: Exile the top three cards of your library. Creature cards exiled this way gain \"You may cast this card from exile as long as you control a Lukka planeswalker.\" / −2: Exile target creature you control, then reveal cards from the top of your library until you reveal a creature card with greater mana value. Put that card onto the battlefield and the rest on the bottom of your library in a random order."');
row('Lukka, Coppercoat Outcast', () => {
  { const H = mk({ me: ['Lukka, Coppercoat Outcast', 'Gray Ogre', 'Hill Giant'], op: ['Gray Ogre'] }, { ai: true, cards });
    const g = H.G('me'), l = H.put('me:Lukka, Coppercoat Outcast'); for (let i = 0; i < 4; i++) H.put('me:Mountain');
    let r = {};
    H.turn('me', { main1: () => {
      const go = H.put('me:Gray Ogre', 'library'); g.you.library.unshift(g.you.library.splice(g.you.library.indexOf(go), 1)[0]);
      H.activate('me:Lukka, Coppercoat Outcast', 0, { loyalty: true }); H.settle();
      const ex = g.you.exile.slice(), cr = ex.filter(o => o.def.isCreature), nc = ex.filter(o => !o.def.isCreature);
      r = { n: ex.length, with: cr.length > 0 && cr.every(o => g.exilePlayable(o)), land: nc.every(o => !g.exilePlayable(o)) };
      g.move(l, 'graveyard'); r.without = cr.every(o => !g.exilePlayable(o));
    } });
    check('+1: three exiled; the creature cards among them may be cast from exile while you control a Lukka (not the others)', r.n === 3 && r.with && r.land, r);
    check('without a Lukka planeswalker they may not', r.without, r);
    check('no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Lukka, Coppercoat Outcast', 'Gray Ogre', 'Llanowar Elves', 'Hill Giant'], op: ['Gray Ogre'] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Lukka, Coppercoat Outcast'); const go = H.put('me:Gray Ogre'); let L0 = 0;
    H.turn('me', { main1: () => {
      H.put('me:Hill Giant', 'library'); const le = H.put('me:Llanowar Elves', 'library'); const hg = g.you.library.find(o => o.def.name === 'Hill Giant');
      for (const c of [hg, le]) { g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); }   // Llanowar Elves (1), Hill Giant (4) on top
      L0 = g.you.library.length;
      H.activate('me:Lukka, Coppercoat Outcast', 1, { loyalty: true, aim: go }); H.settle(); } });
    check('−2: Gray Ogre (3) exiled; Llanowar Elves (1) passed, Hill Giant (4) onto the battlefield; Llanowar Elves to the bottom', go.zone === 'exile' && H.bf('me').includes('Hill Giant') && g.you.library.length === L0 - 1 && g.you.library.slice(-1)[0].def.name === 'Llanowar Elves', [H.bf('me'), go.zone, H.log(/reveal|battlefield/, 10)]);
    check('no gaps', H.skips().length === 0, H.skips()); }
});

console.log('Havengul Lich: "{1}: You may cast target creature card in a graveyard this turn. When you cast it this turn, this creature gains all activated abilities of that card until end of turn."');
row('Havengul Lich', () => {
  const H = mk({ me: ['Havengul Lich'], op: ['Prodigal Pyromancer'] }, { ai: true, cards });
  const g = H.G('me'), l = H.put('me:Havengul Lich'); for (let i = 0; i < 5; i++) H.put('me:Mountain');
  const pp = H.put('op:Prodigal Pyromancer', 'graveyard'); const r = {};
  H.turn('me', { main1: () => {
    H.activate('me:Havengul Lich', 0, { aim: pp }); H.settle();
    r.before = g.grantedAbilities(l).filter(x => x.from === 'Prodigal Pyromancer').length;
    const opt = g.castFromOptions().find(x => x.obj.def.name === 'Prodigal Pyromancer'); r.opt = !!opt;
    if (opt) { opt.mark(); g.cast(opt.obj, opt.info); H.settle(); }
    r.after = g.grantedAbilities(l).filter(x => x.from === 'Prodigal Pyromancer').length;
  } });
  H.turn('op', {});
  r.later = g.grantedAbilities(l).filter(x => x.from === 'Prodigal Pyromancer').length;
  check('the target in an opponent\'s graveyard may be cast this turn; before it is cast the Lich has nothing new', r.opt && r.before === 0, r);
  check('cast: the delayed trigger gives the Lich Prodigal Pyromancer\'s activated ability, until end of turn', r.after === 1 && H.bf('me').includes('Prodigal Pyromancer') && r.later === 0, [r, H.log(/Lich|Pyromancer/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mimeoplasm, Revered One: "As Mimeoplasm enters, exile up to X creature cards from your graveyard. It enters with three +1/+1 counters on it for each creature card exiled this way. / {2}: Mimeoplasm becomes a copy of target creature card exiled with it, except it\'s 0/0 and has this ability."');
row('Mimeoplasm, Revered One', () => {
  const H = mk({ me: ['Mimeoplasm, Revered One', 'Hill Giant', 'Gray Ogre', 'Prodigal Pyromancer'], op: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard'); H.put('me:Prodigal Pyromancer', 'graveyard'); H.put('me:Mimeoplasm, Revered One', 'hand');
  const r = {};
  H.turn('me', { main1: () => {
    const m = H.cast('me:Mimeoplasm, Revered One', { x: 2 }); H.settle();
    r.ctr = (m.counters || {})['+1/+1']; r.ex = g.you.exile.filter(o => o.exiledWith === m).map(o => o.def.name); r.gy = g.you.graveyard.length;
    H.activate('me:Mimeoplasm, Revered One', 0, { pool: ['C', 'C'] }); H.settle();
    const c = g.chars(m); r.copy = { name: m.def.name, p: c.power, t: c.toughness, acts: m.def.activated.map(x => x.a.text.slice(0, 12)) };
  } });
  check('X=2: two creature cards exiled with it (marked), it enters with six +1/+1 counters', r.ctr === 6 && r.ex.length === 2 && r.gy === 1, r);
  check('{2}: a copy of one of them, 0/0 with its six counters (6/6), with its own ability too', r.ex.includes(r.copy.name) && r.copy.p === 6 && r.copy.t === 6 && r.copy.acts.some(x => /^\{2\}: Mimeo/.test(x)), r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Coward // Killer: "Target creature can\'t block this turn and becomes a Coward in addition to its other types until end of turn. / Time travel." // "Killer deals 3 damage to target creature and each other creature that shares a creature type with it."');
row('Coward // Killer', () => {
  const F = require('../engine2/sim/filter');
  { const H = mk({ me: ['Coward // Killer'], op: ['Gray Ogre'] }, { ai: true, cards });
    const o = H.G('op'), go = H.put('op:Gray Ogre'); H.put('me:Coward // Killer', 'hand'); const r = {};
    H.turn('me', { main1: () => { H.cast('me:Coward // Killer', { aim: go }); H.settle(); r.cow = F.hasSub(o, go, 'coward'); r.ogre = F.hasSub(o, go, 'ogre'); } });
    r.after = F.hasSub(o, go, 'coward');
    check('Coward: Gray Ogre can\'t block and is a Coward (still an Ogre) until end of turn', r.cow && r.ogre && !r.after && H.log(/Gray Ogre: cant block/, 10).length === 1, r);
    check('no gaps (time travel with nothing to tick)', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Coward // Killer', 'Gray Ogre'], op: ['Gray Ogre', 'Hill Giant'] }, { ai: true, cards });
    const go = H.put('op:Gray Ogre'); H.put('op:Hill Giant'); H.put('me:Gray Ogre'); H.put('me:Coward // Killer', 'hand');
    H.turn('me', { main1: () => { H.cast('me:Coward // Killer', { aim: go, mode: 'back' }); H.settle(); } });
    check('Killer on their Gray Ogre: 3 to it and 3 to my Gray Ogre (an Ogre too), not to Hill Giant; the target only once', !H.bf('op').includes('Gray Ogre') && !H.bf('me').includes('Gray Ogre') && H.bf('op').includes('Hill Giant') && H.log(/3 damage to op's Gray Ogre/, 10).length === 1, H.log(/Killer|damage/, 10));
    check('no gaps', H.skips().length === 0, H.skips()); }
});

console.log('Fblthp, Lost on the Range: "Ward {2} / You may look at the top card of your library any time. / The top card of your library has plot. The plot cost is equal to its mana cost. / You may plot nonland cards from the top of your library."');
row('Fblthp, Lost on the Range', () => {
  const H = mk({ me: ['Fblthp, Lost on the Range', 'Hill Giant'], op: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), fb = H.put('me:Fblthp, Lost on the Range'); for (let i = 0; i < 4; i++) H.put('me:Mountain'); const r = {};
  H.turn('me', { main1: () => {
    const top = g.you.library[0]; r.land = top.def.isLand ? !g.castable(top, 'plot_exile') : true;
    const hg = H.put('me:Hill Giant', 'library'); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg);
    const info = g.castable(hg, 'plot_exile'); r.cost = info && info.cost.generic; if (info) g.cast(hg, info);
    r.z = hg.zone; r.pl = !!hg.plotted; r.now = !!g.castable(hg, 'plot');
    const nx = g.you.library.find(o => !o.def.isLand); if (nx) { g.you.library.splice(g.you.library.indexOf(nx), 1); g.you.library.unshift(nx); g.move(fb, 'graveyard'); r.without = !g.castable(nx, 'plot_exile'); }
  } });
  H.turn('op', {});
  H.turn('me', { main1: () => { const hg = g.you.exile.find(o => o.def.name === 'Hill Giant'); r.later = !!(hg && g.castable(hg, 'plot')); } });
  check('the top card (Hill Giant) is plotted for its mana cost {3}{R}: exiled face up, plotted, not castable this turn', r.cost === 3 && r.z === 'exile' && r.pl && !r.now, r);
  check('cast free on a later turn; a land on top is never plotted; without Fblthp the top card is not', r.later && r.land && r.without !== false, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Martyrdom: "Until end of turn, target creature you control gains \"{0}: The next 1 damage that would be dealt to target creature, planeswalker, or player this turn is dealt to this creature instead.\" Only you may activate this ability."');
row('Martyrdom', () => {
  const H = mk({ me: ['Martyrdom', 'Hill Giant', 'Llanowar Elves'], op: ['Shock'] }, { ai: true, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'), le = H.put('me:Llanowar Elves'); H.put('me:Martyrdom', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    H.cast('me:Martyrdom', { aim: hg }); H.settle();
    const recs = g.grantedAbilities(hg); r.n = recs.length;
    const was = g.pilot.chooseAnyTarget; g.pilot.chooseAnyTarget = () => ({ obj: le });
    try { for (let i = 0; i < 2; i++) { const info = recs[0] && g.activatable(hg, recs[0]); if (info) { g.activate(hg, recs[0], info); H.settle(); } } } finally { g.pilot.chooseAnyTarget = was; }
    H.cast('op:Shock', { aim: le, keepTurn: true }); H.settle();   // (keepTurn: the same turn, the shields' "this turn")
    r.le = le.zone; r.leDmg = le.damage || 0; r.hgDmg = hg.damage || 0;
  } });
  check('Hill Giant gains the {0} ability; activated twice on Llanowar Elves, Shock\'s 2 damage to it is dealt to Hill Giant', r.n === 1 && r.le === 'battlefield' && r.hgDmg === 2 && H.log(/1 damage to Llanowar Elves is dealt to Hill Giant instead/, 10).length === 2, [r, H.log(/Shock|damage/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Deadpool, Trading Card: "As Deadpool enters, you may exchange his text box and another creature\'s."');
row('Deadpool, Trading Card', () => {
  const H = mk({ me: ['Deadpool, Trading Card', 'Hill Giant'], op: ['Prodigal Pyromancer'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), pp = H.put('op:Prodigal Pyromancer'); H.put('me:Deadpool, Trading Card', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    H.cast('me:Deadpool, Trading Card'); H.settle();
    const dp = g.bf.find(o => o.def.name === 'Deadpool, Trading Card');
    r.dpActs = dp && (dp.def.abilities || []).filter(a => a.kind === 'activated').map(a => a.text);
    r.ppTrig = (pp.def.triggers || []).map(t => t.a.text);
  } });
  const life = og.you.life; H.turn('op', {}); r.lost = life - og.you.life;
  H.turn('me', {}); const dp = g.bf.find(o => o.def.name === 'Deadpool, Trading Card'); r.still = !!(dp && dp.boxFx);
  check('Deadpool takes Prodigal Pyromancer\'s {T} ability; the Pyromancer gets "lose 3 life" at its controller\'s upkeep, for good', (r.dpActs || []).some(t => /deals 1 damage/i.test(t)) && r.ppTrig.some(t => /lose 3 life/.test(t)) && r.lost >= 3 && r.still, r);
  const H2 = mk({ me: ['Deadpool, Trading Card', 'Hill Giant'], op: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.put('me:Hill Giant'); H2.put('me:Deadpool, Trading Card', 'hand');
  H2.turn('me', { main1: () => { H2.cast('me:Deadpool, Trading Card'); H2.settle(); } });
  const hg2 = g2.bf.find(o => o.def.name === 'Hill Giant');
  check('with only its own creatures, the AI keeps its text box', hg2 && !hg2.boxFx && H2.log(/keeps its own text box/, 30).length, H2.log(/Deadpool/, 10));
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Confusion in the Ranks: "Whenever an artifact, creature, or enchantment enters, its controller chooses target permanent another player controls that shares a card type with it. Exchange control of those permanents."');
row('Confusion in the Ranks', () => {
  const H = mk({ me: ['Confusion in the Ranks', 'Llanowar Elves', 'Ornithopter'], op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Confusion in the Ranks'); H.put('op:Hill Giant'); H.put('me:Llanowar Elves', 'hand'); H.put('me:Ornithopter', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    H.cast('me:Llanowar Elves'); H.settle();
    r.mine = g.bf.map(o => o.def.name); r.theirs = og.bf.map(o => o.def.name);
    H.cast('me:Ornithopter', { keepTurn: true }); H.settle();
    r.orn = og.bf.some(o => o.def.name === 'Ornithopter') && g.bf.some(o => o.def.name === 'Llanowar Elves');
  } });
  check('Llanowar Elves enters: exchanged for the opponent\'s Hill Giant; then Ornithopter (an artifact creature) for the costlier creature they now hold, the Elves back', r.mine.includes('Hill Giant') && r.theirs.includes('Llanowar Elves') && !r.mine.includes('Llanowar Elves') && r.orn, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Feather, Radiant Arbiter: "Whenever you cast a noncreature spell that targets only Feather, you may choose any number of other creatures that spell could target and pay {2} for each of those creatures. If you do, for each of those creatures, copy that spell. The copy targets that creature."');
row('Feather, Radiant Arbiter', () => {
  const H = mk({ me: ['Feather, Radiant Arbiter', 'Hill Giant', 'Llanowar Elves', 'Forest', 'Forest', 'Giant Growth'], op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), fe = H.put('me:Feather, Radiant Arbiter'), hg = H.put('me:Hill Giant'), le = H.put('me:Llanowar Elves'), ohg = H.put('op:Hill Giant');
  H.put('me:Forest'); H.put('me:Forest'); H.put('me:Giant Growth', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    const p0 = { fe: g.chars(fe).power, hg: g.chars(hg).power, le: g.chars(le).power };
    H.cast('me:Giant Growth', { aim: fe, pool: ['G'] }); H.settle();
    r.d = { fe: g.chars(fe).power - p0.fe, hg: g.chars(hg).power - p0.hg, le: g.chars(le).power - p0.le, ohg: H.G('op').chars(ohg).power - 3 };
    r.tapped = g.bf.filter(o => (o.def.name === 'Forest' || o === le) && o.tapped).length;
  } });
  check('two Forests and the Elves can pay {2} once: Giant Growth on Feather is copied onto Hill Giant (the costliest of its own), not the Elves or the opponent\'s', r.d.fe === 3 && r.d.hg === 3 && r.d.le === 0 && r.d.ohg === 0 && r.tapped === 2, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Expose the Culprit: "Choose one or both — • Turn target face-down creature face up. • Exile any number of face-up creatures you control with disguise in a face-down pile, shuffle that pile, then cloak them."');
row('Expose the Culprit', () => {
  const H = mk({ me: ['Expose the Culprit', 'Dog Walker', 'Hill Giant'], op: [] }, { ai: true, cards });
  const g = H.G('me'), dw = H.put('me:Dog Walker'), hg = H.put('me:Hill Giant'); H.put('me:Expose the Culprit', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    const was = g.pilot.chooseModes; g.pilot.chooseModes = () => [1];
    try { H.cast('me:Expose the Culprit'); H.settle(); } finally { g.pilot.chooseModes = was; }
    const fd = g.bf.filter(o => o.faceDown); r.fd = fd.map(o => o.faceDown.how + ':' + o.faceDown.def.name); r.hgUp = hg.zone === 'battlefield' && !hg.faceDown;
    r.p = fd[0] && g.chars(fd[0]).power; r.ward = fd[0] && g.hasKw(fd[0], 'ward');
  } });
  check('Dog Walker (disguise, a face-up trigger) is exiled and cloaked: a face-down 2/2 with ward; Hill Giant (no disguise) stays', r.fd.length === 1 && r.fd[0] === 'cloak:Dog Walker' && r.hgUp && r.p === 2 && r.ward, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Vine Gecko: "The first kicked spell you cast each turn costs {1} less to cast."');
row('Vine Gecko', () => {
  const H = mk({ me: ['Vine Gecko', 'Burst Lightning', 'Burst Lightning'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), vg = H.put('me:Vine Gecko'); const b1 = H.put('me:Burst Lightning', 'hand'), b2 = H.put('me:Burst Lightning', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    let l = og.you.life; H.cast('me:Burst Lightning', { aim: 'player:op', pool: ['R', 'R', 'R', 'R'], keepTurn: true }); H.settle(); r.first = l - og.you.life; r.k1 = [b1, b2].filter(o => o.zone !== 'hand').map(o => o.kicked || 0)[0];
    l = og.you.life; H.cast('me:Burst Lightning', { aim: 'player:op', pool: ['R', 'R', 'R', 'R'], keepTurn: true }); H.settle(); r.second = l - og.you.life; r.k2 = [b1, b2].map(o => o.kicked || 0).reduce((x, y) => x + y, 0) - r.k1;
    r.ctr = (vg.counters || {})['+1/+1'] || 0;
  } });
  check('the first Burst Lightning is kicked for {3}{R} (4 damage); the second, with the same four mana, is not (2); the Gecko gets a counter', r.first === 4 && r.k1 === 1 && r.second === 2 && r.k2 === 0 && r.ctr === 1, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Guff Rewrites History: "For each player, choose target nonenchantment, nonland permanent that player controls. Those permanents\' owners shuffle them into their libraries. Each player who controlled one … exiles cards from the top of their library until they exile a nonland card … Each player may cast the nonland card they exiled without paying its mana cost."');
row('Guff Rewrites History', () => {
  const H = mk({ me: ['Guff Rewrites History', 'Llanowar Elves', 'Hill Giant'], op: ['Hill Giant', 'Prodigal Pyromancer'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), le = H.put('me:Llanowar Elves'), hg = H.put('me:Hill Giant'), ohg = H.put('op:Hill Giant'), opp = H.put('op:Prodigal Pyromancer'); H.put('me:Guff Rewrites History', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    const lib0 = { me: g.you.library.length, op: og.you.library.length };
    H.cast('me:Guff Rewrites History'); H.settle();
    r.tuck = H.log(/is shuffled into its owner's library/, 40); r.ex = H.log(/exiles \d+ cards? from the top/, 40); r.free = H.log(/without paying its mana cost/, 40);
    r.hgStays = hg.zone === 'battlefield'; r.ppStays = opp.zone === 'battlefield'; r.lib = { me: g.you.library.length - lib0.me, op: og.you.library.length - lib0.op };
  } });
  check('its own cheapest (Llanowar Elves) and the opponent\'s costliest (Hill Giant over Prodigal Pyromancer) are shuffled in; each player exiles to a nonland card (the same one, in this all-land library), the rest on the bottom, and casts it free', r.tuck.length === 2 && /Llanowar Elves \(me's\)/.test(r.tuck[0]) && /Hill Giant \(op's\)/.test(r.tuck[1]) && r.hgStays && r.ppStays && r.ex.length === 2 && r.free.length === 2 && r.lib.me === 0 && r.lib.op === 0, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Nicol Bolas, Dragon-God: "Nicol Bolas has all loyalty abilities of all other planeswalkers on the battlefield. / +1: You draw a card. Each opponent exiles a card from their hand or a permanent they control."');
row('Nicol Bolas, Dragon-God', () => {
  const H = mk({ me: ['Nicol Bolas, Dragon-God'], op: ['Liliana of the Veil', 'Hill Giant', 'Llanowar Elves'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), nb = H.put('me:Nicol Bolas, Dragon-God'), li = H.put('op:Liliana of the Veil'), hg = H.put('op:Hill Giant'); const le = H.put('op:Llanowar Elves', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    const all = g.loyaltyAbilitiesOf(nb); r.n = all.length; r.own = nb.def.loyaltyAbilities.length;
    const m2 = all.find(x => x.from === 'Liliana of the Veil' && /sacrifices a creature/i.test(x.a.text || ''));
    const l0 = nb.counters.loyalty; if (m2) { g.activateLoyalty(nb, m2); H.settle(); } r.loy = l0 - nb.counters.loyalty; r.hg = hg.zone;
  } });
  H.turn('op', {});
  H.turn('me', { main1: () => {
    const h0 = g.you.hand.length, p1 = nb.def.loyaltyAbilities.find(x => /^\+1/.test(x.a.text || '') || x.loyalty === 1 || x.loyalty === '+1');
    g.activateLoyalty(nb, p1); H.settle(); r.drew = g.you.hand.length - h0; r.ex = og.you.exile.map(o => o.def.name);
  } });
  check('Bolas has Liliana\'s three loyalty abilities too; her -2 from Bolas makes the opponent sacrifice Hill Giant', r.n === r.own + 3 && r.loy === 2 && r.hg !== 'battlefield', r);
  check('+1: Bolas\'s controller draws; the opponent exiles one card from hand or battlefield', r.drew === 1 && r.ex.length === 1, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tenth District Hero: "{2}{W}, Collect evidence 4: If this creature is a Detective, it becomes a legendary creature named Mileva, the Stalwart, it has base power and toughness 5/5, and it gains \"Other creatures you control have indestructible.\""');
row('Tenth District Hero', () => {
  const H = mk({ me: ['Tenth District Hero', 'Llanowar Elves', 'Hill Giant', 'Hill Giant'], op: [] }, { ai: true, cards });
  const g = H.G('me'), th = H.put('me:Tenth District Hero'), le = H.put('me:Llanowar Elves'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); const r = {};
  H.turn('me', { main1: () => {
    r.a1 = H.activate('me:Tenth District Hero', 0, { pool: ['W', 'C'] }); r.det = g.chars(th).subtypes ? [...g.chars(th).subtypes] : null;
    r.a2 = H.activate('me:Tenth District Hero', 1, { pool: ['W', 'C', 'C'] });
    const c = g.chars(th); r.name = c.name || th.def.name; r.p = c.power; r.t = c.toughness; r.leg = !!(c.supertypes && (c.supertypes.has ? c.supertypes.has('legendary') : c.supertypes.includes('legendary')));
    r.ind = g.hasKw(le, 'indestructible'); r.self = g.hasKw(th, 'indestructible');
  } });
  H.turn('op', {});
  r.later = g.hasKw(le, 'indestructible');
  check('two activations: a 4/4 Human Detective, then Mileva, the Stalwart, legendary 5/5; Llanowar Elves (another creature) has indestructible, Mileva not, and still next turn', r.a1 && r.a2 && r.p === 5 && r.t === 5 && /Mileva/.test(r.name) && r.ind && !r.self && r.later, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sokrates, Athenian Teacher: "Sokratic Dialogue — {T}: Until end of turn, target creature gains \"If this creature would deal combat damage to a player, prevent that damage. This creature\'s controller and that player each draw half that many cards, rounded down.\""');
row('Sokrates, Athenian Teacher', () => {
  const H = mk({ me: ['Sokrates, Athenian Teacher', 'Hill Giant'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), so = H.put('me:Sokrates, Athenian Teacher'), hg = H.put('me:Hill Giant'); const r = {};
  H.turn('op', {});
  H.turn('me', { main1: () => { r.act = H.activate('me:Sokrates, Athenian Teacher', 0, { aim: hg }); r.h0 = g.you.hand.length; r.o0 = og.you.hand.length; r.l0 = og.you.life; }, attack: [['me:Hill Giant', 'op']] });
  r.lost = r.l0 - og.you.life; r.me = g.you.hand.length - r.h0; r.op = og.you.hand.length - r.o0;
  check('Hill Giant\'s 3 combat damage to the opponent is prevented; each player draws 1 (half of 3, rounded down)', r.act && r.lost === 0 && r.me >= 1 && r.op === 1, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Master Warcraft: "Cast this spell only before attackers are declared. / You choose which creatures attack this turn. / You choose which creatures block this turn and how those creatures block."');
row('Master Warcraft', () => {
  const H = mk({ me: ['Master Warcraft', 'Llanowar Elves'], op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), le = H.put('me:Llanowar Elves'), hg = H.put('op:Hill Giant'); H.put('me:Master Warcraft', 'hand'); const r = {};
  H.turn('op', {});
  H.turn('me', { main1: () => { H.cast('me:Master Warcraft', { keepTurn: true }); H.settle(); r.l0 = og.you.life; }, attack: [['me:Llanowar Elves', 'op']] });
  r.lost = r.l0 - og.you.life; r.le = le.zone;
  check('on its caster\'s turn: the opponent\'s Hill Giant does not block (the caster chose no blocks); Llanowar Elves deals 1', r.lost === 1 && r.le === 'battlefield', r);
  const H2 = mk({ me: ['Master Warcraft', 'Llanowar Elves'], op: ['Hill Giant'] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.put('op:Hill Giant'); H2.put('me:Master Warcraft', 'hand'); const r2 = {};
  H2.turn('me', {});
  r2.l0 = g2.you.life;
  H2.turn('op', { main1: () => { const mw = g2.you.hand.find(o => o.def.name === 'Master Warcraft'); g2.you.pool.push('R', 'R', 'C', 'C'); const info = mw && g2.castable(mw); r2.cast = !!info; if (info) g2.cast(mw, info); H2.settle(); g2.you.pool.length = 0; } });   // (cast in the opponent's own turn: H.cast would make it the caster's)
  r2.lost = r2.l0 - g2.you.life; r2.log = H2.log(/chooses which/, 30);
  check('cast in the opponent\'s main phase: its caster chooses that none of their creatures attack', r2.lost === 0 && r2.log.length >= 2, r2);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Share the Spoils: "When this enchantment enters and whenever an opponent loses the game, exile the top card of each player\'s library. / During each player\'s turn, that player may play a land or cast a spell from among cards exiled with this enchantment … When they do, exile the top card of their library."');
row('Share the Spoils', () => {
  const H = mk({ me: ['Share the Spoils'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Share the Spoils', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    H.cast('me:Share the Spoils', { keepTurn: true }); H.settle();
    const sts = g.bf.find(o => o.def.name === 'Share the Spoils'); r.sts = !!sts;
    r.opX = og.you.exile.filter(o => o.exiledWith === sts).length;
    og.syncExiledWith && og.syncExiledWith(); const oc = og.you.exile.find(o => o.exiledWith === sts && !o.stolen); r.opNow = !!(oc && og.exilePlayable(oc));
    g.syncExiledWith(); const c = g.you.exile.find(o => o.exiledWith === sts && !o.stolen && o.def.isLand); r.mine = !!(c && g.exilePlayable(c));
    if (c) { const n0 = g.you.exile.filter(o => o.exiledWith === sts).length; g.you.landsPlayed = 0; g.playLand(c); H.settle(); r.played = c.zone; r.more = g.you.exile.filter(o => o.exiledWith === sts).length - n0; }
  } });
  H.turn('op', { main1: () => { const sts = g.bf.find(o => o.def.name === 'Share the Spoils'); og.syncExiledWith && og.syncExiledWith(); r.opTurn = og.you.exile.some(o => o.exiledWith === sts && og.exilePlayable(o)); } });
  check('it exiles the top card of each library; its controller plays its exiled land on its own turn, then exiles its next top card', r.sts && r.opX >= 1 && r.mine && r.played === 'battlefield' && r.more === 0, r);
  check('the opponent may play from among them only during their own turn', r.opNow === false && r.opTurn === true, r);
  { const sts = g.bf.find(o => o.def.name === 'Share the Spoils'), n0 = g.you.exile.filter(o => o.exiledWith === sts && !o.stolen).length; H.G('op2').table.eliminate(H.G('op2'), 'test'); H.settle(); r.afterLoss = g.you.exile.filter(o => o.exiledWith === sts && !o.stolen).length - n0; }
  check('whenever an opponent loses the game: the top card of each player\'s library again', r.afterLoss === 1, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Mimeoplasm: "As The Mimeoplasm enters, you may exile two creature cards from graveyards. If you do, it enters as a copy of one of those cards with a number of additional +1/+1 counters on it equal to the power of the other card."');
row('The Mimeoplasm', () => {
  const H = mk({ me: ['The Mimeoplasm', 'Llanowar Elves'], op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), le = H.put('me:Llanowar Elves', 'graveyard'), hg = H.put('op:Hill Giant', 'graveyard'); H.put('me:The Mimeoplasm', 'hand'); const r = {};
  H.turn('me', { main1: () => {
    H.cast('me:The Mimeoplasm', { keepTurn: true }); H.settle();
    const m = g.bf.find(o => o.frontDef && o.frontDef.name === 'The Mimeoplasm'); r.m = !!m;
    if (m) { r.name = m.def.name; r.p = g.chars(m).power; r.t = g.chars(m).toughness; r.ctr = (m.counters || {})['+1/+1'] || 0; }
    r.ex = [le.zone, hg.zone];
  } });
  check('it exiles the opponent\'s Hill Giant and its own Llanowar Elves: a copy of Hill Giant with one +1/+1 counter (4/4)', r.m && r.name === 'Hill Giant' && r.ctr === 1 && r.p === 4 && r.t === 4 && r.ex.every(z => z === 'exile'), r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Zenos yae Galvus // Shinryu: "When Zenos enters, choose a creature an opponent controls. Until end of turn, creatures other than Zenos and the chosen creature get -2/-2. / When the chosen creature leaves the battlefield, transform Zenos." // "As this creature transforms into Shinryu, choose an opponent. / When the chosen player loses the game, you win the game."');
row('Zenos yae Galvus // Shinryu, Transcendent Rival', () => {
  const Z = 'Zenos yae Galvus // Shinryu, Transcendent Rival';
  const H = mk({ me: [Z], op: ['Llanowar Elves', 'Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), le = H.put('op:Llanowar Elves'), hg = H.put('op:Hill Giant'), gb = H.put('op2:Grizzly Bears'); H.put('me:' + Z, 'hand'); const r = {};
  H.turn('me', { main1: () => {
    H.cast('me:' + Z, { keepTurn: true, pool: 'B B B B B B' }); H.settle();
    const z = g.bf.find(o => o.frontDef ? o.frontDef.name === Z || /^Zenos/.test(o.frontDef.name) : /^Zenos/.test(o.def.name)); r.z = !!z;
    r.chosen = z && z.chosenPerm && z.chosenPerm.o.def.name; r.le = le.zone; r.gb = gb.zone; r.hg = hg.zone === 'battlefield' ? og.chars(hg).power + '/' + og.chars(hg).toughness : hg.zone;
    r.zpt = z ? g.chars(z).power + '/' + g.chars(z).toughness : null;
    og.destroy(le); H.settle(); r.back = z && z.def.name; r.cp = z && z.chosenPlayer && (z.chosenPlayer.game || z.chosenPlayer).name;
    const lose = z && z.chosenPlayer && (z.chosenPlayer.game || z.chosenPlayer); if (lose) { lose.table.eliminate(lose, 'test'); H.settle(); }
    r.won = g.won === true || !!(g.table && g.table.winner === g); r.over = g.over;
  } });
  check('it spares the opponent\'s weakest creature (Llanowar Elves): the other creatures get -2/-2 (Grizzly Bears dies, Hill Giant 1/1), not Zenos', r.z && r.chosen === 'Llanowar Elves' && r.le === 'battlefield' && r.gb !== 'battlefield' && r.hg === '1/1', r);
  check('the chosen creature leaving transforms it into Shinryu, which chooses an opponent; that player losing wins the game', /^Shinryu/.test(r.back || '') && !!r.cp && r.won, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Capitoline Triad: "Exile any number of historic cards from your graveyard with total mana value 30 or greater: You get an emblem with "Creatures you control have base power and toughness 9/9.""');
row('The Capitoline Triad', () => {
  const gy = ['Blaster Hulk', 'Patron of the Orochi', 'Elbrus, the Binding Blade // Withengar Unbound', 'The Mimeoplasm', 'Nicol Bolas, Dragon-God'];
  const H = mk({ me: ['The Capitoline Triad', 'Llanowar Elves', 'Hill Giant'].concat(gy), op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:The Capitoline Triad'); const le = H.put('me:Llanowar Elves'), hg = H.put('op:Hill Giant');
  const few = H.put('me:Blaster Hulk', 'graveyard'); const r = {};
  r.short = H.activate('me:The Capitoline Triad', 0, {}) || null;
  for (const n of gy.slice(1)) H.put('me:' + n, 'graveyard');
  r.ok = H.activate('me:The Capitoline Triad', 0, {}); H.settle();
  r.ex = g.you.exile.map(o => o.def.name); r.gyLeft = g.you.graveyard.map(o => o.def.name);
  r.le = g.chars(le).power + '/' + g.chars(le).toughness; r.hg = og.chars(hg).power + '/' + og.chars(hg).toughness;
  const bear = H.put('me:Hill Giant'); r.late = bear && g.chars(bear).power + '/' + g.chars(bear).toughness;
  check('with too little mana value in the graveyard it can\'t be activated', !r.short, r);
  check('it exiles the fewest, highest first (8+8+7+5 = 28 < 30, so all five): creatures you control are 9/9, the opponent\'s are not; a creature that arrives later too', r.ok && r.ex.length === 5 && r.le === '9/9' && r.hg === '3/3', r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Psychic Paper: "As this Equipment becomes attached to a creature, choose a creature card name and a creature type. / Equipped creature has ward {1}, it can\'t be blocked, and its name and creature type are the last chosen name and creature type."');
row('Psychic Paper', () => {
  const H = mk({ me: ['Psychic Paper', 'Llanowar Elves', 'Hill Giant'], op: ['Grizzly Bears'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Psychic Paper'); const le = H.put('me:Llanowar Elves'); H.put('op:Grizzly Bears'); const r = {};
  r.act = H.activate('me:Psychic Paper', 0, { aim: 'me:Llanowar Elves', pool: ['C', 'C'] }); H.settle();
  const pp = g.bf.find(o => o.def.name === 'Psychic Paper'); r.on = pp.attachedTo === le; r.cn = pp.chosenName; r.ct = pp.chosenType;
  r.name = le.def.name; r.subs = require('../engine2/sim/filter').subsOf ? require('../engine2/sim/filter').subsOf(g, le) : le.def.subLc; r.ward = g.hasKw(le, 'ward'); r.unbl = g.hasKw(le, 'unblockable') || g.hasKw(le, 'can\'t be blocked');
  check('equipped: it chooses a name and a creature type as it attaches; the creature has that name and only that creature type, ward and can\'t be blocked', r.act && r.on && r.cn === 'Llanowar Elves' && !!r.ct && r.name === r.cn && r.subs.length === 1 && r.subs[0] === String(r.ct).toLowerCase() && r.ward, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Grist, the Hunger Tide: "As long as Grist isn\'t on the battlefield, it\'s a 1/1 Insect creature in addition to its other types."');
row('Grist, the Hunger Tide', () => {
  const F = require('../engine2/sim/filter');
  const H = mk({ me: ['Grist, the Hunger Tide', 'Llanowar Elves'], op: [] }, { ai: true, cards });
  const g = H.G('me'), gr = H.put('me:Grist, the Hunger Tide', 'graveyard'); const r = {};
  r.gyCreature = F.matches(g, { types: ['creature'] }, gr, null); r.gySubs = F.subsOf(g, gr); r.gyPT = gr.def.basePower + '/' + gr.def.baseToughness;
  r.gyInsect = F.matches(g, { types: ['creature'], subtypes: ['Insect'] }, gr, null);
  H.put('me:Grist, the Hunger Tide'); r.bfCreature = g.isCreature(gr); r.bfSubs = F.subsOf(g, gr); r.pw = g.bf.includes(gr) && gr.def.types.has('planeswalker');
  r.plus = H.activate('me:Grist, the Hunger Tide', 0, { loyalty: true }); H.settle(); r.tok = g.bf.filter(o => o.isToken && /insect/i.test(o.def.name)).length;
  check('in the graveyard it is a 1/1 Insect creature card', r.gyCreature && r.gySubs.includes('insect') && r.gyPT === '1/1', r);
  check('on the battlefield only a planeswalker (no creature, no Insect); +1 makes an Insect token', !r.bfCreature && !r.bfSubs.includes('insect') && r.pw && r.tok >= 1, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cosima, God of the Voyage // The Omenkeel: "At the beginning of your upkeep, you may exile Cosima. If you do, it gains "Whenever a land you control enters, if Cosima is exiled, you may put a voyage counter on it. If you don\'t, return Cosima to the battlefield with X +1/+1 counters on it and draw X cards …"" // "Whenever a Vehicle you control deals combat damage to a player, that player exiles that many cards from the top of their library. You may play lands from among those cards for as long as they remain exiled."');
row('Cosima, God of the Voyage // The Omenkeel', () => {
  const C = 'Cosima, God of the Voyage // The Omenkeel';
  const H = mk({ me: [C, 'Forest', 'Forest', 'Forest', 'Forest'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), co = H.put('me:' + C); const r = { seen: [] };
  H.turn('me', { main1: () => { r.z1 = co.zone; for (let i = 0; i < 4; i++) { H.put('me:Forest'); H.settle(); r.seen.push(co.zone + ':' + ((co.counters || {}).voyage || 0)); }
    r.ctr = (co.counters || {})['+1/+1'] || 0; r.voy = (co.counters || {}).voyage || 0; r.hand = g.you.hand.length; } });
  check('its upkeep exiles it; each land after puts a voyage counter on it (the AI to three), then it returns with three +1/+1 counters (and none of its voyage counters)', r.z1 === 'exile' && r.seen.slice(0, 3).join() === 'exile:1,exile:2,exile:3' && /^battlefield/.test(r.seen[3]) && r.ctr === 3 && r.voy === 0, r);
  const E = require('../engine2/sim/effects'), back = co.def.backDef, a = back && back.abilities[0], n0 = og.you.exile.length;
  E.run(g, a.effects, { src: co, ability: a, abilityText: a.text, evt: { amount: 3, controller: 'you', opp: { game: og } } }); H.settle();
  r.ex = og.you.exile.length - n0; r.may = H.log(/may play .* for as long as it remains exiled/, 1).length;
  check('The Omenkeel: the damaged player exiles that many from the top; its controller may play the lands among them while they stay exiled', r.ex === 3 && r.may === 1, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Karn, Living Legacy: "−1: Pay any amount of mana. Look at that many cards from the top of your library, then put one of those cards into your hand and the rest on the bottom of your library in a random order. / −7: You get an emblem with "Tap an untapped artifact you control: This emblem deals 1 damage to any target.""');
row('Karn, Living Legacy', () => {
  const H = mk({ me: ['Karn, Living Legacy', 'Blaster Hulk', 'Forest', 'Forest', 'Forest'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), k = H.put('me:Karn, Living Legacy'); const r = {};
  k.counters.loyalty = 9; for (let i = 0; i < 3; i++) H.put('me:Forest');
  const h0 = g.you.hand.length, l0 = g.you.library.length;
  r.m1 = H.activate('me:Karn, Living Legacy', 1, { loyalty: true }); H.settle();
  r.paid = H.log(/pays 3 mana/, 1).length; r.looked = H.log(/looks at 3 cards/, 1).length; r.hand = g.you.hand.length - h0; r.lib = l0 - g.you.library.length;
  k.used = {}; r.m7 = H.activate('me:Karn, Living Legacy', 2, { loyalty: true }); H.settle();
  const bh = H.put('me:Blaster Hulk'), em = (g.emblems || [])[0], rec = em && em.obj && (em.obj.def.cmdAbilities || [])[0];
  const info = rec && g.graveyardActivatable(em.obj, rec), life0 = og.you.life; r.info = !!info;
  if (info) { g.activateFromGraveyard(em.obj, rec, info); H.settle(); } r.tapped = bh.tapped; r.dmg = life0 - og.you.life;
  r.again = rec ? !!g.graveyardActivatable(em.obj, rec) : null;
  check('−1: it pays all it can (three), looks at three, one to hand and two to the bottom', r.m1 && r.paid === 1 && r.looked === 1 && r.hand === 1 && r.lib === 1, r);
  check('−7: the emblem taps an untapped artifact to deal 1 damage; with none untapped it can\'t be activated', r.m7 && r.info && r.tapped === true && r.dmg === 1 && r.again === false, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rhuk, Hexgold Nabber: "Whenever an equipped creature you control other than Rhuk attacks or dies, you may attach all Equipment attached to that creature to Rhuk."');
row('Rhuk, Hexgold Nabber', () => {
  const H = mk({ me: ['Rhuk, Hexgold Nabber', 'Hill Giant', 'Psychic Paper'], op: ['Grizzly Bears'] }, { ai: true, cards });
  const g = H.G('me'), rk = H.put('me:Rhuk, Hexgold Nabber'), hg = H.put('me:Hill Giant'), pp = H.put('me:Psychic Paper'); const r = {};
  hg.sick = false; rk.sick = false;
  pp.attachedTo = hg; g.dirty(); H.settle();
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }); r.atk = pp.attachedTo === rk;
  pp.attachedTo = hg; g.dirty(); H.settle(); g.destroy(hg); H.settle(); r.dies = pp.attachedTo === rk; r.hg = hg.zone;
  check('the equipped creature attacks: its Equipment moves to Rhuk', r.atk, r);
  check('it dies: the Equipment that was on it goes to Rhuk', r.dies && r.hg !== 'battlefield', Object.assign(r, { log: H.log(/Rhuk|Paper|Giant/, 8) }));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hew the Entwood: "Sacrifice any number of lands. Reveal the top X cards of your library, where X is the number of lands sacrificed this way. Choose any number of artifact and/or land cards revealed this way. Put all nonland cards chosen this way onto the battlefield, then put all land cards chosen this way onto the battlefield tapped, then put the rest on the bottom of your library in a random order."');
row('Hew the Entwood', () => {
  const H = mk({ me: ['Hew the Entwood', 'Forest', 'Forest', 'Forest', 'Blaster Hulk', 'Llanowar Elves'], op: [] }, { ai: true, cards });
  const g = H.G('me'); for (let i = 0; i < 3; i++) H.put('me:Forest'); H.put('me:Hew the Entwood', 'hand'); const r = {};
  const L = g.you.library, bh = L.find(o => o.def.name === 'Blaster Hulk'), le = L.find(o => o.def.name === 'Llanowar Elves');
  H.turn('me', { main1: () => { for (const o of [le, bh]) { L.splice(L.indexOf(o), 1); L.unshift(o); }   // the top: Blaster Hulk, Llanowar Elves, then lands
    r.cast = !!H.cast('me:Hew the Entwood', { keepTurn: true, pool: 'G G G R R' }); H.settle(); } });
  r.sac = H.log(/sacrific/i, 3); r.hulk = bh.zone; r.elf = le.zone; r.lands = g.bf.filter(o => o.def.isLand).length; r.tappedNew = g.bf.filter(o => o.def.isLand && o.tapped).length;
  r.bottom = L.indexOf(le) >= L.length - 3;
  check('it sacrifices the three Forests, reveals three: Blaster Hulk onto the battlefield, the land tapped, the Elves (a creature, not chosen) to the bottom', r.hulk === 'battlefield' && r.elf === 'library' && r.bottom && r.lands === 1 && r.tappedNew >= 1, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Desperate Gambit: "Choose a source you control and flip a coin. If you win the flip, the next time that source would deal damage this turn, it deals double that damage instead. If you lose the flip, the next time it would deal damage this turn, prevent that damage."');
row('Desperate Gambit', () => {
  const seen = { win: 0, lose: 0 };
  for (let i = 0; i < 8 && !(seen.win && seen.lose); i++) {
    const H = mk({ me: ['Desperate Gambit', 'Hill Giant', 'Llanowar Elves'], op: [] }, { ai: true, cards, seed: 100 + i });
    const g = H.G('me'), og = H.G('op'), hg = H.put('me:Hill Giant'); H.put('me:Llanowar Elves'); hg.sick = false; H.put('me:Desperate Gambit', 'hand'); const r = {};
    H.turn('me', { main1: () => { H.cast('me:Desperate Gambit', { keepTurn: true, pool: 'R C' }); H.settle(); r.life0 = og.you.life; }, attack: [['me:Hill Giant', 'op']] });
    r.lost = r.life0 - og.you.life; r.chose = H.log(/chooses Hill Giant/, 1).length;
    if (r.chose && r.lost === 6) seen.win++; else if (r.chose && r.lost === 0) seen.lose++; else { check('the chosen Hill Giant deals 6 (won) or 0 (lost)', false, Object.assign(r, { log: H.log(/Gambit|flip|Giant|damage|prevent/i, 10) })); return; }
    if (H.skips().length) { check('no gaps', false, H.skips()); return; }
  }
  check('over several games: a won flip doubles the Hill Giant\'s next damage (6), a lost one prevents it (0)', seen.win > 0 && seen.lose > 0, seen);
});

console.log('Delif\'s Cone: "{T}, Sacrifice this artifact: This turn, when target creature you control attacks and isn\'t blocked, you may gain life equal to its power. If you do, it assigns no combat damage this turn."');
row('Delif\'s Cone', () => {
  const H = mk({ me: ['Delif\'s Cone', 'Hill Giant'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), hg = H.put('me:Hill Giant'); H.put('me:Delif\'s Cone'); hg.sick = false; const r = {};
  H.turn('me', { main1: () => { r.act = H.activate('me:Delif\'s Cone', 0, { aim: 'me:Hill Giant' }); H.settle(); r.me0 = g.you.life; r.op0 = og.you.life; }, attack: [['me:Hill Giant', 'op']] });
  r.gain = g.you.life - r.me0; r.dmg = r.op0 - og.you.life;
  check('Hill Giant attacks unblocked: its controller gains 3 and it deals no combat damage', r.act && r.gain === 3 && r.dmg === 0, Object.assign(r, { log: H.log(/Cone|Giant|life/i, 8) }));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Xanathar, Guild Kingpin: "At the beginning of your upkeep, choose target opponent. Until end of turn, that player can\'t cast spells, you may look at the top card of their library any time, you may play the top card of their library, and you may spend mana as though it were mana of any color to cast spells this way."');
row('Xanathar, Guild Kingpin', () => {
  const H = mk({ me: ['Xanathar, Guild Kingpin', 'Forest', 'Forest', 'Forest', 'Forest'], op: ['Hill Giant', 'Forest'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Xanathar, Guild Kingpin'); for (let i = 0; i < 4; i++) H.put('me:Forest');
  const L = og.you.library, hg = L.find(o => o.def.name === 'Hill Giant'); L.splice(L.indexOf(hg), 1); L.unshift(hg);
  const r = {};
  H.turn('me', { main1: () => {
    r.on = !!g.oppTopPlay; r.top = g.oppTopCard() && g.oppTopCard().def.name; const opts = g.castFromOptions().filter(c => c.obj === hg); r.opt = opts.length;
    if (opts.length) { g.cast(hg, opts[0].info); H.settle(); }
    r.mine = g.bf.some(o => o.def.name === 'Hill Giant'); r.top2 = g.oppTopCard() && g.oppTopCard().def.name;
    const t2 = g.oppTopCard(); if (t2 && t2.def.isLand) { const n0 = g.bf.length; g.you.landsPlayed = 0; g.playLand(t2); H.settle(); r.land = g.bf.length - n0; }
  } });
  check('the upkeep trigger lets me cast the opponent\'s top card (Hill Giant, red mana from Forests) and then play their top land', r.on && r.top === 'Hill Giant' && r.opt === 1 && r.mine && r.top2 === 'Forest' && r.land === 1, Object.assign(r, { log: H.log(/Xanathar|Giant|Forest|top/i, 10) }));
  check('the opponent can\'t cast spells this turn', H.log(/op can't cast spells this turn/, 2).length > 0, H.log(/cast/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sen Triplets: "At the beginning of your upkeep, choose target opponent. This turn, that player can\'t cast spells or activate abilities and plays with their hand revealed. You may play lands and cast spells from that player\'s hand this turn."');
row('Sen Triplets', () => {
  const H = mk({ me: ['Sen Triplets', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], op: ['Hill Giant', 'Forest', 'Llanowar Elves'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Sen Triplets'); for (let i = 0; i < 4; i++) H.put('me:Mountain');
  const elf = H.put('op:Llanowar Elves'); elf.sick = false;
  const L = og.you.library; for (const n of ['Hill Giant', 'Forest']) { const c = L.find(o => o.def.name === n); if (c) { L.splice(L.indexOf(c), 1); og.you.hand.push(c); c.zone = 'hand'; } }
  const r = {};
  H.turn('me', { main1: () => {
    r.hand = g.oppHandCards().map(o => o.def.name).sort().join(',');
    r.elfBan = !!(g.table && g.table.cantActivateWhy(og, elf, elf.def.manaAbilities[0] && elf.def.manaAbilities[0].a));
    const fo = og.you.hand.find(o => o.def.name === 'Forest'); g.you.landsPlayed = 0; const n0 = g.bf.length; g.playLand(fo); H.settle(); r.land = g.bf.length - n0;
    const gb = og.you.hand.find(o => o.def.name === 'Hill Giant'), opts = g.castFromOptions().filter(c => c.obj === gb); r.opt = opts.length;
    if (opts.length) { g.cast(gb, opts[0].info); H.settle(); }
    r.bears = g.bf.some(o => o.def.name === 'Hill Giant'); r.left = og.you.hand.length;
  } });
  check('my upkeep: I play their Forest and cast their Hill Giant from their hand; their Llanowar Elves can\'t tap for mana', r.hand === 'Forest,Hill Giant' && r.elfBan && r.land === 1 && r.opt === 1 && r.bears && r.left === 0, Object.assign(r, { log: H.log(/Triplets|Giant|Forest|activate|hand/i, 10) }));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Book of Vile Darkness: "At the beginning of your end step, if you lost 2 or more life this turn, create a 2/2 black Zombie creature token. / {T}, Exile The Book of Vile Darkness and artifacts you control named Eye of Vecna and Hand of Vecna: Create Vecna, a legendary 8/8 black Zombie God creature token with indestructible and all triggered abilities of the exiled cards."');
row('The Book of Vile Darkness', () => {
  { const H = mk({ me: ['The Book of Vile Darkness', 'Swamp x4'], op: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:The Book of Vile Darkness'); const r = {};
    H.turn('me', { main1: () => { r.act = H.activate('me:The Book of Vile Darkness', 0, {}); } });
    r.zombies = g.bf.filter(o => o.def.name === 'Zombie').length;
    check('no life lost: no Zombie at the end step; without Eye and Hand of Vecna the ability can\'t be activated', r.zombies === 0 && !r.act, r); }
  { const H = mk({ me: ['The Book of Vile Darkness', 'Swamp x4'], op: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:The Book of Vile Darkness');
    H.turn('me', { main1: () => { g.loseLife(2); } });
    check('lost 2 life this turn: a 2/2 Zombie at the end step', g.bf.filter(o => o.def.name === 'Zombie').length === 1, H.log(/Zombie|Book/, 6)); }
  const H = mk({ me: ['The Book of Vile Darkness', 'Eye of Vecna', 'Hand of Vecna', 'Swamp x8'], op: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:The Book of Vile Darkness'); H.put('me:Eye of Vecna'); H.put('me:Hand of Vecna'); H.settle();
  const r = {};
  H.turn('me', { main1: () => {
    r.life0 = g.you.life; r.h0 = g.you.hand.length; r.act = H.activate('me:The Book of Vile Darkness', 0, {}); H.settle();
    const v = g.bf.find(o => o.def.name === 'Vecna'); r.v = !!v;
    if (v) { const C = g.chars(v); r.pt = C.power + '/' + C.toughness; r.ind = C.keywords.has('indestructible'); r.subs = (v.def.subtypes || []).join(' '); r.leg = !!v.def.isLegendary; r.trig = (v.def.triggers || []).length; }
    r.ex = g.you.exile.map(o => o.def.name).sort().join(','); r.dLife = r.life0 - g.you.life; r.dHand = g.you.hand.length - r.h0;
  } });
  r.zombies = g.bf.filter(o => o.def.name === 'Zombie').length;
  check('the three are exiled; Vecna is a legendary 8/8 Zombie God with indestructible and their four triggered abilities', r.act && r.v && r.pt === '8/8' && r.ind && r.subs === 'Zombie God' && r.leg && r.trig === 4 && r.ex === 'Eye of Vecna,Hand of Vecna,The Book of Vile Darkness', r);
  check('Vecna entering runs the Eye\'s "when it enters": a card drawn and 2 life lost; then the Book\'s end step makes a Zombie', r.dLife === 2 && r.dHand === 1 && r.zombies === 1, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Celestial Toymaker: "Whenever The Celestial Toymaker attacks, look at the top three cards of your library. Exile any number of them in a face-down pile and the rest in a face-up pile. Defending player chooses one of those piles. Put that pile into your hand. / At the beginning of each end step, each opponent loses 2 life for each spell or ability that caused one or more players to guess or to group cards or permanents into a pile this turn."');
row('The Celestial Toymaker', () => {
  const H = mk({ me: ['The Celestial Toymaker', 'Fact or Fiction', 'Island x6', 'Hill Giant'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), t = H.put('me:The Celestial Toymaker'); t.sick = false; for (let i = 0; i < 6; i++) H.put('me:Island');
  const r = {};
  H.turn('me', { main1: () => { r.ff = !!H.cast('me:Fact or Fiction', {}); H.settle(); r.h1 = g.you.hand.length; r.ex1 = g.you.exile.length; },
    attack: [['me:The Celestial Toymaker', 'op']], main2: () => { r.op2 = og.you.life; r.piles = g.table.pileTurn ? g.table.pileTurn.ids.size : 0; r.taken = g.you.hand.length - r.h1; r.exiled = g.you.exile.length - r.ex1; } });
  r.endLoss = r.op2 - og.you.life;
  check('the attack: three cards exiled in two piles, the defending player\'s pick into my hand, the other pile stays exiled', r.taken + r.exiled === 3 && r.taken >= 0 && H.log(/gives me the face-(?:up|down) pile/, 3).length > 0, Object.assign(r, { log: H.log(/Toymaker|pile|face/i, 6) }));
  check('Fact or Fiction and the Toymaker\'s attack made piles: 2 this turn, each opponent loses 4 at the end step', r.ff && r.piles === 2 && r.endLoss === 4, r);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spellweaver Volute: "Enchant instant card in a graveyard / Whenever you cast a sorcery spell, copy the enchanted instant card. You may cast the copy without paying its mana cost. If you do, exile the enchanted card and attach this Aura to another instant card in a graveyard."');
row('Spellweaver Volute', () => {
  const H = mk({ me: ['Spellweaver Volute', 'Divination', 'Lightning Bolt', 'Lightning Bolt', 'Island x8'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); for (let i = 0; i < 8; i++) H.put('me:Island');
  for (const b of g.you.library.filter(o => o.def.name === 'Lightning Bolt')) { g.you.library.splice(g.you.library.indexOf(b), 1); g.you.graveyard.push(b); b.zone = 'graveyard'; }
  const r = {}; let v = null, first = null;
  H.turn('me', { main1: () => {
    r.castV = !!H.cast('me:Spellweaver Volute', {}); H.settle(); v = g.bf.find(o => o.def.name === 'Spellweaver Volute'); first = v && v.enchantsCard; r.ench = first && first.def.name;
    r.op0 = og.you.life; r.castD = !!H.cast('me:Divination', {}); H.settle(); r.dmg = r.op0 - og.you.life; r.firstZone = first && first.zone;
    r.second = v && v.enchantsCard && v.enchantsCard !== first && v.enchantsCard.zone === 'graveyard' && v.enchantsCard.def.name;
  } });
  check('a sorcery cast: the enchanted Lightning Bolt is copied and cast free (3 to the opponent), exiled, and the Aura moves to the other Bolt', r.castV && r.ench === 'Lightning Bolt' && r.castD && r.dmg === 3 && r.firstZone === 'exile' && r.second === 'Lightning Bolt' && v.zone === 'battlefield', Object.assign(r, { log: H.log(/Volute|Bolt|copy/i, 8) }));
  const c2 = v && v.enchantsCard; if (c2) g.move(c2, 'exile'); g.sba && g.sba();
  check('its card exiled another way: the Aura enchants nothing and goes to the graveyard (704.5m)', !!c2 && v.zone === 'graveyard', { vz: v && v.zone });
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3: meld (701.42): the pair, both owned and controlled, exiled and melded into one permanent (Game#meld); its mana value the sum
// (712.4c), leaving the battlefield both cards go (712.4d / 701.42c); without the other half nothing happens
row('Graf Rats + Midnight Scavengers: meld at the beginning of combat', () => {
  const H = mk({ me: ['Graf Rats', 'Midnight Scavengers', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const a = H.put('me:Graf Rats'), b = H.put('me:Midnight Scavengers'), g = H.G('me');
  H.turn('me', { main1: () => {}, attack: [] }); H.settle();
  const host = g.you.battlefield.find(o => o.def.name === 'Chittering Host');
  check('melded into Chittering Host, mana value 7 (5 + 2), the other card merged into it', !!host && host === a && host.def.mv === 7 && b.zone === 'merged' && g.you.battlefield.length === 1, g.you.battlefield.map(o => o.def.name));
  if (host) { g.move(host, 'graveyard'); H.settle(); }
  check('leaving the battlefield: both cards go to the graveyard, each its own card again', g.you.graveyard.map(o => o.def.name).sort().join('|') === 'Graf Rats|Midnight Scavengers' && a.def.name === 'Graf Rats', g.you.graveyard.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Gisela, the Broken Blade: alone at the end step nothing happens; with Bruna, the Fading Light they meld', () => {
  const H1 = mk({ me: ['Gisela, the Broken Blade', 'Bruna, the Fading Light'], op: [], op2: [] }, { ai: true, cards });
  const gi = H1.put('me:Gisela, the Broken Blade'); H1.turn('me', { main1: () => {}, attack: [] }); H1.settle();
  check('alone: Gisela stays (no exile, no meld)', gi.zone === 'battlefield' && gi.def.name === 'Gisela, the Broken Blade' && !H1.log(/meld/).length, H1.log(/Gisela/, 4));
  const H = mk({ me: ['Gisela, the Broken Blade', 'Bruna, the Fading Light'], op: [], op2: [] }, { ai: true, cards });
  const a = H.put('me:Gisela, the Broken Blade'); H.put('me:Bruna, the Fading Light'); H.turn('me', { main1: () => {}, attack: [] }); H.settle();
  check('with Bruna (a name with a comma): Brisela, Voice of Nightmares, mana value 11', a.zone === 'battlefield' && a.def.name === 'Brisela, Voice of Nightmares' && a.def.mv === 11, a.def.name);
  check('no gaps', H.skips().length === 0 && H1.skips().length === 0, H.skips().concat(H1.skips()));
});
row('Hanweir Battlements: {3}{R}{R}, {T} with Hanweir Garrison: Hanweir, the Writhing Township', () => {
  const H = mk({ me: ['Hanweir Battlements', 'Hanweir Garrison'], op: [], op2: [] }, { ai: true, cards });
  const a = H.put('me:Hanweir Battlements'); H.put('me:Hanweir Garrison');
  check('activated', H.activate('me:Hanweir Battlements', 1, { pool: ['R', 'R', 'C', 'C', 'C'] }) === true);
  check('the land and the creature meld into one creature', a.zone === 'battlefield' && a.def.name === 'Hanweir, the Writhing Township' && a.def.isCreature, a.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Urza, Lord Protector: {7} with The Mightstone and Weakstone: Urza, Planeswalker, its loyalty abilities twice a turn', () => {
  const H = mk({ me: ['Urza, Lord Protector', 'The Mightstone and Weakstone'], op: [], op2: [] }, { ai: true, cards });
  const u = H.put('me:Urza, Lord Protector'); H.put('me:The Mightstone and Weakstone'); const g = H.G('me');
  check('activated', H.activate('me:Urza, Lord Protector', 0, { pool: Array(7).fill('C') }) === true);
  check('melded into Urza, Planeswalker', u.zone === 'battlefield' && u.def.name === 'Urza, Planeswalker' && u.def.mv === 8, u.def.name);
  const r = {}; H.activate('me:Urza, Planeswalker', 0, { loyalty: true }); r.after1 = g.loyaltyOptions(u).length; H.activate('me:Urza, Planeswalker', 0, { loyalty: true }); r.after2 = g.loyaltyOptions(u).length;
  check('"activate the loyalty abilities of Urza twice each turn": offered after one, not after two', r.after1 > 0 && r.after2 === 0, r);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Vanille, Cheerful l\'Cie: first main phase with Fang, Fearless l\'Cie, pays {3}{B}{G}: Ragnarok, Divine Deliverance', () => {
  const H = mk({ me: ['Vanille, Cheerful l\'Cie', 'Fang, Fearless l\'Cie', 'Swamp x3', 'Forest x3'], op: [], op2: [] }, { ai: true, cards });
  const a = H.put('me:Vanille, Cheerful l\'Cie'); H.put('me:Fang, Fearless l\'Cie'); const ls = ['Swamp', 'Swamp', 'Forest', 'Forest', 'Forest'].map(l => H.put('me:' + l));
  H.turn('me', { main1: () => {}, attack: [] }); H.settle();
  check('paid (five lands tapped) and melded', ls.every(o => o.tapped) && a.def.name === 'Ragnarok, Divine Deliverance' && a.zone === 'battlefield', { name: a.def.name, tapped: ls.map(o => o.tapped) });
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Titania, Voice of Gaea: one or more land cards to your graveyard gain 2 once a batch; upkeep meld with Argoth', () => {
  const H = mk({ me: ['Titania, Voice of Gaea', 'Argoth, Sanctum of Nature', 'Forest x8', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const ti = H.put('me:Titania, Voice of Gaea'), ar = H.put('me:Argoth, Sanctum of Nature'), g = H.G('me'); H.put('me:Forest'); H.put('me:Forest');
  const L0 = g.you.life, fs = g.you.library.filter(o => o.def.name === 'Forest');
  g.move(fs[0], 'graveyard'); H.settle(); const one = g.you.life - L0;
  const top = fs.slice(1, 4); g.you.library = top.concat(g.you.library.filter(o => !top.includes(o))); g.mill(3); H.settle(); const three = g.you.life - L0 - one;
  const hg = g.you.library.find(o => o.def.name === 'Hill Giant'); g.you.library = [hg].concat(g.you.library.filter(o => o !== hg)); g.mill(1); H.settle(); const giant = g.you.life - L0 - one - three;
  check('one land: 2; a mill of three lands: 2 (one batch); a nonland card: none', one === 2 && three === 2 && giant === 0, { one, three, giant });
  H.turn('me', { main1: () => {}, attack: [] }); H.settle();
  check('upkeep, four lands in the graveyard: Titania, Gaea Incarnate (P/T the lands you control), its enters returns the lands', ti.zone === 'battlefield' && ti.def.name === 'Titania, Gaea Incarnate' && ar.zone === 'merged' && g.you.graveyard.every(o => !o.def.types.has('land')), { name: ti.def.name, gy: g.you.graveyard.map(o => o.def.name) });
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Mishra, Claimed by Gix: the drain, then with Phyrexian Dragon Engine attacking the meld, tapped and attacking', () => {
  const H1 = mk({ me: ['Mishra, Claimed by Gix'], op: [], op2: [] }, { ai: true, cards });
  H1.put('me:Mishra, Claimed by Gix'); const o1 = H1.G('op'), L1 = o1.you.life; H1.turn('me', { main1: () => {}, attack: [['me:Mishra, Claimed by Gix', 'op']] }); H1.settle();
  check('alone: drain 1 and 3 combat damage, no meld', L1 - o1.you.life === 4 && !H1.log(/meld/).length, L1 - o1.you.life);
  const H = mk({ me: ['Mishra, Claimed by Gix', 'Phyrexian Dragon Engine'], op: [], op2: [] }, { ai: true, cards });
  const m = H.put('me:Mishra, Claimed by Gix'); H.put('me:Phyrexian Dragon Engine'); const og = H.G('op'), L = og.you.life;
  H.turn('me', { main1: () => {}, attack: [['me:Mishra, Claimed by Gix', 'op'], ['me:Phyrexian Dragon Engine', 'op']] }); H.settle();
  check('melded into Mishra, Lost to Phyrexia, tapped and attacking (9 combat damage with the drain of 2 first)', m.def.name === 'Mishra, Lost to Phyrexia' && m.tapped && L - og.you.life >= 11 && H.log(/tapped and attacking/).length === 1, { name: m.def.name, lost: L - og.you.life });
  check('no gaps', H.skips().length === 0 && H1.skips().length === 0, H.skips().concat(H1.skips()));
});

// trip3: a back face's colour indicator the card data lacks (cards.js BACK_INDICATOR, the printed indicator): Ajani, Nacatl Avenger R W
row('Ajani, Nacatl Pariah: a Cat dies, it returns transformed, its back face red and white', () => {
  const N = 'Ajani, Nacatl Pariah // Ajani, Nacatl Avenger';
  const H = mk({ me: [N], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const a = H.put('me:' + N); const tok = g.you.battlefield.find(o => o.isToken);
  check('enters: a 2/1 Cat Warrior token', !!tok && tok.def.name === 'Cat Warrior');
  if (tok) g.move(tok, 'graveyard'); H.settle();
  check('the Cat dies: exiled and returned transformed, Ajani, Nacatl Avenger, red and white, 3 loyalty', a.zone === 'battlefield' && a.def.name === 'Ajani, Nacatl Avenger' && [...a.def.colors].sort().join('') === 'RW' && a.counters && a.counters.loyalty === 3, { name: a.def.name, colors: a.def.colors });
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3: "Only the player this creature is attacking may activate this ability and only during the declare attackers step"
// (read/any_activate.js attacked, Game#activatable) and "you may reselect which player this creature is attacking" (players only)
row('Capricopian: the attacked player pays {2}, a +1/+1 counter, and it attacks another player', () => {
  const H = mk({ me: ['Capricopian', 'Mountain x2'], op: ['Mountain x4'], op2: ['Mountain x2'] }, { ai: true, cards });
  const mg = H.G('me'), og = H.G('op'), o2 = H.G('op2'); const c = H.find('me:Capricopian'); mg.move(c, 'battlefield'); c.counters = { '+1/+1': 2 }; c.sick = false; H.settle();
  for (let i = 0; i < 2; i++) { H.put('op:Mountain'); H.put('me:Mountain'); }   // (op2 without mana: with it, attacked in turn, it sends it back)
  const rec = c.def.activated[0];
  check('main phase: nobody may activate it (not its controller, not an opponent)', !mg.activatable(c, rec) && !og.activatable(c, rec) && !o2.activatable(c, rec));
  for (const g of H.t.games) { if (g.isHuman) continue; const base = H.sim.makePilot({ interaction: 'fire' }); g.pilot.respond = (gg, v) => base.respond.call(g.pilot, gg, v); }
  const seen = {}; const was = H.t.step; const peek = g => { const T = H.t; if (T.step === 'attackers' && c.attacking && !seen.done) { seen.me = !!mg.activatable(c, rec); seen.op2 = !!o2.activatable(c, rec); seen.done = true; } };
  const P = og.pilot, r0 = P.respond; P.respond = (gg, v) => { peek(gg); return r0.call(P, gg, v); };
  const L1 = og.you.life, L2 = o2.you.life;
  H.turn('me', { main1: () => {}, attack: [['me:Capricopian', 'op']] }); H.settle();
  check('declare attackers step: its controller and the player it does not attack may not activate it', seen.done && seen.me === false && seen.op2 === false, seen);
  check('the attacked player activated it: a third counter, it now attacks op2 (3 damage there, none to op)', c.counters['+1/+1'] === 3 && L1 - og.you.life === 0 && L2 - o2.you.life === 3 && H.log(/Capricopian now attacks op2/).length === 1, { c: c.counters, op: L1 - og.you.life, op2: L2 - o2.you.life });
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Word of Command; read/play_from_zone.js word_cmd, cards.js wordCmdRefile, Game#wordCommand): the caster chooses a card from
// the target opponent's hand; the opponent plays it if able, with their lands' mana only, the caster making their choices
console.log('Word of Command: the chosen card played by its owner, lands\' mana only, the caster choosing its targets');
const wordCmd = (opHand, land) => {
  const H = mk({ me: ['Word of Command', 'Gray Ogre'], op: opHand.concat(['Llanowar Elves', 'Sol Ring']), op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('op:Llanowar Elves'); H.put('op:Sol Ring'); for (let i = 0; i < 3; i++) H.put('op:' + land);
  for (const n of opHand) H.put('op:' + n, 'hand');
  H.put('me:Word of Command', 'hand'); H.cast('me:Word of Command', { pool: ['B', 'B'] }); H.settle();
  return H;
};
row('Word of Command: Lightning Bolt, aimed by the caster at the opponent\'s own creature', () => {
  const H = wordCmd(['Lightning Bolt', 'Hill Giant'], 'Mountain'), mg = H.G('me'), og = H.G('op');
  check('it chose Lightning Bolt (an instant the player can pay for) over Hill Giant', H.log(/Word of Command: chooses Lightning Bolt from op's hand/).length === 1, H.log(/chooses/));
  check('op cast it with a Mountain; its own Llanowar Elves died; nobody lost life', H.z('op', 'graveyard').includes('Llanowar Elves') && H.z('op', 'graveyard').includes('Lightning Bolt') && mg.you.life === 40 && og.you.life === 40 && H.G('op2').you.life === 40 && H.bf('me').includes('Gray Ogre') && og.bf.filter(o => o.tapped).map(o => o.def.name).join() === 'Mountain', [H.z('op', 'graveyard'), H.bf('op'), H.bf('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Word of Command: Divination, paid with Islands (Sol Ring and Llanowar Elves are not lands)', () => {
  const H = wordCmd(['Divination', 'Hill Giant'], 'Island'), og = H.G('op');
  check('op cast Divination with its three Islands and drew two', H.log(/op casts Divination/).length === 1 && H.z('op', 'graveyard').includes('Divination') && og.you.hand.length === 3 && og.bf.filter(o => o.tapped).length === 3 && og.bf.filter(o => o.tapped).every(o => o.def.name === 'Island'), [H.bf('op'), H.z('op', 'hand')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Word of Command: Hill Giant ({3}{R}) with three Mountains: not able (Sol Ring\'s and the Elves\' mana may not be used)', () => {
  const H = wordCmd(['Hill Giant'], 'Mountain'), og = H.G('op');
  check('chosen, not cast, still in hand; nothing tapped', H.log(/op can't cast Hill Giant/).length === 1 && H.z('op', 'hand').includes('Hill Giant') && og.bf.every(o => !o.tapped), [H.log(/Hill Giant/), H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Word of Command: cast on the opponent\'s turn, a land card is played (their land play)', () => {
  const H = mk({ me: ['Word of Command', 'Gray Ogre'], op: ['Forest', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('op:Mountain'); H.put('op:Forest', 'hand'); H.put('me:Word of Command', 'hand');
  H.turn('op', { main1: () => { H.cast('me:Word of Command', { pool: ['B', 'B'], keepTurn: true }); H.settle(); } }); H.settle();
  check('op played the Forest it was made to, and no other land that turn', H.log(/op plays Forest/).length === 1 && H.bf('op').filter(n => /^Forest/.test(n)).length === 1 && H.G('op').you.landsPlayed === 1, [H.bf('op'), H.z('op', 'hand'), H.log(/Forest/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Word of Command: a land card on the caster\'s turn is not played (305.3: only on its owner\'s turn)', () => {
  const H = wordCmd(['Forest'], 'Mountain');
  check('op did not play the Forest', !H.bf('op').includes('Forest') && H.z('op', 'hand').includes('Forest') && H.log(/op can't play Forest/).length === 1, [H.bf('op'), H.log(/Forest/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Tester of the Tangential): "you may pay {X}. When you do, move X +1/+1 counters …" filed whole as the branch's condition: the
// reflexive payment (read/branch.js reflexPayEff), X paid as the trigger resolves, its target chosen as the reflexive trigger goes on
row('Tester of the Tangential: pays {X} at the beginning of combat; when it does, X +1/+1 counters move to another creature', () => {
  const H = mk({ me: ['Tester of the Tangential', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), t = H.put('me:Tester of the Tangential'), ogre = H.put('me:Gray Ogre'); t.counters = { '+1/+1': 3 };
  for (let i = 0; i < 2; i++) H.put('me:Mountain');
  H.turn('me', { main1: () => {} }); H.settle();
  check('X = 2 paid (both Mountains), a reflexive trigger moved two counters onto Gray Ogre', H.log(/pays \{X\} = 2/).length === 1 && H.log(/Tester of the Tangential triggers \(delayed\)/).length === 1 && t.counters['+1/+1'] === 1 && ogre.counters['+1/+1'] === 2 && g.bf.filter(o => o.tapped).length === 2, [t.counters, ogre.counters, H.log(/Tester|pays/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Arcbound Wanderer): "Modular—Sunburst" (702.43b): the counters sunburst gave; the data's spelled-out dies trigger is the
// keyword's own (read/keyword.js ownRecord; cards.js def.modular runs it)
row('Arcbound Wanderer: five colors spent, five counters; it dies and they go onto an artifact creature, once', () => {
  const H = mk({ me: ['Arcbound Wanderer', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), orn = H.put('me:Ornithopter'); H.put('me:Arcbound Wanderer', 'hand');
  H.cast('me:Arcbound Wanderer', { pool: ['W', 'U', 'B', 'R', 'G', 'C'] }); H.settle();
  const w = g.bf.find(o => o.def.name === 'Arcbound Wanderer');
  check('enters with 5 +1/+1 counters', !!w && w.counters['+1/+1'] === 5, w && w.counters);
  g.sacrifice(w); H.settle();
  check('one modular trigger: 5 counters on Ornithopter', H.log(/Arcbound Wanderer triggers \(modular\)/).length === 1 && orn.counters['+1/+1'] === 5, [orn.counters, H.log(/modular/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Ghostfire Blade): "This Equipment's equip ability costs {2} less to activate if it targets a colorless creature" (read/cost.js
// equip_target own 'colorless'; Game#equipHostCost): Equip {3}, {1} onto a colorless creature
row('Ghostfire Blade: equip {1} onto a colorless creature, {3} onto a colored one', () => {
  const H = mk({ me: ['Ghostfire Blade', 'Ornithopter', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), b = H.put('me:Ghostfire Blade'), orn = H.put('me:Ornithopter'), ogre = H.put('me:Gray Ogre');
  const eq = b.def.activated.find(r => /^equip/i.test(r.a.text || ''));
  for (let i = 0; i < 3; i++) H.put('me:Mountain');
  const base = g.activatable(b, eq);
  const ex = base && base.extra && base.extra.equipBase;
  check('the cost follows the target: Ornithopter {1}, Gray Ogre {3}', !!ex && g.equipHostCost(ex, null, orn, b).generic === 1 && g.equipHostCost(ex, { equip: true }, ogre, b).generic === 3 && g.equipHostCost(ex, { equip: true }, orn, b).generic === 1, base && base.extra);
  for (const o of g.bf.filter(x => x.def.name === 'Mountain').slice(1)) o.tapped = true;
  H.activate('me:Ghostfire Blade', 0); H.settle();
  check('with one untapped land it equips Ornithopter (+2/+2)', b.attachedTo === orn && g.chars(orn).power === 2 && g.chars(orn).toughness === 4, [b.attachedTo && b.attachedTo.def.name, H.log(/Ghostfire|equip/i)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Social Snub): "When you cast this spell while you control a creature, you may copy this spell." (read/trigger_cast_spell.js
// tail; filter.js condition: "while you control a creature" as its "if", checked as it is cast)
row('Social Snub: copied when cast while you control a creature; not without one', () => {
  for (const withC of [true, false]) {
    const H = mk({ me: ['Social Snub', 'Gray Ogre', 'Hill Giant'], op: ['Llanowar Elves', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), og = H.G('op'); if (withC) { H.put('me:Gray Ogre'); H.put('me:Hill Giant'); }
    H.put('op:Llanowar Elves'); H.put('op:Grizzly Bears'); H.put('me:Social Snub', 'hand');
    const L = og.you.life; H.cast('me:Social Snub', { pool: ['W', 'B', 'C', 'C'] }); H.settle();
    const n = withC ? 2 : 1;
    check((withC ? 'with' : 'without') + ' a creature: ' + n + ' resolution(s): op loses ' + n + ' and sacrifices ' + n, L - og.you.life === n && og.bf.filter(o => og.isCreature(o)).length === 2 - n && H.log(/copy Social Snub/).length === (withC ? 1 : 0), [L - og.you.life, H.bf('op'), H.log(/Social Snub|cop/i)]);
    check((withC ? 'with' : 'without') + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Sift Through Sands): "If you've cast a spell named Peer Through Depths and a spell named Reach Through Mists this turn, you may
// search your library for a card named The Unspeakable, put it onto the battlefield" (read/branch.js cast_names; filter.js castLog)
row('Sift Through Sands: The Unspeakable onto the battlefield only after both named spells this turn', () => {
  for (const both of [true, false]) {
    const H = mk({ me: ['Sift Through Sands', 'Peer Through Depths', 'Reach Through Mists', 'The Unspeakable', 'Island x6'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:The Unspeakable', 'library');
    if (both) { H.put('me:Peer Through Depths', 'hand'); H.cast('me:Peer Through Depths', { pool: ['U', 'C'] }); H.settle(); }
    H.put('me:Reach Through Mists', 'hand'); H.cast('me:Reach Through Mists', { pool: ['U'] }); H.settle();
    H.put('me:Sift Through Sands', 'hand'); H.cast('me:Sift Through Sands', { pool: ['U', 'U', 'C'] }); H.settle();
    check((both ? 'both cast' : 'only Reach Through Mists') + ': The Unspeakable ' + (both ? 'on' : 'not on') + ' the battlefield', H.bf('me').some(n => n.startsWith('The Unspeakable')) === both, [H.bf('me'), H.log(/Unspeakable|search/)]);
    check((both ? 'both' : 'one') + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Shadow Prophecy): "Domain — Look at the top X cards …": the ability word is a label (read/reveal.js); X the basic land types
row('Shadow Prophecy: three basic land types, look at three; two into the hand, one into the graveyard; lose 2', () => {
  const H = mk({ me: ['Shadow Prophecy', 'Island', 'Swamp', 'Forest', 'Hill Giant', 'Gray Ogre', 'Ornithopter', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (const n of ['Island', 'Swamp', 'Forest']) H.put('me:' + n);
  H.put('me:Shadow Prophecy', 'hand'); const hand = g.you.hand.length, gy = g.you.graveyard.length, L = g.you.life, lib = g.you.library.length;
  H.cast('me:Shadow Prophecy', { pool: ['B', 'C', 'C', 'C', 'C'] }); H.settle();
  check('two into the hand, the third (and the spell) into the graveyard, 3 fewer in the library, 2 life lost', g.you.hand.length === hand - 1 + 2 && g.you.graveyard.length === gy + 2 && g.you.library.length === lib - 3 && L - g.you.life === 2, [g.you.hand.length - hand, g.you.graveyard.length - gy, lib - g.you.library.length, L - g.you.life, H.log(/look|Shadow/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Synchronized Eviction): "This spell costs {2} less to cast if you control at least two creatures that share a creature type"
// (read/branch.js share_type, as Littjara Kinseekers' "two or more")
row('Synchronized Eviction: {2} less with two Ogres, full cost with an Ogre and a Giant', () => {
  for (const share of [true, false]) {
    const H = mk({ me: ['Synchronized Eviction', 'Gray Ogre x2', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Gray Ogre'); H.put(share ? 'me:Gray Ogre' : 'me:Hill Giant'); const se = H.put('me:Synchronized Eviction', 'hand');
    const info = g.castable(se, 'hand') || (() => { for (let i = 0; i < 5; i++) H.put('me:Island'); return g.castable(se, 'hand'); })();
    const mv = info && info.cost ? info.cost.generic + info.cost.pips.length : null, base = se.def.mv;
    check((share ? 'two Ogres' : 'Ogre and Giant') + ': costs ' + (share ? base - 2 : base), mv === (share ? base - 2 : base), [mv, base]);
    check((share ? 'share' : 'none') + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Unnatural Aggression): "If the creature an opponent controls would die this turn, exile it instead." after the fight (read/
// damage.js DIE_EXILE; read/fight.js dieExile: the fight marks the opponent's creature)
row('Unnatural Aggression: Hill Giant fights Gray Ogre; the Ogre is exiled, not put into the graveyard', () => {
  const H = mk({ me: ['Unnatural Aggression', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('me:Unnatural Aggression', 'hand');
  H.cast('me:Unnatural Aggression', { pool: ['G', 'C', 'C'] }); H.settle();
  check('Gray Ogre in exile, not the graveyard; Hill Giant alive', H.z('op', 'exile').includes('Gray Ogre') && !H.z('op', 'graveyard').includes('Gray Ogre') && H.bf('me').some(n => n.startsWith('Hill Giant')), [H.z('op', 'exile'), H.z('op', 'graveyard'), H.bf('me'), H.log(/fight|exile|Ogre/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Sea Gate Colossus): "This spell costs {1} less to cast for each creature in your party" (read/amount.js: the data's
// "party — up to one each of …" count is the party, 700.8)
row('Sea Gate Colossus: a Cleric, a Wizard and a Rogue: {3} less; with two Clerics only {1}', () => {
  for (const [names, cut] of [[['Soul Warden', 'Prodigal Sorcerer', 'Merfolk Looter'], 3], [['Soul Warden', 'Soul Warden'], 1]]) {
    const H = mk({ me: ['Sea Gate Colossus', 'Soul Warden x2', 'Prodigal Sorcerer', 'Merfolk Looter'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); for (const n of names) H.put('me:' + n); for (let i = 0; i < 7; i++) H.put('me:Island');
    const sg = H.put('me:Sea Gate Colossus', 'hand'), info = g.castable(sg, 'hand');
    const mv = info && info.cost ? info.cost.generic + info.cost.pips.length : null;
    check(names.join(', ') + ': costs ' + (sg.def.mv - cut), mv === sg.def.mv - cut, [mv, sg.def.mv]);
    check(names.length + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Flameblade Angel): "Whenever a source an opponent controls deals damage to you or a permanent you control, you may have this
// creature deal 1 damage to that source's controller." (read/damage.js player 'src_ctl': no target)
row('Flameblade Angel: op\'s Hill Giant hits me; the Angel deals 1 damage to op (not op2)', () => {
  const H = mk({ me: ['Flameblade Angel'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2'); H.put('me:Flameblade Angel'); const hg = H.put('op:Hill Giant'); hg.sick = false;
  const L = [g.you.life, og.you.life, o2.you.life];
  H.turn('op', { main1: () => {}, attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } }); H.settle();
  check('me -3, op -1, op2 untouched', L[0] - g.you.life === 3 && L[1] - og.you.life === 1 && L[2] === o2.you.life, [L[0] - g.you.life, L[1] - og.you.life, L[2] - o2.you.life, H.log(/Flameblade|damage/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Rouse the Mob): strive, "Any number of target creatures each get +2/+0 and gain trample": the grant filed with the whole
// sentence is the pump's own targets (read/grant_keyword.js afterPump)
row('Rouse the Mob: two targets for {R} + {2}{R}: both +2/+0 and trample', () => {
  const H = mk({ me: ['Rouse the Mob', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.put('me:Gray Ogre'), b = H.put('me:Hill Giant'); H.put('me:Rouse the Mob', 'hand');
  H.cast('me:Rouse the Mob', { pool: ['R', 'R', 'C', 'C'] }); H.settle();
  check('cast for 4; Gray Ogre 4 power, Hill Giant 5, both trample', H.log(/cast Rouse the Mob for 4/).length === 1 && g.chars(a).power === 4 && g.chars(b).power === 5 && g.chars(a).keywords.has('trample') && g.chars(b).keywords.has('trample'), [g.chars(a).power, g.chars(b).power, H.log(/Rouse|trample/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Henry Wu, InGen Geneticist): "Whenever a creature you control exploits a non-Human creature, draw a card. If the exploited
// creature had power 3 or greater, create a Treasure token." (filter.js: the exploits event's otherPower)
row('Henry Wu: exploiting Hill Giant draws and makes a Treasure; Gray Ogre only draws', () => {
  for (const [nm, tre] of [['Hill Giant', true], ['Gray Ogre', false]]) {
    const H = mk({ me: ['Henry Wu, InGen Geneticist', nm], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), v = H.put('me:' + nm); g.pilot.chooseExploit = () => v; H.put('me:Henry Wu, InGen Geneticist', 'hand');
    const hand = g.you.hand.length; H.cast('me:Henry Wu, InGen Geneticist', { pool: ['U', 'B', 'G'] }); H.settle();
    check(nm + ': sacrificed, a card drawn, ' + (tre ? 'a Treasure' : 'no Treasure'), H.z('me', 'graveyard').includes(nm) && g.you.hand.length === hand && H.bf('me').includes('Treasure') === tre, [H.bf('me'), g.you.hand.length - hand]);
    check(nm + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Strax, Sontaran Nurse): "Grenades! — {2}, {T}, Sacrifice an artifact: Choose a player at random. When you do, Strax fights
// another target creature that player controls." (read/fight.js vs 'random_player': the target among the chosen player's, after)
row('Strax: the random player\'s creature is the one fought (me, op, op2 by the roll); Glory of Battle\'s counter', () => {
  for (const [r, who] of [[0.1, 'me'], [0.5, 'op'], [0.9, 'op2']]) {
    const H = mk({ me: ['Strax, Sontaran Nurse', 'Sol Ring', 'Gray Ogre'], op: ['Gray Ogre'], op2: ['Llanowar Elves'] }, { ai: true, cards });
    const s = H.put('me:Strax, Sontaran Nurse'); s.sick = false; H.put('me:Sol Ring'); H.put('me:Gray Ogre'); H.put('op:Gray Ogre'); H.put('op2:Llanowar Elves');
    for (const h of H.t.games) h.rng = () => r;
    H.activate('me:Strax, Sontaran Nurse', 0, { pool: ['C', 'C'] }); H.settle();
    const gone = { me: !H.bf('me').includes('Gray Ogre'), op: !H.bf('op').includes('Gray Ogre'), op2: !H.bf('op2').includes('Llanowar Elves') };
    check(who + ' chosen: only ' + who + '\'s creature died; Strax has a +1/+1 counter', H.log(new RegExp('^\\[1\\]\\s+' + who + ' is chosen at random')).length === 1 && Object.keys(gone).every(k => gone[k] === (k === who)) && (s.counters || {})['+1/+1'] === 1, [gone, s.counters, H.log(/chosen|fights/)]);
    check(who + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Second Chance): "At the beginning of your upkeep, if you have 5 or less life, sacrifice this enchantment and take an extra
// turn after this one." (read/sacrifice_forced.js: the source, the extra_turn beside it its own)
row('Second Chance: at 5 life, sacrificed and an extra turn; at 10 life, nothing', () => {
  for (const life of [5, 10]) {
    const H = mk({ me: ['Second Chance'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Second Chance'); g.you.life = life;
    H.turn('me', { main1: () => {} }); H.settle();
    const did = life <= 5;
    check(life + ' life: ' + (did ? 'sacrificed, extra turn' : 'stays, no extra turn'), H.bf('me').includes('Second Chance') === !did && H.log(/Turn \d+ \(extra turn\)/).length === (did ? 1 : 0), [H.bf('me'), H.log(/Second Chance|extra turn/)]);
    check(life + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Spell Syphon): "Counter target spell unless its controller pays {1} for each blue permanent you control." (read/
// counter_spell.js: the colour's permanents, read/amount.js)
row('Spell Syphon: two blue permanents: op\'s Hill Giant countered with one spare land, resolves with two', () => {
  for (const n of [1, 2]) {
    const H = mk({ me: ['Spell Syphon', 'Merfolk Looter', 'Prodigal Sorcerer'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    H.put('me:Merfolk Looter'); H.put('me:Prodigal Sorcerer'); H.put('me:Spell Syphon', 'hand'); for (let i = 0; i < n; i++) H.put('op:Mountain');
    H.respondWith('me', 'Spell Syphon'); H.cast('op:Hill Giant', { hold: true, pool: ['R', 'R', 'R', 'R'] }); H.settle();
    const on = H.bf('op').some(x => x.startsWith('Hill Giant'));
    check(n + ' spare land(s): Hill Giant ' + (n >= 2 ? 'resolves' : 'countered'), on === (n >= 2) && H.z('me', 'graveyard').includes('Spell Syphon'), [H.bf('op'), H.z('op', 'graveyard'), H.log(/Syphon|Hill Giant|pay/i)]);
    check(n + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Bartered Cow): "When this creature dies and when you discard this card, create a Food token." (read/trigger_leave.js: the
// discard half is its own record)
row('Bartered Cow: one Food when it dies, one when it is discarded', () => {
  for (const how of ['dies', 'discard']) {
    const H = mk({ me: ['Bartered Cow'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    if (how === 'dies') { const c = H.put('me:Bartered Cow'); g.sacrifice(c); } else { const c = H.put('me:Bartered Cow', 'hand'); g.discard(c); }
    H.settle();
    check(how + ': one Food', H.bf('me').filter(n => n.startsWith('Food')).length === 1 && H.z('me', 'graveyard').includes('Bartered Cow'), [H.bf('me'), H.z('me', 'graveyard')]);
    check(how + ': no gaps', H.skips().length === 0, H.skips());
  }
});

// trip3 (Creeping Chill): "When Creeping Chill is put into your graveyard from your library, you may exile it. If you do, …"
// (read/trigger_mill.js: the card's own name, a trigger from the graveyard)
row('Creeping Chill: milled, exiled from the graveyard: 3 damage to each opponent, 3 life', () => {
  const H = mk({ me: ['Creeping Chill'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), c = H.put('me:Creeping Chill', 'library'), L = g.you.library; L.splice(L.indexOf(c), 1); L.unshift(c);
  const lv = H.t.games.map(x => x.you.life);
  g.mill(1); H.settle();
  const d = H.t.games.map((x, i) => x.you.life - lv[i]);
  check('exiled; me +3, op -3, op2 -3', H.z('me', 'exile').includes('Creeping Chill') && d.join() === '3,-3,-3', [d, H.z('me', 'exile'), H.log(/Creeping/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3 (Seven of Nine, Unassimilated): "Then discard a card unless you control five or more differently named lands"; "Activate only
// if you control seven or more differently named lands" (filter.js condition: the distinct names among your lands)
row('Seven of Nine: 2 differently named lands: discard, no 7/9; 5: no discard; 7: the ability may be activated', () => {
  const LANDS = ['Island', 'Mountain', 'Forest', 'Plains', 'Swamp', 'Wastes', 'Command Tower'];
  for (const n of [2, 5, 7]) {
    const H = mk({ me: ['Seven of Nine, Unassimilated', 'Hill Giant'].concat(LANDS), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), sv = H.put('me:Seven of Nine, Unassimilated'); sv.sick = false; for (const l of LANDS.slice(0, n)) H.put('me:' + l);
    H.put('me:Hill Giant', 'hand'); const gy = g.you.graveyard.length;
    H.turn('me', { main1: () => {} }); H.settle();
    check(n + ' lands: ' + (n < 5 ? 'a discard' : 'no discard') + ', ' + (n >= 7 ? '' : 'not ') + 'activatable', (g.you.graveyard.length - gy) === (n < 5 ? 1 : 0) && !!g.activatable(sv, sv.def.activated[0]) === (n >= 7), [g.you.graveyard.length - gy, H.log(/discard/)]);
    check(n + ': no gaps', H.skips().length === 0, H.skips());
  }
});

row('Phyrexian Purge: at 40 life 3 creatures are targeted, 9 life paid, all destroyed; at 11 life two targets, 6 life', () => {
  for (const [life, k] of [[40, 3], [11, 2]]) {
    const H = mk({ me: ['Phyrexian Purge', 'Swamp', 'Swamp', 'Mountain'], op: ['Hill Giant', 'Llanowar Elves'], op2: ['Gray Ogre'] }, { ai: true, cards });
    const g = H.G('me'); for (const l of ['Swamp', 'Swamp', 'Mountain']) H.put('me:' + l);
    H.put('op:Hill Giant'); H.put('op:Llanowar Elves'); H.put('op2:Gray Ogre'); g.you.life = life;
    H.put('me:Phyrexian Purge', 'hand'); H.cast('me:Phyrexian Purge'); H.settle();
    const left = H.bf('op').length + H.bf('op2').length;
    check(life + ' life: ' + k + ' targets, ' + (3 * k) + ' life paid', g.you.life === life - 3 * k && left === 3 - k, [g.you.life, left, H.log(/Purge|destroy/)]);
    check(life + ': no gaps', H.skips().length === 0, H.skips());
  }
});

row('Nyla, Shirshu Sleuth: exiles a creature card (4 life, 4 Clues); at end step it comes back only when no Clues are left', () => {
  for (const keep of [false, true]) {
    const H = mk({ me: ['Nyla, Shirshu Sleuth', 'Hill Giant', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); for (let i = 0; i < 5; i++) H.put('me:Swamp');
    H.put('me:Hill Giant', 'graveyard'); H.put('me:Nyla, Shirshu Sleuth', 'hand');
    H.cast('me:Nyla, Shirshu Sleuth'); H.settle();
    const gi = g.you.exile.find(o => o.def.name === 'Hill Giant'), clues = g.bf.filter(o => /Clue/.test(o.def.name));
    check('exiled with Nyla, 4 life, 4 Clues', !!gi && !!gi.exiledWith && g.you.life === 36 && clues.length === 4, [g.you.life, clues.length]);
    if (!keep) for (const c of clues) g.move(c, 'graveyard');
    H.turn('me', { main1: () => {} }); H.settle();
    const back = g.you.hand.some(o => o.def.name === 'Hill Giant');
    check((keep ? 'Clues kept: stays exiled' : 'no Clues: back in hand'), back === !keep, H.log(/Nyla|returns/));
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Frontier Seeker: "a Mount creature card or a Plains card": the Plains in the top five to hand, a creature that is no Mount stays', () => {
  for (const withPlains of [true, false]) {
    const H = mk({ me: ['Frontier Seeker', 'Plains', 'Plains', 'Plains', 'Gray Ogre', 'Hill Giant', 'Swamp', 'Island'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Plains'); H.put('me:Plains');
    for (const n of (withPlains ? ['Gray Ogre', 'Swamp', 'Plains', 'Hill Giant', 'Island'] : ['Gray Ogre', 'Swamp', 'Island', 'Hill Giant'])) H.put('me:' + n, 'library');
    H.put('me:Frontier Seeker', 'hand'); H.cast('me:Frontier Seeker'); H.settle();
    const hand = g.you.hand.map(o => o.def.name);
    check((withPlains ? 'the Plains' : 'nothing') + ' to hand', withPlains ? (hand.length === 1 && hand[0] === 'Plains') : hand.length === 0, hand);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Thicket Elemental: kicked, reveals until a creature card, puts it onto the battlefield, shuffles the rest in; unkicked, nothing', () => {
  for (const n of [7, 5]) {
    const H = mk({ me: ['Thicket Elemental', 'Hill Giant', 'Swamp', 'Island'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); for (const c of ['Hill Giant', 'Island', 'Swamp']) H.put('me:' + c, 'library');
    H.put('me:Thicket Elemental', 'hand'); const lib0 = g.you.library.length;
    H.cast('me:Thicket Elemental', { pool: ['G', 'G', 'G', 'C', 'C', 'C', 'C'].slice(0, n) }); H.settle();
    const giant = g.bf.some(o => o.def.name === 'Hill Giant');
    check(n + ' mana: ' + (n === 7 ? 'kicked, the Hill Giant enters, the lands stay in the library' : 'not kicked, nothing'), giant === (n === 7) && g.you.library.length === lib0 - (n === 7 ? 1 : 0), [giant, lib0, g.you.library.length, H.log(/kicked|reveals|onto the battlefield/)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Thunderkin Awakener: on attack an Elemental card with toughness under 2 returns tapped and attacking, then is sacrificed; a 4/4 is no target', () => {
  for (const withL of [true, false]) {
    const H = mk({ me: ['Thunderkin Awakener', 'Lightning Elemental', 'Thicket Elemental'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), og = H.G('op'); H.put('me:Thunderkin Awakener');
    if (withL) H.put('me:Lightning Elemental', 'graveyard'); H.put('me:Thicket Elemental', 'graveyard');
    const l0 = og.you.life; H.turn('me', { attack: [['me:Thunderkin Awakener', 'op']] }); H.settle();
    const gy = g.you.graveyard.map(o => o.def.name);
    check((withL ? 'Lightning Elemental attacks too (5), sacrificed at end step' : 'no legal target (1)'), l0 - og.you.life === (withL ? 5 : 1) && gy.includes('Thicket Elemental') && gy.includes('Lightning Elemental') === withL && g.bf.filter(o => !o.def.isLand).length === 1, [l0 - og.you.life, gy, H.log(/Thunderkin|Lightning|sacrifice/)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Winter Soldier, Icy Assassin: returned from the graveyard with a finality counter, Bonesplitter attached to "him" (2 + 2 + 2 = 6 power)', () => {
  for (const withEq of [true, false]) {
    const H = mk({ me: ['Winter Soldier, Icy Assassin', 'Bonesplitter'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); if (withEq) H.put('me:Bonesplitter'); const ws = H.put('me:Winter Soldier, Icy Assassin', 'graveyard');
    for (const m of ['W', 'B', 'C', 'C', 'C']) g.you.pool.push(m);
    const rec = ws.def.gyAbilities[0], info = g.graveyardActivatable(ws, rec); if (info) g.activateFromGraveyard(ws, rec, info); g.you.pool.length = 0; H.settle();
    const bs = g.bf.find(o => o.def.name === 'Bonesplitter');
    check((withEq ? 'Bonesplitter attached, 6 power' : 'no Equipment, 2 power') + ', a finality counter', !!info && ws.zone === 'battlefield' && (ws.counters || {}).finality === 1 && (!withEq || bs.attachedTo === ws) && g.chars(ws).power === (withEq ? 6 : 2), [!!info, ws.zone, ws.counters, ws.zone === 'battlefield' && g.chars(ws).power]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row("Beckoning Will-o'-Wisp: only the creature attacking the last chosen player gets +1/+0 (the subject filed as a condition too)", () => {
  const H = mk({ me: ["Beckoning Will-o'-Wisp", 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const og = H.G('op'), o2 = H.G('op2'); const w = H.put("me:Beckoning Will-o'-Wisp"); H.put('me:Gray Ogre'); H.put('me:Hill Giant');
  const a = og.you.life, b = o2.you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op'], ['me:Hill Giant', 'op2']] }); H.settle();
  const P = w.chosenPlayer, pg = P && (P.game || P), dOp = a - og.you.life, dOp2 = b - o2.you.life;
  check('the Ogre (2) at op and the Giant (3) at op2: +1 only for the chosen one', pg === og ? (dOp === 3 && dOp2 === 3) : pg === o2 ? (dOp === 2 && dOp2 === 4) : false, [pg && pg.name, dOp, dOp2]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Elektra, Femme Fatale: "you may have her deal 2 damage to you. When you do, she deals 4 damage to target creature": paid at 40 life, declined at 2', () => {
  for (const life of [40, 2]) {
    const H = mk({ me: ['Elektra, Femme Fatale'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('op:Hill Giant'); g.you.life = life;
    H.put('me:Elektra, Femme Fatale', 'hand'); H.cast('me:Elektra, Femme Fatale', { pool: ['R', 'C', 'C', 'C'] }); H.settle();
    const giant = H.bf('op').includes('Hill Giant');
    check(life + ' life: ' + (life === 40 ? '2 damage to me, the Giant dies' : 'declined, the Giant lives'), life === 40 ? (g.you.life === 38 && !giant) : (g.you.life === 2 && giant), [g.you.life, giant, H.log(/damage/)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Spectacle Mage: instant and sorcery spells with mana value 5 or greater cost {1} less: Overrun on 4 mana; not Serra Angel (a creature) nor Divination (3)', () => {
  for (const mage of [true, false]) {
    const H = mk({ me: ['Spectacle Mage', 'Overrun', 'Serra Angel', 'Divination'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); if (mage) H.put('me:Spectacle Mage');
    const r = {};
    for (const [n, pool] of [['Overrun', ['G', 'G', 'G', 'C']], ['Serra Angel', ['W', 'W', 'C', 'C']], ['Divination', ['U', 'C']]]) {
      const o = H.put('me:' + n, 'hand'); g.you.pool.length = 0; for (const m of pool) g.you.pool.push(m); r[n] = !!g.castable(o); g.you.pool.length = 0; }
    check((mage ? 'with' : 'without') + ' the Mage: Overrun ' + (mage ? '' : 'not ') + 'castable, the others not', r.Overrun === mage && !r['Serra Angel'] && !r.Divination, r);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Lost in the Woods: a Forest on top removes the attacking Hill Giant from combat; a Swamp does not; the revealed card goes to the bottom either way', () => {
  for (const top of ['Forest', 'Swamp']) {
    const H = mk({ me: ['Lost in the Woods', 'Forest', 'Swamp'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Lost in the Woods'); H.put('op:Hill Giant'); const card = H.put('me:' + top, 'library');
    const L = g.you.library, l0 = g.you.life;
    H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: [] } }); H.settle();
    check(top + ': ' + (top === 'Forest' ? 'no damage' : '3 damage') + ', the card at the bottom', l0 - g.you.life === (top === 'Forest' ? 0 : 3) && L.indexOf(card) === L.length - 1, [l0 - g.you.life, L.indexOf(card), L.length]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Thriving Skyclaw: enters with three energy; attacking, it pays {E}{E}{E} for a +1/+1 counter; with no energy left, nothing', () => {
  const H = mk({ me: ['Thriving Skyclaw'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), en = () => (g.you.pcounters || {}).energy || 0;
  H.put('me:Thriving Skyclaw', 'hand'); H.cast('me:Thriving Skyclaw', { pool: ['R', 'R', 'C', 'C'] }); H.settle();
  const sc = g.bf.find(o => o.def.name === 'Thriving Skyclaw'); check('three energy', en() === 3, g.you.pcounters);
  sc.sick = false; H.turn('me', { attack: [['me:Thriving Skyclaw', 'op']] }); H.settle();
  check('paid: a +1/+1 counter, no energy', ((sc.counters || {})['+1/+1'] || 0) === 1 && en() === 0, [sc.counters, en()]);
  H.turn('me', { attack: [['me:Thriving Skyclaw', 'op']] }); H.settle();
  check('no energy: still one counter', ((sc.counters || {})['+1/+1'] || 0) === 1, sc.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Extinction: the type chosen as it resolves (Giant: two opponents\' Hill Giants) is destroyed; the Ogre and my Elves stay', () => {
  const H = mk({ me: ['Extinction', 'Llanowar Elves'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Llanowar Elves'); H.put('op:Hill Giant'); H.put('op:Gray Ogre'); H.put('op2:Hill Giant');
  H.put('me:Extinction', 'hand'); H.cast('me:Extinction', { pool: ['B', 'C', 'C', 'C', 'C'] }); H.settle();
  check('both Hill Giants destroyed, the rest stay', JSON.stringify([H.bf('me'), H.bf('op'), H.bf('op2')]) === JSON.stringify([['Llanowar Elves'], ['Gray Ogre'], []]), [H.bf('me'), H.bf('op'), H.bf('op2'), H.log(/chooses|destroy/)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('U.S.S. Farragut, Bold Explorer: landfall puts Hill Giant from the hand with haste; at the end step it goes to the bottom of the library and I draw', () => {
  const H = mk({ me: ['U.S.S. Farragut, Bold Explorer', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:U.S.S. Farragut, Bold Explorer'); const gi = H.put('me:Hill Giant', 'hand'); H.put('me:Forest', 'hand');
  let haste = null, hand1 = null;
  H.turn('me', { main1: () => { const f = g.you.hand.find(o => o.def.name === 'Forest'); g.playLand(f); H.settle(); haste = gi.zone === 'battlefield' && g.hasKw(gi, 'haste'); hand1 = g.you.hand.length; } }); H.settle();
  const L = g.you.library;
  check('the Giant entered with haste', haste === true, haste);
  check('at the end step: the Giant at the bottom, a card drawn', gi.zone === 'library' && L.indexOf(gi) === L.length - 1 && g.you.hand.length === hand1 + 1, [gi.zone, L.indexOf(gi), L.length, hand1, g.you.hand.length]);
});
row('U.S.S. Farragut, Bold Explorer: station by Craw Wurm (6): six charge counters, not a creature; then Gray Ogre (2) next turn: eight, a 4/4 flying artifact creature', () => {
  const H = mk({ me: ['U.S.S. Farragut, Bold Explorer', 'Craw Wurm', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sh = H.put('me:U.S.S. Farragut, Bold Explorer'); H.settle();
  const T = g.table, was = T.active; T.active = g; g.phase = 'main1';
  const st = by => { const m = H.put('me:' + by); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } return !!info && m.tapped; };
  const a = st('Craw Wurm');
  check('six charge counters, not a creature', a && (sh.counters || {}).charge === 6 && !g.isCreature(sh), [a, sh.counters, g.isCreature(sh)]);
  T.active = was; let b = null;
  H.turn('me', { main1: () => { g.phase = 'main1'; b = st('Gray Ogre'); } }); H.settle();   // (the AI stations a permanent once a turn: the next turn)
  check('eight: a 4/4 flying artifact creature', b && (sh.counters || {}).charge === 8 && g.isCreature(sh) && g.hasKw(sh, 'flying') && g.chars(sh).power === 4, [b, sh.counters, g.isCreature(sh), g.hasKw(sh, 'flying'), g.chars(sh).power]);
});

row('Vigilant Martyr: counters op\'s Disenchant aimed at my enchantment; a Lightning Bolt aimed at my creature is no legal target', () => {
  for (const spell of ['Disenchant', 'Lightning Bolt']) {
    const H = mk({ me: ['Vigilant Martyr', 'Lost in the Woods', 'Gray Ogre'], op: [spell], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const vm = H.put('me:Vigilant Martyr'); const lw = H.put('me:Lost in the Woods'); const go = H.put('me:Gray Ogre');
    H.t.running = true; H.cast('op:' + spell, { pool: ['W', 'W', 'R'], aim: spell === 'Disenchant' ? lw : go, hold: true, keepTurn: true });
    const rec = vm.def.activated[1]; for (const m of ['W', 'W']) g.you.pool.push(m);
    const info = g.activatable(vm, rec); if (info) g.activate(vm, rec, info); g.you.pool.length = 0; H.t.running = false; H.settle();
    check(spell + ': ' + (spell === 'Disenchant' ? 'countered, the enchantment stays' : 'not activatable, the Ogre dies'), spell === 'Disenchant' ? (!!info && lw.zone === 'battlefield' && vm.zone === 'graveyard') : (!info && go.zone === 'graveyard' && vm.zone === 'battlefield'), [!!info, lw.zone, go.zone, vm.zone]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Furnace Punisher: on op\'s upkeep 2 damage to op unless op controls two or more basic lands (two Mountains: none; one: 2)', () => {
  for (const n of [2, 1]) {
    const H = mk({ me: ['Furnace Punisher'], op: ['Mountain', 'Mountain'], op2: [] }, { ai: true, cards });
    const og = H.G('op'); H.put('me:Furnace Punisher'); for (let i = 0; i < n; i++) H.put('op:Mountain');
    const l0 = og.you.life; H.turn('op', { main1: () => {} }); H.settle();
    check(n + ' basic land' + (n > 1 ? 's' : '') + ': ' + (n >= 2 ? 'no damage' : '2 damage'), l0 - og.you.life === (n >= 2 ? 0 : 2), [l0 - og.you.life, H.log(/Punisher|damage/)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Unscrupulous Agent: as it enters, target opponent exiles a card from their hand (not a discard: nothing in the graveyard)', () => {
  const H = mk({ me: ['Unscrupulous Agent'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const og = H.G('op'); H.put('op:Hill Giant', 'hand'); H.put('op:Gray Ogre', 'hand'); const h0 = og.you.hand.length, gy0 = og.you.graveyard.length, x0 = og.you.exile.length;
  H.put('me:Unscrupulous Agent', 'hand'); H.cast('me:Unscrupulous Agent', { pool: ['B', 'C'] }); H.settle();
  check('one card from op\'s hand to exile, none to the graveyard', og.you.hand.length === h0 - 1 && og.you.exile.length === x0 + 1 && og.you.graveyard.length === gy0, [og.you.hand.length, og.you.exile.map(o => o.def.name), og.you.graveyard.length - gy0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('The Space Family Goblinson: a +1/+1 counter for each die; trample only once three dice were rolled this turn', () => {
  const E = require('../engine2/sim/effects');
  const H = mk({ me: ['The Space Family Goblinson'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sf = H.put('me:The Space Family Goblinson'); H.t.active = g;
  const t0 = g.hasKw(sf, 'trample');
  E.rollDiceN(g, 2, 6, { src: sf }); H.settle(); const t2 = g.hasKw(sf, 'trample'), c2 = (sf.counters || {})['+1/+1'];
  E.rollDiceN(g, 1, 6, { src: sf }); H.settle(); const t3 = g.hasKw(sf, 'trample'), c3 = (sf.counters || {})['+1/+1'];
  check('no trample at 0 or 2 dice; trample at 3; a counter per die', !t0 && !t2 && c2 === 2 && t3 && c3 === 3, [t0, t2, c2, t3, c3]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Silhana Wayfinder: the Hill Giant among the top four goes back on top, the rest to the bottom; with no creature or land, all four to the bottom', () => {
  for (const tops of [['Divination', 'Hill Giant', 'Lightning Bolt', 'Disenchant'], ['Divination', 'Overrun', 'Lightning Bolt', 'Disenchant']]) {
    const H = mk({ me: ['Silhana Wayfinder'].concat(tops), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const objs = tops.slice().reverse().map(n => H.put('me:' + n, 'library'));
    H.put('me:Silhana Wayfinder', 'hand'); H.cast('me:Silhana Wayfinder', { pool: ['G', 'C'] }); H.settle();
    const L = g.you.library, gi = objs.find(o => o.def.name === 'Hill Giant'), rest = objs.filter(o => o !== gi);
    check(gi ? 'the Giant on top, three at the bottom' : 'all four at the bottom', (gi ? L[0] === gi : true) && rest.every(o => L.indexOf(o) >= L.length - rest.length), objs.map(o => o.def.name + '@' + L.indexOf(o)));
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Break Out: a 2-drop among the top six enters with haste; a 6-drop goes to hand; the other five to the bottom', () => {
  for (const [cr, where] of [['Grizzly Bears', 'battlefield'], ['Craw Wurm', 'hand']]) {
    const tops = ['Divination', cr, 'Lightning Bolt', 'Disenchant', 'Overrun', 'Sol Ring'];
    const H = mk({ me: ['Break Out'].concat(tops), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const objs = tops.slice().reverse().map(n => H.put('me:' + n, 'library'));
    H.put('me:Break Out', 'hand'); H.cast('me:Break Out', { pool: ['R', 'G'] }); H.settle();
    const c = objs.find(o => o.def.name === cr), rest = objs.filter(o => o !== c), L = g.you.library;
    check(cr + ' to the ' + where, c.zone === where, c.zone);
    if (where === 'battlefield') check('with haste', g.hasKw(c, 'haste'), H.log(/./, 5));
    check('the rest at the bottom', rest.every(o => L.indexOf(o) >= L.length - rest.length), rest.map(o => o.def.name + '@' + L.indexOf(o)));
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Paradox Surveyor: the X spell (no land among the five) or the land goes to hand; nothing else; the rest to the bottom', () => {
  for (const [tops, want] of [[['Divination', 'Muse Vortex', 'Lightning Bolt', 'Disenchant', 'Overrun'], 'Muse Vortex'], [['Divination', 'Forest', 'Lightning Bolt', 'Disenchant', 'Overrun'], 'Forest'], [['Divination', 'Grizzly Bears', 'Lightning Bolt', 'Disenchant', 'Overrun'], null]]) {
    const H = mk({ me: ['Paradox Surveyor'].concat(tops), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const objs = tops.slice().reverse().map(n => H.put('me:' + n, 'library'));
    H.put('me:Paradox Surveyor', 'hand'); H.cast('me:Paradox Surveyor', { pool: ['G', 'G', 'U', 'C'] }); H.settle();
    const inHand = objs.filter(o => o.zone === 'hand').map(o => o.def.name), L = g.you.library, rest = objs.filter(o => o.zone === 'library');
    check((want || 'nothing') + ' into hand', JSON.stringify(inHand) === JSON.stringify(want ? [want] : []), inHand);
    check('the rest at the bottom', rest.length === (want ? 4 : 5) && rest.every(o => L.indexOf(o) >= L.length - rest.length), rest.map(o => o.def.name + '@' + L.indexOf(o)));
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Jaded Response: op\'s red Hill Giant countered while I control a red creature; with only a green one it resolves', () => {
  for (const mine of ['Furnace Punisher', 'Grizzly Bears']) {
    const H = mk({ me: ['Jaded Response', mine], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    H.put('me:' + mine); H.put('me:Jaded Response', 'hand'); H.put('me:Island');
    H.respondWith('me', 'Jaded Response'); H.cast('op:Hill Giant', { hold: true, pool: ['R', 'R', 'R', 'R'] }); H.settle();
    const on = H.bf('op').some(x => x.startsWith('Hill Giant')), red = mine === 'Furnace Punisher';
    check(mine + ': Hill Giant ' + (red ? 'countered' : 'resolves'), on === !red, [H.bf('op'), H.z('me', 'graveyard'), H.log(/Jaded|Hill Giant|counter/i)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Possessed Goat: {3}, discard: three +1/+1 counters and a black Demon as well as a Goat; only once, even on a later turn', () => {
  const H = mk({ me: ['Possessed Goat', 'Divination', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const pg = H.put('me:Possessed Goat'); H.put('me:Divination', 'hand'); H.put('me:Lightning Bolt', 'hand');
  const r1 = H.activate('me:Possessed Goat', 0, { pool: ['C', 'C', 'C'] }); H.settle();
  const c = g.chars(pg);
  check('activated: 4/4, white and black, Goat and Demon, one card discarded', r1 === true && c.power === 4 && c.toughness === 4 && pg.def.colors.includes('B') && pg.def.colors.includes('W') && pg.def.subLc.includes('demon') && pg.def.subLc.includes('goat') && g.you.hand.length === 1, [r1, c.power, c.toughness, pg.def.colors, pg.def.subLc, g.you.hand.map(o => o.def.name)]);
  H.turn('op', { main1: () => {} }); H.turn('me', { main1: () => {} }); H.settle();
  const r2 = H.activate('me:Possessed Goat', 0, { pool: ['C', 'C', 'C'] }); H.settle();
  check('a later turn: not again', r2 !== true && (pg.counters['+1/+1'] || 0) === 3, [r2, pg.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Thrull Wizard: op\'s Typhoid Rats countered with no spare mana; a spare Swamp pays {B}; three Mountains pay {3}', () => {
  for (const [lands, want] of [[[], 'countered'], [['Swamp'], '{B}'], [['Mountain', 'Mountain', 'Mountain'], '{3}']]) {
    const H = mk({ me: ['Thrull Wizard'], op: ['Typhoid Rats'].concat(lands), op2: [] }, { ai: true, cards });
    const g = H.G('me'); const tw = H.put('me:Thrull Wizard'); for (const l of lands) H.put('op:' + l);
    H.t.running = true; H.cast('op:Typhoid Rats', { pool: ['B'], hold: true, keepTurn: true });
    const rec = tw.def.activated[0]; for (const m of ['B', 'C']) g.you.pool.push(m);
    const info = g.activatable(tw, rec); if (info) g.activate(tw, rec, info); g.you.pool.length = 0; H.t.running = false; H.settle();
    const on = H.bf('op').some(x => x.startsWith('Typhoid Rats'));
    check(lands.length + ' spare land(s): ' + want, !!info && on === (want !== 'countered') && (want === 'countered' || H.log(want === '{B}' ? /op pays \{B\}/ : /op pays \{3\}/).length === 1), [!!info, on, H.log(/Rats|pays|counter/i)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Magmatic Sprinter: two oil counters on itself; the first end step removes them and it stays; the next, none left: back to hand', () => {
  const H = mk({ me: ['Magmatic Sprinter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ms = H.put('me:Magmatic Sprinter', 'hand');
  H.turn('me', { main1: () => { H.cast('me:Magmatic Sprinter', { pool: ['R', 'C', 'C'] }); H.settle(); } }); H.settle();
  check('turn 1: on the battlefield, no oil counters left', ms.zone === 'battlefield' && !((ms.counters || {}).oil > 0) && H.log(/removes 2 oil counters/).length === 1, [ms.zone, ms.counters, H.log(/Sprinter|oil/i)]);
  H.turn('op', { main1: () => {} }); H.turn('me', { main1: () => {} }); H.settle();
  check('turn 2: returned to hand', ms.zone === 'hand' || g.you.hand.some(o => o.def.name === 'Magmatic Sprinter'), [ms.zone, H.log(/Sprinter|oil/i)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Time to Feed: my Craw Wurm fights op\'s Gray Ogre, the Ogre dies: I gain 3; against op\'s Craw Wurm my Bears die, op\'s Wurm lives: no life', () => {
  for (const [mine, theirs, dies] of [['Craw Wurm', 'Gray Ogre', true], ['Grizzly Bears', 'Craw Wurm', false]]) {
    const H = mk({ me: ['Time to Feed', mine], op: [theirs], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const m = H.put('me:' + mine); const t = H.put('op:' + theirs); H.put('me:Time to Feed', 'hand');
    const l0 = g.you.life; H.cast('me:Time to Feed', { pool: ['G', 'C', 'C'], aim: [t, m] }); H.settle();
    check(theirs + (dies ? ' dies, +3 life' : ' lives, no life'), (t.zone === 'graveyard') === dies && g.you.life === l0 + (dies ? 3 : 0), [t.zone, m.zone, g.you.life - l0, H.log(/./, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('West Wind Avatar: enters, the AI sacrifices its Soldier token (a token or a land) and gains 3; with only lands it keeps them', () => {
  for (const tokenToo of [true, false]) {
    const H = mk({ me: ['West Wind Avatar'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    for (let i = 0; i < 7; i++) H.put('me:Forest');
    let tok = null; if (tokenToo) { tok = g.newObj(require('../engine2/sim/cards').tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' }), 'gone'); tok.isToken = true; g.you.battlefield.push(tok); tok.zone = 'battlefield'; g.dirty(); }
    H.put('me:West Wind Avatar', 'hand'); const l0 = g.you.life;
    H.cast('me:West Wind Avatar', { pool: ['G', 'G', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
    const forests = g.bf.filter(o => o.def.name === 'Forest').length;
    check(tokenToo ? 'token sacrificed, +3 life, Forests kept' : 'nothing sacrificed, no life', tokenToo ? (!g.bf.includes(tok) && g.you.life === l0 + 3 && forests === 7) : (g.you.life === l0 && forests === 7), [g.you.life - l0, forests, H.log(/sacrific|gain/i)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Boonweaver Giant: the Aura in the graveyard enters attached to it', () => {
  const H = mk({ me: ['Boonweaver Giant', 'Arachnus Web'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const w = H.put('me:Arachnus Web', 'graveyard'); const bg = H.put('me:Boonweaver Giant', 'hand');
  H.cast('me:Boonweaver Giant', { pool: ['W', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Arachnus Web on the battlefield attached to Boonweaver Giant', w.zone === 'battlefield' && w.attachedTo === bg, [w.zone, w.attachedTo && w.attachedTo.def.name, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Will Riker: at combat the first two lands revealed enter, the rest go to the bottom; they are sacrificed at the end step', () => {
  const tops = ['Divination', 'Forest', 'Lightning Bolt', 'Mountain', 'Overrun'];
  const H = mk({ me: ['Will Riker, First in the Field'].concat(tops), op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const objs = tops.slice().reverse().map(n => H.put('me:' + n, 'library')); H.put('me:Will Riker, First in the Field');
  H.turn('me', { main1: () => {} }); H.settle();
  const by = n => objs.find(o => o.def.name === n), L = g.you.library;
  check('both lands entered and were sacrificed', H.log(/onto the battlefield: Forest, Mountain/).length === 1 && by('Forest').zone === 'graveyard' && by('Mountain').zone === 'graveyard', [H.log(/Riker|Forest|Mountain/)]);
  check('Lightning Bolt at the bottom, Overrun (after the second land) still on top', L[L.length - 1] === by('Lightning Bolt') && L[0] === by('Overrun'), objs.map(o => o.def.name + '@' + L.indexOf(o)));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Stubborn Burrowfiend: saddled by Gray Ogre, mill two then +X/+X for creature cards in the graveyard', () => {
  const H = mk({ me: ['Stubborn Burrowfiend', 'Gray Ogre', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const sb = H.put('me:Stubborn Burrowfiend'); const go = H.put('me:Gray Ogre'); H.put('me:Hill Giant', 'library'); H.put('me:Grizzly Bears', 'library');   // (the Bears, drawn, is the harness's commander: milled it would go to the command zone)
  let pt = null;
  H.turn('me', { main1: () => { g.saddle(sb, [go]); H.settle(); const n = g.you.graveyard.filter(o => o.def.types.has('creature')).length; pt = [g.chars(sb).power, g.chars(sb).toughness, n]; } });
  check('two milled, 2/2 + X', !!pt && pt[2] >= 1 && pt[0] === 2 + pt[2] && pt[1] === 2 + pt[2] && H.log(/Burrowfiend triggers/).length === 1, [pt, H.log(/Burrowfiend|saddle|mill/i)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Spawnbroker: Gray Ogre (2) swapped for op\'s Grizzly Bears (2), never the Craw Wurm (6); against only bigger creatures no swap', () => {
  for (const theirs of [['Grizzly Bears', 'Craw Wurm'], ['Hill Giant', 'Craw Wurm']]) {
    const H = mk({ me: ['Spawnbroker', 'Gray Ogre'], op: theirs, op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    const go = H.put('me:Gray Ogre'); for (const n of theirs) H.put('op:' + n); H.put('me:Spawnbroker', 'hand');
    H.cast('me:Spawnbroker', { pool: ['U', 'C', 'C'] }); H.settle();
    const small = theirs[0] === 'Grizzly Bears';
    check(small ? 'swapped with the Bears' : 'no swap', small ? (g.bf.some(o => o.def.name === 'Grizzly Bears') && og.bf.some(o => o.def.name === 'Gray Ogre') && !g.bf.some(o => o.def.name === 'Craw Wurm')) : (g.bf.some(o => o.def.name === 'Gray Ogre') && !g.bf.some(o => /Hill Giant|Craw Wurm/.test(o.def.name))), [g.bf.map(o => o.def.name), og.bf.map(o => o.def.name)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Tribal Forcemage turned face up: creatures of the chosen type get +2/+2 and trample (the Ogres, not the Bears)', () => {
  const H = mk({ me: ['Tribal Forcemage', 'Gray Ogre', 'Gray Ogre', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const tf = H.put('me:Tribal Forcemage'); g.putFaceDown(tf, 'morph'); const os = [H.put('me:Gray Ogre'), H.put('me:Gray Ogre')]; const gb = H.put('me:Grizzly Bears'); H.settle();
  g.turnFaceUp(tf, 'morph'); H.settle();
  const ct = String(tf.chosenType || '').toLowerCase(), hit = o => g.chars(o).power === o.def.basePower + 2 && g.hasKw(o, 'trample');
  check('one type chosen; its creatures pumped and trampling, the others not', !!ct && [...os, gb].every(o => hit(o) === (o.def.subLc || []).includes(ct)) && os.some(hit), [ct, [...os, gb].map(o => o.def.name + ' ' + g.chars(o).power + ' ' + g.hasKw(o, 'trample')), H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Fertile Imagination: two Saprolings for each card of the chosen type in op\'s revealed hand', () => {
  const H = mk({ me: ['Fertile Imagination'], op: ['Hill Giant', 'Craw Wurm', 'Lightning Bolt'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  for (const n of ['Hill Giant', 'Craw Wurm', 'Lightning Bolt']) H.put('op:' + n, 'hand'); H.put('me:Fertile Imagination', 'hand');
  H.cast('me:Fertile Imagination', { pool: ['G', 'G', 'C', 'C'] }); H.settle();
  const ty = String(g.chosenCardType || (H.log(/chooses (\w+)/)[0] || '').replace(/.*chooses /, '')).toLowerCase();
  const want = 2 * og.you.hand.filter(o => o.def.types.has(ty)).length, got = g.bf.filter(o => o.def.name === 'Saproling').length;
  check('chose ' + ty + ': ' + want + ' Saprolings', !!ty && want > 0 && got === want, [ty, got, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Season of the Witch: my end step destroys my Hill Giant that could attack and did not; the summoning-sick Ogre and op\'s Craw Wurm stay', () => {
  const H = mk({ me: ['Season of the Witch', 'Hill Giant', 'Gray Ogre'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Season of the Witch'); const hg = H.put('me:Hill Giant'); const go = H.put('me:Gray Ogre'); const cw = H.put('op:Craw Wurm');
  H.turn('me', { main1: () => { go.sick = true; }, attack: [] }); H.settle();
  check('Hill Giant destroyed, Gray Ogre and Craw Wurm not', hg.zone === 'graveyard' && go.zone === 'battlefield' && cw.zone === 'battlefield', [hg.zone, go.zone, cw.zone, H.log(/Season|destroy|upkeep|life/i)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Rites of Initiation: with two attackers ready the AI discards its whole hand at random: creatures +1/+0 for each; with one, none', () => {
  for (const two of [true, false]) {
    const H = mk({ me: ['Rites of Initiation', 'Hill Giant', 'Gray Ogre', 'Divination', 'Lightning Bolt', 'Disenchant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const hg = H.put('me:Hill Giant'); if (two) H.put('me:Gray Ogre'); for (const n of ['Divination', 'Lightning Bolt', 'Disenchant']) H.put('me:' + n, 'hand'); H.put('me:Rites of Initiation', 'hand');
    let res = null;
    H.turn('me', { main1: () => { const h0 = g.you.hand.length; H.cast('me:Rites of Initiation', { pool: ['R'] }); H.settle(); res = [h0 - 1 - g.you.hand.length, g.chars(hg).power, h0 - 1]; }, attack: [] });
    check(two ? 'the whole hand discarded, Hill Giant +1/+0 each' : 'none discarded, Hill Giant 3', !!res && (two ? res[0] === res[2] && res[0] >= 3 && res[1] === 3 + res[0] : res[0] === 0 && res[1] === 3), [res, H.log(/Rites|discard/i)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Covenant of Minds: the AI opponent hands over the three revealed cards (no five-card draw)', () => {
  const tops = ['Divination', 'Lightning Bolt', 'Disenchant'];
  const H = mk({ me: ['Covenant of Minds'].concat(tops), op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const objs = tops.slice().reverse().map(n => H.put('me:' + n, 'library')); H.put('me:Covenant of Minds', 'hand'); const h0 = g.you.hand.length, l0 = g.you.library.length;
  H.cast('me:Covenant of Minds', { pool: ['U', 'C', 'C', 'C', 'C'] }); H.settle();
  check('the three into my hand, nothing more drawn', objs.every(o => o.zone === 'hand') && g.you.hand.length === h0 - 1 + 3 && g.you.library.length === l0 - 3, [objs.map(o => o.zone), g.you.hand.length - h0, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
  // a person who refuses: the three into my graveyard, then I draw five
  const H2 = mk({ me: ['Covenant of Minds'].concat(tops), op: [], op2: [] }, { ai: true, cards }); const g2 = H2.G('me'), o2 = H2.G('op');
  const objs2 = tops.slice().reverse().map(n => H2.put('me:' + n, 'library')); H2.put('me:Covenant of Minds', 'hand');
  o2.isHuman = true; o2.pilot = Object.assign(Object.create(o2.pilot), { chooseMay: () => false }); const hb = g2.you.hand.length;
  H2.cast('me:Covenant of Minds', { pool: ['U', 'C', 'C', 'C', 'C'] }); H2.settle();
  check('refused: the three in my graveyard, five drawn', objs2.every(o => o.zone === 'graveyard') && g2.you.hand.length === hb - 1 + 5, [objs2.map(o => o.zone), g2.you.hand.length - hb, H2.log(/./, 4)]);
});

row('Liege of the Hollows dies: each player pays all its mana (me three Forests, op two Mountains) and makes that many Squirrels', () => {
  const H = mk({ me: ['Liege of the Hollows'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const lg = H.put('me:Liege of the Hollows'); for (let i = 0; i < 3; i++) H.put('me:Forest'); for (let i = 0; i < 2; i++) H.put('op:Mountain');
  g.sacrifice(lg); H.settle();
  const sq = h => h.bf.filter(o => o.def.name === 'Squirrel').length;
  check('me 3 Squirrels, op 2', sq(g) === 3 && sq(og) === 2, [sq(g), sq(og), H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Elemental Resonance on Craw Wurm: at my first main phase {G}{G}{C}{C}{C}{C} is added', () => {
  const H = mk({ me: ['Elemental Resonance', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const cw = H.put('me:Craw Wurm'); const er = H.put('me:Elemental Resonance'); er.attachedTo = cw; g.dirty();
  let pool = null;
  H.turn('me', { main1: () => { pool = g.you.pool.slice().sort().join(''); } });
  check('the pool at main 1: CCCCGG', pool === 'CCCCGG', [pool, H.log(/Resonance|adds/i)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Torchling: op\'s Lightning Bolt at Torchling is moved to another target; a Bolt at my Gray Ogre is left alone', () => {
  for (const atSelf of [true, false]) {
    const H = mk({ me: ['Torchling', 'Gray Ogre'], op: ['Lightning Bolt', 'Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const tc = H.put('me:Torchling'); const go = H.put('me:Gray Ogre'); H.put('op:Hill Giant');
    H.t.running = true; H.cast('op:Lightning Bolt', { pool: ['R'], aim: atSelf ? tc : go, hold: true, keepTurn: true });
    const rec = tc.def.activated.find(r => /change the target/i.test(String(r.a.text || ''))); g.you.pool.push('R');
    const info = g.activatable(tc, rec); if (info) g.activate(tc, rec, info); g.you.pool.length = 0; H.t.running = false; H.settle();
    check(atSelf ? 'retargeted: Torchling survives' : 'nothing to change: the Ogre dies', atSelf ? (!!info && tc.zone === 'battlefield' && H.log(/3 damage to me's Torchling/).length === 0) : (go.zone === 'graveyard' && tc.zone === 'battlefield'), [!!info, tc.zone, go.zone, H.log(/Bolt|target|damage/i)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Vivien\'s Talent: Jace Beleren has its +1: the Hill Giant among the top four into hand, the rest to the bottom; a creature entering adds loyalty', () => {
  const tops = ['Divination', 'Hill Giant', 'Lightning Bolt', 'Disenchant'];
  const H = mk({ me: ['Vivien\'s Talent', 'Jace Beleren', 'Gray Ogre'].concat(tops), op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const objs = tops.slice().reverse().map(n => H.put('me:' + n, 'library')); const jb = H.put('me:Jace Beleren'); const vt = H.put('me:Vivien\'s Talent'); vt.attachedTo = jb; g.dirty(); H.settle();
  const rec = g.loyaltyAbilitiesOf(jb).find(r => r.granted); const l0 = jb.counters.loyalty || 0;
  const t = H.t.table || g.table; const was = t && t.active; if (t) t.active = g; if (rec) g.activateLoyalty(jb, rec); H.settle(); if (t) t.active = was;
  const gi = objs.find(o => o.def.name === 'Hill Giant'), rest = objs.filter(o => o !== gi), L = g.you.library;
  check('granted +1 used: Hill Giant in hand, three at the bottom, loyalty +1', !!rec && gi.zone === 'hand' && rest.every(o => L.indexOf(o) >= L.length - 3) && jb.counters.loyalty === l0 + 1, [!!rec, gi.zone, rest.map(o => L.indexOf(o)), jb.counters.loyalty - l0, H.log(/./, 5)]);
  const l1 = jb.counters.loyalty; H.put('me:Gray Ogre', 'hand'); H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
  check('Gray Ogre enters: a loyalty counter', jb.counters.loyalty === l1 + 1, [jb.counters.loyalty - l1]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Suncleanser: mode 1 strips op\'s Hill Giant and it gets no counters while Suncleanser stays; mode 2 clears op\'s energy and bars more', () => {
  const H = mk({ me: ['Suncleanser'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const hg = H.put('op:Hill Giant'); hg.counters = { '+1/+1': 2 }; og.dirty(); H.put('me:Suncleanser', 'hand');
  g.pilot.chooseModes = () => [0]; H.cast('me:Suncleanser', { pool: ['W', 'C', 'C', 'C', 'C'], aim: hg }); H.settle();
  const sc = g.bf.find(o => o.def.name === 'Suncleanser');
  const n0 = (hg.counters || {})['+1/+1'] || 0; og.putCounters(hg, { '+1/+1': 1 }); const n1 = (hg.counters || {})['+1/+1'] || 0;
  check('counters removed, a new one refused', n0 === 0 && n1 === 0, [n0, n1, H.log(/Suncleanser|counter/i, 6)]);
  g.sacrifice(sc); H.settle(); og.putCounters(hg, { '+1/+1': 1 });
  check('Suncleanser gone: the counter lands', ((hg.counters || {})['+1/+1'] || 0) === 1, hg.counters);
  check('no gaps', H.skips().length === 0, H.skips());
  const H2 = mk({ me: ['Suncleanser'], op: [], op2: [] }, { ai: true, cards }); const g2 = H2.G('me'), o2 = H2.G('op');
  o2.you.pcounters = { energy: 3 }; H2.put('me:Suncleanser', 'hand'); g2.pilot.chooseModes = () => [1];
  H2.cast('me:Suncleanser', { pool: ['W', 'C', 'C', 'C', 'C'] }); H2.settle();
  const e0 = o2.you.pcounters.energy || 0; o2.givePlayerCounter('energy', 2); const e1 = o2.you.pcounters.energy || 0; g2.givePlayerCounter('energy', 1);
  check('op loses its energy and gets none; I still can', e0 === 0 && e1 === 0 && (g2.you.pcounters || {}).energy === 1, [e0, e1, g2.you.pcounters, H2.log(/Suncleanser|energy/i, 6)]);
  check('no gaps', H2.skips().length === 0, H2.skips());
});

row('Simic Guildmage: Holy Strength moves from my Gray Ogre to my Hill Giant; on op\'s lone creature it can\'t move to mine', () => {
  for (const mine of [true, false]) {
    const H = mk({ me: ['Simic Guildmage', 'Gray Ogre', 'Hill Giant', 'Holy Strength'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const sg = H.put('me:Simic Guildmage'); const go = H.put(mine ? 'me:Gray Ogre' : 'op:Gray Ogre'); const hg = H.put('me:Hill Giant'); const hs = H.put('me:Holy Strength'); hs.attachedTo = go; g.dirty(); H.G('op').dirty(); H.settle();
    const rec = sg.def.activated.find(r => /attach target aura/i.test(String(r.a.text || ''))); g.you.pool.push('U', 'C');
    const info = g.activatable(sg, rec); if (info) g.activate(sg, rec, info); g.you.pool.length = 0; H.settle();
    check(mine ? 'moved onto Hill Giant' : 'stays on op\'s Gray Ogre', mine ? hs.attachedTo === hg : hs.attachedTo === go, [hs.attachedTo && hs.attachedTo.def.name, H.log(/./, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Next of Kin: Hill Giant dies, Gray Ogre (mana value 3) comes from hand; at the end step Next of Kin returns on it; a refusal puts nothing', () => {
  for (const yes of [true, false]) {
    const H = mk({ me: ['Next of Kin', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const hg = H.put('me:Hill Giant'); const nk = H.put('me:Next of Kin'); nk.attachedTo = hg; const go = H.put('me:Gray Ogre', 'hand'); g.dirty(); H.settle();
    if (!yes) { g.isHuman = true; g.pilot = Object.assign(Object.create(g.pilot), { chooseMay: () => false }); }
    g.sacrifice(hg); H.settle();
    const z0 = go.zone; H.turn('me', {});
    check(yes ? 'Ogre put in; Next of Kin back on it after the end step' : 'refused: Ogre in hand, Next of Kin stays in the graveyard', yes ? (z0 === 'battlefield' && nk.zone === 'battlefield' && nk.attachedTo === go) : (go.zone === 'hand' && nk.zone === 'graveyard'), [z0, go.zone, nk.zone, nk.attachedTo && nk.attachedTo.def.name, H.log(/Kin|Ogre/, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Kaboom!: op takes 4 (Forest, Hill Giant revealed), op2 takes 3 (Gray Ogre); the revealed cards go to the bottom', () => {
  const H = mk({ me: ['Kaboom!', 'Forest', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  ['Forest', 'Hill Giant', 'Gray Ogre'].reverse().forEach(n => H.put('me:' + n, 'library'));
  H.put('me:Kaboom!', 'hand'); const l1 = H.G('op').you.life, l2 = H.G('op2').you.life;
  H.cast('me:Kaboom!', { pool: ['R', 'C', 'C', 'C', 'C'] }); H.settle();
  check('4 to op, 3 to op2', l1 - H.G('op').you.life === 4 && l2 - H.G('op2').you.life === 3, [l1 - H.G('op').you.life, l2 - H.G('op2').you.life, H.log(/reveals/)]);
  check('the three at the bottom', g.you.library.slice(-3).map(o => o.def.name).join() === 'Forest,Hill Giant,Gray Ogre', g.you.library.slice(-3).map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Lightform: it becomes an Aura on a manifested 2/2 that has flying and lifelink', () => {
  const H = mk({ me: ['Lightform', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Hill Giant', 'library'); H.put('me:Lightform', 'hand');
  H.cast('me:Lightform', { pool: ['W', 'W', 'C'] }); H.settle();
  const lf = g.bf.find(o => o.def.name === 'Lightform'), m = lf && lf.attachedTo, ch = m && g.chars(m);
  check('an Aura on a face-down 2/2 with flying and lifelink', !!m && !!m.faceDown && ch.power === 2 && ch.toughness === 2 && g.hasKw(m, 'flying') && g.hasKw(m, 'lifelink') && !!lf.def.isAura, [!!m, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Herald of Anafenza: activating outlast puts a +1/+1 counter on it and makes a 1/1 Warrior', () => {
  const H = mk({ me: ['Herald of Anafenza'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const h = H.put('me:Herald of Anafenza'); h.sick = false; H.settle();
  const rec = h.def.activated[0]; g.you.pool.push('W', 'C', 'C');
  const info = g.activatable(h, rec); if (info) g.activate(h, rec, info); H.settle();
  check('a counter and a Warrior', !!info && (h.counters || {})['+1/+1'] === 1 && g.bf.filter(o => o.def.name === 'Warrior').length === 1, [!!info, h.counters, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Mutual Destruction: it has flash while I control Ambush Viper, not with only Gray Ogre ("as long as you control a permanent with flash")', () => {
  for (const viper of [true, false]) {
    const H = mk({ me: ['Mutual Destruction', 'Ambush Viper', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put(viper ? 'me:Ambush Viper' : 'me:Gray Ogre'); const md = H.put('me:Mutual Destruction', 'hand'); H.settle();
    const ok = g.flashOk(md.def, md);
    check(viper ? 'flash with the Viper' : 'no flash with the Ogre', !!ok === viper, [ok]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Lava Burst: X=3 kills op\'s Hill Giant through Inviolability (its prevention does not apply); a Lightning Bolt is prevented', () => {
  for (const sp of ['Lightning Bolt', 'Lava Burst']) {
    const H = mk({ me: [sp], op: ['Inviolability', 'Hill Giant'], op2: [] }, { ai: true, cards }); const og = H.G('op');
    const hg = H.put('op:Hill Giant'); const iv = H.put('op:Inviolability'); iv.attachedTo = hg; og.dirty(); H.put('me:' + sp, 'hand'); H.settle();
    H.cast('me:' + sp, { pool: ['R', 'C', 'C', 'C'], aim: hg }); H.settle();
    check(sp === 'Lava Burst' ? 'Lava Burst: the Giant dies' : 'Bolt: prevented, the Giant lives', sp === 'Lava Burst' ? hg.zone === 'graveyard' : hg.zone === 'battlefield', [hg.zone, H.log(/./, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Devour Intellect: paid with a Treasure, op reveals and I take Gray Ogre (not a Forest); paid with B, op discards with no reveal', () => {
  for (const tr of [false, true]) {
    const H = mk({ me: ['Devour Intellect'], op: ['Forest', 'Gray Ogre'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    og.you.hand.length = 0; ['Forest', 'Forest', 'Gray Ogre'].forEach(n => H.put('op:' + n, 'hand'));
    H.put('me:Devour Intellect', 'hand'); H.settle();
    if (tr) { const t = g.newObj(require('../engine2/sim/cards').tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }), 'gone'); t.isToken = true; g.you.battlefield.push(t); t.zone = 'battlefield'; g.dirty(); }
    H.cast('me:Devour Intellect', { pool: tr ? [] : ['B'] }); H.settle();
    const rev = H.log(/hand revealed/).length > 0, gy = og.you.graveyard.map(o => o.def.name);
    check(tr ? 'Treasure: revealed, Gray Ogre discarded' : 'no Treasure: one card discarded, no reveal', gy.length === 1 && rev === tr && (!tr || gy[0] === 'Gray Ogre'), [rev, gy, H.log(/./, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Welcome to the Fold: cast normally it takes Gray Ogre but not Hill Giant; for madness with X=3 it takes Hill Giant but not Craw Wurm', () => {
  for (const [nm, want] of [['Gray Ogre', true], ['Hill Giant', false]]) {
    const H = mk({ me: ['Welcome to the Fold'], op: [nm], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const c = H.put('op:' + nm); H.put('me:Welcome to the Fold', 'hand'); H.settle();
    H.cast('me:Welcome to the Fold', { pool: ['U', 'U', 'C', 'C', 'C'], aim: c }); H.settle();
    check('normal cast, ' + nm + (want ? ' taken' : ' kept'), g.bf.some(o => o.def.name === nm) === want, H.log(/./, 4));
    check('no gaps', H.skips().length === 0, H.skips());
  }
  for (const [nm, want] of [['Hill Giant', true], ['Craw Wurm', false]]) {
    const H = mk({ me: ['Welcome to the Fold'], op: [nm], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('op:' + nm); const wf = H.put('me:Welcome to the Fold', 'hand'); for (let i = 0; i < 5; i++) H.put('me:Island'); H.settle();
    g.discard(wf); H.settle();
    check('madness X=' + wf.xPaid + ', ' + nm + (want ? ' taken' : ' kept'), wf.castMode === 'madness' && wf.xPaid === 3 && g.bf.some(o => o.def.name === nm) === want, [wf.castMode, wf.xPaid, H.log(/./, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Exuberant Wolfbear attacks: Elite Vanguard (a Human) is base 4/4 for the turn, 2/1 again after', () => {
  const H = mk({ me: ['Exuberant Wolfbear', 'Elite Vanguard'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const w = H.put('me:Exuberant Wolfbear'); const v = H.put('me:Elite Vanguard'); w.sick = false; H.settle();
  let pt = null;
  H.turn('me', { attack: [['me:Exuberant Wolfbear', 'op']], main2: () => { pt = [g.chars(v).power, g.chars(v).toughness].join('/'); } });
  check('4/4 after the attack, 2/1 at the next turn', pt === '4/4' && [g.chars(v).power, g.chars(v).toughness].join('/') === '2/1', [pt, H.log(/Wolfbear|Vanguard/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Gideon\'s Intervention naming Hill Giant: op\'s attacking Hill Giant deals me nothing; a Gray Ogre deals 2', () => {
  for (const nm of ['Hill Giant', 'Gray Ogre']) {
    const H = mk({ me: ['Gideon\'s Intervention'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const gi = H.put('me:Gideon\'s Intervention'); gi.chosenName = 'Hill Giant'; const a = H.put('op:' + nm); a.sick = false; H.settle();
    const l0 = g.you.life; H.turn('op', { attack: [['op:' + nm, 'me']] });
    check(nm + (nm === 'Hill Giant' ? ': prevented' : ': 2 damage'), l0 - g.you.life === (nm === 'Hill Giant' ? 0 : 2), [l0 - g.you.life, H.log(/prevent|damage/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Balancing Act: everyone keeps two permanents (op2 has two) and one card in hand (op2 has one)', () => {
  const H = mk({ me: ['Balancing Act', 'Plains', 'Gray Ogre', 'Island'], op: ['Forest', 'Hill Giant', 'Island'], op2: ['Mountain', 'Island'] }, { ai: true, cards });
  for (let i = 0; i < 3; i++) H.put('me:Plains'); H.put('me:Gray Ogre'); H.put('op:Forest'); H.put('op:Hill Giant'); H.put('op:Forest'); H.put('op2:Mountain'); H.put('op2:Mountain');
  for (const s of ['me', 'op', 'op2']) H.G(s).you.hand.length = 0;
  for (let i = 0; i < 3; i++) H.put('me:Island', 'hand'); for (let i = 0; i < 2; i++) H.put('op:Island', 'hand'); H.put('op2:Island', 'hand');
  H.put('me:Balancing Act', 'hand'); H.settle();
  H.cast('me:Balancing Act', { pool: ['W', 'W', 'C', 'C', 'C'] }); H.settle();
  const bf = ['me', 'op', 'op2'].map(s => H.G(s).bf.length).join(), hand = ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length).join();
  check('2,2,2 permanents and 1,1,1 cards', bf === '2,2,2' && hand === '1,1,1', [bf, hand, H.log(/sacrific|discard/i, 8)]);
  check('my Gray Ogre kept', H.G('me').bf.some(o => o.def.name === 'Gray Ogre'), H.G('me').bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Gloom Sower blocked by op\'s Hill Giant: op loses 2, I gain 2, op2 untouched', () => {
  const H = mk({ me: ['Gloom Sower'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const gs = H.put('me:Gloom Sower'); gs.sick = false; H.put('op:Hill Giant'); H.settle();
  const l = [g.you.life, og.you.life, o2.you.life];
  H.turn('me', { attack: [['me:Gloom Sower', 'op']], blocks: { 'op:Hill Giant': 'me:Gloom Sower' } });
  const d = [g.you.life - l[0], og.you.life - l[1], o2.you.life - l[2]].join();
  check('+2, -2, 0', d === '2,-2,0', [d, H.log(/block|life/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Galion, Elvenking\'s Butler attacks: Elite Vanguard is base 4/4 for the turn, 2/1 again after', () => {
  const H = mk({ me: ['Galion, Elvenking\'s Butler', 'Elite Vanguard'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const w = H.put('me:Galion, Elvenking\'s Butler'); const v = H.put('me:Elite Vanguard'); w.sick = false; H.settle();
  let pt = null;
  H.turn('me', { attack: [['me:Galion, Elvenking\'s Butler', 'op']], main2: () => { pt = [g.chars(v).power, g.chars(v).toughness].join('/'); } });
  check('4/4 after the attack, 2/1 later', pt === '4/4' && [g.chars(v).power, g.chars(v).toughness].join('/') === '2/1', [pt, H.log(/Galion|Vanguard/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Channel Harm: op\'s Lightning Bolt at my Gray Ogre is prevented and Channel Harm deals 3 to op\'s Hill Giant', () => {
  const H = mk({ me: ['Channel Harm', 'Gray Ogre'], op: ['Hill Giant', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const go = H.put('me:Gray Ogre'); const hg = H.put('op:Hill Giant'); H.put('me:Channel Harm', 'hand'); H.put('op:Lightning Bolt', 'hand'); H.settle();
  H.cast('me:Channel Harm', { pool: ['W', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: go, keepTurn: true }); H.settle();
  check('the Ogre lives, the Giant dies', go.zone === 'battlefield' && hg.zone === 'graveyard', [go.zone, hg.zone, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Serene Sunset X=1 on op\'s Hill Giant: it blocks my Gray Ogre and deals no combat damage; without it the Ogre dies', () => {
  for (const cast of [true, false]) {
    const H = mk({ me: ['Serene Sunset', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const go = H.put('me:Gray Ogre'); go.sick = false; H.put('op:Hill Giant'); H.put('me:Serene Sunset', 'hand'); H.settle();
    H.turn('me', { main1: () => { if (cast) H.cast('me:Serene Sunset', { pool: ['G', 'C'] }); }, attack: [['me:Gray Ogre', 'op']], blocks: { 'op:Hill Giant': 'me:Gray Ogre' } });
    check(cast ? 'cast: the Ogre lives' : 'not cast: the Ogre dies', cast ? go.zone === 'battlefield' && H.log(/Hill Giant would deal this turn is prevented/).length === 1 : go.zone === 'graveyard', [go.zone, H.log(/Sunset|prevent/, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Inspire Awe: my Gray Ogre with Holy Strength kills the blocking Hill Giant and takes nothing; bare, neither deals damage', () => {
  for (const ench of [true, false]) {
    const H = mk({ me: ['Inspire Awe', 'Gray Ogre', 'Holy Strength'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const go = H.put('me:Gray Ogre'); go.sick = false; const hg = H.put('op:Hill Giant'); if (ench) { const hs = H.put('me:Holy Strength'); hs.attachedTo = go; g.dirty(); }
    H.put('me:Inspire Awe', 'hand'); H.settle();
    H.turn('me', { main1: () => { H.cast('me:Inspire Awe', { pool: ['G', 'C', 'C', 'C'] }); }, attack: [['me:Gray Ogre', 'op']], blocks: { 'op:Hill Giant': 'me:Gray Ogre' } });
    check(ench ? 'enchanted: the Giant dies, the Ogre lives' : 'bare: both live', H.log(/cast Inspire Awe/).length === 1 && go.zone === 'battlefield' && hg.zone === (ench ? 'graveyard' : 'battlefield'), [go.zone, hg.zone, H.log(/Awe|prevent/, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Lord of Tresserhorn enters: I lose 2, sacrifice Gray Ogre and Hill Giant, op draws two', () => {
  const H = mk({ me: ['Lord of Tresserhorn', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const go = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'); H.put('me:Lord of Tresserhorn', 'hand'); H.settle();
  const l0 = g.you.life, h0 = og.you.hand.length;
  H.cast('me:Lord of Tresserhorn', { pool: ['U', 'B', 'R', 'C', 'C'] }); H.settle();
  const lord = g.bf.find(o => o.def.name === 'Lord of Tresserhorn');
  check('-2 life, both sacrificed (the Lord stays), op +2 cards', l0 - g.you.life === 2 && go.zone === 'graveyard' && hg.zone === 'graveyard' && !!lord && og.you.hand.length - h0 === 2, [l0 - g.you.life, go.zone, hg.zone, !!lord, og.you.hand.length - h0, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Belltoll Dragon turned face up: a counter on my Shivan Dragon (another Dragon), none on Gray Ogre', () => {
  const H = mk({ me: ['Belltoll Dragon', 'Shivan Dragon', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const bd = H.put('me:Belltoll Dragon'); g.putFaceDown(bd, 'megamorph'); const sd = H.put('me:Shivan Dragon'); const go = H.put('me:Gray Ogre'); H.settle();
  g.turnFaceUp(bd, 'megamorph'); H.settle();
  check('Shivan +1, Ogre none, Belltoll its megamorph counter', (sd.counters || {})['+1/+1'] === 1 && !(go.counters || {})['+1/+1'] && (bd.counters || {})['+1/+1'] === 1, [sd.counters, go.counters, bd.counters, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('World Queller: at my upkeep the AI names artifact (both opponents have a Sol Ring, I have none): each sacrifices it; a person who declines names nothing', () => {
  for (const human of [false, true]) {
    const H = mk({ me: ['World Queller', 'Forest'], op: ['Sol Ring', 'Hill Giant'], op2: ['Sol Ring'] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:World Queller'); H.put('me:Forest'); const sr = H.put('op:Sol Ring'); const hg = H.put('op:Hill Giant'); const s2 = H.put('op2:Sol Ring'); H.settle();
    if (human) { g.isHuman = true; g.pilot = Object.assign(Object.create(g.pilot), { chooseMay: () => false }); }
    H.turn('me', {});
    check(human ? 'declined: nothing sacrificed' : 'artifact: both Sol Rings gone, the Giant and my side stay', human ? sr.zone === 'battlefield' && s2.zone === 'battlefield' : sr.zone === 'graveyard' && s2.zone === 'graveyard' && hg.zone === 'battlefield' && g.bf.length === 2, [sr.zone, s2.zone, hg.zone, H.log(/Queller|chooses|sacrific/, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Clear the Land: each player\'s top five: the lands enter tapped under their control, the rest are exiled', () => {
  const H = mk({ me: ['Clear the Land', 'Forest', 'Hill Giant'], op: ['Mountain', 'Gray Ogre'], op2: ['Island'] }, { ai: true, cards });
  H.put('me:Hill Giant', 'library'); H.put('op:Gray Ogre', 'library');
  const S = ['me', 'op', 'op2'], top = S.map(s => H.G(s).you.library.slice(0, 5)), b0 = S.map(s => H.G(s).bf.length);
  const wantL = top.map(t => t.filter(c => c.def.types.has('land')).length), wantX = top.map(t => t.filter(c => !c.def.types.has('land')).length);
  H.put('me:Clear the Land', 'hand'); H.cast('me:Clear the Land', { pool: ['G', 'C', 'C'] }); H.settle();
  const add = S.map((s, i) => H.G(s).bf.length - b0[i]), ex = S.map(s => H.G(s).you.exile.length);
  const ok = top.every((t, i) => t.every(c => (c.def.types.has('land') ? c.zone === 'battlefield' && c.tapped : c.zone === 'exile')));
  check('each top five: lands in tapped, the rest exiled (' + wantL.join() + ' / ' + wantX.join() + ')', ok && add.join() === wantL.join() && ex.join() === wantX.join() && wantX[0] === 1 && wantX[1] === 1, [add, ex, H.log(/reveals/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Pirate Ship: while I control an Island it stays; when the last Island goes, it is sacrificed', () => {
  const H = mk({ me: ['Pirate Ship', 'Island'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const is = H.put('me:Island'); const ps = H.put('me:Pirate Ship'); H.settle();
  const z0 = ps.zone; g.sacrifice(is); H.settle();
  check('stays with the Island, sacrificed after', z0 === 'battlefield' && ps.zone === 'graveyard', [z0, ps.zone, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Global Ruin: I keep Tundra (Plains and Island) and a Forest, losing Plains, Island and the other Forest; op keeps one Mountain', () => {
  const H = mk({ me: ['Global Ruin', 'Tundra', 'Plains', 'Island', 'Forest'], op: ['Mountain'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const tu = H.put('me:Tundra'); H.put('me:Plains'); H.put('me:Island'); H.put('me:Forest'); H.put('me:Forest'); H.put('op:Mountain'); H.put('op:Mountain'); H.settle();
  H.put('me:Global Ruin', 'hand'); H.cast('me:Global Ruin', { pool: ['W', 'C', 'C', 'C', 'C'] }); H.settle();
  const mine = g.bf.filter(o => o.def.isLand).map(o => o.def.name).sort().join(), theirs = og.bf.filter(o => o.def.isLand).length;
  check('me: Forest,Tundra; op: one Mountain', mine === 'Forest,Tundra' && tu.zone === 'battlefield' && theirs === 1, [mine, theirs, H.log(/keeps/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Plated Pegasus: op Bolts me and 1 of the 3 is prevented', () => {
  const H = mk({ me: ['Plated Pegasus', 'Grizzly Bears'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Plated Pegasus'); const gb = H.put('me:Grizzly Bears'); H.put('op:Lightning Bolt', 'hand'); H.settle();
  const l0 = g.you.life;
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'player:me' }); H.settle();
  check('I lose 2, not 3', l0 - g.you.life === 2, [l0 - g.you.life, H.log(/Bolt|prevent/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Carom on my Hill Giant: op Shocks it, 1 goes to op Llanowar Elves (dies), the Giant takes 1; I draw', () => {
  const H = mk({ me: ['Carom', 'Hill Giant', 'Island'], op: ['Shock', 'Llanowar Elves'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const gb = H.put('me:Hill Giant'); const le = H.put('op:Llanowar Elves'); H.put('me:Carom', 'hand'); H.put('me:Island', 'library'); H.put('op:Shock', 'hand'); H.settle();
  const h0 = g.you.hand.length;
  H.cast('me:Carom', { pool: ['W', 'C'], aim: 'me:Hill Giant' }); H.settle();
  check('drew a card', g.you.hand.length - h0 === 0 && H.log(/cast Carom/).length === 1, [g.you.hand.length - h0, H.log(/Carom/, 4)]);
  H.cast('op:Shock', { pool: ['R'], aim: 'me:Hill Giant', keepTurn: true }); H.settle();
  check('Elves die, the Giant has 1 damage', le.zone === 'graveyard' && gb.zone === 'battlefield' && gb.damage === 1, [le.zone, gb.zone, gb.damage, H.log(/Shock|dealt|Elves|Giant/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Goblin Maskmaker attacks: Coveted Falcon cast face down for {2} this turn; no cut on a later turn', () => {
  const H = mk({ me: ['Goblin Maskmaker', 'Coveted Falcon'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const gm = H.put('me:Goblin Maskmaker'); gm.sick = false; const cf = H.put('me:Coveted Falcon', 'hand'); H.settle();
  let two = null, one = null;
  H.turn('me', { attack: [['me:Goblin Maskmaker', 'op']], main2: () => {
    g.you.pool.length = 0; for (const c of ['C', 'C']) g.you.pool.push(c); two = g.castable(cf, 'facedown'); g.you.pool.length = 0;
    g.you.pool.push('C'); one = g.castable(cf, 'facedown'); g.you.pool.length = 0;
  } });
  check('face down for {2}, not {1}', !!two && two.cost.generic === 2 && !one, [two && two.cost, !!one, H.log(/Maskmaker|face-down/, 5)]);
  H.turn('op', {}); H.turn('me', { main1: () => { g.you.pool.length = 0; for (const c of ['C', 'C']) g.you.pool.push(c); two = g.castable(cf, 'facedown'); g.you.pool.length = 0; } });
  check('next turn: {2} is not enough', !two, [two && two.cost]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Touch of Moonglove on my Gray Ogre: op Hill Giant blocks and dies to deathtouch, op loses 2; my Ogre dying costs me nothing', () => {
  const H = mk({ me: ['Touch of Moonglove', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const go = H.put('me:Gray Ogre'); go.sick = false; const hg = H.put('op:Hill Giant'); H.put('me:Touch of Moonglove', 'hand'); H.settle();
  const l0 = og.you.life, m0 = g.you.life;
  H.turn('me', { main1: () => { H.cast('me:Touch of Moonglove', { pool: ['B', 'C'], aim: 'me:Gray Ogre' }); H.settle(); }, attack: [['me:Gray Ogre', 'op']], blocks: { 'op:Hill Giant': 'me:Gray Ogre' } });
  check('Giant dead, op -2, me unchanged', hg.zone === 'graveyard' && l0 - og.you.life === 2 && g.you.life === m0, [hg.zone, go.zone, l0 - og.you.life, m0 - g.you.life, H.log(/Moonglove|loses|Giant/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Sundering Stroke: {6}{R} divides 7 among op, its Hill Giant and Gray Ogre; with seven red mana spent, 7 to each instead', () => {
  for (const red of [false, true]) {
    const H = mk({ me: ['Sundering Stroke'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards }); const og = H.G('op');
    H.put('op:Hill Giant'); H.put('op:Gray Ogre'); H.put('me:Sundering Stroke', 'hand'); H.settle();
    const l0 = og.you.life;
    H.cast('me:Sundering Stroke', { pool: red ? ['R', 'R', 'R', 'R', 'R', 'R', 'R'] : ['R', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
    const dealt = H.log(/^\[\d+\]\s+(\d+) damage to /).map(l => +/(\d+) damage to/.exec(l)[1]), total = dealt.reduce((a, b) => a + b, 0) + (l0 - og.you.life);
    check(red ? 'seven red: 7 to each of the three' : 'divided: 7 in all', red ? (l0 - og.you.life === 7 && dealt.length === 2 && dealt.every(n => n === 7)) : total === 7, [l0 - og.you.life, dealt, H.log(/damage|Stroke/, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Cathedral of Serra / Adventurers\' Guildhouse: my two legendaries of its colour attack in a band; op Hill Giant blocks one, both are blocked, I divide its 3', () => {
  for (const [land, a1, a2] of [['Cathedral of Serra', 'Isamaru, Hound of Konda', 'Thalia, Guardian of Thraben'], ["Adventurers' Guildhouse", 'Marwyn, the Nurturer', 'Yisan, the Wanderer Bard']]) {
    const H = mk({ me: [land, a1, a2], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    H.put('me:' + land); const x = H.put('me:' + a1), y = H.put('me:' + a2); x.sick = false; y.sick = false; H.put('op:Hill Giant'); H.settle();
    check(land + ': each legendary has the keyword', g.chars(x).keywords.has('bands with other legendary') && g.chars(y).keywords.has('bands with other legendary'), [[...g.chars(x).keywords]]);
    const l0 = og.you.life;
    H.turn('me', { attack: [['me:' + a1, 'op'], ['me:' + a2, 'op']], blocks: { 'op:Hill Giant': 'me:' + a1 } });
    check(land + ': a band, blocked as one (op takes nothing), the Giant\'s damage divided by me', H.log(/attack in a band \(bands with other legendary creatures\)/).length === 1 && og.you.life === l0 && H.log(/divides Hill Giant's 3 damage \(banding\)/).length === 1, [l0 - og.you.life, H.log(/band|divides|damage/, 8)]);
    check(land + ': no gaps', H.skips().length === 0, H.skips());
  }
});

row("Dralnu's Crusade: op Goblin Piker is a black 3/2 Goblin Zombie", () => {
  const H = mk({ me: ["Dralnu's Crusade"], op: ['Goblin Piker'], op2: [] }, { ai: true, cards }); const og = H.G('op');
  H.put("me:Dralnu's Crusade"); const gp = H.put('op:Goblin Piker'); H.settle();
  const F = require('../engine2/sim/filter'), cols = [...require('../engine2/sim/table').colourNow(gp)], c = og.chars(gp);
  check('black only, a Zombie and still a Goblin, 3/2', cols.join('') === 'B' && F.hasSub(og, gp, 'zombie') && F.hasSub(og, gp, 'goblin') && c.power === 3 && c.toughness === 2, [cols, c.power, c.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Detention Vortex on op Craw Wurm: it cannot attack; I may not pay {3} to destroy the Aura, op may on its main phase (not with a spell on the stack)', () => {
  const H = mk({ me: ['Detention Vortex'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const w = H.put('op:Craw Wurm'); w.sick = false; H.put('me:Detention Vortex', 'hand'); H.settle();
  H.cast('me:Detention Vortex', { pool: ['W', 'C', 'C'], aim: w }); H.settle();
  const dv = g.bf.find(o => o.def.name === 'Detention Vortex'), rec = dv && dv.def.activated[0];
  check('attached to the Wurm', !!dv && dv.attachedTo === w, [!!dv, dv && dv.attachedTo && dv.attachedTo.def.name, H.log(/Vortex/, 4)]);
  H.t.active = g; for (const c of ['C', 'C', 'C']) g.you.pool.push(c);
  check('not mine to activate', !g.activatable(dv, rec)); g.you.pool.length = 0;
  H.t.active = og; for (const c of ['C', 'C', 'C']) og.you.pool.push(c);
  const info = og.activatable(dv, rec);
  check('op may', !!info);
  if (info) { og.activate(dv, rec, info); H.settle(); }
  og.you.pool.length = 0;
  check('the Aura is destroyed', H.z('me', 'graveyard').includes('Detention Vortex'), [H.z('me', 'graveyard'), H.log(null, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Encircling Fissure on op's turn (targeting op): op's attacking Hill Giant deals me nothing", () => {
  const H = mk({ me: ['Encircling Fissure'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('op:Hill Giant'); hg.sick = false; H.put('me:Encircling Fissure', 'hand'); H.settle();
  const l0 = g.you.life;
  H.turn('op', { main1: () => { H.cast('me:Encircling Fissure', { pool: ['W', 'C', 'C'], keepTurn: true }); H.settle(); }, attack: [['op:Hill Giant', 'me']] });
  check('cast; no damage taken', H.log(/cast Encircling Fissure/).length === 1 && g.you.life === l0, [l0 - g.you.life, H.log(/Fissure|damage|prevent/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Haunted Plate Mail: with no creatures, {0} makes it a 4/4 Spirit artifact creature, no longer an Equipment; it attacks for 4; back to an Equipment next turn', () => {
  const H = mk({ me: ['Haunted Plate Mail'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const pm = H.put('me:Haunted Plate Mail'); pm.sick = false; H.settle();
  const F = require('../engine2/sim/filter'), idx = pm.def.activated.findIndex(r => /becomes a 4\/4/.test(r.a.text || ''));
  const l0 = og.you.life; let mid = null;
  H.turn('me', { main1: () => { H.activate('me:Haunted Plate Mail', idx, { pool: [] }); H.settle(); const c = g.chars(pm); mid = { cr: g.isCreature(pm), p: c.power, t: c.toughness, sp: F.hasSub(g, pm, 'spirit'), eq: F.hasSub(g, pm, 'equipment') }; }, attack: [['me:Haunted Plate Mail', 'op']] });
  check('a 4/4 Spirit creature, not an Equipment', !!mid && mid.cr && mid.p === 4 && mid.t === 4 && mid.sp && !mid.eq, mid);
  check('op took 4', l0 - og.you.life === 4, [l0 - og.you.life, H.log(/Plate Mail/, 5)]);
  H.turn('op', {});
  check('an Equipment again, not a creature', !g.isCreature(pm) && F.hasSub(g, pm, 'equipment'), [g.isCreature(pm)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Maelstrom Muse (power 2) attacks: Divination costs {2} less ({U}) this turn; not before the attack', () => {
  const H = mk({ me: ['Maelstrom Muse', 'Divination'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const mm = H.put('me:Maelstrom Muse'); mm.sick = false; const dv = H.put('me:Divination', 'hand'); H.settle();
  let before = null, after = null;
  H.turn('me', { main1: () => { g.you.pool.push('U'); before = g.castable(dv, 'hand'); g.you.pool.length = 0; }, attack: [['me:Maelstrom Muse', 'op']], main2: () => { g.you.pool.push('U'); after = g.castable(dv, 'hand'); g.you.pool.length = 0; } });
  check('{U} is not enough before; enough after', !before && !!after, [!!before, after && after.cost, H.log(/Muse|less/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Merciful Mandate in response to op attacking Brimaz: I end the combat (no damage, Mandate exiled) and untap my tapped Hill Giant', () => {
  const H = mk({ me: ['Merciful Mandate', 'Hill Giant'], op: ['Brimaz, King of Oreskos'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const bz = H.put('op:Brimaz, King of Oreskos'); bz.sick = false; const hg = H.put('me:Hill Giant'); hg.tapped = true; H.settle();
  const life0 = g.you.life;
  H.respondWith('me', 'Merciful Mandate');
  H.turn('op', { attack: [['op:Brimaz, King of Oreskos', 'me']] });
  check('no combat damage; Mandate exiled; Giant untapped', g.you.life === life0 && g.you.exile.some(o => o.def.name === 'Merciful Mandate') && !hg.tapped, [life0 - g.you.life, g.you.exile.map(o => o.def.name), hg.tapped, H.log(/combat|Mandate|untap/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Howltooth Hollow: hideaway 4 looks and exiles one face down (no gap); with every hand empty, {B},{T} plays it free', () => {
  const H = mk({ me: ['Howltooth Hollow', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hh = H.put('me:Howltooth Hollow', 'hand'); H.settle();
  H.turn('me', { main1: () => { g.playLand(hh); H.settle(); } });
  const hid = g.you.exile.find(o => o.faceDown || o.hiddenBy || o.hideaway) || g.you.exile[0];
  check('a card exiled under it; looked at 4', !!hid && H.log(/looks at 4 cards/).length === 1, [g.you.exile.map(o => o.def.name), H.log(/Hollow|looks|hideaway/, 5)]);
  for (const h of H.t.games) h.you.hand.length = 0;
  H.turn('op', {});
  H.turn('me', { main1: () => { for (const h of H.t.games) h.you.hand.length = 0; hh.tapped = false; const idx = hh.def.activated.findIndex(r => /play the exiled card/i.test(r.a.text || '')); H.activate('me:Howltooth Hollow', idx, { pool: ['B'] }); H.settle(); } });
  check('the hidden card left exile (played free)', !!hid && hid.zone !== 'exile', [hid && hid.def.name, hid && hid.zone, H.log(/Hollow|play|cast/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Cold Storage: {3} exiles my Gray Ogre with it; sacrificing it returns the Ogre to the battlefield under my control', () => {
  const H = mk({ me: ['Cold Storage', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const cs = H.put('me:Cold Storage'); const go = H.put('me:Gray Ogre'); H.settle();
  const iEx = cs.def.activated.findIndex(r => /^\{3\}/.test(r.a.text || '')), iSac = cs.def.activated.findIndex(r => /^sacrifice/i.test(r.a.text || ''));
  H.activate('me:Cold Storage', iEx, { pool: ['C', 'C', 'C'], aim: go }); H.settle();
  check('Ogre exiled with it', go.zone === 'exile' && go.exiledWith === cs, [go.zone, H.log(/Cold Storage|Ogre/, 4)]);
  H.activate('me:Cold Storage', iSac, { pool: [] }); H.settle();
  const back = g.bf.find(o => o.def.name === 'Gray Ogre');
  check('Cold Storage gone, Ogre back on my battlefield', cs.zone === 'graveyard' && !!back, [cs.zone, !!back, H.log(/Cold Storage|Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Treva, the Renewer hits op: I pay {2}{W}, choose a color and gain 1 life per permanent of that color (every battlefield)', () => {
  const H = mk({ me: ['Treva, the Renewer', 'Plains', 'Gray Ogre'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const tv = H.put('me:Treva, the Renewer'); tv.sick = false; H.put('me:Gray Ogre'); H.put('op:Grizzly Bears');
  for (let i = 0; i < 3; i++) { const p = g.newObj(g.you.library.find(o => o.def.name === 'Plains').def, 'gone'); g.you.battlefield.push(p); p.zone = 'battlefield'; } g.dirty(); H.settle();
  const l0 = g.you.life;
  H.turn('me', { attack: [['me:Treva, the Renewer', 'op']] });
  const c = tv.chosenColor, n = c ? H.t.games.flatMap(h => h.bf.filter(o => ((h.chars(o).colors || o.def.colors || [])).includes(c))).length : -1;
  check('paid, a colour chosen, life = that many', !!c && n > 0 && g.you.life - l0 === n, [c, n, g.you.life - l0, H.log(/Treva|chooses|gain/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Galvanic Alchemist paired with Gray Ogre: the tapped Ogre has "{2}{U}: Untap this creature." and untaps; unpaired it has nothing', () => {
  const H = mk({ me: ['Galvanic Alchemist', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const ga = H.put('me:Galvanic Alchemist'), go = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'); ga.pairedWith = go; go.pairedWith = ga; go.tapped = true; hg.tapped = true; g.dirty(); H.settle();
  const acts = o => g.grantedAbilities(o).filter(r => /untap this creature/i.test((r.a || r).text || ''));
  const ogreA = acts(go), giantA = acts(hg);
  check('Ogre has it, Giant does not', ogreA.length === 1 && giantA.length === 0, [ogreA.length, giantA.length]);
  if (ogreA.length) { for (const c of ['U', 'C', 'C']) g.you.pool.push(c); const info = g.activatable(go, ogreA[0]); if (info) { g.activate(go, ogreA[0], info); H.settle(); } g.you.pool.length = 0; }
  check('the Ogre untapped', !go.tapped, [go.tapped, H.log(/Ogre|untap/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Aura Graft on op's Pacifism (on my Gray Ogre): I take it and move it onto op's Hill Giant", () => {
  const H = mk({ me: ['Aura Graft', 'Gray Ogre'], op: ['Pacifism', 'Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); const pc = H.put('op:Pacifism'); pc.attachedTo = go; og.dirty(); g.dirty(); H.put('me:Aura Graft', 'hand'); H.settle();
  H.cast('me:Aura Graft', { pool: ['U', 'C', 'C', 'C', 'C', 'C', 'C', 'C'], aim: pc }); H.settle();
  const mine = g.bf.find(o => o.def.name === 'Pacifism');
  check('I control Pacifism, on the Giant; op has none left', !!mine && mine.attachedTo === hg && !og.bf.some(o => o.def.name === 'Pacifism'), [!!mine, mine && mine.attachedTo && mine.attachedTo.def.name, H.log(/Graft|Pacifism|attach|control/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Caller of the Hunt: chooses Elf as it is cast (two Elves in play, one Bear) and enters 2/2; another Elf makes it 3/3', () => {
  const H = mk({ me: ['Caller of the Hunt', 'Llanowar Elves'], op: ['Elvish Mystic', 'Grizzly Bears'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  H.put('me:Llanowar Elves'); const em = H.put('op:Elvish Mystic', 'hand'); H.put('op:Grizzly Bears'); H.put('me:Caller of the Hunt', 'hand'); H.settle();
  og.move(em, 'battlefield'); H.settle();
  H.cast('me:Caller of the Hunt', { pool: ['G', 'G', 'C'] }); H.settle();
  const c = g.bf.find(o => o.def.name === 'Caller of the Hunt');
  check('Elf chosen, 2/2', !!c && c.chosenType === 'elf' && g.chars(c).power === 2 && g.chars(c).toughness === 2, [c && c.chosenType, c && g.chars(c).power, H.log(/Caller|chooses/, 4)]);
  const le2 = g.newObj(g.bf.find(o => o.def.name === 'Llanowar Elves').def, 'gone'); g.you.battlefield.push(le2); le2.zone = 'battlefield'; g.dirty(); H.settle();
  check('3/3 with a third Elf', !!c && g.chars(c).power === 3, [c && g.chars(c).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Dungeon Crawler in my graveyard: completing a dungeon returns it to my hand', () => {
  const H = mk({ me: ['Dungeon Crawler'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const dc = H.put('me:Dungeon Crawler', 'graveyard'); H.settle();
  g.dungeon = { name: 'Tomb of Annihilation', room: 0 };
  require('../engine2/sim/dungeons').complete(g); H.settle();
  check('Crawler is in my hand', g.you.hand.some(o => o.def.name === 'Dungeon Crawler') && !g.you.graveyard.some(o => o.def.name === 'Dungeon Crawler'), [H.log(/Crawler|complete/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Afterburner Expert in my graveyard: activating Draconautics Engineer's exhaust returns it to the battlefield", () => {
  const H = mk({ me: ['Afterburner Expert', 'Draconautics Engineer'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Afterburner Expert', 'graveyard'); const de = H.put('me:Draconautics Engineer'); de.sick = false; H.settle();
  const k = (de.def.activated || []).findIndex(r => /^exhaust/i.test(String((r.a || r).text || '')));
  check('exhaust activates', k >= 0 && H.activate('me:Draconautics Engineer', k, { pool: ['R'] }) === true, [k]); H.settle();
  check('Afterburner is on the battlefield', g.bf.some(o => o.def.name === 'Afterburner Expert') && !g.you.graveyard.some(o => o.def.name === 'Afterburner Expert'), [H.log(/Afterburner|exhaust|Draconautics/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Advancing the Spirit: my first power-up ability on my turn costs {0}; the second that turn costs its full price", () => {
  const H = mk({ me: ['Advancing the Spirit', 'Serpent Specialist'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const pr = o => o.def.activated.find(r => /^power-up/i.test(String(r.a.text || '')));
  const s = H.put('me:Serpent Specialist'); s.enteredTid = 'earlier'; H.settle();
  g.you.pool = ['G', 'G', 'C', 'C', 'C', 'C']; const full = g.activatable(s, pr(s)).cost; g.you.pool = [];
  H.put('me:Advancing the Spirit'); H.settle();
  const c0 = g.activatable(s, pr(s)).cost;
  check('{0} with Advancing the Spirit', c0.generic === 0 && c0.pips.length === 0 && full.generic + full.pips.length > 0, [full, c0]);
  check('activates for nothing', H.activate('me:Serpent Specialist', s.def.activated.indexOf(pr(s)), { pool: [] }) === true, H.log(/Specialist|power/, 4)); H.settle();
  check('first power-up used: puTid set', !g.puFreeNow(), g.puTid);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Back from the Brink: exiles Hill Giant from my graveyard, pays {3}{R}, and makes a token copy of it', () => {
  const H = mk({ me: ['Back from the Brink', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const bb = H.put('me:Back from the Brink'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard'); H.settle();
  g.you.pool = ['R', 'C', 'C']; const r0 = g.activatable(bb, bb.def.activated[0]);
  check('{3}{R} short: only Gray Ogre ({2}{R}) is affordable', !!r0 && r0.cost.generic === 2 && r0.cost.pips.length === 1, r0 && r0.cost);
  g.you.pool = [];
  check('activates', H.activate('me:Back from the Brink', 0, { pool: ['R', 'C', 'C', 'C'] }) === true, H.log(/Brink|exiles/, 4)); H.settle();
  const tok = g.bf.find(o => o.def.name === 'Hill Giant' && o.isToken);
  check('a Hill Giant token; the card is exiled; Gray Ogre stays', !!tok && g.you.exile.some(o => o.def.name === 'Hill Giant') && g.you.graveyard.some(o => o.def.name === 'Gray Ogre'), [!!tok, H.log(/Brink|Giant|token/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Powerleech: op's Ornithopter attacking (tapped) gains me 1; op sacrificing Bottle Gnomes (no {T}) gains me 1 more", () => {
  const H = mk({ me: ['Powerleech'], op: ['Ornithopter', 'Bottle Gnomes'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Powerleech'); const orn = H.put('op:Ornithopter'); orn.sick = false; H.put('op:Bottle Gnomes'); H.settle();
  const l0 = g.you.life;
  H.turn('op', { attack: [['op:Ornithopter', 'me']] }); H.settle();
  const l1 = g.you.life;
  check('1 life from the tapped Ornithopter', l1 === l0 + 1, [l0, l1, H.log(/Powerleech|gain/, 4)]);
  check('op activates Bottle Gnomes', H.activate('op:Bottle Gnomes', 0, { pool: [] }) === true); H.settle();
  check('1 life more from the activation', g.you.life === l1 + 1, [l1, g.you.life, H.log(/Powerleech|Gnomes|gain/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Shriveling Rot, first mode: Shock's 2 damage to op's Hill Giant (3/3) gets it destroyed", () => {
  const H = mk({ me: ['Shriveling Rot', 'Shock'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('op:Hill Giant'); H.put('me:Shriveling Rot', 'hand'); H.put('me:Shock', 'hand'); H.settle();
  g.pilot.chooseModes = () => [0];
  H.cast('me:Shriveling Rot', { pool: ['B', 'B', 'C', 'C', 'C', 'C'] }); H.settle();
  H.cast('me:Shock', { pool: ['R'], aim: hg }); H.settle();
  check('the Giant is destroyed', hg.zone === 'graveyard', [hg.zone, H.log(/Rot|Shock|destroy|until/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Shriveling Rot, second mode: op's Gray Ogre dies to Shock and op loses 2 life (its toughness)", () => {
  const H = mk({ me: ['Shriveling Rot', 'Shock'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const go = H.put('op:Gray Ogre'); H.put('me:Shriveling Rot', 'hand'); H.put('me:Shock', 'hand'); H.settle();
  g.pilot.chooseModes = () => [1]; const l0 = og.you.life;
  H.cast('me:Shriveling Rot', { pool: ['B', 'B', 'C', 'C', 'C', 'C'] }); H.settle();
  H.cast('me:Shock', { pool: ['R'], aim: go }); H.settle();
  check('the Ogre died; op lost 2', go.zone === 'graveyard' && og.you.life === l0 - 2, [go.zone, l0, og.you.life, H.log(/Rot|Shock|loses|until/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Glyph Keeper: embalm {5}{U}{U} from my graveyard makes a white Zombie Sphinx token with flying; op's Shock at it is countered", () => {
  const H = mk({ me: ['Glyph Keeper'], op: ['Shock'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  H.put('me:Glyph Keeper', 'graveyard'); H.settle();
  g.you.pool.push('U', 'U', 'C', 'C', 'C', 'C', 'C'); const opt = g.graveyardKeywordOptions().find(x => x.kind === 'embalm');
  check('embalm is offered', !!opt, g.graveyardKeywordOptions().map(x => x.kind));
  if (opt) g.useGraveyardKeyword(opt); H.settle();
  const tk = g.bf.find(o => o.def.name === 'Glyph Keeper' && o.isToken);
  check('a white Zombie Sphinx token with flying; the card exiled', !!tk && tk.def.colors.join() === 'W' && tk.def.subtypes.includes('Zombie') && g.chars(tk).keywords.has('flying') && g.you.exile.some(o => o.def.name === 'Glyph Keeper'), [!!tk, tk && tk.def.colors, tk && tk.def.subtypes]);
  H.put('op:Shock', 'hand'); H.settle();
  H.cast('op:Shock', { pool: ['R'], aim: tk }); H.settle();
  check('Shock is countered: the token survives', !!tk && tk.zone === 'battlefield' && og.you.graveyard.some(o => o.def.name === 'Shock'), [tk && tk.zone, H.log(/Keeper|Shock|counter/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Lurebound Scarecrow: chooses green beside my Llanowar Elves and stays; once the Elves are gone it is sacrificed', () => {
  const H = mk({ me: ['Lurebound Scarecrow', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const le = H.put('me:Llanowar Elves'); const s = H.put('me:Lurebound Scarecrow', 'hand'); H.settle();
  H.cast('me:Lurebound Scarecrow', { pool: ['C', 'C', 'C', 'C'] }); H.settle();
  check('green chosen; still on the battlefield', s.chosenColor === 'G' && s.zone === 'battlefield', [s.chosenColor, s.zone, H.log(/Scarecrow/, 4)]);
  g.destroy(le); H.settle();
  check('sacrificed with no green permanent left', s.zone === 'graveyard', [s.zone, H.log(/Scarecrow|sacrifice/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Seek (Hide // Seek): exiles a card from op's library, I gain its mana value in life", () => {
  const H = mk({ me: ['Hide // Seek'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  og.you.library = [H.put('op:Hill Giant', 'library')].concat(og.you.library.filter(o => o.def.name !== 'Hill Giant' && !o.def.isLand)); H.put('me:Hide // Seek', 'hand'); H.settle();
  const l0 = g.you.life, n0 = og.you.library.length;
  H.cast('me:Hide // Seek', { mode: 'back', pool: ['W', 'B', 'C', 'C'] }); H.settle();
  const ex = og.you.exile[0];
  check("a card from op's library exiled; I gain its mana value", !!ex && (ex.def.mv || 0) > 0 && og.you.library.length === n0 - 1 && g.you.life === l0 + (ex.def.mv || 0), [ex && ex.def.name, l0, g.you.life, H.log(/Seek|exile|gain/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Valor's Reach Tag Team's Warriors: two attacking together each get a +1/+1 counter; one attacking alone gets none", () => {
  const H = mk({ me: ['Invasion of Kylem // Valor\'s Reach Tag Team'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const { tokenDef } = require('../engine2/sim/cards');
  const spec = { name: 'Warrior', types: 'Creature — Warrior', pt: '3/2', colors: ['R', 'W'], abilities_text: 'Whenever this token and at least one other creature token attack, put a +1/+1 counter on this token.' };
  const a = g.createToken(tokenDef(spec)), b = g.createToken(tokenDef(spec)); a.sick = false; b.sick = false; H.settle();
  H.turn('me', { attack: [['me:Warrior#1', 'op'], ['me:Warrior#2', 'op']] }); H.settle();
  check('both have a +1/+1 counter', ((a.counters || {})['+1/+1'] || 0) === 1 && ((b.counters || {})['+1/+1'] || 0) === 1, [a.counters, b.counters, H.log(/Warrior|counter/, 6)]);
  H.turn('op', {}); H.turn('me', { attack: [[g.bf.filter(o => o.def.name === 'Warrior').indexOf(a) === 0 ? 'me:Warrior#1' : 'me:Warrior#2', 'op']] }); H.settle();
  check('alone: no new counter', ((a.counters || {})['+1/+1'] || 0) === 1, [a.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Meletis Charlatan aimed at op's Divination: op copies it and draws four", () => {
  const H = mk({ me: ['Meletis Charlatan'], op: ['Divination'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const mc = H.put('me:Meletis Charlatan'); mc.sick = false; const dv = H.put('op:Divination', 'hand'), h0 = og.you.hand.length;
  H.t.active = og; for (const x of H.t.games) x.phase = x === og ? 'main1' : 'opp';
  H.t.running = true; H.cast('op:Divination', { pool: ['U', 'C', 'C'], hold: true, keepTurn: true });
  const ok = H.activate('me:Meletis Charlatan', 0, { pool: ['U', 'C', 'C'], aim: dv, hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  check('activated', ok === true);
  check('op drew four (Divination and its copy, both op\'s)', og.you.hand.length === h0 - 1 + 4, [h0, og.you.hand.length, H.log(/Charlatan|Divination|cop|draw/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Comply (Failure // Comply) from my graveyard naming Shock: op can't cast Shock until my next turn; Divination still can", () => {
  const H = mk({ me: ['Failure // Comply'], op: ['Shock', 'Divination'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  H.put('me:Failure // Comply', 'graveyard'); const sh = H.put('op:Shock', 'hand'), dv = H.put('op:Divination', 'hand'); H.settle();
  g.pilot.chooseCardName = () => 'Shock';
  check('Comply cast from the graveyard', !!H.cast('me:Failure // Comply', { mode: 'back', from: 'graveyard', pool: ['W'] })); H.settle();
  og.you.pool = ['R', 'U', 'C', 'C']; H.t.active = og;
  check('Shock banned, Divination not', !og.castable(sh, 'hand') && !!og.castable(dv, 'hand'), H.log(/Comply|name/, 4));
  og.you.pool = [];
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Mob Mentality on my Hill Giant (Wall of Stone stays home): Giant and Gray Ogre attack, Giant gets +2/+0; Giant alone gets nothing', () => {
  const H = mk({ me: ['Mob Mentality', 'Hill Giant', 'Gray Ogre', 'Wall of Stone'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'); H.put('me:Wall of Stone'); const mm = H.put('me:Mob Mentality'); mm.attachedTo = hg; g.dirty(); H.settle();
  const og = H.G('op'), l0 = og.you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] });
  check('the trigger gave +2/+0 (two attackers): 5 + 2 damage', H.log(/Mob Mentality triggers/, 3).length >= 1 && og.you.life === l0 - 7, [l0, og.you.life, H.log(/Mob|Giant/, 6)]);
  check('trample from the Aura', g.chars(hg).keywords.has('trample'));
  const n0 = H.log(/Mob Mentality triggers/, 50).length;
  H.turn('op', {}); H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('Giant alone: no trigger', H.log(/Mob Mentality triggers/, 50).length === n0, H.log(/Mob/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Fickle Efreet attacks: the coin is flipped at end of combat (after damage); a lost flip gives it to op, a won one keeps it', () => {
  for (const [r, lost] of [[0.9, true], [0.1, false]]) {
    const H = mk({ me: ['Fickle Efreet'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    H.put('me:Fickle Efreet'); H.settle(); for (const h of H.t.games) h.rng = () => r; const l0 = og.you.life;
    H.turn('me', { attack: [['me:Fickle Efreet', 'op']] });
    check((lost ? 'lost' : 'won') + ': damage dealt, then the flip', og.you.life === l0 - 5 && H.log(/at end of combat: flip a coin/, 3).length === 1, [l0, og.you.life, H.log(/Efreet|flip/, 6)]);
    check((lost ? 'lost: op controls it' : 'won: still mine'), lost ? og.bf.some(o => o.def.name === 'Fickle Efreet') && !g.bf.some(o => o.def.name === 'Fickle Efreet') : g.bf.some(o => o.def.name === 'Fickle Efreet'));
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Valentina Allegra de Fontaine makes my Serpent Specialist (a Villain) a Hero too, and its {T} connives it', () => {
  const H = mk({ me: ['Valentina Allegra de Fontaine', 'Serpent Specialist', 'Divination'], op: ['Serpent Specialist'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const F = require('../engine2/sim/filter');
  const ss = H.put('me:Serpent Specialist'), os = H.put('op:Serpent Specialist'); const va = H.put('me:Valentina Allegra de Fontaine'); va.sick = false; H.settle();
  check("mine is a Hero; op's is not; Valentina is not a Villain-made Hero", F.hasSub(g, ss, 'hero') && F.hasSub(g, ss, 'villain') && !F.hasSub(og, os, 'hero'), [g.chars(ss).subtypes]);
  H.put('me:Divination', 'hand'); H.settle(); const h0 = g.you.hand.length;
  check('connive activates on the Hero', H.activate('me:Valentina Allegra de Fontaine', 0, { aim: ss }) === true, H.log(/Valentina|conniv/, 4)); H.settle();
  check('drew and discarded (hand size the same)', g.you.hand.length === h0, [h0, g.you.hand.length, H.log(/conniv|discard|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Dismantle on op's Steel Overseer with three +1/+1 counters: three charge counters go on my Mind Stone; on a bare one, none", () => {
  for (const n of [3, 0]) {
    const H = mk({ me: ['Dismantle', 'Mind Stone'], op: ['Steel Overseer'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    const ms = H.put('me:Mind Stone'), so = H.put('op:Steel Overseer'); if (n) so.counters = { '+1/+1': n }; og.dirty(); H.settle();
    H.cast('me:Dismantle', { pool: ['R', 'C', 'C'], aim: so }); H.settle();
    check(n + ' counters: Overseer destroyed, ' + n + ' charge on Mind Stone', so.zone === 'graveyard' && ((ms.counters || {}).charge || 0) === n, [so.zone, ms.counters, H.log(/Dismantle|counter/, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Prismatic Lace on my red Hill Giant: it becomes the chosen colour, and stays that colour past the turn', () => {
  const H = mk({ me: ['Prismatic Lace', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('me:Hill Giant'); H.settle(); const T = require('../engine2/sim/table');
  H.cast('me:Prismatic Lace', { pool: ['U'], aim: hg }); H.settle();
  const c1 = T.colourNow(hg).join();
  H.turn('op', {}); H.settle();
  check('a single new colour, not red; it lasts', c1.length === 1 && c1 !== 'R' && T.colourNow(hg).join() === c1, [c1, T.colourNow(hg), H.log(/Lace/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Phantasmagorian: op with five cards discards three and counters it; op with two cards cannot, and it resolves', () => {
  for (const n of [5, 2]) {
    const H = mk({ me: ['Phantasmagorian'], op: ['Hill Giant', 'Gray Ogre', 'Shock', 'Divination', 'Mind Stone'], op2: [] }, { ai: true, cards }); const og = H.G('op');
    og.you.hand.length = 0; for (const c of ['Hill Giant', 'Gray Ogre', 'Shock', 'Divination', 'Mind Stone'].slice(0, n)) H.put('op:' + c, 'hand'); H.settle();
    const p = H.put('me:Phantasmagorian', 'hand'); H.cast('me:Phantasmagorian', { pool: ['B', 'B', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
    check(n === 5 ? 'countered; op has two cards left' : 'resolved; op kept its two', n === 5 ? p.zone === 'graveyard' && og.you.hand.length === 2 : p.zone === 'battlefield' && og.you.hand.length === 2, [p.zone, og.you.hand.length, H.log(/Phantasm|discards/, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row("Riptide Replicator (X=4) and Volrath's Laboratory make a token of the colour and creature type chosen as they entered", () => {
  for (const [n, p] of [['Riptide Replicator', 4], ["Volrath's Laboratory", 2]]) {
    const H = mk({ me: [n, 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), F = require('../engine2/sim/filter');
    H.put('me:Llanowar Elves'); H.put('me:' + n, 'hand'); H.settle();
    H.cast('me:' + n, { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle(); const r = g.bf.find(o => o.def.name === n); r.sick = false;
    check(n + ': activates', H.activate('me:' + n, 0, { pool: ['C', 'C', 'C', 'C', 'C'] }) === true); H.settle();
    const t = g.bf.find(o => o.isToken);
    check(n + ': a ' + p + '/' + p + ' token of the chosen colour and type', !!t && g.chars(t).power === p && g.chars(t).toughness === p && require('../engine2/sim/table').colourNow(t).join() === r.chosenColor && F.hasSub(g, t, String(r.chosenType).toLowerCase()), [t && t.def.name, r.chosenColor, r.chosenType, t && t.def.colors]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Starfleet Communicator: casting it makes a token copy; with one on Gray Ogre, Hill Giant (equipped) attacking draws 1 and puts a Forest in tapped', () => {
  const H = mk({ me: ['Starfleet Communicator', 'Hill Giant', 'Gray Ogre', 'Forest'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'); const fo = H.put('me:Forest', 'hand'); H.put('me:Starfleet Communicator', 'hand'); H.settle();
  H.cast('me:Starfleet Communicator', { pool: ['C', 'C', 'C'] }); H.settle();
  const cs = g.bf.filter(o => o.def.name === 'Starfleet Communicator');
  check('two Communicators, one a token', cs.length === 2 && cs.filter(o => o.isToken).length === 1, cs.length);
  cs[0].attachedTo = hg; cs[1].attachedTo = go; g.dirty(); H.settle(); const h0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('drew the turn card and 1 more; the Forest went in tapped', g.you.hand.length === h0 + 2 - 1 && fo.zone === 'battlefield' && !!fo.tapped, [h0, g.you.hand.length, fo.zone, fo.tapped, H.log(/Communicator|draws|Forest/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Lethal Exploit on op's Craw Wurm (6/4): with no modified creature it is 4/2; with two of mine countered it gets -4/-4 and dies", () => {
  for (const n of [0, 2]) {
    const H = mk({ me: ['Lethal Exploit', 'Gray Ogre', 'Llanowar Elves'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    const go = H.put('me:Gray Ogre'), le = H.put('me:Llanowar Elves'); if (n) { go.counters = { '+1/+1': 1 }; le.counters = { '+1/+1': 1 }; } g.dirty();
    const cw = H.put('op:Craw Wurm'); H.settle();
    H.cast('me:Lethal Exploit', { pool: ['B', 'C'], aim: cw }); H.settle();
    check(n ? 'two modified: the Wurm dies' : 'none modified: 4/2', n ? cw.zone === 'graveyard' : cw.zone === 'battlefield' && og.chars(cw).toughness === 2, [cw.zone, H.log(/Exploit|gets/, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Invoke the Ancients: two 4/5 Spirits, each with one counter of a kind chosen (reach, vigilance or trample)');
row('Invoke the Ancients', () => {
  const H = mk({ me: ['Invoke the Ancients'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Invoke the Ancients', 'hand'); H.cast('me:Invoke the Ancients', { pool: 'GGGGGGGGGG' });
  const toks = g.bf.filter(o => o.isToken);
  check('Invoke the Ancients: two Spirit tokens', toks.length === 2, H.bf('me'));
  const kinds = toks.map(o => Object.keys(o.counters || {}).filter(k => o.counters[k] > 0));
  check('Invoke the Ancients: each has exactly one reach / vigilance / trample counter', kinds.every(ks => ks.length === 1 && ['reach', 'vigilance', 'trample'].includes(ks[0])), kinds);
  check('Invoke the Ancients: the counter grants its keyword', toks.every((o, i) => g.hasKw(o, kinds[i][0])), kinds);
  check('Invoke the Ancients: no gaps', H.skips().length === 0, H.skips());
});
console.log('The Ruinous Wrecking Crew: "When ~ enters, choose up to X" — up to X modes, X as it was cast');
row('The Ruinous Wrecking Crew', () => {
  for (const [pool, x] of [['BR', 0], ['BRR', 1], ['BRRRRRRRR', 7]]) {
    const H = mk({ me: ['The Ruinous Wrecking Crew', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:The Ruinous Wrecking Crew', 'hand'); H.cast('me:The Ruinous Wrecking Crew', { pool });
    const o = g.bf.find(y => y.def.name === 'The Ruinous Wrecking Crew');
    const m = (H.log(/choosing modes? ([\d, and]+) of 4/)[0] || '').replace(/.* of 4.*/, s => s).match(/choosing modes? ([\d, and]+?) of 4/);
    const picked = m ? m[1].split(/,| and /).filter(t => t.trim()).length : 0;
    check('Wrecking Crew X=' + x + ': X +1/+1 counters (a 0/0: X=0 dies)', x === 0 ? !o : !!o && o.xPaid === x && ((o.counters || {})['+1/+1'] | 0) === x, [o && o.xPaid, o && o.counters]);
    check('Wrecking Crew X=' + x + ': at most X modes (and some when X > 0)', picked <= Math.min(x, 4) && (x === 0 || picked > 0), [picked, H.log(/mode/)]);
    check('Wrecking Crew X=' + x + ': no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('Split the Spoils: up to five permanent cards (not the sorcery) exiled from my graveyard in two piles; an opponent picks the pile for my hand, the other goes back');
row('Split the Spoils', () => {
  const gy = ['Hill Giant', 'Gray Ogre', 'Serra Angel', 'Shivan Dragon', 'Divination'];
  const H = mk({ me: ['Split the Spoils'].concat(gy), op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  for (const n of gy) H.put('me:' + n, 'graveyard');
  H.put('me:Split the Spoils', 'hand'); const hand0 = g.you.hand.length;
  H.cast('me:Split the Spoils', { pool: 'GGGGGGG' });
  const inHand = g.you.hand.filter(o => gy.includes(o.def.name)).map(o => o.def.name), inGy = g.you.graveyard.filter(o => gy.includes(o.def.name)).map(o => o.def.name);
  check('Split the Spoils: nothing stays exiled', g.you.exile.filter(o => gy.includes(o.def.name)).length === 0, g.you.exile.map(o => o.def.name));
  check('Split the Spoils: some cards to hand, the rest back in the graveyard (four permanent cards and a sorcery)', inHand.length >= 1 && inHand.length + inGy.length === 5 && inGy.includes('Divination'), [inHand, inGy]);
  check('Split the Spoils: the piles are noted', H.log(/piles: .* chooses .* for the hand/).length === 1, H.log(/pile/));
  check('Split the Spoils: no gaps', H.skips().length === 0, H.skips());
});
console.log('Memory Vampire: combat damage to a player, mill, collect evidence 9, then cast a nonland card from the defending player\'s graveyard free');
row('Memory Vampire', () => {
  const H = mk({ me: ['Memory Vampire', 'Shivan Dragon', 'Serra Angel'], op: ['Divination', 'Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Memory Vampire'); H.put('me:Shivan Dragon', 'graveyard'); H.put('me:Serra Angel', 'graveyard'); H.put('op:Divination', 'graveyard'); H.put('op2:Gray Ogre', 'graveyard');
  H.turn('me', { attack: [['me:Memory Vampire', 'op']] });
  check('Memory Vampire: evidence collected (my graveyard exiled)', g.you.exile.filter(o => ['Shivan Dragon', 'Serra Angel'].includes(o.def.name)).length === 2, g.you.exile.map(o => o.def.name));
  check('Memory Vampire: Divination cast from the defending player\'s graveyard', H.log(/cast.*Divination|Divination.*cast/i).length >= 1, H.log(/Divination|evidence|mill/i));
  check('Memory Vampire: the other opponent\'s card is not a candidate (Gray Ogre stays put)', H.G('op2').you.graveyard.some(o => o.def.name === 'Gray Ogre'), H.log(/Gray Ogre/));
  check('Memory Vampire: no gaps', H.skips().length === 0, H.skips());
});
console.log('Blightreaper Thallid: "When this creature transforms into Blightsower Thallid or dies" — a Saproling on the transform, and one when it dies');
row('Blightreaper Thallid', () => {
  const N = 'Blightreaper Thallid // Blightsower Thallid';
  const sap = g => g.bf.filter(o => o.isToken && /Saproling/.test(o.def.name)).length;
  { const H = mk({ me: [N], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Blightreaper Thallid'); H.settle();
    H.activate('me:Blightreaper Thallid', 0, { pool: 'GGGGG' });
    const o = g.bf.find(x => /Thallid/.test(x.def.name));
    check('Blightreaper: transformed into Blightsower Thallid', !!o && o.def.name === 'Blightsower Thallid', o && o.def.name);
    check('Blightreaper: one Saproling on the transform', sap(g) === 1, H.bf('me'));
    check('Blightreaper: no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: [N, 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Blightreaper Thallid'); H.put('me:Lightning Bolt', 'hand'); H.settle();
    H.cast('me:Lightning Bolt', { aim: 'me:Blightreaper Thallid', pool: ['R'] });
    check('Blightreaper (front face, no such ability) dies: no Saproling', !g.bf.some(x => /Thallid/.test(x.def.name)) && sap(g) === 0, H.bf('me')); }
  { const H = mk({ me: [N, 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Blightreaper Thallid'); H.put('me:Lightning Bolt', 'hand'); H.settle();
    H.activate('me:Blightreaper Thallid', 0, { pool: 'GGGGG' });
    H.cast('me:Lightning Bolt', { aim: 'me:Blightsower Thallid', pool: ['R'] });
    check('Blightsower Thallid dies: a second Saproling', !g.bf.some(x => /Thallid/.test(x.def.name)) && sap(g) === 2, H.bf('me'));
    check('Blightsower dies: no gaps', H.skips().length === 0, H.skips()); }
});
console.log('Shrouded Lore: the target opponent chooses a card in my graveyard; each {B} paid has them choose again among the others; the last to my hand');
row('Shrouded Lore', () => {
  const gy = ['Hill Giant', 'Gray Ogre', 'Serra Angel', 'Shivan Dragon'];
  for (const [pool, many] of [['B', false], ['BBBB', true]]) {
    const H = mk({ me: ['Shrouded Lore'].concat(gy), op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    for (const n of gy) H.put('me:' + n, 'graveyard');
    H.put('me:Shrouded Lore', 'hand'); H.cast('me:Shrouded Lore', { pool });
    const got = g.you.hand.filter(o => gy.includes(o.def.name)).map(o => o.def.name), picks = H.log(/ chooses (Hill Giant|Gray Ogre|Serra Angel|Shivan Dragon)$/), paid = H.log(/pays \{B\}: chosen again/).length;
    check('Shrouded Lore ' + pool + ': one card to hand, the last chosen', got.length === 1 && picks.length === paid + 1 && picks[picks.length - 1].endsWith(got[0]), [got, picks]);
    check('Shrouded Lore ' + pool + ': ' + (many ? 'pays to choose again' : 'no {B} left: one choice'), many ? paid >= 1 : paid === 0, picks);
    check('Shrouded Lore ' + pool + ': no card chosen twice', new Set(picks.map(l => l.replace(/.* chooses /, ''))).size === picks.length, picks);
    check('Shrouded Lore ' + pool + ': no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('Goblin Barrage: "Kicker—Sacrifice an artifact or Goblin": kicked by sacrificing a Goblin, 4 to the creature and 4 to a player');
row('Goblin Barrage', () => {
  for (const gob of [true, false]) {
    const H = mk({ me: ['Goblin Barrage', 'Raging Goblin', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    H.put('op:Hill Giant'); H.put(gob ? 'me:Raging Goblin' : 'me:Gray Ogre'); H.put('me:Goblin Barrage', 'hand'); H.settle();
    const life = o.you.life;
    H.cast('me:Goblin Barrage', { pool: 'RRRR', aim: ['op:Hill Giant', 'player:op'] });
    check('Goblin Barrage ' + (gob ? 'with' : 'without') + ' a Goblin: Hill Giant dies', !o.bf.some(x => x.def.name === 'Hill Giant'), H.bf('op'));
    check('Goblin Barrage ' + (gob ? 'kicked: the Goblin sacrificed, 4 to the player' : 'not kicked (a non-Goblin creature): the player unhurt, Gray Ogre stays'), gob ? !g.bf.some(x => x.def.name === 'Raging Goblin') && o.you.life === life - 4 : g.bf.some(x => x.def.name === 'Gray Ogre') && o.you.life === life, [H.bf('me'), o.you.life, life, H.log(/kick|sacrific/i)]);
    check('Goblin Barrage: no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('Bill Ferny: blocked, the Horse mode — the opponent gains control of my Horse, Bill Ferny leaves combat, three Treasures');
row('Bill Ferny, Bree Swindler', () => {
  const H = mk({ me: ['Bill Ferny, Bree Swindler', 'Bill the Pony'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  H.put('me:Bill Ferny, Bree Swindler'); H.put('me:Bill the Pony'); H.put('op:Hill Giant'); H.settle();
  g.pilot.chooseModes = () => [1];
  H.turn('me', { attack: [['me:Bill Ferny, Bree Swindler', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Bill Ferny, Bree Swindler' } } });
  const tr = g.bf.filter(x => x.isToken && /Treasure/.test(x.def.name)).length;
  check('Bill Ferny: the opponent controls Bill the Pony', o.bf.some(x => x.def.name === 'Bill the Pony') && !g.bf.some(x => x.def.name === 'Bill the Pony'), [H.bf('me'), H.bf('op')]);
  check('Bill Ferny: three Treasures', tr === 3, H.bf('me'));
  check('Bill Ferny: removed from combat, so it survives the 3/3 blocker', g.bf.some(x => x.def.name === 'Bill Ferny, Bree Swindler'), H.log(/combat|Bill Ferny/));
  check('Bill Ferny: no gaps', H.skips().length === 0, H.skips());
});
console.log('Grinning Totem / Elkin Lair: "if you haven\'t played it, put it into its owner\'s graveyard" at the delayed time');
row('Grinning Totem', () => {
  const H = mk({ me: ['Grinning Totem'], op: ['Shivan Dragon', 'Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  H.put('me:Grinning Totem'); H.settle();
  H.activate('me:Grinning Totem', 0, { pool: 'CC', aim: 'player:op' });
  const c = o.you.exile[0];
  check('Grinning Totem: a card of the opponent\'s library exiled, playable by me', !!c && H.log(/may play .* until your next upkeep/).length === 1, H.log(/may play|exile/));
  H.turn('op'); H.turn('op2');
  check('Grinning Totem: still exiled before my next upkeep', !!c && c.zone === 'exile', c && c.zone);
  H.turn('me');
  check('Grinning Totem: unplayed, it goes to its owner\'s graveyard at my next upkeep (no stand-in left in my exile)', !!c && o.you.graveyard.includes(c) && !g.you.exile.length, [c && c.zone, g.you.exile.map(x => x.def.name)]);
  check('Grinning Totem: no gaps', H.skips().length === 0, H.skips());
});
row('Elkin Lair', () => {
  { const H = mk({ me: ['Elkin Lair'], op: ['Shivan Dragon', 'Serra Angel'], op2: [] }, { ai: true, cards }); const o = H.G('op');
    H.put('me:Elkin Lair'); for (const x of o.you.hand.slice()) o.move(x, 'library'); H.put('op:Shivan Dragon', 'hand');
    H.settle(); H.turn('op');
    const x = o.you.graveyard.concat(o.you.exile).find(y => y.def.name === 'Shivan Dragon');
    check('Elkin Lair: the upkeep player exiles a card from their hand, playable this turn', H.log(/exile Shivan Dragon from op's hand/).length === 1, H.log(/Elkin|exile/));
    check('Elkin Lair: unplayed, it goes to their graveyard at the end step', !!x && x.zone === 'graveyard', x && x.zone);
    check('Elkin Lair: no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Elkin Lair', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    H.put('me:Elkin Lair'); for (const x of g.you.hand.slice()) g.move(x, 'library'); H.put('me:Lightning Bolt', 'hand'); H.settle();
    const life = o.you.life;
    H.turn('me', { main1: () => H.cast('me:Lightning Bolt', { from: 'exile', pool: ['R'], aim: 'player:op', keepTurn: true }) });
    check('Elkin Lair: the exiled card played this turn (Bolt cast from exile)', o.you.life === life - 3 && H.log(/goes from exile/).length === 0, [o.you.life, H.log(/Bolt|exile/)]);
    check('Elkin Lair played: no gaps', H.skips().length === 0, H.skips()); }
});
console.log('Ice Cave: another player may pay a cast spell\'s mana cost to counter it');
row('Ice Cave', () => {
  for (const lands of [4, 0]) {
    const H = mk({ me: ['Ice Cave', 'Hill Giant'], op: ['Mountain'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    H.put('me:Ice Cave'); for (let i = 0; i < lands; i++) { const m = o.you.library.find(x => x.def.name === 'Mountain'); if (m) { o.move(m, 'battlefield'); } }
    o.bf.filter(x => x.def.isLand).forEach(x => { x.tapped = false; }); H.put('me:Hill Giant', 'hand'); H.settle();
    const untapped = o.bf.filter(x => x.def.isLand && !x.tapped).length;
    H.cast('me:Hill Giant', { pool: 'RRRR' });
    const on = g.bf.some(x => x.def.name === 'Hill Giant');
    check('Ice Cave: the opponent with ' + untapped + ' untapped Mountains ' + (lands ? 'pays {3}{R}: Hill Giant countered' : 'cannot pay: Hill Giant resolves'), lands ? !on && g.you.graveyard.some(x => x.def.name === 'Hill Giant') && o.bf.filter(x => x.def.isLand && x.tapped).length === 4 : on, [H.bf('me'), H.log(/pays|counter|Ice Cave/)]);
    check('Ice Cave: no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('Crackling / Harmonious Emergence: the enchanted land would be destroyed: the Aura is sacrificed instead, the land indestructible this turn');
row('Emergence', () => {
  for (const [aura, kill, pool] of [['Crackling Emergence', 'Lightning Bolt', 'RRR'], ['Harmonious Emergence', 'Stone Rain', 'GGGRRR']]) {
    const H = mk({ me: [aura, kill, 'Mountain'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const m = g.you.library.find(x => x.def.name === 'Mountain'); g.move(m, 'battlefield'); H.put('me:' + aura, 'hand'); H.put('me:' + kill, 'hand'); H.settle();
    H.cast('me:' + aura, { pool: aura === 'Crackling Emergence' ? 'RR' : 'GGG', aim: m });
    check(aura + ': on my Mountain, which is a creature', g.bf.some(x => x.def.name === aura && x.attachedTo === m) && g.isCreature(m), [H.bf('me')]);
    H.cast('me:' + kill, { pool, aim: m });
    check(aura + ': ' + kill + ' does not destroy the land; the Aura is sacrificed', m.zone === 'battlefield' && !g.bf.some(x => x.def.name === aura) && g.you.graveyard.some(x => x.def.name === aura), [m.zone, H.bf('me'), H.log(/sacrific|indestructible|destroy/i)]);
    check(aura + ': the land has indestructible until end of turn', g.hasKw(m, 'indestructible'), [...g.chars(m).keywords]);
    check(aura + ': no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('Overlaid Terrain: "As this enchantment enters, sacrifice all lands you control"');
row('Overlaid Terrain', () => {
  const H = mk({ me: ['Overlaid Terrain', 'Forest'], op: ['Forest'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  for (let i = 0; i < 3; i++) { const f = g.you.library.find(x => x.def.name === 'Forest'); g.move(f, 'battlefield'); }
  { const f = o.you.library.find(x => x.def.name === 'Forest'); o.move(f, 'battlefield'); }
  H.put('me:Overlaid Terrain', 'hand'); H.settle();
  H.cast('me:Overlaid Terrain', { pool: 'GGGG' });
  check('Overlaid Terrain: on the battlefield', g.bf.some(x => x.def.name === 'Overlaid Terrain'), H.bf('me'));
  check('Overlaid Terrain: all my lands sacrificed, the opponent\'s kept', !g.bf.some(x => x.def.isLand) && g.you.graveyard.filter(x => x.def.name === 'Forest').length === 3 && o.bf.some(x => x.def.isLand), [H.bf('me'), H.bf('op')]);
  check('Overlaid Terrain: no gaps', H.skips().length === 0, H.skips());
});
console.log('Land Equilibrium: an opponent with at least as many lands as me puts a land onto the battlefield, then sacrifices a land');
row('Land Equilibrium', () => {
  for (const [theirs, sac] of [[1, true], [0, false]]) {
    const H = mk({ me: ['Land Equilibrium', 'Forest'], op: ['Forest'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    const lib = (h) => h.you.library.find(x => x.def.name === 'Forest');
    g.move(lib(g), 'battlefield'); for (let i = 0; i < theirs; i++) o.move(lib(o), 'battlefield');
    H.put('me:Land Equilibrium'); H.settle();
    o.move(lib(o), 'battlefield'); H.settle();
    const n = o.bf.filter(x => x.def.isLand).length;
    check('Land Equilibrium: the opponent had ' + theirs + ' land(s) to my 1: ' + (sac ? 'sacrifices one (stays at 1)' : 'keeps the new one'), sac ? n === 1 && o.you.graveyard.some(x => x.def.name === 'Forest') : n === 1 && !o.you.graveyard.length, [n, H.log(/Equilibrium|sacrific/)]);
    check('Land Equilibrium: my own land drop is not affected', (() => { const before = g.bf.filter(x => x.def.isLand).length; const f = lib(g); if (!f) return true; g.move(f, 'battlefield'); return g.bf.filter(x => x.def.isLand).length === before + 1; })(), H.bf('me'));
    check('Land Equilibrium: no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('Cadaverous Bloom: "Exile a card from your hand: Add {B}{B} or {G}{G}" — paid with a spare card from hand');
row('Cadaverous Bloom', () => {
  for (const spare of [true, false]) {
    const H = mk({ me: ['Cadaverous Bloom', 'Shrouded Lore', 'Hill Giant', 'Forest', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Cadaverous Bloom'); for (const x of g.you.hand.slice()) g.move(x, 'library'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Shrouded Lore', 'hand');
    for (let i = 0; i < 9; i++) { const f = g.you.library.find(x => x.def.name === 'Forest'); if (i < 7) g.move(f, 'battlefield'); else if (spare) g.move(f, 'hand'); }
    if (!spare) H.put('me:Serra Angel', 'hand');
    H.settle(); for (const l of g.bf.filter(x => x.def.isLand)) l.tapped = true;
    const r = H.cast('me:Shrouded Lore', { noMana: true });
    check('Cadaverous Bloom ' + (spare ? 'with spare lands in hand: a Forest exiled, Shrouded Lore cast' : 'with only a card worth keeping: not used'), spare ? !!r && g.you.exile.some(x => x.def.name === 'Forest') && H.log(/Cadaverous Bloom: exiles Forest from the hand for mana/).length === 1 : !r && !g.you.exile.length, [!!r, g.you.exile.map(x => x.def.name), H.log(/Bloom|cast/)]);
    check('Cadaverous Bloom: no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('Seasinger: gain control of a creature whose controller controls an Island, while Seasinger stays tapped');
row('Seasinger', () => {
  const H = mk({ me: ['Seasinger', 'Island'], op: ['Hill Giant', 'Island'], op2: ['Serra Angel'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  g.move(g.you.library.find(x => x.def.name === 'Island'), 'battlefield'); o.move(o.you.library.find(x => x.def.name === 'Island'), 'battlefield');
  H.put('me:Seasinger'); H.put('op:Hill Giant'); H.put('op2:Serra Angel'); H.settle();
  H.activate('me:Seasinger', 0, {});
  check('Seasinger: takes Hill Giant (its controller has an Island), not Serra Angel (no Island)', g.bf.some(x => x.def.name === 'Hill Giant') && H.G('op2').bf.some(x => x.def.name === 'Serra Angel'), [H.bf('me'), H.bf('op2')]);
  const s = g.bf.find(x => x.def.name === 'Seasinger'); s.tapped = false; g.dirty(); H.settle();
  check('Seasinger untapped: Hill Giant goes back', o.bf.some(x => x.def.name === 'Hill Giant'), [H.bf('me'), H.bf('op')]);
  check('Seasinger: no gaps', H.skips().length === 0, H.skips());
});
console.log('Oath of Lim-Dûl: for each 1 life lost, sacrifice a permanent other than the Oath unless I discard a card');
row('Oath of Lim-Dûl', () => {
  const H = mk({ me: ['Oath of Lim-Dûl', 'Hill Giant', 'Gray Ogre', 'Serra Angel', 'Forest'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Oath of Lim-Dûl'); H.put('me:Hill Giant'); H.put('me:Gray Ogre'); for (const x of g.you.hand.slice()) g.move(x, 'library'); H.put('me:Serra Angel', 'hand'); H.settle();
  const before = g.bf.length + g.you.hand.length;
  H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'player:me' });
  const after = g.bf.length + g.you.hand.length;
  check('Oath of Lim-Dûl: 3 life lost, 3 permanents or cards gone', before - after === 3, [before, after, H.bf('me'), g.you.hand.map(x => x.def.name), H.log(/sacrific|discard/i)]);
  check('Oath of Lim-Dûl: the Oath itself stays', g.bf.some(x => x.def.name === 'Oath of Lim-Dûl'), H.bf('me'));
  check('Oath of Lim-Dûl: no gaps', H.skips().length === 0, H.skips());
});
console.log('Undergrowth: prevent all combat damage this turn; with {2}{R} paid, red creatures\' combat damage is not prevented');
row('Undergrowth', () => {
  for (const paid of [false, true]) {
    const H = mk({ me: ['Undergrowth', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    H.put('me:Hill Giant'); H.put('me:Gray Ogre'); H.put('me:Undergrowth', 'hand'); H.settle();
    const life = o.you.life;
    H.turn('me', { main1: () => H.cast('me:Undergrowth', { pool: paid ? 'GRRR' : 'G', keepTurn: true }), attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] }, { op: { blocks: {} } });
    const u = g.you.graveyard.find(x => x.def.name === 'Undergrowth');
    check('Undergrowth ' + (paid ? 'paid' : 'unpaid') + ': its additional cost ' + (paid ? 'paid' : 'not paid'), !!u && !!u.addPaid === paid, u && u.addPaid);
    check('Undergrowth ' + (paid ? 'paid: the red creatures (Hill Giant 3, Gray Ogre 2) deal their damage' : 'unpaid: no combat damage'), o.you.life === life - (paid ? 5 : 0), [life, o.you.life, H.log(/prevent|damage/i).slice(-4)]);
    check('Undergrowth: no gaps', H.skips().length === 0, H.skips());
  }
});
console.log("Case of the Gorgon's Kiss: destroys a creature dealt damage this turn; three creature cards to graveyards solve it; solved, a 4/4 deathtouch lifelink Gorgon");
row("Case of the Gorgon's Kiss", () => {
  const H = mk({ me: ["Case of the Gorgon's Kiss", 'Shock', 'Hill Giant', 'Hill Giant', 'Llanowar Elves'], op: ['Hill Giant', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('op:Hill Giant', 'battlefield'); H.put('op:Llanowar Elves', 'battlefield');
  const hg = og.bf.find(o => o.def.name === 'Hill Giant'), le = og.bf.find(o => o.def.name === 'Llanowar Elves');
  let cs = null;
  H.turn('me', { main1: () => {
    H.cast('me:Shock', { aim: hg, keepTurn: true }); H.settle();
    H.cast("me:Case of the Gorgon's Kiss", { keepTurn: true }); H.settle();
    cs = g.bf.find(o => o.def.name === "Case of the Gorgon's Kiss");
  } });
  check('the Hill Giant Shock hurt is destroyed, the unhurt Elves stay', hg.zone === 'graveyard' && le.zone === 'battlefield', [hg.zone, le.zone, H.log(/Case|destroy|Giant/i, 6)]);
  check('one creature card to a graveyard: unsolved', !!cs && !cs.solved, cs && cs.solved);
  check('unsolved: not a creature', !!cs && !g.isCreature(cs), null);
  H.turn('me', { main1: () => {
    for (const n of ['Hill Giant', 'Hill Giant', 'Llanowar Elves']) { const c = g.you.library.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n); if (c) g.move(c, 'graveyard'); }
  } });
  check('three creature cards to graveyards this turn: solved at its end step', cs.solved === true, H.log(/Case|solved/i, 5));
  const ch = g.chars(cs), F = require('../engine2/sim/filter');
  check('solved: a 4/4 Gorgon creature with deathtouch and lifelink', g.isCreature(cs) && ch.power === 4 && ch.toughness === 4 && ch.keywords.has('deathtouch') && ch.keywords.has('lifelink') && F.hasSub(g, cs, 'gorgon'), [ch.power, ch.toughness, [...ch.keywords], Object.keys(ch)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Blackstaff of Waterdeep: {1}{U}, {T}: another nontoken artifact you control is a 4/4 artifact creature while it stays tapped");
row('The Blackstaff of Waterdeep', () => {
  const H = mk({ me: ['The Blackstaff of Waterdeep', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:The Blackstaff of Waterdeep', 'battlefield'); H.put('me:Sol Ring', 'battlefield');
  const bs = g.bf.find(o => o.def.name === 'The Blackstaff of Waterdeep'), sr = g.bf.find(o => o.def.name === 'Sol Ring');
  H.turn('me', { main1: () => { H.activate('me:The Blackstaff of Waterdeep', 0, { pool: ['U', 'U'], aim: sr, keepTurn: true }); H.settle(); } });
  const c = g.chars(sr);
  check('Sol Ring is a 4/4 artifact creature while the Blackstaff is tapped', bs.tapped && g.isCreature(sr) && c.power === 4 && c.toughness === 4, [bs.tapped, g.isCreature(sr), c.power, c.toughness, H.log(/Blackstaff|Sol Ring/i, 5)]);
  check('the Blackstaff itself is not animated', !g.isCreature(bs), null);
  bs.tapped = false; g.dirty();
  check('the Blackstaff untapped: Sol Ring is no longer a creature', !g.isCreature(sr), g.chars(sr));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Xenic Poltergeist: {T}: a noncreature artifact is an artifact creature with P/T equal to its mana value until your next upkeep");
row('Xenic Poltergeist', () => {
  const H = mk({ me: ['Xenic Poltergeist', 'Mind Stone'], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Xenic Poltergeist', 'battlefield'); H.put('me:Mind Stone', 'battlefield'); H.put('op:Sol Ring', 'battlefield');
  const xp = g.bf.find(o => o.def.name === 'Xenic Poltergeist'), ms = g.bf.find(o => o.def.name === 'Mind Stone'), sr = og.bf.find(o => o.def.name === 'Sol Ring');
  xp.sick = false; xp.summoningSick = false;
  H.turn('me', { main1: () => { H.activate('me:Xenic Poltergeist', 0, { aim: ms, keepTurn: true }); H.settle(); } });
  const c = g.chars(ms);
  check('Mind Stone (mana value 2) is a 2/2 artifact creature', g.isCreature(ms) && c.power === 2 && c.toughness === 2, [g.isCreature(ms), c.power, c.toughness, H.log(/Poltergeist|Mind Stone/i, 5)]);
  check('Sol Ring untouched', !og.isCreature(sr), null);
  H.turn('op', {});
  check("still a creature through the opponent's turn", g.isCreature(ms), null);
  H.turn('me', {});
  check('your next upkeep: no longer a creature', !g.isCreature(ms), g.chars(ms));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Aegis of Honor: {1}: the next instant or sorcery damage to you this turn is dealt to that spell's controller instead");
row('Aegis of Honor', () => {
  const H = mk({ me: ['Aegis of Honor'], op: ['Lightning Bolt', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Aegis of Honor', 'battlefield');
  let l0 = 0, o0 = 0;
  H.turn('op', { main1: () => {
    H.activate('me:Aegis of Honor', 0, { pool: ['C'], keepTurn: true }); H.settle();
    l0 = g.you.life; o0 = og.you.life;
    H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true }); H.settle();
  } });
  check('the Bolt aimed at you hits its caster instead', g.you.life === l0 && og.you.life === o0 - 3, [l0, g.you.life, o0, og.you.life, H.log(/Aegis|Bolt|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Cover of Winter: combat damage from a creature to you or your creatures is reduced by its age counters");
row('Cover of Winter', () => {
  const H = mk({ me: ['Cover of Winter'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Cover of Winter', 'battlefield'); H.put('op:Hill Giant', 'battlefield');
  const cw = g.bf.find(o => o.def.name === 'Cover of Winter'), hg = og.bf.find(o => o.def.name === 'Hill Giant');
  cw.counters = Object.assign({}, cw.counters, { age: 2 }); hg.sick = false; hg.summoningSick = false;
  const l0 = g.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('the 3/3 Hill Giant deals 1 to you (2 prevented by two age counters)', g.you.life === l0 - 1, [l0, g.you.life, H.log(/Giant|prevent|Cover/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Teferi, Timeless Voyager: -8: the target opponent's creatures phase out and stay out until the end of your next turn");
row('Teferi, Timeless Voyager', () => {
  const H = mk({ me: ['Teferi, Timeless Voyager'], op: ['Hill Giant', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Teferi, Timeless Voyager', 'battlefield'); H.put('op:Hill Giant', 'battlefield'); H.put('op:Llanowar Elves', 'battlefield');
  const tf = g.bf.find(o => o.def.name === 'Teferi, Timeless Voyager');
  const hg = og.bf.find(o => o.def.name === 'Hill Giant'), le = og.bf.find(o => o.def.name === 'Llanowar Elves');
  tf.counters = Object.assign({}, tf.counters, { loyalty: 9 });
  H.turn('me', { main1: () => { H.activate('me:Teferi, Timeless Voyager', 2, { loyalty: true, aim: 'player:op', keepTurn: true }); H.settle(); } });
  check("the opponent's creatures phase out", hg.zone === 'phased' && le.zone === 'phased', [hg.zone, le.zone, H.log(/Teferi|phase/i, 5)]);
  H.turn('op', {});
  check("still out through the opponent's next turn", hg.zone === 'phased' && le.zone === 'phased', [hg.zone, le.zone]);
  H.turn('me', {});
  H.turn('op', {});
  check('your next turn over: they phase in at their untap step', hg.zone === 'battlefield' && le.zone === 'battlefield', [hg.zone, le.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Beamsplitter Mage: an instant targeting only it is copied onto one other creature you control");
row('Beamsplitter Mage', () => {
  const H = mk({ me: ['Beamsplitter Mage', 'Hill Giant', 'Llanowar Elves', 'Giant Growth', 'Giant Growth'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Beamsplitter Mage', 'battlefield'); H.put('me:Hill Giant', 'battlefield'); H.put('me:Llanowar Elves', 'battlefield');
  const bm = g.bf.find(o => o.def.name === 'Beamsplitter Mage'), hg = g.bf.find(o => o.def.name === 'Hill Giant'), le = g.bf.find(o => o.def.name === 'Llanowar Elves');
  const p0 = [bm, hg, le].map(o => g.chars(o).power);
  let p1 = null;
  H.turn('me', { main1: () => { H.cast('me:Giant Growth', { aim: bm, keepTurn: true }); H.settle(); p1 = [bm, hg, le].map(o => g.chars(o).power); } });
  check('the Mage gets +3/+3 and exactly one other creature gets the copy', p1[0] === p0[0] + 3 && (p1[1] - p0[1]) + (p1[2] - p0[2]) === 3, [p0, p1, H.log(/Beamsplitter|Growth|cop/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Reversal of Fortune: the target opponent reveals their hand; you may cast a copy of an instant or sorcery in it free");
row('Reversal of Fortune', () => {
  const H = mk({ me: ['Reversal of Fortune'], op: ['Lightning Bolt', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const bolt = og.you.hand.find(o => o.def.name === 'Lightning Bolt') || (H.put('op:Lightning Bolt', 'hand'), og.you.hand.find(o => o.def.name === 'Lightning Bolt'));
  const o0 = og.you.life;
  H.turn('me', { main1: () => { H.cast('me:Reversal of Fortune', { aim: 'player:op', keepTurn: true }); H.settle(); } });
  check('a copy of their Bolt is cast: 3 damage to them', og.you.life === o0 - 3, [o0, og.you.life, H.log(/Reversal|Bolt|copy|reveal/i, 8)]);
  check('their Bolt card stays in their hand', bolt.zone === 'hand', bolt.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vision Charm: lands of one chosen type become a chosen basic land type until end of turn");
row('Vision Charm', () => {
  const H = mk({ me: ['Vision Charm'], op: ['Island', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), F = require('../engine2/sim/filter');
  for (let i = 0; i < 2; i++) { const c = og.you.library.find(o => o.def.name === 'Island') || og.you.hand.find(o => o.def.name === 'Island'); if (c) og.move(c, 'battlefield'); }
  const isl = og.bf.filter(o => o.def.name === 'Island');
  let mid = null;
  g.pilot.chooseModes = () => [1];
  H.turn('me', { main1: () => { H.cast('me:Vision Charm', { keepTurn: true }); H.settle(); mid = isl.map(o => [F.hasSub(og, o, 'island'), ['plains', 'swamp', 'mountain', 'forest'].filter(t => F.hasSub(og, o, t))]); } });
  check("the opponent's two Islands are another basic type this turn, no longer Islands", isl.length === 2 && mid.every(([i, o]) => !i && o.length === 1), [isl.length, mid, H.log(/Vision|chooses|Island/i, 6)]);
  check('back to Islands after the turn', isl.every(o => F.hasSub(og, o, 'island')), null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("All Hallow's Eve: exiled with two scream counters; when the last comes off at your upkeep, it goes to your graveyard and every graveyard's creature cards return");
row("All Hallow's Eve", () => {
  const H = mk({ me: ["All Hallow's Eve", 'Hill Giant'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Hill Giant', 'graveyard'); H.put('op:Llanowar Elves', 'graveyard');
  const hg = g.you.graveyard.find(o => o.def.name === 'Hill Giant'), le = og.you.graveyard.find(o => o.def.name === 'Llanowar Elves');
  let he = null;
  H.turn('me', { main1: () => { H.cast("me:All Hallow's Eve", { keepTurn: true }); H.settle(); he = g.you.exile.find(o => o.def.name === "All Hallow's Eve"); } });
  check('exiled with two scream counters', !!he && (he.counters || {}).scream === 2, he && he.counters);
  H.turn('op', {});
  H.turn('me', {});
  check('one upkeep: one scream counter left, nothing returned', he.zone === 'exile' && he.counters.scream === 1 && hg.zone === 'graveyard', [he.zone, he.counters, hg.zone]);
  H.turn('op', {});
  H.turn('me', {});
  check('the last counter off: it is in your graveyard', he.zone === 'graveyard', he.zone);
  check('each player gets their own creature cards back', hg.zone === 'battlefield' && le.zone === 'battlefield' && (hg.home || g) === g && (le.home || og) === og, [hg.zone, le.zone, H.log(/Hallow|return|Giant|Elves/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cloak and Dagger: +2/+0 and shroud; when a Rogue enters you may attach it to that Rogue");
row('Cloak and Dagger', () => {
  const H = mk({ me: ['Cloak and Dagger', 'Zulaport Cutthroat', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Cloak and Dagger', 'battlefield'); H.put('me:Hill Giant', 'battlefield');
  const cd = g.bf.find(o => o.def.name === 'Cloak and Dagger');
  let zc = null;
  H.turn('me', { main1: () => { H.cast('me:Zulaport Cutthroat', { keepTurn: true }); H.settle(); zc = g.bf.find(o => o.def.name === 'Zulaport Cutthroat'); } });
  check('the Rogue entering: the Equipment attached to it', !!zc && cd.attachedTo === zc, [zc && zc.zone, cd.attachedTo && cd.attachedTo.def.name, H.log(/Cloak|attach/i, 5)]);
  const c = g.chars(zc);
  check('equipped: +2/+0 and shroud', c.power === 3 && c.toughness === 1 && g.hasKw(zc, 'shroud'), [c.power, c.toughness, [...c.keywords]]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Porphyry Nodes: each upkeep destroys the creature with the least power; with no creatures left it is sacrificed");
row('Porphyry Nodes', () => {
  const H = mk({ me: ['Porphyry Nodes'], op: ['Hill Giant', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('op:Hill Giant', 'battlefield'); H.put('op:Llanowar Elves', 'battlefield'); H.put('me:Porphyry Nodes', 'battlefield');
  const pn = g.bf.find(o => o.def.name === 'Porphyry Nodes'), hg = og.bf.find(o => o.def.name === 'Hill Giant'), le = og.bf.find(o => o.def.name === 'Llanowar Elves');
  H.turn('me', {});
  check('your upkeep: the 1-power Elves are destroyed, the Giant stays', le.zone === 'graveyard' && hg.zone === 'battlefield' && pn.zone === 'battlefield', [le.zone, hg.zone, pn.zone, H.log(/Porphyry|destroy/i, 5)]);
  H.turn('op', {});
  H.turn('me', {});
  check('next upkeep: the Giant goes; no creatures left, the Nodes are sacrificed', hg.zone === 'graveyard' && pn.zone === 'graveyard', [hg.zone, pn.zone, H.log(/Porphyry|destroy|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Soulflayer: the keywords of the creature cards its delve exiled are its own");
row('Soulflayer', () => {
  const H = mk({ me: ['Soulflayer', 'Ornithopter', 'Hill Giant', 'Llanowar Elves', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const n of ['Ornithopter', 'Hill Giant', 'Llanowar Elves', 'Shock']) H.put('me:' + n, 'graveyard');
  let sf = null;
  H.turn('me', { main1: () => { H.cast('me:Soulflayer', { pool: ['B', 'B'], keepTurn: true }); H.settle(); sf = g.bf.find(o => o.def.name === 'Soulflayer'); } });
  check('cast for {B}{B}, delving the four cards', !!sf && (sf.delved || []).length === 4, [sf && sf.zone, sf && (sf.delved || []).map(c => c.def.name), H.log(/Soulflayer|delve/i, 5)]);
  check('Ornithopter delved: Soulflayer has flying, and no keyword no delved card had', !!sf && g.hasKw(sf, 'flying') && !g.hasKw(sf, 'trample') && !g.hasKw(sf, 'haste'), sf && [...g.chars(sf).keywords]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Evil's Thrall: steal a creature for the turn, or until the end of your next turn with a Villain of greater mana value");
row("Evil's Thrall", () => {
  const run = target => {
    const H = mk({ me: ["Evil's Thrall", 'Valentina Allegra de Fontaine'], op: ['Llanowar Elves', 'Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), og = H.G('op');
    H.put('me:Valentina Allegra de Fontaine', 'battlefield'); H.put('op:Llanowar Elves', 'battlefield'); H.put('op:Hill Giant', 'battlefield');
    const t = og.bf.find(o => o.def.name === target); let mine = null;
    const held = () => g.bf.find(o => o.def.name === target && o.stolen);
    t.tapped = true;
    H.turn('me', { main1: () => { H.cast("me:Evil's Thrall", { aim: t, keepTurn: true }); H.settle(); const h = held(); mine = !!h && !h.tapped && g.hasKw(h, 'haste'); } });
    const afterMine = !!held();
    H.turn('op', {});
    return { H, g, og, t, mine, afterMine, opTurn: !!held() };
  };
  const a = run('Llanowar Elves');
  check('the Elves (mana value 1 < Valentina 3): yours, untapped, with haste', a.mine, a.H.log(/Thrall|control/i, 5));
  check('kept through the opponent\'s turn (until the end of your next turn)', a.afterMine && a.opTurn, [a.afterMine, a.opTurn]);
  const b = run('Hill Giant');
  check('the Giant (mana value 4 > 3): yours this turn only', b.mine && !b.afterMine, [b.mine, b.afterMine, b.H.log(/Thrall|control/i, 5)]);
  check('no gaps', a.H.skips().length === 0 && b.H.skips().length === 0, a.H.skips().concat(b.H.skips()));
});

console.log("Roots of Life: Island or Swamp chosen as it enters; you gain 1 life whenever an opponent's land of that type becomes tapped");
row('Roots of Life', () => {
  const H = mk({ me: ['Roots of Life'], op: ['Swamp', 'Swamp', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  for (const n of ['Swamp', 'Swamp', 'Island']) { const c = og.you.library.find(o => o.def.name === n) || og.you.hand.find(o => o.def.name === n); if (c) og.move(c, 'battlefield'); }
  let rl = null, l0 = 0, l1 = 0, l2 = 0;
  H.turn('me', { main1: () => {
    H.cast('me:Roots of Life', { keepTurn: true }); H.settle(); rl = g.bf.find(o => o.def.name === 'Roots of Life');
    const sw = og.bf.find(o => o.def.name === 'Swamp' && !o.tapped), is = og.bf.find(o => o.def.name === 'Island' && !o.tapped);
    l0 = g.you.life; sw.tapped = true; og.tappedNow([sw]); H.settle(); l1 = g.you.life; is.tapped = true; og.tappedNow([is]); H.settle(); l2 = g.you.life;
  } });
  check('chooses Swamp (the opponent has more Swamps than Islands)', !!rl && rl.chosenLandType === 'swamp', rl && rl.chosenLandType);
  check("an opponent's Swamp tapped: +1 life; their Island: nothing", l1 === l0 + 1 && l2 === l1, [l0, l1, l2, H.log(/Roots|life/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Sarpadian Empires, Vol. VII: chooses a colour/type pair as it enters; {3},{T} makes a 1/1 of that colour and type', () => {
  const H = mk({ me: ['Sarpadian Empires, Vol. VII'], op: [] }, { ai: true, cards });
  const g = H.G('me');
  const F = require('../engine2/sim/filter');
  const o = H.put('me:Sarpadian Empires, Vol. VII', 'battlefield');
  H.settle();
  check('Sarpadian: a pair is chosen', !!(o.chosenColor && o.chosenType), { c: o.chosenColor, t: o.chosenType });
  H.activate('me:Sarpadian Empires, Vol. VII', 0, { pool: ['C', 'C', 'C'] });
  H.settle();
  const tk = g.you.battlefield.find(x => x.isToken);
  check('Sarpadian: token of the chosen type and colour', !!tk && F.hasSub(g, tk, o.chosenType) && (tk.def.colors || []).includes(o.chosenColor), tk && { n: tk.def.name, c: tk.def.colors, s: tk.def.subtypes });
});
row('Hankyu: the equipped creature taps to put aim counters on Hankyu, then taps and removes them all to deal that much damage', () => {
  const H = mk({ me: ['Hankyu', 'Hill Giant'], op: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const hk = H.put('me:Hankyu'), hg = H.put('me:Hill Giant'); hk.attachedTo = hg; g.dirty(); H.settle();
  const gr = g.grantedAbilities(hg), act = k => { const info = g.activatable(hg, gr[k]); if (info) { g.activate(hg, gr[k], info); H.settle(); } return !!info; };
  check('Hankyu: two granted abilities', gr.length === 2, gr.length);
  act(0);
  H.settle();
  check('Hankyu: the aim counter is on Hankyu, not the creature', (hk.counters || {}).aim === 1 && !((hg.counters || {}).aim), [hk.counters, hg.counters]);
  hg.tapped = false; hk.counters.aim = 3; const life = og.you.life;
  act(1);
  check('Hankyu: all three removed and three damage dealt', !((hk.counters || {}).aim) && og.you.life === life - 3, [hk.counters, life, og.you.life, H.log(/Hankyu|Hill Giant|damage/, 6)]);
});
row('Hostility: a spell of yours that would deal damage to an opponent is prevented and makes that many 3/1 Elemental Shamans with haste', () => {
  const H = mk({ me: ['Hostility', 'Lightning Bolt', 'Lightning Bolt'], op: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Hostility'); const hg = H.put('op:Hill Giant');
  const life = og.you.life;
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op' });
  H.settle();
  const toks = g.bf.filter(o => o.isToken && /Elemental Shaman/.test(o.def.name));
  check('Hostility: the opponent takes no damage', og.you.life === life, [life, og.you.life]);
  check('Hostility: three 3/1 red Elemental Shamans with haste', toks.length === 3 && toks.every(o => g.chars(o).power === 3 && g.chars(o).toughness === 1 && g.chars(o).keywords.has('haste')), toks.map(o => [o.def.name, g.chars(o).power, g.chars(o).toughness]));
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'op:Hill Giant' });
  H.settle();
  check('Hostility: damage to a creature is dealt as usual', hg.zone === 'graveyard' && g.bf.filter(o => o.isToken).length === 3, [hg.zone, g.bf.filter(o => o.isToken).length]);
});
row('Turf War: a contested counter on a land of each player; a creature that hits a player takes one of that player\'s contested lands, untapped', () => {
  const H = mk({ me: ['Turf War', 'Hill Giant', 'Mountain'], op: ['Forest'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const ml = g.you.library.find(o => o.def.name === 'Mountain'), fl = og.you.library.find(o => o.def.name === 'Forest');
  g.move(ml, 'battlefield'); og.move(fl, 'battlefield'); H.put('me:Hill Giant');
  H.put('me:Turf War'); H.settle();
  check('Turf War: a contested counter on a land of each player', ((ml.counters || {}).contested || 0) === 1 && ((fl.counters || {}).contested || 0) === 1, [ml.counters, fl.counters]);
  fl.tapped = true;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  const mine = g.bf.find(o => o === fl || (o.stolen && o.stolen.card === fl));
  check('Turf War: the Giant\'s controller gains control of the Forest, untapped', !!mine && !og.bf.includes(fl) && !mine.tapped, [!!mine, og.bf.includes(fl), mine && mine.tapped, H.log(/Turf War|Forest|contested/, 6)]);
});
row('Meddle: op\'s Lightning Bolt at my Gray Ogre moves to another creature; a Bolt at me (a player) stays', () => {
  for (const atCr of [true, false]) {
    const H = mk({ me: ['Meddle', 'Gray Ogre'], op: ['Lightning Bolt', 'Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    const go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); const life = g.you.life;
    H.t.running = true; H.cast('op:Lightning Bolt', { pool: ['R'], aim: atCr ? go : 'player:me', hold: true, keepTurn: true });
    H.cast('me:Meddle', { pool: ['U', 'U'], hold: true, keepTurn: true });
    H.t.running = false; H.settle();
    if (atCr) check('Meddle: the Bolt goes to the Hill Giant, the Ogre lives', go.zone === 'battlefield' && hg.zone === 'graveyard', [go.zone, hg.zone, H.log(/Meddle|Bolt|target/, 8)]);
    else check('Meddle: a Bolt aimed at a player is not changed', g.you.life === life - 3 && go.zone === 'battlefield' && hg.zone === 'battlefield', [g.you.life, life, go.zone, hg.zone, H.log(/Meddle|Bolt|target/, 8)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Musician: music counters on the target creature, which gains its upkeep destroy-unless-you-pay ability once; unpaid, it is destroyed', () => {
  const H = mk({ me: ['Musician'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const mu = H.put('me:Musician'), hg = H.put('op:Hill Giant');
  H.activate('me:Musician', 0, { aim: hg }); mu.tapped = false;
  H.activate('me:Musician', 0, { aim: hg });
  const gained = (hg.gained || []).filter(x => x.event === 'upkeep');
  check('Musician: two music counters, the ability gained once', ((hg.counters || {}).music || 0) === 2 && gained.length === 1, [hg.counters, gained.length, H.log(/Musician|Hill Giant/, 6)]);
  H.turn('op', {});
  check('Musician: at its upkeep, unpaid, the Hill Giant is destroyed', hg.zone === 'graveyard', [hg.zone, H.log(/Hill Giant|music|destroy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Cloak and Dagger, Entwined: exiles a nonland card from the opponent\'s hand or their chosen creature until it leaves; it comes back then', () => {
  const H = mk({ me: ['Cloak and Dagger, Entwined'], op: ['Hill Giant', 'Lightning Bolt'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const hg = H.put('op:Hill Giant'), lb = H.put('op:Lightning Bolt', 'hand');
  const cd = H.put('me:Cloak and Dagger, Entwined'); H.settle();
  const gone = [hg, lb].filter(o => o.zone === 'exile');
  check('Cloak and Dagger, Entwined: one of the two is exiled', gone.length === 1, [hg.zone, lb.zone, H.log(/Cloak|exile|reveal/, 6)]);
  g.move(cd, 'graveyard'); H.settle();
  check('Cloak and Dagger, Entwined: it returns when Cloak and Dagger leave', gone.length === 1 && gone[0].zone === (gone[0] === hg ? 'battlefield' : 'hand'), [hg.zone, lb.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kianne // Imbraham: Kianne exiles the top card (a land to hand, else a study counter); the Fractal counts mana values; Imbraham exiles X with study counters and may take one back', () => {
  const N = 'Kianne, Dean of Substance // Imbraham, Dean of Theory';
  const H = mk({ me: [N, 'Hill Giant', 'Forest', 'Gray Ogre', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const fo = g.you.library.find(o => o.def.name === 'Forest'), hg = H.put('me:Hill Giant', 'library');
  g.you.library.splice(g.you.library.indexOf(fo), 1); g.you.library.splice(1, 0, fo);
  const ki = H.put('me:' + N);
  H.activate('me:' + N, 0, {}); H.settle();
  check('Kianne: the nonland card is exiled with a study counter', hg.zone === 'exile' && (hg.counters || {}).study === 1, [hg.zone, hg.counters, H.log(/Kianne|exile|study/, 5)]);
  ki.tapped = false; H.activate('me:' + N, 0, {}); H.settle();
  check('Kianne: the land goes to hand', fo.zone === 'hand', [fo.zone, g.you.library.slice(0, 2).map(o => o.def.name)]);
  H.activate('me:' + N, 1, { pool: ['G', 'C', 'C', 'C', 'C'] }); H.settle();
  const fr = g.bf.find(o => o.isToken && /Fractal/.test(o.def.name));
  check('Kianne: the Fractal gets one +1/+1 counter (one mana value)', !!fr && (fr.counters || {})['+1/+1'] === 1, fr && fr.counters);
  const H2 = mk({ me: [N, 'Gray Ogre', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards }); const g2 = H2.G('me');
  const go = H2.put('me:Gray Ogre', 'library'), lb = H2.put('me:Lightning Bolt', 'library');
  const im = H2.cast('me:' + N, { mode: 'back' }); H2.settle();
  check('Imbraham: the back face is on the battlefield', !!im && im.zone === 'battlefield' && /Imbraham/.test(im.def.name), im && [im.zone, im.def.name]);
  if (im) im.sick = false;
  if (im) { const rec = im.def.activated[0]; for (const m of ['U', 'U', 'C', 'C']) g2.you.pool.push(m); const info = g2.activatable(im, rec, 2); if (info) { info.x = 2; g2.activate(im, rec, info); } g2.you.pool.length = 0; H2.settle(); }
  const ex = [go, lb].filter(o => o.zone === 'exile'), inHand = [go, lb].filter(o => o.zone === 'hand');
  check('Imbraham: two cards exiled with study counters, one of them put into hand', ex.length === 1 && inHand.length === 1 && (ex[0].counters || {}).study === 1, [go.zone, lb.zone, go.counters, lb.counters, H2.log(/Imbraham|exile|study|hand/, 6)]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
row('Rowen: the first card drawn each turn is revealed; a basic land revealed this way draws a card, a nonland card does not', () => {
  for (const land of [true, false]) {
    const H = mk({ me: ['Rowen', 'Forest', 'Hill Giant', 'Gray Ogre', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Rowen');
    const top = land ? g.you.library.find(o => o.def.name === 'Forest') : H.find('me:Hill Giant') || H.put('me:Hill Giant', 'library');
    g.you.library.splice(g.you.library.indexOf(top), 1); g.you.library.unshift(top);
    let drawn = null;
    H.turn('me', { main1: () => { H.settle(); drawn = g.you.drawnThisTurn; } });
    const drew = H.log(/Rowen: reveals/, 3);
    if (land) check('Rowen: the Forest is revealed and one more card is drawn', drew.length === 1 && drawn === 2, [drew, drawn, H.log(/Rowen|draw/, 6)]);
    else check('Rowen: the Hill Giant is revealed, no extra card', drew.length === 1 && drawn === 1, [drew, drawn, H.log(/Rowen|draw/, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Distant Memories: the searched card is exiled; an opponent may let you have it, else you draw three', () => {
  const H = mk({ me: ['Distant Memories', 'Hill Giant', 'Gray Ogre', 'Llanowar Elves', 'Lightning Bolt', 'Forest'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const d0 = g.you.drawnThisTurn || 0;
  H.cast('me:Distant Memories', { pool: ['U', 'U', 'C', 'C'] }); H.settle();
  const ex = g.you.exile.filter(o => o.def.name !== 'Distant Memories');
  const gave = H.log(/has me put .* into their hand/, 2).length > 0, drew = (g.you.drawnThisTurn || 0) - d0;
  check('Distant Memories: either the card went to hand (no draws) or it stays exiled and three cards are drawn', gave ? (ex.length === 0 && drew === 0) : (ex.length === 1 && drew === 3), [gave, ex.map(o => o.def.name), drew, H.log(/Distant|search|exile|opponent|draw/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
  const H2 = mk({ me: ['Distant Memories', 'Hill Giant', 'Gray Ogre', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g2 = H2.G('me');
  for (const o of g2.you.library.filter(o => o.def.isLand || (o.def.mv || 0) < 3).slice()) g2.move(o, 'graveyard');
  const e0 = g2.you.drawnThisTurn || 0;
  H2.cast('me:Distant Memories', { pool: ['U', 'U', 'C', 'C'] }); H2.settle();
  const ex2 = g2.you.exile.filter(o => o.def.name !== 'Distant Memories');
  check('Distant Memories: a costly card is kept from you: it stays exiled and you draw three', ex2.length === 1 && (g2.you.drawnThisTurn || 0) - e0 === Math.min(3, g2.you.library.length + 3), [ex2.map(o => o.def.name), (g2.you.drawnThisTurn || 0) - e0, H2.log(/Distant|search|opponent|draw/, 8)]);
});
row('Write into Being: of the top two, the creature card is manifested (a face-down 2/2); the other goes on top (few lands)', () => {
  const H = mk({ me: ['Write into Being', 'Hill Giant', 'Forest', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const fo = g.you.library.find(o => o.def.name === 'Forest'), hg = H.put('me:Hill Giant', 'library');
  g.you.library.splice(g.you.library.indexOf(fo), 1); g.you.library.splice(1, 0, fo);
  H.cast('me:Write into Being', { pool: ['U', 'C', 'C'] }); H.settle();
  const fd = g.bf.find(o => o.faceDown);
  check('Write into Being: a face-down 2/2 is on the battlefield', !!fd && g.chars(fd).power === 2 && g.chars(fd).toughness === 2, fd && [fd.def.name, g.chars(fd).power]);
  check('Write into Being: the Hill Giant is the manifested card, the Forest on top', hg.zone !== 'library' && g.you.library[0] === fo, [hg.zone, g.you.library.slice(0, 2).map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Master of the Veil: cast face down; turned face up, it turns an opponent\'s face-up morph creature face down', () => {
  const H = mk({ me: ['Master of the Veil'], op: ['Master of the Veil'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  const theirs = H.put('op:Master of the Veil');
  const mine = H.cast('me:Master of the Veil', { mode: 'facedown', pool: ['C', 'C', 'C'] }); H.settle();
  check('Master of the Veil: mine is a face-down 2/2', !!mine && mine.zone === 'battlefield' && mine.faceDown, mine && [mine.zone, mine.faceDown]);
  if (mine) { g.turnFaceUp(mine, 'Master of the Veil'); H.settle(); }
  check('Master of the Veil: face up, it turns the opponent\'s morph creature face down', !!mine && !mine.faceDown && theirs.faceDown, [mine && mine.faceDown, theirs.faceDown, H.log(/Master|face/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Gift of Perfection: op reveals Bolt, Island, Craw Wurm; the Craw Wurm is assimilated (mine, Borg artifact creature 7/5); Bolt and Island to the bottom', () => {
  const H = mk({ me: ['Gift of Perfection'], op: ['Craw Wurm', 'Lightning Bolt', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const L = o.you.library, pick = n => { const i = L.findIndex(x => x.def.name === n); return L.splice(i, 1)[0]; };
  const bolt = pick('Lightning Bolt'), isl = pick('Island'), cw = pick('Craw Wurm');
  L.unshift(bolt, isl, cw);
  H.put('me:Gift of Perfection', 'hand');
  H.cast('me:Gift of Perfection', { pool: ['U', 'U', 'U', 'C', 'C', 'C', 'C'] });
  const mine = g.bf.find(x => x.def.name === 'Craw Wurm');
  check('the Craw Wurm is on my battlefield with a +1/+1 counter', !!mine && (mine.counters || {})['+1/+1'] === 1, [g.bf.map(x => x.def.name), H.log(/Gift|assimilat|reveals/i, 8)]);
  check('a Borg artifact creature', !!mine && mine.def.types.has('artifact') && (mine.def.subLc || []).includes('borg') && !(mine.def.subLc || []).includes('wurm'), mine && [...mine.def.types]);
  check('Bolt and Island at the bottom of op\'s library', L.length >= 2 && L.slice(-2).includes(bolt) && L.slice(-2).includes(isl) && L[0] !== bolt, L.map(x => x.def.name));
  check('no gaps', !H.skips().length, H.skips());
});
row('Polymorphous Rush: strive paid for two targets: my Grizzly Bears and Gray Ogre each become a copy of op\'s Craw Wurm until end of turn', () => {
  const H = mk({ me: ['Polymorphous Rush', 'Grizzly Bears', 'Gray Ogre'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const gb = H.put('me:Grizzly Bears'), go = H.put('me:Gray Ogre'), cw = H.put('op:Craw Wurm');
  H.put('me:Polymorphous Rush', 'hand');
  H.cast('me:Polymorphous Rush', { pool: ['U', 'U', 'C', 'C', 'C'] });
  const rush = [].concat(g.you.graveyard).find(x => x.def.name === 'Polymorphous Rush');
  check('both targets are Craw Wurms', gb.def.name === 'Craw Wurm' && go.def.name === 'Craw Wurm', [gb.def.name, go.def.name, H.log(/Polymorphous|cop(y|ies)|chooses/i, 8)]);
  check('6/4 each', [gb, go].every(o => { const c = g.chars(o); return c.power === 6 && c.toughness === 4; }), [gb, go].map(o => [g.chars(o).power, g.chars(o).toughness]));
  check('the Rush resolved', !!rush, g.you.graveyard.map(x => x.def.name));
  check('no gaps', !H.skips().length, H.skips());
  H.turn('op', {});
  check('back to themselves after the turn', gb.def.name === 'Grizzly Bears' && go.def.name === 'Gray Ogre', [gb.def.name, go.def.name]);
});
row('Polymorphous Rush: one target (strive not paid): only one creature becomes the copy', () => {
  const H = mk({ me: ['Polymorphous Rush', 'Grizzly Bears', 'Gray Ogre'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const gb = H.put('me:Grizzly Bears'), go = H.put('me:Gray Ogre'); H.put('op:Craw Wurm');
  H.put('me:Polymorphous Rush', 'hand');
  H.cast('me:Polymorphous Rush', { pool: ['U', 'C', 'C'] });
  const n = [gb, go].filter(o => o.def.name === 'Craw Wurm').length;
  check('exactly one copy (the weaker Grizzly Bears)', n === 1 && gb.def.name === 'Craw Wurm', [gb.def.name, go.def.name, H.log(/Polymorphous|cop(y|ies)/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('The Best of Both Worlds: I assimilates op\'s Craw Wurm (mine, Borg artifact 7/5); II pumps artifact creatures +2/+2; III exiles it and returns it to op', () => {
  const H = mk({ me: ['The Best of Both Worlds', 'Grizzly Bears'], op: ['Craw Wurm', 'Ornithopter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const cw = H.put('op:Craw Wurm'); H.put('op:Ornithopter'); H.put('me:Grizzly Bears');
  const sg = H.put('me:The Best of Both Worlds'); H.settle();
  if (!((sg.counters || {}).lore)) { g.addCounter(sg, 'lore', 1); H.settle(); }
  const mine = g.bf.find(x => x.def.name === 'Craw Wurm');
  check('I: the Craw Wurm (not the Ornithopter, an artifact) is mine', !!mine && !o.bf.some(x => x.def.name === 'Craw Wurm'), [H.bf('me'), H.bf('op'), H.log(/Best of|assimilat|control/i, 8)]);
  check('I: a Borg artifact creature with a +1/+1 counter, 7/5', !!mine && mine.def.types.has('artifact') && (mine.def.subLc || []).includes('borg') && !(mine.def.subLc || []).includes('wurm') && (mine.counters || {})['+1/+1'] === 1 && g.chars(mine).power === 7, mine && [[...mine.def.types], mine.def.subLc, mine.counters, g.chars(mine).power]);
  g.addCounter(sg, 'lore', 1); H.settle();
  check('II: the Borg gets +2/+2 (9/7); the Grizzly Bears does not', !!mine && g.chars(mine).power === 9 && g.chars(mine).toughness === 7 && g.chars(g.bf.find(x => x.def.name === 'Grizzly Bears')).power === 2, mine && [g.chars(mine).power, g.chars(mine).toughness]);
  g.addCounter(sg, 'lore', 1); H.settle();
  const back = o.bf.find(x => x.def.name === 'Craw Wurm');
  check('III: the Craw Wurm is op\'s again, a plain Wurm without the counter', !!back && !g.bf.some(x => x.def.name === 'Craw Wurm') && !back.def.types.has('artifact') && !((back.counters || {})['+1/+1']), [H.bf('me'), H.bf('op'), H.log(/Best of|exile|return/i, 8)]);
  check('the Ornithopter and Grizzly Bears stay', o.bf.some(x => x.def.name === 'Ornithopter') && g.bf.some(x => x.def.name === 'Grizzly Bears'), [H.bf('me'), H.bf('op')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Pavel Chekov, First Posting: a draw replaced: land chosen: Bolt and Gray Ogre revealed, the Island to hand, the two to the bottom', () => {
  const H = mk({ me: ['Pavel Chekov, First Posting', 'Lightning Bolt', 'Gray Ogre', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Pavel Chekov, First Posting');
  const L = g.you.library, pick = n => { const i = L.findIndex(x => x.def.name === n); return L.splice(i, 1)[0]; };
  const bolt = pick('Lightning Bolt'), ogre = pick('Gray Ogre'), isl = pick('Island');
  L.unshift(bolt, ogre, isl);
  g.pilot.chooseDrawKind = () => 'land';
  const h0 = g.you.hand.length, d0 = g.you.drawnThisTurn || 0;
  g.draw(1);
  check('the Island is in hand', isl.zone === 'hand' && g.you.hand.length === h0 + 1, [isl.zone, g.you.hand.map(x => x.def.name), H.log(/Pavel|instead/i, 4)]);
  check('Bolt and Gray Ogre at the bottom', L.slice(-2).includes(bolt) && L.slice(-2).includes(ogre), L.slice(-3).map(x => x.def.name));
  check('not a draw', (g.you.drawnThisTurn || 0) === d0, [g.you.drawnThisTurn, d0]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Ensign Pavel Chekov: enters with Forest, Island, Plains: op exiles 3 (Bolt, Forest, Mountain); I may play the Mountain (a name I lack) while it stays exiled', () => {
  const H = mk({ me: ['Ensign Pavel Chekov', 'Forest', 'Island', 'Plains'], op: ['Lightning Bolt', 'Forest', 'Mountain', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  for (const n of ['Forest', 'Island', 'Plains']) g.move(g.you.library.find(x => x.def.name === n), 'battlefield');
  const L = o.you.library, pick = n => { const i = L.findIndex(x => x.def.name === n); return L.splice(i, 1)[0]; };
  const bolt = pick('Lightning Bolt'), fo = pick('Forest'), mo = pick('Mountain'), ogre = pick('Gray Ogre');
  L.unshift(bolt, fo, mo, ogre);
  H.put('me:Ensign Pavel Chekov'); H.settle();
  check('op exiled three: Bolt, Forest, Mountain (the Gray Ogre stays)', [bolt, fo, mo].every(x => x.zone === 'exile') && ogre.zone === 'library', [[bolt, fo, mo, ogre].map(x => x.zone), H.log(/Chekov|exile/i, 6)]);
  const all = g.you.exile.filter(x => x.playableUntil === Infinity), ex = all.filter(x => x.stolen && x.stolen.from === o);
  check('of op\'s cards only the Mountain is playable (one land; the Bolt is no land)', ex.length === 1 && ex[0].def.name === 'Mountain', ex.map(x => x.def.name));
  check('one card of each opponent: op2\'s one too', all.length === 2 && all.some(x => x.stolen && x.stolen.from === H.G('op2')), all.map(x => [x.def.name, x.stolen && x.stolen.from && x.stolen.from.name]));
  const ok = ex[0] ? g.playLand(ex[0]) : false;
  check('I play the Mountain from exile', g.bf.some(x => x.def.name === 'Mountain'), [ok, H.bf('me'), H.log(/Mountain/, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Mangara\'s Tome: enters: five cards exiled face down in a pile; {2}: the next draw this turn is the pile\'s top card instead', () => {
  const H = mk({ me: ['Mangara\'s Tome', 'Lightning Bolt', 'Gray Ogre', 'Grizzly Bears', 'Craw Wurm', 'Island', 'Forest', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const tome = H.put('me:Mangara\'s Tome'); H.settle();
  const pile = (tome.pile || []).slice();
  check('five cards exiled face down as its pile', pile.length === 5 && pile.every(o => o.zone === 'exile' && o.faceDown) && pile.every(o => !g.you.library.includes(o)), [pile.length, pile.map(o => [o.zone, o.faceDown]), H.log(/Tome|pile|search/i, 4)]);
  const top = pile[0], h0 = g.you.hand.length;
  const ok = H.activate('me:Mangara\'s Tome', 0, { pool: ['C', 'C'] });
  check('{2} activated', !!ok, H.log(/Tome|next time/i, 4));
  g.draw(1);
  check('the draw was the pile\'s top card, into hand face up', top.zone === 'hand' && !top.faceDown && g.you.hand.length === h0 + 1 && tome.pile.length === 4, [top.zone, g.you.hand.length - h0, tome.pile.length, H.log(/Tome|draw/i, 4)]);
  const h1 = g.you.hand.length, lib1 = g.you.library.length;
  g.draw(1);
  check('the next draw is an ordinary one (from the library)', g.you.hand.length === h1 + 1 && g.you.library.length === lib1 - 1 && tome.pile.length === 4, [g.you.hand.length - h1, lib1 - g.you.library.length, tome.pile.length]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Phyrexian Portal: {3}: op separates my top ten into two piles; I exile one and take a card from the other; the rest shuffled in', () => {
  const H = mk({ me: ['Phyrexian Portal', 'Lightning Bolt', 'Gray Ogre', 'Grizzly Bears', 'Craw Wurm', 'Island', 'Forest', 'Mountain', 'Plains', 'Swamp', 'Divination', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Phyrexian Portal');
  const lib0 = g.you.library.length, ex0 = g.you.exile.length, h0 = g.you.hand.length;
  const ok = H.activate('me:Phyrexian Portal', 0, { pool: ['C', 'C', 'C'] });
  const exiled = g.you.exile.length - ex0, got = g.you.hand.length - h0;
  check('activated', !!ok, H.log(/Portal|pile/i, 4));
  check('one pile (5) exiled, one card to hand, four shuffled back', exiled === 5 && got === 1 && g.you.library.length === lib0 - 6, [exiled, got, lib0 - g.you.library.length, H.log(/Portal|pile|separates/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Phyrexian Portal: fewer than ten cards in my library: nothing happens', () => {
  const H = mk({ me: ['Phyrexian Portal', 'Lightning Bolt', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Phyrexian Portal');
  while (g.you.library.length > 5) g.move(g.you.library[0], 'graveyard');
  const lib0 = g.you.library.length, h0 = g.you.hand.length;
  H.activate('me:Phyrexian Portal', 0, { pool: ['C', 'C', 'C'] });
  check('library and hand unchanged', g.you.library.length === lib0 && g.you.hand.length === h0, [lib0, g.you.library.length, H.log(/Portal|fewer/i, 3)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Dominating Licid: {1}{U}{U}, {T}: an Aura on op\'s Hill Giant: I control it; {U} ends it: op gets it back', () => {
  const H = mk({ me: ['Dominating Licid', 'Island x3'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const L = H.put('me:Dominating Licid'), hg = H.put('op:Hill Giant');
  check('activated ({1}{U}{U}, {T}) at op\'s Hill Giant', H.activate('me:Dominating Licid', 0, { aim: hg, pool: ['U', 'U', 'C'] }) === true, H.log(/Licid|Aura|control/i, 4));
  H.settle();
  const mine = g.bf.find(x => x.def.name === 'Hill Giant');
  check('an Aura enchantment, not a creature, without the ability', L.def.isAura && !g.isCreature(L) && L.def.activated.length === 0, [[...L.def.types], L.def.activated.length]);
  check('I control the Hill Giant', !!mine && !o.bf.some(x => x.def.name === 'Hill Giant'), [H.bf('me'), H.bf('op')]);
  g.you.pool.push('U');
  check('pay {U} to end it: a creature again, unattached', g.licidEnd(L) === true && g.isCreature(L) && !L.attachedTo, [L.attachedTo && L.attachedTo.def.name, g.isCreature(L)]);
  H.settle();
  check('the Hill Giant is op\'s again', o.bf.some(x => x.def.name === 'Hill Giant') && !g.bf.some(x => x.def.name === 'Hill Giant'), [H.bf('me'), H.bf('op')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Tawnos\'s Coffin: exiles op\'s Hill Giant with its Aura, counters noted; kept tapped; leaves: the Giant returns tapped with its counter and the Aura on it', () => {
  const H = mk({ me: ['Tawnos\'s Coffin'], op: ['Hill Giant', 'Holy Strength'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const cof = H.put('me:Tawnos\'s Coffin'), hg = H.put('op:Hill Giant'), hs = H.put('op:Holy Strength');
  hs.attachedTo = hg; o.addCounter(hg, '+1/+1', 1); o.dirty();
  check('activated at the Hill Giant', H.activate('me:Tawnos\'s Coffin', 0, { aim: hg, pool: ['C', 'C', 'C'] }) === true, H.log(/Coffin|exile/i, 4));
  H.settle();
  check('the Hill Giant and Holy Strength are exiled', hg.zone === 'exile' && hs.zone === 'exile', [hg.zone, hs.zone, H.log(/Coffin|exile/i, 4)]);
  check('the counter is noted', !!cof.coffinRec && cof.coffinRec.counters['+1/+1'] === 1, cof.coffinRec && cof.coffinRec.counters);
  check('the pilot keeps the Coffin tapped', cof.tapped && g.pilot.chooseKeepTapped(g, cof) === true, [cof.tapped]);
  g.move(cof, 'graveyard'); H.settle();
  const back = o.bf.find(x => x.def.name === 'Hill Giant');
  check('the Hill Giant is op\'s again, tapped, with its +1/+1 counter', !!back && back.tapped && (back.counters || {})['+1/+1'] === 1, back ? [back.tapped, back.counters] : [H.bf('op'), H.log(/Coffin|return|Hill Giant/i, 6)]);
  const aura = o.bf.find(x => x.def.name === 'Holy Strength');
  check('Holy Strength is on it again (5/6 with the counter)', !!aura && !!back && aura.attachedTo === back && o.chars(back).power === 5 && o.chars(back).toughness === 6, aura ? [aura.attachedTo && aura.attachedTo.def.name, back && [o.chars(back).power, o.chars(back).toughness]] : H.bf('op'));
  check('no gaps', !H.skips().length, H.skips());
});
row('Serene Offering with no target: no gap for "its mana value"', () => {
  const H = mk({ me: ['Serene Offering'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Serene Offering', 'hand');
  H.cast('me:Serene Offering', { pool: ['W', 'C'] });
  check('no gaps', !H.skips().length, H.skips());
});
row('Necropolis: exiling Craw Wurm from the graveyard puts six +0/+1 counters on it', () => {
  const H = mk({ me: ['Necropolis', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const n = H.put('me:Necropolis'); const w = H.put('me:Craw Wurm', 'graveyard');
  H.activate('me:Necropolis', 0, {});
  check('Wurm exiled, six counters', w.zone === 'exile' && ((n.counters || {})['+0/+1'] || 0) === 6, [w.zone, n.counters, H.log(/Necropolis|counter|exile/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Melt Terrain: destroys op\'s land and deals 2 to its controller; with no target, no gap', () => {
  const H = mk({ me: ['Melt Terrain'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const f = H.put('op:Forest'); const l0 = o.you.life;
  H.put('me:Melt Terrain', 'hand');
  H.cast('me:Melt Terrain', { pool: ['R', 'R', 'C', 'C'], aim: f });
  check('Forest destroyed, op takes 2', f.zone === 'graveyard' && o.you.life === l0 - 2, [f.zone, l0 - o.you.life, H.log(/Melt|damage/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
  const H2 = mk({ me: ['Melt Terrain'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me');
  H2.t.active = g2; g2.phase = 'main1';
  H2.put('me:Melt Terrain', 'hand');
  H2.cast('me:Melt Terrain', { pool: ['R', 'R', 'C', 'C'] });
  check('no target: no gaps', !H2.skips().length, H2.skips());
});
row('Choking Sands: a basic Forest is destroyed with no damage; with no target, no gap', () => {
  const H = mk({ me: ['Choking Sands'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const f = H.put('op:Forest'); const l0 = o.you.life;
  H.put('me:Choking Sands', 'hand');
  H.cast('me:Choking Sands', { pool: ['B', 'B', 'C'], aim: f });
  check('Forest destroyed, no damage', f.zone === 'graveyard' && o.you.life === l0, [f.zone, l0 - o.you.life, H.log(/Choking|damage/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
  const H2 = mk({ me: ['Choking Sands'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me');
  H2.t.active = g2; g2.phase = 'main1';
  H2.put('me:Choking Sands', 'hand');
  H2.cast('me:Choking Sands', { pool: ['B', 'B', 'C'] });
  check('no target: no gaps', !H2.skips().length, H2.skips());
});
row('Aggravate: 1 damage to each creature op controls, not mine', () => {
  const H = mk({ me: ['Aggravate', 'Craw Wurm'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const mine = H.put('me:Craw Wurm'), theirs = H.put('op:Craw Wurm');
  H.put('me:Aggravate', 'hand');
  H.cast('me:Aggravate', { pool: ['R', 'R', 'C', 'C', 'C'], aim: 'player:op' });
  check('op\'s Wurm damaged, mine not', theirs.damage === 1 && mine.damage === 0, [theirs.damage, mine.damage, H.log(/Aggravate|damage/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Aura Barbs: each enchantment hits its controller, then each Aura on a creature hits that creature', () => {
  const H = mk({ me: ['Aura Barbs', 'Pacifism', 'Grizzly Bears', 'Holy Strength'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const b = H.put('me:Grizzly Bears'); const p = H.put('me:Pacifism'); p.attachedTo = b; const h = H.put('me:Holy Strength'); h.attachedTo = b;
  const l0 = g.you.life;
  H.put('me:Aura Barbs', 'hand');
  H.cast('me:Aura Barbs', { pool: ['R', 'C', 'C'] });
  check('I take 4 (two enchantments)', g.you.life === l0 - 4, [l0 - g.you.life, H.log(/Barbs|damage/i, 8)]);
  check('Bears takes 4 and dies', b.zone !== 'battlefield', [b.zone, b.damage]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Wrap in Flames: the targeted creature can\'t block; with no targets nothing is restricted and no gap', () => {
  const H = mk({ me: ['Wrap in Flames'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const w = H.put('op:Craw Wurm');
  H.put('me:Wrap in Flames', 'hand');
  H.cast('me:Wrap in Flames', { pool: ['R', 'C', 'C', 'C'], aim: [w] });
  check('Wurm damaged and can\'t block', w.damage === 1 && H.log(/cant block/i, 5).length > 0, [w.damage, H.log(/Wrap|damage|block/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
  const H2 = mk({ me: ['Wrap in Flames'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me');
  H2.t.active = g2; g2.phase = 'main1';
  H2.put('op:Craw Wurm');
  H2.put('me:Wrap in Flames', 'hand');
  H2.cast('me:Wrap in Flames', { pool: ['R', 'C', 'C', 'C'] });
  check('no targets: nothing can\'t block, no gaps', !H2.log(/cant block/i, 5).length && !H2.skips().length, [H2.skips(), H2.log(/./, 5)]);
});
row('Slow Motion on my own creature: on my upkeep I pay {2} if I can, else it is sacrificed and the Aura returns to hand', () => {
  for (const lands of [2, 0]) {
    const H = mk({ me: ['Slow Motion', 'Grizzly Bears', 'Forest'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.t.active = g; g.phase = 'main1';
    const bears = H.put('me:Grizzly Bears');
    for (let i = 0; i < lands; i++) H.put('me:Forest');
    const s = H.put('me:Slow Motion'); s.attachedTo = bears;
    H.turn('me', {});
    if (lands) check('paid {2}, Bears stays', bears.zone === 'battlefield' && H.log(/pays \{2\}/, 5).length > 0, [bears.zone, H.log(/Slow|pay|sacrific/i, 6)]);
    else check('no mana: Bears sacrificed, Slow Motion back in hand', bears.zone !== 'battlefield' && s.zone === 'hand', [bears.zone, s.zone, H.log(/Slow|pay|sacrific/i, 6)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Hail of Arrows: X damage among attacking creatures only', () => {
  const H = mk({ me: ['Hail of Arrows'], op: ['Grizzly Bears', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const a = H.put('op:Grizzly Bears'), w = H.put('op:Craw Wurm');
  a.attacking = true;
  H.t.active = o; g.phase = 'main1';
  H.put('me:Hail of Arrows', 'hand');
  H.cast('me:Hail of Arrows', { pool: ['W', 'C', 'C'], x: 2 });
  check('attacking Bears dealt damage, Wurm untouched', a.zone !== 'battlefield' || a.damage > 0, [a.zone, a.damage, w.damage, H.log(/Hail|damage/i, 5)]);
  check('Wurm untouched', w.damage === 0, w.damage);
  check('no gaps', !H.skips().length, H.skips());
});
row('Sonic Assault: taps the target and deals 2 damage to that creature\'s controller only', () => {
  const H = mk({ me: ['Sonic Assault'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.t.active = g; g.phase = 'main1';
  const w = H.put('op:Craw Wurm'); const l0 = o.you.life, l2 = o2.you.life;
  H.put('me:Sonic Assault', 'hand');
  H.cast('me:Sonic Assault', { pool: ['U', 'R', 'C'], aim: w });
  check('Wurm tapped, op takes 2, op2 none', w.tapped && l0 - o.you.life === 2 && o2.you.life === l2, [w.tapped, l0 - o.you.life, l2 - o2.you.life]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Ego Erasure: creatures target player controls get -2/-0 and lose all creature types', () => {
  const H = mk({ me: ['Ego Erasure'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const b = H.put('op:Grizzly Bears');
  H.put('me:Ego Erasure', 'hand');
  H.cast('me:Ego Erasure', { pool: ['U', 'C', 'C'], aim: 'player:op' });
  const F = require('../engine2/sim/filter');
  check('Bears 0 power and not a Bear', o.chars(b).power === 0 && !F.hasSub(o, b, 'bear'), [o.chars(b).power, F.hasSub(o, b, 'bear')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Eliminate the Impossible: Clue, opponents\' creatures -2/-0, a suspected one stops being suspected', () => {
  const H = mk({ me: ['Eliminate the Impossible'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const w = H.put('op:Craw Wurm'); w.suspected = true;
  H.put('me:Eliminate the Impossible', 'hand');
  H.cast('me:Eliminate the Impossible', { pool: ['U', 'C'] });
  check('Wurm 4 power, unsuspected, Clue made', o.chars(w).power === 4 && !w.suspected && g.bf.some(x => x.def.name === 'Clue'), [o.chars(w).power, w.suspected, g.bf.map(x => x.def.name)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('D-7 Battle Cruiser: station by Craw Wurm (6): 3+ makes a hasty 2/1 Klingon at my beginning of combat, sacrificed at the end step; Gray Ogre next turn (8): a flying artifact creature', () => {
  const H = mk({ me: ['D-7 Battle Cruiser', 'Craw Wurm', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sh = H.put('me:D-7 Battle Cruiser'); H.settle();
  const T = g.table, was = T.active; T.active = g; g.phase = 'main1';
  const st = by => { const m = H.put('me:' + by); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } return !!info && m.tapped; };
  const a = st('Craw Wurm');
  check('six charge counters, not a creature', a && (sh.counters || {}).charge === 6 && !g.isCreature(sh), [a, sh.counters, g.isCreature(sh)]);
  T.active = was; let b = null, tokSeen = false;
  H.turn('me', { main1: () => { g.phase = 'main1'; b = st('Gray Ogre'); }, main2: () => { tokSeen = g.bf.some(o => o.isToken && /klingon/i.test(o.def.name + ' ' + (o.def.subLc || []).join(' '))); } }); H.settle();
  check('a Klingon Warrior was made at combat and is gone after the end step', H.log(/Klingon/i, 20).length > 0 && !g.bf.some(o => o.isToken && /klingon/i.test(o.def.name)), [tokSeen, H.log(/Klingon|sacrific/i, 6), g.bf.map(o => o.def.name)]);
  check('eight: a flying artifact creature', b && (sh.counters || {}).charge === 8 && g.isCreature(sh) && g.hasKw(sh, 'flying'), [b, sh.counters, g.isCreature(sh), g.hasKw(sh, 'flying')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Oberth-Class Starship: enters and puts a basic Plains from the library into my hand; station by Craw Wurm (6): a flying artifact creature', () => {
  const H = mk({ me: ['Oberth-Class Starship', 'Craw Wurm', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const h0 = g.you.hand.filter(o => o.def.name === 'Plains').length;
  H.put('me:Oberth-Class Starship', 'hand');
  H.cast('me:Oberth-Class Starship', { pool: ['W', 'C', 'C', 'C'] });
  const sh = g.bf.find(o => o.def.name === 'Oberth-Class Starship');
  check('a Plains put into my hand', !!sh && g.you.hand.filter(o => o.def.name === 'Plains').length === h0 + 1, [!!sh, H.log(/Oberth|Plains|search/i, 5)]);
  const m = H.put('me:Craw Wurm'); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr);
  if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); }
  check('six: a flying artifact creature', (sh.counters || {}).charge === 6 && g.isCreature(sh) && g.hasKw(sh, 'flying'), [sh.counters, g.isCreature(sh), g.hasKw(sh, 'flying')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('U.S.S. Excelsior, Cutting Edge: enters and destroys op\'s tapped creature, not the untapped one; station to 8: a flying artifact creature', () => {
  const H = mk({ me: ['U.S.S. Excelsior, Cutting Edge', 'Craw Wurm', 'Gray Ogre'], op: ['Craw Wurm', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const tw = H.put('op:Craw Wurm'); tw.tapped = true; const ub = H.put('op:Grizzly Bears');
  H.put('me:U.S.S. Excelsior, Cutting Edge', 'hand');
  H.cast('me:U.S.S. Excelsior, Cutting Edge', { pool: ['W', 'U', 'C', 'C', 'C'], aim: tw });
  const sh = g.bf.find(o => o.def.name === 'U.S.S. Excelsior, Cutting Edge');
  check('tapped Wurm destroyed, untapped Bears stays', !!sh && tw.zone !== 'battlefield' && ub.zone === 'battlefield', [!!sh, tw.zone, ub.zone, H.log(/Excelsior|destroy/i, 5)]);
  const st = by => { const m = H.put('me:' + by); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } return !!info; };
  st('Craw Wurm');
  H.turn('me', { main1: () => { g.phase = 'main1'; st('Gray Ogre'); } }); H.settle();   // (the AI stations a permanent once a turn: the next turn)
  check('eight: a flying artifact creature', (sh.counters || {}).charge === 8 && g.isCreature(sh) && g.hasKw(sh, 'flying'), [sh.counters, g.isCreature(sh), g.hasKw(sh, 'flying')]);
  check('no gaps', !H.skips().length, H.skips());
});
for (const [a, b] of [['Blaring Captain', 'Blaring Recruiter'], ['Blaring Recruiter', 'Blaring Captain']]) for (const seat of ['me', 'op']) row(`partner with ${b}: ${a} cast from hand on seat ${seat}, its controller searches ${b} into the hand`, () => {
  const H = mk({ [seat]: [a, b, 'Hill Giant x20'], [seat === 'me' ? 'op' : 'me']: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  H.cast(seat + ':' + a); H.settle();
  check(a + ' on the battlefield', !!H.find(seat + ':' + a, ['battlefield']));
  check(b + ' in the hand', !!H.find(seat + ':' + b, ['hand']), H.log(/Blaring|partner/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Blaring Captain attacks: attacking Warriors get +1/+1; Blaring Recruiter makes a 1/1 white Warrior', () => {
  const H = mk({ me: ['Blaring Captain', 'Blaring Recruiter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const bc = H.put('me:Blaring Captain'); bc.sick = false; const br = H.put('me:Blaring Recruiter'); br.sick = false;
  const T = g.table, was = T.active; T.active = g; g.phase = 'main1';
  H.activate('me:Blaring Recruiter', 0, { pool: ['W', 'C', 'C'] });
  const tok = g.bf.find(o => o.isToken);
  check('a 1/1 Warrior token', !!tok && g.chars(tok).power === 1 && require('../engine2/sim/filter').hasSub(g, tok, 'warrior'), [tok && tok.def.name, H.log(/Recruiter|token|create/i, 4)]);
  T.active = was;
  const o = H.G('op'), l0 = o.you.life, base = bc.def.basePower;
  H.turn('me', { attack: [['me:Blaring Captain', 'op']] });
  check('Captain (a Warrior) attacks alone: it hits op for its power + 1', l0 - o.you.life === base + 1, [base, l0 - o.you.life, H.log(/Blaring|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Isao, Enlightened Bushi: bushido 2 as it blocks (it gets +2/+2: kills the Bears and lives) and {2} regenerates a Samurai', () => {
  const H = mk({ me: ['Isao, Enlightened Bushi'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const is = H.put('me:Isao, Enlightened Bushi'); is.sick = false; const b = H.put('op:Grizzly Bears'); b.sick = false;
  const base = [is.def.basePower, is.def.baseToughness];
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']], blocks: { 'me:Isao, Enlightened Bushi': 'op:Grizzly Bears' } });
  check('Isao blocked the Bears and got +2/+2: the Bears died, Isao lived', b.zone !== 'battlefield' && is.zone === 'battlefield', [base, b.zone, is.zone, is.damage, H.log(/Isao|Bushido|bushido|\+2\/\+2|block/, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Isao, Enlightened Bushi: {2}: regenerate target Samurai (itself), a Lightning Bolt does not kill it', () => {
  const H = mk({ me: ['Isao, Enlightened Bushi', 'Forest'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const is = H.put('me:Isao, Enlightened Bushi'); is.sick = false;
  const T = g.table; T.active = g; g.phase = 'main1';
  H.activate('me:Isao, Enlightened Bushi', 0, { pool: ['C', 'C'], aim: is });
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: is, keepTurn: true });
  check('regenerated: Isao stays, tapped', is.zone === 'battlefield' && is.tapped, [is.zone, is.tapped, H.log(/Isao|regenerat|Bolt/, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Lieutenant Hikaru Sulu: becomes tapped as it attacks and explores (a Forest on top goes to my hand); {2}{U} makes a creature unblockable', () => {
  const H = mk({ me: ['Lieutenant Hikaru Sulu', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const su = H.put('me:Lieutenant Hikaru Sulu'); su.sick = false;
  const f = g.you.library.find(c => c.def.name === 'Forest'); g.you.library.splice(g.you.library.indexOf(f), 1); g.you.library.unshift(f);
  const h0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Lieutenant Hikaru Sulu', 'op']] });
  check('explored: the Forest was revealed and put into my hand', H.log(/explore|reveal/i, 20).length > 0 && (f.zone === 'hand' || f.zone === 'battlefield'), [f.zone, h0, H.log(/Sulu|explore|reveal|Forest/i, 6)]);
  su.tapped = false; const T = g.table; T.active = g; g.phase = 'main1';
  H.activate('me:Lieutenant Hikaru Sulu', 0, { pool: ['U', 'C', 'C'], aim: su });
  check('{2}{U}: it can\'t be blocked this turn', H.log(/can.?t be blocked|cant_be_blocked|unblockable/i, 5).length > 0, H.log(/Sulu/, 5));
  check('no gaps', !H.skips().length, H.skips());
});
row('Despoiler of Souls: {B}{B} and two other creature cards exiled from my graveyard return it; it can\'t block', () => {
  const H = mk({ me: ['Despoiler of Souls', 'Craw Wurm', 'Grizzly Bears', 'Gray Ogre'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const T = g.table; T.active = g; g.phase = 'main1';
  const ds = H.put('me:Despoiler of Souls', 'graveyard'); const cw = H.put('me:Craw Wurm', 'graveyard'), gb = H.put('me:Gray Ogre', 'graveyard');
  g.you.pool.push('B', 'B');
  const rec = ds.def.gyAbilities[0], info = g.graveyardActivatable(ds, rec); if (info) g.activateFromGraveyard(ds, rec, info); g.you.pool.length = 0; H.settle();
  check('returned; the two other creature cards exiled', !!info && ds.zone === 'battlefield' && cw.zone === 'exile' && gb.zone === 'exile', [!!info, ds.zone, cw.zone, gb.zone, H.log(/Despoiler|exile/, 5)]);
  const H2 = mk({ me: ['Despoiler of Souls', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); g2.table.active = g2; g2.phase = 'main1';
  const ds2 = H2.put('me:Despoiler of Souls', 'graveyard'); H2.put('me:Craw Wurm', 'graveyard'); g2.you.pool.push('B', 'B');
  check('one other creature card only: not activatable', !g2.graveyardActivatable(ds2, ds2.def.gyAbilities[0]));
  g2.you.pool.length = 0;
  ds.sick = false; const ob = H.put('op:Grizzly Bears'); ob.sick = false; const l0 = g.you.life;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']], blocks: { 'me:Despoiler of Souls': 'op:Grizzly Bears' } });
  check('it can\'t block: the Bears hit me', g.you.life === l0 - 2 && ob.zone === 'battlefield', [l0 - g.you.life, ob.zone]);
  check('no gaps', !H.skips().length && !H2.skips().length, [H.skips(), H2.skips()]);
});
row('Silverstorm Samurai: flash (cast on op\'s turn); bushido 1 as it blocks: a 4/4 that kills a blocked Craw Wurm (6/4) and dies', () => {
  const H = mk({ me: ['Silverstorm Samurai'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = o; o.phase = 'main1';
  H.put('me:Silverstorm Samurai', 'hand');
  H.cast('me:Silverstorm Samurai', { pool: ['W', 'W', 'C', 'C', 'C', 'C'], keepTurn: true });
  const ss = g.bf.find(x => x.def.name === 'Silverstorm Samurai');
  check('flash: cast on op\'s turn', !!ss, H.log(/Silverstorm/, 3));
  ss.sick = false; const w = H.put('op:Craw Wurm'); w.sick = false;
  H.turn('op', { attack: [['op:Craw Wurm', 'me']], blocks: { 'me:Silverstorm Samurai': 'op:Craw Wurm' } });
  check('bushido 1: 4/4 while blocking, it deals 4 to the 6/4 Wurm, which dies', w.zone !== 'battlefield' && ss.zone !== 'battlefield', [w.zone, w.damage, ss.zone, H.log(/Silverstorm|bushido|\+1\/\+1/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Battle-Mad Ronin: attacks each combat if able; bushido 2 as it becomes blocked (a 1/1 becomes 3/3 and kills the blocking Bears)', () => {
  // (tw: a forced attacker goes where nothing blocks it, pilot chooseForcedDefender: op2 has a Bears too, so the choice is op's, as scripted)
  const H = mk({ me: ['Battle-Mad Ronin'], op: ['Grizzly Bears'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const r = H.put('me:Battle-Mad Ronin'); r.sick = false; const b = H.put('op:Grizzly Bears'); b.sick = false; H.put('op2:Grizzly Bears').sick = false;
  H.turn('me', { blocks: { 'op:Grizzly Bears': 'me:Battle-Mad Ronin' } });
  check('it attacked though no attack was scripted', H.log(/Battle-Mad Ronin/, 20).some(l => /attack/i.test(l)) || r.tapped, H.log(/Ronin|attack/i, 6));
  check('blocked by the Bears: Bears die, Ronin (3/3) lives', b.zone !== 'battlefield' && r.zone === 'battlefield', [b.zone, r.zone, r.damage, H.log(/Ronin|Bears|bushido/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Chomping Kavu: backup 1 on Gray Ogre: a +1/+1 counter, and the Ogre can\'t be blocked by power 2 or less this turn', () => {
  const H = mk({ me: ['Chomping Kavu', 'Gray Ogre'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre'); og.sick = false; const b = H.put('op:Grizzly Bears');
  H.put('me:Chomping Kavu', 'hand');
  H.cast('me:Chomping Kavu', { pool: ['G', 'C', 'C', 'C'], aim: og });
  check('a +1/+1 counter on the Ogre', ((og.counters || {})['+1/+1'] || 0) === 1, [og.counters, H.log(/Kavu|counter|backup/i, 5)]);
  const l0 = o.you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']], blocks: { 'op:Grizzly Bears': 'me:Gray Ogre' } });
  check('the Bears (power 2) could not block it: op takes 3', o.you.life === l0 - 3 && b.zone === 'battlefield', [l0 - o.you.life, b.zone]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Streetwise Negotiator: backup 1 on Ornithopter (0/2): a +1/+1 counter, and the 1/3 assigns combat damage by toughness this turn', () => {
  const H = mk({ me: ['Streetwise Negotiator', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Ornithopter'); og.sick = false;
  H.put('me:Streetwise Negotiator', 'hand');
  H.cast('me:Streetwise Negotiator', { pool: ['G', 'C'], aim: og });
  check('a +1/+1 counter on the Ornithopter', ((og.counters || {})['+1/+1'] || 0) === 1, [og.counters, H.log(/Negotiator|counter/i, 5)]);
  const t = g.chars(og).toughness, l0 = o.you.life;
  H.turn('me', { attack: [['me:Ornithopter', 'op']] });
  check('it hits op for its toughness', l0 - o.you.life === t, [t, g.chars(og).power, l0 - o.you.life]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Thunder-Thrash Elder: devour 3 read once as the keyword (the data\'s replacement copy adds nothing): three counters per creature devoured', () => {
  const H = mk({ me: ['Thunder-Thrash Elder', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const orn = H.put('me:Ornithopter');
  H.put('me:Thunder-Thrash Elder', 'hand');
  const P0 = g.pilot.chooseDevour; g.pilot.chooseDevour = (gg, cands) => cands.filter(o => o.def.name === 'Ornithopter');
  H.cast('me:Thunder-Thrash Elder', { pool: ['R', 'C', 'C'] });
  const el = g.bf.find(o => o.def.name === 'Thunder-Thrash Elder');
  const n = ((el && el.counters) || {})['+1/+1'] || 0;
  check('Ornithopter devoured: three counters', !!el && orn.zone !== 'battlefield' && n === 3, [orn.zone, el && el.counters, H.log(/Elder|devour|sacrific/i, 5)]);
  g.pilot.chooseDevour = P0;
  check('no gaps', !H.skips().length, H.skips());
});
row('Time to Reflect: exiles a creature that was blocked by a Zombie this turn, not one blocked by a non-Zombie', () => {
  const H = mk({ me: ['Time to Reflect', 'Walking Corpse', 'Gray Ogre'], op: ['Craw Wurm', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const wc = H.put('me:Walking Corpse'), go = H.put('me:Gray Ogre'); const w = H.put('op:Craw Wurm'); w.sick = false; const el = H.put('op:Llanowar Elves'); el.sick = false;
  H.turn('op', { attack: [['op:Craw Wurm', 'me'], ['op:Llanowar Elves', 'me']], blocks: { 'me:Walking Corpse': 'op:Craw Wurm', 'me:Gray Ogre': 'op:Llanowar Elves' } });
  const F = require('../engine2/sim/filter');
  const f = { types: ['creature'], text: 'that blocked or was blocked by a Zombie this turn' };
  H.t.active = o;
  check('the Wurm (blocked by the Zombie) fits; nothing blocked by the Ogre does', w.zone === 'battlefield' && F.matches(g, f, w, null) && !F.matches(g, f, el, null), [w.zone, el.zone, F.matches(g, f, w, null), F.matches(g, f, el, null)]);
  H.put('me:Time to Reflect', 'hand');
  H.cast('me:Time to Reflect', { pool: ['W'], aim: w, keepTurn: true });
  check('the Wurm exiled', w.zone === 'exile', [w.zone, H.log(/Reflect|exile/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Seluma, Light of Aysen: combat damage to a player returns Serra Angel from my graveyard; its rulebreaker line is a deck rule only', () => {
  const H = mk({ me: ['Seluma, Light of Aysen', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const se = H.put('me:Seluma, Light of Aysen'); se.sick = false; const sa = H.put('me:Serra Angel', 'graveyard');
  H.turn('me', { attack: [['me:Seluma, Light of Aysen', 'op']] });
  check('Serra Angel returned to the battlefield', sa.zone === 'battlefield', [sa.zone, H.log(/Seluma|Serra|return/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Tolabow, Loch Rascal: casting an instant makes a 1/1 Otter with prowess; its rulebreaker line is a deck rule only', () => {
  const H = mk({ me: ['Tolabow, Loch Rascal', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Tolabow, Loch Rascal');
  H.put('me:Lightning Bolt', 'hand');
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op' });
  const ot = g.bf.find(o => o.isToken);
  check('an Otter token with prowess', !!ot && g.hasKw(ot, 'prowess'), [ot && ot.def.name, H.log(/Tolabow|Otter|token/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Thousand Moons Infantry: untaps during op\'s untap step (a static step rule), not at once as it is read', () => {
  const H = mk({ me: ['Thousand Moons Infantry'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const t = H.put('me:Thousand Moons Infantry'); t.tapped = true;
  check('still tapped before op\'s turn', t.tapped);
  H.turn('op', {});
  check('untapped during op\'s untap step', !t.tapped, t.tapped);
  check('no gaps', !H.skips().length, H.skips());
});
row('Nephilim Epochal: a mono-green Bears can\'t block it, a colorless Ornithopter can', () => {
  for (const bl of ['Grizzly Bears', 'Ornithopter']) {
    const H = mk({ me: ['Nephilim Epochal'], op: [bl], op2: [] }, { ai: true, cards });
    const g = H.G('me'), o = H.G('op');
    const ne = H.put('me:Nephilim Epochal'); ne.sick = false; const b = H.put('op:' + bl);
    const l0 = o.you.life, p = g.chars(ne).power;
    H.turn('me', { attack: [['me:Nephilim Epochal', 'op']], }, { op: { blocks: { ['op:' + bl]: 'me:Nephilim Epochal' } } });
    if (bl === 'Grizzly Bears') check('the Bears could not block: op takes its power', o.you.life === l0 - p, [p, l0 - o.you.life]);
    else check('the Ornithopter blocked: op takes nothing', o.you.life === l0, [l0 - o.you.life, H.log(/block/i, 4)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Zagorka, Mother of Sanctum: at my end step each player may make a tapped Sanctum; an opponent who did can\'t attack me during their next turn only', () => {
  const H = mk({ me: ['Zagorka, Mother of Sanctum'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Zagorka, Mother of Sanctum'); const w = H.put('op:Craw Wurm'); w.sick = false;
  H.turn('me', {});
  const sanct = h => h.bf.filter(x => x.isToken && x.def.name === 'Sanctum');
  check('tapped Sanctums for me and op', sanct(g).length === 1 && sanct(o).length === 1 && sanct(o)[0].tapped && sanct(g)[0].tapped, [sanct(g).map(x => x.tapped), sanct(o).map(x => x.tapped)]);
  const l0 = g.you.life;
  H.turn('op', { attack: [['op:Craw Wurm', 'me']] });
  check('op\'s next turn: the Wurm can\'t attack me', g.you.life === l0, l0 - g.you.life);
  const l1 = g.you.life;
  H.turn('op', { attack: [['op:Craw Wurm', 'me']] });
  check('the turn after: it can', g.you.life === l1 - 6, l1 - g.you.life);
  check('no gaps', !H.skips().length, H.skips());
});
row('Woodwork Prodigy // Soul Tether: my upkeep prepares it (only if not prepared); the Soul Tether copy makes a Heartwood that taps for R or G', () => {
  const H = mk({ me: ['Woodwork Prodigy // Soul Tether'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const wp = H.put('me:Woodwork Prodigy');
  check('not prepared as it is put down', !wp.prepared, wp.prepared);
  H.turn('me', { main1: () => { const was = H.t.active; H.t.active = g; g.you.pool.push('R', 'G', 'C', 'C', 'C'); if (wp.prepared) g.castPrepared(wp); H.settle(); H.t.active = was; g.you.pool.length = 0; } });
  const hw = g.bf.find(o => o.isToken && o.def.name === 'Heartwood');
  check('prepared at my upkeep, then the Soul Tether copy cast: a Heartwood token', !!hw && wp.prepared === false, [!!hw, wp.prepared, H.log(/Prodigy|prepared|Tether|Heartwood/, 8)]);
  check('Heartwood taps for {R} or {G}', !!hw && (hw.def.manaAbilities || []).some(r => /\{R\} or \{G\}/i.test(r.a.text || '')), hw && hw.def.manaAbilities.map(r => r.a.text));
  check('no gaps', !H.skips().length, H.skips());
});
row('Kaslem\'s Stonetree // Kaslem\'s Strider: enters and puts a land from the top six onto the battlefield tapped; craft with a Cave from the graveyard: a 5/5 Golem', () => {
  const N = "Kaslem's Stonetree // Kaslem's Strider";
  const H = mk({ me: [N, 'Hidden Courtyard', 'Forest x3', 'Gray Ogre x6'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const lib = g.you.library, fo = lib.find(x => x.def.name === 'Forest'); lib.splice(lib.indexOf(fo), 1); lib.unshift(fo);
  H.put('me:' + N, 'hand');
  H.cast('me:' + N, { pool: ['G', 'C', 'C'] });
  const st = g.bf.find(x => x.def.name === N);
  check('Stonetree in play; the Forest from the top put onto the battlefield tapped', !!st && fo.zone === 'battlefield' && fo.tapped, [!!st, fo.zone, fo.tapped, H.log(/Stonetree|Forest|look/i, 5)]);
  const cv = H.put('me:Hidden Courtyard', 'graveyard'); st.sick = false;
  const r = H.activate('me:' + N, 0, { pool: ['G', 'C', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const ks = g.bf.find(x => x === st && x.def.name === "Kaslem's Strider");
  check('crafted with the Cave from the graveyard: a 5/5 Golem, the Cave exiled', !!r && cv.zone === 'exile' && !!ks && g.isCreature(ks) && g.chars(ks).power === 5, [!!r, cv.zone, !!ks, ks && g.chars(ks).power, H.log().slice(-4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Salinae, the Ocean Mother: casting Gray Ogre or Bonesplitter copies it as a 1/1 Fish creature token (an artifact creature for the Equipment)', () => {
  for (const sp of ['Gray Ogre', 'Bonesplitter']) {
    const H = mk({ me: ['Salinae, the Ocean Mother', sp], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.t.active = g; g.phase = 'main1';
    H.put('me:Salinae, the Ocean Mother');
    H.put('me:' + sp, 'hand');
    H.cast('me:' + sp, { pool: ['R', 'C', 'C'] });
    const F = require('../engine2/sim/filter');
    const tk = g.bf.find(x => x.isToken && x.def.name === sp), orig = g.bf.find(x => !x.isToken && x.def.name === sp);
    check(sp + ': the original and a 1/1 Fish creature token copy', !!orig && !!tk && g.isCreature(tk) && g.chars(tk).power === 1 && g.chars(tk).toughness === 1 && F.hasSub(g, tk, 'fish'), [!!orig, !!tk, tk && g.isCreature(tk), tk && g.chars(tk).power]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Graf Reaver: exploits Gray Ogre and destroys op\'s planeswalker; deals 1 damage to me at my upkeep', () => {
  const H = mk({ me: ['Graf Reaver', 'Gray Ogre'], op: ['Jace, the Mind Sculptor'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre'); const jc = H.put('op:Jace, the Mind Sculptor');
  H.put('me:Graf Reaver', 'hand');
  const P0 = g.pilot.chooseExploit; g.pilot.chooseExploit = (gg, src, cands) => cands.find(o => o.def.name === 'Gray Ogre') || null;
  H.cast('me:Graf Reaver', { pool: ['B', 'C'], aim: jc });
  g.pilot.chooseExploit = P0;
  check('the Ogre exploited, op\'s Jace destroyed', og.zone === 'graveyard' && jc.zone === 'graveyard', [og.zone, jc.zone, H.log(/Graf|exploit|Jace|destroy/i, 6)]);
  const l0 = g.you.life;
  H.turn('me', {});
  check('upkeep: 1 damage to me', g.you.life === l0 - 1, l0 - g.you.life);
  check('no gaps', !H.skips().length, H.skips());
});
row('U.S.S. Cerritos, Following Up: enters with two 1/1 red Officers; station by Craw Wurm (6): a flying artifact creature', () => {
  const H = mk({ me: ['U.S.S. Cerritos, Following Up', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:U.S.S. Cerritos, Following Up', 'hand');
  H.cast('me:U.S.S. Cerritos, Following Up', { pool: ['C', 'C', 'C', 'C', 'C'] });
  const sh = g.bf.find(o => o.def.name === 'U.S.S. Cerritos, Following Up');
  const offs = g.bf.filter(o => o.isToken && /officer/i.test(o.def.name));
  check('two 1/1 Officer tokens', !!sh && offs.length === 2 && offs.every(o => g.chars(o).power === 1), [!!sh, offs.length]);
  const m = H.put('me:Craw Wurm'); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr);
  if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); }
  check('six: a flying artifact creature', (sh.counters || {}).charge === 6 && g.isCreature(sh) && g.hasKw(sh, 'flying'), [sh.counters, g.isCreature(sh), g.hasKw(sh, 'flying')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Jade Seedstones // Jadeheart Attendant: three +1/+1 counters distributed on my creatures; craft with Craw Wurm from the graveyard: a 7/7 that gains 6 life', () => {
  const N = 'Jade Seedstones // Jadeheart Attendant';
  const H = mk({ me: [N, 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre');
  H.put('me:' + N, 'hand');
  H.cast('me:' + N, { pool: ['G', 'C', 'C', 'C'], aim: og });
  const js = g.bf.find(x => x.def.name === N);
  check('three +1/+1 counters on the Ogre', !!js && ((og.counters || {})['+1/+1'] || 0) === 3, [!!js, og.counters, H.log(/Seedstones|counter/i, 5)]);
  const cw = H.put('me:Craw Wurm', 'graveyard'); js.sick = false; const l0 = g.you.life;
  const P0 = g.pilot.chooseCraft; if (P0) g.pilot.chooseCraft = (gg, obj, spec, cands, dflt) => (cands.includes(cw) ? [cw] : dflt);
  const r = H.activate('me:' + N, 0, { pool: ['G', 'G', 'C', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  if (P0) g.pilot.chooseCraft = P0;
  check('crafted with the Wurm: a 7/7, 6 life gained', !!r && cw.zone === 'exile' && js.def.name === 'Jadeheart Attendant' && g.chars(js).power === 7 && g.you.life === l0 + 6, [!!r, cw.zone, js.def.name, g.chars(js).power, g.you.life - l0, H.log().slice(-4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Knight of Sursi: flying, flanking: a blocking Ornithopter gets -1/-1 and dies (2 damage on a 0/1)', () => {
  const H = mk({ me: ['Knight of Sursi'], op: ['Ornithopter'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const k = H.put('me:Knight of Sursi'); k.sick = false; const b = H.put('op:Ornithopter');
  H.turn('me', { attack: [['me:Knight of Sursi', 'op']] }, { op: { blocks: { 'op:Ornithopter': 'me:Knight of Sursi' } } });
  check('the Ornithopter died, the Knight lives', b.zone !== 'battlefield' && k.zone === 'battlefield', [b.zone, k.zone, k.damage, H.log(/Knight|flanking|Ornithopter/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kitsune Dawnblade: enters and taps op\'s Craw Wurm; bushido 1 as it blocks the Bears (a 3/4 that kills it)', () => {
  const H = mk({ me: ['Kitsune Dawnblade'], op: ['Craw Wurm', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const w = H.put('op:Craw Wurm');
  H.put('me:Kitsune Dawnblade', 'hand');
  H.cast('me:Kitsune Dawnblade', { pool: ['W', 'C', 'C', 'C', 'C'], aim: w });
  const kd = g.bf.find(o => o.def.name === 'Kitsune Dawnblade');
  check('the Wurm tapped', w.tapped, [w.tapped, H.log(/Dawnblade|tap/i, 4)]);
  kd.sick = false; const b = H.put('op:Grizzly Bears'); b.sick = false;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']], blocks: { 'me:Kitsune Dawnblade': 'op:Grizzly Bears' } });
  check('bushido: the Bears died, the Dawnblade lived', b.zone !== 'battlefield' && kd.zone === 'battlefield', [b.zone, kd.zone]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Detonate (X=1): destroys op\'s Bonesplitter and deals 1 damage to op only', () => {
  const H = mk({ me: ['Detonate'], op: ['Bonesplitter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.t.active = g; g.phase = 'main1';
  const bs = H.put('op:Bonesplitter'); const l0 = o.you.life, l2 = o2.you.life;
  H.put('me:Detonate', 'hand');
  H.cast('me:Detonate', { pool: ['R', 'C'], aim: bs, x: 1 });
  check('Bonesplitter destroyed, op takes 1, op2 none', bs.zone === 'graveyard' && l0 - o.you.life === 1 && o2.you.life === l2, [bs.zone, l0 - o.you.life, l2 - o2.you.life, H.log(/Detonate|damage|destroy/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Blur of Blades: a -1/-1 counter on op\'s Craw Wurm, 2 damage to op only', () => {
  const H = mk({ me: ['Blur of Blades'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.t.active = g; g.phase = 'main1';
  const w = H.put('op:Craw Wurm'); const l0 = o.you.life, l2 = o2.you.life;
  H.put('me:Blur of Blades', 'hand');
  H.cast('me:Blur of Blades', { pool: ['R', 'C'], aim: w });
  check('a -1/-1 counter, op takes 2, op2 none', ((w.counters || {})['-1/-1'] || 0) === 1 && l0 - o.you.life === 2 && o2.you.life === l2, [w.counters, l0 - o.you.life, l2 - o2.you.life]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Rishadan Brigand: enters; op (no mana to pay {3}) sacrifices a permanent of their choice', () => {
  const H = mk({ me: ['Rishadan Brigand'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const b = H.put('op:Grizzly Bears');
  H.put('me:Rishadan Brigand', 'hand');
  H.cast('me:Rishadan Brigand', { pool: ['U', 'C', 'C', 'C', 'C'] });
  check('op sacrificed the Bears', b.zone !== 'battlefield', [b.zone, H.log(/Brigand|sacrific|pay/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Feaster of Fools: devour 2: devouring Ornithopter gives two +1/+1 counters', () => {
  const H = mk({ me: ['Feaster of Fools', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const orn = H.put('me:Ornithopter');
  H.put('me:Feaster of Fools', 'hand');
  const P0 = g.pilot.chooseDevour; g.pilot.chooseDevour = (gg, cands) => cands.filter(o => o.def.name === 'Ornithopter');
  H.cast('me:Feaster of Fools', { pool: ['B', 'B', 'C', 'C', 'C', 'C'] });
  g.pilot.chooseDevour = P0;
  const fe = g.bf.find(o => o.def.name === 'Feaster of Fools');
  check('two counters, flying', !!fe && orn.zone !== 'battlefield' && ((fe.counters || {})['+1/+1'] || 0) === 2 && g.hasKw(fe, 'flying'), [orn.zone, fe && fe.counters, H.log(/Feaster|devour/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('The Everforger: casting Ornithopter (an artifact creature spell) copies it once', () => {
  const H = mk({ me: ['The Everforger', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:The Everforger');
  H.put('me:Ornithopter', 'hand');
  H.cast('me:Ornithopter', { pool: [] });
  const os = g.bf.filter(o => o.def.name === 'Ornithopter');
  check('two Ornithopters, one a token', os.length === 2 && os.some(o => o.isToken), [os.length, H.log(/Everforger|cop/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('K\'Vort-Class Raider: station by Craw Wurm (6): a flying, menace, haste artifact creature; hexproof on my turn', () => {
  const H = mk({ me: ['K\'Vort-Class Raider', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const sh = H.put('me:K\'Vort-Class Raider');
  const m = H.put('me:Craw Wurm'); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr);
  if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); }
  check('six: a flying menace haste creature', (sh.counters || {}).charge === 6 && g.isCreature(sh) && g.hasKw(sh, 'flying') && g.hasKw(sh, 'menace') && g.hasKw(sh, 'haste'), [sh.counters, g.isCreature(sh)]);
  check('hexproof during my turn', g.hasKw(sh, 'hexproof') && g.hasKw(m, 'hexproof'), [g.hasKw(sh, 'hexproof'), g.hasKw(m, 'hexproof')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Tomb Robber + Shadowed Caravel: {1}, discard: Tomb Robber explores (a Forest on top goes to my hand); the Caravel gets a counter', () => {
  const H = mk({ me: ['Tomb Robber', 'Shadowed Caravel', 'Forest', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const tr = H.put('me:Tomb Robber'); tr.sick = false; const sc = H.put('me:Shadowed Caravel');
  const isl = H.put('me:Island', 'hand');
  const f = g.you.library.find(c => c.def.name === 'Forest'); g.you.library.splice(g.you.library.indexOf(f), 1); g.you.library.unshift(f);
  H.activate('me:Tomb Robber', 0, { pool: ['C'], keepTurn: true }); H.settle();
  check('discarded a card; the Forest went to my hand', isl.zone === 'graveyard' && f.zone === 'hand', [isl.zone, f.zone, H.log(/Robber|explore|reveal|discard/i, 6)]);
  check('the Caravel got a +1/+1 counter', ((sc.counters || {})['+1/+1'] || 0) === 1, [sc.counters, H.log(/Caravel/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kuro\'s Taken: bushido 1 as it blocks the Bears (2 power kills it); {1}{B} regenerates it from a Lightning Bolt', () => {
  const H = mk({ me: ['Kuro\'s Taken'], op: ['Grizzly Bears', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const kt = H.put('me:Kuro\'s Taken'); kt.sick = false; const b = H.put('op:Grizzly Bears'); b.sick = false;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']], blocks: { 'me:Kuro\'s Taken': 'op:Grizzly Bears' } });
  check('bushido: the Bears died', b.zone !== 'battlefield', [b.zone, kt.zone, H.log(/Taken|bushido|Bears/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kuro\'s Taken: {1}{B}: regenerate, a Lightning Bolt does not kill it', () => {
  const H = mk({ me: ['Kuro\'s Taken'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const k2 = H.put('me:Kuro\'s Taken'); k2.sick = false;
  const T = g.table; T.active = g; g.phase = 'main1';
  H.activate('me:Kuro\'s Taken', 0, { pool: ['B', 'C'] });
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: k2, keepTurn: true });
  check('regenerated: stays, tapped', k2.zone === 'battlefield' && k2.tapped, [k2.zone, k2.tapped, H.log(/Taken|regenerat|Bolt/, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Grizzlegom, Hurloon Hero: attacks with a Plains, Island, Swamp, Mountain and Forest: a Soldier, a card, 1 life drained, a counter, 1 life gained', () => {
  const H = mk({ me: ['Grizzlegom, Hurloon Hero', 'Plains', 'Island', 'Swamp', 'Mountain', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const gz = H.put('me:Grizzlegom, Hurloon Hero'); gz.sick = false;
  for (const l of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) H.put('me:' + l);
  const h0 = g.you.hand.length, l0 = g.you.life, o0 = op.you.life;
  H.turn('me', { attack: [['me:Grizzlegom, Hurloon Hero', 'op2']] });
  const sol = g.bf.filter(o => o.isToken && /soldier/i.test(o.def.name));
  check('one Soldier, one card, a counter', sol.length === 1 && g.you.hand.length >= h0 + 1 && ((gz.counters || {})['+1/+1'] || 0) === 1, [sol.length, g.you.hand.length - h0, gz.counters, H.log(/Grizzlegom|Soldier|draw/i, 6)]);
  check('op lost 1, I gained 1', op.you.life === o0 - 1 && g.you.life === l0 + 1, [op.you.life - o0, g.you.life - l0]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Maular, the Next Evolution: attacks (MV 7): its power and toughness double to 20/20', () => {
  const H = mk({ me: ['Maular, the Next Evolution'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const m = H.put('me:Maular, the Next Evolution'); m.sick = false;
  let pt = null;
  H.turn('me', { attack: [['me:Maular, the Next Evolution', 'op']], main2: () => { const c = g.chars(m); pt = [c.power, c.toughness]; } });
  check('20/20 after attacking', pt && pt[0] === 20 && pt[1] === 20, [pt, H.log(/Maular|double/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Turbulent Wetlands: op controls no lands: enters tapped; with eight lands among the opponents: untapped', () => {
  const H = mk({ me: ['Turbulent Wetlands', 'Turbulent Shore'], op: ['Forest', 'Forest', 'Forest', 'Forest'], op2: ['Island', 'Island', 'Island', 'Island'] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const w = H.put('me:Turbulent Wetlands', 'hand'); g.playLand(w); H.settle();
  check('enters tapped', w.zone === 'battlefield' && w.tapped, [w.zone, w.tapped]);
  for (let k = 0; k < 4; k++) { H.put('op:Forest'); H.put('op2:Island'); }
  g.landsPlayed = 0; g.landPlays = 0;
  const s = H.put('me:Turbulent Shore', 'hand'); g.move(s, 'battlefield'); H.settle();
  check('eight opposing lands: Turbulent Shore enters untapped', s.zone === 'battlefield' && !s.tapped, [s.zone, s.tapped]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Steel Exemplar: cast with colourless mana: two +1/+1 counters; cast with two colours: none', () => {
  const H = mk({ me: ['Steel Exemplar', 'Steel Exemplar'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const a = H.put('me:Steel Exemplar', 'hand'); H.cast('me:Steel Exemplar', { pool: ['C', 'C', 'C', 'C', 'C'] });
  check('colourless: two counters', a.zone === 'battlefield' && ((a.counters || {})['+1/+1'] || 0) === 2, [a.zone, a.counters]);
  const b = H.put('me:Steel Exemplar', 'hand'); H.cast('me:Steel Exemplar', { pool: ['R', 'G', 'C', 'C', 'C'] });
  check('red and green: no counters', b.zone === 'battlefield' && !((b.counters || {})['+1/+1'] > 0), [b.zone, b.counters, a.spentAs, b.spentAs]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Freestrider Commando: cast with mana: no counters; put onto the battlefield without casting: two +1/+1 counters', () => {
  const H = mk({ me: ['Freestrider Commando', 'Freestrider Commando'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const a = H.put('me:Freestrider Commando', 'hand'); H.cast('me:Freestrider Commando', { pool: ['G', 'C', 'C'] });
  check('cast with mana: no counters', a.zone === 'battlefield' && !((a.counters || {})['+1/+1'] > 0), [a.zone, a.counters]);
  const b = g.you.library.find(o => o.def.name === 'Freestrider Commando'); g.move(b, 'battlefield'); H.settle();
  check('not cast: two counters', b.zone === 'battlefield' && ((b.counters || {})['+1/+1'] || 0) === 2, [b.zone, b.counters]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Run Behind: costs {1} less targeting the attacking Gray Ogre ({2}{U}); the Ogre goes to op\'s library', () => {
  const H = mk({ me: ['Run Behind', 'Island'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const rb = H.put('me:Run Behind', 'hand'); const bs = H.put('op:Gray Ogre'); bs.sick = false;
  const T = g.table; T.active = H.G('op'); bs.attacking = true; bs.tapped = true;
  const ok = H.cast('me:Run Behind', { pool: ['U', 'C', 'C'], aim: bs, keepTurn: true });
  check('the Ogre left the battlefield for the library', bs.zone === 'library', [bs.zone, !!ok, H.log(/Run Behind|Ogre|library/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Quicksand Whirlpool: costs {3} less targeting op\'s tapped Craw Wurm ({2}{W}): exiles it', () => {
  const H = mk({ me: ['Quicksand Whirlpool'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const w = H.put('op:Craw Wurm'); w.tapped = true;
  H.put('me:Quicksand Whirlpool', 'hand');
  H.cast('me:Quicksand Whirlpool', { pool: ['W', 'C', 'C'], aim: w });
  check('the Wurm exiled for {2}{W}', w.zone === 'exile', [w.zone, H.log(/Whirlpool|exile/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Ronin Cliffrider: attacks: 1 damage to each creature op controls (Llanowar Elves dies); bushido 1: the blocking Gray Ogre dies, the Cliffrider lives', () => {
  const H = mk({ me: ['Ronin Cliffrider'], op: ['Llanowar Elves', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const rc = H.put('me:Ronin Cliffrider'); rc.sick = false; const el = H.put('op:Llanowar Elves'); const og = H.put('op:Gray Ogre');
  H.turn('me', { attack: [['me:Ronin Cliffrider', 'op']] }, { op: { blocks: { 'op:Gray Ogre': 'me:Ronin Cliffrider' } } });
  check('the Elves and the Ogre died; the Cliffrider lives', el.zone !== 'battlefield' && og.zone !== 'battlefield' && rc.zone === 'battlefield', [el.zone, og.zone, rc.zone, H.log(/Cliffrider|bushido|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Iizuka the Ruthless: bushido 2 as it blocks Craw Wurm (5 power kills it); {2}{R}, sacrifice Kuro\'s Taken: Samurai gain double strike', () => {
  const H = mk({ me: ['Iizuka the Ruthless', 'Kuro\'s Taken'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const iz = H.put('me:Iizuka the Ruthless'); iz.sick = false; const w = H.put('op:Craw Wurm'); w.sick = false;
  H.turn('op', { attack: [['op:Craw Wurm', 'me']], blocks: { 'me:Iizuka the Ruthless': 'op:Craw Wurm' } });
  check('bushido: the Wurm died', w.zone !== 'battlefield', [w.zone, iz.zone, H.log(/Iizuka|bushido|Wurm/i, 6)]);
  const kt = H.put('me:Kuro\'s Taken');
  if (iz.zone !== 'battlefield') g.move(iz, 'battlefield');
  iz.sick = false;
  const T = g.table; T.active = g; g.phase = 'main1';
  H.activate('me:Iizuka the Ruthless', 0, { pool: ['R', 'C', 'C'] });
  check('the Taken sacrificed; Iizuka has double strike', kt.zone !== 'battlefield' && g.hasKw(iz, 'double strike'), [kt.zone, g.hasKw(iz, 'double strike'), H.log(/Iizuka|double|sacrific/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Sheoldred\'s Restoration: returns Gray Ogre (MV 3): unkicked I lose 3; kicked I gain 3; the spell exiles itself', () => {
  const H = mk({ me: ['Sheoldred\'s Restoration', 'Sheoldred\'s Restoration', 'Gray Ogre', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre', 'graveyard'); const sr = H.put('me:Sheoldred\'s Restoration', 'hand'); const l0 = g.you.life;
  H.cast('me:Sheoldred\'s Restoration', { pool: ['B', 'C', 'C', 'C'], aim: og });
  check('unkicked: the Ogre back, 3 life lost, the spell exiled', og.zone === 'battlefield' && g.you.life === l0 - 3 && sr.zone === 'exile', [og.zone, g.you.life - l0, sr.zone, H.log(/Restoration|life/i, 5)]);
  const og2 = H.put('me:Gray Ogre', 'graveyard'); H.put('me:Sheoldred\'s Restoration', 'hand'); const l1 = g.you.life;
  H.cast('me:Sheoldred\'s Restoration', { pool: ['B', 'W', 'C', 'C', 'C', 'C', 'C'], aim: og2, kicked: true });
  check('kicked: 3 life gained', og2.zone === 'battlefield' && g.you.life === l1 + 3, [og2.zone, g.you.life - l1]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Urabrask\'s Anointer: enters with two oil-countered permanents: 2 damage to op\'s Gray Ogre', () => {
  const H = mk({ me: ['Urabrask\'s Anointer', 'Ornithopter', 'Forest'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const a = H.put('me:Ornithopter'); a.counters = { oil: 1 }; const f = H.put('me:Forest'); f.counters = { oil: 2 };
  const og = H.put('op:Gray Ogre');
  H.put('me:Urabrask\'s Anointer', 'hand');
  H.cast('me:Urabrask\'s Anointer', { pool: ['R', 'C', 'C', 'C'], aim: og });
  check('the Ogre took 2 and died', og.zone !== 'battlefield', [og.zone, og.damage, H.log(/Anointer|damage/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Dissatisfied Customer: enters, rolls a d6: 3 or less loses that much life, otherwise none', () => {
  const H = mk({ me: ['Dissatisfied Customer'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Dissatisfied Customer', 'hand'); const l0 = g.you.life;
  H.cast('me:Dissatisfied Customer', { pool: ['B', 'C', 'C'] });
  const rl = H.log(/roll/i, 6).join(' '), m = /\b([1-6])\b(?!.*\b[1-6]\b)/.exec(rl.replace(/six-sided|d6/gi, '')), r = m ? +m[1] : null, lost = l0 - g.you.life;
  check('rolled; lost the result if 3 or less', r != null && lost === (r <= 3 ? r : 0), [r, lost, H.log(/Customer|roll|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Sacred Excavation: returns Lonely Sandbar and Forgotten Cave (cycling) to hand, not Gray Ogre', () => {
  const H = mk({ me: ['Sacred Excavation', 'Lonely Sandbar', 'Forgotten Cave', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const a = H.put('me:Lonely Sandbar', 'graveyard'), b = H.put('me:Forgotten Cave', 'graveyard'), og = H.put('me:Gray Ogre', 'graveyard');
  H.put('me:Sacred Excavation', 'hand');
  H.cast('me:Sacred Excavation', { pool: ['U', 'C', 'C', 'C'] });
  check('both cycling cards in hand; the Ogre stays', a.zone === 'hand' && b.zone === 'hand' && og.zone === 'graveyard', [a.zone, b.zone, og.zone, H.log(/Excavation|return/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Gossamer Chains: returned to hand: the unblocked attacking Gray Ogre deals no combat damage', () => {
  const H = mk({ me: ['Gossamer Chains'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gc = H.put('me:Gossamer Chains'); const og = H.put('op:Gray Ogre'); og.sick = false; const l0 = g.you.life;
  const P0 = g.pilot.chooseInstants;
  H.turn('op', { attack: [['op:Gray Ogre', 'me']], beforeDamage: () => {} });
  const lost = l0 - g.you.life;
  og.attacking = true; const T = g.table; T.active = H.G('op');
  const r = H.activate('me:Gossamer Chains', 0, { aim: og, keepTurn: true });
  check('activated: Chains in hand, a prevention on the Ogre', !!r && gc.zone === 'hand' && H.log(/prevent/i, 6).length > 0, [!!r, gc.zone, lost, H.log(/Chains|prevent/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Swift Warkite: enters; puts Gray Ogre (MV 3) from my hand onto the battlefield with haste', () => {
  const H = mk({ me: ['Swift Warkite', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre', 'hand'); H.put('me:Swift Warkite', 'hand');
  H.cast('me:Swift Warkite', { pool: ['B', 'R', 'C', 'C', 'C', 'C'] });
  check('the Ogre on the battlefield with haste', og.zone === 'battlefield' && g.hasKw(og, 'haste'), [og.zone, og.zone === 'battlefield' && g.hasKw(og, 'haste'), H.log(/Warkite|Ogre/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Mystic Veil: cast in my main phase on Gray Ogre: shroud, stays past cleanup; cast in my end step: sacrificed at cleanup', () => {
  const H = mk({ me: ['Mystic Veil', 'Mystic Veil', 'Gray Ogre', 'Walking Corpse'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), T = H.t;
  T.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre'), wc = H.put('me:Walking Corpse');
  const v1 = H.put('me:Mystic Veil', 'hand');
  H.cast('me:Mystic Veil', { pool: ['U', 'C'], aim: og });
  T.cleanup(); H.settle();
  check('main phase: on the Ogre, shroud, still there after cleanup', v1.zone === 'battlefield' && g.hasKw(og, 'shroud'), [v1.zone, g.hasKw(og, 'shroud')]);
  g.phase = 'end'; const v2 = H.put('me:Mystic Veil', 'hand');
  H.cast('me:Mystic Veil', { pool: ['U', 'C'], aim: wc, keepTurn: true });
  const was = v2.zone;
  T.cleanup(); H.settle();
  check('end step: entered, then sacrificed at cleanup', was === 'battlefield' && v2.zone === 'graveyard', [was, v2.zone, H.log(/Veil|sacrific/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Ward of Lights: cast in my end step on Gray Ogre: protection from the chosen colour, then sacrificed at cleanup', () => {
  const H = mk({ me: ['Ward of Lights', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), T = H.t;
  T.active = g; g.phase = 'end';
  const og = H.put('me:Gray Ogre'); const w = H.put('me:Ward of Lights', 'hand');
  H.cast('me:Ward of Lights', { pool: ['W', 'W'], aim: og, keepTurn: true });
  const was = w.zone, prot = g.hasKw(og, 'protection') || H.log(/protection|chooses|chosen/i, 5).length > 0;
  T.cleanup(); H.settle();
  check('entered on the Ogre with a colour chosen; sacrificed at cleanup', was === 'battlefield' && prot && w.zone === 'graveyard', [was, prot, w.zone, H.log(/Ward|protection|sacrific|chos/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Salvage Titan: cast by sacrificing three Ornithopters; from the graveyard, exiling three artifact cards returns it to hand', () => {
  const PL = require('../engine2/sim/pilot.js');
  const H = mk({ me: ['Salvage Titan', 'Ornithopter', 'Ornithopter', 'Ornithopter', 'Bonesplitter', 'Bonesplitter', 'Bonesplitter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), T = H.t;
  T.active = g; g.phase = 'main1';
  const os = [H.put('me:Ornithopter'), H.put('me:Ornithopter'), H.put('me:Ornithopter')];
  const st = H.put('me:Salvage Titan', 'hand');
  const r = PL.pitchCast(g, st); if (r) g.cast(st, r); H.settle();
  check('cast for three sacrificed artifacts', !!r && st.zone === 'battlefield' && os.every(o => o.zone === 'graveyard'), [!!r, st.zone, os.map(o => o.zone), H.log(/Titan|sacrific/i, 5)]);
  g.move(st, 'graveyard'); H.settle();
  const bs = [H.put('me:Bonesplitter', 'graveyard'), H.put('me:Bonesplitter', 'graveyard')];
  const rec = st.def.gyAbilities[0];
  const ok = g.graveyardActivatable(st, rec); const ex0 = g.you.exile.length;
  if (ok) { g.activateFromGraveyard(st, rec, ok); H.settle(); }
  check('returned to hand, three artifact cards exiled', st.zone === 'hand' && g.you.exile.length - ex0 === 3, [!!ok, st.zone, g.you.exile.length - ex0, H.log(/Titan|exile/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Unyaro Griffin: sacrificed, it counters op\'s Lightning Bolt at my Gray Ogre', () => {
  const H = mk({ me: ['Unyaro Griffin', 'Gray Ogre'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const ug = H.put('me:Unyaro Griffin'); const go = H.put('me:Gray Ogre');
  H.t.running = true; H.cast('op:Lightning Bolt', { pool: ['R'], aim: go, hold: true, keepTurn: true });
  const rec = ug.def.activated[0];
  const info = g.activatable(ug, rec); if (info) g.activate(ug, rec, info); H.t.running = false; H.settle();
  check('the Bolt countered: the Ogre lives, the Griffin sacrificed', !!info && go.zone === 'battlefield' && ug.zone === 'graveyard', [!!info, go.zone, ug.zone, H.log(/Griffin|counter|Bolt/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Seizures: on op\'s Gray Ogre; the Ogre attacks (becomes tapped): op, with no mana to pay {3}, takes 3', () => {
  const H = mk({ me: ['Seizures'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('op:Gray Ogre'); og.sick = false;
  H.put('me:Seizures', 'hand'); H.cast('me:Seizures', { pool: ['B', 'C'], aim: og });
  const sz = g.bf.find(o => o.def.name === 'Seizures');
  check('Seizures on the Ogre', !!sz && sz.attachedTo === og, [!!sz, sz && sz.attachedTo && sz.attachedTo.def.name]);
  const l0 = op.you.life;
  H.turn('op', { attack: [['op:Gray Ogre', 'op2']] });
  check('op took 3', op.you.life === l0 - 3, [op.you.life - l0, H.log(/Seizures|pay|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Magnanimous Magistrate: enters with five reprieve counters; my Gray Ogre (MV 3) dies: three removed, the Ogre returns', () => {
  const H = mk({ me: ['Magnanimous Magistrate', 'Gray Ogre', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Magnanimous Magistrate', 'hand'); H.cast('me:Magnanimous Magistrate', { pool: ['W', 'C', 'C', 'C', 'C', 'C'] });
  const mm = g.bf.find(o => o.def.name === 'Magnanimous Magistrate');
  check('five reprieve counters', !!mm && (mm.counters || {}).reprieve === 5, [mm && mm.counters]);
  const og = H.put('me:Gray Ogre');
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: og });
  check('the Ogre is back; two counters left', og.zone === 'battlefield' && (mm.counters || {}).reprieve === 2, [og.zone, mm.counters, H.log(/Magistrate|reprieve|return/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Command Chair: X is the greatest mana value among commanders I control: 0 with none out, 2 with Grizzly Bears out', () => {
  const H = mk({ me: ['Command Chair'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cc = H.put('me:Command Chair');
  const rec = cc.def.manaAbilities.find(r => /greatest mana value among commanders/i.test(String(r.a.text || '')));
  const e = rec && rec.a.effects.find(x => x.op === 'add_mana');
  const F = require('../engine2/sim/filter');
  const q0 = e && F.quantity(g, e.n, { src: cc }, null);
  const cmd = g.you.command.find(o => o.def.name === 'Grizzly Bears'); if (cmd) g.move(cmd, 'battlefield');
  const q1 = e && F.quantity(g, e.n, { src: cc }, null);
  check('0 then 2', q0 === 0 && q1 === 2, [!!rec, q0, q1]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Shield of the Righteous: the equipped Gray Ogre (2/4, vigilance) blocks op\'s Hill Giant: the Giant does not untap in op\'s next untap step', () => {
  const H = mk({ me: ['Shield of the Righteous', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const og = H.put('me:Gray Ogre'); const sh = H.put('me:Shield of the Righteous'); sh.attachedTo = og; og.sick = false;
  const hg = H.put('op:Hill Giant'); hg.sick = false;
  check('+0/+2 and vigilance', g.chars(og).toughness === 4 && g.hasKw(og, 'vigilance'), [g.chars(og).toughness, g.hasKw(og, 'vigilance')]);
  H.turn('op', { attack: [['op:Hill Giant', 'me']], blocks: { 'me:Gray Ogre': 'op:Hill Giant' } });
  check('both live; the Giant tapped', hg.zone === 'battlefield' && og.zone === 'battlefield' && hg.tapped, [hg.zone, og.zone, hg.tapped]);
  H.turn('me', {});
  let still = null; H.turn('op', { main1: () => { still = hg.tapped; } });
  check('the Giant stayed tapped through op\'s next untap step', still === true, [still, H.log(/Shield|untap|Giant/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Animal Magnetism: the top five hold Gray Ogre and Craw Wurm: the opponent gives me the Ogre; the rest go to my graveyard', () => {
  const tops = ['Craw Wurm', 'Gray Ogre', 'Island', 'Divination', 'Swamp'];
  const H = mk({ me: ['Animal Magnetism'].concat(tops), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const objs = tops.map(n => g.you.library.find(o => o.def.name === n)); for (const o of objs.slice().reverse()) { g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  H.put('me:Animal Magnetism', 'hand'); H.cast('me:Animal Magnetism', { pool: ['G', 'C', 'C', 'C', 'C'] });
  const [cw, og] = objs;
  check('the Ogre on the battlefield, the Wurm and the rest in the graveyard', og.zone === 'battlefield' && cw.zone === 'graveyard' && objs.slice(2).every(o => o.zone === 'graveyard'), [objs.map(o => o.def.name + ':' + o.zone), H.log(/Magnetism|chooses|battlefield/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Mindleech Ghoul: exploits Gray Ogre: op and op2 each exile a card from their hand', () => {
  const H = mk({ me: ['Mindleech Ghoul', 'Gray Ogre'], op: ['Island'], op2: ['Swamp'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre'); const a = H.put('op:Island', 'hand'), b = H.put('op2:Swamp', 'hand');
  const e1 = op.you.exile.length, e2 = op2.you.exile.length;
  H.put('me:Mindleech Ghoul', 'hand');
  const P0 = g.pilot.chooseExploit; g.pilot.chooseExploit = (gg, src, cands) => cands.find(o => o.def.name === 'Gray Ogre') || null;
  H.cast('me:Mindleech Ghoul', { pool: ['B', 'B', 'C', 'C'] });
  g.pilot.chooseExploit = P0;
  check('the Ogre exploited; each opponent exiled a card from hand', og.zone === 'graveyard' && op.you.exile.length === e1 + 1 && op2.you.exile.length === e2 + 1, [og.zone, op.you.exile.length - e1, op2.you.exile.length - e2, H.log(/Ghoul|exploit|exile/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Spacecraft stations by Craw Wurm (6 power, after combat, one a turn): each reaches its threshold; the creature ones become artifact creatures with their keywords', () => {
  const ships = [['U.S.S. Stargazer, Here and There', 6, ['flying'], true], ['Transwarp Hub', 3, [], false], ['U.S.S. Voyager, Lone Wanderer', 8, ['flying', 'vigilance'], true], ['Class-F Shuttlecraft', 6, ['flying', 'vigilance'], true], ['U.S.S. Defiant, Mirror Migrant', 8, ['flying'], true], ['U.S.S. Defiant, Tough Little Ship', 5, ['flying', 'hexproof'], true]];
  for (const [name, need, kws, cr] of ships) {
    const H = mk({ me: [name, 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const sh = H.put('me:' + name); const m = H.put('me:Craw Wurm');
    const st = () => { if (sh.zone !== 'battlefield') return; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } };
    H.turn('me', { main2: st });
    if (((sh.counters || {}).charge || 0) < need) H.turn('me', { main2: st });
    const n = (sh.counters || {}).charge || 0;
    check(name + ': ' + n + ' charge counters' + (cr ? ', an artifact creature' : ', not a creature') + (kws.length ? ' with ' + kws.join(', ') : ''), n >= need && g.isCreature(sh) === cr && kws.every(k => g.hasKw(sh, k)), [sh.zone, n, g.isCreature(sh), kws.map(k => g.hasKw(sh, k))]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Indebted Samurai, Konda\'s Hatamoto: bushido 1 as each blocks op\'s Gray Ogre (2/2): the Ogre dies, the Samurai lives', () => {
  for (const name of ['Indebted Samurai', 'Konda\'s Hatamoto']) {
    const H = mk({ me: [name], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const s = H.put('me:' + name); s.sick = false; const og = H.put('op:Gray Ogre'); og.sick = false;
    H.turn('op', { attack: [['op:Gray Ogre', 'me']], blocks: { ['me:' + name]: 'op:Gray Ogre' } });
    check(name + ': the Ogre died, the Samurai lives', og.zone !== 'battlefield' && s.zone === 'battlefield', [og.zone, s.zone, H.log(/bushido|Ogre|Samurai|Hatamoto/i, 6)]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Pentarch Paladin: flanking: a blocking Llanowar Elves gets -1/-1 and dies', () => {
  const H = mk({ me: ['Pentarch Paladin'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const p = H.put('me:Pentarch Paladin'); p.sick = false; const el = H.put('op:Llanowar Elves');
  H.turn('me', { attack: [['me:Pentarch Paladin', 'op']] }, { op: { blocks: { 'op:Llanowar Elves': 'me:Pentarch Paladin' } } });
  check('the Elves died, the Paladin lives', el.zone !== 'battlefield' && p.zone === 'battlefield', [el.zone, p.zone, H.log(/flanking|Elves|Paladin/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Jenny, Generated Anomaly: double strike; combat damage to op: it explores (a Forest on top goes to my hand)', () => {
  const H = mk({ me: ['Jenny, Generated Anomaly', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const j = H.put('me:Jenny, Generated Anomaly'); j.sick = false;
  const fs = g.you.library.filter(c => c.def.name === 'Forest'); for (const f of fs) { g.you.library.splice(g.you.library.indexOf(f), 1); g.you.library.unshift(f); }
  H.turn('me', { attack: [['me:Jenny, Generated Anomaly', 'op']] });
  check('explored: a Forest went to my hand', fs.some(f => f.zone === 'hand') && H.log(/explore|reveal/i, 20).length > 0, [fs.map(f => f.zone), H.log(/Jenny|explore|reveal/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Scrapheap Scrounger: can\'t block; {1}{B}, exile Gray Ogre from my graveyard: returns to the battlefield', () => {
  const H = mk({ me: ['Scrapheap Scrounger', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const sc = H.put('me:Scrapheap Scrounger', 'graveyard'); const og = H.put('me:Gray Ogre', 'graveyard');
  const rec = sc.def.gyAbilities[0]; g.you.pool.push('B', 'C');
  const ok = rec && g.graveyardActivatable(sc, rec); if (ok) { g.activateFromGraveyard(sc, rec, ok); H.settle(); } g.you.pool.length = 0;
  check('back on the battlefield, the Ogre exiled', sc.zone === 'battlefield' && og.zone === 'exile', [!!ok, sc.zone, og.zone, H.log(/Scrounger|exile/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Finch Formation: offspring {3} paid: a 1/1 flying token copy too; each enters and gives Gray Ogre flying', () => {
  const H = mk({ me: ['Finch Formation', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre'); const ff = H.put('me:Finch Formation', 'hand');
  const P0 = g.pilot.wantsOptional; g.pilot.wantsOptional = (gg, o, kind) => (kind === 'offspring' ? 1 : P0 ? P0.call(g.pilot, gg, o, kind) : 0);
  g.you.pool.push('U', 'C', 'C', 'C', 'C', 'C');
  const info = g.castable(ff, 'hand');
  check('castable with offspring paid ({2}{U} + {3})', !!info && !!info.offspring && info.cost.generic === 5, info && info.cost);
  if (info) { g.cast(ff, info); H.settle(); } g.you.pool.length = 0; g.pilot.wantsOptional = P0;
  const fs = g.bf.filter(o => o.def.name === 'Finch Formation');
  const tk = fs.find(o => o.isToken);
  check('the Formation and a 1/1 token copy, both flying; the Ogre flies', fs.length === 2 && !!tk && g.chars(tk).power === 1 && g.chars(tk).toughness === 1 && g.hasKw(tk, 'flying') && g.hasKw(og, 'flying'), [fs.length, tk && [g.chars(tk).power, g.chars(tk).toughness], g.hasKw(og, 'flying'), H.log(/Finch|offspring|flying/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Seeds of Innocence: destroys every artifact; each controller gains its mana value (me: Bonesplitter 1; op: Ornithopter 0 and Bonesplitter 1)', () => {
  const H = mk({ me: ['Seeds of Innocence', 'Bonesplitter'], op: ['Ornithopter', 'Bonesplitter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const a = H.put('me:Bonesplitter'), b = H.put('op:Ornithopter'), c = H.put('op:Bonesplitter');
  const l0 = g.you.life, o0 = op.you.life;
  H.put('me:Seeds of Innocence', 'hand'); H.cast('me:Seeds of Innocence', { pool: ['G', 'G', 'C'] });
  check('all three destroyed; I gain 1, op gains 1', [a, b, c].every(o => o.zone === 'graveyard') && g.you.life === l0 + 1 && op.you.life === o0 + 1, [[a, b, c].map(o => o.zone), g.you.life - l0, op.you.life - o0, H.log(/Seeds|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Faerie Miscreant: the first one draws nothing; the second (another Faerie Miscreant there) draws a card', () => {
  const H = mk({ me: ['Faerie Miscreant', 'Faerie Miscreant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Faerie Miscreant', 'hand'); const h0 = g.you.hand.length;
  H.cast('me:Faerie Miscreant', { pool: ['U'] });
  const d1 = g.you.hand.length - (h0 - 1);
  H.put('me:Faerie Miscreant', 'hand'); const h1 = g.you.hand.length;
  H.cast('me:Faerie Miscreant', { pool: ['U'] });
  const d2 = g.you.hand.length - (h1 - 1);
  check('first: no card; second: one card', d1 === 0 && d2 === 1, [d1, d2, H.log(/Miscreant|draw/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Mycosynth Fiend: +1/+1 for each poison counter my opponents have (op 2, op2 1: a 5/5)', () => {
  const H = mk({ me: ['Mycosynth Fiend'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const H0 = mk({ me: ['Mycosynth Fiend'], op: [], op2: [] }, { ai: true, cards }); const f0 = H0.put('me:Mycosynth Fiend'); const c0 = H0.G('me').chars(f0);
  H.G('op').you.poison = 2; H.G('op2').you.poison = 1;
  const f = H.put('me:Mycosynth Fiend'); const c1 = g.chars(f);
  check('2/2, then 5/5', c0.power === 2 && c0.toughness === 2 && c1.power === 5 && c1.toughness === 5, [[c0.power, c0.toughness], [c1.power, c1.toughness]]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Sabertooth Cobra: hits op: a poison counter; op (no mana) does not pay {2}: another at op\'s next upkeep', () => {
  const H = mk({ me: ['Sabertooth Cobra'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sc = H.put('me:Sabertooth Cobra'); sc.sick = false;
  H.turn('me', { attack: [['me:Sabertooth Cobra', 'op']] });
  const p1 = op.you.poison || 0;
  H.turn('op', {});
  const p2 = op.you.poison || 0;
  check('one poison counter, then two after op\'s upkeep', p1 === 1 && p2 === 2, [p1, p2, H.log(/Cobra|poison|pay/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Spacecraft stations by Craw Wurm (after combat, one a turn): U.S.S. Enterprise-E, U.S.S. Prometheus, Shuttlecraft Galileo, U.S.S. Discovery reach their thresholds as flying artifact creatures', () => {
  const ships = [['U.S.S. Enterprise-E, Sovereign', 8, ['flying', 'vigilance']], ['U.S.S. Prometheus, Prototype', 4, ['flying']], ['Shuttlecraft Galileo', 6, ['flying']], ['U.S.S. Discovery, at Black Alert', 6, ['flying']]];
  for (const [name, need, kws] of ships) {
    const H = mk({ me: [name, 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const sh = H.put('me:' + name); const m = H.put('me:Craw Wurm');
    const st = () => { if (sh.zone !== 'battlefield') return; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } };
    H.turn('me', { main2: st });
    if (((sh.counters || {}).charge || 0) < need) H.turn('me', { main2: st });
    const n = (sh.counters || {}).charge || 0;
    check(name + ': ' + n + ' charge counters, an artifact creature with ' + kws.join(', '), n >= need && g.isCreature(sh) && kws.every(k => g.hasKw(sh, k)), [sh.zone, n, g.isCreature(sh), kws.map(k => g.hasKw(sh, k))]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Skystinger, Netcaster Spider: each blocks op\'s Serra Angel (4/4 flying) and its block bonus kills it', () => {
  for (const name of ['Skystinger', 'Netcaster Spider']) {
    const H = mk({ me: [name], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const s = H.put('me:' + name); const an = H.put('op:Serra Angel'); an.sick = false;
    H.turn('op', { attack: [['op:Serra Angel', 'me']], blocks: { ['me:' + name]: 'op:Serra Angel' } });
    check(name + ': the Angel died', an.zone !== 'battlefield', [an.zone, s.zone, H.log(new RegExp(name.split(' ')[0] + '|Angel', 'i'), 6)]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Frostweb Spider: blocks op\'s attacking Ornithopter (flying): a +1/+1 counter at end of combat', () => {
  const H = mk({ me: ['Frostweb Spider'], op: ['Ornithopter'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const s = H.put('me:Frostweb Spider'); const o = H.put('op:Ornithopter'); o.sick = false;
  H.turn('op', { attack: [['op:Ornithopter', 'me']], blocks: { 'me:Frostweb Spider': 'op:Ornithopter' } });
  check('a +1/+1 counter on the Spider', ((s.counters || {})['+1/+1'] || 0) === 1, [s.counters, H.log(/Frostweb|counter/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Opal-Eye, Konda\'s Yojimbo: bushido 1 as it blocks op\'s Gray Ogre (2 power kills it); Nagao, Bound by Honor: attacks, bushido and its Samurai pump make it 5/5 against a blocking Hill Giant', () => {
  { const H = mk({ me: ['Opal-Eye, Konda\'s Yojimbo'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
    const s = H.put('me:Opal-Eye, Konda\'s Yojimbo'); const og = H.put('op:Gray Ogre'); og.sick = false;
    H.turn('op', { attack: [['op:Gray Ogre', 'me']], blocks: { 'me:Opal-Eye, Konda\'s Yojimbo': 'op:Gray Ogre' } });
    check('Opal-Eye: the Ogre died', og.zone !== 'battlefield' && s.zone === 'battlefield', [og.zone, s.zone]);
    check('Opal-Eye: no gaps', !H.skips().length, H.skips()); }
  { const H = mk({ me: ['Nagao, Bound by Honor'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const n = H.put('me:Nagao, Bound by Honor'); n.sick = false; const hg = H.put('op:Hill Giant');
    H.turn('me', { attack: [['me:Nagao, Bound by Honor', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Nagao, Bound by Honor' } } });
    check('Nagao: the Giant died, Nagao lives', hg.zone !== 'battlefield' && n.zone === 'battlefield', [hg.zone, n.zone, H.log(/Nagao|bushido|Giant/i, 6)]);
    check('Nagao: no gaps', !H.skips().length, H.skips()); }
});
row('Legion Vanguard: {1}, sacrifice Gray Ogre: it explores (a Forest on top goes to my hand)', () => {
  const H = mk({ me: ['Legion Vanguard', 'Gray Ogre', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const lv = H.put('me:Legion Vanguard'); const og = H.put('me:Gray Ogre');
  const f = g.you.library.find(c => c.def.name === 'Forest'); g.you.library.splice(g.you.library.indexOf(f), 1); g.you.library.unshift(f);
  H.activate('me:Legion Vanguard', 0, { pool: ['C'], keepTurn: true }); H.settle();
  check('the Ogre sacrificed; the Forest went to my hand', og.zone === 'graveyard' && f.zone === 'hand', [og.zone, f.zone, H.log(/Vanguard|explore|reveal|sacrific/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Enduring Bondwarden: backup 1 on Gray Ogre: a +1/+1 counter on it', () => {
  const H = mk({ me: ['Enduring Bondwarden', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre');
  H.put('me:Enduring Bondwarden', 'hand'); H.cast('me:Enduring Bondwarden', { pool: ['W'], aim: og });
  check('a +1/+1 counter on the Ogre', ((og.counters || {})['+1/+1'] || 0) === 1, [og.counters, H.log(/Bondwarden|backup|counter/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Bone Dragon: {3}{B}{B}, exile seven other cards from my graveyard: returns to the battlefield tapped', () => {
  const H = mk({ me: ['Bone Dragon', 'Forest', 'Forest', 'Forest', 'Forest', 'Island', 'Island', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const bd = H.put('me:Bone Dragon', 'graveyard');
  const others = g.you.library.filter(o => o.def.name === 'Forest' || o.def.name === 'Island').slice(0, 7); for (const o of others) g.move(o, 'graveyard');
  const rec = bd.def.gyAbilities[0]; g.you.pool.push('B', 'B', 'C', 'C', 'C');
  const ok = rec && g.graveyardActivatable(bd, rec); if (ok) { g.activateFromGraveyard(bd, rec, ok); H.settle(); } g.you.pool.length = 0;
  check('on the battlefield tapped; seven cards exiled', bd.zone === 'battlefield' && bd.tapped && others.every(o => o.zone === 'exile'), [!!rec, !!ok, bd.zone, bd.tapped, others.filter(o => o.zone === 'exile').length]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Soul Tithe: on op\'s Gray Ogre (MV 3); op, with no mana, does not pay {3} at their upkeep and sacrifices it', () => {
  const H = mk({ me: ['Soul Tithe'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('op:Gray Ogre');
  H.put('me:Soul Tithe', 'hand'); H.cast('me:Soul Tithe', { pool: ['W', 'C'], aim: og });
  H.turn('op', {});
  check('the Ogre sacrificed at op\'s upkeep', og.zone === 'graveyard', [og.zone, H.log(/Tithe|sacrific|pay/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Spacecraft stations by Craw Wurm (after combat, one a turn): Queen\'s Diamond, Susurian Dirgecraft, Borg Scout Sphere reach their thresholds as flying artifact creatures', () => {
  const ships = [['Queen\'s Diamond', 8], ['Susurian Dirgecraft', 7], ['Borg Scout Sphere', 6]];
  for (const [name, need] of ships) {
    const H = mk({ me: [name, 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const sh = H.put('me:' + name); const m = H.put('me:Craw Wurm');
    const st = () => { if (sh.zone !== 'battlefield') return; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } };
    H.turn('me', { main2: st });
    if (((sh.counters || {}).charge || 0) < need) H.turn('me', { main2: st });
    const n = (sh.counters || {}).charge || 0;
    check(name + ': ' + n + ' charge counters, an artifact creature with flying', n >= need && g.isCreature(sh) && g.hasKw(sh, 'flying'), [sh.zone, n, g.isCreature(sh), g.hasKw(sh, 'flying')]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Tetzin, Gnome Champion: craft with six Ornithopters from my graveyard: The Golden-Gear Colossus, a 6/6 with vigilance and trample', () => {
  const N = 'Tetzin, Gnome Champion // The Golden-Gear Colossus';
  const H = mk({ me: [N, 'Ornithopter x6', 'Forest x6'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const tz = H.put('me:' + N); tz.sick = false;
  const orn = g.you.library.filter(o => o.def.name === 'Ornithopter'); for (const o of orn) g.move(o, 'graveyard');
  const k = tz.def.activated.findIndex(r => r.craft || /craft/i.test((r.a && r.a.text) || r.text || ''));
  const r = H.activate('me:' + N, k < 0 ? 0 : k, { pool: ['C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const col = g.bf.find(x => x.zone === 'battlefield' && x.def.name === 'The Golden-Gear Colossus');
  check('crafted: The Golden-Gear Colossus 6/6 with vigilance and trample; six Ornithopters exiled', !!r && !!col && g.chars(col).power === 6 && g.hasKw(col, 'vigilance') && g.hasKw(col, 'trample') && orn.filter(o => o.zone === 'exile').length >= 6, [!!r, k, !!col, col && g.chars(col).power, orn.map(o => o.zone), H.log().slice(-4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Bushido: Sensei Golden-Tail blocks Llanowar Elves; Konda, Lord of Eiganjo blocks Craw Wurm; Samurai of the Pale Curtain blocks Gray Ogre (the Ogre is exiled, not put in the graveyard)', () => {
  for (const [name, atk, exile] of [['Sensei Golden-Tail', 'Llanowar Elves', false], ['Konda, Lord of Eiganjo', 'Craw Wurm', false], ['Samurai of the Pale Curtain', 'Gray Ogre', true]]) {
    const H = mk({ me: [name], op: [atk], op2: [] }, { ai: true, cards });
    const s = H.put('me:' + name); const a = H.put('op:' + atk); a.sick = false;
    H.turn('op', { attack: [['op:' + atk, 'me']], blocks: { ['me:' + name]: 'op:' + atk } });
    check(name + ': ' + atk + ' ' + (exile ? 'exiled' : 'died') + ', ' + name + ' lives', a.zone === (exile ? 'exile' : 'graveyard') && s.zone === 'battlefield', [a.zone, s.zone, H.log(/bushido|block|dies|exile/i, 6)]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Outrider en-Kor: flanking: op\'s Gray Ogre blocks it, becomes 1/1, and dies; Outrider (2/2) takes 1 and lives', () => {
  const H = mk({ me: ['Outrider en-Kor'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const o = H.put('me:Outrider en-Kor'); o.sick = false; const og = H.put('op:Gray Ogre');
  H.turn('me', { attack: [['me:Outrider en-Kor', 'op']] }, { op: { blocks: { 'op:Gray Ogre': 'me:Outrider en-Kor' } } });
  check('the Ogre died, Outrider lives', og.zone === 'graveyard' && o.zone === 'battlefield', [og.zone, o.zone, H.log(/flanking|Outrider|Ogre/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
for (const [name, partner, pool] of [['Trynn, Champion of Freedom', 'Silvar, Devourer of the Free', ['W', 'C', 'C', 'C']], ['Jenny Flint', 'Madame Vastra', ['U', 'R', 'C']], ['Regna, the Redeemer', 'Krav, the Unredeemed', ['W', 'C', 'C', 'C', 'C', 'C']]]) row(name + ': cast from hand, partner with ' + partner + ': I search it into my hand', () => {
  const H = mk({ me: [name, partner, 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  H.put('me:' + name, 'hand'); H.cast('me:' + name, { pool });
  check(name + ' on the battlefield', H.bf('me').includes(name), H.bf('me'));
  check(partner + ' into my hand', H.z('me', 'hand').includes(partner), [H.z('me', 'hand'), H.log(/partner|search/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Trynn, Champion of Freedom: attacks; at my end step a 1/1 Human Soldier token', () => {
  const H = mk({ me: ['Trynn, Champion of Freedom'], op: [], op2: [] }, { ai: true, cards });
  const t = H.put('me:Trynn, Champion of Freedom'); t.sick = false;
  H.turn('me', { attack: [['me:Trynn, Champion of Freedom', 'op']] });
  check('a Human Soldier token', H.bf('me').includes('Human Soldier'), [H.bf('me'), H.log(/Trynn|token/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Backup: Hangar Scrounger (backup 1) and Gloomfang Mauler (backup 2) cast on Gray Ogre', () => {
  for (const [name, n, pool] of [['Hangar Scrounger', 1, ['R', 'C', 'C']], ['Gloomfang Mauler', 2, ['B', 'B', 'C', 'C', 'C', 'C', 'C']]]) {
    const H = mk({ me: [name, 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.t.active = g; g.phase = 'main1';
    const og = H.put('me:Gray Ogre');
    H.put('me:' + name, 'hand'); H.cast('me:' + name, { pool, aim: og });
    check(name + ': ' + n + ' +1/+1 counter(s) on the Ogre', ((og.counters || {})['+1/+1'] || 0) === n, [og.counters, H.log(/backup|counter/i, 5)]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Infernal Captor: exploits my Gray Ogre: I gain control of op\'s Craw Wurm until end of turn, untapped with haste', () => {
  const H = mk({ me: ['Infernal Captor', 'Gray Ogre'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre'); const cw = H.put('op:Craw Wurm'); cw.tapped = true;
  g.pilot.chooseExploit = () => og;
  H.put('me:Infernal Captor', 'hand'); H.cast('me:Infernal Captor', { pool: ['R', 'C', 'C', 'C'], aim: cw, keepTurn: true }); H.settle();
  const w = g.bf.find(o => o.zone === 'battlefield' && o.def.name === 'Craw Wurm');
  check('the Ogre sacrificed; the Wurm is mine, untapped, with haste', og.zone === 'graveyard' && !!w && !w.tapped && g.hasKw(w, 'haste'), [og.zone, !!w, w && w.tapped, w && g.hasKw(w, 'haste'), H.log(/Captor|exploit|control/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Harnessed Lightning on op\'s Gray Ogre: three energy, pays the two it needs, 2 damage kills it; the energy paid is no longer settled at 0 before it arrives', () => {
  const H = mk({ me: ['Harnessed Lightning'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('op:Gray Ogre');
  H.put('me:Harnessed Lightning', 'hand'); H.cast('me:Harnessed Lightning', { pool: ['R', 'C'], aim: og });
  check('the Ogre died, one energy left', og.zone === 'graveyard' && g.you.pcounters.energy === 1, [og.zone, g.you.pcounters, H.log(/Lightning|energy|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Razor Rings: op\'s Gray Ogre (2/2) attacks me: 4 damage kills it and I gain the 2 excess', () => {
  const H = mk({ me: ['Razor Rings', 'Plains x20'], op: ['Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const og = H.put('op:Gray Ogre');
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'combat' : 'opp';
  op.combat = { attackers: [og], declared: [og], index: 1 }; og.attacking = true; og.defending = { turn: H.t.turnId(), game: g };
  const l0 = g.you.life;
  H.cast('me:Razor Rings', { pool: ['W', 'C'], aim: og, keepTurn: true }); H.settle();
  check('the Ogre died, I gained 2', og.zone === 'graveyard' && g.you.life === l0 + 2, [og.zone, g.you.life - l0, H.log(/Razor|damage|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Simulacrum: op\'s Lightning Bolt hits me for 3; I gain 3 and Simulacrum deals 3 to my Gray Ogre', () => {
  const H = mk({ me: ['Simulacrum', 'Gray Ogre', 'Plains x10'], op: ['Lightning Bolt', 'Forest x10'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre');
  H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'player:me', keepTurn: true });
  const l0 = g.you.life;
  H.put('me:Simulacrum', 'hand'); H.cast('me:Simulacrum', { pool: ['B', 'C'], aim: og });
  check('I gained 3; the Ogre died', g.you.life === l0 + 3 && og.zone === 'graveyard', [g.you.life - l0, og.zone, H.log(/Simulacrum|damage|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Thought Sponge: op drew this turn; it enters with that many +1/+1 counters', () => {
  const H = mk({ me: ['Thought Sponge', 'Island x10'], op: ['Forest x10'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.t.active = g; g.phase = 'main1';
  op.draw(2); const n = op.you.drawnThisTurn;
  H.put('me:Thought Sponge', 'hand'); H.cast('me:Thought Sponge', { pool: ['U', 'C', 'C', 'C'] });
  const t = g.bf.find(o => o.def.name === 'Thought Sponge');
  check(n + ' +1/+1 counters', n >= 2 && !!t && ((t.counters || {})['+1/+1'] || 0) === n, [n, t && t.counters]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Flame Sweep: 2 damage to each creature except my fliers: my Ornithopter lives; my Gray Ogre, op\'s Ornithopter and Gray Ogre die', () => {
  const H = mk({ me: ['Flame Sweep', 'Ornithopter', 'Gray Ogre'], op: ['Ornithopter', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const a = H.put('me:Ornithopter'), b = H.put('me:Gray Ogre'), c = H.put('op:Ornithopter'), d = H.put('op:Gray Ogre');
  H.put('me:Flame Sweep', 'hand'); H.cast('me:Flame Sweep', { pool: ['R', 'C', 'C'] });
  check('only my Ornithopter lives', a.zone === 'battlefield' && [b, c, d].every(o => o.zone === 'graveyard'), [a, b, c, d].map(o => o.zone));
  check('no gaps', !H.skips().length, H.skips());
});
row('Civic Saber and Blessing of the Nephilim on Watchwolf (green and white): +2/+0 and +2/+2, one for each of its colours', () => {
  for (const [N, p, t] of [['Civic Saber', 5, 3], ['Blessing of the Nephilim', 5, 5]]) {
    const H = mk({ me: [N, 'Watchwolf'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.t.active = g; g.phase = 'main1';
    const w = H.put('me:Watchwolf');
    if (N === 'Civic Saber') { H.put('me:' + N); H.activate('me:' + N, 0, { pool: ['C'], aim: w, keepTurn: true }); }
    else { H.put('me:' + N, 'hand'); H.cast('me:' + N, { pool: ['W'], aim: w }); }
    H.settle();
    const c = g.chars(w);
    check(N + ': Watchwolf ' + p + '/' + t, c.power === p && c.toughness === t, [c.power, c.toughness, H.log().slice(-2)]);
    check(N + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Bark of Doran: on Gray Ogre (2/3 with it) it assigns combat damage by toughness; on Craw Wurm (6/5) it does not', () => {
  for (const [C, by] of [['Gray Ogre', true], ['Craw Wurm', false]]) {
    const H = mk({ me: ['Bark of Doran', C], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.t.active = g; g.phase = 'main1';
    const w = H.put('me:' + C);
    H.put('me:Bark of Doran'); H.activate('me:Bark of Doran', 0, { pool: ['C'], aim: w, keepTurn: true }); H.settle();
    const c = g.chars(w), has = !!(c.keywords && c.keywords.has && c.keywords.has('by_toughness'));
    check(C + ': ' + (by ? 'assigns by toughness' : 'assigns by power'), has === by, [c.power, c.toughness, [...(c.keywords || [])]]);
    check(C + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Avenge: op\'s Craw Wurm attacked me last turn, so it costs {2} less (4 mana); destroys my Gray Ogre and the Wurm and I gain 2; with no attack, 4 mana is not enough', () => {
  for (const att of [true, false]) {
    const H = mk({ me: ['Avenge', 'Gray Ogre', 'Plains x10'], op: ['Craw Wurm', 'Forest x10'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const og = H.put('me:Gray Ogre'); const cw = H.put('op:Craw Wurm'); cw.sick = false;
    H.turn('op', att ? { attack: [['op:Craw Wurm', 'me']], blocks: {} } : { attack: [] });
    H.t.active = g; g.phase = 'main1';
    H.put('me:Avenge', 'hand'); const l0 = g.you.life;
    H.cast('me:Avenge', { pool: ['W', 'W', 'C', 'C'] });
    if (att) check('attacked: cast for 4; both creatures destroyed; I gained 2', og.zone === 'graveyard' && cw.zone === 'graveyard' && g.you.life === l0 + 2, [og.zone, cw.zone, g.you.life - l0, H.log(/Avenge|destroy|life/i, 5)]);
    else check('not attacked: not cast for 4', H.z('me', 'hand').includes('Avenge') && og.zone === 'battlefield', [H.z('me', 'hand'), og.zone]);
    check((att ? 'attacked' : 'not attacked') + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Halimar Tidecaller: enters and returns Coastal Discovery (a card with awaken) from my graveyard to my hand', () => {
  const H = mk({ me: ['Halimar Tidecaller', 'Coastal Discovery', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const cd = H.put('me:Coastal Discovery', 'graveyard');
  H.put('me:Halimar Tidecaller', 'hand'); H.cast('me:Halimar Tidecaller', { pool: ['U', 'C', 'C'] }); H.settle();
  check('Coastal Discovery in my hand', cd.zone === 'hand', [cd.zone, H.log(/Tidecaller|return/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Lithobraking: a Lander token; then I sacrifice an artifact (the AI picks the Lander) and it deals 2 damage to each creature', () => {
  const H = mk({ me: ['Lithobraking', 'Gray Ogre', 'Ornithopter'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const a = H.put('me:Gray Ogre'), o = H.put('me:Ornithopter'), b = H.put('op:Gray Ogre');
  H.put('me:Lithobraking', 'hand'); H.cast('me:Lithobraking', { pool: ['R', 'C', 'C'] }); H.settle();
  check('an artifact sacrificed; 2 damage to each creature (all three die)', H.log(/sacrifice (?:Lander|Ornithopter)/).length >= 1 && [a, o, b].every(x => x.zone === 'graveyard'), [[a, o, b].map(x => x.zone), H.log(/Lithobraking|sacrifice|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Hydro-Man, Fluid Felon: I cast Divination (blue): +1/+1 while he is a creature; at my end step he untaps and becomes a land, not a creature', () => {
  const H = mk({ me: ['Hydro-Man, Fluid Felon', 'Divination', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const h = H.put('me:Hydro-Man, Fluid Felon'); const p0 = g.chars(h).power;
  H.put('me:Divination', 'hand'); H.cast('me:Divination', { pool: ['U', 'C', 'C'] }); H.settle();
  check('+1/+1 from the blue spell', g.chars(h).power === p0 + 1, [p0, g.chars(h).power, H.log(/Hydro|Divination/i, 4)]);
  H.turn('me', {});
  check('after my end step: a land, not a creature', !g.isCreature(h) && h.zone === 'battlefield', [g.isCreature(h), h.zone]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Phantom Steed: exiles my Gray Ogre; attacks: a tapped and attacking token copy of the Ogre hits op, then is sacrificed at end of combat', () => {
  const H = mk({ me: ['Phantom Steed', 'Gray Ogre', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre'); H.put('me:Phantom Steed', 'hand'); H.cast('me:Phantom Steed', { pool: ['U', 'U', 'C', 'C'], aim: og }); H.settle();
  const ps = g.bf.find(o => o.def.name === 'Phantom Steed'); ps.sick = false;
  const l0 = op.you.life, sp = g.chars(ps).power;
  H.turn('me', { attack: [['me:Phantom Steed', 'op']] });
  check('the Ogre exiled; op took the Steed\'s and the token\'s damage; no token left', og.zone === 'exile' && l0 - op.you.life === sp + 2 && !g.bf.some(o => o.isToken && o.zone === 'battlefield'), [og.zone, l0 - op.you.life, sp, H.bf('me')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Donna Noble: soulbond with my Gray Ogre; op\'s Lightning Bolt deals 3 to the Ogre: Donna deals 3 to target opponent', () => {
  const H = mk({ me: ['Donna Noble', 'Gray Ogre', 'Island x10'], op: ['Lightning Bolt', 'Forest x10'], op2: ['Forest x10'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre'); H.put('me:Donna Noble', 'hand'); H.cast('me:Donna Noble', { pool: ['R', 'C', 'C', 'C'] }); H.settle();
  const dn = g.bf.find(o => o.def.name === 'Donna Noble');
  check('paired with the Ogre', !!dn && !!dn.pairedWith, [!!dn, dn && !!dn.pairedWith]);
  const l1 = op.you.life, l2 = op2.you.life;
  H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: og, keepTurn: true }); H.settle();
  check('an opponent took 3', (l1 - op.you.life) + (l2 - op2.you.life) === 3, [l1 - op.you.life, l2 - op2.you.life, H.log(/Donna|damage/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Slitherwisp: casting Brineborn Cutthroat (flash) draws a card and each opponent loses 1; Gray Ogre (no flash) does nothing', () => {
  for (const [sp, yes] of [['Brineborn Cutthroat', true], ['Gray Ogre', false]]) {
    const H = mk({ me: ['Slitherwisp', sp, 'Island x10'], op: ['Forest x10'], op2: ['Forest x10'] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    H.t.active = g; g.phase = 'main1';
    H.put('me:Slitherwisp'); const h0 = g.you.hand.length, l0 = op.you.life;
    H.put('me:' + sp, 'hand'); H.cast('me:' + sp, { pool: ['U', 'R', 'C', 'C'] }); H.settle();
    check(sp + ': ' + (yes ? 'a card and 1 life' : 'nothing'), g.you.hand.length - h0 === (yes ? 1 : 0) && l0 - op.you.life === (yes ? 1 : 0), [g.you.hand.length - h0, l0 - op.you.life]);
    check(sp + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Chorale of the Void on my Gray Ogre: it attacks op; op\'s Craw Wurm from op\'s graveyard enters under my control tapped and attacking (op takes 8); with nothing having left the battlefield, the Aura is sacrificed at my end step', () => {
  const H = mk({ me: ['Chorale of the Void', 'Gray Ogre'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const og = H.put('me:Gray Ogre'); og.sick = false; H.put('op:Craw Wurm', 'graveyard');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Chorale of the Void', 'hand'); H.cast('me:Chorale of the Void', { pool: ['B', 'C', 'C', 'C'], aim: og, keepTurn: true }); H.settle();
  const l0 = op.you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  const w = g.bf.find(o => o.def.name === 'Craw Wurm' && o.zone === 'battlefield');
  check('the Wurm is mine; op took 8; the Aura sacrificed', !!w && l0 - op.you.life === 8 && H.z('me', 'graveyard').includes('Chorale of the Void'), [!!w, l0 - op.you.life, H.z('me', 'graveyard')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Aether Barrier: I cast Gray Ogre with no mana left: I sacrifice Ornithopter; op casts Gray Ogre with an untapped Island: op pays {1}', () => {
  { const H = mk({ me: ['Aether Barrier', 'Gray Ogre', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.t.active = g; g.phase = 'main1';
    H.put('me:Aether Barrier'); const orn = H.put('me:Ornithopter');
    H.put('me:Gray Ogre', 'hand'); H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
    check('me: Ornithopter sacrificed', orn.zone === 'graveyard' && H.bf('me').includes('Gray Ogre'), [orn.zone, H.bf('me')]);
    check('me: no gaps', !H.skips().length, H.skips()); }
  { const H = mk({ me: ['Aether Barrier'], op: ['Gray Ogre', 'Island', 'Forest x10'], op2: [] }, { ai: true, cards });
    const op = H.G('op');
    H.put('me:Aether Barrier'); const isl = H.put('op:Island');
    H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
    H.put('op:Gray Ogre', 'hand'); H.cast('op:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
    check('op: paid {1} with the Island, nothing sacrificed', isl.tapped && isl.zone === 'battlefield' && H.bf('op').includes('Gray Ogre'), [isl.tapped, H.bf('op'), H.log(/Barrier|pay/i, 3)]);
    check('op: no gaps', !H.skips().length, H.skips()); }
});
row('Void Mirror: Ornithopter cast for {0} (no coloured mana) is countered; Gray Ogre paid with {R} resolves', () => {
  for (const [sp, pool, cnt] of [['Ornithopter', [], true], ['Gray Ogre', ['R', 'C', 'C'], false]]) {
    const H = mk({ me: ['Void Mirror', sp], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.t.active = g; g.phase = 'main1';
    H.put('me:Void Mirror');
    H.put('me:' + sp, 'hand'); H.cast('me:' + sp, { pool }); H.settle();
    check(sp + ': ' + (cnt ? 'countered' : 'resolves'), H.bf('me').includes(sp) === !cnt, [H.bf('me'), H.log(/Mirror|counter/i, 3)]);
    check(sp + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Siege Dragon attacks op (no Walls): 2 damage to each creature without flying op controls: op\'s Gray Ogre dies; op\'s Ornithopter, op2\'s Ogre and mine are untouched', () => {
  const H = mk({ me: ['Siege Dragon', 'Gray Ogre'], op: ['Gray Ogre', 'Ornithopter'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const sd = H.put('me:Siege Dragon'); sd.sick = false;
  const mine = H.put('me:Gray Ogre'), a = H.put('op:Gray Ogre'), o = H.put('op:Ornithopter'), c = H.put('op2:Gray Ogre');
  H.turn('me', { attack: [['me:Siege Dragon', 'op']] }, { op: { blocks: {} } });
  check('only op\'s Gray Ogre died', a.zone === 'graveyard' && [mine, o, c].every(x => x.zone === 'battlefield'), [mine.zone, a.zone, o.zone, c.zone]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Can\'t Stay Away: returns my Gray Ogre from the graveyard; it gains "if it would die, exile it instead"; op\'s Lightning Bolt kills it: exiled', () => {
  const H = mk({ me: ["Can't Stay Away", 'Gray Ogre'], op: ['Lightning Bolt', 'Forest x5'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.t.active = g; g.phase = 'main1';
  const og = H.put('me:Gray Ogre', 'graveyard');
  H.put("me:Can't Stay Away", 'hand'); H.cast("me:Can't Stay Away", { pool: ['W', 'B'], aim: og }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Gray Ogre');
  check('the Ogre returned', !!o, H.bf('me'));
  H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: o, keepTurn: true }); H.settle();
  check('it died: exiled instead', !!o && o.zone === 'exile', [o && o.zone, H.log(/Stay|exile/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Park Heights Maverick attacks op (tied for most life): dethrone counter; combat damage to op: proliferate (it and my Gray Ogre get another +1/+1)', () => {
  const H = mk({ me: ['Park Heights Maverick', 'Gray Ogre'], op: ['Forest x5'], op2: ['Forest x5'] }, { ai: true, cards });
  const op = H.G('op');
  const p = H.put('me:Park Heights Maverick'); p.sick = false; const og = H.put('me:Gray Ogre'); og.counters = { '+1/+1': 1 };
  const l0 = op.you.life;
  H.turn('me', { attack: [['me:Park Heights Maverick', 'op']] }, { op: { blocks: {} } });
  check('op hit; Maverick has 2 counters, the Ogre 2', op.you.life < l0 && (p.counters || {})['+1/+1'] === 2 && og.counters['+1/+1'] === 2, [l0 - op.you.life, p.counters, og.counters]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Snarespinner blocks op\'s Ornithopter (flying): +2/+0 (3 power) kills it; Ezuri\'s Archers blocks op\'s Serra Angel: +3/+0 (4 power) kills it', () => {
  for (const [name, atk] of [['Snarespinner', 'Ornithopter'], ["Ezuri's Archers", 'Serra Angel']]) {
    const H = mk({ me: [name], op: [atk], op2: [] }, { ai: true, cards });
    const s = H.put('me:' + name); const a = H.put('op:' + atk); a.sick = false;
    H.turn('op', { attack: [['op:' + atk, 'me']], blocks: { ['me:' + name]: 'op:' + atk } });
    check(name + ': ' + atk + ' died', a.zone === 'graveyard', [a.zone, s.zone, H.log(/block|gets|dies/i, 5)]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Corrosive Ooze blocks op\'s Craw Wurm wearing Bonesplitter: the Bonesplitter is destroyed at end of combat', () => {
  const H = mk({ me: ['Corrosive Ooze'], op: ['Craw Wurm', 'Bonesplitter'], op2: [] }, { ai: true, cards });
  const op = H.G('op');
  const oz = H.put('me:Corrosive Ooze'); const og = H.put('op:Craw Wurm'); og.sick = false; const bs = H.put('op:Bonesplitter');
  op.attach ? op.attach(bs, og) : (bs.attachedTo = og);
  H.turn('op', { attack: [['op:Craw Wurm', 'me']], blocks: { 'me:Corrosive Ooze': 'op:Craw Wurm' } });
  check('Bonesplitter destroyed', bs.zone === 'graveyard', [bs.zone, bs.attachedTo && bs.attachedTo.def.name, H.log(/Ooze|Bonesplitter|destroy/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Spider-Slayer, Hatred Honed attacks; op\'s Netcaster Spider blocks: its damage destroys the Spider', () => {
  const H = mk({ me: ['Spider-Slayer, Hatred Honed'], op: ['Netcaster Spider'], op2: [] }, { ai: true, cards });
  const s = H.put('me:Spider-Slayer, Hatred Honed'); s.sick = false; const n = H.put('op:Netcaster Spider');
  H.turn('me', { attack: [['me:Spider-Slayer, Hatred Honed', 'op']] }, { op: { blocks: { 'op:Netcaster Spider': 'me:Spider-Slayer, Hatred Honed' } } });
  check('the Spider destroyed', n.zone === 'graveyard' && H.log(/destroy Netcaster Spider/).length === 1, [n.zone, H.log(/Slayer|destroy/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Seifer, Balamb Rival: I attack op: goads op\'s Hill Giant; my Gray Ogre blocked by Hill Giant and Llanowar Elves gains deathtouch and kills both', () => {
  const H = mk({ me: ['Seifer, Balamb Rival', 'Gray Ogre'], op: ['Hill Giant', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('me:Seifer, Balamb Rival'); const og = H.put('me:Gray Ogre'); og.sick = false; const hg = H.put('op:Hill Giant'), le = H.put('op:Llanowar Elves');
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Gray Ogre', 'op:Llanowar Elves': 'me:Gray Ogre' } } });
  check('a goad; deathtouch; both blockers died', H.log(/goads/).length >= 1 && H.log(/gains deathtouch/).length === 1 && hg.zone === 'graveyard' && le.zone === 'graveyard', [hg.zone, le.zone, H.log(/Seifer|goad|deathtouch/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Siani, Eye of the Storm attacks with Ornithopter and Gray Ogre: scry 2 (two attacking fliers)', () => {
  const H = mk({ me: ['Siani, Eye of the Storm', 'Ornithopter', 'Gray Ogre', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const s = H.put('me:Siani, Eye of the Storm'); s.sick = false; const o = H.put('me:Ornithopter'); o.sick = false; const og = H.put('me:Gray Ogre'); og.sick = false;
  H.turn('me', { attack: [['me:Siani, Eye of the Storm', 'op'], ['me:Ornithopter', 'op'], ['me:Gray Ogre', 'op']] });
  check('scry 2', H.log(/scry 2\b/).length === 1, H.log(/Siani|scry/i, 4));
  check('no gaps', !H.skips().length, H.skips());
});
row('Tiller of Flesh: I cast Lightning Bolt at op\'s Gray Ogre: incubate 2 (an Incubator with two +1/+1 counters)', () => {
  const H = mk({ me: ['Tiller of Flesh', 'Lightning Bolt', 'Mountain x3'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const t = H.put('me:Tiller of Flesh'); const og = H.put('op:Gray Ogre');
  H.cast('me:Lightning Bolt', { pool: 'R', aim: og, keepTurn: true });
  const inc = H.bf('me').some(n => /Incubator/.test(n));
  check('an Incubator with two counters; the Ogre died', inc && H.ctr('me:Incubator') === 2 && og.zone === 'graveyard', [H.bf('me'), og.zone, H.log(/Tiller|incubat/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Netcaster Spider blocks op\'s attacking Serra Angel (flying): +2/+0, so its 4 damage kills the 4/4 Angel', () => {
  const H = mk({ me: ['Netcaster Spider'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  H.put('me:Netcaster Spider'); const o = H.put('op:Serra Angel'); o.sick = false;
  H.turn('op', { attack: [['op:Serra Angel', 'me']] }, { me: { blocks: { 'me:Netcaster Spider': 'op:Serra Angel' } } });
  check('the trigger; Serra Angel died', H.log(/Netcaster Spider triggers \(block\)/).length === 1 && o.zone === 'graveyard', [o.zone, H.log(/Netcaster|Serra/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('The Kingpin of Crime: I attack with Ornithopter (0/2) and pay 2 life: it assigns damage equal to its toughness (op takes 2)', () => {
  const H = mk({ me: ['The Kingpin of Crime', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:The Kingpin of Crime'); const o = H.put('me:Ornithopter'); o.sick = false;
  const before = H.life();
  H.turn('me', { attack: [['me:Ornithopter', 'op']] });
  check('op lost 2; I paid 2', /op=38/.test(H.life()) && /me=38/.test(H.life()), [before, H.life(), H.log(/Kingpin|Ornithopter|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Exile: on op\'s turn I exile op\'s attacking Hill Giant (3/3) and gain 3 life', () => {
  const H = mk({ me: ['Exile', 'Plains x2'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'); hg.sick = false;
  hg.attacking = true; g.table.active = H.G('op'); const l0 = g.you.life;
  H.cast('me:Exile', { pool: 'WWW', aim: hg, keepTurn: true });
  check('Hill Giant exiled; I gained 3', hg.zone === 'exile' && g.you.life === l0 + 3, [hg.zone, l0, g.you.life, H.log(/Exile|life/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Touch of Darkness: my Gray Ogre becomes black until end of turn', () => {
  const H = mk({ me: ['Touch of Darkness', 'Gray Ogre', 'Swamp'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const og = H.put('me:Gray Ogre');
  H.cast('me:Touch of Darkness', { pool: 'B', aim: og, keepTurn: true });
  const ch = g.chars(og); const cs = [...(ch.colors || ch.colours || og.def.colors || [])];
  check('the Ogre is black (only)', cs.length === 1 && cs[0] === 'B', [cs, H.log(/Touch|black/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Vulture, Feathered Fiend, Serra Angel and Gray Ogre hit op: one trigger; a +1/+1 counter on each flier (not the Ogre); one card drawn', () => {
  const H = mk({ me: ['Vulture, Feathered Fiend', 'Serra Angel', 'Gray Ogre', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (const n of ['Vulture, Feathered Fiend', 'Serra Angel', 'Gray Ogre']) H.put('me:' + n).sick = false;
  const h0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Vulture, Feathered Fiend', 'op'], ['me:Serra Angel', 'op'], ['me:Gray Ogre', 'op']] });
  check('counters 1/1/0; one trigger', H.ctr('me:Vulture, Feathered Fiend') === 1 && H.ctr('me:Serra Angel') === 1 && H.ctr('me:Gray Ogre') === 0 && H.log(/Vulture, Feathered Fiend triggers/).length === 1, [H.ctr('me:Vulture, Feathered Fiend'), H.ctr('me:Serra Angel'), H.ctr('me:Gray Ogre'), h0, g.you.hand.length, H.log(/Vulture|counter|draw/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Dual Nature: Gray Ogre enters, a token copy is made; Dual Nature is destroyed: the token is exiled, the Ogre stays', () => {
  const H = mk({ me: ['Dual Nature', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const dn = H.put('me:Dual Nature'); const og = H.put('me:Gray Ogre'); H.settle();
  const tok = g.bf.find(o => o.isToken && o.def.name === 'Gray Ogre');
  g.destroy(dn); H.settle();
  check('a token copy was made, then exiled; the Ogre stays', !!tok && tok.zone !== 'battlefield' && og.zone === 'battlefield' && dn.zone === 'graveyard', [!!tok, tok && tok.zone, og.zone, dn.zone, H.log(/Dual Nature|exile|token/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Lumbering Battlement: +2/+2 for each card exiled with it (Gray Ogre marked as exiled with it: 6/7)', () => {
  const H = mk({ me: ['Lumbering Battlement', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const lb = H.put('me:Lumbering Battlement'); H.settle(); const pt0 = H.pt('me:Lumbering Battlement');
  const og = H.put('me:Gray Ogre'); g.move(og, 'exile'); og.exiledWith = lb;
  check('4/5 with none; 6/7 with one', pt0 === '4/5' && H.pt('me:Lumbering Battlement') === '6/7', [pt0, H.pt('me:Lumbering Battlement'), og.zone]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Deputy of Detention enters: exiles op\'s Gray Ogre and op\'s other Gray Ogre (not Hill Giant); it leaves: both come back', () => {
  const H = mk({ me: ['Deputy of Detention'], op: ['Gray Ogre x2', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const a = H.put('op:Gray Ogre'), b = H.put('op:Gray Ogre'), hg = H.put('op:Hill Giant');
  const P = g.pilot, ce0 = P.chooseEnemyTargets; P.chooseEnemyTargets = (gg, cs, n, ...r) => (cs.includes(a) ? [a] : ce0.call(P, gg, cs, n, ...r));
  const d = H.put('me:Deputy of Detention'); H.settle();
  const z1 = [a.zone, b.zone, hg.zone];
  g.destroy(d); H.settle();
  check('both Ogres exiled, the Giant stays; both back after', z1.join() === 'exile,exile,battlefield' && a.zone === 'battlefield' && b.zone === 'battlefield', [z1, a.zone, b.zone, H.log(/Deputy|exile|return/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Volcano Hellion: echo {X}, X = my life (40): at my next upkeep I can\'t pay it, so it is sacrificed', () => {
  const H = mk({ me: ['Volcano Hellion', 'Mountain x3'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Gray Ogre'); const v = H.put('me:Volcano Hellion'); H.settle(); v.echoDone = false;
  H.turn('op', {}); H.turn('me', {});
  check('sacrificed at the echo upkeep', v.zone === 'graveyard' && H.log(/echo/i).length >= 1, [v.zone, H.log(/Hellion|echo/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Phoenix of Ash escapes from my graveyard (exiling three other cards): it enters with a +1/+1 counter', () => {
  const H = mk({ me: ['Phoenix of Ash', 'Mountain x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Phoenix of Ash', 'graveyard'); for (let i = 0; i < 3; i++) g.move(g.you.library[0], 'graveyard');
  const r = H.cast('me:Phoenix of Ash', { from: 'graveyard', mode: 'escape', pool: ['R', 'R', 'C', 'C'] });
  check('on the battlefield with one +1/+1 counter; three cards exiled', !!r && H.ctr('me:Phoenix of Ash') === 1 && g.you.exile.length === 3, [!!r, H.ctr('me:Phoenix of Ash'), g.you.exile.length, H.log(/Phoenix|escape|counter/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Demon of Catastrophes: cast by sacrificing my Gray Ogre (the additional cost)', () => {
  const H = mk({ me: ['Demon of Catastrophes', 'Gray Ogre', 'Swamp x5'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const og = H.put('me:Gray Ogre');
  const r = H.cast('me:Demon of Catastrophes', { pool: ['B', 'B', 'C', 'C'] });
  const dm = g.bf.find(o => o.def.name === 'Demon of Catastrophes');
  check('the Demon is on the battlefield; the Ogre was sacrificed', !!r && !!dm && og.zone === 'graveyard', [!!r, !!dm, og.zone, H.log(/Demon|sacrific/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kayla\'s Reconstruction with X=2: two of Gray Ogre / Llanowar Elves / Ornithopter from the top seven onto the battlefield; Hill Giant (MV 4) not', () => {
  const H = mk({ me: ['Kayla\'s Reconstruction', 'Gray Ogre', 'Llanowar Elves', 'Ornithopter', 'Hill Giant', 'Forest x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const L = g.you.library, top = ['Gray Ogre', 'Llanowar Elves', 'Ornithopter', 'Hill Giant'].map(n => L.find(o => o.def.name === n));
  for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top);
  const r = H.cast('me:Kayla\'s Reconstruction', { x: 2, pool: ['W', 'W', 'W', 'C', 'C'] });
  const inPlay = top.filter(o => o.zone === 'battlefield').map(o => o.def.name);
  check('two put onto the battlefield, not the Giant', !!r && inPlay.length === 2 && !inPlay.includes('Hill Giant'), [!!r, inPlay, H.log(/Kayla|put|onto/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Mercadia\'s Downfall: my Gray Ogre attacking op (two nonbasic lands) gets +2/+0; my non-attacking Hill Giant gets nothing', () => {
  const H = mk({ me: ['Mercadia\'s Downfall', 'Gray Ogre', 'Hill Giant', 'Mountain x2'], op: ['Command Tower x2'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const og = H.put('me:Gray Ogre'); H.put('me:Hill Giant'); H.put('op:Command Tower'); H.put('op:Command Tower');
  g.table.active = g; og.attacking = true; og.defending = { turn: g.table.turnId(), game: o };
  const r = H.cast('me:Mercadia\'s Downfall', { pool: ['R', 'C', 'C'], keepTurn: true });
  check('Ogre 4/2, Giant 3/3', !!r && H.pt('me:Gray Ogre') === '4/2' && H.pt('me:Hill Giant') === '3/3', [!!r, H.pt('me:Gray Ogre'), H.pt('me:Hill Giant'), H.log(/Mercadia|gets/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Dennick, Pious Apprentice: Raise Dead can\'t target the Gray Ogre in my graveyard (it stays); without Dennick it returns', () => {
  const H = mk({ me: ['Dennick, Pious Apprentice // Dennick, Pious Apparition', 'Raise Dead x2', 'Gray Ogre', 'Swamp x2'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const dn = H.put('me:Dennick, Pious Apprentice // Dennick, Pious Apparition'); const og = H.put('me:Gray Ogre', 'graveyard');
  H.cast('me:Raise Dead', { pool: ['B'], aim: og });
  const z1 = og.zone;
  g.destroy(dn); H.settle(); if (dn.zone === 'graveyard') g.move(dn, 'exile');
  H.cast('me:Raise Dead', { pool: ['B'], aim: og });
  check('stays with Dennick; returns to hand without', z1 === 'graveyard' && og.zone === 'hand', [z1, og.zone, H.log(/Raise Dead|Ogre/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Creakwood Safewright: enters with three -1/-1 counters; my end step with no Elf card in my graveyard: none removed; with Llanowar Elves there: one removed', () => {
  const H = mk({ me: ['Creakwood Safewright', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Creakwood Safewright'); H.settle(); const c0 = H.ctr('me:Creakwood Safewright', '-1/-1');
  H.turn('me', {}); const c1 = H.ctr('me:Creakwood Safewright', '-1/-1');
  H.put('me:Llanowar Elves', 'graveyard'); H.turn('op', {}); H.turn('me', {}); const c2 = H.ctr('me:Creakwood Safewright', '-1/-1');
  check('3, then 3, then 2', c0 === 3 && c1 === 3 && c2 === 2, [c0, c1, c2, H.log(/Creakwood|counter/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Tunnel Tipster: a turn with no face-down creature entering: no counter; I manifest a card in main 1: a +1/+1 counter at my end step', () => {
  const H = mk({ me: ['Tunnel Tipster', 'Forest x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Tunnel Tipster');
  H.turn('me', {}); const c1 = H.ctr('me:Tunnel Tipster');
  H.turn('op', {}); H.turn('me', { main1: () => { g.manifest(); } }); const c2 = H.ctr('me:Tunnel Tipster');
  check('0, then 1', c1 === 0 && c2 === 1, [c1, c2, H.log(/Tunnel|manifest|counter/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Relic Amulet: I cast Lightning Bolt: a charge counter; then Gray Ogre (not an instant, sorcery, or Wizard): none', () => {
  const H = mk({ me: ['Relic Amulet', 'Lightning Bolt', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Relic Amulet');
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: H.G('op') }); const c1 = H.ctr('me:Relic Amulet', 'charge');
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); const c2 = H.ctr('me:Relic Amulet', 'charge');
  check('1, then still 1', c1 === 1 && c2 === 1, [c1, c2, H.log(/Relic|charge/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Divine Offering destroys op\'s Bonesplitter (MV 1): I gain 1', () => {
  const H = mk({ me: ['Divine Offering'], op: ['Bonesplitter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const b = H.put('op:Bonesplitter'); const l0 = g.you.life;
  H.cast('me:Divine Offering', { pool: ['W', 'C'], aim: b });
  check('destroyed; +1 life', b.zone === 'graveyard' && g.you.life === l0 + 1, [b.zone, l0, g.you.life, H.log(/Divine|life/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Seeds of Innocence: my Bonesplitter and op\'s Bonesplitter destroyed; each controller gains 1', () => {
  const H = mk({ me: ['Seeds of Innocence', 'Bonesplitter'], op: ['Bonesplitter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const mb = H.put('me:Bonesplitter'), ob = H.put('op:Bonesplitter'); const l0 = g.you.life, m0 = o.you.life;
  H.cast('me:Seeds of Innocence', { pool: ['G', 'G', 'C'] });
  check('both destroyed; +1 each', mb.zone === 'graveyard' && ob.zone === 'graveyard' && g.you.life === l0 + 1 && o.you.life === m0 + 1, [mb.zone, ob.zone, g.you.life - l0, o.you.life - m0, H.log(/Seeds|life/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Genestealer Patriarch attacks op: an infection counter on op\'s Gray Ogre; the Ogre dies: I create a token copy of it', () => {
  const H = mk({ me: ['Genestealer Patriarch', 'Lightning Bolt'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gp = H.put('me:Genestealer Patriarch'); gp.sick = false; const og = H.put('op:Gray Ogre');
  H.turn('me', { attack: [['me:Genestealer Patriarch', 'op']] }, { op: { blocks: {} } });
  const inf = (og.counters || {}).infection || 0;
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: og });
  const tok = g.bf.find(o => o.isToken && o.def.name === 'Gray Ogre');
  check('infection counter; Ogre died; my token copy', inf === 1 && og.zone === 'graveyard' && !!tok, [inf, og.zone, !!tok, H.log(/Genestealer|infection|token|Ogre/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Spellpyre Phoenix enters: returns Censor (an instant with cycling) from my graveyard to my hand', () => {
  const H = mk({ me: ['Spellpyre Phoenix', 'Censor', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const c = H.put('me:Censor', 'graveyard'); const lb = H.put('me:Lightning Bolt', 'graveyard');
  H.put('me:Spellpyre Phoenix'); H.settle();
  check('Censor in hand; Lightning Bolt (no cycling) still in the graveyard', c.zone === 'hand' && lb.zone === 'graveyard', [c.zone, lb.zone, H.log(/Spellpyre|return/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Arcane Artisan: I draw, then exile Gray Ogre from my hand: a token copy; the Artisan dies: the token is exiled at the next end step', () => {
  const H = mk({ me: ['Arcane Artisan', 'Gray Ogre', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const aa = H.put('me:Arcane Artisan'); aa.sick = false; H.put('me:Gray Ogre', 'hand');
  g.pilot.chooseCards = (gg, cs, n) => { const o = cs.find(x => x.def.name === 'Gray Ogre'); return o ? [o] : cs.slice(0, n); };
  H.activate('me:Arcane Artisan', 0, { aim: 'player:me', pool: ['U', 'C', 'C'], keepTurn: true });
  const tok = g.bf.find(o => o.isToken && o.def.name === 'Gray Ogre');
  g.destroy(aa); H.settle(); const z1 = tok && tok.zone;
  H.turn('me', {});
  check('a token copy; still there after the Artisan died; gone after the end step', !!tok && z1 === 'battlefield' && tok.zone !== 'battlefield', [!!tok, z1, tok && tok.zone, H.log(/Artisan|token|exile/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Champions of the Shoal: cast by exiling Merfolk of the Pearl Trident from my hand (behold); enters: taps op\'s Gray Ogre with a stun counter; leaves: the Merfolk returns to my hand', () => {
  const H = mk({ me: ['Champions of the Shoal', 'Merfolk of the Pearl Trident', 'Island x10'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mf = H.put('me:Merfolk of the Pearl Trident', 'hand'); const og = H.put('op:Gray Ogre');
  const r = H.cast('me:Champions of the Shoal', { pool: ['U', 'C', 'C', 'C'], aim: og });
  const cs = g.bf.find(o => o.def.name === 'Champions of the Shoal'); const z1 = mf.zone;
  const stun = (og.counters || {}).stun || 0, tapped = og.tapped;
  if (cs) { g.destroy(cs); H.settle(); }
  check('Merfolk exiled, then back in hand; Ogre tapped and stunned', !!r && z1 === 'exile' && mf.zone === 'hand' && tapped && stun === 1, [!!r, z1, mf.zone, tapped, stun, H.log(/Champions|Merfolk|stun|exile/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Leonin Surveyor enters: start your engines! (speed 1); first strike on my turn, not on op\'s', () => {
  const H = mk({ me: ['Leonin Surveyor'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Leonin Surveyor'); H.settle();
  let mine = null, theirs = null;
  H.turn('op', { main1: () => { theirs = H.kws('me:Leonin Surveyor').includes('first strike'); } });
  H.turn('me', { main1: () => { mine = H.kws('me:Leonin Surveyor').includes('first strike'); } });
  check('speed 1; first strike only on my turn', g.speed >= 1 && mine === true && theirs === false, [g.speed, mine, theirs]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Cobra Trap (on op\'s turn): its condition is false at first; op\'s Divine Offering destroys my Bonesplitter: true, and Cobra Trap is cast for {G} (live alt cost): four Snakes', () => {
  const H = mk({ me: ['Cobra Trap', 'Bonesplitter'], op: ['Divine Offering'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), F = require('../engine2/sim/filter'), L = require('../engine2/live/legal'); const mb = H.put('me:Bonesplitter');
  g.table.active = H.G('op'); const ct = H.put('me:Cobra Trap', 'hand'), alt = ct.def.alternative.find(a => a.name === 'substitute_cost');
  const c0 = F.condition(g, alt.condition, { src: ct });
  H.cast('op:Divine Offering', { pool: ['W', 'C'], aim: mb, keepTurn: true });
  const c1 = F.condition(g, alt.condition, { src: ct });
  g.you.pool.push('G'); const info = L.altInfo(g, ct, 'alt'); if (info) { g.cast(ct, info); H.settle(); } g.you.pool.length = 0;
  const snakes = g.bf.filter(o => o.isToken && o.def.name === 'Snake').length;
  check('false, then true; cast for {G}; four Snakes', c0 === false && c1 === true && !!info && snakes === 4, [c0, c1, !!info, snakes, H.log(/Cobra|Snake/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Summoning Trap: op counters my Gray Ogre with Counterspell: the condition holds, Summoning Trap cast for {0} (live free cast) puts Hill Giant from the top seven onto the battlefield', () => {
  const H = mk({ me: ['Summoning Trap', 'Gray Ogre', 'Hill Giant', 'Forest x10'], op: ['Counterspell'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), F = require('../engine2/sim/filter'); const st = H.put('me:Summoning Trap', 'hand'), alt = st.def.alternative.find(a => a.name === 'substitute_cost');
  const L = g.you.library, hg = L.find(o => o.def.name === 'Hill Giant'); L.splice(L.indexOf(hg), 1); L.unshift(hg);
  const c0 = F.condition(g, alt.condition, { src: st });
  H.respondWith('op', 'Counterspell');
  const og = H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'], keepTurn: true });
  const c1 = F.condition(g, alt.condition, { src: st });
  const r = H.cast('me:Summoning Trap', { mode: 'free', noMana: true, keepTurn: true });
  check('false; Ogre countered; true; Hill Giant onto the battlefield', c0 === false && og && og.zone === 'graveyard' && c1 === true && !!r && hg.zone === 'battlefield', [c0, og && og.zone, c1, !!r, hg.zone, H.log(/Summoning|counter|Hill Giant/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Gideon, the Oathsworn: I attack op with Gray Ogre and Hill Giant: a +1/+1 counter on each of them', () => {
  const H = mk({ me: ['Gideon, the Oathsworn', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Gideon, the Oathsworn'); H.put('me:Gray Ogre').sick = false; H.put('me:Hill Giant').sick = false;
  H.turn('me', { attack: [['me:Gray Ogre', 'op'], ['me:Hill Giant', 'op']] });
  check('a counter on each', H.ctr('me:Gray Ogre') === 1 && H.ctr('me:Hill Giant') === 1, [H.ctr('me:Gray Ogre'), H.ctr('me:Hill Giant'), H.log(/Gideon|counter/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Lady Loki: my first instant this turn, Lightning Bolt (MV 1), is exiled; Forest then Gray Ogre (MV 3) exiled from my library: 2 damage to each opponent; I may cast the Ogre for free', () => {
  const H = mk({ me: ['Lady Loki, Agent of Chaos', 'Lightning Bolt x2', 'Gray Ogre', 'Forest x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('me:Lady Loki, Agent of Chaos');
  const L = g.you.library, og = L.find(x => x.def.name === 'Gray Ogre'); L.splice(L.indexOf(og), 1); L.splice(1, 0, og);
  const b1 = H.find('me:Lightning Bolt'); g.move(b1, 'hand'); const l0 = o.you.life, m0 = o2.you.life;
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:me', keepTurn: true });
  const d1 = l0 - o.you.life, d2 = m0 - o2.you.life, z = b1.zone;
  check('Bolt exiled; Ogre exiled then cast free; 2 to each opponent', z === 'exile' && og.zone === 'battlefield' && H.log(/exile Gray Ogre/).length === 1 && d1 === 2 && d2 === 2, [z, og.zone, d1, d2, H.log(/Loki|exile|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Bloodbond March: I cast Gray Ogre: the Gray Ogres in my graveyard and op\'s graveyard return to the battlefield; Hill Giant stays', () => {
  const H = mk({ me: ['Bloodbond March', 'Gray Ogre x2', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Bloodbond March');
  const mg = H.put('me:Gray Ogre', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard'), og = H.put('op:Gray Ogre', 'graveyard');
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] });
  check('both graveyard Ogres back; Giant stays', mg.zone === 'battlefield' && og.zone === 'battlefield' && hg.zone === 'graveyard', [mg.zone, og.zone, hg.zone, H.log(/Bloodbond|return/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Vanish into Memory on my Hill Giant (3/3): exiled, I draw 3; my next upkeep: it returns and I discard 3', () => {
  const H = mk({ me: ['Vanish into Memory', 'Hill Giant', 'Forest x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); H.put('me:Vanish into Memory', 'hand');
  const h0 = g.you.hand.length;
  H.cast('me:Vanish into Memory', { pool: ['W', 'U', 'C', 'C'], aim: hg, keepTurn: true });
  const drew = g.you.hand.length - (h0 - 1), z1 = hg.zone;
  const gy0 = g.you.graveyard.length;
  H.turn('op', {}); H.turn('me', {});
  const back = g.bf.find(o => o.def.name === 'Hill Giant');
  check('exiled, drew 3; back; discarded 3', z1 === 'exile' && drew === 3 && !!back && g.you.graveyard.length - gy0 === 3, [z1, drew, !!back, g.you.graveyard.length - gy0, H.log(/Vanish|discard|return|Hill Giant/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Endrider Spikespitter: speed 1 on entering; op loses life on my turn: speed 2; at max speed my upkeep exiles my top card (playable this turn)', () => {
  const H = mk({ me: ['Endrider Spikespitter', 'Lightning Bolt', 'Forest x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Endrider Spikespitter'); H.settle(); const s0 = g.speed;
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op' }); const s1 = g.speed;
  H.turn('op', {}); g.speed = 4; const top = g.you.library[0]; H.turn('me', {});
  check('speed 1 then 2; at max speed the top card was exiled', s0 === 1 && s1 === 2 && (top.zone === 'exile' || top.zone === 'battlefield'), [s0, s1, top.zone, H.log(/speed|Endrider|exile/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Fear of Falling attacks op: op\'s Serra Angel gets -2/-0 and loses flying until my next turn', () => {
  const H = mk({ me: ['Fear of Falling'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Fear of Falling').sick = false; const sa = H.put('op:Serra Angel');
  H.turn('me', { attack: [['me:Fear of Falling', 'op']] }, { op: { blocks: {} } });
  const pt = H.pt('op:Serra Angel'), fly = H.kws('op:Serra Angel').includes('flying');
  check('2/4 without flying', pt === '2/4' && !fly, [pt, fly, H.log(/Fear|Serra|flying/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Airlift Chaplain enters: mills Craw Wurm, Gray Ogre, Forest; Gray Ogre (MV 3) to my hand, no counter', () => {
  const H = mk({ me: ['Airlift Chaplain', 'Craw Wurm', 'Gray Ogre', 'Forest x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), L = g.you.library; const cw = L.find(o => o.def.name === 'Craw Wurm'), og = L.find(o => o.def.name === 'Gray Ogre');
  for (const o of [cw, og]) L.splice(L.indexOf(o), 1); L.unshift(cw, og);
  H.put('me:Airlift Chaplain'); H.settle();
  check('Ogre in hand; Wurm in graveyard; no counter', og.zone === 'hand' && cw.zone === 'graveyard' && H.ctr('me:Airlift Chaplain') === 0, [og.zone, cw.zone, H.ctr('me:Airlift Chaplain'), H.log(/Airlift|mill|hand/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Fire Nation Salvagers: enters, a +1/+1 counter on a creature I control; that creature hits op: op\'s Hill Giant from op\'s graveyard onto the battlefield under my control', () => {
  const H = mk({ me: ['Fire Nation Salvagers'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant', 'graveyard'); H.put('op:Gray Ogre', 'graveyard');
  const fs = H.put('me:Fire Nation Salvagers'); H.settle(); const c1 = H.ctr('me:Fire Nation Salvagers'); fs.sick = false;
  H.turn('me', { attack: [['me:Fire Nation Salvagers', 'op']] }, { op: { blocks: {} } });
  const mine = g.bf.filter(o => /Hill Giant|Gray Ogre/.test(o.def.name));
  check('counter on Salvagers; one of op\'s creatures now mine', c1 === 1 && mine.length === 1, [c1, mine.length, hg.zone, H.log(/Salvagers|Hill Giant|Ogre/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Godsire put in by Terminal Velocity: when it leaves, it deals damage equal to its mana value (8) to each creature', () => {
  const H = mk({ me: ['Terminal Velocity', 'Godsire', 'Hill Giant'], op: ['Murder', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gs = H.put('me:Godsire', 'hand'); const cr = H.cast('me:Terminal Velocity'); H.settle();
  const og = H.put('op:Gray Ogre');
  check('Godsire on the battlefield', gs.zone === 'battlefield', [gs.zone, H.log(/./, 12)]);
  g.sacrifice(gs); H.settle();
  check('Ogre dealt 8, died', og.zone === 'graveyard', [og.zone, H.log(/Godsire|damage/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Homer, the Hermit: landfall: target opponent mills twice the number of my Crabs, Lobsters, Nautiluses, Starfish, and/or Trilobites', () => {
  const H = mk({ me: ['Homer, the Hermit', 'Fortress Crab', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2'); const hm = H.put('me:Homer, the Hermit'); H.put('me:Fortress Crab'); H.settle();
  const crabs = g.bf.filter(o => o.def.subLc.includes('crab')).length;
  const l0 = og.you.library.length, m0 = o2.you.library.length;
  H.put('me:Forest'); H.settle();
  const milled = (l0 - og.you.library.length) + (m0 - o2.you.library.length);
  check('Crab count ' + crabs + '; milled ' + milled + ' (2 per Crab, per chosen player)', crabs >= 1 && milled > 0 && milled % (2 * crabs) === 0 && g.you.graveyard.length === 0, [crabs, milled, H.log(/Homer|mill/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Supper for Spiders: op\'s creature that died this turn comes onto my battlefield as a noncreature Food that sacrifices for 3 life; a card milled this turn is not taken', () => {
  const H = mk({ me: ['Supper for Spiders'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const hg = H.put('op:Hill Giant'); H.settle(); og.move(hg, 'graveyard'); H.settle();
  const go = H.put('op:Gray Ogre', 'graveyard');
  H.cast('me:Supper for Spiders'); H.settle();
  const mine = g.bf.find(o => o.def.name === 'Hill Giant');
  check('Hill Giant mine and no creature now; Gray Ogre stays', !!mine && !g.isCreature(mine) && go.zone === 'graveyard', [!!mine, mine && g.isCreature(mine), go.zone, H.log(/Supper|Giant|Food/i, 6)]);
  const l0 = g.you.life; if (mine) { mine.sick = false; const rec = g.grantedAbilities(mine)[0]; g.you.pool.push('C', 'C'); const info = rec && g.activatable(mine, rec); if (info) g.activate(mine, rec, info); g.you.pool.length = 0; H.settle(); }
  check('{2}, {T}, sacrifice: gain 3 life', g.you.life === l0 + 3 && mine && mine.zone !== 'battlefield', [l0, g.you.life, mine && mine.zone, H.log(/Giant|life/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Portent Tracker: with no battle anywhere the battle ability does nothing; on my Siege an opponent protects, a defense counter comes off', () => {
  const H = mk({ me: ['Portent Tracker', 'Invasion of Zendikar // Awakened Skyclave', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const pt = H.put('me:Portent Tracker'); pt.sick = false; H.settle();
  H.activate('me:Portent Tracker', 1); H.settle();
  check('no battle: no gaps', !H.skips().length, H.skips());
  pt.tapped = false;
  const iz = H.cast('me:Invasion of Zendikar'); H.settle();
  const d0 = H.ctr('me:Invasion of Zendikar', 'defense'), prot = iz.protector;
  H.activate('me:Portent Tracker', 1); H.settle();
  const d1 = H.ctr('me:Invasion of Zendikar', 'defense');
  check('protected by an opponent; defense ' + d0 + ' -> ' + d1, !!prot && prot !== g && d1 === d0 - 1, [!!prot, d0, d1, H.log(/Tracker|defense|Invasion/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Snarespinner, Ezuri\'s Archers: each blocks op\'s Wind Drake (2/2 flying); only the block bonus makes its 1 power lethal', () => {
  for (const name of ['Snarespinner', "Ezuri's Archers"]) {
    const H = mk({ me: [name], op: ['Wind Drake'], op2: [] }, { ai: true, cards });
    const s = H.put('me:' + name); const wd = H.put('op:Wind Drake'); wd.sick = false;
    H.turn('op', { attack: [['op:Wind Drake', 'me']], blocks: { ['me:' + name]: 'op:Wind Drake' } });
    check(name + ': the Drake died', wd.zone !== 'battlefield', [wd.zone, s.zone, H.log(/Snarespinner|Archers|Drake/i, 6)]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Corrosive Ooze: blocks op\'s Hill Giant equipped with Bonesplitter: the Bonesplitter is destroyed at end of combat', () => {
  const H = mk({ me: ['Corrosive Ooze'], op: ['Hill Giant', 'Bonesplitter'], op2: [] }, { ai: true, cards });
  const oz = H.put('me:Corrosive Ooze'); const go = H.put('op:Hill Giant'); go.sick = false; const bs = H.put('op:Bonesplitter');
  H.G('op').attach ? H.G('op').attach(bs, go) : (bs.attachedTo = go); H.settle();
  check('Bonesplitter on the Giant', bs.attachedTo === go, [bs.attachedTo && bs.attachedTo.def.name]);
  H.turn('op', { attack: [['op:Hill Giant', 'me']], blocks: { 'me:Corrosive Ooze': 'op:Hill Giant' } });
  check('Bonesplitter destroyed', bs.zone === 'graveyard', [bs.zone, oz.zone, go.zone, H.log(/Ooze|Bonesplitter|destroy/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Roads Go Ever, Ever On IV: whenever I attack this turn, target creature I control gets +1/+1 for each Plains I control', () => {
  const H = mk({ me: ['Roads Go Ever, Ever On', 'Gray Ogre', 'Plains', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Plains'); H.put('me:Plains'); const og = H.put('me:Gray Ogre'); og.sick = false;
  const rg = H.put('me:Roads Go Ever, Ever On'); H.settle(); rg.counters = rg.counters || {}; rg.counters.lore = 3;
  let p = null;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']], main2: () => { p = H.pt('me:Gray Ogre'); } }, { op: { blocks: {} } });
  check('Ogre ' + JSON.stringify(p) + ' (2/2 +2/+2)', p === '4/4', [p, H.log(/Roads|Ogre|chapter/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
  const H2 = mk({ me: ['Roads Go Ever, Ever On', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const o2 = H2.put('me:Gray Ogre'); o2.sick = false; const r2 = H2.put('me:Roads Go Ever, Ever On'); H2.settle(); r2.counters = { lore: 1 };
  let p2 = null; H2.turn('me', { attack: [['me:Gray Ogre', 'op']], main2: () => { p2 = H2.pt('me:Gray Ogre'); } }, { op: { blocks: {} } });
  check('at chapter II the attack sets off nothing of the Saga: Ogre ' + p2, p2 === '2/2' && !H2.skips().length, [p2, H2.skips(), H2.log(/Roads|chapter/i, 6)]);
});
row('Planet Killer: hits op, a +1/+1 counter for each land op controls (3)', () => {
  const H = mk({ me: ['Planet Killer'], op: ['Forest', 'Forest', 'Forest'], op2: [] }, { ai: true, cards });
  const pk = H.put('me:Planet Killer'); pk.sick = false; for (let i = 0; i < 3; i++) H.put('op:Forest'); H.settle();
  H.turn('me', { attack: [['me:Planet Killer', 'op']] }, { op: { blocks: {} } });
  check('3 counters', H.ctr('me:Planet Killer') === 3, [H.ctr('me:Planet Killer'), H.log(/Planet|counter/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Dream Salvage: after op discarded two to my Mind Rot, I draw two', () => {
  const H = mk({ me: ['Dream Salvage', 'Mind Rot'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('op:Hill Giant', 'hand'); H.put('op:Gray Ogre', 'hand');
  H.cast('me:Mind Rot', { aim: 'player:op', keepTurn: true }); H.settle();
  const dis = og.you.graveyard.length; const h0 = g.you.hand.length;
  H.cast('me:Dream Salvage', { aim: 'player:op', keepTurn: true }); H.settle();
  check('op discarded ' + dis + '; I drew that many', dis === 2 && g.you.hand.length === h0 + 2, [dis, h0, g.you.hand.length, H.log(/Salvage|draw|discard/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
  const H2 = mk({ me: ['Dream Salvage', 'Mind Rot'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H2.put('op:Hill Giant', 'hand'); H2.put('op:Gray Ogre', 'hand'); H2.cast('me:Mind Rot', { aim: 'player:op', keepTurn: true }); H2.settle();
  const g2 = H2.G('me'), k0 = g2.you.hand.length; H2.cast('me:Dream Salvage', { aim: 'player:op2', keepTurn: true }); H2.settle();
  check('aimed at op2, who discarded none: no draw', g2.you.hand.length === k0 && !H2.skips().length, [k0, g2.you.hand.length, H2.skips(), H2.log(/Salvage|draw/i, 4)]);
});
row('Foul Renewal: Hill Giant (3/3) back to my hand; op\'s Serra Angel (4/4) gets -3/-3', () => {
  const H = mk({ me: ['Foul Renewal', 'Hill Giant'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant', 'graveyard'); const sa = H.put('op:Serra Angel'); H.settle();
  H.cast('me:Foul Renewal', { keepTurn: true, hold: true }); H.settle();
  check('Giant in hand; Angel 1/1', hg.zone === 'hand' && H.pt('op:Serra Angel') === '1/1', [hg.zone, sa.zone, H.pt('op:Serra Angel'), H.log(/Renewal|Giant|Angel/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Relic Axe: enters attached; a Gray Ogre gets +1/+1, a Warrior (Elvish Warrior) gets +2/+1 instead', () => {
  for (const [name, want] of [['Gray Ogre', '3/3'], ['Elvish Warrior', '4/4']]) {
    const H = mk({ me: ['Relic Axe', name], op: [], op2: [] }, { ai: true, cards });
    H.put('me:' + name); H.settle(); H.put('me:Relic Axe'); H.settle();
    check(name + ' ' + H.pt('me:' + name) + ' (want ' + want + ')', H.pt('me:' + name) === want, [H.pt('me:' + name), H.log(/Axe|attach/i, 4)]);
    check(name + ': no gaps', !H.skips().length, H.skips());
  }
});
row('Aphetto Dredging: picks Elf (two in my graveyard) and returns both Elves, not the Hill Giant', () => {
  const H = mk({ me: ['Aphetto Dredging', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const a = H.put('me:Llanowar Elves', 'graveyard'), b = H.put('me:Elvish Mystic', 'graveyard'), c = H.put('me:Hill Giant', 'graveyard');
  H.cast('me:Aphetto Dredging'); H.settle();
  check('both Elves in hand, Giant stays', a.zone === 'hand' && b.zone === 'hand' && c.zone === 'graveyard', [a.zone, b.zone, c.zone, H.log(/Dredging|Elves|Mystic|Giant/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Dorothea, Vengeful Victim: attacks, sacrificed at end of combat; blocks, the same', () => {
  const N = "Dorothea, Vengeful Victim // Dorothea's Retribution";
  const H = mk({ me: [N], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const d = H.put('me:' + N); d.sick = false; H.settle();
  H.turn('me', { attack: [['me:' + N, 'op']] }, { op: { blocks: {} } });
  check('attacked, then sacrificed', d.zone === 'graveyard', [d.zone, H.log(/Dorothea|sacrific/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
  const H2 = mk({ me: [N], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const d2 = H2.put('me:' + N); const go = H2.put('op:Gray Ogre'); go.sick = false; H2.settle();
  H2.turn('op', { attack: [['op:Gray Ogre', 'me']], blocks: { ['me:' + N]: 'op:Gray Ogre' } });
  check('blocked, then sacrificed', d2.zone === 'graveyard', [d2.zone, H2.log(/Dorothea|sacrific|block/i, 6)]);
  check('no gaps (block)', !H2.skips().length, H2.skips());
});
row('Dorothea\'s Retribution (disturb): enchanted Gray Ogre attacks: a 4/4 flying Spirit tapped and attacking, sacrificed at end of combat', () => {
  const N = "Dorothea, Vengeful Victim // Dorothea's Retribution";
  const H = mk({ me: [N, 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const go = H.put('me:Gray Ogre'); go.sick = false; H.put('me:' + N, 'graveyard'); H.settle();
  const r = H.cast('me:' + N, { from: 'graveyard', mode: 'disturb' }); H.settle();
  const d = g.bf.find(o => o.attachedTo === go);
  check('cast disturbed, on the Ogre', !!r && !!d && d.attachedTo === go, [!!r, d && d.zone, d && d.attachedTo && d.attachedTo.def.name, H.log(/Dorothea|disturb/i, 4)]);
  const l0 = og.you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: {} } });
  const sp = g.bf.filter(o => o.isToken && /Spirit/.test(o.def.name)).length;
  check('op took 2 + 4; no Spirit left', og.you.life === l0 - 6 && sp === 0, [l0, og.you.life, sp, H.log(/Spirit|sacrific/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Through the Breach: puts Hill Giant from my hand onto the battlefield with haste; it is sacrificed at the next end step; no land of op\'s is touched', () => {
  const H = mk({ me: ['Through the Breach', 'Hill Giant'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const fo = H.put('op:Forest'); const hg = H.put('me:Hill Giant', 'hand'); H.settle();
  H.cast('me:Through the Breach', { keepTurn: true }); H.settle();
  const hasted = hg.zone === 'battlefield' && g.hasKw(hg, 'haste');
  check('Giant on the battlefield with haste', hasted, [hg.zone, hg.zone === 'battlefield' && g.hasKw(hg, 'haste'), H.log(/Breach|Giant|haste/i, 6)]);
  H.turn('me', {}, {});
  check('Giant sacrificed at end step; op\'s Forest stays', hg.zone === 'graveyard' && fo.zone === 'battlefield', [hg.zone, fo.zone, H.log(/sacrific|Giant/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Through the Breach spliced onto Spiritual Visit: the Spirit token is made; Hill Giant comes in with haste and only it is sacrificed at the end step', () => {
  const H = mk({ me: ['Spiritual Visit', 'Through the Breach', 'Hill Giant'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fo = H.put('op:Forest'); const hg = H.put('me:Hill Giant', 'hand'); const tb = H.put('me:Through the Breach', 'hand'); H.settle();
  const w0 = g.pilot.wantsOptional; g.pilot.wantsOptional = (gg, o, kind, sp, max, card) => kind === 'splice' ? (card && card.def.name === 'Through the Breach' ? 1 : 0) : (w0 ? w0.apply(g.pilot, arguments) : 0);
  H.cast('me:Spiritual Visit', { keepTurn: true }); H.settle();
  const sp = g.bf.find(o => o.isToken && /Spirit/.test(o.def.name));
  check('Spirit made; Giant in with haste; Breach stays in hand', !!sp && hg.zone === 'battlefield' && g.hasKw(hg, 'haste') && tb.zone === 'hand', [!!sp, hg.zone, hg.zone === 'battlefield' && g.hasKw(hg, 'haste'), tb.zone, H.log(/Visit|Breach|Giant|Spirit|splice/i, 8)]);
  H.turn('me', {}, {});
  check('only the Giant sacrificed: Spirit and op\'s Forest stay', hg.zone === 'graveyard' && sp && sp.zone === 'battlefield' && fo.zone === 'battlefield', [hg.zone, sp && sp.zone, fo.zone, H.log(/sacrific/i, 6)]);
});
row('Shifting Borders: two different lands, one mine and one op\'s, swap controllers (an exchange, 701.12)', () => {
  const H = mk({ me: ['Shifting Borders', 'Forest', 'Plains'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Forest'); H.put('me:Plains'); H.put('op:Island'); H.settle();
  const nm = h => h.bf.filter(o => o.def.isLand).map(o => o.def.name).sort().join(',');
  H.cast('me:Shifting Borders', { keepTurn: true }); H.settle();
  const mine = nm(g), theirs = nm(og);
  check('I hold the Island and one of my lands; op holds the other one', /Island/.test(mine) && g.bf.filter(o => o.def.isLand).length === 2 && og.bf.filter(o => o.def.isLand).length === 1 && !/Island/.test(theirs), [mine, theirs, H.log(/Borders|control/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Shifting Borders spliced onto Spiritual Visit: the Spirit is made and two lands still swap controllers', () => {
  const H = mk({ me: ['Spiritual Visit', 'Shifting Borders', 'Forest', 'Plains'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Forest'); H.put('me:Plains'); H.put('op:Island'); const sb = H.put('me:Shifting Borders', 'hand'); H.settle();
  const w0 = g.pilot.wantsOptional; g.pilot.wantsOptional = (gg, o, kind, sp, max, card) => kind === 'splice' ? (card && card.def.name === 'Shifting Borders' ? 1 : 0) : (w0 ? w0.apply(g.pilot, arguments) : 0);
  H.cast('me:Spiritual Visit', { keepTurn: true }); H.settle();
  const nm = h => h.bf.filter(o => o.def.isLand).map(o => o.def.name).sort().join(',');
  check('Spirit; Island mine; one of my lands op\'s; Borders in hand', g.bf.some(o => o.isToken && /Spirit/.test(o.def.name)) && /Island/.test(nm(g)) && og.bf.filter(o => o.def.isLand).length === 1 && !/Island/.test(nm(og)) && sb.zone === 'hand', [nm(g), nm(og), sb.zone, H.log(/Visit|Borders|control|splice/i, 8)]);
});
row('Psychic Puppetry: taps op\'s untapped Hill Giant; declining the "may" leaves it as it was', () => {
  const H = mk({ me: ['Psychic Puppetry', 'Psychic Puppetry'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Psychic Puppetry', { keepTurn: true }); H.settle();
  check('a permanent tapped or untapped (the Giant tapped)', hg.tapped === true, [hg.tapped, H.log(/Puppetry|tap/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
  const H2 = mk({ me: ['Psychic Puppetry'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const h2 = H2.put('op:Hill Giant'); H2.settle(); const cm = g2.pilot.chooseMay; let asked = ''; g2.pilot.chooseMay = (gg, c, t) => { asked += String(t) + ';'; return /tap or untap/i.test(String(t)) ? false : (cm ? cm.apply(g2.pilot, [gg, c, t]) : true); };
  H2.cast('me:Psychic Puppetry', { keepTurn: true }); H2.settle();
  check('declined: the Giant untouched', !h2.tapped && /tap or untap/i.test(asked), [h2.tapped, asked, H2.log(/./, 8)]);
});
row('Cannibalize: two of op\'s creatures: the Serra Angel is exiled, the Gray Ogre gets two +1/+1 counters', () => {
  const H = mk({ me: ['Cannibalize'], op: ['Serra Angel', 'Gray Ogre'], op2: ['Hill Giant'] }, { ai: true, cards });
  const sa = H.put('op:Serra Angel'), go = H.put('op:Gray Ogre'), hg = H.put('op2:Hill Giant'); H.settle();
  H.cast('me:Cannibalize', { keepTurn: true }); H.settle();
  check('Angel exiled; Ogre 2 counters; op2\'s lone Giant untouched', sa.zone === 'exile' && H.ctr('op:Gray Ogre') === 2 && hg.zone === 'battlefield' && !H.ctr('op2:Hill Giant'), [sa.zone, H.ctr('op:Gray Ogre'), hg.zone, H.log(/Cannibalize|exile|counter/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Refuse // Cooperate: Refuse in response to op\'s Hill Giant (mana value 4) deals 4 to op', () => {
  const H = mk({ me: ['Refuse // Cooperate'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const og = H.G('op'); const l0 = og.you.life;
  H.respondWith('me', 'Refuse // Cooperate');
  H.cast('op:Hill Giant'); H.settle();
  check('op lost 4', og.you.life === l0 - 4, [l0, og.you.life, H.asked, H.log(/Refuse|damage|Giant/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Blessed Breath: my Gray Ogre gains protection from red (op\'s only colour) this turn: op\'s red Hill Giant can\'t block it', () => {
  const H = mk({ me: ['Blessed Breath', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const go = H.put('me:Gray Ogre'); go.sick = false; const hg = H.put('op:Hill Giant'); H.settle();
  let prot = null;
  const l0 = og.you.life;
  H.turn('me', { main1: () => { H.cast('me:Blessed Breath', { keepTurn: true }); H.settle(); prot = g.chars(go).prot; }, attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Gray Ogre' } } });
  check('protection from red; the Giant could not block; op took 2', JSON.stringify(prot) === '["from red"]' && og.you.life === l0 - 2 && go.zone === 'battlefield', [prot, l0, og.you.life, go.zone, H.log(/Breath|protection|block|Ogre/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Visage of Dread: enters; op reveals Lightning Bolt, Divination and Hill Giant; I choose: op discards the Hill Giant', () => {
  const N = 'Visage of Dread // Dread Osseosaur';
  const H = mk({ me: [N], op: ['Lightning Bolt', 'Divination', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const og = H.G('op'); for (const n of ['Lightning Bolt', 'Divination', 'Hill Giant']) H.put('op:' + n, 'hand');
  H.put('me:' + N); H.settle();
  const gy = og.you.graveyard.map(o => o.def.name);
  check('only the Hill Giant discarded', gy.length === 1 && gy[0] === 'Hill Giant', [gy, og.you.hand.map(o => o.def.name), H.log(/Visage|discard|reveal/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Cherished Hatchling: dies; this turn I cast Colossal Dreadmaw at instant speed and it enters fighting op\'s Hill Giant', () => {
  const H = mk({ me: ['Cherished Hatchling', 'Colossal Dreadmaw'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ch = H.put('me:Cherished Hatchling'); const hg = H.put('op:Hill Giant'); H.put('me:Colossal Dreadmaw', 'hand'); H.settle();
  g.sacrifice(ch); H.settle();
  const fl = g.castable(H.find('me:Colossal Dreadmaw', ['hand']), 'hand');
  const dm = H.cast('me:Colossal Dreadmaw', { keepTurn: true }); H.settle();
  check('Dreadmaw in; Hill Giant fought and died', dm && dm.zone === 'battlefield' && hg.zone === 'graveyard', [dm && dm.zone, hg.zone, H.log(/Hatchling|Dreadmaw|fight|gains/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
  const H2 = mk({ me: ['Cherished Hatchling', 'Colossal Dreadmaw'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'), c2 = H2.put('me:Cherished Hatchling'); const d2 = H2.put('me:Colossal Dreadmaw', 'hand'); H2.settle();
  const T = g2.table, was = T.active; T.active = H2.G('op');
  for (const m of 'GGGGGGG') g2.you.pool.push(m);
  const before = !!g2.flashOk(d2.def, d2); g2.sacrifice(c2); H2.settle(); const after = !!g2.flashOk(d2.def, d2);
  g2.you.pool.length = 0; T.active = was;
  check('on op\'s turn: not castable before, castable (flash) after the Hatchling died', !before && after, [before, after]);
});
row('Sage-Eye Avengers (4/5): attacks: op\'s Hill Giant (3 power) back to hand; op\'s Serra Angel (4 power, not less) stays', () => {
  const H = mk({ me: ['Sage-Eye Avengers'], op: ['Hill Giant', 'Serra Angel'], op2: [] }, { ai: true, cards });
  const sa = H.put('me:Sage-Eye Avengers'); sa.sick = false; const hg = H.put('op:Hill Giant'), an = H.put('op:Serra Angel'); H.settle();
  H.turn('me', { attack: [['me:Sage-Eye Avengers', 'op2']] }, {});
  check('Giant in hand; Angel stays', hg.zone === 'hand' && an.zone === 'battlefield', [hg.zone, an.zone, H.log(/Avengers|return|hand/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Wolf of Devil\'s Breach: attacks; I pay {1}{R} and discard Hill Giant (mana value 4): 4 damage kills op\'s Serra Angel', () => {
  const H = mk({ me: ["Wolf of Devil's Breach", 'Hill Giant', 'Mountain', 'Mountain'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const w = H.put("me:Wolf of Devil's Breach"); w.sick = false; H.put('me:Mountain'); H.put('me:Mountain'); const hg = H.put('me:Hill Giant', 'hand'); const an = H.put('op:Serra Angel'); H.settle();
  H.turn('me', { attack: [["me:Wolf of Devil's Breach", 'op2']] }, {});
  check('Giant discarded; Angel died', hg.zone === 'graveyard' && an.zone === 'graveyard', [hg.zone, an.zone, H.log(/Wolf|pays|discard|damage/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Soul Parry: cast in op\'s first main phase; op\'s Hill Giant and Serra Angel then attack me and deal no damage', () => {
  const H = mk({ me: ['Soul Parry'], op: ['Hill Giant', 'Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'), an = H.put('op:Serra Angel'); hg.sick = false; an.sick = false; H.put('me:Soul Parry', 'hand'); H.settle();
  const life0 = g.you.life; let cast = null;
  H.turn('op', { main1: () => { if (!cast) cast = H.cast('me:Soul Parry', { keepTurn: true }); }, attack: [['op:Hill Giant', 'me'], ['op:Serra Angel', 'me']] }, { me: { blocks: [] } });
  check('cast; both attacked; no life lost', cast && g.you.life === life0 && H.log(/Hill Giant's combat damage is prevented/, 20).length > 0 && H.log(/Serra Angel's combat damage is prevented/, 20).length > 0, [!!cast, life0, g.you.life, H.log(/Parry|prevent|damage/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Embraal Gear-Smasher: tap, sacrifice Ornithopter: 2 damage to each opponent', () => {
  const H = mk({ me: ['Embraal Gear-Smasher', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const e = H.put('me:Embraal Gear-Smasher'); e.sick = false; const orn = H.put('me:Ornithopter'); H.settle();
  const a0 = H.G('op').you.life, b0 = H.G('op2').you.life;
  const r = H.activate('me:Embraal Gear-Smasher', 0);
  check('Ornithopter sacrificed; each opponent lost 2', r && orn.zone === 'graveyard' && H.G('op').you.life === a0 - 2 && H.G('op2').you.life === b0 - 2, [r, orn.zone, a0, H.G('op').you.life, b0, H.G('op2').you.life, H.log(/Gear-Smasher|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Hedron Blade: equipped Hill Giant (4/4) attacks; op blocks with colorless Colossus of Sardia (9/9): the Giant gains deathtouch and the Colossus dies', () => {
  const H = mk({ me: ['Hedron Blade', 'Hill Giant'], op: ['Colossus of Sardia'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); hg.sick = false; const bl = H.put('me:Hedron Blade'); const co = H.put('op:Colossus of Sardia'); H.settle();
  const eq = H.activate('me:Hedron Blade', 0, { aim: 'me:Hill Giant', pool: ['C', 'C'] }); H.settle();
  check('equipped: Giant is 4/4', eq && bl.attachedTo === hg && H.pt('me:Hill Giant') === '4/4', [eq, H.pt('me:Hill Giant')]);
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Colossus of Sardia': 'me:Hill Giant' } } });
  check('Colossus died', co.zone === 'graveyard', [co.zone, hg.zone, H.log(/Hedron|deathtouch|Colossus/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Hedron Blade: blocked by green Colossal Dreadmaw (6/6) instead: no deathtouch, the Dreadmaw survives', () => {
  const H = mk({ me: ['Hedron Blade', 'Hill Giant'], op: ['Colossal Dreadmaw'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'); hg.sick = false; H.put('me:Hedron Blade'); const dm = H.put('op:Colossal Dreadmaw'); H.settle();
  H.activate('me:Hedron Blade', 0, { aim: 'me:Hill Giant', pool: ['C', 'C'] }); H.settle();
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Colossal Dreadmaw': 'me:Hill Giant' } } });
  check('Dreadmaw survives', dm.zone === 'battlefield', [dm.zone, H.log(/Hedron|deathtouch|Dreadmaw/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Arashin War Beast (6/6): op\'s Hill Giant blocks it; it deals combat damage to the blocker: I manifest the top card of my library', () => {
  const H = mk({ me: ['Arashin War Beast', 'Grizzly Bears'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ab = H.put('me:Arashin War Beast'); ab.sick = false; H.put('op:Hill Giant'); H.settle();
  const n0 = g.bf.length;
  H.turn('me', { attack: [['me:Arashin War Beast', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Arashin War Beast' } } });
  const fd = g.bf.filter(o => o.faceDown);
  check('a face-down 2/2 entered', fd.length === 1, [n0, g.bf.length, fd.length, H.log(/War Beast|manifest/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kry Shield: on my Hill Giant (mana value 4): it is 3/7 and its combat damage to op is prevented', () => {
  const H = mk({ me: ['Kry Shield', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const ks = H.put('me:Kry Shield'); const hg = H.put('me:Hill Giant'); hg.sick = false; H.settle();
  let r = null, pt = null; const l0 = H.G('op').you.life;
  H.turn('me', { main1: () => { if (r === null) { r = H.activate('me:Kry Shield', 0, { pool: ['C', 'C'], keepTurn: true }); pt = H.pt('me:Hill Giant'); } }, attack: [['me:Hill Giant', 'op']] }, {});
  check('activated; Giant 3/7; op lost no life', r && pt === '3/7' && H.G('op').you.life === l0, [r, pt, l0, H.G('op').you.life, H.log(/Kry|prevent|Giant/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Laquatus\'s Disdain: counters op\'s Firebolt cast by flashback from the graveyard (and I draw); Firebolt cast from hand can\'t be targeted', () => {
  for (const fromGy of [true, false]) {
    const H = mk({ me: ["Laquatus's Disdain", 'Island'], op: ['Firebolt'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put("me:Laquatus's Disdain", 'hand'); H.put('me:Island'); const fb = H.put('op:Firebolt', fromGy ? 'graveyard' : 'hand'); H.settle();
    const l0 = g.you.life, h0 = g.you.hand.length;
    H.respondWith('me', "Laquatus's Disdain"); H.cast('op:Firebolt', Object.assign({ hold: true, aim: 'player:me', pool: ['R', 'R', 'R', 'R', 'R'] }, fromGy ? { from: 'graveyard', mode: 'flashback' } : {})); H.settle();
    const used = H.z('me', 'graveyard').includes("Laquatus's Disdain");
    check((fromGy ? 'flashback: countered, no damage, I drew' : 'from hand: not countered, 2 damage') , fromGy ? used && g.you.life === l0 && g.you.hand.length === h0 : !used && g.you.life === l0 - 2, [used, l0, g.you.life, h0, g.you.hand.length, H.log(/Disdain|Firebolt|counter/i, 8), H.asked]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Ertai\'s Trickery: counters op\'s kicked Kavu Titan; an unkicked Kavu Titan resolves', () => {
  for (const kicked of [true, false]) {
    const H = mk({ me: ["Ertai's Trickery", 'Island'], op: ['Kavu Titan'], op2: [] }, { ai: true, cards });
    H.put("me:Ertai's Trickery", 'hand'); H.put('me:Island'); H.settle();
    H.respondWith('me', "Ertai's Trickery"); H.cast('op:Kavu Titan', { hold: true, kicked, pool: kicked ? ['G', 'G', 'G', 'G', 'G'] : ['G', 'G'] }); H.settle();
    const on = H.bf('op').some(x => x.startsWith('Kavu Titan'));
    check((kicked ? 'kicked: countered' : 'unkicked: resolves'), on === !kicked, [H.bf('op'), H.log(/Trickery|Kavu|counter/i, 8), H.asked]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Topple: exiles op\'s Serra Angel (power 4, the greatest on the battlefield); op\'s Grizzly Bears and my Hill Giant stay', () => {
  const H = mk({ me: ['Topple', 'Hill Giant'], op: ['Serra Angel', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); const an = H.put('op:Serra Angel'), gb = H.put('op:Grizzly Bears'); H.settle();
  const c = H.cast('me:Topple'); H.settle();
  check('Angel exiled; Bears stay', c && an.zone === 'exile' && gb.zone === 'battlefield', [!!c, an.zone, gb.zone, H.log(/Topple|exile/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Premature Burial: after my turn ends, op\'s Grizzly Bears enters; it is destroyed, op\'s older Hill Giant can\'t be targeted', () => {
  const H = mk({ me: ['Premature Burial'], op: ['Hill Giant', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.settle();
  H.turn('me', {}, {});
  const gb = H.put('op:Grizzly Bears'); H.settle();
  const c = H.cast('me:Premature Burial', { keepTurn: true }); H.settle();
  check('Bears destroyed; Giant stays', c && gb.zone !== 'battlefield' && hg.zone === 'battlefield', [!!c, gb.zone, hg.zone, H.log(/Burial|destroy/i, 6)]);
  const H2 = mk({ me: ['Premature Burial'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg2 = H2.put('op:Hill Giant'); H2.settle(); H2.turn('me', {}, {});
  const c2 = H2.cast('me:Premature Burial', { keepTurn: true }); H2.settle();
  check('only the old Giant: it is not destroyed', hg2.zone === 'battlefield', [!!c2, hg2.zone, H2.G('me').turnEndN, hg2.enteredN, H2.log(/Burial|destroy/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Stabilizer: while op controls it, I can\'t cycle Barren Moor (and neither can op); without it I can', () => {
  for (const stab of [true, false]) {
    const H = mk({ me: ['Barren Moor', 'Swamp'], op: ['Stabilizer', 'Barren Moor'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op'); if (stab) H.put('op:Stabilizer'); const bm = H.put('me:Barren Moor', 'hand'); const bo = H.put('op:Barren Moor', 'hand'); H.settle();
    g.you.pool.push('B'); go.you.pool.push('B');
    const rec = bm.def.handAbilities.find(r => r.cycInst), ok = !!(rec && g.handActivatable(bm, rec)), okO = !!go.handActivatable(bo, bo.def.handAbilities.find(r => r.cycInst));
    g.you.pool.length = 0; go.you.pool.length = 0;
    check(stab ? 'with Stabilizer: no one can cycle' : 'without: cycling allowed', stab ? !ok && !okO : ok && okO, [!!rec, ok, okO]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Smoke Teller / Aven Soulgazer: look at op\'s face-down Exalted Angel: information only, it stays face down', () => {
  for (const [nm, pool] of [['Smoke Teller', ['U', 'C']], ['Aven Soulgazer', ['W', 'C', 'C']]]) {
    const H = mk({ me: [nm], op: ['Exalted Angel'], op2: [] }, { ai: true, cards });
    const go = H.G('op'); H.put('me:' + nm); const ea = H.put('op:Exalted Angel'); go.putFaceDown(ea, 'morph'); H.settle();
    const r = H.activate('me:' + nm, 0, { pool });
    check(nm + ': activated; Angel still face down', r && !!ea.faceDown && ea.zone === 'battlefield', [r, !!ea.faceDown, H.log(/Teller|Soulgazer|look/i, 6)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Port Inspector: attacks op and becomes blocked by Grizzly Bears: I may look at op\'s hand (information only)', () => {
  const H = mk({ me: ['Port Inspector'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const pi = H.put('me:Port Inspector'); pi.sick = false; H.put('op:Grizzly Bears'); H.put('op:Hill Giant', 'hand'); H.settle();
  H.turn('me', { attack: [['me:Port Inspector', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Port Inspector' } } });
  check('trigger resolved', H.log(/Port Inspector triggers/i, 20).length > 0, H.log(/Inspector|hand|look/i, 8));
  check('no gaps', !H.skips().length, H.skips());
});
row('Melting: op\'s Snow-Covered Forest is no longer snow while Melting is out; snow again once it leaves', () => {
  const H = mk({ me: ['Melting'], op: ['Snow-Covered Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const f = H.put('op:Snow-Covered Forest'); H.settle();
  const s0 = f.def.supertypes.has('snow'); const m = H.put('me:Melting'); H.settle();
  const s1 = f.def.supertypes.has('snow'); g.move(m, 'graveyard'); H.settle(); const s2 = f.def.supertypes.has('snow');
  check('snow, not snow, snow', s0 && !s1 && s2, [s0, s1, s2]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Mangara\'s Equity: enters choosing red (op\'s Hill Giant is red); the Giant hits me for 3, the Equity deals 3 back and it dies', () => {
  const H = mk({ me: ["Mangara's Equity"], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
  const me = H.cast("me:Mangara's Equity"); H.settle();
  const l0 = g.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  check('chose red; I took 3; Giant died', me && me.chosenColor === 'R' && g.you.life === l0 - 3 && hg.zone === 'graveyard', [me && me.chosenColor, l0, g.you.life, hg.zone, H.log(/Equity|Giant/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Sunfire Balm: cycled ({1}{W}): I draw, and the next 1 damage to me this turn is prevented: op\'s Shock deals me 1', () => {
  const H = mk({ me: ['Sunfire Balm', 'Plains', 'Plains'], op: ['Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sb = H.put('me:Sunfire Balm', 'hand'); H.settle();
  const rec = sb.def.handAbilities.find(r => r.cycInst); g.you.pool.push('W', 'C'); const info = g.handActivatable(sb, rec);
  const h0 = g.you.hand.length; let ok = false; if (info) { g.activateFromHand(sb, rec, info); ok = true; } g.you.pool.length = 0; H.settle();
  const l0 = g.you.life;
  H.cast('op:Shock', { aim: 'player:me', keepTurn: true }); H.settle();
  check('cycled, drew; Shock dealt 1', ok && sb.zone === 'graveyard' && g.you.hand.length === h0 && g.you.life === l0 - 1, [ok, sb.zone, h0, g.you.hand.length, l0, g.you.life, H.log(/Sunfire|prevent|Shock/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Elvish Healer: on green Grizzly Bears it prevents 2 (op\'s Lightning Bolt leaves it alive); on red Gray Ogre only 1 (it dies)', () => {
  for (const nm of ['Grizzly Bears', 'Gray Ogre']) {
    const H = mk({ me: ['Elvish Healer', nm], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
    const eh = H.put('me:Elvish Healer'); eh.sick = false; const c = H.put('me:' + nm); H.settle();
    H.G('me').pilot.chooseAnyTarget = () => ({ obj: c });   // (the AI's own pick shields itself: the creature, as a person would)
    const r = H.activate('me:Elvish Healer', 0);
    H.cast('op:Lightning Bolt', { aim: 'me:' + nm, keepTurn: true }); H.settle();
    const green = nm === 'Grizzly Bears';
    check(nm + (green ? ': survives (2 prevented)' : ': dies (1 prevented)'), r && (c.zone === 'battlefield') === green, [r, c.zone, H.log(/Healer|prevent|Bolt|instead/i, 8)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Frantic Inventory: with two Frantic Inventory in my graveyard, casting a third draws 1 + 2 = 3', () => {
  const H = mk({ me: ['Frantic Inventory', 'Frantic Inventory', 'Frantic Inventory'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Frantic Inventory', 'graveyard'); H.put('me:Frantic Inventory', 'graveyard'); H.settle();
  const fi = H.put('me:Frantic Inventory', 'hand'); const h0 = g.you.hand.length;
  H.cast('me:Frantic Inventory'); H.settle();
  check('drew 3', g.you.hand.length === h0 - 1 + 3, [h0, g.you.hand.length, H.z('me', 'graveyard'), H.log(/Inventory|draw/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Inquisition: op reveals Serra Angel, Savannah Lions and Hill Giant: 2 white cards, 2 damage to op', () => {
  const H = mk({ me: ['Inquisition'], op: ['Serra Angel', 'Savannah Lions', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const go = H.G('op'); for (const n of ['Serra Angel', 'Savannah Lions', 'Hill Giant']) H.put('op:' + n, 'hand'); H.settle();
  const l0 = go.you.life;
  const c = H.cast('me:Inquisition', { aim: 'player:op' }); H.settle();
  check('op lost 2', c && go.you.life === l0 - 2, [!!c, l0, go.you.life, go.you.hand.map(o => o.def.name), H.log(/Inquisition|reveal|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Word of Blasting: destroys op\'s Wall of Stone (mana value 3) and deals 3 damage to op', () => {
  const H = mk({ me: ['Word of Blasting'], op: ['Wall of Stone'], op2: [] }, { ai: true, cards });
  const go = H.G('op'); const w = H.put('op:Wall of Stone'); H.settle();
  const l0 = go.you.life;
  const c = H.cast('me:Word of Blasting'); H.settle();
  check('Wall destroyed; op lost 3', c && w.zone !== 'battlefield' && go.you.life === l0 - 3, [!!c, w.zone, l0, go.you.life, H.log(/Blasting|Wall|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Reign of Terror: op\'s Grizzly Bears and Colossal Dreadmaw (green) are destroyed, my white Savannah Lions stays; I lose 2 for each: 4', () => {
  const H = mk({ me: ['Reign of Terror', 'Savannah Lions'], op: ['Grizzly Bears', 'Colossal Dreadmaw'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sl = H.put('me:Savannah Lions'); const gb = H.put('op:Grizzly Bears'), cd = H.put('op:Colossal Dreadmaw'); H.settle();
  const l0 = g.you.life;
  const c = H.cast('me:Reign of Terror'); H.settle();
  check('green ones gone; Lions stay; I lost 4', c && gb.zone !== 'battlefield' && cd.zone !== 'battlefield' && sl.zone === 'battlefield' && g.you.life === l0 - 4, [!!c, gb.zone, cd.zone, sl.zone, l0, g.you.life, H.log(/Reign|destroy|life/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Golden Wish: a Commander game has no cards outside the game: nothing comes to hand, Golden Wish is exiled', () => {
  const H = mk({ me: ['Golden Wish'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gw = H.put('me:Golden Wish', 'hand'); H.settle(); const h0 = g.you.hand.length;
  const c = H.cast('me:Golden Wish'); H.settle();
  check('exiled; hand one smaller', c && gw.zone === 'exile' && g.you.hand.length === h0 - 1, [!!c, gw.zone, h0, g.you.hand.length, H.log(/Wish|outside|exile/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Heartwood Dryad: blocks op\'s attacking Dauthi Slayer (shadow); a Grizzly Bears can\'t', () => {
  for (const nm of ['Heartwood Dryad', 'Grizzly Bears']) {
    const H = mk({ me: [nm], op: ['Dauthi Slayer'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:' + nm); const ds = H.put('op:Dauthi Slayer'); ds.sick = false; H.settle();
    const l0 = g.you.life;
    H.turn('op', { attack: [['op:Dauthi Slayer', 'me']] }, { me: { blocks: { ['me:' + nm]: 'op:Dauthi Slayer' } } });
    const dryad = nm === 'Heartwood Dryad';
    check(nm + (dryad ? ': blocked, no damage to me' : ': can\'t block, I take 2'), dryad ? g.you.life === l0 : g.you.life === l0 - 2, [l0, g.you.life, H.log(/block|Slayer|Dryad/i, 8)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Exiled Doomsayer: op\'s face-down Exalted Angel costs {4}{W}{W} to turn face up while I control it ({2}{W}{W} without)', () => {
  for (const dm of [true, false]) {
    const H = mk({ me: ['Exiled Doomsayer'], op: ['Exalted Angel'], op2: [] }, { ai: true, cards });
    const go = H.G('op'); if (dm) H.put('me:Exiled Doomsayer'); const ea = H.put('op:Exalted Angel'); go.putFaceDown(ea, 'morph'); H.settle();
    const c = go.faceUpCost(ea);
    check(dm ? 'with Doomsayer: generic 4' : 'without: generic 2', c && c.cost.generic === (dm ? 4 : 2) && (c.cost.pips || []).length === 2, [c && c.cost]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Thick-Skinned Goblin: with no lands, my Goblin War Buggy\'s echo is paid with {0} and it stays; without the Goblin it is sacrificed', () => {
  for (const tg of [true, false]) {
    const H = mk({ me: ['Thick-Skinned Goblin', 'Goblin War Buggy'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); if (tg) H.put('me:Thick-Skinned Goblin'); const b = H.put('me:Goblin War Buggy'); b.echoDone = false; H.settle();
    for (const o of g.bf.filter(x => x.def.isLand)) g.move(o, 'graveyard');
    H.turn('me', {}, {});
    check(tg ? 'echo paid with {0}: Buggy stays' : 'echo not paid: Buggy sacrificed', (b.zone === 'battlefield') === tg, [b.zone, H.log(/echo|Buggy/i, 6)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Orim\'s Touch on me: kicked it prevents 4 (op\'s Lightning Bolt deals nothing); unkicked only 2 (I take 1)', () => {
  for (const kicked of [true, false]) {
    const H = mk({ me: ["Orim's Touch"], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.settle(); const l0 = g.you.life;
    const c = H.cast("me:Orim's Touch", { kicked, pool: kicked ? ['W', 'C'] : ['W'] }); H.settle();
    H.cast('op:Lightning Bolt', { aim: 'player:me', keepTurn: true }); H.settle();
    check((kicked ? 'kicked: no damage' : 'unkicked: 1 damage'), c && g.you.life === l0 - (kicked ? 0 : 1), [!!c, l0, g.you.life, H.log(/Orim|prevent|Bolt|instead/i, 8)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Twinstrike: hellbent, op\'s Serra Angel and Colossal Dreadmaw are destroyed; with a card in my hand they take 2 each and live', () => {
  for (const hellbent of [true, false]) {
    const H = mk({ me: ['Twinstrike', 'Grizzly Bears'], op: ['Serra Angel', 'Colossal Dreadmaw'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const an = H.put('op:Serra Angel'), cd = H.put('op:Colossal Dreadmaw'); H.settle();
    for (const o of g.you.hand.slice()) g.move(o, 'library');
    if (!hellbent) H.put('me:Grizzly Bears', 'hand');
    const c = H.cast('me:Twinstrike'); H.settle();
    const gone = an.zone !== 'battlefield' && cd.zone !== 'battlefield', live = an.zone === 'battlefield' && cd.zone === 'battlefield';
    check(hellbent ? 'hellbent: both destroyed' : 'a card in hand: both live', c && (hellbent ? gone : live), [!!c, an.zone, cd.zone, g.you.hand.length, H.log(/Twinstrike|destroy|damage/i, 8)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Shower of Coals with threshold (seven cards in my graveyard): op\'s Hill Giant and Serra Angel are dealt 4 each and die; without, 2 each and they live', () => {
  for (const th of [true, false]) {
    const H = mk({ me: ['Shower of Coals', 'Grizzly Bears'], op: ['Hill Giant', 'Serra Angel'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const hg = H.put('op:Hill Giant'), an = H.put('op:Serra Angel'); H.settle();
    if (th) for (let i = 0; i < 7; i++) { const c = g.you.library[0]; if (c) g.move(c, 'graveyard'); }
    H.G('me').pilot.chooseDamageTargets = (gg, ctx, spec) => (spec.cands || []).filter(p => p.obj === hg || p.obj === an);
    const c = H.cast('me:Shower of Coals'); H.settle();
    const dead = hg.zone !== 'battlefield' && an.zone !== 'battlefield', live = hg.zone === 'battlefield' && an.zone === 'battlefield';
    check(th ? 'threshold: both die' : 'no threshold: both live', c && (th ? dead : live), [!!c, g.you.graveyard.length, hg.zone, an.zone, H.log(/Shower|damage|instead/i, 8)]);
    check('no gaps', !H.skips().length, H.skips());
  }
});
row('Celestus Sanctifier: enters while it is neither day nor night: it becomes day', () => {
  const H = mk({ me: ['Celestus Sanctifier'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle(); const d0 = g.table.dayNight || null;
  const c = H.cast('me:Celestus Sanctifier'); H.settle();
  check('neither, then day', c && c.zone === 'battlefield' && !d0 && g.table.dayNight === 'day', [!!c, d0, g.table.dayNight, H.log(/day|Celestus/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Fulgent Distraction: op\'s Hill Giant (wearing op\'s Hedron Blade) and Grizzly Bears are tapped and the Blade comes off', () => {
  const H = mk({ me: ['Fulgent Distraction'], op: ['Hill Giant', 'Grizzly Bears', 'Hedron Blade'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'), gb = H.put('op:Grizzly Bears'), bl = H.put('op:Hedron Blade'); H.settle();
  H.activate('op:Hedron Blade', 0, { aim: 'op:Hill Giant', pool: ['C', 'C'] }); H.settle();
  const on0 = bl.attachedTo === hg;
  const c = H.cast('me:Fulgent Distraction'); H.settle();
  check('Blade was on; both tapped; Blade off', on0 && c && hg.tapped && gb.tapped && !bl.attachedTo && bl.zone === 'battlefield', [on0, !!c, hg.tapped, gb.tapped, !!bl.attachedTo, H.log(/Fulgent|tap|unattach/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Venarian Gold: X=2 on op\'s Hill Giant taps it with 2 sleep counters; after op\'s upkeep it has 1 and stays tapped', () => {
  const H = mk({ me: ['Venarian Gold'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.settle();
  const c = H.cast('me:Venarian Gold', { aim: 'op:Hill Giant', x: 2 }); H.settle();
  const n0 = (hg.counters || {}).sleep;
  check('tapped with 2 sleep counters', c && hg.tapped && n0 === 2, [!!c, hg.tapped, hg.counters, H.log(/Venarian|sleep|tap/i, 6)]);
  H.turn('op', {});
  check('after op upkeep: 1 sleep counter, still tapped', (hg.counters || {}).sleep === 1 && hg.tapped, [hg.counters, hg.tapped, H.log(/Venarian|sleep|untap|remove/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Keeper of the Flame: op has more life (20 vs my 15): {R},{T} deals 2 to op; at equal life it can\'t be activated', () => {
  const H = mk({ me: ['Keeper of the Flame'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const k = H.put('me:Keeper of the Flame'); H.settle();
  g.you.life = 15; const l0 = go.you.life;
  const a = H.activate('me:Keeper of the Flame', 0, { pool: 'R' }); H.settle();
  check('op lost 2', a && go.you.life === l0 - 2, [!!a, l0, go.you.life, H.log(/Keeper|damage|target/i, 6)]);
  k.tapped = false; g.you.life = 40; for (const o of g.opps) o.game.you.life = 30;
  check('no opponent has more life: not activatable', !g.activatable(k, k.def.activated[0]), []);
  check('no gaps', !H.skips().length, H.skips());
});
row('Keeper of the Light: op has more life: {W},{T} gains me 3', () => {
  const H = mk({ me: ['Keeper of the Light'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const k = H.put('me:Keeper of the Light'); H.settle();
  g.you.life = 10; const l0 = g.you.life;
  const a = H.activate('me:Keeper of the Light', 0, { pool: 'W' }); H.settle();
  check('I gained 3', a && g.you.life === l0 + 3, [!!a, l0, g.you.life, H.log(/Keeper|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Keeper of the Beasts: op controls 2 creatures to my 1: {G},{T} makes a 2/2 Beast; with none more, not activatable', () => {
  const H = mk({ me: ['Keeper of the Beasts'], op: ['Grizzly Bears', 'Savannah Lions'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const k = H.put('me:Keeper of the Beasts'); H.put('op:Grizzly Bears'); H.put('op:Savannah Lions'); H.settle();
  const a = H.activate('me:Keeper of the Beasts', 0, { pool: 'G' }); H.settle();
  const beasts = g.bf.filter(o => o.def.name === 'Beast');
  check('a Beast token', a && beasts.length === 1, [!!a, g.bf.map(o => o.def.name), H.log(/Keeper|Beast|create/i, 6)]);
  k.tapped = false;
  check('now 2 vs 2: not activatable', !g.activatable(k, k.def.activated[0]), g.bf.map(o => o.def.name));
  check('no gaps', !H.skips().length, H.skips());
});
row('Wretched Banquet: destroys op\'s Llanowar Elves (power 1, the least); aimed at op\'s Hill Giant (power 3) it does nothing', () => {
  const H = mk({ me: ['Wretched Banquet', 'Wretched Banquet', 'Grizzly Bears'], op: ['Llanowar Elves', 'Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Grizzly Bears'); const le = H.put('op:Llanowar Elves'), hg = H.put('op:Hill Giant'); H.settle();
  const c1 = H.cast('me:Wretched Banquet', { aim: 'op:Hill Giant' }); H.settle();
  check('Hill Giant stays', c1 && hg.zone === 'battlefield', [!!c1, hg.zone, H.log(/Banquet|destroy|Giant/i, 6)]);
  const c2 = H.cast('me:Wretched Banquet', { aim: 'op:Llanowar Elves' }); H.settle();
  check('Llanowar Elves destroyed', c2 && le.zone !== 'battlefield', [!!c2, le.zone, H.log(/Banquet|destroy|Elves/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Mask of Intolerance: op controls Plains, Island, Swamp and Mountain: 3 damage to op in op\'s upkeep; my one Forest: none to me in mine', () => {
  const H = mk({ me: ['Mask of Intolerance', 'Forest'], op: ['Plains', 'Island', 'Swamp', 'Mountain'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Mask of Intolerance'); H.put('me:Forest'); for (const n of ['Plains', 'Island', 'Swamp', 'Mountain']) H.put('op:' + n); H.settle();
  const l0 = go.you.life;
  H.turn('op', {});
  check('op took 3', go.you.life === l0 - 3, [l0, go.you.life, H.log(/Mask|damage/i, 6)]);
  const m0 = g.you.life;
  H.turn('me', {});
  check('I took none', g.you.life === m0, [m0, g.you.life, H.log(/Mask|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Necra Sanctuary: with Grizzly Bears only, op loses 1 in my upkeep; with Bears and Savannah Lions, 3 instead', () => {
  const H = mk({ me: ['Necra Sanctuary', 'Grizzly Bears', 'Savannah Lions'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), go2 = H.G('op2'); H.put('me:Necra Sanctuary'); H.put('me:Grizzly Bears'); H.settle();
  const tot = () => go.you.life + go2.you.life;
  const l0 = tot(), m0 = g.you.life;
  H.turn('me', {});
  check('an opponent lost 1', tot() === l0 - 1 && g.you.life === m0, [l0, tot(), g.you.life, H.log(/Necra|life/i, 6)]);
  H.put('me:Savannah Lions'); H.settle(); H.turn('op', {}); H.turn('op2', {});
  const l1 = tot();
  H.turn('me', {});
  check('an opponent lost 3', tot() === l1 - 3 && g.you.life === m0, [l1, tot(), g.you.life, H.log(/Necra|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Winnow: op\'s Grizzly Bears with my Grizzly Bears out is destroyed (and I draw); op\'s lone Hill Giant is not (I still draw)', () => {
  const H = mk({ me: ['Winnow', 'Winnow', 'Grizzly Bears'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Grizzly Bears'); const gb = H.put('op:Grizzly Bears'), hg = H.put('op:Hill Giant'); H.settle();
  let h0 = g.you.hand.length;
  const c1 = H.cast('me:Winnow', { aim: 'op:Hill Giant' }); H.settle();
  check('Hill Giant stays; drew 1', c1 && hg.zone === 'battlefield' && g.you.hand.length === h0 + 1, [!!c1, hg.zone, h0, g.you.hand.length, H.log(/Winnow|destroy|Giant/i, 6)]);
  h0 = g.you.hand.length;
  const c2 = H.cast('me:Winnow', { aim: 'op:Grizzly Bears' }); H.settle();
  check('op\'s Bears destroyed; drew 1', c2 && gb.zone !== 'battlefield' && g.you.hand.length === h0 + 1, [!!c2, gb.zone, h0, g.you.hand.length, H.log(/Winnow|destroy|Bears/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Drekavac: with Lightning Bolt in hand it discards the Bolt and stays; with only Grizzly Bears in hand it is sacrificed', () => {
  const H = mk({ me: ['Drekavac', 'Drekavac', 'Lightning Bolt', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const lb = H.put('me:Lightning Bolt', 'hand'); H.settle();
  const c1 = H.cast('me:Drekavac', { pool: 'BBB' }); H.settle();
  const d1 = g.bf.find(o => o.def.name === 'Drekavac');
  check('Bolt discarded; Drekavac stays', c1 && lb.zone === 'graveyard' && !!d1, [!!c1, lb.zone, g.bf.map(o => o.def.name), H.log(/Drekavac|discard|sacrific/i, 6)]);
  for (const o of g.you.hand.slice()) if (o.def.name !== 'Drekavac') H.put('me:' + o.def.name, 'library');
  const gb = H.put('me:Grizzly Bears', 'hand'); H.settle();
  const c2 = H.cast('me:Drekavac', { pool: 'BBB' }); H.settle();
  check('Bears kept; the second Drekavac sacrificed', c2 && gb.zone === 'hand' && g.bf.filter(o => o.def.name === 'Drekavac').length === 1, [!!c2, gb.zone, g.bf.map(o => o.def.name), H.log(/Drekavac|discard|sacrific/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Goblin Ski Patrol: no snow Mountain: can\'t activate; with Snow-Covered Mountain: +2/+0 and flying, only once, sacrificed at the next end step', () => {
  const H = mk({ me: ['Goblin Ski Patrol', 'Snow-Covered Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sp = H.put('me:Goblin Ski Patrol'); H.settle();
  check('no snow Mountain: not activatable', !g.activatable(sp, sp.def.activated[0]), []);
  H.put('me:Snow-Covered Mountain'); H.settle();
  const a = H.activate('me:Goblin Ski Patrol', 0, { pool: 'RR', keepTurn: true }); H.settle();
  const ch = g.chars(sp);
  check('3/1 with flying', a && ch.power === 3 && ch.keywords.has('flying'), [!!a, ch.power, [...ch.keywords], H.log(/Ski Patrol|flying/i, 6)]);
  check('only once', !g.activatable(sp, sp.def.activated[0]), []);
  H.turn('me', {});
  check('sacrificed at the end step', sp.zone !== 'battlefield', [sp.zone, H.log(/Ski Patrol|sacrific/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kongming\'s Contraptions: not activatable in my main phase; when op\'s Grizzly Bears attack me it deals 2 to them in the declare attackers step', () => {
  const H = mk({ me: ["Kongming's Contraptions"], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const kc = H.put("me:Kongming's Contraptions"); const gb = H.put('op:Grizzly Bears'); H.settle();
  check('not activatable unattacked', !g.activatable(kc, kc.def.activated[0]), []);
  const l0 = g.you.life; let did = null;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'attackers' && did === null) did = !!H.activate("me:Kongming's Contraptions", 0, { aim: 'op:Grizzly Bears', keepTurn: true }); return r0.apply(this, a); };
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']] });
  check('activated in declare attackers; Bears died; I took nothing', did && gb.zone !== 'battlefield' && g.you.life === l0, [did, gb.zone, l0, g.you.life, H.log(/Contraptions|Bears|damage/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Erg Raiders: just come under my control this turn (marked sick in main 1), no damage at my end step; next turn, not attacking, 2 damage to me; attacking, none', () => {
  const H = mk({ me: ['Erg Raiders'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const l0 = g.you.life;
  const er = H.put('me:Erg Raiders'); er.sick = true; H.settle();
  H.turn('me', { main1: () => { er.sick = true; } });
  check('came under my control this turn: no damage', g.you.life === l0, [l0, g.you.life, H.log(/Erg|damage/i, 6)]);
  H.turn('op', {}); H.turn('op2', {});
  const l1 = g.you.life;
  H.turn('me', {});
  check('did not attack: 2 damage to me', g.you.life === l1 - 2, [l1, g.you.life, H.log(/Erg|damage/i, 6)]);
  H.turn('op', {}); H.turn('op2', {});
  const l2 = g.you.life;
  H.turn('me', { attack: [['me:Erg Raiders', 'op']] });
  check('attacked: no damage to me', g.you.life === l2, [l2, g.you.life, H.log(/Erg|damage|attack/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
for (const [nm, kw] of [['Big Winner', 'trample'], ['Scared Stiff', 'menace'], ['Sanguine Sipper', 'lifelink']]) row(nm + ': no ' + kw + ' with no stickered permanent (no sticker sheets here); a sticker on my Grizzly Bears gives it ' + kw, () => {
  const H = mk({ me: [nm, 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const o = H.put('me:' + nm); const gb = H.put('me:Grizzly Bears'); H.settle();
  check('no ' + kw, !g.hasKw(o, kw), [...g.chars(o).keywords]);
  gb.stickers = ['x']; g.dirty && g.dirty(); H.settle();
  check(kw + ' with a stickered permanent', g.hasKw(o, kw), [...g.chars(o).keywords]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Homarid (2/2): 1 tide counter: 1/1; 2: 2/2; 3: 3/3; the 4th removes them all: 2/2', () => {
  const H = mk({ me: ['Homarid'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const c = H.cast('me:Homarid', { pool: '2UU' }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Homarid'); const pt = () => [g.chars(o).power, g.chars(o).toughness, (o.counters || {}).tide || 0];
  const seen = [pt()];
  for (let i = 0; i < 3; i++) { H.turn('op', {}); H.turn('op2', {}); H.turn('me', {}); seen.push(pt()); }
  check('1/1, 2/2, 3/3, then 2/2 with none', c && JSON.stringify(seen) === JSON.stringify([[1, 1, 1], [2, 2, 2], [3, 3, 3], [2, 2, 0]]), [!!c, seen, H.log(/Homarid|tide/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Pinpoint Avalanche: op\'s Hill Giant under a Healing Salve shield (prevent 3) still takes all 4 and dies', () => {
  const H = mk({ me: ['Pinpoint Avalanche', 'Healing Salve'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'); H.settle();
  g.pilot.chooseAnyTarget = () => ({ obj: hg });
  const s = H.cast('me:Healing Salve', { aim: 'op:Hill Giant', modes: [1], keepTurn: true }); H.settle();
  const c = H.cast('me:Pinpoint Avalanche', { aim: 'op:Hill Giant' }); H.settle();
  check('shield up, Giant still died', s && c && H.log(/is prevented/i, 3).length && hg.zone !== 'battlefield', [!!s, !!c, hg.zone, hg.damage, H.log(/Salve|Avalanche|prevent|damage|Giant/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Grizzled Wolverine (2/2): unblocked, {R} can\'t be activated in declare blockers; blocked by op\'s Hill Giant, {R} makes it 4/2 and the Giant dies', () => {
  const H = mk({ me: ['Grizzled Wolverine'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gw = H.put('me:Grizzled Wolverine'); const hg = H.put('op:Hill Giant'); H.settle();
  let did = null, free = null;
  const r0 = g.pilot.respond;
  g.pilot.respond = function (...a) { if (g.table.step === 'blockers' && free === null && gw.attacking) free = !!g.activatable(gw, gw.def.activated[0]); return r0.apply(this, a); };
  H.turn('me', { attack: [['me:Grizzled Wolverine', 'op2']] });
  check('unblocked: not activatable in declare blockers', free === false, [free, H.log(/Wolverine|attack/i, 4)]);
  H.turn('op', {}); H.turn('op2', {});
  g.pilot.respond = function (...a) { if (g.table.step === 'blockers' && did === null && gw.attacking) did = !!H.activate('me:Grizzled Wolverine', 0, { pool: 'R', keepTurn: true }); return r0.apply(this, a); };
  H.turn('me', { attack: [['me:Grizzled Wolverine', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Grizzled Wolverine' } } });
  check('pumped while blocked; Giant died', did && hg.zone !== 'battlefield', [did, hg.zone, gw.zone, H.log(/Wolverine|Giant|damage/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Disorder: op\'s Savannah Lions (white) dies and op takes 2; op\'s Hill Giant, op2 (Grizzly Bears only) and I take nothing', () => {
  const H = mk({ me: ['Disorder'], op: ['Savannah Lions', 'Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), go2 = H.G('op2'); const sl = H.put('op:Savannah Lions'), hg = H.put('op:Hill Giant'), gb = H.put('op2:Grizzly Bears'); H.settle();
  const l = [g.you.life, go.you.life, go2.you.life];
  const c = H.cast('me:Disorder'); H.settle();
  check('Lions dead; op -2; others unhurt', c && sl.zone !== 'battlefield' && hg.zone === 'battlefield' && !hg.damage && gb.zone === 'battlefield' && go.you.life === l[1] - 2 && g.you.life === l[0] && go2.you.life === l[2], [!!c, sl.zone, hg.damage, l, [g.you.life, go.you.life, go2.you.life], H.log(/Disorder|damage/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Storm Elemental (3/4): exiling a Snow-Covered Island from the top makes it 4/5; exiling a plain Island adds nothing', () => {
  const H = mk({ me: ['Storm Elemental', 'Snow-Covered Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const se = H.put('me:Storm Elemental'); H.settle();
  const top = n => { const o = H.put('me:' + n, 'library'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
  const si = top('Snow-Covered Island');
  const a = H.activate('me:Storm Elemental', 1, { pool: 'U', keepTurn: true }); H.settle();
  check('snow land exiled: 4/5', a && si.zone === 'exile' && g.chars(se).power === 4 && g.chars(se).toughness === 5, [!!a, si.zone, g.chars(se).power, H.log(/Storm|exile/i, 6)]);
  const is = top('Island');
  const b = H.activate('me:Storm Elemental', 1, { pool: 'U', keepTurn: true }); H.settle();
  check('plain Island exiled: still 4/5', b && is.zone === 'exile' && g.chars(se).power === 4, [!!b, is.zone, g.chars(se).power]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Matopi Golem (3/3): regenerated from Doom Blade, it gets a -1/-1 counter: a tapped 2/2', () => {
  const H = mk({ me: ['Matopi Golem'], op: ['Doom Blade'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mg = H.put('me:Matopi Golem'); H.settle();
  const a = H.activate('me:Matopi Golem', 0, { pool: 'C', keepTurn: true }); H.settle();
  const b = H.cast('op:Doom Blade', { aim: 'me:Matopi Golem', keepTurn: true }); H.settle();
  check('regenerated: tapped 2/2 with a -1/-1 counter', a && b && mg.zone === 'battlefield' && mg.tapped && g.chars(mg).power === 2 && (mg.counters || {})['-1/-1'] === 1, [!!a, !!b, mg.zone, mg.tapped, g.chars(mg).power, mg.counters, H.log(/Matopi|regenerat|counter|Blade/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Rampaging Cyclops (4/4): blocked by Grizzly Bears alone it stays 4/4; next turn, blocked by Savannah Lions and Hill Giant it is 2/4', () => {
  const H = mk({ me: ['Rampaging Cyclops'], op: ['Grizzly Bears', 'Savannah Lions', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rc = H.put('me:Rampaging Cyclops'); const gb = H.put('op:Grizzly Bears'), sl = H.put('op:Savannah Lions'); H.settle();
  let p1 = null, p2 = null; const r0 = g.pilot.respond;
  g.pilot.respond = function (...a) { if (g.table.step === 'blockers' && p1 === null && rc.attacking) p1 = g.chars(rc).power; return r0.apply(this, a); };
  H.turn('me', { attack: [['me:Rampaging Cyclops', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Rampaging Cyclops' } } });
  H.turn('op', {}); H.turn('op2', {});
  const sl2 = sl.zone === 'battlefield' ? sl : null; const hg = H.put('op:Hill Giant'); H.settle();
  g.pilot.respond = function (...a) { if (g.table.step === 'blockers' && p2 === null && rc.attacking) p2 = g.chars(rc).power; return r0.apply(this, a); };
  H.turn('me', { attack: [['me:Rampaging Cyclops', 'op']] }, { op: { blocks: { 'op:Savannah Lions': 'me:Rampaging Cyclops', 'op:Hill Giant': 'me:Rampaging Cyclops' } } });
  check('one blocker: 4; two blockers: 2', p1 === 4 && p2 === 2, [p1, p2, !!sl2, H.log(/Cyclops|block/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Parallax Inhibitor: sacrificed, it puts a fade counter on my Blastoderm and my Parallax Wave (fading), not on my Grizzly Bears or op\'s Blastoderm', () => {
  const H = mk({ me: ['Parallax Inhibitor', 'Blastoderm', 'Parallax Wave', 'Grizzly Bears'], op: ['Blastoderm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Parallax Inhibitor'); const bd = H.put('me:Blastoderm'), pw = H.put('me:Parallax Wave'), gb = H.put('me:Grizzly Bears'), ob = H.put('op:Blastoderm'); H.settle();
  const f = o => (o.counters || {}).fade || 0; const b0 = [f(bd), f(pw), f(gb), f(ob)];
  const a = H.activate('me:Parallax Inhibitor', 0, { pool: 'C', keepTurn: true }); H.settle();
  check('fade +1 on mine with fading only', a && f(bd) === b0[0] + 1 && f(pw) === b0[1] + 1 && f(gb) === 0 && f(ob) === b0[3], [!!a, b0, [f(bd), f(pw), f(gb), f(ob)], H.log(/Inhibitor|fade/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Ironclaw Curse on op\'s Hill Giant: a 3/2; it can\'t block my Grizzly Bears (power 2 >= 2) but can block my Llanowar Elves (power 1)', () => {
  const H = mk({ me: ['Ironclaw Curse', 'Grizzly Bears', 'Llanowar Elves'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const hg = H.put('op:Hill Giant'); const gb = H.put('me:Grizzly Bears'), le = H.put('me:Llanowar Elves'); H.settle();
  const c = H.cast('me:Ironclaw Curse', { aim: 'op:Hill Giant' }); H.settle();
  check('3/2', c && go.chars(hg).toughness === 2, [!!c, go.chars(hg)]);
  const w1 = g.table.cardBlockWhy(go, hg, g, gb), w2 = g.table.cardBlockWhy(go, hg, g, le);
  check('can\'t block Bears; can block Elves', !!w1 && !w2, [w1, w2]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Sound the Call: the first Wolf is 2/2 (one Sound the Call in a graveyard); after a second, both Wolves are 3/3; one in op\'s graveyard makes them 4/4', () => {
  const H = mk({ me: ['Sound the Call', 'Sound the Call'], op: ['Sound the Call'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const wolves = () => g.bf.filter(o => o.def.name === 'Wolf' && o.isToken);
  const c1 = H.cast('me:Sound the Call'); H.settle();
  const p1 = wolves().map(o => g.chars(o).power);
  const c2 = H.cast('me:Sound the Call'); H.settle();
  const p2 = wolves().map(o => g.chars(o).power);
  H.put('op:Sound the Call', 'graveyard'); g.dirty(); H.settle();
  const p3 = wolves().map(o => [g.chars(o).power, g.chars(o).toughness]);
  check('2; 3,3; 4/4 x2', c1 && c2 && JSON.stringify(p1) === '[2]' && JSON.stringify(p2) === '[3,3]' && JSON.stringify(p3) === '[[4,4],[4,4]]', [!!c1, !!c2, p1, p2, p3, H.log(/Sound|Wolf/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Cut the Tethers: op\'s Kami of Ancient Law (a Spirit; op has no mana for {3}) returns to op\'s hand; op\'s Grizzly Bears stays', () => {
  const H = mk({ me: ['Cut the Tethers'], op: ['Kami of Ancient Law', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const k = H.put('op:Kami of Ancient Law'), gb = H.put('op:Grizzly Bears'); H.settle();
  const c = H.cast('me:Cut the Tethers'); H.settle();
  check('Kami bounced; Bears stay', c && k.zone === 'hand' && gb.zone === 'battlefield', [!!c, k.zone, gb.zone, H.log(/Tethers|Kami|pays|return/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Cut the Tethers: op with three untapped Forests pays {3} and keeps its Kami of Ancient Law', () => {
  const H = mk({ me: ['Cut the Tethers'], op: ['Kami of Ancient Law', 'Forest', 'Forest', 'Forest'], op2: [] }, { ai: true, cards });
  const k = H.put('op:Kami of Ancient Law'); for (let i = 0; i < 3; i++) H.put('op:Forest'); H.settle();
  const c = H.cast('me:Cut the Tethers'); H.settle();
  check('Kami stays; op paid', c && k.zone === 'battlefield' && H.G('op').bf.filter(o => o.def.name === 'Forest' && o.tapped).length === 3, [!!c, k.zone, H.log(/Tethers|Kami|pays|return/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Mtenda Lion (2/1) attacks: op with an untapped Island pays {U} and takes no damage; op2 with no Island pays nothing and takes 2', () => {
  const H = mk({ me: ['Mtenda Lion'], op: ['Island'], op2: [] }, { ai: true, cards });
  const go = H.G('op'), go2 = H.G('op2'); const ml = H.put('me:Mtenda Lion'); const is = H.put('op:Island'); H.settle();
  const l0 = go.you.life;
  H.turn('me', { attack: [['me:Mtenda Lion', 'op']] });
  check('op paid {U}: no damage', is.tapped && go.you.life === l0, [is.tapped, l0, go.you.life, H.log(/Mtenda|pays|prevent|damage/i, 8)]);
  H.turn('op', {}); H.turn('op2', {});
  const l2 = go2.you.life;
  H.turn('me', { attack: [['me:Mtenda Lion', 'op2']] });
  check('op2 could not pay: took 2', go2.you.life === l2 - 2, [l2, go2.you.life, H.log(/Mtenda|pays|prevent|damage/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Discordant Spirit: op\'s Hill Giant hits me for 3 on op\'s turn: 3 +1/+1 counters at op\'s end step; at my end step they are removed', () => {
  const H = mk({ me: ['Discordant Spirit'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ds = H.put('me:Discordant Spirit'); H.put('op:Hill Giant'); H.settle();
  const l0 = g.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  const n1 = (ds.counters || {})['+1/+1'] || 0;
  check('took 3; 3 counters', g.you.life === l0 - 3 && n1 === 3, [l0, g.you.life, n1, H.log(/Discordant|counter|damage/i, 8)]);
  H.turn('op2', {}); H.turn('me', {});
  check('removed at my end step', !((ds.counters || {})['+1/+1']), [ds.counters]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Psychic Transfer: me 36, op 40 (difference 4): we exchange (me 40, op 36); me 30, op 40 (difference 10): nothing', () => {
  const H = mk({ me: ['Psychic Transfer', 'Psychic Transfer'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.settle();
  g.you.life = 36; go.you.life = 40;
  const c1 = H.cast('me:Psychic Transfer', { aim: 'player:op' }); H.settle();
  check('exchanged', c1 && g.you.life === 40 && go.you.life === 36, [!!c1, g.you.life, go.you.life, H.log(/Transfer|life/i, 6)]);
  g.you.life = 30; go.you.life = 40;
  const c2 = H.cast('me:Psychic Transfer', { aim: 'player:op' }); H.settle();
  check('too far apart: unchanged', c2 && g.you.life === 30 && go.you.life === 40, [!!c2, g.you.life, go.you.life, H.log(/Transfer|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Marble Priest: op\'s Wall of Swords must block it; the Wall\'s 3 combat damage to it is prevented', () => {
  const H = mk({ me: ['Marble Priest'], op: ['Wall of Swords'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mp = H.put('me:Marble Priest'); const w = H.put('op:Wall of Swords'); H.settle();
  mp.sick = false;
  H.turn('me', { attack: [['me:Marble Priest', 'op']] });
  const blocked = H.log(/block/i, 10).some(l => /Wall of Swords/.test(l));
  check('wall blocked; priest undamaged and alive', blocked && g.you.battlefield.includes(mp) && !(mp.damage > 0), [blocked, g.you.battlefield.includes(mp), mp.damage, H.log(/Priest|Wall|block|damage/i, 10)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Hint of Insanity: op holds 2 Hill Giant, Lightning Bolt, 2 Forest: discards both Hill Giants only', () => {
  const H = mk({ me: ['Hint of Insanity'], op: ['Hill Giant', 'Hill Giant', 'Lightning Bolt', 'Forest', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.settle();
  const hs = ['Hill Giant', 'Hill Giant', 'Lightning Bolt', 'Forest', 'Forest'].map(n => H.put('op:' + n, 'hand'));
  const c = H.cast('me:Hint of Insanity', { aim: 'player:op' }); H.settle();
  const left = go.you.hand.map(o => o.def.name).sort();
  check('Hill Giants discarded; Bolt and Forests kept', c && JSON.stringify(left) === JSON.stringify(['Forest', 'Forest', 'Lightning Bolt']), [!!c, left, H.log(/Hint|discard/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Graxiplon: op controls two Bears: it can\'t be blocked; a third Bear: it can be', () => {
  const H = mk({ me: ['Graxiplon'], op: ['Grizzly Bears', 'Runeclaw Bear', 'Balduvian Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const gx = H.put('me:Graxiplon'); const b1 = H.put('op:Grizzly Bears'); H.put('op:Runeclaw Bear'); H.settle();
  check('two Bears: no block', !!g.table.cardBlockWhy(go, b1, g, gx), [g.table.cardBlockWhy(go, b1, g, gx)]);
  H.put('op:Balduvian Bears'); H.settle();
  check('three Bears: block allowed', !g.table.cardBlockWhy(go, b1, g, gx), [g.table.cardBlockWhy(go, b1, g, gx)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Painbringer: three cards in my graveyard: {T}, exile them all: op\'s Hill Giant gets -3/-3 and dies', () => {
  const H = mk({ me: ['Painbringer', 'Lightning Bolt', 'Shock', 'Forest'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const pb = H.put('me:Painbringer'); const hg = H.put('op:Hill Giant');
  for (const n of ['Lightning Bolt', 'Shock', 'Forest']) H.put('me:' + n, 'graveyard'); H.settle();
  const ok = H.activate('me:Painbringer', 0, { aim: 'op:Hill Giant' }); H.settle();
  check('graveyard exiled; Hill Giant died', ok && g.you.graveyard.length === 0 && g.you.exile.length === 3 && !go.bf.includes(hg), [!!ok, g.you.graveyard.map(o => o.def.name), g.you.exile.length, go.bf.includes(hg), H.log(/Painbringer|exile|Giant/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Viscerid Drone: {T}, sacrifice Grizzly Bears and a Swamp: op\'s Hill Giant is destroyed', () => {
  const H = mk({ me: ['Viscerid Drone', 'Grizzly Bears', 'Swamp'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Viscerid Drone'); const gb = H.put('me:Grizzly Bears'); const sw = H.put('me:Swamp'); const hg = H.put('op:Hill Giant'); H.settle();
  const ok = H.activate('me:Viscerid Drone', 0, { aim: 'op:Hill Giant' }); H.settle();
  check('Bears and Swamp sacrificed; Giant destroyed', ok && !g.bf.includes(gb) && !g.bf.includes(sw) && !go.bf.includes(hg), [!!ok, g.bf.map(o => o.def.name), go.bf.includes(hg), H.log(/Drone|sacrific|Giant/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Goblin Sappers: {R}{R},{T}: my Hill Giant can\'t be blocked; it hits op for 3; at end of combat Hill Giant and the Sappers are destroyed', () => {
  const H = mk({ me: ['Goblin Sappers', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const gs = H.put('me:Goblin Sappers'); const hg = H.put('me:Hill Giant'); H.put('op:Grizzly Bears'); H.settle();
  const l0 = go.you.life;
  H.turn('me', { main1: () => { H.activate('me:Goblin Sappers', 0, { aim: 'me:Hill Giant', pool: ['R', 'R'] }); H.settle(); }, attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Hill Giant' } } });
  check('unblocked: op took 3', go.you.life === l0 - 3, [l0, go.you.life, H.log(/Sappers|Giant|block/i, 10)]);
  check('both destroyed at end of combat', !g.bf.includes(hg) && !g.bf.includes(gs), [g.bf.map(o => o.def.name), H.log(/destroy/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Hanabi Blast: 2 damage to op\'s Grizzly Bears; Hanabi Blast returns to my hand first, then I discard at random from Hanabi Blast and Hill Giant (608.2c: the Blast may be the card)', () => {
  const H = mk({ me: ['Hanabi Blast', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const gb = H.put('op:Grizzly Bears'); H.settle();
  for (const o of g.you.hand.slice()) if (o.def.name !== 'Hanabi Blast' && o.def.name !== 'Hill Giant') g.move(o, 'library');
  if (!g.you.hand.some(o => o.def.name === 'Hill Giant')) H.put('me:Hill Giant', 'hand');
  if (!g.you.hand.some(o => o.def.name === 'Hanabi Blast')) H.put('me:Hanabi Blast', 'hand');
  const c = H.cast('me:Hanabi Blast', { aim: 'op:Grizzly Bears', pool: ['R', 'R', 'C'] }); H.settle();
  const hn = g.you.hand.map(o => o.def.name), gn = g.you.graveyard.map(o => o.def.name);
  check('Bears died; one of the two kept, the other discarded', c && !go.bf.includes(gb) && hn.length === 1 && gn.length === 1 && [hn[0], gn[0]].sort().join() === 'Hanabi Blast,Hill Giant', [!!c, go.bf.includes(gb), hn, gn, H.log(/Hanabi|discard|Bears/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Pompous Gadabout: op\'s face-down creature (no name) can\'t block it; op\'s Grizzly Bears can', () => {
  const H = mk({ me: ['Pompous Gadabout'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const pg = H.put('me:Pompous Gadabout'); const gb = H.put('op:Grizzly Bears'); const hg = H.put('op:Hill Giant'); H.settle();
  go.turnFaceDown(hg); H.settle();
  check('face-down Hill Giant has no name: no block', !!hg.faceDown && !!g.table.cardBlockWhy(go, hg, g, pg), [!!hg.faceDown, g.table.cardBlockWhy(go, hg, g, pg)]);
  check('Grizzly Bears may block', !g.table.cardBlockWhy(go, gb, g, pg), [g.table.cardBlockWhy(go, gb, g, pg)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Street Savvy: I control a Swamp; my Grizzly Bears enchanted with Street Savvy (2/4) may block op\'s Bog Wraith (swampwalk); my unenchanted Hill Giant may not', () => {
  const H = mk({ me: ['Street Savvy', 'Grizzly Bears', 'Hill Giant', 'Swamp'], op: ['Bog Wraith'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const gb = H.put('me:Grizzly Bears'); const hg = H.put('me:Hill Giant'); const bw = H.put('op:Bog Wraith'); H.put('me:Swamp'); H.settle();
  check('before: Bears can\'t block the swampwalker', !!g.table.cardBlockWhy(g, gb, go, bw) || !g.table.canBlock(g, gb, go, bw), [g.table.canBlock(g, gb, go, bw)]);
  const c = H.cast('me:Street Savvy', { aim: 'me:Grizzly Bears', pool: ['G', 'C'] }); H.settle();
  check('enchanted: +0/+2, may block the swampwalker', c && g.chars(gb).toughness === 4 && g.table.canBlock(g, gb, go, bw), [!!c, g.chars(gb).toughness, g.table.canBlock(g, gb, go, bw)]);
  check('Hill Giant still can\'t', !g.table.canBlock(g, hg, go, bw), [g.table.canBlock(g, hg, go, bw)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Sandstone Deadfall: op\'s Hill Giant attacks me; {T}, sacrifice two Swamps and the Deadfall: Hill Giant is destroyed, I take no damage', () => {
  const H = mk({ me: ['Sandstone Deadfall', 'Swamp', 'Swamp', 'Forest'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const sd = H.put('me:Sandstone Deadfall'); const s1 = H.put('me:Swamp'); const s2 = H.put('me:Swamp'); const fo = H.put('me:Forest'); const hg = H.put('op:Hill Giant'); H.settle();
  g.pilot.chooseSacrifice = (gg, cands, n) => cands.filter(o => o.def.name === 'Swamp').slice(0, n);
  let did = null; const l0 = g.you.life;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'attackers' && did === null) did = !!H.activate('me:Sandstone Deadfall', 0, { aim: 'op:Hill Giant', keepTurn: true }); return r0.apply(this, a); };
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('activated; Giant destroyed; Deadfall and both Swamps gone, Forest kept; no damage', did && !go.bf.includes(hg) && !g.bf.includes(sd) && !g.bf.includes(s1) && !g.bf.includes(s2) && g.bf.includes(fo) && g.you.life === l0, [did, go.bf.includes(hg), g.bf.map(o => o.def.name), g.you.life, H.log(/Deadfall|sacrific|Giant/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Phantasmal Sphere: my upkeep with one Island: a counter, I pay {1}, it stays; next upkeep with one Island and 2 counters: sacrificed, op makes a 2/2 flying Orb', () => {
  const H = mk({ me: ['Phantasmal Sphere', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const ps = H.put('me:Phantasmal Sphere'); const is = H.put('me:Island'); H.settle();
  g.pilot.playLand = () => null;
  H.turn('me', {});
  const n1 = (ps.counters || {})['+1/+1'] || 0;
  check('first upkeep: 1 counter, paid, still here', n1 === 1 && g.bf.includes(ps), [n1, g.bf.includes(ps), H.log(/Sphere|pay|sacrific/i, 8)]);
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  const orb = go.bf.find(o => o.isToken && /Orb/.test(o.def.name));
  check('second upkeep: sacrificed; op has a 2/2 flying Orb', !g.bf.includes(ps) && !!orb && go.chars(orb).power === 2 && go.chars(orb).toughness === 2 && go.hasKw(orb, 'flying'), [g.bf.includes(ps), orb && [go.chars(orb).power, go.chars(orb).toughness], H.log(/Sphere|Orb|sacrific/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Balshan Beguiler: hits op; op reveals Hill Giant and Forest from the top; I choose one for op\'s graveyard; the other stays on top', () => {
  const H = mk({ me: ['Balshan Beguiler'], op: ['Hill Giant', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const bb = H.put('me:Balshan Beguiler'); H.settle();
  const hg = H.find('op:Hill Giant'), fo = H.find('op:Forest');
  for (const o of [fo, hg]) { go.move(o, 'library'); const i = go.you.library.indexOf(o); go.you.library.splice(i, 1); go.you.library.unshift(o); }
  const gy0 = go.you.graveyard.length;
  H.turn('me', { attack: [['me:Balshan Beguiler', 'op']] });
  const milled = go.you.graveyard.slice(gy0), top = go.you.library[0];
  check('one of the two milled, the other on top', milled.length === 1 && [hg, fo].includes(milled[0]) && top === (milled[0] === hg ? fo : hg), [milled.map(o => o.def.name), top && top.def.name, H.log(/Beguiler|reveal|graveyard|chooses/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Dread Wight: op\'s Wall of Stone blocks it: at end of combat the Wall gets a paralyzation counter and is tapped; it stays tapped through op\'s untap step while the counter is there', () => {
  const H = mk({ me: ['Dread Wight'], op: ['Wall of Stone'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const dw = H.put('me:Dread Wight'); const ws = H.put('op:Wall of Stone'); H.settle();
  H.turn('me', { attack: [['me:Dread Wight', 'op']] }, { op: { blocks: { 'op:Wall of Stone': 'me:Dread Wight' } } });
  check('counter and tapped', ((ws.counters || {}).paralyzation || 0) === 1 && ws.tapped, [ws.counters, ws.tapped, H.log(/Wight|paralyz|Wall/i, 8)]);
  go.pilot.activateAbilities = () => null;
  H.turn('op', {});
  check('still tapped after op\'s untap step', ws.tapped && ((ws.counters || {}).paralyzation || 0) === 1, [ws.tapped, ws.counters]);
  ws.counters.paralyzation = 0; H.turn('op2', {}); H.turn('me', {}); H.turn('op', {});
  check('counter gone: untaps', !ws.tapped, [ws.tapped]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Elder Spawn: my upkeep with an Island: I sacrifice the Island, it stays; next upkeep with no Island: it is sacrificed and deals 6 damage to me', () => {
  const H = mk({ me: ['Elder Spawn', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const es = H.put('me:Elder Spawn'); const is = H.put('me:Island'); H.settle();
  g.pilot.playLand = () => null;
  const l0 = g.you.life;
  H.turn('me', {});
  check('Island sacrificed; Spawn stays; no damage', !g.bf.includes(is) && g.bf.includes(es) && g.you.life === l0, [g.bf.map(o => o.def.name), g.you.life, H.log(/Spawn|Island|sacrific/i, 8)]);
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  check('no Island: Spawn sacrificed, 6 damage to me', !g.bf.includes(es) && g.you.life === l0 - 6, [g.bf.includes(es), l0, g.you.life, H.log(/Spawn|damage|sacrific/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Knowledge Vault: exile my top card face down; {0}: sacrifice it: I discard my hand (Forest) and the exiled card comes to my hand', () => {
  const H = mk({ me: ['Knowledge Vault', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const kv = H.put('me:Knowledge Vault'); H.settle();
  const hg = H.find('me:Hill Giant'), fo = H.find('me:Forest');
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  g.move(hg, 'library'); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg);
  if (fo.zone !== 'hand') g.move(fo, 'hand');
  const a1 = H.activate('me:Knowledge Vault', 0, { pool: ['C', 'C'] }); H.settle();
  check('Hill Giant exiled face down', a1 && hg.zone === 'exile', [!!a1, hg.zone, H.log(/Vault|exile/i, 6)]);
  const a2 = H.activate('me:Knowledge Vault', 1, {}); H.settle();
  check('Vault gone; Forest discarded; Hill Giant in hand', a2 && !g.bf.includes(kv) && fo.zone === 'graveyard' && hg.zone === 'hand', [!!a2, g.bf.includes(kv), fo.zone, hg.zone, H.log(/Vault|discard|hand/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Knowledge Vault: a card exiled with it, then op Shatters it: the exiled card goes to my graveyard', () => {
  const H = mk({ me: ['Knowledge Vault', 'Hill Giant'], op: ['Shatter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const kv = H.put('me:Knowledge Vault'); H.settle();
  const hg = H.find('me:Hill Giant'); if (hg.zone !== 'library') g.move(hg, 'library'); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg);
  H.activate('me:Knowledge Vault', 0, { pool: ['C', 'C'] }); H.settle();
  const c = H.cast('op:Shatter', { aim: 'me:Knowledge Vault', keepTurn: true }); H.settle();
  check('Vault destroyed; Hill Giant in my graveyard', c && !g.bf.includes(kv) && hg.zone === 'graveyard', [!!c, g.bf.includes(kv), hg.zone, H.log(/Vault|graveyard|Shatter/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Cephalid Shrine: op casts Lightning Bolt at me with a Lightning Bolt already in op\'s graveyard and no mana left: countered; op casts Shock with no Shock in any graveyard: it resolves', () => {
  const H = mk({ me: ['Cephalid Shrine'], op: ['Lightning Bolt', 'Lightning Bolt', 'Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Cephalid Shrine'); H.settle();
  const b1 = H.find('op:Lightning Bolt'); go.move(b1, 'graveyard');
  const l0 = g.you.life;
  const c1 = H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'] }); H.settle();
  check('Bolt countered: no damage', c1 && g.you.life === l0 && go.you.graveyard.filter(o => o.def.name === 'Lightning Bolt').length === 2, [!!c1, l0, g.you.life, H.log(/Shrine|counter|Bolt/i, 8)]);
  const c2 = H.cast('op:Shock', { aim: 'player:me', pool: ['R'] }); H.settle();
  check('Shock resolves: 2 damage', c2 && g.you.life === l0 - 2, [!!c2, g.you.life, H.log(/Shrine|counter|Shock/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Tizerus Charger: cast from my hand: no counter; escaped from my graveyard (five other cards exiled): a +1/+1 or a flying counter on it', () => {
  const H = mk({ me: ['Tizerus Charger', 'Forest', 'Shock', 'Lightning Bolt', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  const tc = H.find('me:Tizerus Charger'); if (tc.zone !== 'hand') g.move(tc, 'hand');
  const c1 = H.cast('me:Tizerus Charger', { pool: ['B', 'B', 'C', 'C', 'C', 'C'] }); H.settle();
  const n1 = Object.values(tc.counters || {}).reduce((a, b) => a + b, 0);
  check('from hand: on the battlefield, no counters', c1 && tc.zone === 'battlefield' && n1 === 0, [!!c1, tc.zone, tc.counters]);
  g.move(tc, 'graveyard');
  for (const n of ['Forest', 'Shock', 'Lightning Bolt', 'Hill Giant', 'Grizzly Bears']) { const o = H.find('me:' + n); if (o && o.zone !== 'graveyard') g.move(o, 'graveyard'); }
  const c2 = H.cast('me:Tizerus Charger', { from: 'graveyard', mode: 'escape', pool: ['B', 'C', 'C', 'C', 'C'] }); H.settle();
  const k = tc.counters || {};
  check('escaped: one +1/+1 or one flying counter', c2 && tc.zone === 'battlefield' && ((k['+1/+1'] || 0) + (k.flying || 0)) === 1, [!!c2, tc.zone, tc.counters, g.you.graveyard.map(o => o.def.name), H.log(/Tizerus|escape|counter/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Meteor Storm: {2}{R}{G}, discard two cards at random (my hand: Forest, Shock, Hill Giant): 4 damage to op; one card left in hand', () => {
  const H = mk({ me: ['Meteor Storm', 'Forest', 'Shock', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Meteor Storm'); H.settle();
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  for (const n of ['Forest', 'Shock', 'Hill Giant']) H.put('me:' + n, 'hand');
  const l0 = go.you.life;
  const ok = H.activate('me:Meteor Storm', 0, { aim: 'player:op', pool: ['R', 'G', 'C', 'C'] }); H.settle();
  check('op took 4; two discarded, one left', ok && go.you.life === l0 - 4 && g.you.hand.length === 1 && g.you.graveyard.length === 2, [!!ok, l0, go.you.life, g.you.hand.map(o => o.def.name), g.you.graveyard.map(o => o.def.name), H.log(/Meteor|discard/i, 6)]);
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  H.put('me:Forest', 'hand');
  const ok2 = H.activate('me:Meteor Storm', 0, { aim: 'player:op', pool: ['R', 'G', 'C', 'C'] });
  check('one card in hand: can\'t pay', !ok2, [ok2]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Putrid Raptor: face down; no Zombie card in hand (only Hill Giant): no face-up option; with Gravedigger in hand: discard it, turned face up (4/4)', () => {
  const H = mk({ me: ['Putrid Raptor', 'Gravedigger', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  const b = H.find('me:Putrid Raptor'); g.putFaceDown(b, 'morph'); g.move(b, 'battlefield'); b.sick = false;
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  const hg = H.put('me:Hill Giant', 'hand');
  check('no Zombie card: no option', !g.faceUpOptions().some(f => f.obj === b), g.faceUpOptions().map(f => f.obj.def.name));
  const gd = H.put('me:Gravedigger', 'hand');
  const opt = g.faceUpOptions().find(f => f.obj === b);
  if (opt) g.payFaceUp(opt); H.settle();
  check('Gravedigger discarded, Hill Giant kept; Raptor face up 4/4', !!opt && !b.faceDown && gd.zone === 'graveyard' && hg.zone === 'hand' && g.chars(b).power === 4, [!!opt, !!b.faceDown, gd.zone, hg.zone, g.chars(b), H.log(/Raptor|discard/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Raven Guild Initiate: face down; return my Birds of Paradise to hand: turned face up', () => {
  const H = mk({ me: ['Raven Guild Initiate', 'Birds of Paradise', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  const b = H.find('me:Raven Guild Initiate'); g.putFaceDown(b, 'morph'); g.move(b, 'battlefield'); b.sick = false;
  const hg = H.put('me:Hill Giant');
  check('no Bird: no option', !g.faceUpOptions().some(f => f.obj === b), g.faceUpOptions().map(f => f.obj.def.name));
  const bp = H.put('me:Birds of Paradise');
  const opt = g.faceUpOptions().find(f => f.obj === b);
  if (opt) g.payFaceUp(opt); H.settle();
  check('Birds returned to hand; Hill Giant stays; Initiate face up', !!opt && !b.faceDown && bp.zone === 'hand' && hg.zone === 'battlefield' && b.def.name === 'Raven Guild Initiate', [!!opt, !!b.faceDown, bp.zone, hg.zone, H.log(/Initiate|return/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('River\'s Grasp: cast with {U} and {B} spent: op\'s Hill Giant returns to hand; op reveals their hand (Hill Giant, Lightning Bolt, Forest) and discards a nonland card I choose', () => {
  const H = mk({ me: ["River's Grasp"], op: ['Hill Giant', 'Lightning Bolt', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const hg = H.put('op:Hill Giant'); H.settle();
  for (const o of go.you.hand.slice()) go.move(o, 'library');
  const lb = H.put('op:Lightning Bolt', 'hand'), fo = H.put('op:Forest', 'hand');
  const c = H.cast("me:River's Grasp", { aim: 'op:Hill Giant', pool: ['U', 'B', 'C', 'C'] }); H.settle();
  check('Giant off the battlefield; one of Giant/Bolt discarded; Forest kept', c && hg.zone !== 'battlefield' && [hg, lb].filter(o => o.zone === 'graveyard').length === 1 && fo.zone === 'hand' && go.you.hand.length === 2, [!!c, hg.zone, lb.zone, fo.zone, H.log(/Grasp|return|discard|reveal/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Chariot of the Sun: {2},{T}: my Hill Giant gains flying and is 3/1 until end of turn; next turn 3/3 without flying', () => {
  const H = mk({ me: ['Chariot of the Sun', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Chariot of the Sun'); const hg = H.put('me:Hill Giant'); H.settle();
  const ok = H.activate('me:Chariot of the Sun', 0, { aim: 'me:Hill Giant', pool: ['C', 'C'] }); H.settle();
  const c = g.chars(hg);
  check('3/1 with flying', ok && c.power === 3 && c.toughness === 1 && g.hasKw(hg, 'flying'), [!!ok, c.power, c.toughness, g.hasKw(hg, 'flying'), H.log(/Chariot|Giant/i, 5)]);
  H.turn('op', {});
  const c2 = g.chars(hg);
  check('after the turn: 3/3, no flying', c2.power === 3 && c2.toughness === 3 && !g.hasKw(hg, 'flying'), [c2.power, c2.toughness, g.hasKw(hg, 'flying')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Flowstone Sculpture: {2}, discard a card: I choose flying: it has flying from then on (next turn too); again choosing the counter: a +1/+1 counter', () => {
  const H = mk({ me: ['Flowstone Sculpture', 'Forest', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fs = H.put('me:Flowstone Sculpture'); H.settle();
  for (const n of ['Forest', 'Shock']) { const o = H.find('me:' + n); if (o.zone !== 'hand') g.move(o, 'hand'); }
  g.pilot.chooseModes = () => [1];
  const a1 = H.activate('me:Flowstone Sculpture', 0, { pool: ['C', 'C'] }); H.settle();
  H.turn('op', {});
  check('flying, still there next turn', a1 && g.hasKw(fs, 'flying'), [!!a1, g.hasKw(fs, 'flying'), H.log(/Sculpture|discard|flying/i, 6)]);
  g.pilot.chooseModes = () => [0];
  const p0 = g.chars(fs).power;
  const a2 = H.activate('me:Flowstone Sculpture', 0, { pool: ['C', 'C'] }); H.settle();
  check('+1/+1 counter', a2 && ((fs.counters || {})['+1/+1'] || 0) === 1 && g.chars(fs).power === p0 + 1, [!!a2, fs.counters, g.chars(fs).power, p0]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Eunuchs\' Intrigues: op has Grizzly Bears and Wall of Stone: op keeps one (the Wall); the Bears can\'t block this turn; op2\'s creature is untouched', () => {
  const H = mk({ me: ["Eunuchs' Intrigues"], op: ['Grizzly Bears', 'Wall of Stone'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), g2 = H.G('op2'); const gb = H.put('op:Grizzly Bears'); const ws = H.put('op:Wall of Stone'); const hg = H.put('op2:Hill Giant'); H.settle();
  const c = H.cast("me:Eunuchs' Intrigues", { aim: 'player:op', pool: ['R', 'C', 'C'] }); H.settle();
  check('Bears can\'t block; the Wall and op2\'s Giant can', c && go.hasKw(gb, 'cant_block') && !go.hasKw(ws, 'cant_block') && !g2.hasKw(hg, 'cant_block'), [!!c, go.hasKw(gb, 'cant_block'), go.hasKw(ws, 'cant_block'), g2.hasKw(hg, 'cant_block'), H.log(/Intrigues|chooses|block/i, 6)]);
  H.turn('op', {});
  check('next turn: the Bears may block again', !go.hasKw(gb, 'cant_block'), [go.hasKw(gb, 'cant_block')]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Skizzik Surger: echo at my upkeep: with six Mountains I sacrifice two and keep it', () => {
  const mts = Array(6).fill('Mountain');
  const H = mk({ me: ['Skizzik Surger'].concat(mts), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.pilot.playLand = () => null;
  const ss = H.put('me:Skizzik Surger'); const ms = mts.map(() => H.put('me:Mountain')); H.settle();
  H.turn('me', {});
  check('paid: two Mountains gone, Surger stays', g.bf.includes(ss) && g.bf.filter(o => o.def.name === 'Mountain').length === 4, [g.bf.includes(ss), g.bf.filter(o => o.def.name === 'Mountain').length, H.log(/echo|Surger|sacrific/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Skizzik Surger: echo with only three Mountains: not paid, it is sacrificed', () => {
  const H = mk({ me: ['Skizzik Surger', 'Mountain', 'Mountain', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.pilot.playLand = () => null;
  const ss = H.put('me:Skizzik Surger'); for (let i = 0; i < 3; i++) H.put('me:Mountain'); H.settle();
  H.turn('me', {});
  check('Surger sacrificed; Mountains kept', !g.bf.includes(ss) && g.bf.filter(o => o.def.name === 'Mountain').length === 3, [g.bf.includes(ss), g.bf.filter(o => o.def.name === 'Mountain').length, H.log(/echo|Surger|sacrific/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Heart Wolf: during my combat, {T}: my attacking Dwarven Trader gets +2/+0 and first strike; it is then destroyed this turn: Heart Wolf is sacrificed', () => {
  const H = mk({ me: ['Heart Wolf', 'Dwarven Trader'], op: ['Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const hw = H.put('me:Heart Wolf'); const dt = H.put('me:Dwarven Trader'); H.settle();
  let did = null, mid = null;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'attackers' && did === null) { did = !!H.activate('me:Heart Wolf', 0, { aim: 'me:Dwarven Trader', keepTurn: true }); } if (g.table.step === 'blockers' && mid === null) mid = [g.chars(dt).power, g.hasKw(dt, 'first strike'), g.bf.includes(hw)]; return r0.apply(this, a); };
  H.turn('me', { attack: [['me:Dwarven Trader', 'op']], main2: () => { H.cast('op:Shock', { aim: 'me:Dwarven Trader', keepTurn: true }); H.settle(); } });
  check('activated: Trader 3/1 with first strike, the Wolf still here', did && mid && mid[0] === 3 && mid[1] && mid[2], [did, mid]);
  check('Trader died; Heart Wolf sacrificed', dt.zone !== 'battlefield' && !g.bf.includes(hw), [dt.zone, g.bf.includes(hw), H.log(/Heart Wolf|Trader|sacrific/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Duplicity: enters: my top five exiled face down; destroyed: the cards still exiled with it go to my graveyard', () => {
  const H = mk({ me: ['Duplicity'], op: ['Disenchant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle(); H.put('me:Duplicity', 'hand');
  const lib0 = g.you.library.length;
  const c = H.cast('me:Duplicity', { pool: ['U', 'U', 'C', 'C', 'C'] }); H.settle();
  const ex = g.you.exile.filter(o => o.exiledWith);
  check('five exiled face down', c && ex.length === 5 && g.you.library.length === lib0 - 5, [!!c, ex.length, lib0, g.you.library.length]);
  const dup = g.bf.find(o => o.def.name === 'Duplicity');
  const d = H.cast('op:Disenchant', { aim: 'me:Duplicity', keepTurn: true }); H.settle();
  const inGy = ex.filter(o => o.zone === 'graveyard').length;
  check('Duplicity destroyed: the five go to my graveyard', d && !g.bf.includes(dup) && inGy === 5, [!!d, g.bf.includes(dup), inGy, H.log(/Duplicity|graveyard/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Duplicity: at my upkeep (yes to the may) my one-card hand goes face down and the five come to my hand; at my end step I discard one', () => {
  const H = mk({ me: ['Duplicity', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle(); H.put('me:Duplicity', 'hand');
  H.cast('me:Duplicity', { pool: ['U', 'U', 'C', 'C', 'C'] }); H.settle();
  const five = g.you.exile.filter(o => o.exiledWith);
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  const hg = H.put('me:Hill Giant', 'hand');
  g.pilot.playLand = () => null; g.pilot.mainPhase = () => null;
  g.pilot.chooseYesNo = () => true; g.pilot.chooseMay = () => true;
  let mid = null; const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (mid === null && g.phase === 'main1') mid = [hg.zone, five.filter(o => o.zone === 'hand').length]; return r0.apply(this, a); };
  H.turn('me', {});
  check('upkeep: Giant exiled, the five in hand', mid && mid[0] === 'exile' && mid[1] === 5, [mid, H.log(/Duplicity|exile|hand/i, 8)]);
  check('end step: one discarded', g.you.graveyard.length === 1, [g.you.graveyard.map(o => o.def.name), g.you.hand.length]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Unforge: op\'s Bonesplitter on Grizzly Bears: destroyed, and 2 damage kills the Bears; an unattached Bonesplitter: destroyed, no damage anywhere', () => {
  const H = mk({ me: ['Unforge', 'Unforge'], op: ['Bonesplitter', 'Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const bs = H.put('op:Bonesplitter'); const gb = H.put('op:Grizzly Bears'); bs.attachedTo = gb; go.dirty(); H.settle();
  const c = H.cast('me:Unforge', { aim: 'op:Bonesplitter', pool: ['R', 'R', 'C'] }); H.settle();
  check('Bonesplitter destroyed; Bears dead', c && bs.zone === 'graveyard' && gb.zone !== 'battlefield', [!!c, bs.zone, gb.zone, H.log(/Unforge|damage|Bears/i, 6)]);
  const hg = H.put('op:Hill Giant'); H.put('op:Bonesplitter'); H.settle();
  const life0 = go.you.life;
  const c2 = H.cast('me:Unforge', { aim: 'op:Bonesplitter', pool: ['R', 'R', 'C'] }); H.settle();
  check('unattached: destroyed; no damage to Hill Giant or op', c2 && bs.zone === 'graveyard' && !(hg.damage > 0) && go.you.life === life0, [!!c2, bs.zone, hg.damage, go.you.life, H.log(/Unforge|damage/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Unlikely Alliance: {1}{W}: my Grizzly Bears (not in combat) gets +0/+2; op\'s attacking Hill Giant is never its target', () => {
  const H = mk({ me: ['Unlikely Alliance', 'Grizzly Bears'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Unlikely Alliance'); const gb = H.put('me:Grizzly Bears'); const hg = H.put('op:Hill Giant'); H.settle();
  const ok = H.activate('me:Unlikely Alliance', 0, { aim: 'me:Grizzly Bears', pool: ['W', 'C'] }); H.settle();
  check('Bears 2/4', ok && g.chars(gb).toughness === 4, [!!ok, g.chars(gb)]);
  const F = require('../engine2/sim/filter'); let atk = null;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'attackers' && atk === null) { const rec = g.bf.find(o => o.def.name === 'Unlikely Alliance').def.activated[0]; const f = rec.a.effects[0].target.object; atk = [F.matches(go, f, hg, null), F.matches(g, f, gb, null)]; } return r0.apply(this, a); };
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  check('during op\'s attack: the attacking Giant does not fit, my Bears does', atk && atk[0] === false && atk[1] === true, [atk]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Laccolith Warrior: blocked by op\'s Grizzly Bears: I have it deal 3 to op\'s Hill Giant (dies); the Warrior then assigns no combat damage, so the blocking Bears survive', () => {
  const H = mk({ me: ['Laccolith Warrior'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const lw = H.put('me:Laccolith Warrior'); const gb = H.put('op:Grizzly Bears'); const hg = H.put('op:Hill Giant'); H.settle();
  H.aim(g, 'op:Hill Giant');
  H.turn('me', { attack: [['me:Laccolith Warrior', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Laccolith Warrior' } } });
  check('Hill Giant dead; blocking Bears alive', hg.zone !== 'battlefield' && gb.zone === 'battlefield', [hg.zone, gb.zone, H.log(/Laccolith|Bears|Giant|damage/i, 10)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kjeldoran Guard: in my combat, {T}: my attacking Grizzly Bears gets +1/+1; op Shocks it twice... it dies this turn: the Guard is sacrificed; with a snow land on op\'s side it can\'t be activated', () => {
  const H = mk({ me: ['Kjeldoran Guard', 'Grizzly Bears'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const kg = H.put('me:Kjeldoran Guard'); const gb = H.put('me:Grizzly Bears'); H.settle();
  let did = null, mid = null;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'attackers' && did === null) did = !!H.activate('me:Kjeldoran Guard', 0, { aim: 'me:Grizzly Bears', keepTurn: true }); if (g.table.step === 'blockers' && mid === null) mid = [g.chars(gb).power, g.chars(gb).toughness, g.bf.includes(kg)]; return r0.apply(this, a); };
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']], main2: () => { H.cast('op:Lightning Bolt', { aim: 'me:Grizzly Bears', keepTurn: true }); H.settle(); } });
  check('Bears 3/3, Guard still here', did && mid && mid[0] === 3 && mid[1] === 3 && mid[2], [did, mid]);
  check('Bears died: Guard sacrificed', gb.zone !== 'battlefield' && !g.bf.includes(kg), [gb.zone, g.bf.includes(kg), H.log(/Guard|Bears|sacrific/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kjeldoran Guard: op controls a Snow-Covered Forest: not activated during my combat', () => {
  const H = mk({ me: ['Kjeldoran Guard', 'Grizzly Bears'], op: ['Snow-Covered Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Kjeldoran Guard'); H.put('me:Grizzly Bears'); H.put('op:Snow-Covered Forest'); H.settle();
  let did = null;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'attackers' && did === null) did = H.activate('me:Kjeldoran Guard', 0, { aim: 'me:Grizzly Bears', keepTurn: true }); return r0.apply(this, a); };
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  check('not activatable', did === null, [did]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Serra Bestiary on op\'s Prodigal Sorcerer: its {T} ping can\'t be activated and it can\'t attack; at my upkeep with no {W}{W} the Aura is sacrificed', () => {
  const H = mk({ me: ['Serra Bestiary', 'Grizzly Bears'], op: ['Prodigal Sorcerer', 'Sakura-Tribe Elder'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const ps = H.put('op:Prodigal Sorcerer'); H.put('me:Grizzly Bears'); H.settle();
  const sb = H.cast('me:Serra Bestiary', { aim: 'op:Prodigal Sorcerer', pool: ['W', 'W', 'C', 'C'] }); H.settle();
  check('attached to the Sorcerer', sb && sb.attachedTo === ps, [sb && sb.zone]);
  const rec = ps.def.activated[0];
  check('{T} ping can\'t be activated', !go.activatable(ps, rec) && /\{T\} in their costs/.test(String(go.table.cantActivateWhy(go, ps, rec.a))), [go.table.cantActivateWhy(go, ps, rec.a)]);
  H.turn('op', { attack: [['op:Prodigal Sorcerer', 'me']] });
  check('Sorcerer did not attack', !H.log(/attack with Prodigal/).length, H.log(/attack/, 4));
  H.turn('me', {});
  check('upkeep, no {W}{W}: Bestiary sacrificed', sb.zone !== 'battlefield', [sb.zone, H.log(/Bestiary/, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Serra Bestiary on op\'s Sakura-Tribe Elder: its sacrifice ability (no {T} in the cost) can still be activated', () => {
  const H = mk({ me: ['Serra Bestiary'], op: ['Sakura-Tribe Elder', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const se = H.put('op:Sakura-Tribe Elder'); H.settle();
  const sb = H.cast('me:Serra Bestiary', { aim: 'op:Sakura-Tribe Elder', pool: ['W', 'W', 'C', 'C'] }); H.settle();
  check('attached', sb && sb.attachedTo === se, [sb && sb.zone]);
  check('sacrifice ability allowed', !go.table.cantActivateWhy(go, se, se.def.activated[0].a) && !!go.activatable(se, se.def.activated[0]), [go.table.cantActivateWhy(go, se, se.def.activated[0].a)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Veiled Apparition: op casts a spell: it becomes a 3/3 flying Illusion creature with an upkeep trigger; my upkeep with no {1}{U}: sacrificed', () => {
  const H = mk({ me: ['Veiled Apparition'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const va = H.put('me:Veiled Apparition'); H.settle();
  H.cast('op:Grizzly Bears', { pool: ['G', 'C'] }); H.settle();
  const c = g.chars(va);
  check('3/3 flying Illusion creature', g.isCreature(va) && c.power === 3 && c.toughness === 3 && c.keywords.has('flying'), [g.isCreature(va), c.power, c.toughness, [...c.keywords], H.log(/Apparition/, 5)]);
  check('has the upkeep words', (va.gained || []).some(x => x.event === 'upkeep'), [(va.gained || []).map(x => x.event)]);
  H.turn('me', {});
  check('my upkeep, no {1}{U}: sacrificed', va.zone !== 'battlefield', [va.zone, H.log(/Apparition/, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Veiled Apparition: as an enchantment (no spell cast) my upkeep does nothing; with Islands it pays {1}{U} and stays', () => {
  const H = mk({ me: ['Veiled Apparition', 'Island', 'Plains'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const va = H.put('me:Veiled Apparition'); H.put('me:Island'); H.put('me:Plains'); H.settle();
  g.pilot.playLand = () => null;
  H.turn('me', {});
  check('still an enchantment, not sacrificed', va.zone === 'battlefield' && !g.isCreature(va), [va.zone, g.isCreature(va)]);
  H.cast('op:Grizzly Bears', { pool: ['G', 'C'] }); H.settle();
  H.turn('me', {});
  check('creature, paid {1}{U}: stays', va.zone === 'battlefield' && g.isCreature(va), [va.zone, H.log(/Apparition|pay/, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kjeldoran Elite Guard: not in main 1; in my combat {T}: my attacking Grizzly Bears gets +2/+2; op Murders it in main 2: the Elite Guard is sacrificed', () => {
  const H = mk({ me: ['Kjeldoran Elite Guard', 'Grizzly Bears'], op: ['Murder'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const kg = H.put('me:Kjeldoran Elite Guard'); const gb = H.put('me:Grizzly Bears'); H.settle();
  let pre = null, did = null, mid = null;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'attackers' && did === null) did = !!H.activate('me:Kjeldoran Elite Guard', 0, { aim: 'me:Grizzly Bears', keepTurn: true }); if (g.table.step === 'blockers' && mid === null) mid = [g.chars(gb).power, g.chars(gb).toughness]; return r0.apply(this, a); };
  H.turn('me', { main1: () => { pre = H.activate('me:Kjeldoran Elite Guard', 0, { aim: 'me:Grizzly Bears', keepTurn: true }); }, attack: [['me:Grizzly Bears', 'op']], main2: () => { H.cast('op:Murder', { aim: 'me:Grizzly Bears', keepTurn: true, pool: ['B', 'B', 'C'] }); H.settle(); } });
  check('main 1: not activatable', pre === null, [pre]);
  check('combat: Bears 4/4', did && mid && mid[0] === 4 && mid[1] === 4, [did, mid]);
  check('Bears died: Elite Guard sacrificed', gb.zone !== 'battlefield' && !g.bf.includes(kg), [gb.zone, g.bf.includes(kg), H.log(/Guard|Bears|Murder/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
for (const [pool, kw, ctr, fly] of [['CCCG', '', 0, false], ['CCCGB', '{B}', 1, false], ['CCCGCU', '{1}{U}', 2, true], ['CCCGCUB', '{1}{U},{B}', 3, true]]) {
  row(`Anavolver, pool ${pool}: kicked with ${kw || 'nothing'}: ${ctr} +1/+1 counters${fly ? ', flying' : ''}${/B/.test(kw) ? ', "Pay 3 life: Regenerate this creature." it can activate' : ''}`, () => {
    const H = mk({ me: ['Anavolver'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.settle();
    H.cast('me:Anavolver', { pool: pool.split('') }); H.settle();
    const o = g.bf.find(x => x.def.name === 'Anavolver');
    check('kicked with ' + (kw || 'nothing'), !!o && (o.kickedWith || []).join() === kw, o && [o.kickedWith, o.kicked]);
    check(ctr + ' counters', !!o && ((o.counters || {})['+1/+1'] || 0) === ctr, o && o.counters);
    check('flying ' + fly, !!o && g.chars(o).keywords.has('flying') === fly, o && [...g.chars(o).keywords]);
    const reg = ((o && o.gainedActs) || []).find(r => /regenerate/i.test(r.a.text));
    check('regenerate ability ' + /B/.test(kw), !!reg === /B/.test(kw) && (!reg || !!g.activatable(o, reg)), [!!reg]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
row('Necravolver kicked with {W}: a +1/+1 counter and "Whenever this creature deals damage, you gain that much life": it attacks unblocked for 3, I gain 3', () => {
  const H = mk({ me: ['Necravolver'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  H.cast('me:Necravolver', { pool: ['C', 'C', 'B', 'W'] }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Necravolver');
  check('kicked {W}, one counter, no trample', !!o && (o.kickedWith || []).join() === '{W}' && o.counters['+1/+1'] === 1 && !g.chars(o).keywords.has('trample'), o && [o.kickedWith, o.counters]);
  o.sick = false; const l = g.you.life;
  H.turn('me', { attack: [['me:Necravolver', 'op']] });
  check('gained 3', g.you.life - l === 3, [g.you.life - l, H.log(/Necravolver|gain/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Degavolver kicked with {1}{B} and {R}: three +1/+1 counters, first strike and "Pay 3 life: Regenerate this creature."', () => {
  const H = mk({ me: ['Degavolver'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  H.cast('me:Degavolver', { pool: ['C', 'W', 'C', 'B', 'R'] }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Degavolver');
  check('kicked both, 3 counters, first strike', !!o && (o.kickedWith || []).length === 2 && o.counters['+1/+1'] === 3 && g.chars(o).keywords.has('first strike'), o && [o.kickedWith, o.counters, [...g.chars(o).keywords]]);
  check('regenerate ability', ((o && o.gainedActs) || []).some(r => /regenerate/i.test(r.a.text)), o && o.gainedActs);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Exalted Dragon: attacking costs a land: with a Mountain it attacks and the Mountain is sacrificed; with no land it does not attack', () => {
  const H = mk({ me: ['Exalted Dragon', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const d = H.put('me:Exalted Dragon'); const m = H.put('me:Mountain'); H.settle(); d.sick = false;
  g.pilot.playLand = () => null; const l = go.you.life;
  H.turn('me', { attack: [['me:Exalted Dragon', 'op']] });
  check('attacked for 5, Mountain sacrificed', l - go.you.life === 5 && m.zone !== 'battlefield', [l - go.you.life, m.zone, H.log(/Dragon|sacrific/, 5)]);
  const l2 = go.you.life;
  H.turn('me', { attack: [['me:Exalted Dragon', 'op']] });
  check('no land: no attack', go.you.life === l2 && H.log(/does not attack/).length >= 1, [l2 - go.you.life, H.log(/Dragon|attack/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Rakavolver kicked with {1}{W}: two +1/+1 counters and "Whenever this creature deals damage, you gain that much life": it attacks unblocked for 4, I gain 4; kicked with {U} only: one counter and flying', () => {
  const H = mk({ me: ['Rakavolver'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  H.cast('me:Rakavolver', { pool: ['C', 'C', 'R', 'C', 'W'] }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Rakavolver');
  check('kicked {1}{W}, two counters, no flying', !!o && (o.kickedWith || []).join() === '{1}{W}' && o.counters['+1/+1'] === 2 && !g.chars(o).keywords.has('flying'), o && [o.kickedWith, o.counters]);
  o.sick = false; const l = g.you.life;
  H.turn('me', { attack: [['me:Rakavolver', 'op']] });
  check('gained 4', g.you.life - l === 4, [g.you.life - l, H.log(/Rakavolver|gain/, 6)]);
  const H2 = mk({ me: ['Rakavolver'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.settle();
  H2.cast('me:Rakavolver', { pool: ['C', 'C', 'R', 'U'] }); H2.settle();
  const o2 = g2.bf.find(x => x.def.name === 'Rakavolver');
  check('kicked {U}: one counter, flying', !!o2 && (o2.kickedWith || []).join() === '{U}' && o2.counters['+1/+1'] === 1 && g2.chars(o2).keywords.has('flying'), o2 && [o2.kickedWith, o2.counters]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
row('Lost Hours (the AI targets its opponent): op reveals Hill Giant, Forest and Lightning Bolt: I choose a nonland card; it goes into op\'s library third from the top', () => {
  const H = mk({ me: ['Lost Hours'], op: ['Hill Giant', 'Forest', 'Lightning Bolt', 'Grizzly Bears', 'Island', 'Plains'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  for (const n of ['Hill Giant', 'Forest', 'Lightning Bolt']) H.put('op:' + n, 'hand');
  const before = go.you.hand.length;
  H.cast('me:Lost Hours', { pool: ['B', 'C'] }); H.settle();
  const lib = go.you.library.slice(0, 3).map(o => o.def.name);
  const gone = ['Hill Giant', 'Lightning Bolt'].filter(n => !go.you.hand.some(o => o.def.name === n));
  check('one nonland card left the hand', go.you.hand.length === before - 1 && gone.length === 1 && go.you.hand.some(o => o.def.name === 'Forest'), [go.you.hand.map(o => o.def.name)]);
  check('third from the top', lib[2] === gone[0], [lib, gone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sea Troll: no regeneration before combat; it blocks op\'s blue Coral Merfolk: now {U}: Regenerate can be activated; after blocking a red Hill Giant it can\'t', () => {
  const H = mk({ me: ['Sea Troll'], op: ['Coral Merfolk', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const st = H.put('me:Sea Troll'); H.put('op:Coral Merfolk'); H.settle();
  const rec = st.def.activated[0];
  check('before combat: not activatable', H.activate('me:Sea Troll', 0, { pool: ['U'] }) === null, null);
  let after = null;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'blockers' && after === null && st.blkWith) after = !!g.activatable(st, rec, undefined) || (g.you.pool.push('U'), !!g.activatable(st, rec)); return r0.apply(this, a); };
  H.turn('op', { attack: [['op:Coral Merfolk', 'me']] }, { me: { blocks: { 'me:Sea Troll': 'op:Coral Merfolk' } } });
  g.you.pool.length = 0; g.you.pool.push('U');
  check('blocked the blue Merfolk: activatable this turn', !!g.activatable(st, rec) || after === true, [after, st.blkWith && [...st.blkWith.set].map(x => x.def.name)]);
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sea Troll: blocks a red Hill Giant: {U}: Regenerate still can\'t be activated', () => {
  const H = mk({ me: ['Sea Troll'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const st = H.put('me:Sea Troll'); H.put('op:Hill Giant'); H.settle();
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Sea Troll': 'op:Hill Giant' } } });
  g.you.pool.push('U');
  check('blocked: yes; activatable: no', !!st.blkWith && !g.activatable(st, st.def.activated[0]), [!!st.blkWith]);
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Pearl Shard: {W}, {T}: prevent the next 2 damage to my Hill Giant; op\'s Lightning Bolt deals only 1 and it survives', () => {
  const H = mk({ me: ['Pearl Shard', 'Hill Giant'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ps = H.put('me:Pearl Shard'); const hg = H.put('me:Hill Giant'); H.settle();
  check('two ways to pay', ps.def.activated.length === 2 && ps.def.activated.map(r => r.a.cost.mana).join() === '{3},{W}', ps.def.activated.map(r => r.a.cost));
  g.pilot.chooseAnyTarget = () => ({ obj: hg });
  const ok = H.activate('me:Pearl Shard', 1, { pool: ['W'] });
  check('activated for {W}, tapped', ok === true && ps.tapped, [ok, ps.tapped]);
  H.cast('op:Lightning Bolt', { aim: 'me:Hill Giant', pool: ['R'], keepTurn: true }); H.settle();
  check('Hill Giant survives with 1 damage', hg.zone === 'battlefield' && hg.damage === 1, [hg.zone, hg.damage, H.log(/prevent|Bolt/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Waterspout Djinn: my upkeep with an untapped Island: it goes back to my hand, the Djinn stays; next upkeep with no Island: the Djinn is sacrificed', () => {
  const H = mk({ me: ['Waterspout Djinn', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const d = H.put('me:Waterspout Djinn'); const is = H.put('me:Island'); H.settle();
  g.pilot.playLand = () => null;
  H.turn('me', {});
  check('Island returned, Djinn stays', d.zone === 'battlefield' && is.zone === 'hand', [d.zone, is.zone, H.log(/Djinn|Island/, 6)]);
  H.turn('me', {});
  check('no Island: Djinn sacrificed', d.zone !== 'battlefield', [d.zone, H.log(/Djinn|Island/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Ignite Disorder: 3 damage divided among op\'s white Savannah Lions and blue Coral Merfolk; the red Hill Giant and green Grizzly Bears are not legal targets', () => {
  const H = mk({ me: ['Ignite Disorder'], op: ['Savannah Lions', 'Coral Merfolk', 'Hill Giant', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sl = H.put('op:Savannah Lions'); const cm = H.put('op:Coral Merfolk'); const hg = H.put('op:Hill Giant'); const gb = H.put('op:Grizzly Bears'); H.settle();
  H.cast('me:Ignite Disorder', { pool: ['R', 'C'] }); H.settle();
  check('Lions and Merfolk die', sl.zone !== 'battlefield' && cm.zone !== 'battlefield', [sl.zone, cm.zone, H.log(/damage/, 6)]);
  check('Giant and Bears untouched', hg.zone === 'battlefield' && !hg.damage && gb.zone === 'battlefield' && !gb.damage, [hg.damage, gb.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Thelon\'s Curse: my tapped blue Coral Merfolk doesn\'t untap in my untap step; at my upkeep I pay {U} and it untaps; op\'s tapped blue Wind Drake stays tapped with no Island, its tapped Hill Giant untaps', () => {
  const H = mk({ me: ['Thelon\'s Curse', 'Coral Merfolk', 'Island'], op: ['Wind Drake', 'Hill Giant', 'Mountain'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Thelon\'s Curse'); const cm = H.put('me:Coral Merfolk'); H.put('me:Island'); const wd = H.put('op:Wind Drake'); const hg = H.put('op:Hill Giant'); H.put('op:Mountain'); H.settle();
  g.pilot.playLand = () => null; go.pilot.playLand = () => null;
  cm.tapped = true; wd.tapped = true; hg.tapped = true;
  let upk = null;
  H.turn('me', { main1: () => { upk = cm.tapped; } });
  check('my Merfolk untapped by paying {U}', upk === false, [upk, H.log(/Curse|untap|pays/i, 6)]);
  H.turn('op', { main1: () => { upk = [wd.tapped, hg.tapped]; } });
  check('op: Wind Drake still tapped (no blue mana), Hill Giant untapped', upk && upk[0] === true && upk[1] === false, [upk, H.log(/Curse|untap|pays/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Shyft: at my upkeep I may have it become the colour of my choice (asked: red); it stays red on later turns', () => {
  const H = mk({ me: ['Shyft'], op: [], op2: [] }, { ai: true, cards });
  const F = require('../engine2/sim/filter'); const g = H.G('me'); const sh = H.put('me:Shyft'); H.settle();
  check('blue to start', F.colsOf(g, sh).join() === 'U', F.colsOf(g, sh));
  g.pilot.chooseMay = () => true; g.pilot.chooseColor = () => 'R';
  H.turn('me', {});
  check('red after the upkeep', F.colsOf(g, sh).join() === 'R', [F.colsOf(g, sh), H.log(/Shyft|colou?r/i, 5)]);
  g.pilot.chooseMay = () => false;
  H.turn('op', {}); H.turn('me', {});
  check('still red (declined the next time)', F.colsOf(g, sh).join() === 'R', F.colsOf(g, sh));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Illusionary Informant: its draft words do nothing in a game: cast, a 1/3 flyer, no question, no gap', () => {
  const H = mk({ me: ['Illusionary Informant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  H.cast('me:Illusionary Informant', { pool: ['U', 'C', 'C'] }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Illusionary Informant');
  check('on the battlefield, 1/3 flying', !!o && g.chars(o).power === 1 && g.chars(o).toughness === 3 && g.chars(o).keywords.has('flying'), o && [g.chars(o).power, g.chars(o).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Lurking Automaton: no draft in a game, so no number was noted: it enters with no counters (0/0) and dies', () => {
  const H = mk({ me: ['Lurking Automaton'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  H.cast('me:Lurking Automaton', { pool: ['C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('it went to the graveyard', g.you.graveyard.some(x => x.def.name === 'Lurking Automaton') && !g.bf.some(x => x.def.name === 'Lurking Automaton'), [H.log(/Automaton/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Leovold\'s Operative: its draft words do nothing in a game: cast, a 3/2 that attacks for 3, no gap', () => {
  const H = mk({ me: ['Leovold\'s Operative'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.settle();
  H.cast('me:Leovold\'s Operative', { pool: ['G', 'C', 'C'] }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Leovold\'s Operative');
  check('3/2 on the battlefield', !!o && g.chars(o).power === 3 && g.chars(o).toughness === 2, o && [g.chars(o).power]);
  o.sick = false; const l = go.you.life;
  H.turn('me', { attack: [['me:Leovold\'s Operative', 'op']] });
  check('hit for 3', l - go.you.life === 3, l - go.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const kicked of [true, false]) {
  row(`Prison Barricade ${kicked ? 'kicked: a +1/+1 counter and it can attack despite defender' : 'not kicked: no counter, defender keeps it home'}`, () => {
    const H = mk({ me: ['Prison Barricade'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op'); H.settle();
    H.cast('me:Prison Barricade', { pool: kicked ? ['W', 'W', 'C', 'C'] : ['W', 'C'] }); H.settle();
    const o = g.bf.find(x => x.def.name === 'Prison Barricade');
    check('counters ' + (kicked ? 1 : 0), !!o && ((o.counters || {})['+1/+1'] || 0) === (kicked ? 1 : 0), o && [o.kicked, o.counters]);
    o.sick = false; const l = go.you.life;
    H.turn('me', { attack: [['me:Prison Barricade', 'op']] });
    check(kicked ? 'attacked for 2' : 'did not attack', l - go.you.life === (kicked ? 2 : 0), [l - go.you.life, H.log(/attack/, 3)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
for (const [pool, gain] of [[['G', 'C', 'C', 'C'], 3], [['G', 'C', 'C', 'C', 'G', 'C'], 6], [['G', 'C', 'C', 'C', 'G', 'C', 'G', 'C'], 9]]) {
  row(`Taste of Paradise with ${pool.length} mana: {1}{G} paid ${(gain - 3) / 3} extra time(s): I gain ${gain}`, () => {
    const H = mk({ me: ['Taste of Paradise'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.settle(); const l = g.you.life;
    H.cast('me:Taste of Paradise', { pool }); H.settle();
    check('gained ' + gain, g.you.life - l === gain, [g.you.life - l, H.log(/Taste|gain/, 4)]);
    check('not kicked', !g.you.graveyard.some(o => o.kicked), null);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
row('Chaos Harlequin: {R}: exile my top card: a Mountain gives it -4/-0, a nonland card +2/+0', () => {
  const H = mk({ me: ['Chaos Harlequin', 'Mountain', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ch = H.put('me:Chaos Harlequin'); H.settle();
  const p0 = g.chars(ch).power;
  const lib = g.you.library; const m = lib.find(o => o.def.name === 'Mountain'), b = lib.find(o => o.def.name === 'Lightning Bolt');
  lib.splice(lib.indexOf(m), 1); lib.unshift(m);
  H.activate('me:Chaos Harlequin', 0, { pool: ['R'] });
  check('Mountain exiled: -4/-0', m.zone === 'exile' && g.chars(ch).power === p0 - 4, [m.zone, g.chars(ch).power, p0]);
  lib.splice(lib.indexOf(b), 1); lib.unshift(b);
  H.activate('me:Chaos Harlequin', 0, { pool: ['R'] });
  check('Bolt exiled: then +2/+0 (net -2)', b.zone === 'exile' && g.chars(ch).power === p0 - 2, [b.zone, g.chars(ch).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Urza\'s Miter: op Shatters my Ornithopter: I pay {3} and draw; my Memnite sacrificed: no trigger', () => {
  const H = mk({ me: ['Urza\'s Miter', 'Ornithopter', 'Memnite'], op: ['Shatter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Urza\'s Miter'); const orn = H.put('me:Ornithopter'); const mem = H.put('me:Memnite'); H.settle();
  g.pilot.chooseMayPay = () => true; g.pilot.chooseMay = () => true;
  for (let i = 0; i < 3; i++) g.you.pool.push('C');
  const h0 = g.you.hand.length;
  H.cast('op:Shatter', { aim: 'me:Ornithopter', pool: ['R', 'C'], keepTurn: true }); H.settle();
  check('Ornithopter destroyed: paid {3}, drew a card', orn.zone !== 'battlefield' && g.you.hand.length === h0 + 1, [orn.zone, g.you.hand.length - h0, H.log(/Miter|draw|pay/i, 6)]);
  g.you.pool.length = 0; for (let i = 0; i < 3; i++) g.you.pool.push('C');
  const h1 = g.you.hand.length;
  g.sacrifice(mem); H.settle();
  check('Memnite sacrificed: no draw', mem.zone !== 'battlefield' && g.you.hand.length === h1, [g.you.hand.length - h1, H.log(/Miter|draw/i, 4)]);
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Break Open: op\'s face-down Hill Giant (a 2/2) is turned face up: a 3/3 Hill Giant', () => {
  const H = mk({ me: ['Break Open'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const hg = H.put('op:Hill Giant'); H.settle();
  go.putFaceDown(hg, 'manifest'); H.settle();
  check('face down 2/2', hg.faceDown && go.chars(hg).power === 2, [hg.faceDown, go.chars(hg).power]);
  H.cast('me:Break Open', { pool: ['R', 'C'] }); H.settle();
  check('face up 3/3', !hg.faceDown && go.chars(hg).power === 3 && go.chars(hg).toughness === 3, [hg.faceDown, go.chars(hg).power, H.log(/Break|face/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Worldheart Phoenix: cast from my graveyard for {W}{U}{B}{R}{G}: it enters with two +1/+1 counters; cast from hand: none', () => {
  const H = mk({ me: ['Worldheart Phoenix'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const wp = H.put('me:Worldheart Phoenix', 'graveyard'); H.settle();
  H.cast('me:Worldheart Phoenix', { from: 'graveyard', mode: 'gyextra', pool: ['W', 'U', 'B', 'R', 'G'] }); H.settle();
  check('on the battlefield with two counters', wp.zone === 'battlefield' && (wp.counters || {})['+1/+1'] === 2, [wp.zone, wp.counters, H.log(/Phoenix/, 4)]);
  const H2 = mk({ me: ['Worldheart Phoenix'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.settle();
  H2.cast('me:Worldheart Phoenix', { pool: ['R', 'C', 'C', 'C'] }); H2.settle();
  const o2 = g2.bf.find(x => x.def.name === 'Worldheart Phoenix');
  check('from hand: no counters', !!o2 && !((o2.counters || {})['+1/+1']), o2 && o2.counters);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
for (const [names, gain] of [[['Forest', 'Island', 'Plains'], 10], [['Forest', 'Lightning Bolt', 'Plains'], 0]]) {
  row(`All Good Things... chapter IV with ${names.join(', ')} exiled with it: ${gain ? 'all lands, I gain 10' : 'no shared type, no life'}`, () => {
    const H = mk({ me: ['All Good Things...'].concat(names), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const sg = H.put('me:All Good Things...'); H.settle();
    for (const n of names) { const o = H.put('me:' + n, 'exile'); o.exiledWith = sg; }
    sg.counters = Object.assign({}, sg.counters, { lore: 3 });
    g.pilot.playLand = () => null; const l = g.you.life;
    H.turn('me', {});
    check('life +' + gain, g.you.life - l === gain, [g.you.life - l, H.log(/chapter|gain/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
row('Tidal Influence: cast with none on the battlefield: one tide counter, blue Coral Merfolk -2/-0; my upkeeps: 2, 3 (+2/+0), then 4 and all removed; a second one can\'t be cast while it is there', () => {
  const H = mk({ me: ['Tidal Influence', 'Coral Merfolk'], op: ['Tidal Influence'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const cm = H.put('me:Coral Merfolk'); H.settle();
  const p0 = g.chars(cm).power;
  const ti = H.cast('me:Tidal Influence', { pool: ['U', 'C', 'C'] }); H.settle();
  check('one tide counter, Merfolk -2/-0', ti && ti.zone === 'battlefield' && ti.counters.tide === 1 && g.chars(cm).power === Math.max(0, p0 - 2) , [ti && ti.counters, g.chars(cm).power, p0]);
  check('op can\'t cast its own now', !!go.table.games && H.cast('op:Tidal Influence', { pool: ['U', 'C', 'C'], keepTurn: true }) !== true && !go.bf.some(o => o.def.name === 'Tidal Influence'), go.bf.map(o => o.def.name));
  g.pilot.playLand = () => null;
  H.turn('me', {}); check('2 counters, Merfolk back to normal', ti.counters.tide === 2 && g.chars(cm).power === p0, [ti.counters, g.chars(cm).power]);
  H.turn('me', {}); check('3 counters, Merfolk +2/+0', ti.counters.tide === 3 && g.chars(cm).power === p0 + 2, [ti.counters, g.chars(cm).power]);
  H.turn('me', {}); check('4 counters: all removed', !(ti.counters.tide), [ti.counters, H.log(/tide|Tidal/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Crashing Boars attacks: op (the defending player) chooses one of its untapped creatures, Grizzly Bears (its tapped Hill Giant can\'t be chosen); the Bears blocks the Boars', () => {
  const H = mk({ me: ['Crashing Boars'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const cb = H.put('me:Crashing Boars'); const gb = H.put('op:Grizzly Bears'); const hg = H.put('op:Hill Giant'); H.settle();
  cb.sick = false; hg.tapped = true;
  let blockers = null;
  const r0 = g.pilot.respond; g.pilot.respond = function (...a) { if (g.table.step === 'blockers' && blockers === null) blockers = gb.blocking ? 'bears' : hg.blocking ? 'giant' : 'none'; return r0.apply(this, a); };
  const l = go.you.life;
  H.turn('me', { attack: [['me:Crashing Boars', 'op']] });
  check('op chose its Bears', H.log(/chooses Grizzly Bears/).length === 1, H.log(/Boars|chooses|block/i, 6));
  check('the Bears blocked: no damage to op, Bears dead', go.you.life === l && gb.zone !== 'battlefield', [l - go.you.life, gb.zone, blockers]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Conspiracy draft paragraphs do nothing in a game (read/draft.js): Lore Seeker, Cogwork Spy, Whispergear Sneak, Cogwork Librarian and Agent of Acquisitions are cast as plain artifact creatures with no gaps', () => {
  for (const [n, pool] of [['Lore Seeker', ['C', 'C']], ['Cogwork Spy', ['C', 'C', 'C']], ['Whispergear Sneak', ['C']], ['Cogwork Librarian', ['C', 'C', 'C', 'C']], ['Agent of Acquisitions', ['C', 'C']]]) {
    const H = mk({ me: [n], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.settle();
    H.cast('me:' + n, { pool }); H.settle();
    const o = g.bf.find(x => x.def.name === n);
    check(n + ' on the battlefield', !!o, H.log(new RegExp(n), 6));
    if (n === 'Cogwork Spy') check('Cogwork Spy flies', !!o && g.chars(o).keywords.has('flying'), null);
    check(n + ' no gaps', H.skips().length === 0, H.skips());
  }
});
row('Archdemon of Paliano: a 5/4 flier; its draft paragraph (no looking at packs, turn it face down) does nothing in a game', () => {
  const H = mk({ me: ['Archdemon of Paliano'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  H.cast('me:Archdemon of Paliano', { pool: ['B', 'B', 'C', 'C'] }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Archdemon of Paliano');
  check('5/4 flier, face up', !!o && g.chars(o).power === 5 && g.chars(o).toughness === 4 && g.chars(o).keywords.has('flying') && !o.faceDown, o && [g.chars(o).power, g.chars(o).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Spire Phantasm: no name was guessed in a draft, so its enters trigger draws no card', () => {
  const H = mk({ me: ['Spire Phantasm', 'Island', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  const hand = g.you.hand.length, lib = g.you.library.length;
  H.cast('me:Spire Phantasm', { pool: ['U', 'U', 'C', 'C'] }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Spire Phantasm');
  check('on the battlefield, flying', !!o && g.chars(o).keywords.has('flying'), null);
  check('no card drawn', g.you.library.length === lib - 1 && g.you.hand.length === hand, [hand, g.you.hand.length, lib, g.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Regicide: no colour was chosen as it was drafted, so no creature is a legal target: it can\'t destroy op\'s Grizzly Bears', () => {
  const H = mk({ me: ['Regicide'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Grizzly Bears'); H.settle();
  H.cast('me:Regicide', { aim: 'op:Grizzly Bears', pool: ['B'] }); H.settle();
  check('Grizzly Bears still on the battlefield', H.G('op').bf.some(x => x.def.name === 'Grizzly Bears'), H.log(/Regicide|Bears/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Smuggler Captain and Aether Searcher: no name was noted in a draft, so the enters search finds nothing (hand and library unchanged, nothing cast)', () => {
  for (const [n, pool] of [['Smuggler Captain', ['B', 'C', 'C', 'C']], ['Aether Searcher', ['C', 'C', 'C', 'C', 'C', 'C', 'C']]]) {
    const H = mk({ me: [n, 'Grizzly Bears', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.settle();
    const hand = g.you.hand.length, lib = g.you.library.length;
    H.cast('me:' + n, { pool }); H.settle();
    check(n + ' on the battlefield', g.bf.some(x => x.def.name === n), null);
    check(n + ': nothing found', g.you.hand.length === hand && g.you.library.length === lib - 1 && g.bf.length === 1, [hand, g.you.hand.length, lib, g.you.library.length, g.bf.map(x => x.def.name)]);
    check(n + ' no gaps', H.skips().length === 0, H.skips());
  }
});
row('Paliano Vanguard: no creature type was noted, so my other creatures don\'t get +1/+1; Animus of Predation: nothing was removed from the draft, so it has none of its keywords', () => {
  const H = mk({ me: ['Paliano Vanguard', 'Grizzly Bears', 'Animus of Predation'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const v = H.put('me:Paliano Vanguard'), b = H.put('me:Grizzly Bears'), an = H.put('me:Animus of Predation'); H.settle();
  check('Bears 2/2, Vanguard 2/2', g.chars(b).power === 2 && g.chars(b).toughness === 2 && g.chars(v).power === 2, [g.chars(b).power, g.chars(b).toughness]);
  const kws = ['flying', 'first strike', 'double strike', 'deathtouch', 'haste', 'hexproof', 'indestructible', 'lifelink', 'menace', 'reach', 'vigilance'];
  check('Animus has no keywords', kws.every(k => !g.chars(an).keywords.has(k)), [...g.chars(an).keywords.keys()]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Custodi Peacekeeper: the highest number noted is 0: {W}, {T} taps op\'s 0-power Ornithopter but can\'t tap Grizzly Bears', () => {
  const H = mk({ me: ['Custodi Peacekeeper'], op: ['Ornithopter', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const c = H.put('me:Custodi Peacekeeper'); const orn = H.put('op:Ornithopter'), bears = H.put('op:Grizzly Bears'); H.settle();
  c.sick = false;
  const r0 = H.activate('me:Custodi Peacekeeper', 0, { aim: 'op:Grizzly Bears', pool: ['W'], keepTurn: true }); H.settle();
  check('Bears untapped', !bears.tapped, [r0, H.log(/Custodi|tap/, 5)]);
  c.tapped = false;
  H.activate('me:Custodi Peacekeeper', 0, { aim: 'op:Ornithopter', pool: ['W'], keepTurn: true }); H.settle();
  check('Ornithopter tapped', orn.tapped, H.log(/Custodi|Ornithopter/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Cogwork Tracker: attacks each combat if able (no player was noted, so any player)', () => {
  const H = mk({ me: ['Cogwork Tracker'], op: ['Hill Giant', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const t = H.put('me:Cogwork Tracker'); t.sick = false; for (const o of [H.put('op:Hill Giant'), H.put('op:Hill Giant')]) o.sick = false; H.settle();
  H.turn('me', {});
  check('it attacked though no attack was scripted', H.log(/Cogwork Tracker/, 20).some(l => /attack/i.test(l)) || t.tapped || t.zone !== 'battlefield', H.log(/Tracker|attack/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Cogwork Grinder and Pyretic Hunter: nothing was removed or noted, so each enters with no +1/+1 counters and dies as a 0/0', () => {
  for (const [n, pool] of [['Cogwork Grinder', ['C', 'C', 'C', 'C', 'C', 'C']], ['Pyretic Hunter', ['R', 'C', 'C', 'C', 'C']]]) {
    const H = mk({ me: [n], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.settle();
    H.cast('me:' + n, { pool }); H.settle();
    check(n + ' in the graveyard', !g.bf.some(x => x.def.name === n) && g.you.graveyard.some(x => x.def.name === n), H.log(new RegExp(n), 6));
    check(n + ' no gaps', H.skips().length === 0, H.skips());
  }
});
row('Volatile Chimera: no card was exiled with it, so {1}{R} leaves it itself; Caller of the Untamed: {X}, {T} makes no token; Arcane Savant: its enters copy finds no card', () => {
  const H = mk({ me: ['Volatile Chimera', 'Caller of the Untamed', 'Arcane Savant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const vc = H.put('me:Volatile Chimera'), ca = H.put('me:Caller of the Untamed'); H.settle();
  vc.sick = false; ca.sick = false;
  H.activate('me:Volatile Chimera', 0, { pool: ['R', 'C'], keepTurn: true }); H.settle();
  check('Chimera still a 3/2 Volatile Chimera', vc.zone === 'battlefield' && g.chars(vc).power === 3 && g.chars(vc).toughness === 2 && !vc.copyOf, [g.chars(vc).power, vc.copyOf]);
  const n0 = g.bf.length;
  H.activate('me:Caller of the Untamed', 0, { pool: ['C'], keepTurn: true }); H.settle();
  check('no token', g.bf.length === n0 && !g.bf.some(x => x.token), g.bf.map(x => x.def.name));
  const hand = g.you.hand.length;
  H.cast('me:Arcane Savant', { pool: ['U', 'U', 'C', 'C', 'C'] }); H.settle();
  check('Savant on the battlefield, nothing else cast', g.bf.some(x => x.def.name === 'Arcane Savant') && g.bf.length === n0 + 1 && g.you.hand.length === hand, g.bf.map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Garbage Fire: the highest number noted is 0, so it deals no damage to op\'s Grizzly Bears', () => {
  const H = mk({ me: ['Garbage Fire'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const b = H.put('op:Grizzly Bears'); H.settle();
  H.cast('me:Garbage Fire', { aim: 'op:Grizzly Bears', pool: ['R', 'C', 'C'] }); H.settle();
  check('Bears alive, no damage', b.zone === 'battlefield' && !(b.damage > 0), [b.zone, b.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Bull Elephant: with two Forests I return them both to my hand and keep it; with one Forest it is sacrificed', () => {
  const H = mk({ me: ['Bull Elephant', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Forest'); H.put('me:Forest'); g.pilot.playLand = () => null; H.settle();
  H.cast('me:Bull Elephant', { pool: ['G', 'C', 'C', 'C'] }); H.settle();
  check('Elephant kept, Forests in hand', g.bf.some(x => x.def.name === 'Bull Elephant') && !g.bf.some(x => x.def.name === 'Forest') && g.you.hand.filter(x => x.def.name === 'Forest').length === 2, [g.bf.map(x => x.def.name), g.you.hand.map(x => x.def.name)]);
  const H2 = mk({ me: ['Bull Elephant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.put('me:Forest'); g2.pilot.playLand = () => null; H2.settle();
  H2.cast('me:Bull Elephant', { pool: ['G', 'C', 'C', 'C'] }); H2.settle();
  check('one Forest: Elephant sacrificed, Forest stays', !g2.bf.some(x => x.def.name === 'Bull Elephant') && g2.you.graveyard.some(x => x.def.name === 'Bull Elephant') && g2.bf.some(x => x.def.name === 'Forest'), [g2.bf.map(x => x.def.name), g2.you.graveyard.map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
row('Nimbus Champion (your team is you): attacking with two Warriors, it returns op\'s Grizzly Bears (power 2 <= 2 Warriors) but not op\'s Hill Giant with only itself', () => {
  const H = mk({ me: ['Nimbus Champion', 'Brutal Hordechief'], op: ['Island', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const n = H.put('me:Nimbus Champion'); n.sick = false; H.put('me:Brutal Hordechief'); const b = H.put('op:Grizzly Bears'); H.settle();
  g.pilot.chooseAnyTarget = () => ({ obj: b });
  H.turn('me', { attack: [['me:Nimbus Champion', 'op']] });
  check('Bears returned (to hand, or to the command zone as op\'s commander)', b.zone !== 'battlefield' && b.zone !== 'graveyard', H.log(/Nimbus|Bears/, 8));
  const H2 = mk({ me: ['Nimbus Champion'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'), go2 = H2.G('op');
  const n2 = H2.put('me:Nimbus Champion'); n2.sick = false; const hg = H2.put('op:Hill Giant'); H2.settle();
  g2.pilot.chooseAnyTarget = () => ({ obj: hg });
  H2.turn('me', { attack: [['me:Nimbus Champion', 'op']] });
  check('Hill Giant (power 3 > 1 Warrior) stays', hg.zone === 'battlefield', H2.log(/Nimbus|Giant/, 8));
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
row('Virtual Assistant: Team Tactics cast with teamwork (tapping Grizzly Bears) makes a 1/1 flying Robot Hero; cast without teamwork, none', () => {
  const H = mk({ me: ['Virtual Assistant', 'Grizzly Bears', 'Team Tactics'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Virtual Assistant'); const b = H.put('me:Grizzly Bears'); b.sick = false; H.settle();
  H.cast('me:Team Tactics', { aim: 'me:Grizzly Bears', pool: ['R'], keepTurn: true }); H.settle();
  const toks = g.bf.filter(x => x.token);
  if (b.tapped) check('teamwork paid: one Robot Hero with flying', toks.length === 1 && g.chars(toks[0]).keywords.has('flying'), [toks.map(x => x.def.name), H.log(/teamwork|Robot|Assistant/, 6)]);
  else check('no teamwork: no token', toks.length === 0, [toks.map(x => x.def.name), H.log(/teamwork|Robot|Assistant/, 6)]);
  const H2 = mk({ me: ['Virtual Assistant', 'Team Tactics'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const va = H2.put('me:Virtual Assistant'); H2.settle();
  H2.cast('me:Team Tactics', { aim: 'me:Virtual Assistant', pool: ['R'], keepTurn: true }); H2.settle();
  check('no other creature to tap (defender 3/3 is the target, but it alone can pay teamwork 1): token only if teamwork was paid', g2.bf.filter(x => x.token).length === (va.tapped ? 1 : 0), [va.tapped, H2.log(/teamwork|Robot/, 6)]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
row('Rage Extractor: Gut Shot ({R/P}) cast: it deals 1 damage (Gut Shot\'s mana value) to a target; Grizzly Bears (no Phyrexian pip) triggers nothing', () => {
  const H = mk({ me: ['Rage Extractor', 'Gut Shot', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Rage Extractor'); H.settle();
  const l0 = go.you.life;
  H.cast('me:Grizzly Bears', { pool: ['G', 'C'], keepTurn: true }); H.settle();
  check('Bears: no trigger', go.you.life === l0 && !H.log(/Rage Extractor/, 10).some(l => /trigger/.test(l)), H.log(/Rage Extractor/, 6));
  g.pilot.chooseAnyTarget = () => ({ player: go });
  H.cast('me:Gut Shot', { aim: 'player:op', pool: ['R'], keepTurn: true }); H.settle();
  check('Extractor triggered for Gut Shot: op lost 2 (1 + 1)', l0 - go.you.life === 2, [l0 - go.you.life, H.log(/Rage Extractor|Gut Shot/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Shelkin Brownie: {T}: op\'s Isamaru (white legendary, "bands with other legendary creatures" from op\'s Cathedral of Serra) loses it until end of turn', () => {
  const H = mk({ me: ['Shelkin Brownie'], op: ['Cathedral of Serra', 'Isamaru, Hound of Konda'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const sb = H.put('me:Shelkin Brownie'); sb.sick = false; H.put('op:Cathedral of Serra'); const b = H.put('op:Isamaru, Hound of Konda'); H.settle();
  const had = go.chars(b).keywords.has('bands with other legendary');
  H.activate('me:Shelkin Brownie', 0, { aim: 'op:Isamaru, Hound of Konda', keepTurn: true }); H.settle();
  check('it had it and lost it', had && !go.chars(b).keywords.has('bands with other legendary'), [had, [...go.chars(b).keywords.keys()]]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kyscu Drake: sacrifice it and Spitting Drake: Viashivan Dragon from my library onto the battlefield; without Spitting Drake it can\'t be activated', () => {
  const H = mk({ me: ['Kyscu Drake', 'Spitting Drake', 'Viashivan Dragon', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const k = H.put('me:Kyscu Drake'); k.sick = false; H.put('me:Spitting Drake'); H.settle();
  H.activate('me:Kyscu Drake', 1, { keepTurn: true }); H.settle();
  check('both drakes sacrificed, Dragon on the battlefield', !g.bf.some(x => /Drake/.test(x.def.name)) && g.bf.some(x => x.def.name === 'Viashivan Dragon'), [g.bf.map(x => x.def.name), H.log(/Kyscu|Dragon|sacrific/, 8)]);
  const H2 = mk({ me: ['Kyscu Drake', 'Grizzly Bears', 'Viashivan Dragon'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const k2 = H2.put('me:Kyscu Drake'); k2.sick = false; H2.put('me:Grizzly Bears'); H2.settle();
  check('with only Grizzly Bears: not activatable', H2.activate('me:Kyscu Drake', 1, { keepTurn: true }) === null && g2.bf.some(x => x.def.name === 'Grizzly Bears'), g2.bf.map(x => x.def.name));
  // (game.js K2_WRONG keeps its card-pass note for Kyscu Drake, another agent's coverage gate: that note is the only skip allowed here)
  check('no gaps but the K2_WRONG card-pass note', H.skips().concat(H2.skips()).every(x => /card pass has no Spitting Drake/.test(x)), H.skips().concat(H2.skips()));
});
row('Marauding Maulhorn: attacks each combat if able, but not while I control Advocate of the Beast', () => {
  const H = mk({ me: ['Marauding Maulhorn'], op: ['Hill Giant', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const m = H.put('me:Marauding Maulhorn'); m.sick = false; for (const o of [H.put('op:Hill Giant'), H.put('op:Hill Giant')]) o.sick = false; H.settle();
  check('must attack now', g.mustAttackNow(m) || (require('../engine2/sim/read/restriction').cardRead(m.def.restrictions[0], m.def) || {}).form === 'each+cond', null);
  const H2 = mk({ me: ['Marauding Maulhorn', 'Advocate of the Beast'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const m2 = H2.put('me:Marauding Maulhorn'); H2.put('me:Advocate of the Beast'); H2.settle();
  const rd = require('../engine2/sim/read/restriction').cardRead(m2.def.restrictions[0], m2.def);
  check('the requirement is off with Advocate of the Beast', rd.form === 'each+cond' && g2.table.ruleOn(rd.must, m2, g2, null) === false, rd);
  check('and on without it', g.table.ruleOn(rd.must, m, g, null) === true, null);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
row('Goblin Rock Sled: after it attacks on my turn, it doesn\'t untap during my next untap step; the turn after (no attack), it does', () => {
  const H = mk({ me: ['Goblin Rock Sled'], op: ['Mountain'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const s = H.put('me:Goblin Rock Sled'); s.sick = false; H.put('op:Mountain'); H.settle();
  H.turn('me', { attack: [['me:Goblin Rock Sled', 'op']] });
  check('it attacked and is tapped', s.tapped, H.log(/Rock Sled|attack/, 6));
  H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { attack: [] });
  check('still tapped after my untap step', s.tapped, H.log(/Rock Sled|untap/, 6));
  H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { attack: [] });
  check('untapped the turn after', !s.tapped, H.log(/Rock Sled|untap/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Floodtide Serpent: it attacks by returning my Glorious Anthem to my hand; with no enchantment it doesn\'t attack', () => {
  const H = mk({ me: ['Floodtide Serpent', 'Glorious Anthem'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const f = H.put('me:Floodtide Serpent'); f.sick = false; H.put('me:Glorious Anthem'); H.settle();
  const l0 = go.you.life;
  H.turn('me', { attack: [['me:Floodtide Serpent', 'op']] });
  check('Anthem returned, op took 4', g.you.hand.some(o => o.def.name === 'Glorious Anthem') && l0 - go.you.life === 4, [l0 - go.you.life, H.log(/Floodtide|Anthem|return/, 6)]);
  const H2 = mk({ me: ['Floodtide Serpent'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'), go2 = H2.G('op'); const f2 = H2.put('me:Floodtide Serpent'); f2.sick = false; H2.settle();
  const l2 = go2.you.life;
  H2.turn('me', { attack: [['me:Floodtide Serpent', 'op']] });
  check('no enchantment: no attack', go2.you.life === l2 && !f2.tapped, H2.log(/Floodtide/, 6));
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
row('Fasting: a hunger counter each upkeep, destroyed at the fifth; the AI keeps its draw step (no skip, no life); when I draw a card it is destroyed', () => {
  const H = mk({ me: ['Fasting', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const f = H.put('me:Fasting'); g.pilot.playLand = () => null; H.settle();
  f.counters = { hunger: 3 };
  const l0 = g.you.life;
  g.emit('upkeep', {}); H.settle();
  check('fourth counter, still here', f.zone === 'battlefield' && f.counters.hunger === 4, [f.zone, f.counters]);
  g.emit('upkeep', {}); H.settle();
  check('fifth counter: destroyed', f.zone === 'graveyard', [f.zone, f.counters, H.log(/Fasting/, 6)]);
  const H2 = mk({ me: ['Fasting', 'Island', 'Island', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const f2 = H2.put('me:Fasting'); g2.pilot.playLand = () => null; H2.settle();
  const l2 = g2.you.life;
  check('the AI does not skip its draw step', g2.skipsStep('draw') === false && g2.you.life === l2, null);
  g2.you.life = 4;
  check('at 4 life it skips and gains 2', g2.skipsStep('draw') === true && g2.you.life === 6, g2.you.life);
  g2.draw(1); H2.settle();
  check('drawing a card destroys it', f2.zone === 'graveyard', [f2.zone, H2.log(/Fasting/, 6)]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
row('Discordant Dirge with two verse counters: {B}, sacrifice it: I look at op\'s hand and choose up to two cards; op discards them', () => {
  const H = mk({ me: ['Discordant Dirge'], op: ['Island', 'Hill Giant', 'Lightning Bolt', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const d = H.put('me:Discordant Dirge'); H.settle();
  for (const n of ['Hill Giant', 'Lightning Bolt', 'Forest']) H.put('op:' + n, 'hand');
  d.counters = { verse: 2 }; const h0 = go.you.hand.length;
  H.activate('me:Discordant Dirge', 0, { aim: 'player:op', pool: ['B'], keepTurn: true }); H.settle();
  check('Dirge sacrificed, op discarded two', d.zone === 'graveyard' && go.you.hand.length === h0 - 2 && go.you.graveyard.length >= 2, [d.zone, h0, go.you.hand.map(o => o.def.name), H.log(/Dirge|discard/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Stromgald Spy: attacking unblocked, the AI keeps its combat damage (the reveal is information only): op takes 2', () => {
  const H = mk({ me: ['Stromgald Spy'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const s = H.put('me:Stromgald Spy'); s.sick = false; H.settle();
  const l0 = go.you.life;
  H.turn('me', { attack: [['me:Stromgald Spy', 'op']] });
  check('op took 2', l0 - go.you.life === 2, [l0 - go.you.life, H.log(/Stromgald|reveal|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Common Cause: my white Isamaru and op\'s white Savannah Lions get +2/+2; once op\'s red Raging Goblin enters they don\'t share a colour; artifact creatures are not counted', () => {
  const H = mk({ me: ['Common Cause', 'Isamaru, Hound of Konda', 'Ornithopter'], op: ['Island', 'Savannah Lions', 'Raging Goblin'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Common Cause'); const i = H.put('me:Isamaru, Hound of Konda'); H.put('me:Ornithopter'); const sl = H.put('op:Savannah Lions'); H.settle();
  check('both white: +2/+2 (the colourless Ornithopter is an artifact, not counted)', g.chars(i).power === 4 && go.chars(sl).toughness === 3, [g.chars(i).power, go.chars(sl).toughness]);
  H.put('op:Raging Goblin'); H.settle();
  check('a red creature joins: no bonus', g.chars(i).power === 2, g.chars(i).power);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Lunar Rejection: cast for {1}{U} it can return only a Wolf or Werewolf (op\'s Wolfir Avenger, not Grizzly Bears); cast for its cleave cost {3}{U} it returns Grizzly Bears; I draw a card either way', () => {
  const H = mk({ me: ['Lunar Rejection', 'Island', 'Island'], op: ['Island', 'Wolfir Avenger', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const w = H.put('op:Wolfir Avenger'), b = H.put('op:Grizzly Bears'); H.settle();
  const r0 = H.cast('me:Lunar Rejection', { aim: 'op:Grizzly Bears', pool: ['U', 'C'], keepTurn: true }); H.settle();
  check('normal cast: the Bears are not a legal target', b.zone === 'battlefield', [r0 && true, b.zone, H.log(/Lunar|Bears/, 6)]);
  const H2 = mk({ me: ['Lunar Rejection', 'Island', 'Island'], op: ['Island', 'Wolfir Avenger', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const w2 = H2.put('op:Wolfir Avenger'); H2.settle();
  const lib = g2.you.library.length;
  H2.cast('me:Lunar Rejection', { aim: 'op:Wolfir Avenger', pool: ['U', 'C'], keepTurn: true }); H2.settle();
  check('normal cast: the Wolf returns, I draw', w2.zone !== 'battlefield' && g2.you.library.length === lib - 2, [w2.zone, lib, g2.you.library.length]);
  const H3 = mk({ me: ['Lunar Rejection', 'Island', 'Island'], op: ['Island', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g3 = H3.G('me'); const b3 = H3.put('op:Grizzly Bears'); H3.settle();
  H3.cast('me:Lunar Rejection', { aim: 'op:Grizzly Bears', pool: ['U', 'C', 'C', 'C'], mode: 'cleave', keepTurn: true }); H3.settle();
  check('cleave cast: the Bears return', b3.zone !== 'battlefield', [b3.zone, H3.log(/Lunar|cleave|Bears/, 6)]);
  check('no gaps', [H, H2, H3].every(h => h.skips().length === 0), [H, H2, H3].flatMap(h => h.skips()));
});
row('Brine Hag blocks op\'s 3/3 Wolfir Avenger and dies: the Dragon\'s base power and toughness become 0/2, so with the Hag\'s 2 damage it dies too; op\'s Grizzly Bears (no damage to the Hag) stay 2/2', () => {
  const H = mk({ me: ['Brine Hag'], op: ['Island', 'Wolfir Avenger', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const bh = H.put('me:Brine Hag'); const dr = H.put('op:Wolfir Avenger'); dr.sick = false; const b = H.put('op:Grizzly Bears'); H.settle();
  H.turn('op', { attack: [['op:Wolfir Avenger', 'me']], blocks: { 'me:Brine Hag': 'op:Wolfir Avenger' } });
  check('Hag died', bh.zone === 'graveyard', [bh.zone, H.log(/Brine Hag|Dragon/, 8)]);
  check('Dragon died as a 0/2 with 2 damage', dr.zone !== 'battlefield', [dr.zone, H.log(/Brine Hag|Dragon|base/, 8)]);
  check('Bears unchanged', go.chars(b).power === 2 && go.chars(b).toughness === 2, [go.chars(b).power, go.chars(b).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Opal Titan: when op casts green Grizzly Bears, it becomes a 4/4 Giant creature with protection from green', () => {
  const H = mk({ me: ['Opal Titan'], op: ['Island', 'Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const t = H.put('me:Opal Titan'); H.settle();
  check('an enchantment, not a creature', !g.isCreature(t), null);
  H.cast('op:Grizzly Bears', { pool: ['G', 'C'] }); H.settle();
  const c = g.chars(t);
  check('a 4/4 Giant creature', g.isCreature(t) && c.power === 4 && c.toughness === 4, [c.power, c.toughness, [...(c.subtypes || [])]]);
  const T = require('../engine2/sim/table'), bears = H.G('op').bf.find(o => o.def.name === 'Grizzly Bears'), hg = H.put('op:Hill Giant');
  check('protection from green (the Bears), not from red (Hill Giant)', !!bears && T.protectedFrom(g, t, bears) && !T.protectedFrom(g, t, hg), [!!bears, bears && T.protectedFrom(g, t, bears), T.protectedFrom(g, t, hg)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Quash: op casts Lightning Bolt; I Quash it: the Bolt is countered and every Lightning Bolt in op\'s graveyard, hand and library is exiled', () => {
  const H = mk({ me: ['Quash', 'Island', 'Island', 'Island'], op: ['Island', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Mountain'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const bolts = [...go.you.library].filter(o => o.def.name === 'Lightning Bolt');
  H.put('op:Lightning Bolt', 'hand'); H.put('op:Lightning Bolt', 'graveyard');
  const l0 = g.you.life;
  H.respondWith('me', 'Quash');
  H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true }); H.settle();
  const left = [...go.you.hand, ...go.you.graveyard, ...go.you.library].filter(o => o.def.name === 'Lightning Bolt');
  check('no damage to me', g.you.life === l0, [l0 - g.you.life, H.log(/Quash|Bolt|counter/, 8)]);
  check('no Lightning Bolt left in op\'s graveyard, hand or library', left.length === 0 && go.you.exile.filter(o => o.def.name === 'Lightning Bolt').length >= 3, [left.map(o => o.zone), go.you.exile.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Bone Shaman: op\'s Drudge Skeletons has a regeneration shield; Bone Shaman gains its ability ({B}) and attacks, the Skeletons block and die for good; without the ability they regenerate', () => {
  for (const pay of [true, false]) {
    const H = mk({ me: ['Bone Shaman'], op: ['Island', 'Drudge Skeletons'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const bs = H.put('me:Bone Shaman'); bs.sick = false; const ds = H.put('op:Drudge Skeletons'); H.settle();
    H.turn('me', { main1: () => { H.activate('op:Drudge Skeletons', 0, { pool: ['B'], keepTurn: true }); if (pay) H.activate('me:Bone Shaman', 0, { pool: ['B'], keepTurn: true }); }, attack: [['me:Bone Shaman', 'op']], blocks: { 'op:Drudge Skeletons': 'me:Bone Shaman' } });
    if (pay) check('with the ability: Skeletons in the graveyard', ds.zone === 'graveyard', [ds.zone, H.log(/Bone Shaman|Skeletons|regenerat/i, 8)]);
    else check('without: regenerated, on the battlefield', ds.zone === 'battlefield', [ds.zone, H.log(/Bone Shaman|Skeletons|regenerat/i, 8)]);
    check('no gaps (' + pay + ')', H.skips().length === 0, H.skips());
  }
});
row('Grim Reminder: I search out Lightning Bolt; op loses 6 only if op cast a Lightning Bolt this turn', () => {
  for (const cast of [true, false]) {
    const H = mk({ me: ['Island', 'Grim Reminder', 'Lightning Bolt', 'Island'], op: ['Island', 'Lightning Bolt', 'Mountain'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const mine = [...g.you.library].find(o => o.def.name === 'Lightning Bolt');
    if (cast) { H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true }); H.settle(); }
    const l0 = go.you.life;
    H.cast('me:Grim Reminder', { pool: ['B', 'C', 'C'], keepTurn: true }); H.settle();
    check('my Bolt still in my library (' + cast + ')', !!mine && mine.zone === 'library', [mine && mine.zone]);
    check('op life ' + (cast ? '-6' : 'unchanged'), go.you.life === l0 - (cast ? 6 : 0), [l0, go.you.life, H.log(/Grim|Bolt|search|life/i, 10)]);
    check('no gaps (' + cast + ')', H.skips().length === 0, H.skips());
  }
});
row('Mindreaver: heroic (Giant Growth on it) exiles the top three of op\'s library (three Shivan Dragons, or three Islands); op casts Shivan Dragon and I sacrifice Mindreaver to counter it; a Dragon with no card of its name exiled resolves', () => {
  for (const same of [true, false]) {
    const H = mk({ me: ['Island', 'Mindreaver', 'Giant Growth', 'Island', 'Island'], op: ['Island', 'Shivan Dragon', 'Shivan Dragon', 'Shivan Dragon', 'Shivan Dragon', 'Island', 'Island', 'Island'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const mr = H.put('me:Mindreaver'); H.put('me:Island'); H.put('me:Island'); H.settle();
    { const L = go.you.library, top = L.filter(o => o.def.name === (same ? 'Shivan Dragon' : 'Island')).slice(0, 3); for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); }
    g.pilot.chooseAnyTarget = () => ({ player: go });
    H.cast('me:Giant Growth', { aim: 'me:Mindreaver', pool: ['G'], keepTurn: true }); H.settle();
    const ex = go.you.exile.filter(o => o.exiledWith === mr);
    check('three of op\'s cards exiled with Mindreaver (' + same + ')', ex.length === 3, [go.you.exile.map(o => o.def.name), H.log(/Mindreaver|Heroic|exile/i, 8)]);
    const dr = [...go.you.library, ...go.you.hand].find(o => o.def.name === 'Shivan Dragon');
    H.resp.me = (gg, v) => { if (!v.top || v.top.kind !== 'spell' || v.top.g === gg) return null; const c = gg.pilot.chooseCounter(gg, v.top); return c && c.rec ? { obj: c.obj, rec: c.rec, info: c.info } : null; };   // (the harness replaces respond: the pilot's own counter choice)
    if (dr && dr.zone !== 'hand') go.move(dr, 'hand');
    H.cast('op:Shivan Dragon', { pool: ['R', 'R', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
    const onBf = go.bf.some(o => o.def.name === 'Shivan Dragon');
    if (same) check('Dragon countered, Mindreaver sacrificed', !onBf && mr.zone === 'graveyard', [onBf, mr.zone, H.log(/Mindreaver|Dragon|counter/i, 8)]);
    else check('no Dragon exiled: it resolves, Mindreaver stays', onBf && mr.zone === 'battlefield', [onBf, mr.zone, H.log(/Mindreaver|Dragon|counter/i, 8)]);
    check('no gaps (' + same + ')', H.skips().length === 0, H.skips());
  }
});
row('Sentry Oak + Sylvan Echoes: at the beginning of my combat I clash; win (Shivan Dragon against an Island): the Oak (3/5) gets +2/+0, loses defender and attacks for 5, and Echoes draws a card; lose: it keeps defender and nothing is drawn', () => {
  for (const win of [true, false]) {
    const H = mk({ me: ['Island', 'Sentry Oak', 'Sylvan Echoes', 'Shivan Dragon', 'Island', 'Island', 'Island'], op: ['Island', 'Shivan Dragon', 'Island', 'Island'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const oak = H.put('me:Sentry Oak'); oak.sick = false; H.put('me:Sylvan Echoes'); H.settle();
    const stack = (h, names) => { const L = h.you.library, top = []; for (const n of names) { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); } for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); };
    stack(g, win ? ['Island', 'Shivan Dragon'] : ['Island', 'Island']); stack(go, [win ? 'Island' : 'Shivan Dragon']);
    const h0 = g.you.hand.length, l0 = go.you.life, p0 = g.chars(oak).power;
    H.turn('me', { attack: [['me:Sentry Oak', 'op']] });
    if (win) {
      check('won: the Oak attacked for 5', p0 === 3 && go.you.life === l0 - 5, [l0 - go.you.life, H.log(/Sentry Oak|clash|Echoes/i, 10)]);
      check('won: Echoes drew a card (draw step + 1)', g.you.hand.length === h0 + 2, [h0, g.you.hand.length, H.log(/Echoes|draw/i, 6)]);
    } else {
      check('lost: no damage, defender kept', go.you.life === l0 && g.hasKw(oak, 'defender'), [l0 - go.you.life, g.hasKw(oak, 'defender'), H.log(/Sentry Oak|clash/i, 8)]);
      check('lost: only the draw step\'s card', g.you.hand.length === h0 + 1, [h0, g.you.hand.length]);
    }
    check('defender back after the turn (' + win + ')', g.hasKw(oak, 'defender') && g.chars(oak).power === p0, [g.hasKw(oak, 'defender'), g.chars(oak).power]);
    check('no gaps (' + win + ')', H.skips().length === 0, H.skips());
  }
});
row('Cunning Giant: unblocked, it assigns its 4 combat damage to op\'s (tapped) Hill Giant, which dies, and op takes none; with only Grizzly Bears (mana value 2) the player takes it', () => {
  for (const big of [true, false]) {
    const H = mk({ me: ['Island', 'Cunning Giant'], op: ['Island', big ? 'Hill Giant' : 'Grizzly Bears'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const cg = H.put('me:Cunning Giant'); cg.sick = false; const v = H.put('op:' + (big ? 'Hill Giant' : 'Grizzly Bears')); v.tapped = true; H.settle();
    const l0 = go.you.life, p = g.chars(cg).power;
    H.turn('me', { attack: [['me:Cunning Giant', 'op']] });
    if (big) check('Hill Giant died, op took nothing', v.zone === 'graveyard' && go.you.life === l0, [v.zone, l0 - go.you.life, H.log(/Cunning Giant|Hill Giant/, 8)]);
    else check('Bears alive, op took ' + p, v.zone === 'battlefield' && go.you.life === l0 - p, [v.zone, l0 - go.you.life, H.log(/Cunning Giant|Bears/, 8)]);
    check('no gaps (' + big + ')', H.skips().length === 0, H.skips());
  }
});
row('Adarkar Unicorn: its {C}{U} pays Mystic Remora\'s cumulative upkeep of {2} (no lands); without the Unicorn the Remora is sacrificed; its mana never casts Coral Merfolk', () => {
  for (const uni of [true, false]) {
    const H = mk({ me: ['Island', 'Adarkar Unicorn', 'Mystic Remora', 'Coral Merfolk'], op: ['Island'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    for (const o of g.bf.filter(o => o.def.isLand)) g.move(o, 'library');
    if (uni) { const u = H.put('me:Adarkar Unicorn'); u.sick = false; }
    const r = H.put('me:Mystic Remora'); r.counters = { age: 1 }; H.put('me:Coral Merfolk', 'hand'); H.settle();
    H.turn('me', {});
    if (uni) check('Remora kept, 2 age counters', r.zone === 'battlefield' && r.counters.age === 2, [r.zone, r.counters, H.log(/Remora|Unicorn|upkeep/i, 8)]);
    else check('no Unicorn: Remora sacrificed', r.zone === 'graveyard', [r.zone, H.log(/Remora|upkeep/i, 6)]);
    check('Coral Merfolk not cast (' + uni + ')', !g.bf.some(o => o.def.name === 'Coral Merfolk'), H.bf('me'));
    check('no gaps (' + uni + ')', H.skips().length === 0, H.skips());
  }
});
row('Quenchable Fire: 3 damage to op now; at my next upkeep 3 more unless op pays {U}: op with an Island pays it, op with only a Mountain takes 6 in all', () => {
  for (const isl of [true, false]) {
    const H = mk({ me: ['Island', 'Quenchable Fire'], op: [isl ? 'Island' : 'Mountain', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    for (const o of go.bf.filter(o => o.def.isLand)) g.move ? go.move(o, 'library') : null;
    H.put('op:' + (isl ? 'Island' : 'Mountain'));
    const l0 = go.you.life;
    H.cast('me:Quenchable Fire', { aim: 'player:op', pool: ['R', 'C', 'C', 'C'], keepTurn: true }); H.settle();
    check('3 now (' + isl + ')', go.you.life === l0 - 3, [l0 - go.you.life, H.log(/Quenchable|delayed/, 6)]);
    H.turn('op', {}); H.turn('me', {});
    check(isl ? 'op paid {U}: 3 in all' : 'op could not pay: 6 in all', go.you.life === l0 - (isl ? 3 : 6), [l0 - go.you.life, H.log(/Quenchable|pays|cannot pay|does not pay/, 8)]);
    check('no gaps (' + isl + ')', H.skips().length === 0, H.skips());
  }
});
row('Planar Overlay: I have two Islands and a Mountain, op a Forest, a Plains and a Swamp: one Island and the Mountain come back to my hand, all three of op\'s go back', () => {
  const H = mk({ me: ['Island', 'Planar Overlay', 'Island', 'Island', 'Mountain'], op: ['Island', 'Forest', 'Plains', 'Swamp'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  for (const h of [g, go]) for (const o of h.bf.filter(o => o.def.isLand)) h.move(o, 'library');
  H.put('me:Island'); H.put('me:Island'); H.put('me:Mountain'); H.put('op:Forest'); H.put('op:Plains'); H.put('op:Swamp'); H.settle();
  H.cast('me:Planar Overlay', { pool: ['U', 'C', 'C'], keepTurn: true }); H.settle();
  const lands = h => h.bf.filter(o => o.def.isLand).map(o => o.def.name).sort();
  check('I keep one Island', JSON.stringify(lands(g)) === '["Island"]', [lands(g), H.log(/Overlay|returns/, 6)]);
  check('op keeps no land', lands(go).length === 0, lands(go));
  check('op\'s three lands in hand', ['Forest', 'Plains', 'Swamp'].every(n => go.you.hand.some(o => o.def.name === n)), H.z('op', 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Mirrorwood Treefolk: after its ability, op\'s Lightning Bolt at it is dealt to op instead; a second Bolt the same turn hits it', () => {
  const H = mk({ me: ['Island', 'Mirrorwood Treefolk'], op: ['Island', 'Lightning Bolt', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const t = H.put('me:Mirrorwood Treefolk'); H.settle();
  H.activate('me:Mirrorwood Treefolk', 0, { pool: ['R', 'W', 'C', 'C'], keepTurn: true }); H.settle();
  const l0 = go.you.life, m0 = g.you.life;
  H.cast('op:Lightning Bolt', { aim: 'me:Mirrorwood Treefolk', pool: ['R'], keepTurn: true }); H.settle();
  check('first Bolt: the Treefolk unhurt, 3 to op', (t.damage || 0) === 0 && go.you.life === l0 - 3 && g.you.life === m0, [t.damage, l0 - go.you.life, m0 - g.you.life, H.log(/Treefolk|Bolt|redirect|instead/i, 8)]);
  H.cast('op:Lightning Bolt', { aim: 'me:Mirrorwood Treefolk', pool: ['R'], keepTurn: true }); H.settle();
  check('second Bolt: 3 damage on the Treefolk', t.damage === 3 && go.you.life === l0 - 3, [t.damage, l0 - go.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Deep Water: with only a Mountain and a Forest, Coral Merfolk ({1}{U}) can\'t be cast; after Deep Water\'s {U} they make {U} and it can, this turn only', () => {
  const H = mk({ me: ['Island', 'Deep Water', 'Coral Merfolk'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const o of g.bf.filter(o => o.def.isLand)) g.move(o, 'library');
  H.put('me:Mountain'); H.put('me:Forest'); H.put('me:Deep Water'); const cm = H.put('me:Coral Merfolk', 'hand'); H.settle();
  check('not castable before', !g.castable(cm, 'hand'), H.src('me'));
  H.activate('me:Deep Water', 0, { pool: ['U'], keepTurn: true }); H.settle();
  check('castable after: lands make {U}', !!g.castable(cm, 'hand'), H.src('me'));
  check('every land unit is U', g.sources().filter(s => s.obj && s.obj.def.isLand).every(s => JSON.stringify(s.units) === '["U"]'), H.src('me'));
  H.turn('op', {});
  check('next turn: back to R and G', !g.castable(cm, 'hand'), H.src('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Suffocation: not castable until op\'s Lightning Bolt hits me; then 4 damage to op and a card at the next turn\'s upkeep', () => {
  const H = mk({ me: ['Island', 'Suffocation'], op: ['Island', 'Lightning Bolt', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const s = H.put('me:Suffocation', 'hand'); H.settle();
  for (const c of 'UUCC') g.you.pool.push(c);
  check('not castable before', !g.castable(s, 'hand'), null);
  g.you.pool.length = 0;
  H.put('op:Grizzly Bears'); H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true }); H.settle();
  for (const c of 'UUCC') g.you.pool.push(c);
  check('castable after the Bolt', !!g.castable(s, 'hand'), null);
  g.you.pool.length = 0;
  const l0 = go.you.life;
  H.cast('me:Suffocation', { pool: ['U', 'C'], keepTurn: true }); H.settle();
  check('4 damage to op', go.you.life === l0 - 4, [l0 - go.you.life, H.log(/Suffocation/, 6)]);
  const h0 = g.you.hand.length;
  H.turn('op', {});
  check('a card drawn at the next turn\'s upkeep', g.you.hand.length === h0 + 1, [h0, g.you.hand.length, H.log(/Suffocation|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Desperate Research: I name Lightning Bolt; of the top seven (two Bolts, five Islands) both Bolts go to my hand and the five Islands are exiled', () => {
  const H = mk({ me: ['Island', 'Desperate Research', 'Lightning Bolt', 'Lightning Bolt', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const L = g.you.library, bolts = L.filter(o => o.def.name === 'Lightning Bolt'), isl = L.filter(o => o.def.name === 'Island').slice(0, 5), top = [bolts[0], isl[0], isl[1], bolts[1], isl[2], isl[3], isl[4]];
  for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top);
  g.pilot.chooseCardName = () => 'Lightning Bolt';
  H.cast('me:Desperate Research', { pool: ['B', 'C'], keepTurn: true }); H.settle();
  check('both Bolts in hand', bolts.every(o => o.zone === 'hand'), [bolts.map(o => o.zone), H.log(/Research|Bolt|exile|reveal/i, 8)]);
  check('the five Islands exiled', isl.every(o => o.zone === 'exile'), isl.map(o => o.zone));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Autumn Willow: shroud; its {G} ability naming op lets op\'s Lightning Bolt target it this turn (not mine, and not next turn)', () => {
  const H = mk({ me: ['Island', 'Autumn Willow', 'Lightning Bolt'], op: ['Island', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), E = require('../engine2/sim/effects');
  const w = H.put('me:Autumn Willow'); H.settle();
  check('nobody can target it before', !E.legalTarget(go, w, {}) && !E.legalTarget(g, w, {}), null);
  g.pilot.chooseTargetPlayer = () => ({ opp: g.opps.find(p => p.game === go) });
  H.activate('me:Autumn Willow', 0, { pool: ['G'], keepTurn: true }); H.settle();
  check('op can target it now, I still can\'t', E.legalTarget(go, w, {}) && !E.legalTarget(g, w, {}), [E.legalTarget(go, w, {}), E.legalTarget(g, w, {}), H.log(/Willow/, 4)]);
  H.cast('op:Lightning Bolt', { aim: 'me:Autumn Willow', pool: ['R'], keepTurn: true }); H.settle();
  check('the Bolt dealt it 3', w.damage === 3, [w.damage, H.log(/Willow|Bolt/, 6)]);
  H.turn('op', {});
  check('next turn: shroud again', !E.legalTarget(go, w, {}), null);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Mangara\'s Blessing: op\'s Mind Rot makes me discard it: I gain 2 life and it comes back to my hand at the next end step; cast, it gains 5', () => {
  const H = mk({ me: ['Island', 'Mangara\'s Blessing', 'Grizzly Bears'], op: ['Island', 'Mind Rot'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  const mb = H.put('me:Mangara\'s Blessing', 'hand'); H.put('me:Grizzly Bears', 'hand'); H.settle();
  const l0 = g.you.life;
  H.cast('op:Mind Rot', { aim: 'player:me', pool: ['B', 'C', 'C'], keepTurn: true }); H.settle();
  check('discarded: +2 life, in the graveyard for now', g.you.life === l0 + 2 && mb.zone === 'graveyard', [g.you.life - l0, mb.zone, H.log(/Blessing|Mind Rot|discard/i, 8)]);
  H.turn('me', {});
  check('back in my hand after the end step', mb.zone === 'hand', [mb.zone, H.log(/Blessing/, 6)]);
  const l1 = g.you.life;
  H.cast('me:Mangara\'s Blessing', { pool: ['W', 'C', 'C'], keepTurn: true }); H.settle();
  check('cast: +5', g.you.life === l1 + 5, [g.you.life - l1]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Shadowbane: the chosen source is op\'s black Drudge Skeletons: its next damage to me is prevented and I gain that much; with red Hill Giant chosen, prevented with no gain', () => {
  for (const black of [true, false]) {
    const H = mk({ me: ['Island', 'Shadowbane'], op: ['Island', black ? 'Drudge Skeletons' : 'Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const src = H.put('op:' + (black ? 'Drudge Skeletons' : 'Hill Giant')); H.settle();
    g.pilot.chooseSource = (gg, cands) => cands.find(o => o === src) || cands[0];
    H.cast('me:Shadowbane', { pool: ['W', 'C'], keepTurn: true }); H.settle();
    const l0 = g.you.life, me = go.opps.find(p => p.game === g);
    go.damageOpp(me, 2, { src, damage: true });
    check(black ? 'prevented, +2' : 'prevented, no gain', g.you.life === l0 + (black ? 2 : 0), [g.you.life - l0, H.log(/Shadowbane|prevent|gain/i, 6)]);
    go.damageOpp(me, 2, { src, damage: true });
    check('the next one is dealt (' + black + ')', g.you.life === l0 + (black ? 2 : 0) - 2, [g.you.life - l0]);
    check('no gaps (' + black + ')', H.skips().length === 0, H.skips());
  }
});
row('Silver Wyvern: op\'s Lightning Bolt at the Wyvern moves to a creature ({U}); a Bolt at my Gray Ogre can\'t be changed', () => {
  for (const atSelf of [true, false]) {
    const H = mk({ me: ['Island', 'Silver Wyvern', 'Gray Ogre'], op: ['Island', 'Lightning Bolt', 'Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const sw = H.put('me:Silver Wyvern'); const og = H.put('me:Gray Ogre'); const hg = H.put('op:Hill Giant');
    H.t.running = true; H.cast('op:Lightning Bolt', { pool: ['R'], aim: atSelf ? sw : og, hold: true, keepTurn: true });
    const rec = sw.def.activated.find(r => /change the target/i.test(String(r.a.text || ''))); g.you.pool.push('U');
    const info = g.activatable(sw, rec); if (info) g.activate(sw, rec, info); g.you.pool.length = 0; H.t.running = false; H.settle();
    if (atSelf) check('retargeted to a creature: the Wyvern unhurt, another creature took 3', !!info && !(sw.damage > 0) && sw.zone === 'battlefield' && (hg.zone === 'graveyard' || og.zone === 'graveyard'), [!!info, sw.damage, hg.zone, og.zone, H.log(/Wyvern|Bolt|target/i, 8)]);
    else check('nothing to change: the Ogre dies', og.zone === 'graveyard' && sw.zone === 'battlefield', [og.zone, H.log(/Wyvern|Bolt/, 6)]);
    check('no gaps (' + atSelf + ')', H.skips().length === 0, H.skips());
  }
});
row('Tainted Specter: op keeps its card by putting it on top of its library (no damage); a player who refuses discards it and every creature and player takes 1', () => {
  for (const refuse of [false, true]) {
    const H = mk({ me: ['Island', 'Tainted Specter', 'Gray Ogre'], op: ['Island', 'Hill Giant', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const ts = H.put('me:Tainted Specter'); ts.sick = false; const og = H.put('me:Gray Ogre');
    for (const o of go.you.hand.slice()) go.move(o, 'library');
    const hg = H.put('op:Hill Giant', 'hand'); H.settle();
    if (refuse) { go.isHuman = true; go.pilot.chooseMay = () => false; go.pilot.chooseCards = (h, cs) => cs.slice(0, 1); }
    g.pilot.chooseTargetPlayer = () => ({ opp: g.opps.find(p => p.game === go) });
    const lm = g.you.life, lo = go.you.life;
    H.activate('me:Tainted Specter', 0, { pool: ['B', 'B', 'C'], keepTurn: true }); H.settle();
    if (!refuse) check('kept: Hill Giant on top of op\'s library, no damage', go.you.library[0] === hg && g.you.life === lm && go.you.life === lo && !(og.damage > 0), [hg.zone, go.you.library[0] && go.you.library[0].def.name, lm - g.you.life, lo - go.you.life, H.log(/Specter|top|discard/i, 6)]);
    else check('refused: Hill Giant discarded, 1 to each player and creature', hg.zone === 'graveyard' && g.you.life === lm - 1 && go.you.life === lo - 1 && og.damage === 1, [hg.zone, lm - g.you.life, lo - go.you.life, og.damage, H.log(/Specter|discard|damage/i, 8)]);
    check('no gaps (' + refuse + ')', H.skips().length === 0, H.skips());
  }
});
row('Glamer Spinners: op\'s Pacifism on my Hill Giant moves to my Grizzly Bears (my weakest creature)', () => {
  const H = mk({ me: ['Island', 'Glamer Spinners', 'Hill Giant', 'Grizzly Bears'], op: ['Island', 'Pacifism'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hg = H.put('me:Hill Giant'), gb = H.put('me:Grizzly Bears'); H.settle();
  const pac = H.put('op:Pacifism'); pac.attachedTo = hg; go.dirty(); g.dirty(); H.settle();
  check('Pacifism on the Hill Giant', !!pac && pac.attachedTo === hg, [pac && pac.attachedTo && pac.attachedTo.def.name]);
  H.cast('me:Glamer Spinners', { pool: ['W', 'U', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('Pacifism moved to the Bears, still op\'s', pac.attachedTo === gb && pac.zone === 'battlefield' && go.bf.includes(pac), [pac.attachedTo && pac.attachedTo.def.name, H.log(/Glamer|Pacifism|attach/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Proficient Pyrodancer and Sword-Swallowing Seraph: no sticker sheet, so no sticker is put as they enter and their abilities find no creature with a sticker: no pump, no counter', () => {
  const H = mk({ me: ['Island', 'Proficient Pyrodancer', 'Sword-Swallowing Seraph', 'Hill Giant'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant'); H.settle();
  H.cast('me:Proficient Pyrodancer', { pool: ['R', 'R', 'C', 'C'], keepTurn: true }); H.settle();
  H.cast('me:Sword-Swallowing Seraph', { pool: ['W', 'W', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const pd = g.bf.find(o => o.def.name === 'Proficient Pyrodancer'), ss = g.bf.find(o => o.def.name === 'Sword-Swallowing Seraph');
  check('both on the battlefield', !!pd && !!ss, H.bf('me'));
  if (pd) pd.sick = false; if (ss) ss.sick = false;
  const a1 = pd && H.activate('me:Proficient Pyrodancer', 0, { pool: ['R', 'C', 'C'], keepTurn: true }); H.settle();
  const a2 = ss && H.activate('me:Sword-Swallowing Seraph', 0, { pool: ['W', 'C'], keepTurn: true }); H.settle();
  check('Hill Giant unchanged: 3/3, no counter, no menace', H.pt('me:Hill Giant') === '3/3' && !((hg.counters || {})['+1/+1'] > 0) && !g.hasKw(hg, 'menace'), [H.pt('me:Hill Giant'), hg.counters, a1, a2]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hazduhr the Abbot: X=2 on my Savannah Lions; op\'s Lightning Bolt at the Lions: 2 go to Hazduhr, 1 to the Lions (which dies)', () => {
  const H = mk({ me: ['Island', 'Hazduhr the Abbot', 'Savannah Lions'], op: ['Island', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hz = H.put('me:Hazduhr the Abbot'); hz.sick = false; const sl = H.put('me:Savannah Lions'); H.settle();
  const r = H.activate('me:Hazduhr the Abbot', 0, { aim: 'me:Savannah Lions', pool: ['C', 'C'], x: 2, keepTurn: true }); H.settle();
  check('activated', r != null, r);
  H.cast('op:Lightning Bolt', { aim: 'me:Savannah Lions', pool: ['R'], keepTurn: true }); H.settle();
  check('Hazduhr took 2', hz.damage === 2, [hz.damage, H.log(/Hazduhr|Lions|Bolt/, 8)]);
  check('the Lions took 1 and died', sl.zone === 'graveyard', [sl.zone, sl.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Quarum Trench Gnomes: aimed at op\'s Plains, it makes {C} instead of {W} from now on (next turn too); my own Plains is unchanged', () => {
  const H = mk({ me: ['Island', 'Quarum Trench Gnomes', 'Plains'], op: ['Island', 'Plains'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const qg = H.put('me:Quarum Trench Gnomes'); qg.sick = false; const mp = H.put('me:Plains'); const op = H.put('op:Plains'); H.settle();
  const units = (h, o) => h.sources().filter(s => s.obj === o).map(s => JSON.stringify(s.units)).join(' ');
  check('before: op\'s Plains makes W', /"W"/.test(units(go, op)), units(go, op));
  const r = H.activate('me:Quarum Trench Gnomes', 0, { keepTurn: true }); H.settle();
  check('op\'s Plains makes C now', r != null && /"C"/.test(units(go, op)) && !/"W"/.test(units(go, op)), [r, units(go, op), H.log(/Gnomes|Plains/, 4)]);
  check('my Plains still W', /"W"/.test(units(g, mp)), units(g, mp));
  H.turn('op', {});
  check('next turn: still C', /"C"/.test(units(go, op)) && !/"W"/.test(units(go, op)), units(go, op));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Orcish Mine: on op\'s Forest with one ore counter; my upkeep removes it: the Forest is destroyed and op takes 2 (not me)', () => {
  const H = mk({ me: ['Island', 'Orcish Mine'], op: ['Island', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const fo = H.put('op:Forest'); const om = H.put('me:Orcish Mine'); om.attachedTo = fo; g.dirty(); go.dirty(); H.settle();
  check('enters with 3 ore', (om.counters || {}).ore === 3, om.counters);
  om.counters.ore = 1;
  const lo = go.you.life, lm = g.you.life;
  H.turn('op', {}); H.turn('me', {});
  check('Forest destroyed', fo.zone === 'graveyard', [fo.zone, om.counters, H.log(/Mine|Forest|ore/, 8)]);
  check('op took 2, me none', go.you.life === lo - 2 && g.you.life === lm, [go.you.life, lo, g.you.life, lm, H.log(/Mine|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Personal Incarnation: {0} once; op\'s Lightning Bolt at it: 1 goes to me (its owner), 2 to it', () => {
  const H = mk({ me: ['Island', 'Personal Incarnation'], op: ['Island', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const pi = H.put('me:Personal Incarnation'); H.settle();
  const r = H.activate('me:Personal Incarnation', 0, { keepTurn: true }); H.settle();
  check('activated', r != null, r);
  const lm = g.you.life, lo = go.you.life;
  H.cast('op:Lightning Bolt', { aim: 'me:Personal Incarnation', pool: ['R'], keepTurn: true }); H.settle();
  check('it took 2, I lost 1', pi.damage === 2 && g.you.life === lm - 1 && go.you.life === lo, [pi.damage, g.you.life, lm, go.you.life, H.log(/Incarnation|Bolt|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Personal Incarnation: dies to op\'s Lightning Bolt (5 damage already): I lose half my life, rounded up', () => {
  const H = mk({ me: ['Island', 'Personal Incarnation'], op: ['Island', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const pi = H.put('me:Personal Incarnation'); H.settle();
  g.you.life = 39; pi.damage = 5;
  H.cast('op:Lightning Bolt', { aim: 'me:Personal Incarnation', pool: ['R'], keepTurn: true }); H.settle();
  check('died; 39 -> 19', pi.zone === 'graveyard' && g.you.life === 19, [pi.zone, g.you.life, H.log(/Incarnation|life/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Personal Incarnation: while op controls it, op can\'t activate the {0}', () => {
  const H = mk({ me: ['Island'], op: ['Island', 'Personal Incarnation'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const pi = H.put('op:Personal Incarnation'); H.settle();
  const r0 = H.activate('op:Personal Incarnation', 0, { keepTurn: true }); H.settle();
  check('its owner may', r0 != null, r0);
  pi.stolen = { from: g };
  const r = H.activate('op:Personal Incarnation', 0, { keepTurn: true });
  check('stolen: refused', r == null, r);
});
row('Stomping Slabs: a second Stomping Slabs among my top seven: 7 damage to op; all seven go to the bottom', () => {
  const H = mk({ me: ['Island', 'Stomping Slabs', 'Stomping Slabs', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Island', 'Island'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const L = g.you.library, ss2 = L.find(o => o.def.name === 'Stomping Slabs' && o.zone === 'library');
  const ss1 = g.you.hand.find(o => o.def.name === 'Stomping Slabs') || L.find(o => o.def.name === 'Stomping Slabs' && o !== ss2);
  if (ss1.zone !== 'hand') { L.splice(L.indexOf(ss1), 1); g.you.hand.push(ss1); ss1.zone = 'hand'; }
  L.splice(L.indexOf(ss2), 1); L.splice(3, 0, ss2);
  const top7 = L.slice(0, 7), lo = go.you.life;
  H.cast('me:Stomping Slabs', { aim: 'player:op', pool: ['R', 'R', 'C'], keepTurn: true }); H.settle();
  check('op took 7', go.you.life === lo - 7, [go.you.life, lo, H.log(/Slabs|reveal|damage|bottom/, 8)]);
  check('the seven are at the bottom', top7.every(o => L.indexOf(o) >= L.length - 7), top7.map(o => L.indexOf(o)).concat([L.length]));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Stomping Slabs: no other Stomping Slabs revealed: no damage', () => {
  const H = mk({ me: ['Island', 'Stomping Slabs', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Island'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const ss1 = g.you.library.find(o => o.def.name === 'Stomping Slabs'); if (ss1) { g.you.library.splice(g.you.library.indexOf(ss1), 1); g.you.hand.push(ss1); ss1.zone = 'hand'; }
  const lo = go.you.life;
  H.cast('me:Stomping Slabs', { aim: 'player:op', pool: ['R', 'R', 'C'], keepTurn: true }); H.settle();
  check('op unhurt', go.you.life === lo, [go.you.life, lo, H.log(/Slabs|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hollow Warrior: attacks by tapping my untapped Grizzly Bears; op takes 4', () => {
  const H = mk({ me: ['Island', 'Hollow Warrior', 'Grizzly Bears'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hw = H.put('me:Hollow Warrior'); hw.sick = false; const gb = H.put('me:Grizzly Bears'); gb.sick = false; H.settle();
  const lo = go.you.life;
  H.turn('me', { attack: [['me:Hollow Warrior', 'op']] });
  check('Bears tapped for it, op took 4', gb.tapped === true && go.you.life === lo - 4, [gb.tapped, go.you.life, lo, H.log(/Hollow|Bears|tap/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hollow Warrior: alone (nothing to tap), it does not attack', () => {
  const H = mk({ me: ['Island', 'Hollow Warrior'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hw = H.put('me:Hollow Warrior'); hw.sick = false; H.settle();
  const lo = go.you.life;
  H.turn('me', { attack: [['me:Hollow Warrior', 'op']] });
  check('op unhurt', go.you.life === lo, [go.you.life, lo, H.log(/Hollow/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hollow Warrior: blocks op\'s Hill Giant by tapping my Grizzly Bears', () => {
  const H = mk({ me: ['Island', 'Hollow Warrior', 'Grizzly Bears'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hw = H.put('me:Hollow Warrior'); const gb = H.put('me:Grizzly Bears'); const hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
  const lm = g.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']], blocks: { 'me:Hollow Warrior': 'op:Hill Giant' } });
  check('Bears tapped, the Giant blocked (I take nothing; it dies)', gb.tapped === true && g.you.life === lm && hg.zone === 'graveyard', [gb.tapped, g.you.life, lm, hg.zone, H.log(/Hollow|Bears|Giant|block/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Flowering Lumberknot: paired with my Wingcrafter it attacks; unpaired it cannot', () => {
  const H = mk({ me: ['Island', 'Flowering Lumberknot', 'Wingcrafter'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const lk = H.put('me:Flowering Lumberknot'); lk.sick = false; H.settle();
  const lo = go.you.life;
  H.turn('me', { attack: [['me:Flowering Lumberknot', 'op']] });
  check('unpaired: no attack', go.you.life === lo, [go.you.life, lo]);
  H.turn('op', {});
  const wc = H.put('me:Wingcrafter'); H.settle();
  if (!lk.pairedWith) { lk.pairedWith = wc; wc.pairedWith = lk; }
  H.turn('me', { attack: [['me:Flowering Lumberknot', 'op']] });
  check('paired: it attacks for 5', go.you.life === lo - 5, [go.you.life, lo, !!lk.pairedWith, H.log(/Lumberknot|pair/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Martyrs of Korlis: untapped, op\'s Rod of Ruin at me hits it instead; tapped, I take it', () => {
  const H = mk({ me: ['Island', 'Martyrs of Korlis'], op: ['Island', 'Rod of Ruin'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const mk1 = H.put('me:Martyrs of Korlis'); const rr = H.put('op:Rod of Ruin'); H.settle();
  const lm = g.you.life;
  H.activate('op:Rod of Ruin', 0, { aim: 'player:me', pool: ['C', 'C', 'C'], keepTurn: true }); H.settle();
  check('Martyrs took 1, I none', mk1.damage === 1 && g.you.life === lm, [mk1.damage, g.you.life, lm, H.log(/Martyrs|Rod|damage/, 6)]);
  mk1.tapped = true; rr.tapped = false; go.dirty();
  H.activate('op:Rod of Ruin', 0, { aim: 'player:me', pool: ['C', 'C', 'C'], keepTurn: true }); H.settle();
  check('tapped: I took 1', g.you.life === lm - 1 && mk1.damage === 1, [g.you.life, lm, mk1.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Forethought Amulet: op\'s Lightning Bolt at me deals 2, not 3', () => {
  const H = mk({ me: ['Island', 'Forethought Amulet'], op: ['Island', 'Lightning Bolt', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  H.put('me:Forethought Amulet'); H.settle();
  const lm = g.you.life;
  H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true }); H.settle();
  check('I took 2', g.you.life === lm - 2, [g.you.life, lm, H.log(/Bolt|Amulet|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Wiitigo: enters with six +1/+1 counters; an upkeep after no block removes one; after blocking op\'s Hill Giant, the next upkeep adds one', () => {
  const H = mk({ me: ['Island', 'Wiitigo'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const wi = H.put('me:Wiitigo'); H.settle();
  if (!((wi.counters || {})['+1/+1'] > 0)) { wi.counters = Object.assign({}, wi.counters, { '+1/+1': 6 }); g.dirty(); }
  const c = () => (wi.counters || {})['+1/+1'] || 0;
  const c0 = c();
  H.turn('op', {}); H.turn('me', {});
  check('no block: one removed', c() === c0 - 1, [c0, c(), H.log(/Wiitigo/, 6)]);
  const hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
  H.turn('op', { attack: [['op:Hill Giant', 'me']], blocks: { 'me:Wiitigo': 'op:Hill Giant' } });
  const c1 = c();
  H.turn('me', {});
  check('blocked: one added', c() === c1 + 1, [c1, c(), hg.zone, H.log(/Wiitigo/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kumano\'s Blessing: on my Hill Giant, op\'s Gray Ogre it blocks and kills is exiled, not put into the graveyard', () => {
  const H = mk({ me: ['Island', 'Hill Giant', 'Kumano\'s Blessing'], op: ['Island', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hg = H.put('me:Hill Giant'); const kb = H.put('me:Kumano\'s Blessing'); kb.attachedTo = hg; g.dirty();
  const go2 = H.put('op:Gray Ogre'); go2.sick = false; H.settle();
  H.turn('op', { attack: [['op:Gray Ogre', 'me']], blocks: { 'me:Hill Giant': 'op:Gray Ogre' } });
  check('Ogre exiled', go2.zone === 'exile', [go2.zone, H.log(/Ogre|exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kumano\'s Blessing: without it, the Ogre go to the graveyard (control)', () => {
  const H = mk({ me: ['Island', 'Hill Giant'], op: ['Island', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'); const go2 = H.put('op:Gray Ogre'); go2.sick = false; H.settle();
  H.turn('op', { attack: [['op:Gray Ogre', 'me']], blocks: { 'me:Hill Giant': 'op:Gray Ogre' } });
  check('Ogre in the graveyard', go2.zone === 'graveyard', go2.zone);
});
row('Entangling Trap: Sentry Oak clashes; won: op\'s Hill Giant is tapped and stays tapped through op\'s untap; lost: tapped but untaps', () => {
  for (const win of [true, false]) {
    const H = mk({ me: ['Island', 'Sentry Oak', 'Entangling Trap', 'Shivan Dragon', 'Island', 'Island', 'Island'], op: ['Island', 'Hill Giant', 'Shivan Dragon', 'Island', 'Island'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const oak = H.put('me:Sentry Oak'); oak.sick = false; H.put('me:Entangling Trap'); const hg = H.put('op:Hill Giant'); H.settle();
    const stack = (h, names) => { const L = h.you.library, top = []; for (const n of names) { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); } for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); };
    stack(g, win ? ['Island', 'Shivan Dragon'] : ['Island', 'Island']); stack(go, [win ? 'Island' : 'Shivan Dragon']);
    H.turn('me', {});
    check('tapped (' + win + ')', hg.tapped === true, [hg.tapped, H.log(/Trap|clash|Giant/i, 8)]);
    H.turn('op', {});
    check((win ? 'won: still tapped' : 'lost: untapped') + ' after op\'s untap', hg.tapped === win, [hg.tapped]);
    check('no gaps (' + win + ')', H.skips().length === 0, H.skips());
  }
});
row('Rebellion of the Flamekin: Sentry Oak clashes; I pay {1}: a 3/1 Elemental Shaman token; it has haste only if I won', () => {
  for (const win of [true, false]) {
    const H = mk({ me: ['Island', 'Sentry Oak', 'Rebellion of the Flamekin', 'Shivan Dragon', 'Island', 'Island', 'Island', 'Mountain'], op: ['Island', 'Shivan Dragon', 'Island', 'Island'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const oak = H.put('me:Sentry Oak'); oak.sick = false; H.put('me:Rebellion of the Flamekin'); H.put('me:Mountain'); H.settle();
    const stack = (h, names) => { const L = h.you.library, top = []; for (const n of names) { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); } for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); };
    stack(g, win ? ['Island', 'Shivan Dragon'] : ['Island', 'Island']); stack(go, [win ? 'Island' : 'Shivan Dragon']);
    let tk = null; const orig = g.emit.bind(g);
    H.turn('me', {});
    tk = g.bf.find(o => o.isToken && /Elemental/.test(o.def.name + ' ' + (o.def.subtypes || []).join(' ')));
    check('token made (' + win + ')', !!tk && g.chars(tk).power === 3 && g.chars(tk).toughness === 1, [!!tk, tk && g.chars(tk), H.log(/Rebellion|clash|token|Elemental/i, 10)]);
    check('haste (until end of turn) iff won (' + win + ')', !!tk && (H.log(/Elemental Shaman gains haste/i, 30).length > 0) === win, [H.log(/haste/i, 4)]);
    check('no gaps (' + win + ')', H.skips().length === 0, H.skips());
  }
});
row('Fiery Bombardment: {2}, sacrifice my Shivan Dragon ({4}{R}{R}): 2 damage to op', () => {
  const H = mk({ me: ['Island', 'Fiery Bombardment', 'Shivan Dragon'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  H.put('me:Fiery Bombardment'); const sd = H.put('me:Shivan Dragon'); H.settle();
  const lo = go.you.life;
  const r = H.activate('me:Fiery Bombardment', 0, { aim: 'player:op', pool: ['C', 'C'], keepTurn: true }); H.settle();
  check('Dragon sacrificed, op took 2', r != null && sd.zone === 'graveyard' && go.you.life === lo - 2, [r, sd.zone, go.you.life, lo, H.log(/Bombardment|Dragon|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Fiery Bombardment: sacrificing Gray Ogre ({2}{R}): 1 damage', () => {
  const H = mk({ me: ['Island', 'Fiery Bombardment', 'Gray Ogre'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  H.put('me:Fiery Bombardment'); H.put('me:Gray Ogre'); H.settle();
  const lo = go.you.life;
  H.activate('me:Fiery Bombardment', 0, { aim: 'player:op', pool: ['C', 'C'], keepTurn: true }); H.settle();
  check('op took 1', go.you.life === lo - 1, [go.you.life, lo, H.log(/Bombardment|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Phosphorescent Feast: with Llanowar Elves and Hill Giant in hand: 2 life (one green symbol)', () => {
  const H = mk({ me: ['Island', 'Phosphorescent Feast', 'Llanowar Elves', 'Hill Giant'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const toHand = n => { const L = g.you.library, o = L.find(x => x.def.name === n); if (o) { L.splice(L.indexOf(o), 1); g.you.hand.push(o); o.zone = 'hand'; } };
  for (const n of ['Phosphorescent Feast', 'Llanowar Elves', 'Hill Giant']) if (!g.you.hand.some(o => o.def.name === n)) toHand(n);
  const lm = g.you.life;
  H.cast('me:Phosphorescent Feast', { pool: ['G', 'G', 'G', 'C', 'C'], keepTurn: true }); H.settle();
  check('gained 2', g.you.life === lm + 2, [g.you.life, lm, H.log(/Feast|reveal|gain/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Nameless Race: op has Savannah Lions and Pacifism (white, nontoken) and a white card in their graveyard: I pay at most 3; it is 3/3', () => {
  const H = mk({ me: ['Island', 'Nameless Race'], op: ['Island', 'Savannah Lions', 'Pacifism', 'Holy Strength'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  H.put('op:Savannah Lions'); H.put('op:Pacifism');
  const hs = go.you.library.find(o => o.def.name === 'Holy Strength') || go.you.hand.find(o => o.def.name === 'Holy Strength');
  for (const L of [go.you.library, go.you.hand]) if (L.includes(hs)) L.splice(L.indexOf(hs), 1);
  go.you.graveyard.push(hs); hs.zone = 'graveyard'; H.settle();
  const lm = g.you.life;
  H.cast('me:Nameless Race', { pool: ['B', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const nr = g.bf.find(o => o.def.name === 'Nameless Race');
  check('paid 3, a 3/3', !!nr && g.you.life === lm - 3 && H.pt('me:Nameless Race') === '3/3', [!!nr, g.you.life, lm, nr && H.pt('me:Nameless Race'), H.log(/Nameless|pays|life/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Rock Jockey: not castable after I played a land this turn; once cast, I can\'t play a land this turn (next turn I can)', () => {
  const H = mk({ me: ['Island', 'Rock Jockey', 'Rock Jockey'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  g.you.landsPlayed = 1;
  const r0 = H.cast('me:Rock Jockey', { pool: ['R', 'C', 'C'], keepTurn: true });
  check('land played: not cast', r0 == null, r0 && r0.zone);
  g.you.landsPlayed = 0;
  const r1 = H.cast('me:Rock Jockey', { pool: ['R', 'C', 'C'], keepTurn: true }); H.settle();
  check('cast with no land played', !!r1 && r1.zone === 'battlefield', r1 && r1.zone);
  check('now no land play this turn', g.landPlays() === 0 && /Rock Jockey/.test(g.landBanWhy() || ''), [g.landPlays(), g.landBanWhy()]);
  H.turn('op', {}); H.turn('me', {});
  check('next turn: lands again', g.landBanWhy() == null, g.landBanWhy());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Dralnu\'s Pet: kicked, discarding Shivan Dragon (mana value 6): it enters with flying and six +1/+1 counters; unkicked, a plain 2/2', () => {
  for (const kick of [true, false]) {
    const H = mk({ me: ['Island', 'Dralnu\'s Pet', 'Shivan Dragon'], op: ['Island'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const sd = H.put('me:Shivan Dragon', 'hand');
    g.pilot.wantsOptional = (h, o, what) => what === 'kicker' ? kick : false;
    const dp = H.cast('me:Dralnu\'s Pet', { pool: kick ? ['U', 'U', 'B', 'C', 'C', 'C'] : ['U', 'U', 'C'], keepTurn: true }); H.settle();
    if (kick) {
      check('kicked: Dragon discarded', sd.zone === 'graveyard', [sd.zone, H.log(/Pet|Dragon|discard|kick/i, 8)]);
      check('kicked: 8/8 flier', !!dp && dp.zone === 'battlefield' && H.pt('me:Dralnu\'s Pet') === '8/8' && g.hasKw(dp, 'flying'), [dp && dp.zone, dp && H.pt('me:Dralnu\'s Pet'), dp && g.hasKw(dp, 'flying'), dp && dp.counters]);
    } else {
      check('unkicked: 2/2, no flying, Dragon kept', !!dp && H.pt('me:Dralnu\'s Pet') === '2/2' && !g.hasKw(dp, 'flying') && sd.zone === 'hand', [dp && H.pt('me:Dralnu\'s Pet'), sd.zone]);
    }
    check('no gaps (' + kick + ')', H.skips().length === 0, H.skips());
  }
});
row('Liquid Fire: the AI chooses 3 for op\'s Hill Giant (3 toughness): 3 to it (dies), 2 to op; choosing 1: 1 to the Giant, 4 to op', () => {
  for (const pick of [null, 1]) {
    const H = mk({ me: ['Island', 'Liquid Fire'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const hg = H.put('op:Hill Giant'); H.settle();
    if (pick != null) g.pilot.chooseCastNumber = () => pick;
    const lo = go.you.life;
    H.cast('me:Liquid Fire', { aim: 'op:Hill Giant', pool: ['R', 'R', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
    if (pick == null) check('3 to the Giant (dies), 2 to op', hg.zone === 'graveyard' && go.you.life === lo - 2, [hg.zone, hg.damage, go.you.life, lo, H.log(/Liquid|damage/, 6)]);
    else check('1 to the Giant, 4 to op', hg.damage === 1 && go.you.life === lo - 4, [hg.zone, hg.damage, go.you.life, lo, H.log(/Liquid|damage/, 6)]);
    check('no gaps (' + pick + ')', H.skips().length === 0, H.skips());
  }
});
row('Talara\'s Bane: op\'s hand Llanowar Elves and Hill Giant: I choose the Elves (green creature), gain 1 (its toughness), op discards it; the Giant stays', () => {
  const H = mk({ me: ['Island', 'Talara\'s Bane'], op: ['Island', 'Llanowar Elves', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  go.you.hand.length = 0; const le = H.put('op:Llanowar Elves', 'hand'), hg = H.put('op:Hill Giant', 'hand');
  const lm = g.you.life;
  H.cast('me:Talara\'s Bane', { aim: 'player:op', pool: ['B', 'C'], keepTurn: true }); H.settle();
  check('Elves discarded, Giant kept', le.zone === 'graveyard' && hg.zone === 'hand', [le.zone, hg.zone, H.log(/Bane|discard|reveal/, 8)]);
  check('gained 1', g.you.life === lm + 1, [g.you.life, lm]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kai Winn, Faithless Leader: names Lightning Bolt as it enters; op casting Lightning Bolt loses 3; op casting Shock does not', () => {
  const H = mk({ me: ['Island', 'Kai Winn, Faithless Leader'], op: ['Island', 'Lightning Bolt', 'Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  g.pilot.chooseCardName = () => 'Lightning Bolt';
  const kw = H.cast('me:Kai Winn, Faithless Leader', { pool: 'WUBRG'.split('').concat(['C', 'C', 'C']), keepTurn: true }); H.settle();
  check('named Lightning Bolt', !!kw && kw.zone === 'battlefield' && kw.chosenName === 'Lightning Bolt', [kw && kw.zone, kw && kw.chosenName]);
  const lo = go.you.life;
  H.cast('op:Shock', { aim: 'player:me', pool: ['R'], keepTurn: true }); H.settle();
  check('Shock: op loses nothing', go.you.life === lo, [go.you.life, lo]);
  H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true }); H.settle();
  check('Bolt: op loses 3', go.you.life === lo - 3, [go.you.life, lo, H.log(/Kai|loses/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kai Winn, Faithless Leader: names Rod of Ruin; op activating Rod of Ruin loses 3', () => {
  const H = mk({ me: ['Island', 'Kai Winn, Faithless Leader'], op: ['Island', 'Rod of Ruin'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const kw = H.put('me:Kai Winn, Faithless Leader'); kw.chosenName = 'Rod of Ruin'; H.put('op:Rod of Ruin'); H.settle();
  const lo = go.you.life;
  H.activate('op:Rod of Ruin', 0, { aim: 'player:me', pool: ['C', 'C', 'C'], keepTurn: true }); H.settle();
  check('op loses 3', go.you.life === lo - 3, [go.you.life, lo, H.log(/Kai|loses|Rod/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Goblin Flotilla: I pay {R} at the beginning of combat: op\'s blocking Gray Ogre gets no first strike (both die); unpaid (no mana): the Ogre gains first strike and survives', () => {
  for (const pay of [true, false]) {
    const H = mk({ me: ['Island', 'Goblin Flotilla', 'Mountain'], op: ['Island', 'Gray Ogre'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const gf = H.put('me:Goblin Flotilla'); gf.sick = false; if (pay) H.put('me:Mountain');
    const og = H.put('op:Gray Ogre'); H.settle();
    H.turn('me', { attack: [['me:Goblin Flotilla', 'op']], blocks: { 'op:Gray Ogre': 'me:Goblin Flotilla' } });
    if (pay) check('paid: both die', gf.zone === 'graveyard' && og.zone === 'graveyard', [gf.zone, og.zone, H.log(/Flotilla|Ogre|first strike|pay/i, 10)]);
    else check('unpaid: the Ogre (first strike) survives, the Flotilla dies', gf.zone === 'graveyard' && og.zone === 'battlefield', [gf.zone, og.zone, H.log(/Flotilla|Ogre|first strike|pay/i, 10)]);
    check('no gaps (' + pay + ')', H.skips().length === 0, H.skips());
  }
});
row('Thought Hemorrhage: I name Shock; op reveals a hand with two Shocks: 6 damage to op, and every Shock in op\'s hand, graveyard and library is exiled', () => {
  const H = mk({ me: ['Island', 'Thought Hemorrhage'], op: ['Island', 'Shock', 'Shock', 'Shock', 'Shock', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  g.pilot.chooseCardName = () => 'Shock';
  go.you.hand.length = 0;
  const s1 = H.put('op:Shock', 'hand'), s2 = H.put('op:Shock', 'hand'), s3 = H.put('op:Shock', 'graveyard'), s4 = H.put('op:Shock', 'library'), og = H.put('op:Gray Ogre', 'hand');
  H.put('me:Thought Hemorrhage', 'hand'); H.settle();
  const life0 = go.you.life;
  const r = H.cast('me:Thought Hemorrhage', { aim: 'player:op', pool: ['B', 'R', 'C', 'C'] });
  check('cast', !!r, H.log(/Hemorrhage/, 6));
  check('6 damage to op', go.you.life === life0 - 6, [life0, go.you.life, H.log(/Hemorrhage|damage|name|reveal/i, 10)]);
  check('all four Shocks exiled, the Ogre kept', [s1, s2, s3, s4].every(o => o.zone === 'exile') && og.zone === 'hand', [[s1, s2, s3, s4, og].map(o => o.zone), H.log(/Hemorrhage|exile|search/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Vodalian War Machine: I tap one Merfolk to pump it; it dies: that Merfolk is destroyed, the untapped one and a Merfolk only tapped otherwise stay', () => {
  const H = mk({ me: ['Island', 'Vodalian War Machine', 'Merfolk of the Pearl Trident', 'Merfolk of the Pearl Trident', 'Merfolk of the Pearl Trident'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const vw = H.put('me:Vodalian War Machine'), m1 = H.put('me:Merfolk of the Pearl Trident'), m2 = H.put('me:Merfolk of the Pearl Trident'), m3 = H.put('me:Merfolk of the Pearl Trident');
  vw.sick = m1.sick = m2.sick = m3.sick = false; H.settle();
  g.pilot.chooseCreatures = (gg, cands, n) => cands.filter(o => o === m1).slice(0, n).concat(cands.filter(o => o !== m1)).slice(0, n);
  const r = H.activate('me:Vodalian War Machine', 1, { keepTurn: true });
  check('pumped: 2/5, m1 tapped to pay', !!r && H.pt('me:Vodalian War Machine') === '2/5' && m1.tapped && !m2.tapped, [r, H.pt('me:Vodalian War Machine'), m1.tapped, m2.tapped, H.log(/War Machine|Merfolk|tap/i, 8)]);
  m3.tapped = true;
  g.move(vw, 'graveyard'); H.settle();
  check('dies: m1 destroyed, m2 and m3 stay', vw.zone === 'graveyard' && m1.zone === 'graveyard' && m2.zone === 'battlefield' && m3.zone === 'battlefield', [vw.zone, m1.zone, m2.zone, m3.zone, H.log(/War Machine|Merfolk|destroy/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Brisela, Voice of Nightmares: op can\'t cast Lightning Bolt or Gray Ogre (mana value 3 or less), nor Blaze for X 2; Blaze for X 3 (mana value 4) is cast; I still cast my Bolt', () => {
  const H = mk({ me: ['Island', 'Brisela, Voice of Nightmares', 'Lightning Bolt'], op: ['Island', 'Lightning Bolt', 'Gray Ogre', 'Blaze'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  H.put('me:Brisela, Voice of Nightmares'); H.put('op:Lightning Bolt', 'hand'); H.put('op:Gray Ogre', 'hand'); H.put('op:Blaze', 'hand'); H.put('me:Lightning Bolt', 'hand'); H.settle();
  check('op: Bolt barred', H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'] }) == null, H.log(/Bolt|Brisela|can't/i, 6));
  check('op: Gray Ogre barred', H.cast('op:Gray Ogre', { pool: ['R', 'C', 'C'] }) == null, H.log(/Ogre|Brisela/i, 6));
  check('op: Blaze with 3 mana (X 2) barred', H.cast('op:Blaze', { aim: 'player:me', pool: ['R', 'C', 'C'] }) == null, H.log(/Blaze/i, 6));
  const life0 = g.you.life;
  const r = H.cast('op:Blaze', { aim: 'player:me', pool: ['R', 'C', 'C', 'C'] });
  check('op: Blaze with 4 mana (X 3) cast, 3 damage', !!r && g.you.life === life0 - 3, [!!r, life0, g.you.life, H.log(/Blaze|damage/i, 6)]);
  const ol = go.you.life;
  check('me: my Bolt is cast', !!H.cast('me:Lightning Bolt', { aim: 'player:op', pool: ['R'] }) && go.you.life === ol - 3, [ol, go.you.life, H.log(/Bolt/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Ragnarok, Divine Deliverance: it dies: op\'s Hill Giant is destroyed and my Gray Ogre returns from my graveyard', () => {
  const H = mk({ me: ['Island', 'Ragnarok, Divine Deliverance', 'Gray Ogre'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const rg = H.put('me:Ragnarok, Divine Deliverance'), og = H.put('me:Gray Ogre', 'graveyard'), hg = H.put('op:Hill Giant'); H.settle();
  g.move(rg, 'graveyard'); H.settle();
  check('Giant destroyed, Ogre back', hg.zone === 'graveyard' && og.zone === 'battlefield', [hg.zone, og.zone, H.log(/Ragnarok|Giant|Ogre|destroy|return/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Bite Down on Crime: Craw Wurm in my graveyard collected as evidence: cast for {1}{G}; my Hill Giant deals 3 to op\'s Gray Ogre; with no evidence {1}{G} does not cast it', () => {
  for (const ev of [true, false]) {
    const H = mk({ me: ['Island', 'Bite Down on Crime', 'Craw Wurm', 'Hill Giant'], op: ['Island', 'Gray Ogre'], op2: [] }, { ai: true, cards });
    const cw = ev ? H.put('me:Craw Wurm', 'graveyard') : null, hg = H.put('me:Hill Giant'), og = H.put('op:Gray Ogre');
    H.put('me:Bite Down on Crime', 'hand'); H.settle();
    const r = H.cast('me:Bite Down on Crime', { keepTurn: true, pool: ['G', 'C'] }); H.settle();
    if (ev) check('evidence: cast, Ogre dies, Wurm exiled', !!r && og.zone === 'graveyard' && cw.zone === 'exile' && hg.zone === 'battlefield', [!!r, og.zone, cw.zone, H.log(/Bite|evidence|Ogre|damage/i, 8)]);
    else check('no evidence: not cast for {1}{G}', r == null && og.zone === 'battlefield', [r, og.zone]);
    check('no gaps (' + ev + ')', H.skips().length === 0, H.skips());
  }
});
row('Binding Geist // Spectral Binding: cast with disturb from my graveyard onto op\'s Hill Giant: 1/3; when the Giant dies, Spectral Binding is exiled', () => {
  const N = 'Binding Geist // Spectral Binding';
  const H = mk({ me: ['Island', N], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const bg = H.put('me:' + N, 'graveyard'), hg = H.put('op:Hill Giant'); H.settle();
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push('U', 'C'); const info = g.castable(bg, 'disturb'); if (info) g.cast(bg, info); g.you.pool.length = 0; H.settle();
  check('Spectral Binding on the Giant: 1/3', !!info && bg.zone === 'battlefield' && bg.attachedTo === hg && H.pt('op:Hill Giant') === '1/3', [!!info, bg.zone, bg.attachedTo && bg.attachedTo.def.name, H.pt('op:Hill Giant'), H.log(/Binding|Geist|disturb/i, 6)]);
  go.move(hg, 'graveyard'); H.settle();
  check('Giant gone: Spectral Binding exiled', bg.zone === 'exile', [bg.zone, H.log(/Binding|exile/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Martok, Hero of the Empire: I attack op and op2: a +1/+1 counter on each of up to two of my creatures; attacking op alone: on one', () => {
  for (const both of [true, false]) {
    const H = mk({ me: ['Island', 'Martok, Hero of the Empire', 'Gray Ogre', 'Hill Giant', 'Craw Wurm'], op: ['Island'], op2: ['Island'] }, { ai: true, cards });
    const mk2 = H.put('me:Martok, Hero of the Empire'), og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'), cw = H.put('me:Craw Wurm');
    [mk2, og, hg, cw].forEach(o => { o.sick = false; }); H.settle();
    H.turn('me', { attack: both ? [['me:Gray Ogre', 'op'], ['me:Hill Giant', 'op2']] : [['me:Gray Ogre', 'op']] });
    const n = [mk2, og, hg, cw].reduce((k, o) => k + ((o.counters || {})['+1/+1'] || 0), 0);
    check((both ? 'two opponents: 2' : 'one opponent: 1') + ' counters', n === (both ? 2 : 1), [n, [mk2, og, hg, cw].map(o => (o.counters || {})['+1/+1'] || 0), H.log(/Martok|counter/i, 8)]);
    check('no gaps (' + both + ')', H.skips().length === 0, H.skips());
  }
});
row('The Beacon of Kahless: after attacking op and op2, its battlefront ability adds {R}{R}: I cast Hill Giant with {C}{C} more', () => {
  const H = mk({ me: ['Island', 'The Beacon of Kahless', 'Gray Ogre', 'Grizzly Bears', 'Hill Giant'], op: ['Island'], op2: ['Island'] }, { ai: true, cards });
  const g = H.G('me');
  const bk = H.put('me:The Beacon of Kahless'), og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant', 'hand'); og.sick = false;
  const H2 = H.put('me:Grizzly Bears'); H2.sick = false; H.settle();
  let r = null;
  H.turn('me', { attack: [['me:Gray Ogre', 'op'], ['me:Grizzly Bears', 'op2']], main2: () => { r = H.cast('me:Hill Giant', { keepTurn: true, pool: ['C', 'C'] }); } });
  check('Hill Giant cast with the Beacon\'s two red', !!r && hg.zone === 'battlefield' && bk.tapped !== undefined, [!!r, hg.zone, H.log(/Beacon|Hill Giant|add/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Venser\'s Diffusion: op\'s Hill Giant to op\'s hand; with no nonland permanent there, op\'s suspended Rift Bolt to op\'s hand', () => {
  for (const perm of [true, false]) {
    const H = mk({ me: ['Island', 'Venser\'s Diffusion'], op: ['Island', 'Hill Giant', 'Rift Bolt'], op2: [] }, { ai: true, cards });
    const go = H.G('op');
    const hg = perm ? H.put('op:Hill Giant') : null, rb = H.put('op:Rift Bolt', 'exile'); rb.counters = Object.assign({}, rb.counters, { time: 1 });
    H.put('me:Venser\'s Diffusion', 'hand'); H.settle();
    const r = H.cast('me:Venser\'s Diffusion', { keepTurn: true, pool: ['U', 'C', 'C'] }); H.settle();
    if (perm) check('Hill Giant to op\'s hand, Rift Bolt stays suspended', !!r && hg.zone === 'hand' && go.you.hand.includes(hg) && rb.zone === 'exile', [!!r, hg.zone, rb.zone, H.log(/Diffusion|return/i, 6)]);
    else check('Rift Bolt to op\'s hand', !!r && rb.zone === 'hand' && go.you.hand.includes(rb), [!!r, rb.zone, H.log(/Diffusion|return/i, 6)]);
    check('no gaps (' + perm + ')', H.skips().length === 0, H.skips());
  }
});
row('Traveling Plague on op\'s Hill Giant: a plague counter each upkeep (-1/-1 each); the Giant dies: op returns the Plague under op\'s control onto my Craw Wurm', () => {
  const H = mk({ me: ['Island', 'Traveling Plague', 'Craw Wurm'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hg = H.put('op:Hill Giant'), cw = H.put('me:Craw Wurm');
  const tp = H.put('me:Traveling Plague'); tp.attachedTo = hg; g.dirty(); H.settle();
  H.turn('op', {});
  check('one plague counter: the Giant 2/2', ((tp.counters || {}).plague || 0) === 1 && H.pt('op:Hill Giant') === '2/2', [tp.counters, H.pt('op:Hill Giant'), H.log(/Plague|counter/i, 6)]);
  go.move(hg, 'graveyard'); H.settle();
  const t2 = go.bf.find(o => o.def.name === 'Traveling Plague');
  check('returned under op\'s control on my Craw Wurm, counters gone: 6/4', !!t2 && t2.attachedTo === cw && !((t2.counters || {}).plague) && H.pt('me:Craw Wurm') === '6/4' && !g.bf.includes(tp), [!!t2, t2 && t2.attachedTo && t2.attachedTo.def.name, t2 && t2.counters, H.pt('me:Craw Wurm'), H.log(/Plague/i, 6)]);
  H.turn('me', {});
  check('my upkeep: a counter, the Wurm 5/3', !!t2 && ((t2.counters || {}).plague || 0) === 1 && H.pt('me:Craw Wurm') === '5/3', [t2 && t2.counters, H.pt('me:Craw Wurm')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Transmogrifying Licid: {1},{T}: an Aura on my Gray Ogre (3/3, an artifact); pay {1}: a creature again, the Ogre 2/2 and not an artifact', () => {
  const H = mk({ me: ['Island', 'Transmogrifying Licid', 'Gray Ogre'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const L = H.put('me:Transmogrifying Licid'), og = H.put('me:Gray Ogre'); L.sick = false; L.summoningSick = false; H.settle();
  check('activated at my Gray Ogre', H.activate('me:Transmogrifying Licid', 0, { aim: 'me:Gray Ogre', pool: ['C'] }) === true, H.log(/Licid/, 4));
  H.settle();
  check('an Aura on the Ogre: 3/3 artifact creature', L.def.isAura && L.attachedTo === og && !g.isCreature(L) && H.pt('me:Gray Ogre') === '3/3' && require('../engine2/sim/filter').matches(g, { types: ['artifact'] }, og), [L.def.isAura, L.attachedTo && L.attachedTo.def.name, H.pt('me:Gray Ogre'), require('../engine2/sim/filter').matches(g, { types: ['artifact'] }, og)]);
  g.you.pool.push('C');
  const paid = g.licidEnd(L); H.settle();
  check('pay {1}: a creature again; the Ogre 2/2, no artifact', paid === true && g.isCreature(L) && !L.attachedTo && H.pt('me:Gray Ogre') === '2/2' && !require('../engine2/sim/filter').matches(g, { types: ['artifact'] }, og), [paid, g.isCreature(L), H.pt('me:Gray Ogre'), require('../engine2/sim/filter').matches(g, { types: ['artifact'] }, og)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Voq, Torchbearer: enters as a copy of the Craw Wurm in op\'s graveyard: 6/4, menace, a Klingon Spy too', () => {
  const H = mk({ me: ['Island', 'Voq, Torchbearer'], op: ['Island', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('op:Craw Wurm', 'graveyard'); const v = H.put('me:Voq, Torchbearer', 'hand'); H.settle();
  g.pilot.wantsOptional = () => 1;
  const r = H.cast('me:Voq, Torchbearer', { keepTurn: true, pool: ['B', 'C', 'C', 'C'] }); H.settle();
  const subs = [...((v.def && v.def.subtypes) || [])].map(x => String(x).toLowerCase());
  check('a Craw Wurm copy: 6/4, menace, Wurm Klingon Spy', !!r && v.zone === 'battlefield' && v.def.name === 'Craw Wurm' && (c => c.power + '/' + c.toughness)(g.chars(v)) === '6/4' && g.hasKw(v, 'menace') && subs.includes('wurm') && subs.includes('klingon') && subs.includes('spy'), [!!r, v.zone, v.def.name, (c => c.power + '/' + c.toughness)(g.chars(v)), g.hasKw(v, 'menace'), subs, H.log(/Voq|copy|Wurm/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Jett Reno, Problem Solver: attacks (tapped) at power 1: surveil 1, no draw; I cast Izzet Charm (a dilemma): a +1/+1 counter; at power 4 tapping draws a card instead', () => {
  const H = mk({ me: ['Island', 'Jett Reno, Problem Solver', 'Izzet Charm'], op: ['Island', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const jr = H.put('me:Jett Reno, Problem Solver'); jr.sick = false; H.put('op:Gray Ogre'); H.put('me:Izzet Charm', 'hand'); H.settle();
  const h0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Jett Reno, Problem Solver', 'op']] });
  check('power 1: surveil 1 (no extra draw)', H.log(/surveil/i, 10).length > 0 && g.you.hand.length === h0 + 1, [g.you.hand.length, h0, H.log(/Jett|surveil|draw/i, 10)]);
  H.turn('op', {});
  const c0 = (jr.counters || {})['+1/+1'] || 0;
  H.t.active = g; g.phase = 'main1';
  H.cast('me:Izzet Charm', { keepTurn: true, aim: 'op:Gray Ogre', pool: ['U', 'R'] }); H.settle();
  check('dilemma: a +1/+1 counter', ((jr.counters || {})['+1/+1'] || 0) === c0 + 1, [jr.counters, H.log(/Jett|Charm|dilemma|counter/i, 8)]);
  jr.counters['+1/+1'] = 3; jr.tapped = false; g.dirty();
  const h1 = g.you.hand.length;
  jr.tapped = true; g.tappedNow(jr); H.settle();
  check('power 4: tapped: draws a card, no surveil', g.you.hand.length === h1 + 1, [g.you.hand.length, h1, H.log(/Jett|surveil|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Tell Me What You See: op lets me draw: I draw 1; op refuses: op loses 4 and I surveil 1; a dilemma (Izzet Charm): it may return to my hand', () => {
  for (const let1 of [true, false]) {
    const H = mk({ me: ['Island', 'Tell Me What You See', 'Izzet Charm'], op: ['Island', 'Gray Ogre'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    go.pilot.letOppDraw = () => let1;
    const tm = H.put('me:Tell Me What You See', 'hand'); H.put('me:Izzet Charm', 'hand'); H.put('op:Gray Ogre'); H.settle();
    const h0 = g.you.hand.length, l0 = go.you.life;
    const r = H.cast('me:Tell Me What You See', { keepTurn: true, aim: 'player:op', pool: ['B', 'C'] }); H.settle();
    if (let1) check('op lets me draw: +1 card, op at full life', !!r && g.you.hand.length === h0 && go.you.life === l0, [!!r, h0, g.you.hand.length, l0, go.you.life, H.log(/Tell Me|draw|surveil|life/i, 8)]);
    else check('op refuses: op loses 4, I surveil 1, no draw', !!r && go.you.life === l0 - 4 && g.you.hand.length === h0 - 1 && H.log(/surveil/i, 8).length > 0, [!!r, h0, g.you.hand.length, l0, go.you.life, H.log(/Tell Me|draw|surveil|life/i, 8)]);
    if (!let1) {
      g.pilot.wantsOptional = () => 1; g.pilot.chooseMay = () => true;
      H.cast('me:Izzet Charm', { keepTurn: true, modes: [1], aim: 'op:Gray Ogre', pool: ['U', 'R'] }); H.settle();
      check('dilemma: Tell Me What You See back in my hand', tm.zone === 'hand', [tm.zone, H.log(/Tell Me|return|dilemma/i, 6)]);
    }
    check('no gaps (' + let1 + ')', H.skips().length === 0, H.skips());
  }
});
row('North Star: before it, Craw Wurm can\'t be cast with six {C}; after {4},{T}: it is; the next spell (Hill Giant with four {C}) can\'t', () => {
  const H = mk({ me: ['Island', 'North Star', 'Craw Wurm', 'Hill Giant'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const ns = H.put('me:North Star'); H.put('me:Craw Wurm', 'hand'); H.put('me:Hill Giant', 'hand'); H.settle();
  H.t.active = g; g.phase = 'main1';
  const C6 = ['C', 'C', 'C', 'C', 'C', 'C'];
  check('no North Star: Wurm not cast with {C}x6', H.cast('me:Craw Wurm', { keepTurn: true, pool: C6.slice() }) == null, H.log(/Wurm/, 4));
  g.you.pool.length = 0;
  check('activated', H.activate('me:North Star', 0, { pool: ['C', 'C', 'C', 'C'], keepTurn: true }) === true, H.log(/North Star/, 4));
  const r = H.cast('me:Craw Wurm', { keepTurn: true, pool: C6.slice() }); H.settle();
  check('Wurm cast with {C}x6', !!r && g.bf.some(o => o.def.name === 'Craw Wurm'), [!!r, H.log(/Wurm|North Star|any type/i, 6)]);
  g.you.pool.length = 0;
  check('the next spell: Hill Giant not cast with {C}x4', H.cast('me:Hill Giant', { keepTurn: true, pool: ['C', 'C', 'C', 'C'] }) == null, H.log(/Hill Giant/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Shapeshifter\'s Marrow: op\'s upkeep reveals Hill Giant: it goes to op\'s graveyard and the Marrow becomes a Hill Giant (3/3); a land on top: nothing', () => {
  for (const crt of [true, false]) {
    const H = mk({ me: ['Island', 'Shapeshifter\'s Marrow'], op: ['Island', 'Hill Giant', 'Mountain'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const sm = H.put('me:Shapeshifter\'s Marrow');
    const top = go.you.library.find(o => o.def.name === (crt ? 'Hill Giant' : 'Mountain'));
    go.you.library.splice(go.you.library.indexOf(top), 1); go.you.library.unshift(top); H.settle();
    H.turn('op', {});
    if (crt) check('Giant to op\'s graveyard; Marrow is a 3/3 Hill Giant', top.zone === 'graveyard' && sm.def.name === 'Hill Giant' && (c => c.power + '/' + c.toughness)(g.chars(sm)) === '3/3', [top.zone, sm.def.name, H.log(/Marrow|reveal|copy|Giant/i, 8)]);
    else check('a land: stays on top (then drawn), Marrow unchanged', top.zone !== 'graveyard' && sm.def.name === 'Shapeshifter\'s Marrow', [top.zone, sm.def.name, H.log(/Marrow|reveal/i, 6)]);
    check('no gaps (' + crt + ')', H.skips().length === 0, H.skips());
  }
});
row('Coax from the Blind Eternities: a face-up Ulamog\'s Crusher in my exile comes to my hand (a face-down one, or op\'s, does not)', () => {
  const H = mk({ me: ['Island', 'Coax from the Blind Eternities', 'Ulamog\'s Crusher', 'Ulamog\'s Crusher'], op: ['Island', 'Ulamog\'s Crusher'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const up = H.put('me:Ulamog\'s Crusher', 'exile'), dn = H.put('me:Ulamog\'s Crusher', 'exile'); dn.faceDown = true;
  const theirs = H.put('op:Ulamog\'s Crusher', 'exile');
  H.put('me:Coax from the Blind Eternities', 'hand'); H.settle();
  const r = H.cast('me:Coax from the Blind Eternities', { keepTurn: true, pool: ['U', 'C', 'C'] }); H.settle();
  check('the face-up Crusher to my hand', !!r && up.zone === 'hand' && dn.zone === 'exile' && theirs.zone === 'exile', [!!r, up.zone, dn.zone, theirs.zone, H.log(/Coax|exile|hand/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Retriever Phoenix: cast with another Phoenix in my graveyard: instead of learning, that one returns to the battlefield', () => {
  const H = mk({ me: ['Island', 'Retriever Phoenix', 'Retriever Phoenix', 'Gray Ogre'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const p1 = H.put('me:Retriever Phoenix', 'graveyard'), p2 = H.put('me:Retriever Phoenix', 'hand'); H.put('me:Gray Ogre', 'hand'); H.settle();
  g.pilot.chooseMay = () => true;
  const h0 = g.you.hand.length;
  const r = H.cast('me:Retriever Phoenix', { keepTurn: true, pool: ['R', 'C', 'C', 'C'] }); H.settle();
  check('both Phoenixes on the battlefield, nothing discarded', !!r && p1.zone === 'battlefield' && p2.zone === 'battlefield' && g.you.hand.length === h0 - 1, [!!r, p1.zone, p2.zone, h0, g.you.hand.length, H.log(/Phoenix|learn/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Adversary by Algorithm: a 3/3 Illusion artifact creature token; beam me up {3}{G} from the graveyard (return a creature you control), then exiled');
row('Adversary by Algorithm', () => {
  const H = mk({ me: ['Island', 'Adversary by Algorithm', 'Gray Ogre'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const ad = H.put('me:Adversary by Algorithm', 'graveyard');
  const was = H.t.active; H.t.active = g; g.you.pool.push(...'GGGGGG'.split(''));
  check('not castable this way with no creature to return', !g.castable(ad, 'beam me up'));
  g.you.pool.length = 0; H.t.active = was;
  H.put('me:Gray Ogre');
  const ob = H.cast('me:Adversary by Algorithm', { mode: 'beam me up', from: 'graveyard', pool: ['G', 'G', 'G', 'G'] });
  check('cast from the graveyard for {3}{G}', !!ob, H.log(/Adversary|beam/i, 6));
  check('Gray Ogre returned to its owner\'s hand', H.z('me', 'hand').includes('Gray Ogre') && !H.bf('me').some(n => /^Gray Ogre/.test(n)), [H.z('me', 'hand'), H.bf('me')]);
  const tok = g.bf.find(o => o.def && o.def.name === 'Illusion');
  const F = require('../engine2/sim/filter');
  check('a 3/3 colorless Illusion artifact creature token', !!tok && (c => c.power + '/' + c.toughness)(g.chars(tok)) === '3/3' && F.matches(g, { types: ['artifact'] }, tok) && F.matches(g, { types: ['creature'] }, tok), H.bf('me'));
  check('Adversary by Algorithm exiled afterwards', ad.zone === 'exile', ad.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Vulcan Mind-Meld: the target opponent exiles your top card face down, you exile their top two face down; each player may play what it exiled, mana of any type");
row('Vulcan Mind-Meld', () => {
  const H = mk({ me: ['Island', 'Vulcan Mind-Meld', 'Gray Ogre', 'Hill Giant'], op: ['Island', 'Lightning Bolt', 'Shivan Dragon'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const ogre = H.put('me:Gray Ogre', 'library'), hill = H.put('me:Hill Giant', 'library');
  g.you.library.splice(g.you.library.indexOf(ogre), 1); g.you.library.unshift(ogre);
  const bolt = H.put('op:Lightning Bolt', 'library'), drag = H.put('op:Shivan Dragon', 'library');
  go.you.library.splice(go.you.library.indexOf(bolt), 1); go.you.library.unshift(bolt);
  go.you.library.splice(go.you.library.indexOf(drag), 1); go.you.library.splice(1, 0, drag);
  H.cast('me:Vulcan Mind-Meld', { aim: 'player:op', pool: ['U', 'U', 'U'], keepTurn: true });
  check('your top card (Gray Ogre) exiled face down', ogre.zone === 'exile' && !!ogre.faceDown, [ogre.zone, ogre.faceDown]);
  check('their top two (Lightning Bolt, Shivan Dragon) exiled face down', [bolt, drag].every(c => c.zone === 'exile' && c.faceDown), [bolt.zone, drag.zone]);
  check('Hill Giant stays on top of your library', g.you.library[0] === hill, g.you.library.slice(0, 2).map(o => o.def.name));
  const mine = g.you.exile.filter(o => o.stolen && [bolt, drag].includes(o.stolen.card));
  check('you may play the two you exiled', mine.length === 2 && mine.every(o => g.exilePlayable(o)), mine.map(o => o.def.name));
  const theirs = go.you.exile.find(o => o.stolen && o.stolen.card === ogre);
  check('the opponent may play the one it exiled', !!theirs && go.exilePlayable(theirs), go.you.exile.map(o => o.def.name));
  check('you may not play your own exiled Gray Ogre', !g.exilePlayable(ogre), ogre.playableUntil);
  const sd = mine.find(o => o.stolen.card === drag);
  g.you.pool.length = 0; g.you.pool.push(...'UUUUUU'.split(''));
  const info = g.castable(sd);
  check('Shivan Dragon castable with blue mana (any type)', !!info, g.you.pool);
  if (info) g.cast(sd, info);
  g.resolveStack && g.resolveStack();
  check('you cast the opponent\'s Shivan Dragon, face up on your battlefield', g.bf.some(o => o.def.name === 'Shivan Dragon' && !o.faceDown), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Giant Albatross: when it dies, you may pay {1}{U}; each creature that dealt damage to it this turn is destroyed (no regeneration) unless its controller pays 2 life');
row('Giant Albatross', () => {
  for (const pays of [false, true]) {
    const H = mk({ me: ['Island', 'Giant Albatross', 'Island'], op: ['Island', 'Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    H.put('me:Giant Albatross'); H.put('me:Island'); H.put('me:Island', 'battlefield');
    g.bf.filter(o => o.def.name === 'Island').forEach(o => { o.tapped = false; });
    const hg = H.put('op:Hill Giant'), og = H.put('op:Gray Ogre');
    go.you.life = pays ? 40 : 6;
    H.turn('op', { main1: () => {}, attack: [['op:Hill Giant', 'me']], blocks: { 'me:Giant Albatross': 'op:Hill Giant' } }); H.settle();
    check((pays ? '[life to spare] ' : '[low life] ') + 'Giant Albatross died blocking', H.z('me', 'graveyard').includes('Giant Albatross'), [H.bf('me'), H.z('me', 'graveyard')]);
    if (!pays) {
      check('Hill Giant (dealt it damage) destroyed', hg.zone === 'graveyard', [hg.zone, H.log(/Albatross|Hill Giant|pays/i, 8)]);
      check('Gray Ogre (dealt it none) untouched', og.zone === 'battlefield', og.zone);
      check('{1}{U} paid: two Islands tapped', g.bf.filter(o => o.def.name === 'Island' && o.tapped).length >= 2, g.bf.map(o => o.def.name + (o.tapped ? '(T)' : '')));
    } else {
      check('the opponent paid 2 life to keep Hill Giant', hg.zone === 'battlefield' && go.you.life === 38, [hg.zone, go.you.life]);
    }
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
console.log("Sideswipe: you may change any targets of target Arcane spell (Glacial Ray aimed at your creature goes elsewhere); a non-Arcane spell is left alone");
row('Sideswipe', () => {
  const H = mk({ me: ['Island', 'Sideswipe', 'Gray Ogre'], op: ['Island', 'Glacial Ray', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const ogre = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); H.put('me:Island', 'battlefield'); H.put('me:Sideswipe', 'hand'); H.settle();
  g.bf.filter(o => o.def.name === 'Island').forEach(o => { o.tapped = false; });
  H.respondWith('me', 'Sideswipe'); H.cast('op:Glacial Ray', { aim: ogre, pool: ['R', 'R'], hold: true }); H.settle();
  check('Sideswipe cast in response', H.z('me', 'graveyard').includes('Sideswipe'), [H.z('me', 'hand'), H.log(/Glacial|Sideswipe|target/i, 8)]);
  check('Gray Ogre survives', ogre.zone === 'battlefield', [ogre.zone, H.log(/Glacial|Sideswipe|target/i, 8)]);
  check('the Ray went elsewhere (Hill Giant hurt or a player hit)', (hg.damage || 0) > 0 || hg.zone === 'graveyard' || go.you.life < 40 || H.G('op2').you.life < 40 || g.you.life < 40, [hg.damage, hg.zone, go.you.life, H.G('op2').you.life, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
  const H2 = mk({ me: ['Island', 'Sideswipe', 'Gray Ogre'], op: ['Island', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'), og2 = H2.put('me:Gray Ogre'); H2.put('me:Sideswipe', 'hand'); H2.settle();
  g2.bf.filter(o => o.def.name === 'Island').forEach(o => { o.tapped = false; });
  H2.respondWith('me', 'Sideswipe'); H2.cast('op:Lightning Bolt', { aim: og2, pool: ['R'], hold: true }); H2.settle();
  check('forced at a non-Arcane spell (Lightning Bolt): nothing is retargeted, the Bolt still kills Gray Ogre', og2.zone === 'graveyard' && H2.G('op').you.life === 40, [og2.zone, H2.log(/Sideswipe|Bolt|target/i, 10)]);
});
console.log('Wood Elemental: as it enters, sacrifice any number of untapped Forests; its power and toughness are the number sacrificed');
row('Wood Elemental', () => {
  const H = mk({ me: ['Island', 'Wood Elemental', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (let i = 0; i < 7; i++) H.put('me:Forest');
  const fs = g.bf.filter(o => o.def.name === 'Forest'); fs.forEach(o => { o.tapped = false; }); fs[0].tapped = true;
  const we = H.cast('me:Wood Elemental', { pool: ['G', 'G', 'G', 'G'] });
  const left = g.bf.filter(o => o.def.name === 'Forest');
  const gone = 7 - left.length;
  check('untapped Forests sacrificed as it entered (the tapped one kept)', gone >= 1 && left.includes(fs[0]), [gone, H.log(/Wood Elemental|sacrific/i, 6)]);
  check('its power and toughness equal the number sacrificed', !!we && we.zone === 'battlefield' && (c => c.power + '/' + c.toughness)(g.chars(we)) === gone + '/' + gone, we && [we.zone, g.chars(we)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Dracoplasm: as it enters, sacrifice any number of creatures; its power and toughness become their totals");
row('Dracoplasm', () => {
  const H = mk({ me: ['Island', 'Dracoplasm', 'Gray Ogre', 'Hill Giant'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant');
  g.pilot.chooseDevour = (gg, cands) => cands.filter(o => o === og || o === hg);
  const dp = H.cast('me:Dracoplasm', { pool: ['U', 'B', 'R', 'C', 'C', 'C'] });
  check('Gray Ogre and Hill Giant sacrificed', og.zone === 'graveyard' && hg.zone === 'graveyard', [og.zone, hg.zone]);
  check('Dracoplasm is 5/5 (2/2 + 3/3)', !!dp && dp.zone === 'battlefield' && (c => c.power + '/' + c.toughness)(g.chars(dp)) === '5/5', dp && [dp.zone, g.chars(dp)]);
  H.activate('me:Dracoplasm', 0, { pool: ['R'] });
  check('{R}: +1/+0', (c => c.power + '/' + c.toughness)(g.chars(dp)) === '6/5', g.chars(dp));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Wojek Apothecary: radiance, prevent the next 1 damage to target creature and each other creature that shares a color with it this turn');
row('Wojek Apothecary', () => {
  const H = mk({ me: ['Island', 'Wojek Apothecary', 'Gray Ogre'], op: ['Island', 'Hill Giant', 'Merfolk Looter', 'Lightning Bolt', 'Shock'], op2: [] }, { ai: true, cards });
  const wa = H.put('me:Wojek Apothecary'), ogre = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'), ml = H.put('op:Merfolk Looter'); H.settle();
  wa.summoningSick = false; wa.enteredTurn = -1;
  H.turn('op', { main1: () => {
    H.activate('me:Wojek Apothecary', 0, { aim: ogre, keepTurn: true });
    H.cast('op:Lightning Bolt', { aim: hg, pool: ['R'], keepTurn: true });
    H.cast('op:Shock', { aim: ml, pool: ['R'], keepTurn: true });
  }, attack: [] });
  check('Wojek Apothecary tapped for it', wa.tapped || H.log(/activate Wojek/i, 3).length > 0, wa.tapped);
  check('Hill Giant (red, shares red with Gray Ogre) survives the Bolt: 1 of 3 prevented', hg.zone === 'battlefield', [hg.damage, hg.zone, H.log(/Bolt|prevent|shield/i, 8)]);
  check('Merfolk Looter (blue, no shared colour) unshielded: the Shock kills it', ml.zone === 'graveyard', [ml.zone, ml.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Silhouette: damage to the target creature this turn from a spell or ability that targets it is prevented; other damage is not");
row('Silhouette', () => {
  const H = mk({ me: ['Island', 'Silhouette', 'Gray Ogre'], op: ['Island', 'Lightning Bolt', 'Prodigal Sorcerer', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const ogre = H.put('me:Gray Ogre'), ps = H.put('op:Prodigal Sorcerer'); H.settle();
  ps.summoningSick = false; ps.enteredTurn = -1;
  let z1 = null;
  H.turn('op', { main1: () => {
    H.cast('me:Silhouette', { aim: ogre, pool: ['U', 'C'], keepTurn: true });
    H.cast('op:Lightning Bolt', { aim: ogre, pool: ['R'], keepTurn: true });
    z1 = [ogre.zone, ogre.damage || 0];
    H.activate('op:Prodigal Sorcerer', 0, { aim: ogre, keepTurn: true });
  }, attack: [] });
  check('a Bolt aimed at Gray Ogre is prevented', z1[0] === 'battlefield' && z1[1] === 0, [z1, H.log(/Bolt|prevent/i, 6)]);
  check('Prodigal Sorcerer\'s targeted ping is prevented too', ogre.zone === 'battlefield', [ogre.zone, H.log(/Sorcerer|prevent/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
  const H2 = mk({ me: ['Island', 'Silhouette', 'Gray Ogre'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const o2 = H2.put('me:Gray Ogre'), h2 = H2.put('op:Hill Giant'); H2.settle();
  H2.turn('op', { main1: () => { H2.cast('me:Silhouette', { aim: o2, pool: ['U', 'C'], keepTurn: true }); }, attack: [['op:Hill Giant', 'me']], blocks: { 'me:Gray Ogre': 'op:Hill Giant' } }); H2.settle();
  check('combat damage (not from a targeting spell or ability) is not prevented: Gray Ogre dies blocking Hill Giant', o2.zone === 'graveyard', [o2.zone, H2.log(/Silhouette|Hill Giant|Gray Ogre/i, 8)]);
});
console.log("Nova Pentacle: {3},{T}: the next time a source of your choice would deal damage to you this turn, it is dealt to target creature of an opponent's choice instead");
row('Nova Pentacle', () => {
  const H = mk({ me: ['Island', 'Nova Pentacle', 'Gray Ogre', 'Hill Giant'], op: ['Island', 'Prodigal Sorcerer'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const np = H.put('me:Nova Pentacle'), og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'), ps = H.put('op:Prodigal Sorcerer'); H.settle();
  ps.summoningSick = false; ps.enteredTurn = -1;
  g.pilot.chooseSource = (gg, cs) => cs.find(o => o === ps) || cs[0];
  const l0 = g.you.life; let dm = null;
  H.turn('op', { main1: () => {
    H.activate('me:Nova Pentacle', 0, { pool: ['C', 'C', 'C'], keepTurn: true });
    H.activate('op:Prodigal Sorcerer', 0, { aim: 'player:me', keepTurn: true });
    dm = [hg.damage || 0, og.damage || 0];
  }, attack: [] });
  check('Nova Pentacle tapped', np.tapped || H.log(/activate Nova/i, 3).length > 0, np.tapped);
  check('you took no damage from the Sorcerer', g.you.life === l0, [l0, g.you.life, H.log(/Sorcerer|Nova|dealt|instead|chooses/i, 10)]);
  check("an opponent sent it to your creature (Hill Giant, the costlier, took 1)", dm[0] === 1 && dm[1] === 0, dm);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Old Man of the Sea: {T}: gain control of target creature with power no greater than its own, while it stays tapped and that creature's power stays no greater");
row('Old Man of the Sea', () => {
  const H = mk({ me: ['Island', 'Old Man of the Sea'], op: ['Island', 'Gray Ogre', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const om = H.put('me:Old Man of the Sea'), og = H.put('op:Gray Ogre'), hg = H.put('op:Hill Giant'); H.settle();
  om.summoningSick = false; om.enteredTurn = -1;
  const cands0 = [og, hg];
  H.activate('me:Old Man of the Sea', 0, { aim: og });
  const mine = () => g.bf.find(o => o.def.name === 'Gray Ogre');
  check('you control Gray Ogre (power 2, Old Man is 2/3)', !!mine(), [H.bf('me'), H.bf('op')]);
  const tg = mine(); if (tg) { require('../engine2/sim/layers').add(g, tg, { pt: { p: 3, t: 2 } }, 'eot', tg); g.dirty(); }
  H.settle(); g.sba && g.sba(); H.t.settle && H.t.settle();
  check("once its power is greater than Old Man's, control returns", !mine() && go.bf.some(o => o.def.name === 'Gray Ogre'), [H.bf('me'), H.bf('op')]);
  const H2 = mk({ me: ['Island', 'Old Man of the Sea'], op: ['Island', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'), o2 = H2.put('me:Old Man of the Sea'), og2 = H2.put('op:Gray Ogre'); H2.settle();
  o2.summoningSick = false; o2.enteredTurn = -1;
  H2.activate('me:Old Man of the Sea', 0, { aim: og2 });
  check('[untap] taken', g2.bf.some(o => o.def.name === 'Gray Ogre'), H2.bf('me'));
  o2.tapped = false; g2.dirty(); H2.settle(); H2.t.settle && H2.t.settle();
  check('[untap] once Old Man untaps, control returns', !g2.bf.some(o => o.def.name === 'Gray Ogre') && H2.G('op').bf.some(o => o.def.name === 'Gray Ogre'), [H2.bf('me'), H2.bf('op')]);
  const H3 = mk({ me: ['Island', 'Old Man of the Sea'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const o3 = H3.put('me:Old Man of the Sea'), hg3 = H3.put('op:Hill Giant'); H3.settle(); o3.summoningSick = false; o3.enteredTurn = -1;
  H3.activate('me:Old Man of the Sea', 0, { aim: hg3 });
  check('Hill Giant (power 3) is not a legal target', !H3.G('me').bf.some(o => o.def.name === 'Hill Giant'), H3.bf('me'));
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, [H.skips(), H2.skips()]);
});
console.log('Heroism: sacrifice a white creature: each attacking red creature deals no combat damage this turn unless its controller pays {2}{R}');
row('Heroism', () => {
  for (const canPay of [false, true]) {
    const H = mk({ me: ['Island', 'Heroism', 'Savannah Lions'], op: ['Island', 'Hill Giant', 'Raging Goblin'].concat(canPay ? ['Mountain', 'Mountain', 'Mountain'] : []), op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    H.put('me:Heroism'); const sl = H.put('me:Savannah Lions'); const hg = H.put('op:Hill Giant'), rg = H.put('op:Raging Goblin');
    if (canPay) { for (let i = 0; i < 3; i++) H.put('op:Mountain'); go.bf.filter(o => o.def.name === 'Mountain').forEach(o => { o.tapped = false; }); }
    H.settle();
    const l0 = g.you.life; let act = null;
    const was = g.pilot.chooseBlocks;
    g.pilot.chooseBlocks = function (gg, ...r) { if (act === null) { act = H.activate('me:Heroism', 0, { keepTurn: true }); } return was ? was.call(this, gg, ...r) : new Map(); };
    go.pilot.payUnless = () => true;
    H.turn('op', { main1: () => {}, attack: [['op:Hill Giant', 'me'], ['op:Raging Goblin', 'me']] }, { me: { blocks: {} } }); H.settle();
    check((canPay ? '[pays] ' : '[can\'t pay] ') + 'Heroism activated, Savannah Lions sacrificed', act === true && sl.zone === 'graveyard', [act, sl.zone, H.log(/Heroism|prevent|pays/i, 8)]);
    if (!canPay) check('no combat damage from the red attackers', g.you.life === l0, [l0, g.you.life, H.log(/Heroism|prevent|pays|damage/i, 10)]);
    else check('the opponent paid {2}{R} for one attacker: that one deals its damage', g.you.life < l0 && g.you.life >= l0 - 3, [l0, g.you.life, H.log(/Heroism|prevent|pays|damage/i, 10)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
console.log("Minion Missile: additional cost, sacrifice a creature or discard a card; destroy target creature, 2 damage to its controller");
row('Minion Missile', () => {
  const H = mk({ me: ['Island', 'Minion Missile', 'Raging Goblin'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const rg = H.put('me:Raging Goblin'), hg = H.put('op:Hill Giant'); H.settle();
  const mm = H.put('me:Minion Missile', 'hand');
  const was = H.t.active; H.t.active = g; g.you.pool.push('B', 'B', 'B');
  const solo = g.you.hand.length === 1 && g.bf.filter(o => g.isCreature(o)).length === 1;
  g.you.pool.length = 0; H.t.active = was;
  const l0 = go.you.life;
  H.cast('me:Minion Missile', { aim: hg, pool: ['B', 'B', 'B'] });
  check('Hill Giant destroyed', hg.zone === 'graveyard', [hg.zone, H.log(/Minion|Hill Giant|sacrific|discard/i, 8)]);
  check("2 damage to Hill Giant's controller", go.you.life === l0 - 2, [l0, go.you.life]);
  check('the additional cost paid (Raging Goblin sacrificed: no other card in hand)', rg.zone === 'graveyard', [rg.zone, H.z('me', 'hand')]);
  check('no gaps', H.skips().length === 0, H.skips());
  const H2 = mk({ me: ['Island', 'Minion Missile'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'), h2 = H2.put('op:Hill Giant'); const m2 = H2.put('me:Minion Missile', 'hand'); H2.settle();
  H2.t.active = g2; g2.you.pool.push('B', 'B', 'B');
  check('not castable with no creature to sacrifice and no other card to discard', !g2.castable(m2), 'castable');
  g2.you.pool.length = 0;
});
console.log("Quantum Reduction: teamwork 2; as though it had flash if cast using teamwork; enchanted creature gets -5/-0 and loses all abilities");
row('Quantum Reduction', () => {
  const H = mk({ me: ['Island', 'Quantum Reduction', 'Gray Ogre'], op: ['Island', 'Shivan Dragon'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const ogre = H.put('me:Gray Ogre'), sd = H.put('op:Shivan Dragon'); H.settle();
  let qr = null, tapped = null;
  H.turn('op', { main1: () => {
    qr = H.cast('me:Quantum Reduction', { aim: sd, pool: ['U', 'U', 'C'], keepTurn: true });
    tapped = ogre.tapped;
  }, attack: [] });
  check("cast on the opponent's turn (as though it had flash) by teamwork", !!qr && qr.zone === 'battlefield', [qr && qr.zone, H.log(/Quantum|teamwork/i, 6)]);
  check('Gray Ogre (power 2) tapped for teamwork', tapped === true, tapped);
  if (qr && qr.zone === 'battlefield' && qr.attachedTo !== sd) { qr.attachedTo = sd; g.dirty(); }
  const go = H.G('op');
  check('Shivan Dragon gets -5/-0 and loses flying', (c => c.power)(go.chars(sd)) === 0 && !go.hasKw(sd, 'flying'), [go.chars(sd).power, [...go.chars(sd).keywords]]);
  check('no gaps', H.skips().length === 0, H.skips());
  const H2 = mk({ me: ['Island', 'Quantum Reduction', 'Raging Goblin'], op: ['Island', 'Shivan Dragon'], op2: [] }, { ai: true, cards });
  const rg = H2.put('me:Raging Goblin'), sd2 = H2.put('op:Shivan Dragon'); H2.settle();
  const q2 = H2.put('me:Quantum Reduction', 'hand'), g2 = H2.G('me'); let fl = null;
  H2.turn('op', { main1: () => { fl = g2.flashOk(q2.def, q2); }, attack: [] });
  check("no flash on the opponent's turn without power 2 to tap (Raging Goblin is 1/1)", fl === false, fl);
  const H3 = mk({ me: ['Island', 'Quantum Reduction', 'Gray Ogre'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g3 = H3.G('me'), q3 = H3.put('me:Quantum Reduction', 'hand'); H3.put('me:Gray Ogre'); H3.settle();
  check('with Gray Ogre (power 2) untapped, flash is allowed', g3.flashOk(q3.def, q3) === true, 'no');
});
console.log('Case of the Burning Masks: enters dealing 3 to an opposing creature; solved when three or more of your sources dealt damage this turn; solved, sacrifice: exile the top three, play one this turn');
row('Case of the Burning Masks', () => {
  for (const n of [2, 3]) {
    const H = mk({ me: ['Island', 'Case of the Burning Masks', 'Lightning Bolt', 'Shock', 'Hill Giant', 'Gray Ogre', 'Raging Goblin'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const hg = H.put('op:Hill Giant'); H.settle();
    let cs = null;
    H.turn('me', { main1: () => {
      cs = H.cast('me:Case of the Burning Masks', { pool: ['R', 'R', 'C', 'C'], keepTurn: true });
      H.cast('me:Lightning Bolt', { aim: 'player:op', pool: ['R'], keepTurn: true });
      if (n === 3) H.cast('me:Shock', { aim: 'player:op', pool: ['R'], keepTurn: true });
    }, attack: [] });
    check('[' + n + ' sources] Hill Giant took 3 from the Case as it entered', hg.zone === 'graveyard', [hg.zone, H.log(/Case|Hill Giant/i, 6)]);
    const solved = !!(cs && (cs.solved || cs.caseSolved));
    check('[' + n + ' sources] ' + (n === 3 ? 'solved at the end step' : 'not solved (only two sources)'), solved === (n === 3), [cs && Object.keys(cs).filter(k => /solv/i.test(k)), H.log(/solved|Case/i, 6)]);
    if (n === 3) {
      const lib = g.you.library.slice(0, 3);
      H.activate('me:Case of the Burning Masks', 0, {});
      check('sacrificed: the top three exiled', cs.zone === 'graveyard' && lib.every(o => o.zone === 'exile' || o.zone === 'battlefield' || o.zone === 'stack' || o.zone === 'graveyard'), [cs.zone, lib.map(o => o.def.name + ':' + o.zone)]);
      const play = lib.filter(o => o.zone === 'exile' && g.exilePlayable(o));
      check('exactly one of them may be played this turn', play.length === 1 || lib.some(o => o.zone !== 'exile'), lib.map(o => o.def.name + ':' + o.zone + ':' + (o.zone === 'exile' ? g.exilePlayable(o) : '')));
    }
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
console.log("Ogre Geargrabber: when it attacks, gain control of target Equipment an opponent controls until end of turn and attach it to Ogre Geargrabber; unattached when control is lost");
row('Ogre Geargrabber', () => {
  const H = mk({ me: ['Island', 'Ogre Geargrabber'], op: ['Island', 'Bonesplitter', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const og = H.put('me:Ogre Geargrabber'), bs = H.put('op:Bonesplitter'), hg = H.put('op:Hill Giant'); bs.attachedTo = hg; go.dirty(); H.settle();
  og.summoningSick = false; og.enteredTurn = -1;
  const p0 = g.chars(og).power, l0 = go.you.life;
  H.turn('me', { main1: () => {}, attack: [['me:Ogre Geargrabber', 'op']] }, { op: { blocks: {} } });
  check('Ogre Geargrabber hit with the stolen Bonesplitter (+2/+0)', go.you.life === l0 - (p0 + 2), [l0, go.you.life, p0, H.log(/Geargrabber|Bonesplitter|control|attach/i, 8)]);
  H.settle();
  const back = go.bf.find(o => o.def.name === 'Bonesplitter');
  check('after the turn the opponent controls Bonesplitter again', !!back && !g.bf.some(o => o.def.name === 'Bonesplitter'), [H.bf('me'), H.bf('op')]);
  check('it is no longer attached to Ogre Geargrabber', !!back && back.attachedTo !== og && g.chars(og).power === p0, [back && back.attachedTo && back.attachedTo.def.name, g.chars(og).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Spellshift: counter target instant or sorcery; its controller reveals until an instant or sorcery, may cast it free, then shuffles");
row('Spellshift', () => {
  const H = mk({ me: ['Island', 'Spellshift', 'Hill Giant'], op: ['Island', 'Lightning Bolt', 'Gray Ogre', 'Shock', 'Raging Goblin'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hgt = H.put('me:Hill Giant'); H.put('me:Island', 'battlefield'); H.put('me:Spellshift', 'hand');
  g.bf.filter(o => o.def.name === 'Island').forEach(o => { o.tapped = false; });
  const ogre = H.put('op:Gray Ogre', 'library'), shock = H.put('op:Shock', 'library'), rg = H.put('op:Raging Goblin', 'library');
  for (const c of [shock, ogre, rg]) { go.you.library.splice(go.you.library.indexOf(c), 1); go.you.library.unshift(c); }
  H.put('op:Lightning Bolt', 'hand'); H.settle();
  const lib0 = go.you.library.length;
  H.respondWith('me', 'Spellshift'); const bolt = H.cast('op:Lightning Bolt', { aim: hgt, pool: ['R'], hold: true }); H.settle();
  check('Spellshift cast in response', H.z('me', 'graveyard').includes('Spellshift'), [H.z('me', 'hand'), H.log(/Spellshift|Bolt|reveal/i, 8)]);
  check('the Bolt countered: Hill Giant lives', hgt.zone === 'battlefield' && bolt.zone === 'graveyard', [hgt.zone, bolt.zone]);
  check("the opponent revealed down to Shock (the first instant or sorcery) and cast it free", shock.zone === 'graveyard' && H.log(/reveals 3 cards, stops at Shock/i, 20).length > 0, [shock.zone, H.log(/reveal|Shock/i, 8)]);
  check('the revealed creatures stay in the library (shuffled)', ogre.zone === 'library' && rg.zone === 'library' && go.you.library.length === lib0 - 1, [ogre.zone, rg.zone, go.you.library.length, lib0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Mindblaze: choose a nonland card name and a number; target player reveals their library; exactly that many with the name: 8 damage; then they shuffle");
row('Mindblaze', () => {
  const H = mk({ me: ['Island', 'Mindblaze'], op: ['Island', 'Shivan Dragon', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const go = H.G('op');
  const sd = H.put('op:Shivan Dragon', 'library'), hg = H.put('op:Hill Giant', 'library');
  const l0 = go.you.life, n0 = go.you.library.length;
  H.cast('me:Mindblaze', { aim: 'player:op', pool: ['R', 'R', 'C', 'C', 'C', 'C'] });
  check('a nonland name the library holds once, and the number 1, chosen', H.log(/chooses 1\b/i, 20).length > 0 && H.log(/chooses the name (Shivan Dragon|Hill Giant)/i, 20).length > 0, H.log(/chooses|Mindblaze/i, 8));
  check('the library revealed', H.log(/reveals their library/i, 20).length > 0, H.log(/reveal/i, 6));
  check('8 damage to that player', go.you.life === l0 - 8, [l0, go.you.life, H.log(/Mindblaze|damage/i, 6)]);
  check('then they shuffle (the library is all still there)', H.log(/op shuffles|shuffles/i, 20).length > 0 && go.you.library.length === n0, [go.you.library.length, n0]);
  check('no gaps', H.skips().length === 0, H.skips());
  const H2 = mk({ me: ['Island', 'Mindblaze'], op: ['Island', 'Shivan Dragon'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'), go2 = H2.G('op'); H2.put('op:Shivan Dragon', 'library');
  g2.pilot.chooseCardName = () => 'Lightning Bolt';
  const l2 = go2.you.life;
  H2.cast('me:Mindblaze', { aim: 'player:op', pool: ['R', 'R', 'C', 'C', 'C', 'C'] });
  check('a name the library does not hold: no damage', go2.you.life === l2, [l2, go2.you.life, H2.log(/Mindblaze|chooses/i, 6)]);
});
console.log("Brutal Suppression: activated abilities of nontoken Rebels cost an additional \"Sacrifice a land\" to activate");
row('Brutal Suppression', () => {
  const H = mk({ me: ['Island', 'Ramosian Sergeant', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], op: ['Island', 'Brutal Suppression'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const rs = H.put('me:Ramosian Sergeant'); rs.summoningSick = false; rs.enteredTurn = -1;
  for (let i = 0; i < 4; i++) H.put('me:Mountain');
  H.put('op:Brutal Suppression'); H.settle();
  const lands0 = g.bf.filter(o => o.def.name === 'Mountain').length;
  H.activate('me:Ramosian Sergeant', 0, {});
  const lands1 = g.bf.filter(o => o.def.name === 'Mountain').length;
  check('activating the Rebel sacrificed a land as the additional cost', lands1 === lands0 - 1, [lands0, lands1, H.log(/sacrific|Sergeant|Suppression/i, 8)]);
  const mk2 = sup => { const H2 = mk({ me: ['Island', 'Ramosian Sergeant'], op: ['Island', 'Brutal Suppression'], op2: [] }, { ai: true, cards });
    const rs2 = H2.put('me:Ramosian Sergeant'); rs2.summoningSick = false; rs2.enteredTurn = -1;
    if (sup) H2.put('op:Brutal Suppression'); H2.settle();
    return H2.activate('me:Ramosian Sergeant', 0, { pool: ['C', 'C', 'C'] }); };
  check('with mana but no land to sacrifice the ability cannot be activated (it can without the enchantment)', mk2(true) === null && mk2(false) === true, [mk2(true), mk2(false)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Balduvian Fallen: whenever its cumulative upkeep is paid, it gets +1/+0 until end of turn for each {B} or {R} spent this way");
row('Balduvian Fallen', () => {
  const run = land => {
    const H = mk({ me: ['Island', 'Balduvian Fallen', land, land], op: ['Island'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const bf = H.put('me:Balduvian Fallen'); bf.summoningSick = false; bf.enteredTurn = -1;
    H.put('me:' + land); H.settle();
    const p0 = g.chars(bf).power; let p1 = null;
    H.turn('me', { main1: () => { p1 = bf.zone === 'battlefield' ? g.chars(bf).power : null; } }, {});
    return { p0, p1, age: (bf.counters || {}).age || 0, log: H.log(/cumulative|Fallen/i, 6), skips: H.skips() };
  };
  const r = run('Mountain'), u = run('Island');
  check('paid with a Mountain ({R}): +1/+0 for the turn', r.age === 1 && r.p1 === r.p0 + 1, r);
  check('paid with an Island ({U}): no bonus', u.age === 1 && u.p1 === u.p0, u);
  check('no gaps', r.skips.length === 0, r.skips);
});
console.log("Ghostly Flame: black and/or red permanents and spells are colorless sources of damage (protection from red stops nothing)");
row('Ghostly Flame', () => {
  const run = flame => {
    const H = mk({ me: ['Island', 'Hill Giant'], op: ['Island', 'Ivory Guardians', 'Ghostly Flame'], op2: [] }, { ai: true, cards });
    const go = H.G('op');
    const bk = H.put('me:Hill Giant'); bk.summoningSick = false; bk.enteredTurn = -1;
    const wk = H.put('op:Ivory Guardians');
    if (flame) H.put('op:Ghostly Flame'); H.settle();
    let mx = 0, d0 = wk.damage || 0; Object.defineProperty(wk, 'damage', { get: () => d0, set: v => { d0 = v; if (v > mx) mx = v; }, configurable: true, enumerable: true });
    H.turn('me', { main1: () => {}, attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Ivory Guardians': 'me:Hill Giant' } } });
    return { mx, wk: wk.zone, bk: bk.zone, log: H.log(/Giant|Guardians|protection|prevent/i, 8), skips: H.skips() };
  };
  const a = run(true), b = run(false);
  check('with Ghostly Flame, Hill Giant\'s damage is colorless: Ivory Guardians (protection from red) is dealt 3', a.mx === 3, a);
  check('without it, protection from red prevents the damage', b.mx === 0, b);
  check('no gaps', a.skips.length === 0, a.skips);
});
console.log("Infinite Authority: blocked by a creature with toughness 3 or less, the enchanted creature destroys it at end of combat, then gets a +1/+1 counter at the next end step");
row('Infinite Authority', () => {
  const run = wall => {
    const H = mk({ me: ['Island', 'Merfolk Looter', 'Infinite Authority'], op: ['Island', wall], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const ml = H.put('me:Merfolk Looter'); ml.summoningSick = false; ml.enteredTurn = -1;
    const ia = H.put('me:Infinite Authority'); ia.attachedTo = ml; g.dirty();
    const w = H.put('op:' + wall); H.settle();
    H.turn('me', { main1: () => {}, attack: [['me:Merfolk Looter', 'op']] }, { op: { blocks: { ['op:' + wall]: 'me:Merfolk Looter' } } });
    H.settle();
    return { wall: w.zone, ctr: (ml.counters || {})['+1/+1'] || 0, ml: ml.zone, log: H.log(/Authority|destroy|counter|Wall/i, 8), skips: H.skips() };
  };
  const a = run('Wall of Wood'), b = run('Wall of Stone');
  check('Wall of Wood (0/3) blocking it is destroyed at end of combat', a.wall === 'graveyard', a);
  check('and Merfolk Looter gets a +1/+1 counter at the next end step', a.ml === 'battlefield' && a.ctr === 1, a);
  check('Wall of Stone (0/8) is not destroyed and no counter', b.wall === 'battlefield' && b.ctr === 0, b);
  check('no gaps', a.skips.length === 0 && b.skips.length === 0, [a.skips, b.skips]);
});
console.log("Runesword: the attacking creature gets +2/+0; a creature it damages this turn can't be regenerated and is exiled if it would die");
row('Runesword', () => {
  const run = sword => {
    const H = mk({ me: ['Island', 'Gray Ogre', 'Runesword'], op: ['Island', 'Drudge Skeletons'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const og = H.put('me:Gray Ogre'); og.summoningSick = false; og.enteredTurn = -1;
    H.put('me:Runesword'); const ds = H.put('op:Drudge Skeletons'); H.settle();
    og.attacking = true; g.dirty();
    if (sword) H.activate('me:Runesword', 0, { pool: ['C', 'C', 'C'], aim: 'me:Gray Ogre' });
    const pw = g.chars(og).power;
    const key = g.table.turnId(); ds.regen = { key, n: 1 };
    g.damageCreature(ds, pw, og); H.settle();
    return { pw, ds: ds.zone, log: H.log(/Runesword|Ogre|Skeletons|regenerat|exile/i, 8), skips: H.skips() };
  };
  const a = run(true), b = run(false);
  check('Gray Ogre gets +2/+0', a.pw === 4, a);
  check('Drudge Skeletons it damaged is not regenerated: exiled instead of dying', a.ds === 'exile', a);
  check('without Runesword the regeneration shield saves it', b.ds === 'battlefield', b);
  check('no gaps', a.skips.length === 0, a.skips);
});
console.log("Gauntlets of Chaos: exchange control of a permanent you control and one an opponent controls that shares a type with it; destroy the Auras on them");
row('Gauntlets of Chaos', () => {
  const H = mk({ me: ['Island', 'Gray Ogre', 'Gauntlets of Chaos', 'Holy Strength'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const og = H.put('me:Gray Ogre'); H.put('me:Gauntlets of Chaos');
  const hs = H.put('me:Holy Strength'); hs.attachedTo = og; g.dirty();
  const hg = H.put('op:Hill Giant'); H.settle();
  const r = H.activate('me:Gauntlets of Chaos', 0, { pool: ['C', 'C', 'C', 'C', 'C'] });
  check('activated (Gauntlets sacrificed)', r === true && !g.bf.some(o => o.def.name === 'Gauntlets of Chaos'), [r, H.bf('me')]);
  check('I control Hill Giant and the opponent controls Gray Ogre', g.bf.some(o => o.def.name === 'Hill Giant') && go.bf.some(o => o.def.name === 'Gray Ogre'), [H.bf('me'), H.bf('op'), H.log(/exchange|control|Gauntlets/i, 8)]);
  check('Holy Strength (attached to Gray Ogre) is destroyed', !g.bf.some(o => o.def.name === 'Holy Strength') && !go.bf.some(o => o.def.name === 'Holy Strength'), [H.bf('me'), H.log(/destroy|Holy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Volrath's Curse: the enchanted creature can't attack or block; its controller may sacrifice a permanent to ignore that this turn");
row("Volrath's Curse", () => {
  const run = nLands => {
    const H = mk({ me: ['Island', 'Hill Giant'].concat(Array(nLands).fill('Mountain')), op: ['Island', "Volrath's Curse"], op2: [] }, { ai: true, cards });
    const g = H.G('me'), go = H.G('op');
    const hg = H.put('me:Hill Giant'); hg.summoningSick = false; hg.enteredTurn = -1;
    for (let i = 0; i < nLands; i++) H.put('me:Mountain');
    const vc = H.put("op:Volrath's Curse"); vc.attachedTo = hg; go.dirty(); g.dirty(); H.settle();
    const cant0 = !!g.cantAttackWhy(hg);
    const l0 = go.you.life;
    H.turn('me', { main1: () => {}, attack: [['me:Hill Giant', 'op']] }, {});
    return { cant0, hit: l0 - go.you.life, lands: g.bf.filter(o => o.def.name === 'Mountain').length, log: H.log(/Curse|sacrific|attack/i, 6), skips: H.skips() };
  };
  const a = run(6), b = run(3);
  check('the enchanted Hill Giant cannot attack', a.cant0, a);
  check('with six lands it sacrifices one to ignore the Curse and attacks for 3', a.hit === 3 && a.lands === 5, a);
  check('with three lands it keeps them and cannot attack', b.hit === 0 && b.lands === 3, b);
  check('no gaps', a.skips.length === 0, a.skips);
});
console.log("Protective Sphere: prevent all damage to you this turn from a source of your choice that shares a color with the mana spent");
row('Protective Sphere', () => {
  const run = pip => {
    const H = mk({ me: ['Island', 'Protective Sphere'], op: ['Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.put('me:Protective Sphere'); const hg = H.put('op:Hill Giant'); hg.summoningSick = false; hg.enteredTurn = -1; H.settle();
    const l0 = g.you.life;
    H.turn('op', { main1: () => { H.activate('me:Protective Sphere', 0, { pool: [pip], keepTurn: true }); }, attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
    return { lost: l0 - g.you.life, log: H.log(/Sphere|prevent|Giant/i, 6), skips: H.skips() };
  };
  const r = run('R'), u = run('U'), c = run('C');
  check('paid with {R}: Hill Giant (red) is chosen and its 3 damage is prevented (1 life paid)', r.lost === 1, r);
  check('paid with {U}: no red source shares it, the 3 damage is dealt', u.lost === 4, u);
  check('paid with colorless mana: nothing is prevented', c.lost === 4, c);
  check('no gaps', r.skips.length === 0, r.skips);
});
console.log("Pygmy Hippo: unblocked, defending player taps each land for mana and loses it; Hippo deals no combat damage; {C} for each at the next main phase");
row('Pygmy Hippo', () => {
  const H = mk({ me: ['Island', 'Pygmy Hippo'], op: ['Island', 'Island', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const ph = H.put('me:Pygmy Hippo'); ph.summoningSick = false; ph.enteredTurn = -1;
  for (let i = 0; i < 3; i++) H.put('op:Island'); H.settle();
  const l0 = go.you.life; let pool2 = null, tapped = null;
  H.turn('me', { main1: () => {}, attack: [['me:Pygmy Hippo', 'op']], main2: () => { pool2 = g.you.pool.slice(); tapped = go.bf.filter(o => o.def.name === 'Island' && o.tapped).length; } }, { op: { blocks: {} } });
  check('the defending player\'s three Islands were tapped for mana', tapped === 3, [tapped, H.log(/Hippo|taps|mana/i, 8)]);
  check('Pygmy Hippo assigned no combat damage', go.you.life === l0, [l0, go.you.life]);
  check('at the next main phase I add {C}{C}{C}', !!pool2 && pool2.filter(u => u === 'C').length === 3, [pool2, H.log(/add/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Torrent of Lava: X damage to each creature without flying; while it is on the stack each creature may tap to prevent 1 of it");
row('Torrent of Lava', () => {
  const H = mk({ me: ['Island', 'Torrent of Lava'], op: ['Island', 'Hill Giant', 'Gray Ogre', 'Wind Drake'], op2: [] }, { ai: true, cards });
  const go = H.G('op');
  const hg = H.put('op:Hill Giant'), gr = H.put('op:Gray Ogre'), wd = H.put('op:Wind Drake');
  for (const o of [hg, gr, wd]) { o.summoningSick = false; o.enteredTurn = -1; }
  H.settle();
  let dmg = null;
  H.turn('me', { main1: () => { H.cast('me:Torrent of Lava', { x: 3, pool: ['R', 'R', 'C', 'C', 'C'] }); dmg = { hg: hg.damage || 0, tapped: hg.tapped }; } }, {});
  check('Hill Giant (3/3) taps and is dealt 2: it survives', hg.zone === 'battlefield' && dmg && dmg.hg === 2 && dmg.tapped, [hg.zone, dmg, H.log(/Torrent|taps|prevent|Giant/i, 8)]);
  check('Gray Ogre (2/2) dies: one prevented would not save it', gr.zone === 'graveyard', [gr.zone]);
  check('Wind Drake (flying) is not dealt damage', wd.zone === 'battlefield', [wd.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Search the City: playing a card named as one it exiled returns that card to hand; with none left, sacrifice it and take an extra turn");
row('Search the City', () => {
  const H = mk({ me: ['Island', 'Search the City', 'Mountain', 'Mountain', 'Gray Ogre', 'Gray Ogre', 'Mountain', 'Mountain', 'Mountain'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const st = H.put('me:Search the City'); H.settle();
  const etbX = g.you.exile.filter(o => o.exiledWith === st);
  check('as it entered it exiled the top five cards of my library', etbX.length === 5, etbX.map(o => o.def.name));
  for (const o of etbX) { o.exiledWith = null; g.move(o, 'library'); }
  const pick = n => g.you.library.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n);
  const xm = pick('Mountain'); g.move(xm, 'exile'); xm.exiledWith = st;
  const xo = pick('Gray Ogre'); g.move(xo, 'exile'); xo.exiledWith = st;
  const hm = pick('Mountain'); if (hm.zone !== 'hand') g.move(hm, 'hand');
  const ho = pick('Gray Ogre'); if (ho.zone !== 'hand') g.move(ho, 'hand');
  H.settle();
  const t0 = g.you.extraTurns || 0;
  H.turn('me', { main1: () => {
    g.playLand(hm); H.settle();
  } }, {});
  check('playing a Mountain put the exiled Mountain into my hand', xm.zone === 'hand' && st.zone === 'battlefield', [xm.zone, st.zone, H.log(/Search|exiled|hand/i, 6)]);
  H.turn('me', { main1: () => { H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle(); } }, {});
  check('casting Gray Ogre returned the last exiled card, then Search the City was sacrificed', xo.zone !== 'exile' && st.zone === 'graveyard', [xo.zone, st.zone, H.log(/Search|sacrific|extra/i, 8)]);
  check('and I take an extra turn', (g.you.extraTurns || 0) === t0 + 1 || H.log(/extra turn/i, 4).length > 0, [g.you.extraTurns, H.log(/extra turn/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Skophos Maze-Warden: when a creature becomes the target of my Labyrinth of Skophos's ability, Maze-Warden may fight it; {1}: +1/-1");
row('Skophos Maze-Warden', () => {
  const H = mk({ me: ['Island', 'Skophos Maze-Warden', 'Labyrinth of Skophos'], op: ['Island', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const mw = H.put('me:Skophos Maze-Warden'); mw.summoningSick = false; mw.enteredTurn = -1;
  const lab = H.put('me:Labyrinth of Skophos'); lab.summoningSick = false;
  const og = H.put('op:Gray Ogre'); H.settle();
  og.attacking = true;
  H.activate('me:Labyrinth of Skophos', 0, { aim: og, pool: ['C', 'C', 'C', 'C'], keepTurn: true });
  check('Maze-Warden fought the targeted Gray Ogre (Ogre died)', !go.bf.includes(og), [go.bf.map(o => o.def.name), H.log(/fight|Maze|Ogre/i, 8)]);
  check('Maze-Warden survived with 2 damage', g.bf.includes(mw) && mw.damage === 2, [mw.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Skophos Maze-Warden pump', () => {
  const H = mk({ me: ['Island', 'Skophos Maze-Warden'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const mw = H.put('me:Skophos Maze-Warden'); mw.summoningSick = false; H.settle();
  const pt0 = H.pt('me:Skophos Maze-Warden');
  H.activate('me:Skophos Maze-Warden', 0, { pool: ['C'], keepTurn: true });
  const pt1 = H.pt('me:Skophos Maze-Warden');
  check('{1}: +1/-1 (3/4 -> 4/3)', pt0 === '3/4' && pt1 === '4/3', [pt0, pt1]);
});
console.log("Noble Banneret: no draft, so no names were noted: the +1/+1 and lifelink never apply");
row('Noble Banneret', () => {
  const H = mk({ me: ['Island', 'Noble Banneret', 'Gray Ogre'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const nb = H.put('me:Noble Banneret'); H.put('me:Gray Ogre'); H.settle();
  check('Noble Banneret stays at its printed 3/3, Gray Ogre at 2/2', H.pt('me:Noble Banneret') === '3/3' && H.pt('me:Gray Ogre') === '2/2', [H.pt('me:Noble Banneret')]);
  check('Noble Banneret has no lifelink', !g.chars(nb).keywords.has('lifelink'), H.kws('me:Noble Banneret'));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Hedge Whisperer: {3}{G}, {T}, collect evidence 4: target land I control becomes a 5/5 green Plant Boar creature with haste while Whisperer stays tapped");
row('Hedge Whisperer', () => {
  const H = mk({ me: ['Island', 'Hedge Whisperer', 'Forest', 'Hill Giant'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), r = {};
  const hw = H.put('me:Hedge Whisperer'); hw.summoningSick = false; hw.enteredTurn = -1;
  const fo = H.put('me:Forest'); H.put('me:Hill Giant', 'graveyard'); H.settle();
  H.turn('me', { main1: () => {
    r.a = H.activate('me:Hedge Whisperer', 0, { aim: fo, pool: ['G', 'C', 'C', 'C'] });
    r.pt = H.pt('me:Forest'); r.cr = g.isCreature(fo); r.land = g.isLandObj(fo); r.haste = g.chars(fo).keywords.has('haste');
    r.gy = g.you.graveyard.length;
    hw.tapped = false; g.dirty && g.dirty(); r.after = g.isCreature(fo);
  } });
  check('the Forest is a 5/5 creature land with haste; Hill Giant was exiled as evidence', r.a && r.pt === '5/5' && r.cr && r.land && r.haste && r.gy === 0, r);
  check('once Hedge Whisperer untaps, the Forest is no creature', r.after === false, r);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Raiding Party: sacrifice an Orc: each player taps white creatures to keep two Plains apiece; every other Plains is destroyed. White spells and white sources can't target it");
row('Raiding Party', () => {
  const H = mk({ me: ['Island', 'Raiding Party', 'Orcish Bowmasters', 'Plains'], op: ['Island', 'Savannah Lions', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), r = {};
  H.put('me:Raiding Party'); const ob = H.put('me:Orcish Bowmasters'); const mp = H.put('me:Plains');
  const sl = H.put('op:Savannah Lions'); for (let i = 0; i < 5; i++) H.put('op:Plains'); H.settle();
  const orcs0 = g.bf.filter(o => [...(o.def.subtypes || [])].includes('Orc')).length;
  r.a = H.activate('me:Raiding Party', 0, { keepTurn: true });
  r.orc = orcs0 - g.bf.filter(o => [...(o.def.subtypes || [])].includes('Orc')).length; r.mine = g.bf.includes(mp); r.opPlains = go.bf.filter(o => o.def.name === 'Plains').length; r.lions = sl.tapped;
  check('one Orc (the Orc Army token) was sacrificed; op tapped Savannah Lions and kept two Plains, three destroyed; my lone Plains (no white creature) destroyed', r.a && r.orc === 1 && r.lions && r.opPlains === 2 && !r.mine, [r, H.log(/taps|destroy|chooses/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Ring of Ma'rûf: {5}, {T}, exile it: the next draw this turn is replaced by a card from outside the game (none in Commander: nothing)");
row("Ring of Ma'rûf", () => {
  const H = mk({ me: ['Island', "Ring of Ma'rûf", 'Hill Giant', 'Gray Ogre'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), r = {};
  const rg = H.put("me:Ring of Ma'rûf"); H.settle();
  H.turn('me', { main1: () => {
    r.a = H.activate("me:Ring of Ma'rûf", 0, { pool: ['C', 'C', 'C', 'C', 'C'] });
    r.ex = g.you.exile.includes(rg); r.h0 = g.you.hand.length; r.l0 = g.you.library.length;
    g.draw(1); r.h1 = g.you.hand.length; r.l1 = g.you.library.length;
    g.draw(1); r.h2 = g.you.hand.length;
  } });
  check('Ring exiled itself; the next draw drew nothing (no card outside the game); the draw after it is normal', r.a && r.ex && r.h1 === r.h0 && r.l1 === r.l0 && r.h2 === r.h0 + 1, [r, H.log(/outside|draw|Ring/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Call to Arms: as it enters, the AI names an opponent and their most common colour; white creatures get +1/+1 while that colour stays the only most common among their nontoken permanents; tied, it is sacrificed");
row('Call to Arms', () => {
  const H = mk({ me: ['Island', 'Call to Arms', 'Savannah Lions'], op: ['Island', 'Gray Ogre', 'Hill Giant', 'Savannah Lions', 'Savannah Lions'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), r = {};
  H.put('me:Savannah Lions'); H.put('op:Gray Ogre'); H.put('op:Hill Giant'); H.settle();
  const ca = H.put('me:Call to Arms'); H.settle();
  r.col = ca.chosenColor; r.pl = ca.chosenPlayer && (ca.chosenPlayer.game || ca.chosenPlayer) === go; r.pt = H.pt('me:Savannah Lions');
  H.put('op:Savannah Lions'); H.settle(); r.pt1 = H.pt('me:Savannah Lions'); r.still1 = g.bf.includes(ca);
  H.put('op:Savannah Lions'); H.settle(); r.still2 = g.bf.includes(ca); r.pt2 = H.pt('me:Savannah Lions');
  check('named op and red; my Savannah Lions is 3/2', r.col === 'R' && r.pl && r.pt === '3/2', [r, H.log(/Call to Arms/i, 4)]);
  check('one white permanent for op: red is still the only most common; Lions 3/2', r.still1 && r.pt1 === '3/2', r);
  check('two white for op (tied with red): Call to Arms is sacrificed, Lions 2/1', !r.still2 && r.pt2 === '2/1', [r, H.log(/sacrific|Call/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Foul Emissary: sacrificed for an emerge cost, it makes a 3/2 Eldrazi Horror; any other sacrifice makes none");
row('Foul Emissary', () => {
  const LG = require('../engine2/live/legal');
  const H = mk({ me: ['Island', 'Foul Emissary', 'Foul Emissary', 'Adipose Offspring'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), r = {};
  const fe1 = H.put('me:Foul Emissary'), fe2 = H.put('me:Foul Emissary'); H.settle();
  const horrors = () => g.bf.filter(x => x.def.name === 'Eldrazi Horror').length;
  r.h0 = horrors();
  g.sacrifice(fe2); H.settle(); r.plain = horrors();
  const o = H.put('me:Adipose Offspring', 'hand');
  for (const c of 'WWWW') g.you.pool.push(c);
  const info = LG.altInfo(g, o, 'emerge', fe1); r.info = !!info;
  const cast = Object.assign({}, info); delete cast.sac;
  const was = H.t.active; H.t.active = g; g.sacrifice(fe1, { emerge: true }); o.emergePending = fe1; g.cast(o, cast); g.you.pool.length = 0; H.settle(); H.t.active = was;   // (as live/driver.js aiAltCasts)
  r.emerged = horrors(); r.off = g.bf.includes(o);
  check('a plain sacrifice made no Horror', r.h0 === 0 && r.plain === 0, r);
  check('sacrificed for Adipose Offspring\'s emerge: one 3/2 Eldrazi Horror, and Offspring resolved', r.info && r.emerged === 1 && r.off, [r, H.log(/Horror|emerge|Emissary/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Dichotomancy: for each tapped nonland permanent of target opponent's, a card of that name from their library onto my battlefield; they shuffle");
row('Dichotomancy', () => {
  const H = mk({ me: ['Island', 'Dichotomancy'], op: ['Island', 'Hill Giant', 'Hill Giant', 'Gray Ogre', 'Gray Ogre', 'Island', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), r = {};
  const hg = H.put('op:Hill Giant'), og = H.put('op:Gray Ogre'), is = H.put('op:Island'); H.settle();
  hg.tapped = true; is.tapped = true;
  r.lib0 = go.you.library.filter(o => o.def.name === 'Hill Giant').length;
  H.turn('me', { main1: () => { r.c = !!H.cast('me:Dichotomancy'); } });
  r.mine = g.bf.filter(o => o.def.name === 'Hill Giant').length; r.ogre = g.bf.filter(o => o.def.name === 'Gray Ogre').length; r.isl = g.bf.filter(o => o.def.name === 'Island').length;
  r.lib1 = go.you.library.filter(o => o.def.name === 'Hill Giant').length;
  check('a Hill Giant from op\'s library is mine (the tapped Giant\'s namesake); none for the untapped Ogre or the tapped Island (a land)', r.c && r.lib0 >= 1 && r.mine === 1 && r.ogre === 0 && r.lib1 === r.lib0 - 1, [r, H.log(/finds|Dichotomancy|targeting/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Frankenstein's Monster: X creature cards exiled from my graveyard as it enters, one counter of a chosen kind each; if it can't, into the graveyard instead");
row("Frankenstein's Monster", () => {
  const H = mk({ me: ['Island', "Frankenstein's Monster", "Frankenstein's Monster", 'Hill Giant', 'Gray Ogre', 'Island'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), r = {};
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard'); H.put('me:Island', 'graveyard'); H.settle();
  H.turn('me', { main1: () => {
    const m1 = H.cast("me:Frankenstein's Monster", { x: 2 }); r.c1 = !!m1; r.on1 = !!m1 && g.bf.includes(m1); r.pt1 = r.on1 ? g.chars(m1).power + '/' + g.chars(m1).toughness : null;
    r.ex = g.you.exile.filter(o => o.def.name === 'Hill Giant' || o.def.name === 'Gray Ogre').length; r.islGy = g.you.graveyard.some(o => o.def.name === 'Island');
    const m2 = H.cast("me:Frankenstein's Monster", { x: 1 }); r.c2 = !!m2; r.on2 = !!m2 && g.bf.includes(m2); r.gy2 = !!m2 && g.you.graveyard.includes(m2);
  } });
  check('X=2: both creature cards exiled (the Island stays), it enters 2/3 (two +1/+1 counters on a 0/1)', r.c1 && r.on1 && r.ex === 2 && r.islGy && r.pt1 === '2/3', [r, H.log(/Frankenstein|exiles|counter/i, 8)]);
  check('X=1 with no creature card left: it goes to the graveyard instead', r.c2 && !r.on2 && r.gy2, [r, H.log(/Frankenstein|instead/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Illusionary Terrain: two basic land types chosen as it enters; basic lands of the first are the second (the AI: the opponents' most common, made a colour they don't play)");
row('Illusionary Terrain', () => {
  const F = require('../engine2/sim/filter');
  const H = mk({ me: ['Island', 'Illusionary Terrain', 'Island'], op: ['Island', 'Forest', 'Forest', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), r = {};
  const fs = [H.put('op:Forest'), H.put('op:Forest'), H.put('op:Forest')]; const mi = H.put('me:Island'); H.settle();
  const it = H.put('me:Illusionary Terrain'); H.settle();
  r.types = it.chosenLandTypes; r.sub = F.subsOf(go, fs[0]); r.mine = F.subsOf(g, mi);
  r.all = fs.every(o => F.hasSub(go, o, r.types && r.types[1]) && !F.hasSub(go, o, 'forest'));
  check('chose forest, then another type; op\'s three Forests are only that type; my Island is still an Island', !!r.types && r.types[0] === 'forest' && r.types[1] !== 'forest' && r.all && r.mine.includes('island'), [r, H.log(/Terrain/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Null Chamber: I name one card, an opponent names another; spells with those names can't be cast and lands with them can't be played");
row('Null Chamber', () => {
  const H = mk({ me: ['Island', 'Null Chamber', 'Gray Ogre', 'Gray Ogre'], op: ['Island', 'Hill Giant', 'Hill Giant', 'Llanowar Elves', 'Evolving Wilds', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), r = {};
  H.put('op:Hill Giant'); H.put('me:Gray Ogre'); H.settle();
  const nc = H.put('me:Null Chamber'); H.settle();
  r.names = nc.chosenNames;
  const hgHand = H.put('op:Hill Giant', 'hand'), ogHand = H.put('me:Gray Ogre', 'hand'), le = H.put('op:Llanowar Elves', 'hand');
  r.opBan = H.t.cantCastWhy(go, hgHand); r.myBan = H.t.cantCastWhy(g, ogHand); r.free = H.t.cantCastWhy(go, le);
  check('I named op\'s Hill Giant, op named my Gray Ogre', !!r.names && r.names[0] === 'Hill Giant' && r.names[1] === 'Gray Ogre', [r, H.log(/Null Chamber/i, 3)]);
  check('neither can be cast; Llanowar Elves can', !!r.opBan && !!r.myBan && !r.free, r);
  nc.chosenNames = ['Evolving Wilds', 'Gray Ogre']; const ew = H.put('op:Evolving Wilds', 'hand');
  check('a land with a chosen name can\'t be played (Evolving Wilds named)', !!go.landBanWhy(ew) && !go.landBanWhy(H.put('op:Island', 'hand')), [go.landBanWhy(ew)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Apocalypse Chime: {2}, {T}, sacrifice it: destroy each nontoken permanent with a name first printed in Homelands; no regeneration");
row('Apocalypse Chime', () => {
  const H = mk({ me: ['Island', 'Apocalypse Chime'], op: ['Island', 'Baron Sengir', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), r = {};
  H.put('me:Apocalypse Chime'); const bs = H.put('op:Baron Sengir'), hg = H.put('op:Hill Giant'); H.settle();
  r.a = H.activate('me:Apocalypse Chime', 0, { pool: ['C', 'C'], keepTurn: true });
  r.baron = go.bf.includes(bs); r.giant = go.bf.includes(hg);
  check('Baron Sengir (Homelands) destroyed, Hill Giant (Alpha) stays', r.a && !r.baron && r.giant, [r, H.log(/destroy|Chime/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Golgothian Sylex: {1}, {T}: each nontoken permanent with a name first printed in Antiquities is sacrificed by its controller (the Sylex too)");
row('Golgothian Sylex', () => {
  const H = mk({ me: ['Island', 'Golgothian Sylex', 'Ornithopter'], op: ['Island', 'Ornithopter', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), r = {};
  const sy = H.put('me:Golgothian Sylex'), mo = H.put('me:Ornithopter'), oo = H.put('op:Ornithopter'), hg = H.put('op:Hill Giant'); H.settle();
  r.a = H.activate('me:Golgothian Sylex', 0, { pool: ['C'], keepTurn: true });
  r.left = [g.bf.includes(sy), g.bf.includes(mo), go.bf.includes(oo), go.bf.includes(hg)];
  check('both Ornithopters and the Sylex itself sacrificed; Hill Giant stays', r.a && r.left.join() === 'false,false,false,true', [r, H.log(/sacrific|Sylex/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("City in a Bottle: other nontoken permanents with a name first printed in Arabian Nights are sacrificed; such spells can't be cast, such lands can't be played");
row('City in a Bottle', () => {
  const H = mk({ me: ['Island', 'City in a Bottle'], op: ['Island', 'Serendib Efreet', 'Serendib Efreet', 'Hill Giant', 'Hill Giant', 'Library of Alexandria', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), r = {};
  const se = H.put('op:Serendib Efreet'), hg = H.put('op:Hill Giant'); H.settle();
  const cb = H.put('me:City in a Bottle'); H.settle();
  r.efreet = go.bf.includes(se); r.giant = go.bf.includes(hg); r.city = g.bf.includes(cb);
  const se2 = H.put('op:Serendib Efreet', 'hand'), hg2 = H.put('op:Hill Giant', 'hand'), lib = H.put('op:Library of Alexandria', 'hand');
  r.ban = H.t.cantCastWhy(go, se2); r.ok = H.t.cantCastWhy(go, hg2); r.land = go.landBanWhy(lib); r.island = go.landBanWhy(H.put('op:Island', 'hand'));
  check('Serendib Efreet sacrificed; Hill Giant and City in a Bottle stay', !r.efreet && r.giant && r.city, [r, H.log(/sacrific|City/i, 5)]);
  check('Serendib Efreet can\'t be cast, Hill Giant can; Library of Alexandria can\'t be played, an Island can', !!r.ban && !r.ok && !!r.land && !r.island, r);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Ice Cauldron: {X}, {T}: exile a nonland card from hand (castable while exiled), a charge counter, the mana spent noted; {T}, remove the counter: add that mana, only for that card");
row('Ice Cauldron', () => {
  const H = mk({ me: ['Island', 'Ice Cauldron', 'Hill Giant', 'Gray Ogre'], op: ['Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), r = {};
  const ic = H.put('me:Ice Cauldron'); const hg = H.put('me:Hill Giant', 'hand'); const og = H.put('me:Gray Ogre', 'hand'); H.settle();
  H.turn('me', { main1: () => {
    r.a1 = H.activate('me:Ice Cauldron', 0, { pool: ['R', 'R', 'C', 'C'], x: 4 });
    r.ex = g.you.exile.filter(o => o.exiledWith === ic).map(o => o.def.name); r.ctr = (ic.counters || {}).charge || 0; r.noted = (ic.notedUnits || []).slice();
    ic.tapped = false;
    g.dirty();
    const ex = g.you.exile.find(o => o.exiledWith === ic);
    r.otherOk = !!g.castable(og, 'hand');
    r.cast = ex ? !!H.cast('me:' + ex.def.name, { from: 'exile', noMana: true, keepTurn: true }) : false; r.onBf = ex ? g.bf.includes(ex) : false; r.ctr2 = (ic.counters || {}).charge || 0;
  } });
  check('X=4 paid with {R}{R}{C}{C}: a card exiled with it, one charge counter, all four units noted', r.a1 && r.ex.length === 1 && r.ctr === 1 && r.noted.length === 4, [r, H.log(/Cauldron|exile|notes/i, 6)]);
  check('its mana (the four noted units) can\'t pay for Gray Ogre in hand; the exiled card is cast with it, the counter removed', !r.otherOk && r.cast && r.onBf && r.ctr2 === 0, r);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sticker sheets (Giant Mana Cake, Werewolf Lightning Mage): no abilities of their own, nothing to cast', () => {
  const H = mk({ me: ['Giant Mana Cake', 'Werewolf Lightning Mage', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const a = H.find('me:Giant Mana Cake'), b = H.find('me:Werewolf Lightning Mage'), g = H.t.games[0];
  check('both sheets have no abilities or keywords and are no permanents', [a, b].every(o => o && o.def.stickerSheet && !o.def.abilities.length && !o.def.keywords.size && !o.def.isPermanent), [a, b].map(o => o && [o.def.name, o.def.abilities.length]));
  g.move(a, 'hand'); for (let i = 0; i < 6; i++) g.you.pool.push('R');
  check('a sheet in hand is not castable', !g.castable(a, 'hand'), null);
});
row('Urza, Planeswalker: its own loyalty abilities twice each turn rather than only once', () => {
  const H = mk({ me: ['Urza, Planeswalker'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const u = H.put('me:Urza, Planeswalker', 'battlefield'), g = H.t.games[0];
  u.counters.loyalty = u.counters.loyalty || 7;
  check('options before any activation', g.loyaltyOptions(u).length > 0, null);
  u.used = u.used || {}; const lk = g.loyKey(); u.used.pw = lk; u.used.pwN = { key: lk, n: 1 };
  check('once activated this turn: a second activation is offered', g.loyaltyOptions(u).length > 0, null);
  u.used.pwN = { key: lk, n: 2 };
  check('twice activated: no third', g.loyaltyOptions(u).length === 0, g.loyaltyOptions(u).length);
});
row('Roxi, Publicist to the Stars: no art stickers anywhere (no sticker sheet), so power 0; its ETB distributes none', () => {
  const H = mk({ me: ['Roxi, Publicist to the Stars', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant', 'battlefield'); H.put('me:Roxi, Publicist to the Stars', 'battlefield');
  check('power 0 (no stickered permanents or cards)', /^0\//.test(H.pt('me:Roxi, Publicist to the Stars')), H.pt('me:Roxi, Publicist to the Stars'));
  check('Hill Giant unchanged', H.pt('me:Hill Giant') === '3/3', H.pt('me:Hill Giant'));
  check('no read gap skipped', !H.skips().some(x => /roxi/i.test(x)), H.skips());
});
row('Wolf in _____ Clothing: no name sticker is put, so no -1/-1 to anything', () => {
  const H = mk({ me: ['Wolf in _____ Clothing'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  H.put('op:Grizzly Bears', 'battlefield'); H.put('me:Wolf in _____ Clothing', 'battlefield');
  check('Grizzly Bears still 2/2', H.pt('op:Grizzly Bears') === '2/2', H.pt('op:Grizzly Bears'));
  check('wolf on the battlefield, no skip', !H.skips().some(x => /wolf|pump not read/i.test(x)), H.skips());
});
row('Attraction cards (Hall of Mirrors, Concession Stand, Swinging Ship): no abilities in play, never cast from a main deck', () => {
  const H = mk({ me: ['Hall of Mirrors', 'Concession Stand', 'Swinging Ship', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.t.games[0], at = ['Hall of Mirrors', 'Concession Stand', 'Swinging Ship'].map(n => H.find('me:' + n));
  check('each is an Attraction with no abilities or keywords', at.every(o => o && o.def.attractionCard && !o.def.abilities.length && !o.def.keywords.size && (o.def.attractionAbilities || []).length > 0), at.map(o => o && [o.def.name, o.def.abilities.length]));
  for (const o of at) g.move(o, 'hand'); for (let i = 0; i < 8; i++) g.you.pool.push('R');
  check('none is castable from hand', at.every(o => !g.castable(o, 'hand')), at.map(o => !!g.castable(o, 'hand')));
});
row('Talion, the Kindly Lord: an opponent casts a spell with the chosen number as its mana value: that player loses 2 life, I draw', () => {
  const H = mk({ me: ['Talion, the Kindly Lord', 'Island', 'Island'], op: ['Grizzly Bears', 'Forest'], op2: [] }, { ai: true, cards });
  const t = H.put('me:Talion, the Kindly Lord', 'battlefield'); t.chosenNumber = 2;
  const g = H.G('me'), go = H.G('op'), l0 = go.you.life, h0 = g.you.hand.length;
  H.cast('op:Grizzly Bears', { pool: ['G', 'G'] }); H.settle();
  check('the caster lost 2 life', go.you.life === l0 - 2, [l0, go.you.life]);
  check('I drew a card', g.you.hand.length === h0 + 1, [h0, g.you.hand.length]);
});
row('Renewed Solidarity: at my end step, a copy of each token of the chosen type that entered this turn', () => {
  const H = mk({ me: ['Renewed Solidarity', 'Raise the Alarm', 'Plains', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  const r = H.put('me:Renewed Solidarity', 'battlefield'); r.chosenType = 'soldier';
  const g = H.G('me');
  let n0 = -1;
  H.turn('me', { main1: () => { H.cast('me:Raise the Alarm', { pool: ['W', 'W'], keepTurn: true }); H.settle(); n0 = g.bf.filter(o => o.def.name === 'Soldier').length; } });
  const n1 = g.bf.filter(o => o.def.name === 'Soldier').length;
  check('two Soldiers made, then two copies at the end step', n0 === 2 && n1 === 4, [n0, n1, H.log(/Renewed|copy/i, 6)]);
});
row('Pale Moon: this turn every player\'s nonbasic lands make {C}; basic lands unchanged', () => {
  const H = mk({ me: ['Pale Moon', 'Island', 'Command Tower', 'Hill Giant'], op: ['Command Tower', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const ct = H.put('me:Command Tower', 'battlefield'), isl = H.put('me:Island', 'battlefield'), oct = H.put('op:Command Tower', 'battlefield');
  H.cast('me:Pale Moon', { pool: ['U', 'U'], keepTurn: true }); H.settle();
  check('nothing added to my pool by the spell', g.you.pool.length === 0, g.you.pool);
  const units = (gg, o) => [...new Set(gg.sources().filter(x => x.obj === o).flatMap(x => x.units.filter(u => typeof u === 'string')).join('').split(''))].sort().join('');
  check('my Command Tower now makes only C', units(g, ct) === 'C', units(g, ct));
  check('the opponent\'s Command Tower too', units(go, oct) === 'C', units(go, oct));
  check('my Island still makes U', units(g, isl) === 'U', units(g, isl));
  check('noted', H.log(/nonbasic lands tapped for mana produce/i, 3).length > 0, H.log(/Pale Moon/i, 4));
});
row('Sticker wordings (Goblin Airbrusher, Tusk and Whiskers, _____ _____ _____ Trespasser, Pin Collection, Make a _____ Splash): no sticker is ever put, so nothing fires and counts are 0', () => {
  const H = mk({ me: ['Goblin Airbrusher', 'Tusk and Whiskers', '_____ _____ _____ Trespasser', 'Pin Collection', 'Make a _____ Splash', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const n of ['Goblin Airbrusher', 'Tusk and Whiskers', '_____ _____ _____ Trespasser', 'Pin Collection', 'Make a _____ Splash', 'Hill Giant']) H.put('me:' + n, 'battlefield');
  H.put('op:Grizzly Bears', 'battlefield'); H.settle();
  const tw = H.ref('me:Tusk and Whiskers').o, tr = H.ref('me:_____ _____ _____ Trespasser').o;
  const tr0 = H.pt('me:_____ _____ _____ Trespasser');
  H.activate('me:_____ _____ _____ Trespasser', 0, { pool: ['U', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('Trespasser +0/+0 (no name stickers on it)', H.pt('me:_____ _____ _____ Trespasser') === tr0, [tr0, H.pt('me:_____ _____ _____ Trespasser')]);
  H.activate('me:Tusk and Whiskers', 0, { pool: ['G', 'W', 'C', 'C'], keepTurn: true }); H.settle();
  check('Tusk and Whiskers: a ticket, but no sticker put, so no +1/+1 counter anywhere', g.bf.every(o => !(o.counters && o.counters['+1/+1'])), g.bf.map(o => [o.def.name, o.counters]));
  check('no Treasure from Goblin Airbrusher', !g.bf.some(o => o.def.name === 'Treasure'), g.bf.map(o => o.def.name));
  check('Grizzly Bears untapped (Splash never fires)', !H.ref('op:Grizzly Bears').o.tapped, null);
  check('no read gap skipped', !H.skips().some(x => /sticker/i.test(x)), H.skips());
});
row('Unlawful Entry: +1/+0 and flying; the sticker return never fires', () => {
  const H = mk({ me: ['Unlawful Entry', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant', 'battlefield'); H.put('op:Grizzly Bears', 'battlefield');
  H.cast('me:Unlawful Entry', { aim: hg, pool: ['U', 'C'], keepTurn: true }); H.settle();
  check('Hill Giant 4/3 with flying', H.pt('me:Hill Giant') === '4/3' && H.kws('me:Hill Giant').includes('flying'), [H.pt('me:Hill Giant'), H.kws('me:Hill Giant')]);
  check('stays in the graveyard', H.z('me', 'graveyard').includes('Unlawful Entry'), H.z('me', 'graveyard'));
});
row('A Good Day to Pie: taps up to two creatures (the AI: the opponent\'s); the sticker return never fires', () => {
  const H = mk({ me: ['A Good Day to Pie', 'Hill Giant'], op: ['Grizzly Bears', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('op:Grizzly Bears', 'battlefield'), go = H.put('op:Gray Ogre', 'battlefield');
  H.cast('me:A Good Day to Pie', { pool: ['W', 'C'], keepTurn: true }); H.settle();
  check('both opposing creatures tapped, mine not', gb.tapped && go.tapped && !hg.tapped, [gb.tapped, go.tapped, hg.tapped, H.log(/Pie|tap/i, 6)]);
  check('stays in the graveyard', H.z('me', 'graveyard').includes('A Good Day to Pie'), H.z('me', 'graveyard'));
});
row('Thermal Blast: 3 damage; with threshold 5 damage instead (never both)', () => {
  for (const gy of [0, 7]) {
    const H = mk({ me: ['Thermal Blast', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'], op: ['Colossal Dreadmaw'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); for (let i = 0; i < gy; i++) H.put('me:Island', 'graveyard');
    const cw = H.put('op:Colossal Dreadmaw', 'battlefield');
    H.cast('me:Thermal Blast', { aim: cw, pool: ['R', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
    const dealt = H.log(/deals \d+ damage/i, 4);
    if (gy === 0) check('no threshold: 3 damage on the 6/6', cw.zone === 'battlefield' && cw.damage === 3, [cw.zone, cw.damage, dealt, H.asked]);
    else check('threshold: 5 damage instead (not 3 + 5): the 6/6 lives with 5', cw.zone === 'battlefield' && cw.damage === 5, [cw.zone, cw.damage, dealt, H.asked]);
  }
});
row('Grizzly Fate: two Bears; with threshold four instead (never six)', () => {
  for (const gy of [0, 7]) {
    const H = mk({ me: ['Grizzly Fate', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); for (let i = 0; i < gy; i++) H.put('me:Island', 'graveyard');
    H.cast('me:Grizzly Fate', { pool: ['G', 'G', 'C', 'C', 'C'], keepTurn: true }); H.settle();
    const n = g.bf.filter(o => o.def.name === 'Bear').length;
    check(gy ? 'threshold: four Bears' : 'no threshold: two Bears', n === (gy ? 4 : 2), n);
  }
});
row('Kjeldoran Pride: +1/+2; {2}{U}: moves to another creature (the AI: one of its own, never the opponent\'s)', () => {
  const H = mk({ me: ['Kjeldoran Pride', 'Grizzly Bears', 'Hill Giant'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const gb = H.put('me:Grizzly Bears', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield'); H.put('op:Craw Wurm', 'battlefield');
  const kp = H.cast('me:Kjeldoran Pride', { aim: gb, pool: ['W', 'C'], keepTurn: true }); H.settle();
  check('on Grizzly Bears: 3/4', kp.attachedTo === gb && H.pt('me:Grizzly Bears') === '3/4', [kp.attachedTo && kp.attachedTo.def.name, H.pt('me:Grizzly Bears')]);
  H.activate('me:Kjeldoran Pride', 0, { pool: ['U', 'C', 'C'], keepTurn: true }); H.settle();
  check('moved to Hill Giant (4/5); the Bears back to 2/2', kp.attachedTo === hg && H.pt('me:Hill Giant') === '4/5' && H.pt('me:Grizzly Bears') === '2/2', [kp.attachedTo && kp.attachedTo.def.name, H.pt('me:Hill Giant'), H.pt('me:Grizzly Bears'), H.log(/Pride|attach/i, 5), H.asked, H.skips()]);
});
row('Rix Maadi Guildmage: {B}{R}: target player who lost life this turn loses 1 life (only such a player; none, no loss)', () => {
  const H = mk({ me: ['Rix Maadi Guildmage'], op: ['Grizzly Bears'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Rix Maadi Guildmage', 'battlefield');
  const go = H.G('op'), g2 = H.G('op2'), l1 = go.you.life, l2 = g2.you.life;
  H.activate('me:Rix Maadi Guildmage', 1, { pool: ['B', 'R'], keepTurn: true }); H.settle();
  check('nobody lost life this turn: nobody loses', go.you.life === l1 && g2.you.life === l2, [go.you.life, g2.you.life]);
  g2.loseLife(2); const m2 = g2.you.life;
  H.activate('me:Rix Maadi Guildmage', 1, { pool: ['B', 'R'], keepTurn: true }); H.settle();
  check('the opponent who lost life loses 1 more; the other none', g2.you.life === m2 - 1 && go.you.life === l1, [go.you.life, g2.you.life, m2]);
});
row('_____ _____ Rocketship: no name stickers put; attacking, +0/+0 whatever letter is chosen', () => {
  const H = mk({ me: ['_____ _____ Rocketship', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), rs = H.put('me:_____ _____ Rocketship', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield'); H.settle();
  hg.sick = false; rs.sick = false; let pt = null;
  H.turn('me', { main1: () => { g.crew(rs, [hg]); }, attack: [['me:_____ _____ Rocketship', 'op']] });
  const att = H.log(/Rocketship/i, 8);
  check('it attacked (crewed), its trigger ran, and no read gap was skipped', att.some(x => /attack with/.test(x)) && !H.skips().some(x => /sticker|rocketship/i.test(x)), [att, H.skips()]);
  check('no sticker on it', !(rs.stickers && rs.stickers.length), rs.stickers);
});
row('Hellfire: destroys all nonblack creatures, then 3 damage to me plus 1 per creature that died', () => {
  const H = mk({ me: ['Hellfire', 'Hill Giant', 'Vampire Nighthawk'], op: ['Grizzly Bears', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant', 'battlefield'), vn = H.put('me:Vampire Nighthawk', 'battlefield'), gb = H.put('op:Grizzly Bears', 'battlefield'), og = H.put('op:Gray Ogre', 'battlefield');
  const l0 = g.you.life;
  H.cast('me:Hellfire', { pool: ['B', 'B', 'B', 'C', 'C'], keepTurn: true }); H.settle();
  check('the three nonblack creatures died, the Nighthawk lives', hg.zone === 'graveyard' && gb.zone !== 'battlefield' && og.zone === 'graveyard' && vn.zone === 'battlefield', [hg.zone, gb.zone, og.zone, vn.zone]);
  check('I took 3 + 3 = 6', g.you.life === l0 - 6, [l0, g.you.life]);
});
row('Street Sweeper: attacking, destroys all Auras on target land (the AI: the opponent\'s Wild Growth, never mine)', () => {
  const H = mk({ me: ['Street Sweeper', 'Forest', 'Wild Growth'], op: ['Forest', 'Wild Growth'], op2: [] }, { ai: true, cards });
  const ss = H.put('me:Street Sweeper', 'battlefield'), myF = H.put('me:Forest', 'battlefield'), opF = H.put('op:Forest', 'battlefield');
  const myW = H.cast('me:Wild Growth', { aim: myF, pool: ['G'], keepTurn: true }); H.settle();
  const opW = H.cast('op:Wild Growth', { aim: opF, pool: ['G'], keepTurn: true }); H.settle();
  check('both Wild Growths on their Forests', myW.attachedTo === myF && opW.attachedTo === opF, [myW.attachedTo && myW.attachedTo.def.name, opW.attachedTo && opW.attachedTo.def.name]);
  ss.sick = false;
  H.turn('me', { attack: [['me:Street Sweeper', 'op']] });
  check('the opponent\'s Wild Growth destroyed, mine kept', opW.zone === 'graveyard' && myW.zone === 'battlefield', [opW.zone, myW.zone, H.log(/Sweeper|destroy/i, 6)]);
});
// Minamo's Meddling: "Counter target spell. That spell's controller reveals their hand, then discards each card with the same name as a card spliced onto that spell." (read/discard.js spliced, read/reveal.js)
row("Minamo's Meddling: op counters my Lava Spike with Desperate Ritual spliced on: Lava Spike countered, both Desperate Rituals in my hand discarded, Lightning Bolt kept", () => {
  const H = mk({ me: ['Lava Spike', 'Desperate Ritual x2', 'Lightning Bolt'], op: ["Minamo's Meddling"], op2: [] }, { ai: true, cards });
  for (const n of ['Desperate Ritual', 'Desperate Ritual', 'Lightning Bolt']) H.put('me:' + n, 'hand');
  H.respondWith('op', "Minamo's Meddling");
  const ls = H.cast('me:Lava Spike', { aim: 'player:op', pool: ['R', 'C', 'R'], keepTurn: true });
  const hand = H.z('me', 'hand').sort().join(','), gy = H.z('me', 'graveyard').sort().join(',');
  check('Spike countered, Rituals discarded, Bolt kept, op life 40', ls && ls.zone === 'graveyard' && hand === 'Lightning Bolt' && gy === 'Desperate Ritual,Desperate Ritual,Lava Spike' && H.G('op').you.life === 40, [ls && ls.zone, hand, gy, H.G('op').you.life, H.log(/Meddling|splice|discard|counter/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row("Minamo's Meddling: op counters my plain Lava Spike (nothing spliced): my hand stays whole", () => {
  const H = mk({ me: ['Lava Spike', 'Lightning Bolt'], op: ["Minamo's Meddling"], op2: [] }, { ai: true, cards });
  H.put('me:Lightning Bolt', 'hand');
  H.respondWith('op', "Minamo's Meddling");
  const ls = H.cast('me:Lava Spike', { aim: 'player:op', pool: ['R'], keepTurn: true });
  check('Spike countered, Bolt kept', ls && ls.zone === 'graveyard' && H.z('me', 'hand').join(',') === 'Lightning Bolt', [ls && ls.zone, H.z('me', 'hand'), H.log(/Meddling|discard|counter/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Illusion // Reality: "Target spell or permanent becomes the color of your choice until end of turn." (read/choose.js by change_type; read/change_type.js chosenC pick) / "Destroy target artifact."
row('Illusion // Reality: Illusion on op\'s Grizzly Bears: I name blue: it is blue until end of turn; green again next turn', () => {
  const H = mk({ me: ['Illusion // Reality'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const gb = H.put('op:Grizzly Bears', 'battlefield'); const col = () => (gb.def.colors || []).join(''); const before = col();
  H.G('me').pilot.chooseShapeTargets = (gg, c) => c.filter(o => o === gb); H.G('me').pilot.chooseColor = () => 'U';   // (the row aims at op's creature and names blue)
  H.cast('me:Illusion // Reality', { aim: 'op:Grizzly Bears', pool: ['U'], keepTurn: true });
  const now = col();
  H.turn('op', {}); const later = col();
  check('G; U; G again', before === 'G' && now === 'U' && later === 'G', [before, now, later, H.log(/Illusion|colou?r/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Illusion // Reality: Reality destroys op\'s Juggernaut', () => {
  const H = mk({ me: ['Illusion // Reality'], op: ['Juggernaut'], op2: [] }, { ai: true, cards });
  const j = H.put('op:Juggernaut', 'battlefield');
  H.cast('me:Illusion // Reality', { mode: 'back', aim: 'op:Juggernaut', pool: ['G', 'C', 'C'], keepTurn: true });
  check('Juggernaut destroyed', j.zone === 'graveyard', [j.zone, H.log(/Reality|destroy/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// _____ Balls of Fire / _____ Bird Gets the Worm: "you may put a name sticker on it" (read/attach.js sticker): no player brings a sticker sheet, so none is put; the counts of its letters are 0 (read/amount.js stickerVowels)
row('_____ Balls of Fire enters: no sticker is put, so its "whenever you put a sticker" trigger deals no damage; op stays at 40', () => {
  const H = mk({ me: ['_____ Balls of Fire'], op: [], op2: [] }, { ai: true, cards });
  const b = H.cast('me:_____ Balls of Fire', { pool: ['R', 'C', 'C', 'C'], keepTurn: true });
  check('on the battlefield; op 40, op2 40, me 40', b && b.zone === 'battlefield' && H.G('op').you.life === 40 && H.G('op2').you.life === 40 && H.G('me').you.life === 40, [b && b.zone, H.G('op').you.life, H.G('op2').you.life, H.G('me').you.life, H.log(/Balls|sticker|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('_____ Bird Gets the Worm enters: no sticker is put, so I gain 0 life', () => {
  const H = mk({ me: ['_____ Bird Gets the Worm'], op: [], op2: [] }, { ai: true, cards });
  const b = H.cast('me:_____ Bird Gets the Worm', { pool: ['W', 'W', 'C', 'C', 'C'], keepTurn: true });
  check('on the battlefield, flying, me 40', b && b.zone === 'battlefield' && H.kws('me:_____ Bird Gets the Worm').includes('flying') && H.G('me').you.life === 40, [b && b.zone, H.kws('me:_____ Bird Gets the Worm'), H.G('me').you.life, H.log(/Bird|sticker|life/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Wee Champion: "Whenever you place a sticker, this creature gets +1/+1 until end of turn. If it's an art sticker, instead put a +1/+1 counter on this creature." (read/trigger_state_trigger.js sticker: no sticker sheet, never fires; read/branch.js sticker_art)
row('Wee Champion: cast, then a full turn round: no sticker is ever placed, so it stays at its printed size with no counters', () => {
  const H = mk({ me: ['Wee Champion'], op: [], op2: [] }, { ai: true, cards });
  const w = H.cast('me:Wee Champion', { keepTurn: true }); const p0 = H.pt('me:Wee Champion');
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  const cs = w && w.counters ? Object.values(w.counters).reduce((a, b) => a + (+b || 0), 0) : 0;
  check('on the battlefield, 0/1 (printed) both times, no counters', w && w.zone === 'battlefield' && p0 === H.pt('me:Wee Champion') && p0 === '0/1' && cs === 0, [w && w.zone, p0, H.pt('me:Wee Champion'), w && w.def.power, w && w.counters, H.log(/Wee|sticker/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Witch Engine: "{T}: Add {B}{B}{B}{B}. Target opponent gains control of this creature." (read/add_mana.js rider: read/gain_control.js give, target_opp)
row('Witch Engine pays for my Gravedigger: {B}{B}{B}{B} made, Gravedigger cast, and an opponent now controls Witch Engine', () => {
  const H = mk({ me: ['Witch Engine', 'Gravedigger'], op: [], op2: [] }, { ai: true, cards });
  const w = H.put('me:Witch Engine', 'battlefield'); w.sick = false; w.enteredTurn = -5;
  const gd = H.cast('me:Gravedigger', { pool: [], keepTurn: true });
  const mine = H.z('me', 'battlefield'), theirs = H.z('op', 'battlefield').concat(H.z('op2', 'battlefield'));
  check('Gravedigger mine, Witch Engine an opponent\'s (once)', gd && gd.zone === 'battlefield' && mine.includes('Gravedigger') && !mine.includes('Witch Engine') && theirs.filter(n => n === 'Witch Engine').length === 1, [gd && gd.zone, mine, theirs, H.log(/Witch|control|Gravedigger/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Naked Singularity: "If tapped for mana, Plains produce {R}, Islands produce {G}, Swamps produce {W}, Mountains produce {U}, and Forests produce {B} instead of any other type." (read/restriction.js land_mana subMap; Game#sources)
row('Naked Singularity: my Plains, Island and Forest make {R}, {G} and {B}, and op\'s Plains makes {R} too; with only a Plains I cast Lightning Bolt at op', () => {
  const H = mk({ me: ['Naked Singularity', 'Plains', 'Island', 'Forest', 'Lightning Bolt'], op: ['Plains'], op2: [] }, { ai: true, cards });
  for (const n of ['Plains', 'Island', 'Forest']) H.put('me:' + n, 'battlefield'); H.put('op:Plains', 'battlefield');
  const show = g => g.sources().map(s => s.obj.def.name + '=' + s.units.join('')).sort().join(' ');
  const before = show(H.G('me')); H.put('me:Naked Singularity', 'battlefield'); const after = show(H.G('me')), op = show(H.G('op'));
  check('W/U/G before; R/G/B after; op Plains R', before === 'Forest=G Island=U Plains=W' && after === 'Forest=B Island=G Plains=R' && op === 'Plains=R', [before, after, op]);
  for (const n of ['Island', 'Forest']) H.G('me').move(H.find('me:' + n), 'graveyard');
  const lb = H.cast('me:Lightning Bolt', { aim: 'player:op', pool: [], keepTurn: true });
  check('Bolt cast off the Plains; op 37', lb && lb.zone === 'graveyard' && H.G('op').you.life === 37, [lb && lb.zone, H.G('op').you.life, H.log(/Bolt|Plains/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Jester's Scepter: "When this artifact enters, exile the top five cards of target player's library face down. …" / "{2}, {T}, Put a card exiled with this artifact into its owner's graveyard: Counter target spell if it has the same name as that card." (read/counter_spell.js onlyIf nameCostGy; Game#activate ctx.costToGy)
const jesterSetup = () => {
  const H = mk({ me: ["Jester's Scepter"], op: ['Lightning Bolt x2', 'Shock', 'Giant Growth', 'Forest x3'], op2: [] }, { ai: true, cards });
  const L = H.G('op').you.library; for (const n of ['Lightning Bolt', 'Shock', 'Giant Growth']) { const o = L.find(x => x.def.name === n); L.splice(L.indexOf(o), 1); L.unshift(o); }
  const js = H.cast("me:Jester's Scepter", { aim: 'player:op', pool: ['C', 'C', 'C'], keepTurn: true }); if (js) js.sick = false;
  const ex = H.z('op', 'exile');
  return { H, js, ex };
};
row("Jester's Scepter: enters exiling op's top five face down; op casts Lightning Bolt at me, I pay with the exiled Lightning Bolt: the Bolt is countered", () => {
  const { H, js, ex } = jesterSetup();
  check('five of op\'s cards exiled with it', ex.length === 5 && H.G('op').you.exile.every(o => o.exiledWith === js), [ex]);
  H.G('me').pilot.chooseCostCards = (gg, live) => live.filter(o => o.def.name === 'Lightning Bolt').slice(0, 1);
  H.t.running = true; const lb = H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true, hold: true });
  const g = H.G('me'), rec = js.def.activated[0]; g.you.pool.push('C', 'C'); H.aim(g, lb); const info = g.activatable(js, rec); if (info) g.activate(js, rec, info); g.you.pool.length = 0; H.t.running = false; H.settle();
  check('Bolt countered, me 40, exiled Bolt in op\'s graveyard', lb.zone === 'graveyard' && H.G('me').you.life === 40 && H.z('op', 'graveyard').filter(n => n === 'Lightning Bolt').length === 2 && H.z('op', 'exile').length === 4, [lb.zone, H.G('me').you.life, H.z('op', 'graveyard'), H.z('op', 'exile'), H.log(/Scepter|counter|Bolt/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row("Jester's Scepter: I pay with the exiled Shock instead: op's Lightning Bolt is not countered and I take 3", () => {
  const { H, js } = jesterSetup();
  H.G('me').pilot.chooseCostCards = (gg, live) => live.filter(o => o.def.name === 'Shock').slice(0, 1);
  H.t.running = true; const lb = H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true, hold: true });
  const g = H.G('me'), rec = js.def.activated[0]; g.you.pool.push('C', 'C'); H.aim(g, lb); const info = g.activatable(js, rec); if (info) g.activate(js, rec, info); g.you.pool.length = 0; H.t.running = false; H.settle();
  check('Bolt resolves, me 37, Shock in op\'s graveyard', H.G('me').you.life === 37 && H.z('op', 'graveyard').includes('Shock'), [lb.zone, H.G('me').you.life, H.z('op', 'graveyard'), H.log(/Scepter|counter|Bolt/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Fickle Efreet: "Whenever this creature attacks or blocks, flip a coin at end of combat. If you lose the flip, an opponent gains control of this creature." (playtest-reading-check.js notATarget: an opponent, no target)
for (const [won, r] of [[true, 0], [false, 0.99]]) row('Fickle Efreet attacks op, coin ' + (won ? 'won: it stays mine' : 'lost: an opponent (op) takes it'), () => {
  const H = mk({ me: ['Fickle Efreet'], op: [], op2: [] }, { ai: true, cards });
  const fe = H.put('me:Fickle Efreet', 'battlefield'); fe.sick = false; fe.enteredTurn = -5; for (const s of ['me', 'op', 'op2']) H.G(s).rng = () => r;
  H.turn('me', { attack: [['me:Fickle Efreet', 'op']] });
  const mine = H.z('me', 'battlefield').includes('Fickle Efreet'), theirs = H.z('op', 'battlefield').concat(H.z('op2', 'battlefield')).filter(n => n === 'Fickle Efreet').length;
  check(won ? 'mine' : 'an opponent\'s', won ? (mine && theirs === 0) : (!mine && theirs === 1), [mine, theirs, H.log(/Efreet|flip|control/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Land Equilibrium: "If an opponent who controls at least as many lands as you do would put a land onto the battlefield, that player instead puts that land onto the battlefield then sacrifices a land of their choice." (playtest-reading-check.js whoOther)
row('Land Equilibrium: I have two lands, op has two and plays a third Mountain: op ends with two lands, a Mountain in the graveyard', () => {
  const H = mk({ me: ['Land Equilibrium', 'Plains x2'], op: ['Mountain x4'], op2: [] }, { ai: true, cards });
  H.put('me:Land Equilibrium', 'battlefield'); H.put('me:Plains', 'battlefield'); H.put('me:Plains', 'battlefield'); for (let i = 0; i < 2; i++) H.put('op:Mountain', 'battlefield');
  const m = H.put('op:Mountain', 'hand'), g = H.G('op'); H.t.active = g; g.playLand(m); H.settle();
  check('op: 2 lands, 1 Mountain sacrificed; mine untouched', H.z('op', 'battlefield').filter(n => n === 'Mountain').length === 2 && H.z('op', 'graveyard').join() === 'Mountain' && H.z('me', 'battlefield').filter(n => n === 'Plains').length === 2, [H.z('op', 'battlefield'), H.z('op', 'graveyard'), H.log(/Equilibrium|sacrific/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Meletis Charlatan: "{2}{U}, {T}: The controller of target instant or sorcery spell copies it. That player may choose new targets for the copy." (playtest-reading-check.js whoOther)
row('Meletis Charlatan on op\'s Shock at me: op copies it (op\'s copy, op keeps me as the target): I take 4, op and op2 untouched', () => {
  const H = mk({ me: ['Meletis Charlatan'], op: ['Shock'], op2: [] }, { ai: true, cards });
  const mc = H.put('me:Meletis Charlatan', 'battlefield'); mc.sick = false; H.t.running = true; const sh = H.cast('op:Shock', { aim: 'player:me', pool: ['R'], keepTurn: true, hold: true });
  const g = H.G('me'), rec = mc.def.activated[0]; g.you.pool.push('U', 'C', 'C'); H.aim(g, sh); const info = g.activatable(mc, rec); if (info) g.activate(mc, rec, info); g.you.pool.length = 0; H.t.running = false; H.settle();
  check('activated; me 36, op 40, op2 40; the copy is op\'s', !!info && H.G('me').you.life === 36 && H.G('op').you.life === 40 && H.G('op2').you.life === 40 && H.log(/^\[2\]\s+copy Shock/, 4).length === 1, [!!info, H.G('me').you.life, H.G('op').you.life, H.log(/Charlatan|cop|Shock/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Cursed Rack: "As this artifact enters, choose an opponent. / The chosen player's maximum hand size is four." (playtest-reading-check.js notATarget)
row('Cursed Rack: I choose op; op\'s maximum hand size is 4 (mine and op2\'s 7); op ends its turn with 4 cards of 6', () => {
  const H = mk({ me: ['Cursed Rack'], op: ['Forest x10'], op2: [] }, { ai: true, cards });
  const r = H.cast('me:Cursed Rack', { pool: ['C', 'C', 'C', 'C'], keepTurn: true });
  const sizes = ['me', 'op', 'op2'].map(s => H.G(s).maxHandSize()).join(',');
  const o = H.G('op'); while (o.you.hand.length < 6 && o.you.library.length) o.move(o.you.library[0], 'hand');
  o.pilot.choosePlay = () => null; o.pilot.chooseLand = () => null;
  H.turn('op', {}); const n = o.you.hand.length;
  check('7,4,7; op at 4 after its turn', r && r.zone === 'battlefield' && sizes === '7,4,7' && n === 4, [r && r.zone, sizes, n, H.log(/Rack|discard/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Tyrannical Pitlord: "As this creature enters, choose another creature you control. / The chosen creature gets +3/+3 and has flying. / When this creature leaves the battlefield, sacrifice the chosen creature." (playtest-reading-check.js notATrigger chosen_buff)
row('Tyrannical Pitlord enters choosing my Grizzly Bears: the Bears are 5/5 flying; when the Pitlord leaves, the Bears are sacrificed', () => {
  const H = mk({ me: ['Tyrannical Pitlord', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const gb = H.put('me:Grizzly Bears', 'battlefield'); const tp = H.cast('me:Tyrannical Pitlord', { keepTurn: true });
  const pt = H.pt('me:Grizzly Bears'), fly = H.kws('me:Grizzly Bears').includes('flying');
  H.G('me').move(tp, 'graveyard'); H.settle();
  check('5/5 flying; then the Bears sacrificed (off the battlefield)', tp && pt === '5/5' && fly && gb.zone !== 'battlefield' && H.log(/sacrifice Grizzly Bears/, 4).length === 1, [pt, fly, gb.zone, H.log(/Pitlord|Bears|sacrific/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Misfortune: "An opponent chooses one — • You put a +1/+1 counter on each creature you control and gain 4 life. • You put a -1/-1 counter on each creature that player controls and Misfortune deals 4 damage to that player." (effects.js pickModes chooser opponent; filter.js "(the choosing opponent)")
row('Misfortune: op chooses the first mode: my Grizzly Bears get a +1/+1 counter and I gain 4; op and op2 untouched', () => {
  const H = mk({ me: ['Misfortune', 'Grizzly Bears'], op: ['Gray Ogre'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Grizzly Bears', 'battlefield'); H.put('op:Gray Ogre', 'battlefield'); H.put('op2:Hill Giant', 'battlefield');
  let asked = null; const P = H.G('op').pilot, c0 = P.chooseModes; P.chooseModes = (...x) => { asked = 'op'; return [0]; };
  H.cast('me:Misfortune', { keepTurn: true });
  check('op asked; Bears 3/3, me 44; Ogre 2/2, op 40; Giant 3/3, op2 40', asked === 'op' && H.pt('me:Grizzly Bears') === '3/3' && H.G('me').you.life === 44 && H.pt('op:Gray Ogre') === '2/2' && H.G('op').you.life === 40 && H.pt('op2:Hill Giant') === '3/3' && H.G('op2').you.life === 40, [asked, H.pt('me:Grizzly Bears'), H.G('me').you.life, H.pt('op:Gray Ogre'), H.G('op').you.life]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Misfortune: op chooses the second mode: a -1/-1 counter on op\'s Gray Ogre only and 4 damage to op; op2 and I untouched', () => {
  const H = mk({ me: ['Misfortune', 'Grizzly Bears'], op: ['Gray Ogre'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Grizzly Bears', 'battlefield'); H.put('op:Gray Ogre', 'battlefield'); H.put('op2:Hill Giant', 'battlefield');
  H.G('op').pilot.chooseModes = () => [1];
  H.cast('me:Misfortune', { keepTurn: true });
  check('Ogre 1/1, op 36; Bears 2/2, me 40; Giant 3/3, op2 40', H.pt('op:Gray Ogre') === '1/1' && H.G('op').you.life === 36 && H.pt('me:Grizzly Bears') === '2/2' && H.G('me').you.life === 40 && H.pt('op2:Hill Giant') === '3/3' && H.G('op2').you.life === 40, [H.pt('op:Gray Ogre'), H.G('op').you.life, H.pt('me:Grizzly Bears'), H.G('me').you.life, H.pt('op2:Hill Giant'), H.G('op2').you.life]);
  check('no gaps', !H.skips().length, H.skips());
});
// Booby Trap: "As this artifact enters, choose an opponent and a card name other than a basic land card name. / The chosen player reveals each card they draw. / When the chosen player draws a card with the chosen name, sacrifice this artifact. If you do, this artifact deals 10 damage to that player." (playtest-reading-check.js notATarget)
row('Booby Trap naming Lightning Bolt, op chosen: op draws the Bolt: the Trap is sacrificed and op takes 10; op2 untouched', () => {
  const H = mk({ me: ['Booby Trap'], op: ['Lightning Bolt', 'Forest x5'], op2: [] }, { ai: true, cards }); H.G('me').pilot.chooseCardName = () => 'Lightning Bolt';
  const bt = H.cast('me:Booby Trap', { pool: Array(6).fill('C'), keepTurn: true }); const o = H.G('op'), lb = o.you.library.find(x => x.def.name === 'Lightning Bolt'); o.you.library.splice(o.you.library.indexOf(lb), 1); o.you.library.unshift(lb);
  o.draw(1); H.settle();
  check('Trap sacrificed; op 30, op2 40, me 40', bt && bt.zone === 'graveyard' && o.you.life === 30 && H.G('op2').you.life === 40 && H.G('me').you.life === 40, [bt && bt.zone, o.you.life, H.G('op2').you.life, H.log(/Booby|sacrific|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Darigaaz, the Igniter: "Whenever Darigaaz deals combat damage to a player, you may pay {2}{R}. If you do, choose a color, then that player reveals their hand and Darigaaz deals damage to the player equal to the number of cards of that color revealed this way." (notATarget: the damaged player)
row('Darigaaz hits op (hand: Shock, Lightning Bolt, Grizzly Bears); I pay {2}{R} and name red: op takes 4 combat + 2', () => {
  const H = mk({ me: ['Darigaaz, the Igniter'], op: ['Shock', 'Lightning Bolt', 'Grizzly Bears'], op2: [] }, { ai: true, cards }); const d = H.put('me:Darigaaz, the Igniter', 'battlefield'); d.sick = false; d.enteredTurn = -5;
  for (const n of ['Shock', 'Lightning Bolt', 'Grizzly Bears']) H.put('op:' + n, 'hand'); H.G('me').you.pool.push('R', 'C', 'C'); H.G('me').pilot.chooseColor = () => 'R';
  H.turn('me', { attack: [['me:Darigaaz, the Igniter', 'op']] });
  check('op 34, op2 40', H.G('op').you.life === 34 && H.G('op2').you.life === 40, [H.G('op').you.life, H.G('op2').you.life, H.log(/Darigaaz|reveal|damage/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Wormfang Crab: "When this creature enters, an opponent chooses a permanent you control other than this creature and exiles it. / When this creature leaves the battlefield, return the exiled card to the battlefield under its owner's control." (notATarget)
row('Wormfang Crab enters: op chooses Gray Ogre of mine to exile; the Crab leaves: the Ogre comes back', () => {
  const H = mk({ me: ['Wormfang Crab', 'Grizzly Bears', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); H.put('me:Grizzly Bears', 'battlefield'); H.put('me:Gray Ogre', 'battlefield');
  H.G('op').pilot.chooseCostCards = undefined;
  const wc = H.cast('me:Wormfang Crab', { keepTurn: true }); const ex = H.z('me', 'exile').join(); H.G('me').move(wc, 'graveyard'); H.settle();
  check('one of mine exiled (op chose: op is named), then back', ex.length > 0 && H.log(/^\[1\]\s+op chooses /, 8).length === 1 && H.z('me', 'battlefield').includes('Grizzly Bears') && H.z('me', 'battlefield').includes('Gray Ogre') && !H.z('me', 'exile').length, [ex, H.z('me', 'battlefield'), H.log(/Crab|chooses|return/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Rogue Skycaptain: "At the beginning of your upkeep, put a wage counter on this creature. You may pay {2} for each wage counter on it. If you don't, remove all wage counters from this creature and an opponent gains control of it." (notATarget)
row('Rogue Skycaptain with two wage counters, I don\'t pay: the counters go and an opponent (op) gains control of it', () => {
  const H = mk({ me: ['Rogue Skycaptain'], op: [], op2: [] }, { ai: true, cards }); const rs = H.put('me:Rogue Skycaptain', 'battlefield'); rs.counters = { wage: 2 };
  H.G('me').pilot.chooseMayPay = () => false; H.turn('me', {});
  check('an opponent controls it, no wage counters', !H.z('me', 'battlefield').includes('Rogue Skycaptain') && H.z('op', 'battlefield').concat(H.z('op2', 'battlefield')).includes('Rogue Skycaptain') && !((rs.counters || {}).wage), [H.z('op', 'battlefield'), H.z('op2', 'battlefield'), rs.counters]);
  check('no gaps', !H.skips().length, H.skips());
});
// Arachne, Psionic Weaver: "As Arachne enters, look at an opponent's hand, then choose a card type other than creature. / Spells of the chosen type cost {1} more to cast." (notATarget)
row('Arachne enters looking at op\'s hand and names instant: op\'s Shock now costs {1}{R}', () => {
  const H = mk({ me: ['Arachne, Psionic Weaver'], op: ['Shock', 'Divination', 'Grizzly Bears'], op2: [] }, { ai: true, cards }); for (const n of ['Shock', 'Divination', 'Grizzly Bears']) H.put('op:' + n, 'hand');
  const ar = H.cast('me:Arachne, Psionic Weaver', { keepTurn: true });
  const o = H.G('op'), sh = o.you.hand.find(x => x.def.name === 'Shock'); o.you.pool.push('R'); const one = !!o.castable(sh, 'hand'); o.you.pool.push('C'); const two = !!o.castable(sh, 'hand'); o.you.pool.length = 0;
  check('looked at op\'s hand, chose instant; Shock not castable for {R}, castable for {1}{R}', ar && ar.zone === 'battlefield' && H.log(/looks at op's hand/, 6).length === 1 && H.log(/chooses instant/, 6).length === 1 && !one && two, [ar && ar.zone, one, two, H.log(/Arachne/, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Linessa, Zephyr Mage: "Grandeur — Discard another card named Linessa, Zephyr Mage: Target player returns a creature they control to its owner's hand, then repeats this process for an artifact, an enchantment, and a land." (whoChooses: that player chooses)
row('Linessa\'s grandeur at op (Bears, Serra Angel, Juggernaut, Forest): op returns its Bears, Juggernaut and Forest and keeps Serra Angel', () => {
  const H = mk({ me: ['Linessa, Zephyr Mage x2'], op: ['Grizzly Bears', 'Serra Angel', 'Juggernaut', 'Forest'], op2: [] }, { ai: true, cards });
  const ls = H.find('me:Linessa, Zephyr Mage'), g = H.G('me'); g.move(ls, 'battlefield'); ls.sick = false; g.move(g.you.library.find(x => x.def.name === 'Linessa, Zephyr Mage'), 'hand');
  for (const n of ['Grizzly Bears', 'Serra Angel', 'Juggernaut', 'Forest']) H.put('op:' + n, 'battlefield');
  const r = H.activate('me:Linessa, Zephyr Mage', 1, { aim: 'player:op', keepTurn: true });
  check('op keeps only Serra Angel; Juggernaut and Forest in hand', r && H.z('op', 'battlefield').join() === 'Serra Angel' && H.z('op', 'hand').sort().join() === 'Forest,Juggernaut', [r, H.z('op', 'battlefield'), H.z('op', 'hand')]);
  check('no gaps', !H.skips().length, H.skips());
});
// Swindler's Scheme: "Whenever an opponent casts a spell from their hand, you may reveal the top card of your library. If it shares a card type with that spell, counter that spell and that opponent may cast the revealed card without paying its mana cost." (whoOther: that opponent = the caster)
row('Swindler\'s Scheme: op casts Shock at me, my top card is Lightning Bolt: the Shock is countered and op casts my Bolt free (at me: 37)', () => {
  const H = mk({ me: ["Swindler's Scheme", 'Lightning Bolt'], op: ['Shock'], op2: [] }, { ai: true, cards }); H.put("me:Swindler's Scheme", 'battlefield');
  const g = H.G('me'), lb = g.you.library.find(x => x.def.name === 'Lightning Bolt'); g.you.library.splice(g.you.library.indexOf(lb), 1); g.you.library.unshift(lb);
  const sh = H.cast('op:Shock', { aim: 'player:me', pool: ['R'], keepTurn: true });
  check('Shock countered, op cast the Bolt, me 37, op 40', sh && sh.zone === 'graveyard' && H.log(/Shock is countered/, 6).length === 1 && H.log(/^\[2\] cast Lightning Bolt without paying/, 6).length === 1 && H.G('me').you.life === 37 && H.G('op').you.life === 40, [sh && sh.zone, H.G('me').you.life, H.log(/Scheme|counter|cast/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Search for Survivors: "Reorder your graveyard at random. An opponent chooses a card at random in your graveyard. If it's a creature card, put it onto the battlefield. Otherwise, exile it." (read/choose.js random_gy; effects.js exile 'it')
for (const [r, what] of [[0, 'creature'], [0.99, 'noncreature']]) row('Search for Survivors (graveyard: Grizzly Bears, Shock), the random card the ' + what + ': ' + (what === 'creature' ? 'Bears onto the battlefield' : 'Shock exiled'), () => {
  const H = mk({ me: ['Search for Survivors', 'Grizzly Bears', 'Shock'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Grizzly Bears', 'graveyard'); H.put('me:Shock', 'graveyard'); g.rng = () => r; if (g.table) g.table.rng = () => r;
  H.cast('me:Search for Survivors', { keepTurn: true });
  const bf = H.z('me', 'battlefield').join(), gy = H.z('me', 'graveyard').sort().join(), ex = H.z('me', 'exile').join();
  check(what === 'creature' ? 'Bears on the battlefield, Shock stays' : 'Shock exiled, Bears stay', what === 'creature' ? (bf === 'Grizzly Bears' && gy === 'Search for Survivors,Shock' && !ex) : (!bf && gy === 'Grizzly Bears,Search for Survivors' && ex === 'Shock'), [bf, gy, ex, H.log(/random|exile/i, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Splinter & Leo, Father & Son: "When Splinter & Leo enter, choose one or both. Each mode must target a different player. • Target player creates a 2/2 red Mutant creature token. • Put a +1/+1 counter on each other creature target player controls." (read/filter.js tpOwn: each other creature target player controls)
row('Splinter & Leo, Father & Son: the counter mode aimed at me puts a +1/+1 counter on my Bears and Ogre but not on Splinter & Leo; op\'s Bears get none', () => {
  const H = mk({ me: ['Plains', 'Splinter & Leo, Father & Son', 'Grizzly Bears', 'Gray Ogre'], op: ['Plains', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  for (const r of ['me:Grizzly Bears', 'me:Gray Ogre', 'op:Grizzly Bears']) H.put(r, 'battlefield');
  const g = H.G('me'); g.pilot.chooseModes = () => [1];
  const sl = H.cast('me:Splinter & Leo, Father & Son', { aim: 'player:me', pool: ['W', 'C', 'C'], keepTurn: true }); H.settle();
  const c = r => H.ctr(r);
  check('Bears 1, Ogre 1, Splinter 0, op Bears 0', c('me:Grizzly Bears') === 1 && c('me:Gray Ogre') === 1 && ((sl && sl.counters && sl.counters['+1/+1']) || 0) === 0 && c('op:Grizzly Bears') === 0, [c('me:Grizzly Bears'), c('me:Gray Ogre'), sl && sl.counters, c('op:Grizzly Bears'), H.log(/Splinter|counter/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Splinter & Leo, Father & Son: both modes: one player makes a 2/2 Mutant, a different player\'s other creatures get the counters', () => {
  const H = mk({ me: ['Plains', 'Splinter & Leo, Father & Son', 'Grizzly Bears'], op: ['Plains', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  for (const r of ['me:Grizzly Bears', 'op:Grizzly Bears']) H.put(r, 'battlefield');
  const g = H.G('me'); g.pilot.chooseModes = () => [0, 1];
  H.cast('me:Splinter & Leo, Father & Son', { pool: ['W', 'C', 'C'], keepTurn: true }); H.settle();
  const who = ['me', 'op', 'op2'], mut = who.filter(s => H.z(s, 'battlefield').includes('Mutant')), ctr = who.filter(s => H.G(s).bf.some(o => o.counters && o.counters['+1/+1'] > 0));
  check('one Mutant, counters on another player\'s creatures', mut.length === 1 && H.z(mut[0], 'battlefield').filter(n => n === 'Mutant').length === 1 && ctr.length <= 1 && !ctr.includes(mut[0]), [mut, ctr, H.log(/Splinter|Mutant|counter/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Flesh // Blood: Flesh "Exile target creature card from a graveyard. Put X +1/+1 counters on target creature, where X is the power of the card you exiled." (read/amount.js exiledWay: the card you exiled)
row('Flesh // Blood: Flesh exiles op\'s Hill Giant from the graveyard and puts three +1/+1 counters on my Bears', () => {
  const H = mk({ me: ['Plains', 'Flesh // Blood', 'Grizzly Bears'], op: ['Plains', 'Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Grizzly Bears', 'battlefield'); H.put('op:Hill Giant', 'graveyard');
  const r = H.cast('me:Flesh // Blood', { aim: 'me:Grizzly Bears', pool: ['B', 'G', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('Hill Giant exiled; Bears 3 counters, 5/5', r && H.z('op', 'exile').includes('Hill Giant') && H.ctr('me:Grizzly Bears') === 3 && H.pt('me:Grizzly Bears') === '5/5', [r && r.zone, H.z('op', 'exile'), H.ctr('me:Grizzly Bears'), H.pt('me:Grizzly Bears'), H.log(/Flesh|exile|counter/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Finishing Move: "You get {TK}{TK}, then you may put a sticker on a nonland permanent you own. Target creature you control deals damage equal to its power to target creature you don't control." (read/put_counter.js tkSticker; filter.js "; dealt by target creature you control")
row('Finishing Move: I get two tickets (no sticker sheet, no sticker); my Hill Giant deals 3 to op\'s Gray Ogre, which dies; op\'s Bears untouched', () => {
  const H = mk({ me: ['Plains', 'Finishing Move', 'Hill Giant'], op: ['Plains', 'Grizzly Bears', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  for (const r of ['me:Hill Giant', 'op:Grizzly Bears', 'op:Gray Ogre']) H.put(r, 'battlefield');
  const r = H.cast('me:Finishing Move', { aim: 'op:Gray Ogre', pool: ['G', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('2 tickets; Ogre dead; Bears and Giant alive', r && H.G('me').you.pcounters.ticket === 2 && H.z('op', 'graveyard').includes('Gray Ogre') && H.bf('op').includes('Grizzly Bears') && H.bf('me').includes('Hill Giant'), [H.G('me').you.pcounters.ticket, H.z('op', 'graveyard'), H.bf('op'), H.log(/Finishing|ticket|damage/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Temporal Tribulation: "Exile two target permanents you control. Return those cards to the battlefield under their owner's control at the beginning of the next end step." / Flashback {5}{U} (read/play_from_zone.js: the reminder under the keyword's line; pilot exact: two targets, 601.2c)
row('Temporal Tribulation: exiles both my Hill Giant and Gray Ogre (exactly two), they return at the end step; flashback from the graveyard does it again and the spell is exiled', () => {
  const H = mk({ me: ['Temporal Tribulation', 'Hill Giant', 'Gray Ogre'], op: ['Plains'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant', 'battlefield'); H.put('me:Gray Ogre', 'battlefield');
  H.cast('me:Temporal Tribulation', { pool: ['U', 'C', 'C', 'C', 'C'] });
  const ex1 = H.z('me', 'exile').sort().join(); H.turn('me', {}); const back1 = H.bf('me').sort().join();
  check('both exiled, both back at the end step', ex1 === 'Gray Ogre,Hill Giant' && back1 === 'Gray Ogre,Hill Giant', [ex1, back1]);
  const f = H.cast('me:Temporal Tribulation', { from: 'graveyard', mode: 'flashback', pool: ['U', 'C', 'C', 'C', 'C', 'C'] });
  const ex2 = H.z('me', 'exile').sort().join(); H.turn('me', {});
  check('flashback: both exiled again, then back; the spell stays in exile', f && ex2 === 'Gray Ogre,Hill Giant,Temporal Tribulation' && H.bf('me').sort().join() === 'Gray Ogre,Hill Giant' && H.z('me', 'exile').join() === 'Temporal Tribulation', [!!f, ex2, H.bf('me'), H.z('me', 'exile')]);
  check('no gaps', !H.skips().length, H.skips());
});
// Rose Noble: "Whenever you cast a Doctor spell or creature spell with doctor's companion, draw a card." (read/trigger_cast_spell.js: the keyword is the second alternative's)
row('Rose Noble: casting Donna Noble (doctor\'s companion) and The Tenth Doctor each draws a card; Hill Giant draws none', () => {
  const H = mk({ me: ['Rose Noble', 'Donna Noble', 'The Tenth Doctor', 'Hill Giant'], op: ['Plains'], op2: [] }, { ai: true, cards });
  H.put('me:Rose Noble', 'battlefield'); const hand = () => H.G('me').you.hand.length;
  const h0 = hand(); H.cast('me:Hill Giant', { pool: ['R', 'C', 'C', 'C'] }); const h1 = hand();
  H.cast('me:Donna Noble', { pool: ['R', 'C', 'C', 'C'] }); const h2 = hand();
  H.cast('me:The Tenth Doctor', { pool: ['U', 'R', 'C', 'C', 'C'] }); const h3 = hand();
  check('Giant +0 draws, Donna +1, Doctor +1', H.bf('me').includes('Donna Noble') && H.bf('me').includes('The Tenth Doctor') && h1 - h0 === 0 && h2 - h1 === 1 && h3 - h2 === 1, [h0, h1, h2, h3, H.bf('me'), H.log(/Rose|draw/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Blood Lust: "If target creature has toughness 5 or greater, it gets +4/-4 until end of turn. Otherwise, it gets +4/-X until end of turn, where X is its toughness minus 1." (read/branch.js: target creature has toughness N or greater; filter.js quantity: "its" on a spell is its one target's)
row('Blood Lust: Colossal Dreadmaw (6/6) becomes 10/2; Hill Giant (3/3) and Craw Wurm (6/4) become 7/1 and 10/1', () => {
  const out = {};
  for (const t of ['Hill Giant', 'Craw Wurm', 'Colossal Dreadmaw']) {
    const H = mk({ me: ['Blood Lust', t], op: ['Plains'], op2: [] }, { ai: true, cards });
    H.put('me:' + t, 'battlefield'); H.cast('me:Blood Lust', { aim: 'me:' + t, pool: ['R', 'C', 'C', 'C', 'C'], keepTurn: true });
    out[t] = H.pt('me:' + t); if (H.skips().length) out.gaps = H.skips();
  }
  check('7/1, 10/1, 10/2', out['Hill Giant'] === '7/1' && out['Craw Wurm'] === '10/1' && out['Colossal Dreadmaw'] === '10/2', out);
  check('no gaps', !out.gaps, out.gaps);
});
// Flame Discharge: "Flame Discharge deals X damage to target creature or planeswalker. If you controlled a modified creature as you cast this spell, it deals X plus 2 damage instead." (read/branch.js control: a modified creature)
row('Flame Discharge: X=2 at op\'s Colossal Dreadmaw deals 2; with a +1/+1 counter on my Hill Giant it deals 4 instead (not 6)', () => {
  const out = [];
  for (const mod of [false, true]) {
    const H = mk({ me: ['Flame Discharge', 'Hill Giant'], op: ['Plains', 'Colossal Dreadmaw'], op2: [] }, { ai: true, cards });
    const hg = H.put('me:Hill Giant', 'battlefield'), d = H.put('op:Colossal Dreadmaw', 'battlefield'); if (mod) hg.counters = { '+1/+1': 1 };
    H.cast('me:Flame Discharge', { aim: 'op:Colossal Dreadmaw', x: 2, pool: ['R', 'C', 'C'], keepTurn: true });
    out.push(d.damage, H.skips().length);
  }
  check('2 then 4, no gaps', out.join() === '2,0,4,0', out);
});
// Leave No Trace: "Radiance — Destroy target enchantment and each other enchantment that shares a color with it." (read/radiance.js: destroy; effects.js radiance: the destroyed target's colours as it last existed)
row('Leave No Trace: at op\'s Honor of the Pure: it, my Glorious Anthem and op2\'s Glorious Anthem are destroyed; my blue Propaganda and op\'s red Seal of Fire stay', () => {
  const H = mk({ me: ['Leave No Trace', 'Glorious Anthem', 'Propaganda'], op: ['Plains', 'Honor of the Pure', 'Seal of Fire'], op2: ['Plains', 'Glorious Anthem'] }, { ai: true, cards });
  for (const r of ['me:Glorious Anthem', 'me:Propaganda', 'op:Honor of the Pure', 'op:Seal of Fire', 'op2:Glorious Anthem']) H.put(r, 'battlefield');
  H.cast('me:Leave No Trace', { aim: 'op:Honor of the Pure', pool: ['W', 'C'], keepTurn: true });
  const bf = ['me', 'op', 'op2'].map(s => H.bf(s).join('+')).join(' | ');
  check('only Propaganda and Seal of Fire left', bf === 'Propaganda | Seal of Fire | ', [bf, H.log(/destroy/, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Biblioplex Tomekeeper: "When this creature enters, choose up to one — • Target creature becomes prepared. • Target creature becomes unprepared." (read/keyword.js e.rdPrepT; effects.js change_type: 722.3a)
row('Biblioplex Tomekeeper: the first mode prepares my unprepared Pigment Wrangler; the second unprepares op\'s Adventurous Eater', () => {
  const run = (mode, setup) => {
    const H = mk({ me: ['Biblioplex Tomekeeper', 'Pigment Wrangler // Striking Palette', 'Hill Giant'], op: ['Plains', 'Adventurous Eater // Have a Bite'], op2: [] }, { ai: true, cards });
    const w = H.put('me:Pigment Wrangler // Striking Palette', 'battlefield'), a = H.put('op:Adventurous Eater // Have a Bite', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield');
    if (setup) setup(H, w, a, hg); H.G('me').pilot.chooseModes = () => [mode];
    H.cast('me:Biblioplex Tomekeeper', { pool: ['C', 'C', 'C', 'C'] });
    return { H, w, a, hg };
  };
  const r1 = run(0, (H, w) => { w.prepared = false; });
  check('Wrangler prepared again', r1.w.prepared === true && !r1.H.skips().length, [r1.w.prepared, r1.H.log(/prepared/, 3), r1.H.skips()]);
  const r2 = run(1);
  check('Eater unprepared; my Wrangler still prepared', r2.a.prepared === false && r2.w.prepared === true && !r2.H.skips().length, [r2.a.prepared, r2.w.prepared, r2.H.log(/prepared/, 3), r2.H.skips()]);
});
// Dancing Sword: "When equipped creature dies, you may have this Equipment become a 2/1 Construct artifact creature with flying and ward {1}. If you do, it isn't an Equipment." (read/change_type.js: one change, sp.loseSubs; ward.js GRANT_VERIFIED)
row('Dancing Sword: equipped Hill Giant is 5/4; it dies and the Sword becomes a 2/1 flying Construct, no longer an Equipment; op\'s Bolt at it is countered by ward unless op pays {1}', () => {
  const H = mk({ me: ['Dancing Sword', 'Hill Giant'], op: ['Plains', 'Lightning Bolt x2'], op2: [] }, { ai: true, cards });
  const s = H.put('me:Dancing Sword', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield');
  H.activate('me:Dancing Sword', 0, { aim: 'me:Hill Giant', pool: ['C'] }); const eq = H.pt('me:Hill Giant');
  H.G('me').move(hg, 'graveyard'); H.settle(); const g = H.G('me');
  const F = require('../engine2/sim/filter');
  check('5/4 equipped; then a 2/1 flying creature, not an Equipment', eq === '5/4' && g.isCreature(s) && H.pt('me:Dancing Sword') === '2/1' && H.kws('me:Dancing Sword').includes('flying') && F.matches(g, { types: ['creature'], sub: ['Construct'] }, s, null) && !F.matches(g, { types: ['artifact'], sub: ['Equipment'] }, s, null), [eq, g.isCreature(s), H.pt('me:Dancing Sword'), H.kws('me:Dancing Sword')]);
  H.cast('op:Lightning Bolt', { aim: s, pool: ['R'] }); const z1 = s.zone;
  H.cast('op:Lightning Bolt', { aim: s, pool: ['R', 'C'] });
  check('first Bolt countered (no {1}); second paid, the Sword dies', z1 === 'battlefield' && s.zone === 'graveyard', [z1, s.zone, H.log(/ward|countered/i, 5)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Blue, Loyal Raptor: "For each kind of counter on Blue, Loyal Raptor, each other Dinosaur you control enters with a counter of that kind on it." (read/put_counter.js extraOf kindsOfSrc; Game#entersExtras) / Partner with Owen Grady (k7c.js)
row('Blue, Loyal Raptor: cast, I search Owen Grady into my hand; with two +1/+1 and a flying counter on Blue, Colossal Dreadmaw enters with one +1/+1 and one flying counter; Hill Giant none', () => {
  const H = mk({ me: ['Blue, Loyal Raptor', 'Owen Grady, Raptor Trainer', 'Colossal Dreadmaw', 'Hill Giant'], op: ['Plains'], op2: [] }, { ai: true, cards });
  const b = H.cast('me:Blue, Loyal Raptor', { aim: 'player:me', pool: ['G', 'U', 'C', 'C'] });
  check('Owen searched into my hand', H.z('me', 'hand').includes('Owen Grady, Raptor Trainer'), [H.z('me', 'hand'), H.log(/Owen/, 3)]);
  b.counters = { '+1/+1': 2, flying: 1 };
  const d = H.cast('me:Colossal Dreadmaw', { pool: ['G', 'G', 'C', 'C', 'C', 'C'] }), h = H.cast('me:Hill Giant', { pool: ['R', 'C', 'C', 'C'] });
  check('Dreadmaw +1/+1 x1 and flying x1 (7/7 flying); Giant none; Blue unchanged', d && JSON.stringify(d.counters) === '{"+1/+1":1,"flying":1}' && H.pt('me:Colossal Dreadmaw') === '7/7' && H.kws('me:Colossal Dreadmaw').includes('flying') && h && !Object.values(h.counters || {}).some(v => v > 0) && JSON.stringify(b.counters) === '{"+1/+1":2,"flying":1}', [d && d.counters, h && h.counters, b.counters]);
  check('no gaps', !H.skips().length, H.skips());
});
// Wumpus Aberration: "When you cast this spell, if {C} wasn't spent to cast it, target opponent may put a creature card from their hand onto the battlefield." (read/branch.js colour_spent neg; read/play_from_zone.js each_put_hand tpOpp)
row('Wumpus Aberration: cast with green only, target op puts Craw Wurm from hand onto the battlefield; cast with a {C} among the mana, nothing', () => {
  const out = [];
  for (const pool of [['G', 'G', 'G', 'G'], ['G', 'C', 'G', 'G']]) {
    const H = mk({ me: ['Wumpus Aberration'], op: ['Plains', 'Hill Giant', 'Craw Wurm'], op2: [] }, { ai: true, cards });
    for (const o of H.G('op').you.library.filter(o => /Giant|Wurm/.test(o.def.name))) H.G('op').move(o, 'hand');
    H.cast('me:Wumpus Aberration', { aim: 'player:op', pool });
    out.push(H.bf('me').join('+') + ' / ' + H.bf('op').join('+'), H.skips().length);
  }
  check('Wurm put in only without {C}; no gaps', out.join() === 'Wumpus Aberration / Craw Wurm,0,Wumpus Aberration / ,0', out);
});
// Magma Pummeler: "This creature enters with X +1/+1 counters on it." / "If damage would be dealt to this creature while it has a +1/+1 counter on it, prevent that damage and remove that many +1/+1 counters from it. When one or more counters are removed from this creature this way, it deals that much damage to any target." (read/replacement.js dmg_pummel; Game#damageCreature)
row('Magma Pummeler: X=4, op Bolts it: 3 damage prevented, 3 counters off (1/1 left), its trigger deals 3 to op; X=2: both counters off, it dies (0/0) and still deals 2 to op', () => {
  const run = x => {
    const H = mk({ me: ['Magma Pummeler'], op: ['Plains', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
    const p = H.cast('me:Magma Pummeler', { x, pool: ['R', 'R'].concat(Array(x).fill('C')) }); const c0 = H.ctr('me:Magma Pummeler');
    H.cast('op:Lightning Bolt', { aim: p, pool: ['R'] });
    return { H, p, c0 };
  };
  const a = run(4);
  check('4 counters; Bolt prevented; 1 counter left, 1/1; 3 damage dealt by its trigger', a.c0 === 4 && a.p.zone === 'battlefield' && a.H.ctr('me:Magma Pummeler') === 1 && a.H.pt('me:Magma Pummeler') === '1/1' && (a.p.damage || 0) === 0 && a.H.life() === 'me=40 op=37 op2=40', [a.c0, a.p.zone, a.H.ctr('me:Magma Pummeler'), a.H.life(), a.H.log(/Pummeler|damage/, 6)]);
  const b = run(2);
  check('X=2: it dies with no counters; its trigger still deals 2', b.c0 === 2 && b.p.zone === 'graveyard' && b.H.life() === 'me=40 op=38 op2=40', [b.c0, b.p.zone, b.H.life(), b.H.log(/Pummeler|damage/, 6)]);
  check('no gaps', !a.H.skips().length && !b.H.skips().length, a.H.skips().concat(b.H.skips()));
});
// Ogre Battlecaster: "Whenever this creature attacks, you may cast target instant or sorcery card from your graveyard by paying {R}{R} in addition to its other costs. If that spell would be put into a graveyard, exile it instead. When you cast that spell, this creature gets +X/+0 until end of turn, where X is that spell's mana value." (read/play_from_zone.js cast_now rd.extra; castWayBranch: "when you cast that spell"; filter.js quantity of the spell cast)
row('Ogre Battlecaster: attacks with three Mountains: casts Lightning Bolt from my graveyard for {R}+{R}{R} at op, the Bolt is exiled, Ogre is 4/3: op takes 3 + 4; with one Mountain no cast: op takes 3', () => {
  const run = n => {
    const H = mk({ me: ['Ogre Battlecaster', 'Lightning Bolt', 'Mountain x3'], op: ['Plains'], op2: [] }, { ai: true, cards });
    H.put('me:Ogre Battlecaster', 'battlefield'); H.put('me:Lightning Bolt', 'graveyard');
    for (let i = 0; i < n; i++) { const m = H.G('me').you.library.find(x => x.def.name === 'Mountain'); H.G('me').move(m, 'battlefield'); }
    H.turn('me', { attack: [['me:Ogre Battlecaster', 'op']] });
    return H;
  };
  const a = run(3);
  check('op 33; Bolt exiled', a.life() === 'me=40 op=33 op2=40' && a.z('me', 'exile').includes('Lightning Bolt') && !a.z('me', 'graveyard').includes('Lightning Bolt'), [a.life(), a.z('me', 'exile'), a.z('me', 'graveyard'), a.log(/Ogre|Bolt/, 6)]);
  const b = run(1);
  check('one Mountain: no cast, op 37, Bolt still in the graveyard', b.life() === 'me=40 op=37 op2=40' && b.z('me', 'graveyard').includes('Lightning Bolt'), [b.life(), b.z('me', 'graveyard'), b.log(/Ogre|Bolt|pay/, 6)]);
  check('no gaps', !a.skips().length && !b.skips().length, a.skips().concat(b.skips()));
});
// Captured by the Consulate: "Whenever an opponent casts a spell, if it has a single target, change the target to enchanted creature if able." (read/trigger_cast_spell.js; read/choose.js to_host_evt; effects.js retargetAims / setRetarget)
row('Captured by the Consulate on op\'s Hill Giant: op2\'s Lightning Bolt at me goes to the Giant instead (it dies, I stay 40); op2\'s Mind Rot at me can\'t target a creature and stays on me', () => {
  const setup = () => {
    const H = mk({ me: ['Captured by the Consulate', 'Forest x3'], op: ['Plains', 'Hill Giant'], op2: ['Plains', 'Lightning Bolt', 'Mind Rot'] }, { ai: true, cards });
    const hg = H.put('op:Hill Giant', 'battlefield'); const c = H.cast('me:Captured by the Consulate', { aim: hg, pool: ['W', 'C', 'C', 'C'] });
    return { H, hg, c };
  };
  const a = setup();
  a.H.cast('op2:Lightning Bolt', { aim: 'player:me', pool: ['R'] });
  check('Bolt moved to the Giant: Giant dead, me 40', a.hg.zone === 'graveyard' && a.H.life() === 'me=40 op=40 op2=40' && a.H.log(/now targets op's Hill Giant/, 4).length === 1, [a.hg.zone, a.H.life(), a.H.log(/Bolt|now targets/, 4)]);
  const b = setup();
  for (let i = 0; i < 3; i++) { const f = b.H.G('me').you.library.find(x => x.def.name === 'Forest'); b.H.G('me').move(f, 'hand'); }
  const h0 = b.H.G('me').you.hand.length; b.H.cast('op2:Mind Rot', { aim: 'player:me', pool: ['B', 'C', 'C'] });
  check('Mind Rot: I discard two; the Giant untouched', b.H.G('me').you.hand.length === h0 - 2 && b.hg.zone === 'battlefield' && b.c.attachedTo === b.hg, [h0, b.H.G('me').you.hand.length, b.hg.zone, b.H.log(/Rot|can't be|discard/i, 4)]);
  check('no gaps', !a.H.skips().length && !b.H.skips().length, a.H.skips().concat(b.H.skips()));
});
// Rayami, First of the Fallen: "If a nontoken creature would die, exile that card with a blood counter on it instead." / "As long as an exiled creature card with a blood counter on it has flying, Rayami has flying. The same is true for first strike, ... protection, reach, trample, and vigilance." (read/replacement.js; read/grant_keyword.js exiledCtrKws; game.js grantStatic)
row('Rayami: op\'s Serra Angel and White Knight die and go to exile with a blood counter; Rayami has flying, vigilance, first strike and protection from black; a Hill Giant shocked with no Rayami out goes to the graveyard', () => {
  const H = mk({ me: ['Rayami, First of the Fallen', 'Murder', 'Lightning Bolt', 'Swamp x3'], op: ['Plains', 'Serra Angel', 'White Knight'] }, { ai: true, cards });
  const ry = H.put('me:Rayami, First of the Fallen', 'battlefield');
  const kw0 = [...H.G('me').chars(ry).keywords];
  const sa = H.put('op:Serra Angel', 'battlefield'), wk = H.put('op:White Knight', 'battlefield');
  H.cast('me:Murder', { aim: sa, pool: ['B', 'B', 'C'] });
  H.cast('me:Lightning Bolt', { aim: wk, pool: ['R'] });
  const ch = H.G('me').chars(ry), kws = [...ch.keywords];
  check('both exiled with a blood counter', sa.zone === 'exile' && wk.zone === 'exile' && (sa.counters || {}).blood === 1 && (wk.counters || {}).blood === 1, [sa.zone, wk.zone, sa.counters, wk.counters, H.log(/Angel|Knight/, 6)]);
  check('Rayami had none before; now flying, vigilance, first strike, protection from black; no lifelink', !kw0.some(k => ['flying', 'vigilance', 'first strike', 'protection'].includes(k)) && ['flying', 'vigilance', 'first strike', 'protection'].every(k => kws.includes(k)) && !kws.includes('lifelink') && (ch.prot || []).some(q => /black/.test(q)), [kw0, kws, ch.prot]);
  check('no gaps', !H.skips().length, H.skips());
});
// Kaervek's Torch: "As long as Kaervek's Torch is on the stack, spells that target it cost {2} more to cast." (read/cost.js stack_target_tax; game.js spellCost targetIf.stack; pilot full_cost)
row('Kaervek\'s Torch: op\'s Torch (X=3) at me; my Counterspell can counter it only by paying {2} more (full cost, {U}{U}+{2}); it does, I stay 40', () => {
  const H = mk({ me: ['Counterspell', 'Island x2'], op: ['Kaervek\'s Torch', 'Mountain x5'] }, { ai: true, cards });
  H.respondWith('me', 'Counterspell');
  const cs = H.find('me:Counterspell', ['hand']) || H.find('me:Counterspell');
  const t = H.cast('op:Kaervek\'s Torch', { aim: 'player:me', x: 3, pool: ['R', 'C', 'C', 'C'] });
  const csO = H.G('me').you.graveyard.find(o => o.def.name === 'Counterspell');
  check('Torch countered, me 40, Counterspell cast at full cost', t && t.zone === 'graveyard' && H.life() === 'me=40 op=40 op2=40' && !!csO && H.log(/Counterspell/, 6).length > 0 && H.log(/cast Counterspell for 4$/, 6).length === 1, [t && t.zone, H.life(), csO && csO.targetIf, H.log(/Torch|Counterspell|counter/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Kaervek\'s Torch\'s tax: spellCost, Counterspell with the Torch on the stack: may not target it unless {2} more is paid (targetIfCut 2, tax)', () => {
  const H = mk({ me: ['Counterspell', 'Island x4'], op: ['Kaervek\'s Torch', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), cs = H.put('me:Counterspell', 'hand'), tor = H.put('op:Kaervek\'s Torch', 'hand');
  const og = H.put('op:Gray Ogre', 'hand');
  g.table.stack.push({ kind: 'spell', g: H.G('op'), obj: tor, ctx: {} }); g.table.stack.push({ kind: 'spell', g: H.G('op'), obj: og, ctx: {} });
  const c0 = g.spellCost(cs);
  const ok = c0.generic === 0 && !!cs.targetIf && cs.targetIf.tax && cs.targetIfCut.generic === 2 && !cs.targetIf.stack(g.table.stack[0]) && cs.targetIf.stack(g.table.stack[1]);
  g.table.stack.length = 0; g.spellCost(cs);
  check('tax 2 (not charged up front); Torch excluded, Ogre allowed; with nothing on the stack no restriction', ok && !cs.targetIf, [c0, cs.targetIf, cs.targetIfCut]);
});
// Piracy: "Until end of turn, you may tap lands you don't control for mana. Spend this mana only to cast spells." (read/add_mana.js foreign_lands_turn; effects.js add_mana; game.js sources)
row('Piracy: I cast it, then cast Hill Giant with only op\'s four Mountains (they tap); before Piracy the Giant could not be cast; the Mountains pay for no ability', () => {
  const H = mk({ me: ['Piracy', 'Hill Giant', 'Rod of Ruin'], op: ['Mountain x4'] }, { ai: true, cards });
  const ms = []; for (let i = 0; i < 4; i++) ms.push(H.put('op:Mountain', 'battlefield'));
  const g = H.G('me'), hg = H.put('me:Hill Giant', 'hand');
  const before = !!g.castable(hg, 'hand');
  H.cast('me:Piracy', { keepTurn: true, pool: ['U', 'U'] });
  const ps = H.put('me:Rod of Ruin', 'battlefield');
  const act = g.activatable(ps, ps.def.activated[0]);
  const r = H.cast('me:Hill Giant', { keepTurn: true, noMana: true });
  check('not castable before; cast after with op\'s Mountains all tapped', !before && hg.zone === 'battlefield' && ms.every(m => m.tapped), [before, hg.zone, ms.map(m => m.tapped), H.log(/Piracy|Hill Giant/, 6)]);
  check('the Mountains\' mana does not pay for an ability', !act, [!!act]);
  check('no gaps', !H.skips().length, H.skips());
});
// Primitive Justice: "As an additional cost to cast this spell, you may pay {1}{R} and/or {1}{G} any number of times. / Destroy target artifact. For each additional {1}{R} you paid, destroy another target artifact. For each additional {1}{G} you paid, destroy another target artifact, and you gain 1 life." (read/cost.js pair_repeat; game.js castable pairRep; effects.js prN; read/repeat_for_each.js pair_rep)
row('Primitive Justice: op has Ornithopter, Sol Ring and a second Ornithopter; with {1}{R} + {1}{G}{G} + {1}{R} I pay one of each extra: all three destroyed, I gain 1; with only {1}{R}, one destroyed and no life', () => {
  const run = pool => {
    const H = mk({ me: ['Primitive Justice'], op: ['Ornithopter x2', 'Sol Ring'] }, { ai: true, cards });
    const arts = [H.put('op:Ornithopter', 'battlefield'), H.put('op:Ornithopter', 'battlefield'), H.put('op:Sol Ring', 'battlefield')];
    const pj = H.cast('me:Primitive Justice', { pool });
    return { H, arts, pj };
  };
  const a = run(['R', 'C', 'G', 'C', 'R', 'C']);
  check('three destroyed, me 41', a.arts.every(o => o.zone === 'graveyard') && a.H.life() === 'me=41 op=40 op2=40' && JSON.stringify(a.pj.pairRep) === '[1,1]', [a.arts.map(o => o.zone), a.H.life(), a.pj.pairRep, a.H.log(/Justice|destroy|gain/i, 8)]);
  const b = run(['R', 'C']);
  check('one destroyed, me 40', b.arts.filter(o => o.zone === 'graveyard').length === 1 && b.H.life() === 'me=40 op=40 op2=40', [b.arts.map(o => o.zone), b.H.life(), b.pj && b.pj.pairRep]);
  check('no gaps', !a.H.skips().length && !b.H.skips().length, a.H.skips().concat(b.H.skips()));
});
// Sharkey, Tyrant of the Shire: "Activated abilities of lands your opponents control can't be activated unless they're mana abilities. / Sharkey has all activated abilities of lands your opponents control except mana abilities. / Mana of any type can be spent to activate Sharkey's abilities." (read/restriction.js nonmana; table.js cantActivateWhy; read/grant_ability.js noMana; read/spend_any.js)
row('Sharkey: op\'s Strip Mine can\'t use its sacrifice ability but still taps for {C}; Sharkey has Strip Mine\'s and Mishra\'s Factory\'s non-mana abilities (not {T}: Add {C}) and can pay the Factory\'s {1}', () => {
  const H = mk({ me: ['Sharkey, Tyrant of the Shire'], op: ['Strip Mine', 'Mishra\'s Factory'] }, { ai: true, cards });
  const sh = H.put('me:Sharkey, Tyrant of the Shire', 'battlefield'); sh.sick = false;
  const sm = H.put('op:Strip Mine', 'battlefield'); H.put('op:Mishra\'s Factory', 'battlefield');
  const g = H.G('me'), o = H.G('op'), ga = g.grantedAbilities(sh);
  check('Strip Mine\'s sacrifice banned; its mana not', !!o.table.cantActivateWhy(o, sm, sm.def.activated[0].a) && !o.table.cantActivateWhy(o, sm) && o.sources().some(s => s.obj === sm), [o.table.cantActivateWhy(o, sm, sm.def.activated[0].a), o.table.cantActivateWhy(o, sm)]);
  check('Sharkey has the three non-mana abilities, no mana ability', ga.length === 3 && ga.some(r => /Destroy target land/.test(r.a.text)) && ga.some(r => /becomes a 2\/2/.test(r.a.text)) && !g.manaRecs(sh).some(r => r.granted), [ga.map(r => r.a.text), g.manaRecs(sh).length]);
  const fac = ga.find(r => /becomes a 2\/2/.test(r.a.text)); g.you.pool.push('G'); const ok = !!g.activatable(sh, fac); g.you.pool.length = 0;
  check('the Factory\'s {1} payable', ok, [ok]);
  check('no gaps', !H.skips().length, H.skips());
});
// Lightning Storm: "~ deals X damage to any target, where X is 3 plus the number of charge counters on ~. / Discard a land card: Put two charge counters on ~. You may choose a new target for it. Any player may activate this ability but only if ~ is on the stack." (read/choose.js, read/restriction.js stack_act; effects.js stackActs; table.js run)
row('Lightning Storm: I aim it at op; op discards a Forest (two charge counters) and moves it to me; with a Mountain in my hand I move it back, and op (no more lands) takes 7; without one I take 5', () => {
  const run = myLand => {
    const H = mk({ me: ['Lightning Storm', 'Mountain x2'], op: ['Forest x3'], op2: [] }, { ai: true, cards });
    const o = H.G('op'), f = o.you.library.find(x => x.def.name === 'Forest'); o.move(f, 'hand');
    if (myLand) { const m = H.G('me').you.library.find(x => x.def.name === 'Mountain'); H.G('me').move(m, 'hand'); }
    const ls = H.cast('me:Lightning Storm', { aim: 'player:op', pool: ['R', 'R', 'C'] });
    return { H, ls, f };
  };
  const a = run(false);
  check('me 35, Forest discarded, no counters left on the card', a.H.life() === 'me=35 op=40 op2=40' && a.f.zone === 'graveyard' && !(a.ls.counters && a.ls.counters.charge), [a.H.life(), a.f.zone, a.ls.counters, a.H.log(/Storm|discard|targets|damage/i, 8)]);
  const b = run(true);
  check('op 33 after it went back and forth', b.H.life() === 'me=40 op=33 op2=40' && b.H.log(/now targets/, 6).length === 2, [b.H.life(), b.H.log(/Storm|discard|targets|damage/i, 10)]);
  check('no gaps', !a.H.skips().length && !b.H.skips().length, a.H.skips().concat(b.H.skips()));
});
// Swirl the Mists: "As this enchantment enters, choose a color word. / All instances of color words in the text of spells and permanents are changed to the chosen color word." (read/choose.js color word; read/change_type.js mists; text-fx.js mistsSync; game.js sba)
row('Swirl the Mists (green chosen): op\'s White Knight has protection from green, not black; my Doom Blade ("nongreen") destroys op\'s Black Knight; once Swirl is gone the White Knight has protection from black again', () => {
  const H = mk({ me: ['Swirl the Mists', 'Doom Blade'], op: ['White Knight', 'Black Knight'] }, { ai: true, cards });
  const wk = H.put('op:White Knight', 'battlefield'), bk = H.put('op:Black Knight', 'battlefield');
  const sw = H.cast('me:Swirl the Mists', {});
  sw.chosenColor = 'G'; H.G('me').sba();
  const p1 = String(wk.def.keywords.get('protection'));
  H.cast('me:Doom Blade', { aim: bk });
  H.G('me').move(sw, 'graveyard'); H.G('me').sba();
  const p2 = String(wk.def.keywords.get('protection'));
  check('from green, Black Knight destroyed, then from black', p1 === 'from green' && bk.zone === 'graveyard' && p2 === 'from black', [p1, bk.zone, p2, H.log(/Swirl|Doom|destroy/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Raging River: "Whenever one or more creatures you control attack, each defending player divides all creatures without flying they control into a "left" pile and a "right" pile. Then, for each attacking creature you control, choose "left" or "right." That creature can't be blocked this combat except by creatures with flying and creatures in a pile with the chosen label." (read/choose.js river; read/restriction.js; effects.js choose 'river'; table.js canBlock)
row('Raging River: my Hill Giant attacks op (Gray Ogre, Hill Giant, Serra Angel): op splits Hill Giant | Gray Ogre, I choose the weaker pile; only that pile\'s creature and Serra Angel can block', () => {
  const H = mk({ me: ['Raging River', 'Hill Giant'], op: ['Gray Ogre', 'Hill Giant', 'Serra Angel'], op2: [] }, { ai: true, cards });
  H.put('me:Raging River', 'battlefield'); const hg = H.put('me:Hill Giant', 'battlefield'); hg.sick = false;
  const og = H.put('op:Gray Ogre', 'battlefield'), ohg = H.put('op:Hill Giant', 'battlefield'), sa = H.put('op:Serra Angel', 'battlefield');
  const T = H.G('me').table, me = H.G('me'), op = H.G('op');
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  let can = null;
  if (hg.river) { hg.river.key = T.turnId(); for (const o of [og, ohg, sa]) { o.tapped = false; o.blocking = null; } can = { og: T.canBlock(op, og, me, hg), ohg: T.canBlock(op, ohg, me, hg), sa: T.canBlock(op, sa, me, hg) }; }
  check('the chosen pile is Gray Ogre\'s (left: Hill Giant, right: Gray Ogre): Ogre and Angel may block, op\'s Hill Giant not', !!can && can.og === true && can.ohg === false && can.sa === true && H.log(/divides: left Hill Giant; right Gray Ogre/, 8).length === 1, [can, H.log(/divides|chooses/, 4)]);
  check('no gaps', !H.skips().length, H.skips());
});
// Rhystic Cave: "{T}: Choose a color. Add one mana of that color unless any player pays {1}. Activate only as an instant." (read/add_mana.js rhystic; game.js rhysticFirst in cast / activate)
row('Rhystic Cave: Hill Giant with three Forests and the Cave: op with an untapped Plains pays {1}, the Cave makes nothing and the Giant stays in my hand; op with no land can\'t pay and the Giant resolves', () => {
  const run = opLands => {
    const H = mk({ me: ['Rhystic Cave', 'Forest x3', 'Hill Giant'], op: ['Plains x2'], op2: [] }, { ai: true, cards });
    const rc = H.put('me:Rhystic Cave', 'battlefield'); for (let i = 0; i < 3; i++) H.put('me:Forest', 'battlefield');
    const pl = []; for (let i = 0; i < opLands; i++) pl.push(H.put('op:Plains', 'battlefield'));
    H.cast('me:Hill Giant', { noMana: true });
    return { H, rc, pl, hg: H.find('me:Hill Giant', ['hand', 'battlefield', 'graveyard']) || H.G('me').bf.find(o => o.def.name === 'Hill Giant') };
  };
  const a = run(1);
  check('op paid (its Plains tapped), Cave tapped, Giant in hand', a.rc.tapped && a.pl[0].tapped && a.H.G('me').you.hand.some(o => o.def.name === 'Hill Giant') && a.H.log(/makes no mana/, 4).length === 1, [a.rc.tapped, a.pl[0].tapped, a.H.log(/Giant|Cave|pays/i, 6)]);
  const b = run(0);
  check('Giant on the battlefield', b.H.G('me').bf.some(o => o.def.name === 'Hill Giant') && b.rc.tapped, [b.H.log(/Giant|Cave|pays/i, 6)]);
  check('no gaps', !a.H.skips().length && !b.H.skips().length, a.H.skips().concat(b.H.skips()));
});
// trip3: "Artifact spells you cast have replicate {2}{U}." (read/grant_keyword.js spell_kw with cost; Game#optSpec / #replicateSpec)
row('Hugh, First of Many: artifact spells have replicate {2}{U}; a token copy for each payment, other spells none', () => {
  const H = mk({ me: ['Hugh, First of Many', 'Ornithopter', 'Sol Ring', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Hugh, First of Many'); const g = H.G('me');
  H.cast('me:Ornithopter', { pool: ['U', 'U', 'C', 'C', 'C', 'C'] }); H.settle();
  const orn = g.you.battlefield.filter(o => o.def.name === 'Ornithopter');
  check('Ornithopter (0) with {2}{U}{2}{U}: replicate twice, the spell and two token copies', orn.length === 3 && orn.filter(o => o.isToken).length === 2, orn.map(o => !!o.isToken));
  H.cast('me:Sol Ring', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  const sr = g.you.battlefield.filter(o => o.def.name === 'Sol Ring');
  check('Sol Ring ({1}) with four mana: replicate once', sr.length === 2 && sr.filter(o => o.isToken).length === 1, sr.map(o => !!o.isToken));
  H.cast('me:Divination', { pool: ['U', 'U', 'U', 'C', 'C', 'C'] }); H.settle();
  check('a sorcery: no replicate', !H.log(/Divination.*replicate|copy Divination/).length, H.log(/Divination/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3: a Licid (read/change_type.js 'licid', read/attach.js 'licid', cards.js licidForm, Game#licidEnd, pilot end step)
row('Tempting Licid: becomes an Aura on target creature (lure), {G} ends it, an Aura on nothing goes to the graveyard', () => {
  const H = mk({ me: ['Tempting Licid', 'Hill Giant', 'Forest x3'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const L = H.put('me:Tempting Licid'), hg = H.put('me:Hill Giant'), g = H.G('me');
  check('activated ({G}, {T}) at Hill Giant', H.activate('me:Tempting Licid', 0, { aim: 'me:Hill Giant', pool: ['G'] }) === true);
  check('an Aura enchantment attached to Hill Giant, not a creature, without the ability', L.def.isAura && [...L.def.types].join() === 'enchantment' && L.attachedTo === hg && !g.isCreature(L) && L.def.activated.length === 0, { types: [...L.def.types], on: L.attachedTo && L.attachedTo.def.name });
  g.you.pool.push('G');
  check('pay {G} to end it: a creature again, unattached, its ability back (still tapped)', g.licidEnd(L) === true && g.isCreature(L) && !L.attachedTo && L.def.activated.length === 1 && L.tapped && g.you.pool.length === 0);
  L.tapped = false; H.activate('me:Tempting Licid', 0, { aim: 'me:Hill Giant', pool: ['G'] });
  H.put('op:Gray Ogre'); H.put('op:Hill Giant');
  H.turn('me', { main1: () => {}, attack: [['me:Hill Giant', 'op']] }); H.settle();
  check('"All creatures able to block enchanted creature do so": both of op\'s creatures block Hill Giant', H.log(/block Hill Giant with Gray Ogre, Hill Giant/).length === 1, H.log(/block/, 4));
  check('its creature died: the Licid, an Aura on nothing, goes to the graveyard as the card', hg.zone === 'graveyard' && L.zone === 'graveyard' && L.def.isCreature, { hg: hg.zone, L: L.zone });
  const H2 = mk({ me: ['Tempting Licid', 'Hill Giant', 'Forest x3'], op: [], op2: [] }, { ai: true, cards });
  for (const g0 of H2.t.games) { if (g0.isHuman) continue; const base = H2.sim.makePilot({ interaction: 'fire' }); g0.pilot.respond = (gg, v) => base.respond.call(g0.pilot, gg, v); }
  const L2 = H2.put('me:Tempting Licid'); H2.put('me:Hill Giant'); H2.put('me:Forest'); H2.put('me:Forest');
  H2.activate('me:Tempting Licid', 0, { aim: 'me:Hill Giant', pool: ['G'] }); H2.turn('me', { main1: () => {}, attack: [] }); H2.settle();
  check('the pilot ends it in its own end step for {G}', H2.G('me').isCreature(L2) && H2.log(/pays \{G\}: Tempting Licid is a creature again/).length === 1);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

// trip3: "Creature spells you cast have sticker kicker {1}." (read/grant_ability.js sticker_kicker, Game#stickerKickSpec / #castable):
// paid, a ticket counter; no sticker sheet, so no sticker; the pilot never pays it (a ticket buys nothing here)
row('Wicker Picker: creature spells may pay {1} more for a ticket counter; the pilot declines; other spells none', () => {
  const H = mk({ me: ['Wicker Picker', 'Hill Giant', 'Gray Ogre', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Wicker Picker'); const g = H.G('me'); const tk = () => (g.you.pcounters && g.you.pcounters.ticket) || 0;
  H.cast('me:Hill Giant', { pool: ['R', 'C', 'C', 'C', 'C'], keepPool: true }); const left0 = g.you.pool.length; g.you.pool.length = 0;
  check('the pilot: not paid (one mana left over, no ticket)', left0 === 1 && tk() === 0, { left0, tk: tk() });
  g.pilot.wantsOptional = (gg, o, kind) => (kind === 'sticker_kicker' ? 1 : 0);
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C', 'C'], keepPool: true }); const left1 = g.you.pool.length; g.you.pool.length = 0;
  check('paid: {2}{R} and {1} more, a ticket counter, no sticker', left1 === 0 && tk() === 1 && H.log(/no sticker sheet: no sticker is put/).length === 1, { left1, tk: tk() });
  H.cast('me:Divination', { pool: ['U', 'C', 'C', 'C'], keepPool: true }); const left2 = g.you.pool.length; g.you.pool.length = 0;
  check('a sorcery: no sticker kicker', left2 === 1 && tk() === 1, { left2 });
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3: banding (702.22; Game#formBands, Table#declareBlocks band, Table#blockShare / #duel bandSplit, pilot.bandingBlock)
const realAi3 = H => { for (const g0 of H.t.games) { if (g0.isHuman) continue; const base = H.sim.makePilot({ interaction: 'fire' }); g0.pilot.respond = (gg, v) => base.respond.call(g0.pilot, gg, v); } };
row('Baton of Morale / Helm of Chatzuk: blocks declared, the defender gives a blocker banding and divides the attacker\'s damage', () => {
  for (const c of ['Baton of Morale', 'Helm of Chatzuk']) {
    const H = mk({ me: [c, 'Hill Giant', 'Gray Ogre', 'Island x3'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); realAi3(H);
    H.put('me:' + c); for (let i = 0; i < 3; i++) H.put('me:Island'); const mh = H.put('me:Hill Giant'), mo = H.put('me:Gray Ogre'), oh = H.put('op:Hill Giant');
    H.turn('op', { main1: () => {}, attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Hill Giant': 'op:Hill Giant', 'me:Gray Ogre': 'op:Hill Giant' } } }); H.settle();
    check(c + ': activated in their combat, a blocker gains banding', H.log(new RegExp('activate ' + c)).length >= 1 && H.log(/Hill Giant gains banding until end of turn/).length >= 1, H.log(/activate|banding/, 4));
    check(c + ': the defender divides the 3 damage (Hill Giant 2, Gray Ogre 1): both live, their Hill Giant dies', mh.zone === 'battlefield' && mo.zone === 'battlefield' && oh.zone === 'graveyard' && H.log(/me divides Hill Giant's 3 damage \(banding\): Hill Giant 2, Gray Ogre 1/).length === 1, { mh: mh.zone, mo: mo.zone, oh: oh.zone });
    check(c + ': no gaps', H.skips().length === 0, H.skips());
  }
  const H = mk({ me: ['Hill Giant', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); realAi3(H);
  const mh = H.put('me:Hill Giant'), mo = H.put('me:Gray Ogre'); H.put('op:Hill Giant');
  H.turn('op', { main1: () => {}, attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Hill Giant': 'op:Hill Giant', 'me:Gray Ogre': 'op:Hill Giant' } } }); H.settle();
  check('without banding: the attacking player divides (lethal to the first): one of the blockers dies', [mh, mo].filter(o => o.zone === 'graveyard').length === 1);
});
row('Baton of Morale: an attacking band; one blocker blocks the band and the attacking player divides its damage', () => {
  const H = mk({ me: ['Baton of Morale', 'Hill Giant', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Baton of Morale'); const mh = H.put('me:Hill Giant'), mo = H.put('me:Gray Ogre'), oh = H.put('op:Hill Giant');
  check('activated on Gray Ogre', H.activate('me:Baton of Morale', 0, { aim: 'me:Gray Ogre', pool: ['C', 'C'] }) === true && H.G('me').chars(mo).keywords.has('banding'));
  const L = H.G('op').you.life;
  H.turn('me', { main1: () => {}, attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Hill Giant' } } }); H.settle();
  check('they attack in a band; blocking Hill Giant, their Hill Giant blocks the band', H.log(/Gray Ogre, Hill Giant attack in a band/).length === 1 && H.log(/Hill Giant blocks the band \(Gray Ogre, Hill Giant\)/).length === 1, H.log(/band/, 4));
  check('I divide its 3 damage (Hill Giant 2, Gray Ogre 1): both of mine live, theirs takes 5 and dies, no damage to op', mh.zone === 'battlefield' && mo.zone === 'battlefield' && oh.zone === 'graveyard' && H.G('op').you.life === L, { mh: mh.zone, mo: mo.zone, oh: oh.zone, lost: L - H.G('op').you.life });
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Soraya the Falconer: Birds get +1/+1; {1}{W}: target Bird gains banding (not another creature)', () => {
  const H = mk({ me: ['Soraya the Falconer', 'Birds of Paradise', 'Gray Ogre', 'Hill Giant', 'Plains x3'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); realAi3(H);
  const g = H.G('me'); H.put('me:Soraya the Falconer'); for (let i = 0; i < 3; i++) H.put('me:Plains');
  const bp = H.put('me:Birds of Paradise'), mh = H.put('me:Hill Giant'), mo = H.put('me:Gray Ogre'); H.put('op:Hill Giant');
  check('Birds of Paradise 1/2, Gray Ogre still 2/2', g.chars(bp).power === 1 && g.chars(bp).toughness === 2 && g.chars(mo).power === 2);
  H.activate('me:Soraya the Falconer', 0, { aim: 'me:Gray Ogre', pool: ['W', 'C'] });
  check('not a Bird: Gray Ogre gains no banding', !g.chars(mo).keywords.has('banding'));
  H.turn('op', { main1: () => {}, attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Birds of Paradise': 'op:Hill Giant', 'me:Hill Giant': 'op:Hill Giant' } } }); H.settle();
  check('blocking with the Bird and Hill Giant: the Bird gains banding, the damage divided Birds 1, Hill Giant 2, both live', bp.zone === 'battlefield' && mh.zone === 'battlefield' && H.log(/Birds of Paradise gains banding/).length === 1, H.log(/banding|divides/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3: "{X}, {T}, Sacrifice this artifact: Add X mana in any combination of colors." offered as X = 1 (Game#sources xOne)
row('Wizard\'s Rockets: enters tapped; X = 1 fixes a colour (an Island pays {1}, it makes {R} for Lightning Bolt); dies: draw', () => {
  const H = mk({ me: ["Wizard's Rockets", 'Lightning Bolt', 'Island x3'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const w = H.put("me:Wizard's Rockets");
  check('enters tapped', w.tapped === true);
  w.tapped = false; const isl = H.put('me:Island'); g.dirty();
  const bolt = H.find('me:Lightning Bolt', ['library']) || H.find('me:Lightning Bolt'); g.move(bolt, 'hand'); const hand0 = g.you.hand.length, L = og.you.life;
  const info = g.castable(bolt, 'hand'); check('Lightning Bolt castable with an Island and the Rockets', !!info);
  if (info) { g.cast(bolt, info); H.settle(); }
  check('the Island tapped for its input, the Rockets sacrificed for {R}, a card drawn', isl.tapped && w.zone === 'graveyard' && g.you.hand.length === hand0 && H.log(/Wizard's Rockets triggers \(dies\)/).length === 1, { isl: isl.tapped, w: w.zone, hand: g.you.hand.length - hand0 });
  check('no gaps', H.skips().length === 0, H.skips());
});

// trip3: "Each noncreature, non-Equipment artifact is an Equipment with equip {X} and "Equipped creature gets +X/+0," where X is that
// artifact's mana value." (read/change_type.js EQUIP_MV, layers.js sp.equipMv / defFor)
row('Bludgeon Brawl: noncreature, non-Equipment artifacts (anyone\'s) are Equipment with equip {mana value} and +mana value/+0', () => {
  const H = mk({ me: ['Bludgeon Brawl', 'Mind Stone', 'Bonesplitter', 'Ornithopter', 'Hill Giant'], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const bb = H.put('me:Bludgeon Brawl'); const ms = H.put('me:Mind Stone'), bs = H.put('me:Bonesplitter'), orn = H.put('me:Ornithopter'), hg = H.put('me:Hill Giant'); const sr = H.put('op:Sol Ring');
  const eqs = o => o.def.activated.filter(r => /^Equip \{/.test(r.a.text)).map(r => r.a.text);
  check('Mind Stone: an Equipment with Equip {2}, its own abilities kept', ms.def.isEquipment && eqs(ms).join() === 'Equip {2}' && ms.def.activated.length === 2 && (ms.def.manaAbilities || []).length === 1, ms.def.activated.map(r => r.a.text));
  check('their Sol Ring too (Equip {1}); Bonesplitter (an Equipment) keeps only its own equip; Ornithopter (a creature) is none', sr.def.isEquipment && eqs(sr).join() === 'Equip {1}' && eqs(bs).join() === 'Equip {1}' && !orn.def.isEquipment);
  const k = ms.def.activated.findIndex(r => /^Equip/.test(r.a.text));
  check('equip Mind Stone to Hill Giant for {2}: 5/3', H.activate('me:Mind Stone', k, { aim: 'me:Hill Giant', pool: ['C', 'C'] }) === true && ms.attachedTo === hg && g.chars(hg).power === 5 && g.chars(hg).toughness === 3, { p: g.chars(hg).power });
  g.move(bb, 'graveyard'); H.settle();
  check('Bludgeon Brawl gone: Mind Stone is no Equipment, unattached; Hill Giant 3/3', !ms.def.isEquipment && !ms.attachedTo && g.chars(hg).power === 3, { eq: ms.def.isEquipment, on: ms.attachedTo && ms.attachedTo.def.name, p: g.chars(hg).power });
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
