#!/usr/bin/env node
'use strict';
// Part test SEPH (15 Dec): the two cards that kept Will's prod Sephiroth deck out of the deck check, played on the three-seat
// table of scripts/sim-seat-harness.js (person's seat and AI seat). Card rows + IR in scripts/fixtures/parts/seph-cards.json.
//   Sidisi, Regent of the Mire: "{T}, Sacrifice a creature you control with mana value X other than Sidisi: Return target
//     creature card with mana value X plus 1 from your graveyard to the battlefield." (read/activated.js sac_mv_x; filter.js
//     "with mana value X plus N")
//   Obsessive Pursuit: "Whenever you attack, put X +1/+1 counters on target attacking creature, where X is the number of
//     permanents you've sacrificed this turn. If X is three or more, that creature gains lifelink until end of turn."
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/seph-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

console.log('Sidisi, Regent of the Mire: sacrifice a creature with mana value X, return a creature card with mana value X plus 1');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`Gray Ogre (3) for Hill Giant (4), ${who}`, () => {
    const H = mk({ me: ['Sidisi, Regent of the Mire', 'Gray Ogre', 'Hill Giant', 'Craw Wurm'], op: [], op2: [] }, { ai, cards });
    H.put('me:Sidisi, Regent of the Mire'); H.put('me:Gray Ogre'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Craw Wurm', 'graveyard');
    check(`${who}: activated`, H.activate('me:Sidisi, Regent of the Mire', 0) === true);
    check(`${who}: Gray Ogre sacrificed`, H.z('me', 'graveyard').includes('Gray Ogre'), H.z('me', 'graveyard'));
    check(`${who}: Hill Giant (mana value 4) returned`, H.bf('me').some(n => /^Hill Giant/.test(n)), H.bf('me'));
    check(`${who}: Craw Wurm (mana value 6) stays`, H.z('me', 'graveyard').includes('Craw Wurm'), H.z('me', 'graveyard'));
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
  row(`no creature card of mana value X plus 1: not activatable, ${who}`, () => {
    const H = mk({ me: ['Sidisi, Regent of the Mire', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai, cards });
    H.put('me:Sidisi, Regent of the Mire'); H.put('me:Gray Ogre'); H.put('me:Craw Wurm', 'graveyard');
    check(`${who}: not activatable (Craw Wurm is 6, Gray Ogre 3)`, H.activate('me:Sidisi, Regent of the Mire', 0) === null);
    check(`${who}: Gray Ogre stays`, H.bf('me').some(n => /^Gray Ogre/.test(n)), H.bf('me'));
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
  row(`only the creature whose X fits is sacrificed, ${who}`, () => {
    // Raging Goblin (1) has no 2 to return; Gray Ogre (3) has Hill Giant (4)
    const H = mk({ me: ['Sidisi, Regent of the Mire', 'Raging Goblin', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
    H.put('me:Sidisi, Regent of the Mire'); H.put('me:Raging Goblin'); H.put('me:Gray Ogre'); H.put('me:Hill Giant', 'graveyard');
    check(`${who}: activated`, H.activate('me:Sidisi, Regent of the Mire', 0) === true);
    check(`${who}: Raging Goblin kept`, H.bf('me').some(n => /^Raging Goblin/.test(n)), H.bf('me'));
    check(`${who}: Gray Ogre sacrificed, Hill Giant back`, H.z('me', 'graveyard').includes('Gray Ogre') && H.bf('me').some(n => /^Hill Giant/.test(n)), [H.bf('me'), H.z('me', 'graveyard')]);
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}
row('Sidisi itself is not sacrificed for its own X', () => {
  // Sidisi (mana value 3) with a mana value 4 card in the graveyard and no other creature: nothing to pay with
  const H = mk({ me: ['Sidisi, Regent of the Mire', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Sidisi, Regent of the Mire'); H.put('me:Hill Giant', 'graveyard');
  check('not activatable', H.activate('me:Sidisi, Regent of the Mire', 0) === null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Obsessive Pursuit: X +1/+1 counters on an attacker for each permanent sacrificed this turn; lifelink at three or more');
for (const n of [2, 3]) for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`${n} sacrificed, ${who}`, () => {
    const H = mk({ me: ['Obsessive Pursuit', 'Gray Ogre', 'Raging Goblin', 'Hill Giant', 'Craw Wurm'], op: [], op2: [] }, { ai, cards });
    H.put('me:Obsessive Pursuit'); H.put('me:Gray Ogre');
    const fodder = ['Raging Goblin', 'Hill Giant', 'Craw Wurm'].slice(0, n).map(x => H.put('me:' + x));
    const life0 = H.G('me').you.life;
    let lifelink = null;
    H.turn('me', { main1: () => { for (const o of fodder) H.G('me').sacrifice(o); }, attack: [['me:Gray Ogre', 'op']] });
    lifelink = H.log(/Gray Ogre gains lifelink/).length > 0;
    check(`${who}: ${n} +1/+1 counters on Gray Ogre`, H.ctr('me:Gray Ogre') === n, H.ctr('me:Gray Ogre'));
    check(`${who}: lifelink ${n >= 3 ? 'gained' : 'not gained'}`, lifelink === (n >= 3), H.log(/Pursuit|lifelink/i, 6));
    // upkeep: 1 life lost; with lifelink the 2/2 + n counters gains its damage back
    const want = life0 - 1 + (n >= 3 ? 2 + n : 0);
    check(`${who}: life ${want}`, H.G('me').you.life === want, H.life());
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
