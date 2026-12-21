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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
