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

// ── Ingris (16 Dec): the cards that kept Will's prod Ingris deck out of the deck check ─────────────────────────────────
const top = (H, seat, names) => { const lib = H.G(seat).you.library; for (const n of names.slice().reverse()) { const o = lib.find(x => x.def.name === n); lib.splice(lib.indexOf(o), 1); lib.unshift(o); } };

console.log('Loyal Apprentice: the Thopter it makes gains haste ("That token gains haste until end of turn")');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`with the commander on the battlefield, ${who}`, () => {
    const H = mk({ me: ['Loyal Apprentice', 'Ingris Stingerquill'], op: [], op2: [] }, { ai, cards });
    H.put('me:Loyal Apprentice'); const cmd = H.put('me:Ingris Stingerquill'); cmd.isCommander = true;
    H.turn('me', {});
    // (until end of turn: gone after the turn H.turn plays, so the grant is read from the log)
    const g = H.G('me'), th = g.bf.filter(o => o.def.name === 'Thopter');
    check(`${who}: one Thopter`, th.length === 1, H.bf('me'));
    check(`${who}: the Thopter gained haste`, H.log(/Thopter gains haste until end of turn/).length === 1, H.log(/Thopter|haste/i, 6));
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}
row('a Thopter made earlier does not gain haste again from a later one', () => {
  const H = mk({ me: ['Loyal Apprentice', 'Ingris Stingerquill'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Loyal Apprentice'); const cmd = H.put('me:Ingris Stingerquill'); cmd.isCommander = true;
  H.turn('me', {}); const first = H.G('me').bf.find(o => o.def.name === 'Thopter');
  H.turn('op', {}); H.turn('me', {});
  const g = H.G('me'), th = g.bf.filter(o => o.def.name === 'Thopter');
  check('two Thopters', th.length === 2 && th.includes(first), H.bf('me'));
  check('each turn one Thopter gained haste', H.log(/^\s*(?:\[\d+\]\s*)?Thopter gains haste until end of turn$/).length === 2, H.log(/haste/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bonehoard Dracosaur: "If you exiled a land card this way" / "If you exiled a nonland card this way" over both exiled cards');
for (const [label, cardsOnTop, dino, treasure] of [
  ['a land and a nonland', ['Forest', 'Gray Ogre'], 1, 1],
  ['a nonland and a land', ['Gray Ogre', 'Forest'], 1, 1],
  ['two nonland cards', ['Gray Ogre', 'Hill Giant'], 0, 1],
  ['two lands', ['Forest', 'Plains'], 1, 0],
]) for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`${label}, ${who}`, () => {
    const H = mk({ me: ['Bonehoard Dracosaur', 'Forest', 'Plains', 'Gray Ogre', 'Hill Giant', 'Craw Wurm'], op: [], op2: [] }, { ai, cards });
    H.put('me:Bonehoard Dracosaur'); top(H, 'me', cardsOnTop);
    H.turn('me', { main1: () => {}, attack: [] });
    const bf = H.bf('me');
    check(`${who}: ${dino} Dinosaur`, bf.filter(n => /^Dinosaur/.test(n)).length === dino, bf);
    check(`${who}: ${treasure} Treasure`, bf.filter(n => /^Treasure/.test(n)).length === treasure || (treasure === 1 && H.log(/create Treasure/).length === 1), [bf, H.log(/Treasure/, 4)]);
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}

console.log('Temple of the Dead / Temple of Power: the "Activate only if …" lines of the back faces');
row('Temple of the Dead: its restriction is read (no gap when it enters transformed)', () => {
  const H = mk({ me: ['Aclazotz, Deepest Betrayal // Temple of the Dead', 'Grizzly Bears'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const a = H.put('me:Aclazotz, Deepest Betrayal // Temple of the Dead');
  H.G('me').destroy(a); H.settle();
  check('returned as Temple of the Dead', H.bf('me').some(n => /Temple of the Dead/.test(n)), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Temple of the Dead: not activatable while every player holds two or more cards', () => {
  const H = mk({ me: ['Aclazotz, Deepest Betrayal // Temple of the Dead', 'Swamp', 'Gray Ogre', 'Hill Giant'], op: ['Forest', 'Plains', 'Island'], op2: ['Forest', 'Plains', 'Island'] }, { ai: true, cards });
  const a = H.put('me:Aclazotz, Deepest Betrayal // Temple of the Dead'); H.G('me').destroy(a); H.settle();
  const g = H.G('me'), tmp = g.bf.find(o => /Temple of the Dead/.test(o.def.name) || (o.frontDef && o.def.name === 'Temple of the Dead'));
  for (const h of H.t.games) while (h.you.hand.length < 2 && h.you.library.length) h.move(h.you.library[0], 'hand');
  check('found the Temple', !!tmp, H.bf('me'));
  if (tmp) { check('condition false', g.activationCondition(tmp, tmp.def.activated[0].a) === false); for (const h of H.t.games) while (h.you.hand.length > 1) h.move(h.you.hand[0], 'library'); check('condition true with one card in a hand', g.activationCondition(tmp, tmp.def.activated[0].a) === true); }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
