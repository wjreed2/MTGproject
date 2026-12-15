#!/usr/bin/env node
'use strict';
// Part test T326 (15 Dec): single prod-deck cards whose one unread wording T326 reads, played on the three-seat table of
// scripts/sim-seat-harness.js (person's seat and AI seat where there is a choice). Card rows + IR in
// scripts/fixtures/parts/t326-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t326-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const top = (H, s) => { const [seat] = s.split(':'); const o = H.find(s, ['library']); const lib = H.G(seat).you.library; lib.splice(lib.indexOf(o), 1); lib.unshift(o); return o; };
const lands = (H, seat, n) => { for (const l of ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].slice(0, n)) H.put(seat + ':' + l); };

console.log('Yennett, Cryptic Sovereign: reveal the top card; cast it free if its mana value is odd; if you don\'t cast it, draw a card');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`odd (Gray Ogre, 3), ${who}`, () => {
    const H = mk({ me: ['Yennett, Cryptic Sovereign', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
    H.put('me:Yennett, Cryptic Sovereign');
    if (!ai) H.ans.may_cast = true;
    let hand0 = null;   // (the card goes on top after the draw step)
    H.turn('me', { main1: () => { top(H, 'me:Gray Ogre'); hand0 = H.G('me').you.hand.length; }, attack: [['me:Yennett, Cryptic Sovereign', 'op']] });
    check(`${who}: Gray Ogre cast free onto the battlefield`, H.bf('me').some(n => /^Gray Ogre/.test(n)), [H.bf('me'), H.log(/Yennett|Ogre|reveal/i, 6)]);
    check(`${who}: no card drawn (it was cast)`, H.G('me').you.hand.length === hand0, [hand0, H.z('me', 'hand')]);
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
  row(`even (Hill Giant, 4), ${who}`, () => {
    const H = mk({ me: ['Yennett, Cryptic Sovereign', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
    H.put('me:Yennett, Cryptic Sovereign');
    if (!ai) H.ans.may_cast = true;
    H.turn('me', { main1: () => top(H, 'me:Hill Giant'), attack: [['me:Yennett, Cryptic Sovereign', 'op']] });
    check(`${who}: Hill Giant not cast`, !H.bf('me').some(n => /^Hill Giant/.test(n)), H.bf('me'));
    check(`${who}: Hill Giant drawn instead`, H.z('me', 'hand').includes('Hill Giant'), [H.z('me', 'hand'), H.log(/Yennett|Giant|draw/i, 6)]);
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}
row('odd, person declines: drawn instead', () => {
  const H = mk({ me: ['Yennett, Cryptic Sovereign', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put('me:Yennett, Cryptic Sovereign');
  H.ans.may_cast = false;
  H.turn('me', { main1: () => top(H, 'me:Gray Ogre'), attack: [['me:Yennett, Cryptic Sovereign', 'op']] });
  check('declined: Gray Ogre not on the battlefield', !H.bf('me').some(n => /^Gray Ogre/.test(n)), [H.bf('me'), H.asked]);
  check('declined: Gray Ogre drawn', H.z('me', 'hand').includes('Gray Ogre'), [H.z('me', 'hand'), H.asked]);
});

console.log('Edge of Autumn: Cycling—Sacrifice a land');
for (const ai of [true, false]) row(`cycled, ${ai ? 'AI' : 'person'} picks the land`, () => {
  const H = mk({ me: ['Edge of Autumn', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  lands(H, 'me', 2); const ed = H.put('me:Edge of Autumn', 'hand'); top(H, 'me:Hill Giant');
  if (!ai) H.ans.sacrifice = 'Plains';
  const g = H.G('me'), rec = ed.def.handAbilities.find(r => r.cycInst), info = rec && g.handActivatable(ed, rec);
  check('activatable', !!info);
  g.activateFromHand(ed, rec, info); H.settle();
  check('one land sacrificed', g.bf.filter(o => o.def.isLand).length === 1 && g.you.graveyard.filter(o => o.def.isLand).length === 1, H.bf('me'));
  if (!ai) check('person: the land they chose (Plains)', H.z('me', 'graveyard').includes('Plains'), [H.z('me', 'graveyard'), H.asked]);
  check('drew a card', H.z('me', 'hand').includes('Hill Giant'), H.z('me', 'hand'));
  check('Edge of Autumn in the graveyard', H.z('me', 'graveyard').includes('Edge of Autumn'));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
